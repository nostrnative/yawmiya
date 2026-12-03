//! Tauri command handlers for the inlined nostrnative plugin.
//!
//! Inlined from upstream `tauri-plugin-nostrnative` (calendar + profile + keys
//! features only). To re-extract, see the note in this module's README.

use crate::nostr::bunker;
use crate::nostr::calendar;
use crate::nostr::keys;
use crate::nostr::messages;
use crate::nostr::models::{
    CalendarContactListRequest, CalendarEventRequest, CalendarEventResponse, CalendarRequest,
    Contact, DecryptEventRequest, DecryptedEventFields, PnsDerivedKeys, UserProfile,
};
use crate::nostr::profile;

// ---------- keys ----------

#[tauri::command]
pub async fn hex_to_npub(hex: String) -> Result<String, String> {
    keys::hex_to_npub(&hex)
}

#[tauri::command]
pub async fn npub_to_hex(npub: String) -> Result<String, String> {
    keys::npub_to_hex(&npub)
}

#[tauri::command]
pub async fn nsec_to_hex(nsec: String) -> Result<String, String> {
    keys::nsec_to_hex(&nsec)
}

#[tauri::command]
pub async fn generate_new_nsec() -> String {
    keys::generate_new_nsec()
}

#[tauri::command]
pub async fn parse_pubkey(pubkey: String) -> Result<String, String> {
    keys::parse_pubkey(&pubkey)
}

#[tauri::command]
pub async fn verify_nsec(nsec: String, client_nsec: Option<String>) -> Result<String, String> {
    keys::verify_nsec(&nsec, client_nsec.as_deref()).await
}

// ---------- NIP-46 remote signer ----------

#[tauri::command]
pub async fn bunker_connect(
    uri: String,
    client_nsec: Option<String>,
) -> Result<bunker::BunkerConnection, String> {
    // The returned connection carries the client key in clear, so refuse
    // stored-account handles: they must never be turned back into secrets.
    let inputs = [Some(uri.as_str()), client_nsec.as_deref()];
    if inputs
        .into_iter()
        .flatten()
        .any(crate::secrets::handle::is_handle)
    {
        return Err("bunker_connect only accepts a new bunker:// login".to_string());
    }
    let session = bunker::connect(&uri, client_nsec.as_deref(), &[]).await?;
    Ok(bunker::connection_of(&session))
}

#[tauri::command]
pub async fn bunker_disconnect(uri: String, client_nsec: Option<String>) -> Result<bool, String> {
    bunker::disconnect(&uri, client_nsec.as_deref()).await
}

/// Drain `auth_url` challenges for a pairing (`token`) or a bunker login
/// (`client_nsec`). Only https URLs are returned.
#[tauri::command]
pub async fn bunker_take_auth_urls(
    token: Option<String>,
    client_nsec: Option<String>,
) -> Result<Vec<String>, String> {
    let key = match (token, client_nsec) {
        (Some(t), _) => t,
        (None, Some(nsec)) => bunker::auth_url_token_for_client(&nsec)?,
        (None, None) => return Err("token or client_nsec is required".to_string()),
    };
    Ok(bunker::take_auth_urls(&key))
}

#[tauri::command]
pub async fn nostrconnect_start(
    relays: Vec<String>,
    app_name: Option<String>,
) -> Result<bunker::NostrConnectPairing, String> {
    bunker::start_pairing(&relays, app_name.as_deref().unwrap_or("Yawmiya")).await
}

#[tauri::command]
pub async fn nostrconnect_poll(token: String) -> bunker::PairingStatus {
    bunker::poll_pairing(&token).await
}

#[tauri::command]
pub async fn nostrconnect_cancel(token: String) {
    bunker::cancel_pairing(&token).await
}

// ---------- calendar ----------

