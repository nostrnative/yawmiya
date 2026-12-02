//! NIP-46 (Nostr Connect / "bunker") session management.
//!
//! Design goals:
//! - One handshake per (remote signer, client key) pair. The `connect` RPC is
//!   sent once; the session is cached and reused by every later command, so a
//!   one-time bunker secret is never replayed.
//! - Bounded waits: the handshake and every signing request have explicit
//!   timeouts, with user-readable errors.
//! - Both pairing directions: `bunker://` (signer-initiated, paste a URI) and
//!   `nostrconnect://` (client-initiated, scan a QR code in the signer app).
//! - `auth_url` challenges are captured so the UI can open them.

use nostr::util::BoxedFuture;
use nostr_connect::prelude::*;
use nostr_sdk::prelude::*;
use once_cell::sync::Lazy;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::Arc;
use std::time::Duration;
use tokio::sync::Mutex;
use tokio::task::AbortHandle;

/// Max time to wait for the remote signer to answer the initial `connect`.
pub const HANDSHAKE_TIMEOUT: Duration = Duration::from_secs(60);
/// Max time to wait for any single signing / encryption request.
pub const REQUEST_TIMEOUT: Duration = Duration::from_secs(90);
/// How long a `nostrconnect://` pairing stays open waiting for a signer.
pub const PAIRING_TIMEOUT: Duration = Duration::from_secs(300);
/// How long a failed handshake waits for [`HandshakeObserver`] to decode the
/// signer reply that caused the failure.
const SIGNER_ERROR_GRACE: Duration = Duration::from_secs(3);

/// Shown when the signer refuses a `bunker://` URI whose one-time secret was
/// already consumed (nsec.app answers `already connected`).
pub const REUSED_BUNKER_URL_ERROR: &str =
    "This bunker URL was already used. Generate a new connection URL in your signer and try again.";

const BUNKER_SCHEME: &str = "bunker://";
const NOSTRCONNECT_SCHEME: &str = "nostrconnect://";

/// A live, authenticated NIP-46 session.
#[derive(Clone, Debug)]
pub struct BunkerSession {
    /// Client whose signer is the remote bunker. Relays are the app relays.
    pub client: Client,
    pub signer: NostrConnect,
    pub user_pubkey: PublicKey,
    /// Canonical `bunker://` URI *without* the one-time secret. Safe to persist
    /// and reuse on the next launch together with `client_nsec`.
    pub bunker_uri: String,
    pub client_nsec: String,
}

/// Serializable description of an established session, returned to the UI.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct BunkerConnection {
    pub user_pubkey: String,
    pub bunker_uri: String,
    pub client_nsec: String,
}

/// A client-initiated pairing waiting for a signer to connect.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct NostrConnectPairing {
    pub token: String,
    /// `nostrconnect://...` URI to show as a QR code / deep link.
    pub uri: String,
    pub client_nsec: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "status", rename_all = "snake_case")]
pub enum PairingStatus {
    Pending,
    Connected(BunkerConnection),
    Failed { error: String },
    Unknown,
}

type SessionSlot = Arc<Mutex<Option<BunkerSession>>>;
type PairingEntry = (PairingStatus, Option<AbortHandle>);

static SESSIONS: Lazy<Mutex<HashMap<String, SessionSlot>>> =
    Lazy::new(|| Mutex::new(HashMap::new()));
static PAIRINGS: Lazy<Mutex<HashMap<String, PairingEntry>>> =
    Lazy::new(|| Mutex::new(HashMap::new()));
/// `auth_url` challenges keyed by the client public key (hex) of the session
/// or pairing that received them.
static AUTH_URLS: Lazy<std::sync::Mutex<HashMap<String, Vec<String>>>> =
    Lazy::new(|| std::sync::Mutex::new(HashMap::new()));

pub fn is_bunker_uri(s: &str) -> bool {
    s.trim().starts_with(BUNKER_SCHEME)
}

pub fn is_nostrconnect_uri(s: &str) -> bool {
    s.trim().starts_with(NOSTRCONNECT_SCHEME)
}

/// True when the credential is any NIP-46 URI rather than a raw private key.
pub fn is_remote_signer(s: &str) -> bool {
    is_bunker_uri(s) || is_nostrconnect_uri(s)
}

#[derive(Debug, Clone)]
struct AuthUrlCollector {
    /// Client public key (hex) identifying the session / pairing.
    key: String,
}

