//! Proof that a login credential belongs to the account it is stored under.
//!
//! Every write to the secret store goes through a [`VerifiedCredential`], which
//! can only be built here: a local key proves its owner by deriving the public
//! key, a `bunker://` URI by a NIP-46 session whose remote signer reports the
//! same user. A script in the webview therefore cannot swap an account's
//! signer for one it controls by merely claiming the victim's pubkey.

use std::future::Future;

use nostr_sdk::prelude::{Keys, NostrConnectURI, ToBech32};

use super::account::{SignerType, redact_bunker_uri};
use super::handle::is_handle;
use crate::nostr::bunker;
use crate::nostr::utils::parse_public_key;

/// A credential whose owner has been proven. Fields stay private so nothing
/// outside this module can fabricate one.
#[derive(Debug, Clone)]
pub struct VerifiedCredential {
    pub(super) pubkey: String,
    pub(super) signer: String,
    pub(super) client: Option<String>,
    pub(super) signer_type: SignerType,
    pub(super) remote_signer_uri: Option<String>,
}

impl VerifiedCredential {
    pub fn pubkey(&self) -> &str {
        &self.pubkey
    }

    pub fn signer_type(&self) -> SignerType {
        self.signer_type
    }
}

/// Ask the remote signer behind `uri` (talking as `client_key`) which user it
/// signs for. Reuses the session the login just established, so this is
/// normally a cache hit rather than a new handshake.
pub async fn connected_bunker_owner(uri: String, client_key: String) -> Result<String, String> {
    let session = bunker::connect(&uri, Some(&client_key), &[]).await?;
    Ok(session.user_pubkey.to_hex())
}

/// Verify a login credential with the real NIP-46 check for bunkers.
pub async fn verify_credential(
    signer: &str,
    client_secret: Option<&str>,
    claimed_pubkey: Option<&str>,
) -> Result<VerifiedCredential, String> {
    verify_credential_with(
        signer,
        client_secret,
        claimed_pubkey,
        connected_bunker_owner,
    )
    .await
}

/// [`verify_credential`] with a pluggable bunker owner lookup (for tests).
pub async fn verify_credential_with<F, Fut>(
    signer: &str,
    client_secret: Option<&str>,
    claimed_pubkey: Option<&str>,
    bunker_owner: F,
) -> Result<VerifiedCredential, String>
where
    F: FnOnce(String, String) -> Fut,
    Fut: Future<Output = Result<String, String>>,
{
    let signer = signer.trim();
    if is_handle(signer) {
        return Err("This account's key is already in secure storage".to_string());
    }
    let client = normalise_client(client_secret)?;
    if bunker::is_remote_signer(signer) {
        verify_bunker(signer, client, claimed_pubkey, bunker_owner).await
    } else {
        verify_local(signer, client, claimed_pubkey)
    }
}

fn normalise_client(client_secret: Option<&str>) -> Result<Option<String>, String> {
    let Some(client) = client_secret.map(str::trim).filter(|c| !c.is_empty()) else {
        return Ok(None);
    };
    if is_handle(client) {
        return Err("The client key is already in secure storage".to_string());
    }
    Keys::parse(client).map_err(|e| format!("Invalid client key: {e}"))?;
    Ok(Some(client.to_string()))
}

pub(super) fn verify_local(
    signer: &str,
    client: Option<String>,
    claimed_pubkey: Option<&str>,
) -> Result<VerifiedCredential, String> {
    let keys = Keys::parse(signer).map_err(|e| format!("Invalid private key: {e}"))?;
    let derived = keys.public_key().to_hex();
    if let Some(claimed) = claimed_pubkey
        && parse_public_key(claimed)?.to_hex() != derived
    {
        return Err("The private key does not belong to this account".to_string());
    }
    Ok(VerifiedCredential {
        pubkey: derived,
        signer: signer.to_string(),
        client,
        signer_type: SignerType::Local,
        remote_signer_uri: None,
    })
}

async fn verify_bunker<F, Fut>(
    uri: &str,
    client: Option<String>,
    claimed_pubkey: Option<&str>,
    bunker_owner: F,
) -> Result<VerifiedCredential, String>
where
    F: FnOnce(String, String) -> Fut,
    Fut: Future<Output = Result<String, String>>,
{
    if !bunker::is_bunker_uri(uri) {
        return Err("Only bunker:// URIs can be stored for a remote signer".to_string());
    }
    NostrConnectURI::parse(uri).map_err(|e| format!("Invalid bunker URI: {e}"))?;
    let claimed = claimed_pubkey.ok_or("A remote signer account needs its public key")?;
    let claimed = parse_public_key(claimed)?.to_hex();
    let client = client.ok_or("A remote signer account needs its client key")?;

    let owner = bunker_owner(uri.to_string(), client.clone())
        .await
        .map_err(|e| format!("Could not confirm the remote signer: {e}"))?;
    let owner = parse_public_key(&owner)?.to_hex();
    if owner != claimed {
        return Err(format!(
            "The remote signer signs for {} instead of this account ({}); nothing was stored",
            short_npub(&owner),
            short_npub(&claimed)
        ));
    }
    Ok(VerifiedCredential {
        pubkey: claimed,
        signer: uri.to_string(),
        client: Some(client),
        signer_type: SignerType::Bunker,
        remote_signer_uri: Some(redact_bunker_uri(uri)),
    })
}