#[tauri::command]
pub async fn derive_calendar_keys(device_key_hex: String) -> Result<PnsDerivedKeys, String> {
    calendar::derive_calendar_keys_core(&device_key_hex)
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn fetch_calendar_events(
    pubkey: String,
    key: Option<String>,
    relays: Vec<String>,
    range_start: Option<i64>,
    range_end: Option<i64>,
    authors: Option<Vec<String>>,
    client_nsec: Option<String>,
    filters: Option<Vec<serde_json::Value>>,
) -> Result<Vec<CalendarEventResponse>, String> {
    calendar::fetch_calendar_events_core(
        &pubkey,
        key.as_deref(),
        &relays,
        range_start,
        range_end,
        authors,
        client_nsec.as_deref(),
        filters,
    )
    .await
}

#[tauri::command]
pub async fn publish_batch_calendar_events(
    key: String,
    relays: Vec<String>,
    events: Vec<CalendarEventRequest>,
    client_nsec: Option<String>,
) -> Result<Vec<String>, String> {
    calendar::publish_batch_calendar_events_core(&key, &relays, events, client_nsec.as_deref())
        .await
}

#[tauri::command]
pub async fn publish_calendar_event(
    key: String,
    relays: Vec<String>,
    event_data: CalendarEventRequest,
    client_nsec: Option<String>,
) -> Result<String, String> {
    calendar::publish_batch_calendar_events_core(
        &key,
        &relays,
        vec![event_data],
        client_nsec.as_deref(),
    )
    .await
    .map(|v| v.first().cloned().unwrap_or_default())
}

#[tauri::command]
pub async fn delete_calendar_event(
    key: String,
    relays: Vec<String>,
    event_ids: Vec<String>,
    client_nsec: Option<String>,
) -> Result<String, String> {
    calendar::delete_calendar_event_core(&key, &relays, event_ids, client_nsec.as_deref()).await
}

#[tauri::command]
pub async fn fetch_calendars(
    pubkey: String,
    relays: Vec<String>,
) -> Result<Vec<CalendarEventResponse>, String> {
    calendar::fetch_calendars_core(&pubkey, &relays).await
}

#[tauri::command]
pub async fn publish_calendar(
    key: String,
    relays: Vec<String>,
    calendar: CalendarRequest,
    client_nsec: Option<String>,
) -> Result<String, String> {
    calendar::publish_calendar_core(&key, &relays, calendar, client_nsec.as_deref()).await
}

#[tauri::command]
pub async fn delete_calendar(
    key: String,
    relays: Vec<String>,
    identifier: String,
    client_nsec: Option<String>,
) -> Result<String, String> {
    calendar::delete_calendar_core(&key, &relays, identifier, client_nsec.as_deref()).await
}

#[tauri::command]
pub async fn fetch_calendar_contact_lists(
    pubkey: String,
    key: Option<String>,
    relays: Vec<String>,
    client_nsec: Option<String>,
) -> Result<Vec<CalendarEventResponse>, String> {
    calendar::fetch_calendar_contact_lists_core(
        &pubkey,
        key.as_deref(),
        &relays,
        client_nsec.as_deref(),
    )
    .await
}

#[tauri::command]
pub async fn publish_calendar_contact_list(
    key: String,
    relays: Vec<String>,
    request: CalendarContactListRequest,
    client_nsec: Option<String>,
) -> Result<String, String> {
    calendar::publish_calendar_contact_list_core(&key, &relays, request, client_nsec.as_deref())
        .await
}

#[tauri::command]
pub async fn decrypt_private_events(
    key: String,
    relays: Vec<String>,
    events: Vec<DecryptEventRequest>,
    client_nsec: Option<String>,
) -> Result<Vec<DecryptedEventFields>, String> {
    calendar::decrypt_private_events_core(&key, &relays, events, client_nsec.as_deref()).await
}

#[tauri::command]
pub async fn fetch_rsvps(
    event_coordinate: String,
    relays: Vec<String>,
) -> Result<Vec<CalendarEventResponse>, String> {
    calendar::rsvp::fetch_rsvps_core(&event_coordinate, &relays).await
}

#[tauri::command]
pub async fn fetch_user_rsvps(
    pubkey: String,
    relays: Vec<String>,
) -> Result<Vec<CalendarEventResponse>, String> {
    calendar::rsvp::fetch_user_rsvps_core(&pubkey, &relays).await
}

#[tauri::command]
pub async fn fetch_received_rsvps(
    pubkey: String,
    relays: Vec<String>,
) -> Result<Vec<CalendarEventResponse>, String> {
    calendar::rsvp::fetch_received_rsvps_core(&pubkey, &relays).await
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn publish_rsvp(
    key: String,
    relays: Vec<String>,
    event_coordinate: String,
    status: String,
    event_author: Option<String>,
    client_nsec: Option<String>,
    fb: Option<String>,
    content: Option<String>,
) -> Result<String, String> {
    calendar::rsvp::publish_rsvp_core(
        &key,
        &relays,
        event_coordinate,
        status,
        event_author,
        client_nsec.as_deref(),
        fb,
        content,
    )
    .await
}

// ---------- profile ----------

#[tauri::command]
pub async fn fetch_profiles(
    pubkeys: Vec<String>,
    relays: Vec<String>,
) -> Result<Vec<UserProfile>, String> {
    profile::fetch_profiles_core(pubkeys, &relays).await
}

/// Relays an account advertises: its NIP-65 relay list (kind 10002, read and
/// write markers alike), the subset of that list it reads from (read marker
/// or no marker; where others deliver events that mention it) and its NIP-17
/// DM inbox relays (kind 10050). `unreachable_relays` are the relays of those
/// lists that did not accept a connection within `RELAY_PROBE_TIMEOUT`.
#[derive(Debug, Default, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AccountRelayLists {
    pub nip65_relays: Vec<String>,
    pub nip65_read_relays: Vec<String>,
    pub inbox_relays: Vec<String>,
    pub unreachable_relays: Vec<String>,
}

/// How long a listed relay gets to accept a connection before
/// `fetch_relay_lists` reports it as unreachable.
const RELAY_PROBE_TIMEOUT: std::time::Duration = std::time::Duration::from_secs(3);

/// The relays among `relays` that do not accept a connection within
/// `RELAY_PROBE_TIMEOUT`. All are tried at once, so this takes at most that
/// long.
async fn unreachable_relays(relays: &[String]) -> Vec<String> {
    let client = nostr_sdk::Client::default();
    let mut unreachable = Vec::new();
    for relay in relays {
        if client.add_relay(relay).await.is_err() {
            unreachable.push(relay.clone());
        }
    }
    let output = client.try_connect(RELAY_PROBE_TIMEOUT).await;
    client.shutdown().await;
    unreachable.extend(output.failed.into_keys().map(|url| url.to_string()));
    unreachable
}

/// Fetch the newest kind 10002 and kind 10050 events of `pubkey` from
/// `relays`. Relays that fail to parse or connect are skipped so one dead
/// relay cannot hide the lists held by the others. The relays the lists name
/// are then probed so discovery can leave out the ones that are down.
#[tauri::command]
pub async fn fetch_relay_lists(
    pubkey: String,
    relays: Vec<String>,
) -> Result<AccountRelayLists, String> {
    use nostr_sdk::prelude::*;

    let author = crate::nostr::utils::parse_public_key(&pubkey)?;
    let client = Client::default();
    for relay in &relays {
        if let Err(e) = client.add_relay(relay).await {
            eprintln!("[relays] skipping {relay}: {e}");
        }
    }
    client.connect().await;

    let filter = Filter::new()
        .author(author)
        .kinds([Kind::RelayList, Kind::InboxRelays]);
    let fetched = client
        .fetch_events(filter, std::time::Duration::from_secs(8))
        .await;
    client.shutdown().await;
    let events = fetched.map_err(|e| e.to_string())?;

    let newest = |kind: Kind| {
        events
            .iter()
            .filter(|e| e.kind == kind)
            .max_by_key(|e| e.created_at)
    };
    let mut lists = AccountRelayLists::default();
    if let Some(event) = newest(Kind::RelayList) {
        for (url, metadata) in nip65::extract_relay_list(event) {
            if !matches!(metadata, Some(RelayMetadata::Write)) {
                lists.nip65_read_relays.push(url.to_string());
            }
            lists.nip65_relays.push(url.to_string());
        }
    }
    if let Some(event) = newest(Kind::InboxRelays) {
        lists.inbox_relays = event
            .tags
            .iter()
            .filter_map(|tag| match tag.as_standardized() {
                Some(TagStandard::Relay(url)) => Some(url.to_string()),
                _ => None,
            })
            .collect();
    }
    let mut listed = lists.nip65_relays.clone();
    for relay in &lists.inbox_relays {
        if !listed.contains(relay) {
            listed.push(relay.clone());
        }
    }
    if !listed.is_empty() {
        lists.unreachable_relays = unreachable_relays(&listed).await;
    }
    Ok(lists)
}

#[tauri::command]
pub async fn fetch_contact_list(
    pubkey: String,
    relays: Vec<String>,
) -> Result<Vec<Contact>, String> {
    profile::fetch_contact_list_core(&pubkey, &relays).await
}

#[tauri::command]
pub async fn update_contact_list(
    nsec: String,
    relays: Vec<String>,
    contacts: Vec<Contact>,
    client_nsec: Option<String>,
) -> Result<String, String> {
    profile::update_contact_list_core(&nsec, &relays, contacts, client_nsec.as_deref()).await
}

// ---------- messages ----------

#[tauri::command]
pub async fn send_direct_message(
    nsec: String,
    receiver_pubkey: String,
    message: String,
    relays: Vec<String>,
    client_nsec: Option<String>,
) -> Result<String, String> {
    messages::send_direct_message_core(
        &nsec,
        &receiver_pubkey,
        &message,
        &relays,
        client_nsec.as_deref(),
    )
    .await
}

// ---------- broadcast ----------

/// Kinds `broadcast_account_events` copies: NIP-52 calendars and calendar
/// events, RSVPs, deletions (so deleted events stay deleted on the target
/// relays) and the account's relay lists.
const BROADCAST_KINDS: [u16; 7] = [31922, 31923, 31924, 31925, 5, 10002, 10050];
const BROADCAST_CONNECT_TIMEOUT: std::time::Duration = std::time::Duration::from_secs(5);
const BROADCAST_FETCH_TIMEOUT: std::time::Duration = std::time::Duration::from_secs(10);
/// Bounds the whole send phase; events still unacknowledged then count as
/// failed for the relays that did not accept them.
const BROADCAST_SEND_DEADLINE: std::time::Duration = std::time::Duration::from_secs(45);
const BROADCAST_SENDS_IN_FLIGHT: usize = 8;

#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RelayBroadcastResult {
    pub relay: String,
    pub accepted: usize,
    pub failed: usize,
}