impl AuthUrlHandler for AuthUrlCollector {
    fn on_auth_url(&self, auth_url: Url) -> BoxedFuture<'_, nostr::Result<()>> {
        Box::pin(async move {
            if let Ok(mut map) = AUTH_URLS.lock() {
                map.entry(self.key.clone())
                    .or_default()
                    .push(auth_url.to_string());
            }
            Ok(())
        })
    }
}

/// Drain `auth_url` challenges for one session / pairing.
///
/// `token` is the client public key (hex): the pairing token returned by
/// [`start_pairing`], or derived from the client nsec with
/// [`auth_url_token_for_client`]. Only `https://` URLs are returned.
pub fn take_auth_urls(token: &str) -> Vec<String> {
    AUTH_URLS
        .lock()
        .map(|mut map| map.remove(token).unwrap_or_default())
        .unwrap_or_default()
        .into_iter()
        .filter(|u| u.starts_with("https://"))
        .collect()
}

/// Token under which `auth_url` challenges for this client key are collected.
pub fn auth_url_token_for_client(client_nsec: &str) -> Result<String, String> {
    Ok(parse_client_keys(Some(client_nsec))?.public_key().to_hex())
}

fn forget_auth_urls(token: &str) {
    if let Ok(mut map) = AUTH_URLS.lock() {
        map.remove(token);
    }
}

fn parse_client_keys(client_nsec: Option<&str>) -> Result<Keys, String> {
    let client_nsec = crate::nostr::utils::resolve_optional_secret(client_nsec)?;
    match client_nsec.as_deref().map(str::trim) {
        Some(nsec) if !nsec.is_empty() => {
            Keys::parse(nsec).map_err(|e| format!("Invalid client key: {e}"))
        }
        _ => Ok(Keys::generate()),
    }
}

fn session_key(remote_signer: &PublicKey, client_keys: &Keys) -> String {
    format!(
        "{}|{}",
        remote_signer.to_hex(),
        client_keys.public_key().to_hex()
    )
}

async fn slot_for(key: &str) -> SessionSlot {
    let mut map = SESSIONS.lock().await;
    map.entry(key.to_string())
        .or_insert_with(|| Arc::new(Mutex::new(None)))
        .clone()
}

fn describe_signer_error(e: impl std::fmt::Display) -> String {
    let msg = e.to_string();
    if msg.to_lowercase().contains("timeout") {
        "The remote signer did not respond in time. Make sure your signer app is open and online, then try again.".to_string()
    } else {
        format!("Remote signer error: {msg}")
    }
}

/// User-facing error for a failed `bunker://` handshake.
///
/// `signer_error` is the `error` field of the signer's reply, when one was
/// observed; it is preferred over the library error, which for replies such as
/// `{"result":"","error":"already connected"}` only reads
/// "Unexpected response: method=connect, …".
fn describe_handshake_error(signer_error: Option<&str>, e: impl std::fmt::Display) -> String {
    let msg = signer_error.map_or_else(|| e.to_string(), str::to_string);
    let lower = msg.to_lowercase();
    if lower.contains("already connected") || lower.contains("secret") {
        format!("{REUSED_BUNKER_URL_ERROR} (signer: {msg})")
    } else if signer_error.is_none() && lower.contains("unexpected response: method=connect") {
        format!("The remote signer rejected the connection request. {REUSED_BUNKER_URL_ERROR}")
    } else {
        describe_signer_error(msg)
    }
}

/// The `error` of a NIP-46 response JSON, unless empty or an `auth_url`
/// challenge (which carries a URL, not an error, in that field).
fn signer_error_from_response(json: &str) -> Option<String> {
    let value: serde_json::Value = serde_json::from_str(json).ok()?;
    if value.get("result").and_then(serde_json::Value::as_str) == Some("auth_url") {
        return None;
    }
    let error = value.get("error")?.as_str()?.trim();
    (!error.is_empty()).then(|| error.to_string())
}

/// Independently decrypts the signer's replies during a `bunker://` handshake.
///
/// nostr 0.44 parses a response's `result` before its `error`, so a reply such
/// as `{"result":"","error":"already connected"}` fails as an unexpected
/// `connect` result and the signer's message is dropped. This listener keeps
/// the first error the signer sent so it can be shown instead.
struct HandshakeObserver {
    client: Client,
    signer_error: tokio::sync::watch::Receiver<Option<String>>,
    task: tokio::task::JoinHandle<()>,
}