/// `npub1abcd…wxyz` for a hex public key (falls back to shortened hex).
pub fn short_npub(pubkey_hex: &str) -> String {
    let full = parse_public_key(pubkey_hex)
        .ok()
        .and_then(|pk| pk.to_bech32().ok())
        .unwrap_or_else(|| pubkey_hex.to_string());
    if full.len() <= 14 {
        return full;
    }
    let tail = &full[full.len() - 4..];
    let head_len = if full.starts_with("npub1") { 9 } else { 8 };
    format!("{}…{tail}", &full[..head_len])
}

#[cfg(test)]
mod tests {
    use super::*;

    fn bunker_uri(remote: &Keys) -> String {
        format!(
            "bunker://{}?relay=wss%3A%2F%2Frelay.example&secret=onetime",
            remote.public_key().to_hex()
        )
    }

    fn nsec() -> String {
        Keys::generate().secret_key().to_bech32().unwrap()
    }

    async fn owner_is(pk: String) -> Result<String, String> {
        Ok(pk)
    }

    async fn never(_: String, _: String) -> Result<String, String> {
        panic!("must not connect")
    }

    #[tokio::test]
    async fn bunker_owned_by_the_claimed_user_is_verified() {
        let user = Keys::generate().public_key().to_hex();
        let client = nsec();
        let uri = bunker_uri(&Keys::generate());
        let owner = user.clone();
        let verified = verify_credential_with(&uri, Some(&client), Some(&user), |u, c| {
            assert_eq!(u, uri);
            assert_eq!(c, client);
            owner_is(owner)
        })
        .await
        .unwrap();
        assert_eq!(verified.pubkey(), user);
        assert_eq!(verified.signer_type(), SignerType::Bunker);
        assert!(!verified.remote_signer_uri.unwrap().contains("secret"));
    }

    #[tokio::test]
    async fn bunker_owned_by_someone_else_is_refused() {
        let victim = Keys::generate().public_key().to_hex();
        let attacker = Keys::generate().public_key().to_hex();
        let uri = bunker_uri(&Keys::generate());
        let err = verify_credential_with(&uri, Some(&nsec()), Some(&victim), |_, _| {
            owner_is(attacker)
        })
        .await
        .unwrap_err();
        assert!(err.contains("signs for npub1"), "{err}");
        assert!(err.contains("nothing was stored"), "{err}");
    }

    #[tokio::test]
    async fn unreachable_bunker_is_refused() {
        let user = Keys::generate().public_key().to_hex();
        let uri = bunker_uri(&Keys::generate());
        let err = verify_credential_with(&uri, Some(&nsec()), Some(&user), |_, _| async {
            Err::<String, String>("timeout".to_string())
        })
        .await
        .unwrap_err();
        assert!(err.contains("Could not confirm the remote signer"), "{err}");
    }

    #[tokio::test]
    async fn bunker_needs_pubkey_and_client_key_before_any_lookup() {
        let uri = bunker_uri(&Keys::generate());
        let user = Keys::generate().public_key().to_hex();
        let err = verify_credential_with(&uri, Some(&nsec()), None, never)
            .await
            .unwrap_err();
        assert!(err.contains("public key"), "{err}");
        let err = verify_credential_with(&uri, None, Some(&user), never)
            .await
            .unwrap_err();
        assert!(err.contains("client key"), "{err}");
        let err = verify_credential_with("nostrconnect://abc?relay=wss://r", None, None, never)
            .await
            .unwrap_err();
        assert!(err.contains("bunker://"), "{err}");
    }

    #[tokio::test]
    async fn local_keys_prove_themselves() {
        let keys = Keys::generate();
        let secret = keys.secret_key().to_bech32().unwrap();
        let v = verify_credential_with(&secret, None, None, never)
            .await
            .unwrap();
        assert_eq!(v.pubkey(), keys.public_key().to_hex());
        let other = Keys::generate().public_key().to_hex();
        let err = verify_credential_with(&secret, None, Some(&other), never)
            .await
            .unwrap_err();
        assert!(err.contains("does not belong"), "{err}");
    }

    #[tokio::test]
    async fn refuses_handles_and_bad_client_keys() {
        let pk = Keys::generate().public_key().to_hex();
        for (signer, client) in [
            (format!("keyref:{pk}"), None),
            (nsec(), Some(format!("keyref:{pk}:client"))),
            (nsec(), Some("nope".to_string())),
            ("hello".to_string(), None),
        ] {
            assert!(
                verify_credential_with(&signer, client.as_deref(), None, never)
                    .await
                    .is_err(),
                "{signer} / {client:?}"
            );
        }
    }

    #[test]
    fn short_npub_keeps_prefix_and_tail() {
        let keys = Keys::generate();
        let npub = keys.public_key().to_bech32().unwrap();
        let short = short_npub(&keys.public_key().to_hex());
        assert!(short.starts_with(&npub[..9]), "{short}");
        assert!(short.ends_with(&npub[npub.len() - 4..]), "{short}");
        assert!(short.contains('…'));
        assert_eq!(short_npub("abc"), "abc");
    }
}