#[derive(Debug, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BroadcastSummary {
    pub events_found: usize,
    pub relays: Vec<RelayBroadcastResult>,
}

/// The events of `author` worth re-sending: only `BROADCAST_KINDS`, the newest
/// version of each replaceable/addressable coordinate (ties go to the lowest
/// id, as in NIP-01), every deletion, and nothing those deletions remove.
/// Sorted oldest first.
pub fn latest_broadcast_events(
    author: &nostr_sdk::PublicKey,
    events: impl IntoIterator<Item = nostr_sdk::Event>,
) -> Vec<nostr_sdk::Event> {
    use nostr_sdk::prelude::*;
    use std::collections::{HashMap, HashSet};

    let mut latest: HashMap<(Kind, String), Event> = HashMap::new();
    let mut by_id: HashMap<EventId, Event> = HashMap::new();
    for event in events {
        if event.pubkey != *author || !BROADCAST_KINDS.contains(&event.kind.as_u16()) {
            continue;
        }
        let Some(coordinate) = event.coordinate() else {
            by_id.insert(event.id, event);
            continue;
        };
        let key = (
            *coordinate.kind,
            coordinate.identifier.unwrap_or_default().to_string(),
        );
        match latest.get(&key) {
            Some(kept)
                if (kept.created_at, std::cmp::Reverse(kept.id))
                    >= (event.created_at, std::cmp::Reverse(event.id)) => {}
            _ => {
                latest.insert(key, event);
            }
        }
    }

    let deletions: Vec<&Event> = by_id
        .values()
        .filter(|e| e.kind == Kind::EventDeletion)
        .collect();
    let deleted_ids: HashSet<EventId> = deletions
        .iter()
        .flat_map(|d| d.tags.event_ids().copied())
        .collect();
    let is_deleted = |event: &Event| {
        if deleted_ids.contains(&event.id) {
            return true;
        }
        let identifier = event.tags.identifier().unwrap_or_default();
        deletions.iter().any(|d| {
            d.created_at >= event.created_at
                && d.tags.coordinates().any(|c| {
                    c.kind == event.kind && c.public_key == *author && c.identifier == identifier
                })
        })
    };
    let mut kept: Vec<Event> = latest
        .values()
        .chain(by_id.values().filter(|e| e.kind != Kind::EventDeletion))
        .filter(|e| !is_deleted(e))
        .chain(deletions.iter().copied())
        .cloned()
        .collect();
    kept.sort_by_key(|e| (e.created_at, e.id));
    kept
}