impl HandshakeObserver {
    async fn start(uri: &NostrConnectURI, remote: PublicKey, client_keys: &Keys) -> Option<Self> {
        let client = Client::default();
        for relay in uri.relays() {
            client.add_relay(relay).await.ok()?;
        }
        client.connect().await;
        let filter = Filter::new()
            .kind(Kind::NostrConnect)
            .author(remote)
            .pubkey(client_keys.public_key())
            .limit(0);
        let mut notifications = client.notifications();
        if client.subscribe(filter, None).await.is_err() {
            client.shutdown().await;
            return None;
        }

        let (sender, signer_error) = tokio::sync::watch::channel(None);
        let secret_key = client_keys.secret_key().clone();
        let task = tokio::spawn(async move {
            while let Ok(notification) = notifications.recv().await {
                let RelayPoolNotification::Event { event, .. } = notification else {
                    continue;
                };
                if event.kind != Kind::NostrConnect || event.pubkey != remote {
                    continue;
                }
                let Ok(json) = nip44::decrypt(&secret_key, &event.pubkey, &event.content) else {
                    continue;
                };
                if let Some(error) = signer_error_from_response(&json) {
                    sender.send_if_modified(|slot| slot.is_none() && slot.replace(error).is_none());
                }
            }
        });
        Some(Self {
            client,
            signer_error,
            task,
        })
    }

    /// The signer's error, waiting up to `grace` for it to be decoded.
    async fn signer_error(&mut self, grace: Duration) -> Option<String> {
        tokio::time::timeout(grace, self.signer_error.wait_for(Option::is_some))
            .await
            .ok()?
            .ok()?
            .clone()
    }

    async fn stop(self) {
        self.task.abort();
        self.client.shutdown().await;
    }
}

async fn ensure_relays(client: &Client, relays: &[String]) {
    for relay in relays {
        let _ = client.add_relay(relay).await;
    }
    if !relays.is_empty() {
        client.connect().await;
    }
}

async fn build_session(
    signer: NostrConnect,
    client_keys: &Keys,
    user_pubkey: PublicKey,
    relays: &[String],
) -> Result<BunkerSession, String> {
    let bunker_uri = signer
        .bunker_uri()
        .await
        .map_err(describe_signer_error)?
        .to_string();
    let client = Client::builder().signer(signer.clone()).build();
    ensure_relays(&client, relays).await;
    let client_nsec = client_keys
        .secret_key()
        .to_bech32()
        .map_err(|e| e.to_string())?;
    Ok(BunkerSession {
        client,
        signer,
        user_pubkey,
        bunker_uri,
        client_nsec,
    })
}

pub fn connection_of(session: &BunkerSession) -> BunkerConnection {
    BunkerConnection {
        user_pubkey: session.user_pubkey.to_hex(),
        bunker_uri: session.bunker_uri.clone(),
        client_nsec: session.client_nsec.clone(),
    }
}

fn parse_bunker_uri(uri_str: &str) -> Result<(NostrConnectURI, PublicKey), String> {
    let uri_str = crate::nostr::utils::resolve_secret(uri_str)?;
    let uri =
        NostrConnectURI::parse(uri_str.trim()).map_err(|e| format!("Invalid bunker URI: {e}"))?;
    let remote = match &uri {
        NostrConnectURI::Bunker {
            remote_signer_public_key,
            ..
        } => *remote_signer_public_key,
        NostrConnectURI::Client { .. } => {
            return Err(
                "Expected a bunker:// URI. nostrconnect:// URIs are generated by the app for QR pairing."
                    .to_string(),
            );
        }
    };
    if uri.relays().is_empty() {
        return Err(
            "Bunker URI has no relay. It must contain at least one ?relay=wss://… parameter."
                .to_string(),
        );
    }
    Ok((uri, remote))
}

/// Connect to a `bunker://` signer, or return the cached session.
///
/// `relays` are the *application* relays the returned client should publish
/// to; the signer talks to the relays embedded in the URI.
pub async fn connect(
    uri_str: &str,
    client_nsec: Option<&str>,
    relays: &[String],
) -> Result<BunkerSession, String> {
    connect_with_timeout(uri_str, client_nsec, relays, HANDSHAKE_TIMEOUT).await
}