/// Copy the account's own, already signed calendar events (see
/// `BROADCAST_KINDS`) found on `source_relays` to every `target_relays` relay,
/// unchanged. No signer is involved, so this works for local-key and bunker
/// accounts alike. Unreachable relays are skipped; every phase is bounded so
/// a dead relay cannot hang the caller.
#[tauri::command]
pub async fn broadcast_account_events(
    pubkey: String,
    source_relays: Vec<String>,
    target_relays: Vec<String>,
) -> Result<BroadcastSummary, String> {
    use nostr_sdk::prelude::*;
    use std::collections::HashMap;

    let author = crate::nostr::utils::parse_public_key(&pubkey)?;
    if target_relays.is_empty() {
        return Err("No relays to broadcast to".to_string());
    }

    let source = Client::default();
    for relay in &source_relays {
        if let Err(e) = source.add_relay(relay).await {
            eprintln!("[broadcast] skipping source {relay}: {e}");
        }
    }
    source.try_connect(BROADCAST_CONNECT_TIMEOUT).await;
    let kinds = BROADCAST_KINDS.map(Kind::from);
    let fetched = source
        .fetch_events(
            Filter::new().author(author).kinds(kinds),
            BROADCAST_FETCH_TIMEOUT,
        )
        .await;
    source.shutdown().await;
    let events = latest_broadcast_events(&author, fetched.map_err(|e| e.to_string())?);
    let events_found = events.len();

    let mut targets: Vec<(String, Option<RelayUrl>)> = Vec::new();
    for relay in target_relays {
        if targets.iter().any(|(r, _)| *r == relay) {
            continue;
        }
        let url = RelayUrl::parse(&relay).ok();
        targets.push((relay, url));
    }
    let mut accepted: HashMap<RelayUrl, usize> = HashMap::new();
    if events_found > 0 {
        let sink = Client::default();
        for url in targets.iter().filter_map(|(_, url)| url.as_ref()) {
            if let Err(e) = sink.add_relay(url).await {
                eprintln!("[broadcast] skipping target {url}: {e}");
            }
        }
        // A relay that did not connect would hold every send until its OK
        // timeout, so only connected relays get events. Each relay runs its
        // own pipeline: a slow relay cannot delay the others.
        let connected = sink.try_connect(BROADCAST_CONNECT_TIMEOUT).await.success;
        let events = std::sync::Arc::new(events);
        let mut pipelines = tokio::task::JoinSet::new();
        for url in connected {
            let (sink, events) = (sink.clone(), events.clone());
            pipelines.spawn(async move {
                let mut ok = 0;
                let send_all = async {
                    for chunk in events.chunks(BROADCAST_SENDS_IN_FLIGHT) {
                        let mut sends = tokio::task::JoinSet::new();
                        for event in chunk {
                            let (sink, url, event) = (sink.clone(), url.clone(), event.clone());
                            sends.spawn(async move { sink.send_event_to([url], &event).await });
                        }
                        while let Some(sent) = sends.join_next().await {
                            if matches!(sent, Ok(Ok(output)) if !output.success.is_empty()) {
                                ok += 1;
                            }
                        }
                    }
                };
                if tokio::time::timeout(BROADCAST_SEND_DEADLINE, send_all)
                    .await
                    .is_err()
                {
                    eprintln!("[broadcast] send deadline reached for {url}");
                }
                (url, ok)
            });
        }
        while let Some(pipeline) = pipelines.join_next().await {
            if let Ok((url, ok)) = pipeline {
                accepted.insert(url, ok);
            }
        }
        sink.shutdown().await;
    }

    let relays = targets
        .into_iter()
        .map(|(relay, url)| {
            let ok = url.and_then(|u| accepted.get(&u).copied()).unwrap_or(0);
            RelayBroadcastResult {
                relay,
                accepted: ok,
                failed: events_found - ok,
            }
        })
        .collect();
    Ok(BroadcastSummary {
        events_found,
        relays,
    })
}