/// Same as [`connect`] with an explicit handshake timeout.
pub async fn connect_with_timeout(
    uri_str: &str,
    client_nsec: Option<&str>,
    relays: &[String],
    handshake_timeout: Duration,
) -> Result<BunkerSession, String> {
    let (uri, remote) = parse_bunker_uri(uri_str)?;
    let client_keys = parse_client_keys(client_nsec)?;
    let key = session_key(&remote, &client_keys);
    let slot = slot_for(&key).await;
    let mut guard = slot.lock().await;

    if let Some(session) = guard.as_ref() {
        ensure_relays(&session.client, relays).await;
        return Ok(session.clone());
    }

    let mut signer = NostrConnect::new(uri.clone(), client_keys.clone(), REQUEST_TIMEOUT, None)
        .map_err(describe_signer_error)?;
    signer.auth_url_handler(AuthUrlCollector {
        key: client_keys.public_key().to_hex(),
    });

    let mut observer = HandshakeObserver::start(&uri, remote, &client_keys).await;
    let handshake = tokio::time::timeout(handshake_timeout, signer.get_public_key()).await;
    let handshake = match handshake {
        Err(_) => Err("Timed out waiting for the remote signer to approve the connection. Open your signer app and approve this client, then try again.".to_string()),
        Ok(Ok(user_pubkey)) => Ok(user_pubkey),
        Ok(Err(e)) => {
            let signer_error = match observer.as_mut() {
                Some(observer) => observer.signer_error(SIGNER_ERROR_GRACE).await,
                None => None,
            };
            Err(describe_handshake_error(signer_error.as_deref(), e))
        }
    };
    if let Some(observer) = observer {
        observer.stop().await;
    }
    let user_pubkey = handshake?;

    let session = build_session(signer, &client_keys, user_pubkey, relays).await?;
    *guard = Some(session.clone());
    Ok(session)
}

/// Shut down and forget the session for this URI / client key pair.
pub async fn disconnect(uri_str: &str, client_nsec: Option<&str>) -> Result<bool, String> {
    let (_, remote) = parse_bunker_uri(uri_str)?;
    let client_keys = parse_client_keys(client_nsec)?;
    let key = session_key(&remote, &client_keys);
    let slot = SESSIONS.lock().await.remove(&key);
    let Some(slot) = slot else {
        return Ok(false);
    };
    let session = slot.lock().await.take();
    if let Some(session) = session {
        let _ = session.client.shutdown().await;
        session.signer.shutdown().await;
        return Ok(true);
    }
    Ok(false)
}

/// Shut down every cached session (e.g. on app exit).
pub async fn disconnect_all() {
    let slots: Vec<SessionSlot> = SESSIONS.lock().await.drain().map(|(_, s)| s).collect();
    for slot in slots {
        if let Some(session) = slot.lock().await.take() {
            let _ = session.client.shutdown().await;
            session.signer.shutdown().await;
        }
    }
}

/// Whether a live session exists for this URI / client key pair.
pub async fn has_session(uri_str: &str, client_nsec: Option<&str>) -> bool {
    let Ok((_, remote)) = parse_bunker_uri(uri_str) else {
        return false;
    };
    let Ok(client_keys) = parse_client_keys(client_nsec) else {
        return false;
    };
    let key = session_key(&remote, &client_keys);
    let slot = SESSIONS.lock().await.get(&key).cloned();
    match slot {
        Some(slot) => slot.lock().await.is_some(),
        None => false,
    }
}

/// Number of live sessions (for diagnostics / tests).
pub async fn session_count() -> usize {
    let map = SESSIONS.lock().await;
    let mut n = 0;
    for slot in map.values() {
        if slot.lock().await.is_some() {
            n += 1;
        }
    }
    n
}

/// Begin a client-initiated pairing. Show `uri` as a QR code; poll with
/// [`poll_pairing`] until the status is `Connected` or `Failed`.
pub async fn start_pairing(
    relays: &[String],
    app_name: &str,
) -> Result<NostrConnectPairing, String> {
    if relays.is_empty() {
        return Err("At least one relay is required for nostrconnect pairing.".to_string());
    }
    let relay_urls: Vec<RelayUrl> = relays
        .iter()
        .map(|r| RelayUrl::parse(r).map_err(|e| format!("Invalid relay {r}: {e}")))
        .collect::<Result<_, _>>()?;

    let client_keys = Keys::generate();
    let uri = NostrConnectURI::client(client_keys.public_key(), relay_urls, app_name);
    let token = client_keys.public_key().to_hex();
    let client_nsec = client_keys
        .secret_key()
        .to_bech32()
        .map_err(|e| e.to_string())?;

    let mut signer = NostrConnect::new(uri.clone(), client_keys.clone(), REQUEST_TIMEOUT, None)
        .map_err(describe_signer_error)?;
    signer.auth_url_handler(AuthUrlCollector { key: token.clone() });

    let relays_owned = relays.to_vec();
    let task_token = token.clone();
    let handle = tokio::spawn(async move {
        let outcome = match tokio::time::timeout(PAIRING_TIMEOUT, signer.get_public_key()).await {
            Err(_) => PairingStatus::Failed {
                error:
                    "No signer connected within 5 minutes. Generate a new QR code and try again."
                        .to_string(),
            },
            Ok(Err(e)) => PairingStatus::Failed {
                error: describe_signer_error(e),
            },
            Ok(Ok(user_pubkey)) => {
                match build_session(signer, &client_keys, user_pubkey, &relays_owned).await {
                    Ok(session) => match parse_bunker_uri(&session.bunker_uri) {
                        Ok((_, remote)) => {
                            // Register the session only if the pairing is still
                            // wanted; a cancel that raced with us must not leak
                            // a live signer connection into SESSIONS.
                            let mut pairings = PAIRINGS.lock().await;
                            if pairings.contains_key(&task_token) {
                                let key = session_key(&remote, &client_keys);
                                let slot = slot_for(&key).await;
                                *slot.lock().await = Some(session.clone());
                                if let Some(entry) = pairings.get_mut(&task_token) {
                                    entry.0 = PairingStatus::Connected(connection_of(&session));
                                    entry.1 = None;
                                }
                            } else {
                                drop(pairings);
                                let _ = session.client.shutdown().await;
                                session.signer.shutdown().await;
                            }
                            return;
                        }
                        Err(e) => PairingStatus::Failed { error: e },
                    },
                    Err(error) => PairingStatus::Failed { error },
                }
            }
        };
        let mut map = PAIRINGS.lock().await;
        if let Some(entry) = map.get_mut(&task_token) {
            entry.0 = outcome;
            entry.1 = None;
        }
    });

    PAIRINGS.lock().await.insert(
        token.clone(),
        (PairingStatus::Pending, Some(handle.abort_handle())),
    );

    Ok(NostrConnectPairing {
        token,
        uri: uri.to_string(),
        client_nsec,
    })
}

pub async fn poll_pairing(token: &str) -> PairingStatus {
    PAIRINGS
        .lock()
        .await
        .get(token)
        .map(|(status, _)| status.clone())
        .unwrap_or(PairingStatus::Unknown)
}

/// Abandon a pairing. If the signer already connected, that session is kept
/// and is reachable through the `Connected` status returned earlier; otherwise
/// the waiting task is aborted and nothing is left behind.
pub async fn cancel_pairing(token: &str) {
    let removed = PAIRINGS.lock().await.remove(token);
    forget_auth_urls(token);
    if let Some((_, Some(handle))) = removed {
        handle.abort();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn detects_uri_kinds() {
        assert!(is_bunker_uri("bunker://abc?relay=wss://r"));
        assert!(is_bunker_uri("  bunker://abc"));
        assert!(!is_bunker_uri("nsec1abc"));
        assert!(is_nostrconnect_uri("nostrconnect://abc"));
        assert!(is_remote_signer("bunker://x"));
        assert!(is_remote_signer("nostrconnect://x"));
        assert!(!is_remote_signer("nsec1x"));
    }

    #[test]
    fn rejects_bunker_uri_without_relay() {
        let pk = Keys::generate().public_key().to_hex();
        let err = parse_bunker_uri(&format!("bunker://{pk}")).unwrap_err();
        assert!(err.contains("relay"), "{err}");
    }

    #[test]
    fn rejects_nostrconnect_uri_as_bunker() {
        let uri = NostrConnectURI::client(
            Keys::generate().public_key(),
            vec![RelayUrl::parse("wss://r.example").unwrap()],
            "app",
        )
        .to_string();
        assert!(is_nostrconnect_uri(&uri), "{uri}");
        let err = parse_bunker_uri(&uri).unwrap_err();
        assert!(err.contains("bunker://"), "{err}");
    }

    #[test]
    fn rejects_garbage_uri() {
        assert!(parse_bunker_uri("hello").is_err());
        assert!(parse_client_keys(Some("not-a-key")).is_err());
        assert!(parse_client_keys(None).is_ok());
        assert!(parse_client_keys(Some("   ")).is_ok());
    }

    #[test]
    fn session_key_is_stable_per_pair() {
        let remote = Keys::generate().public_key();
        let client = Keys::generate();
        assert_eq!(session_key(&remote, &client), session_key(&remote, &client));
        assert_ne!(
            session_key(&remote, &client),
            session_key(&remote, &Keys::generate())
        );
    }

    #[tokio::test]
    async fn pairing_requires_relays() {
        assert!(start_pairing(&[], "app").await.is_err());
        assert!(start_pairing(&["not a url".into()], "app").await.is_err());
    }

    #[tokio::test]
    async fn pairing_uri_is_nostrconnect_and_cancellable() {
        let pairing = start_pairing(&["wss://relay.example.com".into()], "Yawmiya")
            .await
            .unwrap();
        assert!(
            pairing.uri.starts_with(NOSTRCONNECT_SCHEME),
            "{}",
            pairing.uri
        );
        assert!(pairing.client_nsec.starts_with("nsec1"));
        assert_eq!(poll_pairing(&pairing.token).await, PairingStatus::Pending);
        cancel_pairing(&pairing.token).await;
        assert_eq!(poll_pairing(&pairing.token).await, PairingStatus::Unknown);
    }

    #[test]
    fn auth_urls_are_scoped_and_https_only() {
        {
            let mut map = AUTH_URLS.lock().unwrap();
            map.entry("one".into())
                .or_default()
                .extend(["https://a".to_string(), "file:///etc/passwd".to_string()]);
            map.entry("two".into())
                .or_default()
                .push("https://b".into());
        }
        assert_eq!(take_auth_urls("one"), vec!["https://a".to_string()]);
        assert!(take_auth_urls("one").is_empty());
        assert_eq!(take_auth_urls("two"), vec!["https://b".to_string()]);
        assert!(take_auth_urls("missing").is_empty());
    }

    #[test]
    fn auth_url_token_is_client_pubkey() {
        let keys = Keys::generate();
        let nsec = keys.secret_key().to_bech32().unwrap();
        assert_eq!(
            auth_url_token_for_client(&nsec).unwrap(),
            keys.public_key().to_hex()
        );
        assert!(auth_url_token_for_client("junk").is_err());
    }

    #[test]
    fn signer_error_is_read_even_when_result_is_empty() {
        assert_eq!(
            signer_error_from_response(r#"{"id":"1","result":"","error":"already connected"}"#)
                .as_deref(),
            Some("already connected")
        );
        assert_eq!(
            signer_error_from_response(r#"{"id":"1","result":"ack","error":null}"#),
            None
        );
        assert_eq!(
            signer_error_from_response(r#"{"id":"1","result":"ack","error":"  "}"#),
            None
        );
        assert_eq!(
            signer_error_from_response(
                r#"{"id":"1","result":"auth_url","error":"https://nsec.app/confirm"}"#
            ),
            None
        );
        assert_eq!(signer_error_from_response("not json"), None);
    }

    #[test]
    fn reused_bunker_secret_gets_actionable_message() {
        let library_error =
            "Unexpected response: method=connect, expected=, received=ack".to_string();
        let msg = describe_handshake_error(Some("already connected"), &library_error);
        assert!(msg.starts_with(REUSED_BUNKER_URL_ERROR), "{msg}");
        assert!(msg.contains("already connected"), "{msg}");
        assert!(!msg.contains("Unexpected response"), "{msg}");

        let msg = describe_handshake_error(Some("invalid secret"), &library_error);
        assert!(msg.starts_with(REUSED_BUNKER_URL_ERROR), "{msg}");

        // Without an observed reply the library error still maps to guidance.
        let msg = describe_handshake_error(None, &library_error);
        assert!(msg.contains(REUSED_BUNKER_URL_ERROR), "{msg}");
        assert!(!msg.contains("expected="), "{msg}");
    }

    #[test]
    fn other_signer_errors_are_surfaced_verbatim() {
        let msg = describe_handshake_error(Some("permission denied"), "Unexpected response");
        assert_eq!(msg, "Remote signer error: permission denied");
        let msg = describe_handshake_error(None, "relay unreachable");
        assert_eq!(msg, "Remote signer error: relay unreachable");
    }

    #[test]
    fn timeout_errors_are_user_readable() {
        let msg = describe_signer_error("request timeout");
        assert!(msg.contains("signer app"));
    }
}
