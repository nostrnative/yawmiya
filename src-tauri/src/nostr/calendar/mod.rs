pub mod calendar_sync;
pub mod rsvp;

use ::hkdf::Hkdf;
use nostr_sdk::prelude::*;
use sha2::Sha256;
use std::borrow::Cow;
use std::time::Duration;

use crate::nostr::models::{
    CalendarEventRequest, CalendarEventResponse, CalendarRequest, DecryptEventRequest,
    DecryptedEventFields, PnsDerivedKeys,
};
use crate::nostr::utils::{get_client, get_connected_client, get_event_bech32, parse_public_key};

const SALT: &[u8] = b"app-sync-v1";

fn derive_pns_key_raw(device_key: &[u8]) -> [u8; 32] {
    let hk = Hkdf::<Sha256>::new(Some(SALT), device_key);
    let mut okm = [0u8; 32];
    hk.expand(&[], &mut okm)
        .expect("32 bytes is a valid length");
    okm
}

pub fn derive_calendar_keys_core(device_key_hex: &str) -> Result<PnsDerivedKeys, String> {
    let device_key_hex = device_key_hex.trim().trim_matches('"').trim_matches('\'');

    if device_key_hex.is_empty() {
        return Err("Device key cannot be empty".to_string());
    }

    let device_key_bytes: [u8; 32] = if device_key_hex.starts_with("nsec") {
        let keys = Keys::parse(device_key_hex).map_err(|e| e.to_string())?;
        keys.secret_key().to_secret_bytes()
    } else {
        let hex_str = device_key_hex.strip_prefix("0x").unwrap_or(device_key_hex);
        hex::decode(hex_str)
            .map_err(|e| format!("Hex decode failed: {}. Ensure you are passing a 64-character hex string (32 bytes) or an nsec.", e))?
            .try_into()
            .map_err(|_| "Invalid key length: expected 32 bytes (64 hex characters)".to_string())?
    };

    let pns_key_bytes = derive_pns_key_raw(&device_key_bytes);
    let keys = Keys::parse(&hex::encode(pns_key_bytes)).map_err(|e| e.to_string())?;

    let Ok(secret_key) = keys.secret_key().to_bech32();
    Ok(PnsDerivedKeys {
        public_key: keys.public_key().to_hex(),
        secret_key,
    })
}

#[allow(clippy::too_many_arguments)]
pub async fn fetch_calendar_events_core(
    pubkey: &str,
    _key: Option<&str>,
    relays: &[String],
    _range_start: Option<i64>,
    _range_end: Option<i64>,
    authors: Option<Vec<String>>,
    client_nsec: Option<&str>,
    filters: Option<Vec<serde_json::Value>>,
) -> Result<Vec<CalendarEventResponse>, String> {
    let public_key = parse_public_key(pubkey)?;

    let app_keys = if let Some(nsec) = crate::nostr::utils::resolve_optional_secret(client_nsec)? {
        Keys::parse(&nsec).map_err(|e| {
            eprintln!("[bunker] client_nsec parse error: {e}");
            e.to_string()
        })?
    } else {
        Keys::generate()
    };
    let (client, connected_relays) = get_connected_client(&app_keys, relays).await?;

    let mut authors_pks = vec![public_key];
    if let Some(auths) = &authors {
        for a in auths {
            if let Ok(pk) = PublicKey::from_hex(a)
                && !authors_pks.contains(&pk)
            {
                authors_pks.push(pk);
            }
        }
    }

    let mut final_filters = Vec::new();

    if let Some(custom_filters) = filters {
        for f in custom_filters.iter() {
            match serde_json::from_value::<Filter>(f.clone()) {
                Ok(filter) => final_filters.push(filter),
                Err(e) => return Err(format!("Invalid filter {f}: {e}")),
            }
        }
    }

    // No explicit filters: fetch the authors' calendar events plus events
    // where the user is tagged as a participant.
    if final_filters.is_empty() {
        let kinds = [Kind::from(31922), Kind::from(31923)];
        final_filters.push(Filter::new().authors(authors_pks.clone()).kinds(kinds));
        final_filters.push(Filter::new().kinds(kinds).pubkey(public_key));
    }

    // One REQ carrying every filter: sequential REQs made each later filter
    // wait the full timeout on relays that had dropped in the meantime.
    // The pool de-duplicates events by id across filters and relays.
    let events = client
        .pool()
        .fetch_events_from(
            connected_relays,
            final_filters,
            Duration::from_secs(10),
            ReqExitPolicy::ExitOnEOSE,
        )
        .await
        .map_err(|e| e.to_string())?;

    let mut response = Vec::new();
    for e in events {
        let mut is_private = false;
        let mut start_tzid: Option<String> = None;
        let mut end_tzid: Option<String> = None;

        for tag in e.tags.iter() {
            let t = tag.clone().to_vec();
            if t.len() >= 2 {
                if t[0] == "private" {
                    is_private = true;
                } else if t[0] == "start_tzid" {
                    start_tzid = Some(t[1].clone());
                } else if t[0] == "end_tzid" {
                    end_tzid = Some(t[1].clone());
                }
            }
        }

        // For private events, pass through raw encrypted data as-is (no decryption).
        // Decryption happens later via decrypt_private_events_core.
        let final_content = e.content.to_string();

        let mut response_tags = e
            .tags
            .iter()
            .map(|t| t.clone().to_vec())
            .collect::<Vec<_>>();

        // Ensure timezone tags are included in the response if they exist
        if let Some(start_tz) = &start_tzid {
            response_tags.retain(|tag| tag.is_empty() || tag[0] != "start_tzid");
            response_tags.push(vec!["start_tzid".to_string(), start_tz.clone()]);
        }
        if let Some(end_tz) = &end_tzid {
            response_tags.retain(|tag| tag.is_empty() || tag[0] != "end_tzid");
            response_tags.push(vec!["end_tzid".to_string(), end_tz.clone()]);
        }

        response.push(CalendarEventResponse {
            id: e.id.to_hex(),
            pubkey: e.pubkey.to_hex(),
            created_at: e.created_at.as_secs() as i64,
            kind: e.kind.as_u16(),
            tags: response_tags,
            content: final_content,
            is_private,
            bech32: Some(get_event_bech32(&e, Some(relays.to_vec()))),
            private_tags: None,
            calendar_contacts: None,
        });
    }

    Ok(response)
}

pub async fn publish_batch_calendar_events_core(
    key: &str,
    relays: &[String],
    events: Vec<CalendarEventRequest>,
    client_nsec: Option<&str>,
) -> Result<Vec<String>, String> {
    let client = crate::nostr::utils::get_client_with_signer(key, relays, client_nsec).await?;
    let my_public_key = client.public_key().await.map_err(|e| e.to_string())?;

    let mut event_ids = Vec::new();

    for event_data in events {
        let kind = if event_data.is_all_day {
            Kind::from(31922)
        } else {
            Kind::from(31923)
        };

        // For date-based events (kind 31922), use YYYY-MM-DD strings per NIP-52
        let start_tag_value = if event_data.is_all_day {
            event_data
                .start_date
                .clone()
                .unwrap_or_else(|| event_data.start.to_string())
        } else {
            event_data.start.to_string()
        };

        let mut tags = vec![
            Tag::identifier(&event_data.identifier),
            Tag::custom(
                TagKind::Custom(Cow::Borrowed("start")),
                vec![start_tag_value],
            ),
        ];

        // For time-based events (kind 31923), add uppercase D tag(s) per NIP-52
        // for day-granularity calendar queries: floor(unix_seconds / 86400)
        if !event_data.is_all_day {
            let start_day = event_data.start / 86400;
            tags.push(Tag::custom(
                TagKind::Custom(Cow::Borrowed("D")),
                vec![start_day.to_string()],
            ));

            // For multi-day events, add D tag for the end day too
            if let Some(end_ts) = event_data.end {
                let end_day = end_ts / 86400;
                if end_day != start_day {
                    tags.push(Tag::custom(
                        TagKind::Custom(Cow::Borrowed("D")),
                        vec![end_day.to_string()],
                    ));
                }
            }
        }
        let content = if event_data.is_private.unwrap_or(false) {
            tags.push(Tag::custom(
                TagKind::Custom(Cow::Borrowed("private")),
                vec!["true".to_string()],
            ));

            let signer = client.signer().await.map_err(|e| e.to_string())?;

            // Encrypt title and store in tag
            // NIP-44 requires non-empty plaintext, so use a single space as fallback
            let title_to_encrypt = if event_data.title.is_empty() {
                " ".to_string()
            } else {
                event_data.title.clone()
            };
            eprintln!(
                "[bunker] nip44_encrypt title, pubkey={}",
                my_public_key.to_hex()
            );
            let encrypted_title = signer
                .nip44_encrypt(&my_public_key, &title_to_encrypt)
                .await
                .map_err(|e| {
                    eprintln!("[bunker] nip44_encrypt title FAILED: {e}");
                    crate::nostr::utils::describe_signer_call_error("encrypt title", &e)
                })?;
            eprintln!("[bunker] nip44_encrypt title OK");
            tags.push(Tag::custom(
                TagKind::Custom(Cow::Borrowed("title")),
                vec![encrypted_title],
            ));

            // Encrypt description and store in content
            // NIP-44 requires non-empty plaintext, so use a single space as fallback
            let description = event_data.description.clone().unwrap_or_default();
            let description_to_encrypt = if description.is_empty() {
                " ".to_string()
            } else {
                description
            };
            {
                eprintln!("[bunker] nip44_encrypt description...");
                let res = signer
                    .nip44_encrypt(&my_public_key, &description_to_encrypt)
                    .await
                    .map_err(|e| {
                        eprintln!("[bunker] nip44_encrypt description FAILED: {e}");
                        crate::nostr::utils::describe_signer_call_error("encrypt description", &e)
                    })?;
                eprintln!("[bunker] nip44_encrypt description OK");
                res
            }
        } else {
            tags.push(Tag::custom(
                TagKind::Custom(Cow::Borrowed("title")),
                vec![event_data.title.clone()],
            ));
            event_data.description.clone().unwrap_or_default()
        };

        // For date-based events (kind 31922), use YYYY-MM-DD strings per NIP-52
        if event_data.is_all_day {
            if let Some(end_date) = &event_data.end_date {
                tags.push(Tag::custom(
                    TagKind::Custom(Cow::Borrowed("end")),
                    vec![end_date.clone()],
                ));
            }
        } else if let Some(end) = event_data.end {
            tags.push(Tag::custom(
                TagKind::Custom(Cow::Borrowed("end")),
                vec![end.to_string()],
            ));
        }

        let location = if event_data.is_private.unwrap_or(false) {
            let loc = event_data.location.clone().unwrap_or_default();
            if loc.is_empty() {
                // Skip encryption for empty location — just store empty string
                String::new()
            } else {
                let signer = client.signer().await.map_err(|e| e.to_string())?;
                eprintln!("[bunker] nip44_encrypt location...");
                signer
                    .nip44_encrypt(&my_public_key, &loc)
                    .await
                    .map_err(|e| {
                        eprintln!("[bunker] nip44_encrypt location FAILED: {e}");
                        crate::nostr::utils::describe_signer_call_error("encrypt location", &e)
                    })?
            }
        } else {
            event_data.location.clone().unwrap_or_default()
        };

        tags.push(Tag::custom(
            TagKind::Custom(Cow::Borrowed("location")),
            vec![location],
        ));

        if let Some(reminder) = event_data.reminder_minutes
            && reminder > 0
        {
            tags.push(Tag::custom(
                TagKind::Custom(Cow::Borrowed("reminder")),
                vec![reminder.to_string()],
            ));
        }

        if let Some(c) = &event_data.color {
            tags.push(Tag::custom(
                TagKind::Custom(Cow::Borrowed("color")),
                vec![c.clone()],
            ));
        }

        if let Some(p_tags) = &event_data.p_tags {
            for pk in p_tags {
                tags.push(Tag::custom(
                    TagKind::Custom(Cow::Borrowed("p")),
                    vec![pk.clone()],
                ));
            }
        }

        if let Some(parent) = &event_data.parent {
            tags.push(Tag::custom(
                TagKind::Custom(Cow::Borrowed("parent")),
                vec![parent.clone()],
            ));
        }

        if let Some(freq) = &event_data.freq {
            tags.push(Tag::custom(
                TagKind::Custom(Cow::Borrowed("freq")),
                vec![freq.clone()],
            ));
        }

        if let Some(until) = &event_data.until {
            tags.push(Tag::custom(
                TagKind::Custom(Cow::Borrowed("until")),
                vec![until.to_string()],
            ));
        }

        // Add timezone tags according to NIP-52
        if let Some(start_tzid) = &event_data.start_tzid {
            if !start_tzid.is_empty() && !event_data.is_all_day {
                tags.push(Tag::custom(
                    TagKind::Custom(Cow::Borrowed("start_tzid")),
                    vec![start_tzid.clone()],
                ));

                // Per NIP-52: If end_tzid is omitted and start_tzid is provided,
                // end_tzid defaults to start_tzid
                if let Some(end_tzid) = &event_data.end_tzid {
                    if !end_tzid.is_empty() {
                        tags.push(Tag::custom(
                            TagKind::Custom(Cow::Borrowed("end_tzid")),
                            vec![end_tzid.clone()],
                        ));
                    } else {
                        tags.push(Tag::custom(
                            TagKind::Custom(Cow::Borrowed("end_tzid")),
                            vec![start_tzid.clone()],
                        ));
                    }
                } else {
                    tags.push(Tag::custom(
                        TagKind::Custom(Cow::Borrowed("end_tzid")),
                        vec![start_tzid.clone()],
                    ));
                }
            }
        } else if let Some(end_tzid) = &event_data.end_tzid
            && !end_tzid.is_empty()
            && !event_data.is_all_day
        {
            tags.push(Tag::custom(
                TagKind::Custom(Cow::Borrowed("end_tzid")),
                vec![end_tzid.clone()],
            ));
        }

        let mut event_builder = EventBuilder::new(kind, content).tags(tags);

        if event_data.use_different_timestamp.unwrap_or(false) {
            let real_created_at = Timestamp::now();
            event_builder =
                event_builder.custom_created_at(Timestamp::from(event_data.start as u64));
            event_builder = event_builder.tag(Tag::custom(
                TagKind::Custom(Cow::Borrowed("created_at")),
                vec![real_created_at.as_secs().to_string()],
            ));
        }

        if let Some(cal_id) = &event_data.calendar_id
            && !cal_id.is_empty()
        {
            let author = my_public_key.to_hex();
            let coordinate = format!("31924:{author}:{cal_id}");
            event_builder = event_builder.tag(Tag::custom(
                TagKind::Custom(Cow::Borrowed("a")),
                vec![coordinate],
            ));
        }

        eprintln!(
            "[bunker] send_event_builder (sign_event) kind={}...",
            kind.as_u16()
        );
        match client.send_event_builder(event_builder).await {
            Ok(id) => {
                eprintln!("[bunker] send_event_builder OK, id={}", id.to_hex());
                event_ids.push(id.to_hex());
            }
            Err(e) => {
                eprintln!("[bunker] send_event_builder FAILED: {e}");
                return Err(format!(
                    "Failed to publish event: {}",
                    crate::nostr::utils::describe_send_error(&e)
                ));
            }
        }
    }

    Ok(event_ids)
}

pub async fn delete_calendar_event_core(
    key: &str,
    relays: &[String],
    event_ids: Vec<String>,
    client_nsec: Option<&str>,
) -> Result<String, String> {
    eprintln!("[bunker] delete_calendar_event_core, ids={event_ids:?}");
    let client = crate::nostr::utils::get_client_with_signer(key, relays, client_nsec).await?;

    let mut event_id_objs = Vec::new();
    for id in event_ids {
        if let Ok(oid) = EventId::from_hex(&id) {
            event_id_objs.push(oid);
        }
    }

    if event_id_objs.is_empty() {
        eprintln!("[bunker] delete: no valid event ids, skipping");
        return Ok("".to_string());
    }

    let event_builder = EventBuilder::delete(EventDeletionRequest::new().ids(event_id_objs));

    eprintln!("[bunker] send_event_builder (sign_event kind=5 deletion)...");
    let deletion_id = client
        .send_event_builder(event_builder)
        .await
        .map_err(|e| {
            eprintln!("[bunker] deletion sign_event FAILED: {e}");
            crate::nostr::utils::describe_send_error(&e)
        })?;
    eprintln!("[bunker] deletion OK, id={}", deletion_id.to_hex());

    Ok(deletion_id.to_hex())
}

pub async fn fetch_calendars_core(
    pubkey: &str,
    relays: &[String],
) -> Result<Vec<CalendarEventResponse>, String> {
    let public_key = parse_public_key(pubkey)?;
    let ephemeral_keys = Keys::generate();
    let client = get_client(&ephemeral_keys, relays).await?;

    let filter = Filter::new()
        .authors(vec![public_key])
        .kind(Kind::from(31924));

    let events = client
        .fetch_events(filter, Duration::from_secs(10))
        .await
        .map_err(|e| e.to_string())?;

    let response = events
        .into_iter()
        .map(|e| CalendarEventResponse {
            id: e.id.to_hex(),
            pubkey: e.pubkey.to_hex(),
            created_at: e.created_at.as_secs() as i64,
            kind: e.kind.as_u16(),
            tags: e.tags.iter().map(|t| t.clone().to_vec()).collect(),
            content: e.content.to_string(),
            is_private: false,
            bech32: Some(get_event_bech32(&e, Some(relays.to_vec()))),
            private_tags: None,
            calendar_contacts: None,
        })
        .collect();

    Ok(response)
}

pub async fn publish_calendar_core(
    key: &str,
    relays: &[String],
    calendar: CalendarRequest,
    client_nsec: Option<&str>,
) -> Result<String, String> {
    let client = crate::nostr::utils::get_client_with_signer(key, relays, client_nsec).await?;

    let tags = vec![
        Tag::identifier(&calendar.identifier),
        Tag::custom(TagKind::Custom(Cow::Borrowed("name")), vec![calendar.name]),
        Tag::custom(
            TagKind::Custom(Cow::Borrowed("description")),
            vec![calendar.description.unwrap_or_default()],
        ),
    ];

    let event_builder = EventBuilder::new(Kind::from(31924), "").tags(tags);

    let event_id = client
        .send_event_builder(event_builder)
        .await
        .map_err(|e| crate::nostr::utils::describe_send_error(&e))?;

    Ok(event_id.to_hex())
}

pub async fn delete_calendar_core(
    key: &str,
    relays: &[String],
    identifier: String,
    client_nsec: Option<&str>,
) -> Result<String, String> {
    eprintln!("[bunker] delete_calendar_core, identifier={identifier}");
    let client = crate::nostr::utils::get_client_with_signer(key, relays, client_nsec).await?;
    let my_public_key = client.public_key().await.map_err(|e| e.to_string())?;

    let coordinate = Coordinate::new(Kind::from(31924), my_public_key).identifier(identifier);
    let event_builder =
        EventBuilder::delete(EventDeletionRequest::new().coordinates(vec![coordinate.clone()]))
            .tag(Tag::custom(
                TagKind::Custom(Cow::Borrowed("k")),
                vec![Kind::from(31924).as_u16().to_string()],
            ));

    eprintln!("[bunker] send_event_builder (sign_event kind=5 calendar deletion)...");
    let deletion_id = client
        .send_event_builder(event_builder)
        .await
        .map_err(|e| {
            eprintln!("[bunker] calendar deletion sign_event FAILED: {e}");
            crate::nostr::utils::describe_send_error(&e)
        })?;
    eprintln!("[bunker] calendar deletion OK, id={}", deletion_id.to_hex());

    Ok(deletion_id.to_hex())
}

pub async fn fetch_calendar_contact_lists_core(
    pubkey: &str,
    key: Option<&str>,
    relays: &[String],
    client_nsec: Option<&str>,
) -> Result<Vec<CalendarEventResponse>, String> {
    let public_key = parse_public_key(pubkey)?;
    let client = if let Some(ns) = key {
        crate::nostr::utils::get_client_with_signer(ns, relays, client_nsec).await?
    } else {
        get_client(&Keys::generate(), relays).await?
    };

    let filter = Filter::new()
        .authors(vec![public_key])
        .kind(Kind::from(30000));

    let events = client
        .fetch_events(filter, Duration::from_secs(10))
        .await
        .map_err(|e| e.to_string())?;

    let mut response = Vec::new();
    for e in events {
        let tags_vec: Vec<Vec<String>> = e.tags.iter().map(|t| t.clone().to_vec()).collect();
        let identifier = tags_vec
            .iter()
            .find(|t| t.first() == Some(&"d".to_string()))
            .and_then(|t| t.get(1).cloned())
            .unwrap_or_default();

        let is_private =
            identifier == "calendar-contacts-private" || identifier == "calendar-emails-private";

        let mut private_tags = None;
        if is_private
            && !e.content.is_empty()
            && let Ok(signer) = client.signer().await
        {
            eprintln!("[bunker] nip44_decrypt contact list...");
            match signer.nip44_decrypt(&e.pubkey, &e.content).await {
                Ok(decrypted) => {
                    eprintln!("[bunker] nip44_decrypt contact list OK");
                    if let Ok(tags) = serde_json::from_str::<Vec<Vec<String>>>(&decrypted) {
                        private_tags = Some(tags);
                    }
                }
                Err(e) => {
                    eprintln!("[bunker] nip44_decrypt contact list FAILED: {e}");
                }
            }
        }

        response.push(CalendarEventResponse {
            id: e.id.to_hex(),
            pubkey: e.pubkey.to_hex(),
            created_at: e.created_at.as_secs() as i64,
            kind: e.kind.as_u16(),
            tags: e.tags.iter().map(|t| t.clone().to_vec()).collect(),
            content: e.content.to_string(),
            is_private,
            bech32: Some(get_event_bech32(&e, Some(relays.to_vec()))),
            private_tags,
            calendar_contacts: None,
        });
    }

    Ok(response)
}

pub async fn publish_calendar_contact_list_core(
    key: &str,
    relays: &[String],
    request: crate::nostr::models::CalendarContactListRequest,
    client_nsec: Option<&str>,
) -> Result<String, String> {
    let client = crate::nostr::utils::get_client_with_signer(key, relays, client_nsec).await?;
    let my_public_key = client.public_key().await.map_err(|e| e.to_string())?;

    let mut tags = vec![Tag::identifier(&request.identifier)];

    let content = if request.is_private {
        let p_tags: Vec<Vec<String>> = request
            .contacts
            .iter()
            .map(|pk| vec!["p".to_string(), pk.clone()])
            .collect();

        let signer = client.signer().await.map_err(|e| e.to_string())?;
        eprintln!("[bunker] nip44_encrypt contact list...");
        match signer
            .nip44_encrypt(&my_public_key, &serde_json::to_string(&p_tags).unwrap())
            .await
        {
            Ok(c) => {
                eprintln!("[bunker] nip44_encrypt contact list OK");
                c
            }
            Err(e) => {
                eprintln!("[bunker] nip44_encrypt contact list FAILED: {e}");
                return Err(format!("Failed to encrypt: {e}"));
            }
        }
    } else {
        for pk in request.contacts {
            tags.push(Tag::custom(TagKind::Custom(Cow::Borrowed("p")), vec![pk]));
        }
        "".to_string()
    };

    let event_builder = EventBuilder::new(Kind::from(30000), content).tags(tags);
    let id = client
        .send_event_builder(event_builder)
        .await
        .map_err(|e| e.to_string())?;

    Ok(id.to_hex())
}

/// Maximum NIP-44 decrypt requests in flight at once. Each request to a remote
/// (NIP-46) signer is a relay round trip, so overlapping them hides latency;
/// the bound keeps a large calendar from flooding the signer.
const DECRYPT_CONCURRENCY: usize = 8;

#[derive(Clone, Copy, Debug)]
enum EncryptedField {
    Title,
    Content,
    Location,
}

impl EncryptedField {
    fn label(self) -> &'static str {
        match self {
            EncryptedField::Title => "title",
            EncryptedField::Content => "content",
            EncryptedField::Location => "location",
        }
    }
}

/// Apply a decrypted event content to `fields`.
fn apply_decrypted_content(fields: &mut DecryptedEventFields, decrypted: &str) {
    let trimmed = decrypted.trim();
    // Old format: content was a JSON payload with "title" and "description"
    if let Ok(json_content) = serde_json::from_str::<serde_json::Value>(trimmed) {
        if let Some(t) = json_content["title"].as_str() {
            fields.title = Some(t.to_string());
        }
        if let Some(d) = json_content["description"].as_str() {
            fields.description = Some(d.to_string());
        }
    } else {
        // New format: content is just the encrypted description
        fields.description = Some(trimmed.to_string());
    }
}

pub async fn decrypt_private_events_core(
    key: &str,
    relays: &[String],
    events: Vec<DecryptEventRequest>,
    client_nsec: Option<&str>,
) -> Result<Vec<DecryptedEventFields>, String> {
    use futures::stream::{self, StreamExt};

    if events.is_empty() {
        return Ok(Vec::new());
    }

    eprintln!(
        "[bunker] decrypt_private_events_core, count={}",
        events.len()
    );
    let client = crate::nostr::utils::get_client_with_signer(key, relays, client_nsec).await?;
    let signer = client.signer().await.map_err(|e| {
        eprintln!("[bunker] failed to get signer: {e}");
        e.to_string()
    })?;

    let mut results = Vec::with_capacity(events.len());
    // Jobs are queued per event in title, content, location order and applied
    // in that same order, so old-format JSON content still overrides the title.
    let mut jobs: Vec<(usize, EncryptedField, PublicKey, String)> = Vec::new();

    for event in events {
        let index = results.len();
        let mut fields = DecryptedEventFields {
            id: event.id,
            title: None,
            description: None,
            location: None,
        };
        let pubkey = match PublicKey::from_hex(&event.pubkey) {
            Ok(pk) => pk,
            Err(_) => {
                eprintln!("[bunker] decrypt: invalid pubkey for event {}", fields.id);
                results.push(fields);
                continue;
            }
        };

        if let Some(title) = event.encrypted_title.filter(|t| !t.is_empty()) {
            jobs.push((index, EncryptedField::Title, pubkey, title));
        }
        match event.encrypted_content {
            Some(content) if !content.is_empty() => {
                jobs.push((index, EncryptedField::Content, pubkey, content));
            }
            Some(_) => {}
            None => fields.description = Some(String::new()),
        }
        if let Some(location) = event.encrypted_location.filter(|l| !l.is_empty()) {
            jobs.push((index, EncryptedField::Location, pubkey, location));
        }
        results.push(fields);
    }

    let signer = &signer;
    let outcomes: Vec<_> = stream::iter(jobs)
        .map(|(index, field, pubkey, ciphertext)| async move {
            let outcome = signer.nip44_decrypt(&pubkey, &ciphertext).await;
            (index, field, outcome)
        })
        .buffered(DECRYPT_CONCURRENCY)
        .collect()
        .await;

    // Signer failures are only reported when nothing could be decrypted, so a
    // single bad ciphertext does not hide the events that did decrypt.
    let mut decrypted_fields = 0usize;
    let mut first_signer_error: Option<String> = None;

    for (index, field, outcome) in outcomes {
        let fields = &mut results[index];
        match outcome {
            Ok(decrypted) => {
                eprintln!(
                    "[bunker] nip44_decrypt {} OK for event {}",
                    field.label(),
                    fields.id
                );
                decrypted_fields += 1;
                match field {
                    EncryptedField::Title => fields.title = Some(decrypted.trim().to_string()),
                    EncryptedField::Content => apply_decrypted_content(fields, &decrypted),
                    EncryptedField::Location => fields.location = Some(decrypted),
                }
            }
            Err(e) => {
                eprintln!(
                    "[bunker] nip44_decrypt {} FAILED for event {}: {e}",
                    field.label(),
                    fields.id
                );
                first_signer_error.get_or_insert_with(|| e.to_string());
            }
        }
    }

    if decrypted_fields == 0
        && let Some(e) = first_signer_error
    {
        return Err(crate::nostr::utils::describe_signer_call_error(
            "decrypt events",
            e,
        ));
    }
    Ok(results)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::nostr::utils::SIGNER_ERROR_PREFIX;

    fn request(id: &str, keys: &Keys, title: &str) -> DecryptEventRequest {
        DecryptEventRequest {
            id: id.to_string(),
            pubkey: keys.public_key().to_hex(),
            encrypted_title: Some(title.to_string()),
            encrypted_content: None,
            encrypted_location: None,
        }
    }

    fn encrypt_to_self(keys: &Keys, plaintext: &str) -> String {
        nip44::encrypt(
            keys.secret_key(),
            &keys.public_key(),
            plaintext,
            nip44::Version::default(),
        )
        .unwrap()
    }

    #[tokio::test]
    async fn decrypt_reports_signer_error_when_nothing_decrypts() {
        let keys = Keys::generate();
        let nsec = keys.secret_key().to_bech32().unwrap();
        let err = decrypt_private_events_core(
            &nsec,
            &[],
            vec![
                request("a", &keys, "not-a-ciphertext"),
                request("b", &keys, "also-garbage"),
            ],
            None,
        )
        .await
        .expect_err("all decryptions failed");
        assert!(err.starts_with(SIGNER_ERROR_PREFIX), "{err}");
        assert!(err.contains("decrypt events"), "{err}");
    }

    #[tokio::test]
    async fn decrypt_keeps_partial_successes() {
        let keys = Keys::generate();
        let nsec = keys.secret_key().to_bech32().unwrap();
        let decrypted = decrypt_private_events_core(
            &nsec,
            &[],
            vec![
                request("good", &keys, &encrypt_to_self(&keys, "Secret meeting")),
                request("bad", &keys, "not-a-ciphertext"),
            ],
            None,
        )
        .await
        .expect("one event decrypted");
        assert_eq!(decrypted.len(), 2);
        assert_eq!(decrypted[0].id, "good");
        assert_eq!(decrypted[0].title.as_deref(), Some("Secret meeting"));
        assert_eq!(decrypted[1].id, "bad");
        assert_eq!(decrypted[1].title, None);
    }

    #[tokio::test]
    async fn decrypt_many_events_concurrently_keeps_order_and_fields() {
        let keys = Keys::generate();
        let nsec = keys.secret_key().to_bech32().unwrap();
        let count = DECRYPT_CONCURRENCY * 5 + 3;
        let requests = (0..count)
            .map(|i| {
                let mut req = request(
                    &format!("event-{i}"),
                    &keys,
                    &encrypt_to_self(&keys, &format!("Title {i}")),
                );
                // Odd events use the old JSON content format, whose title wins.
                let content = if i % 2 == 1 {
                    format!(r#"{{"title":"Json title {i}","description":"Json desc {i}"}}"#)
                } else {
                    format!("Description {i}")
                };
                req.encrypted_content = Some(encrypt_to_self(&keys, &content));
                req.encrypted_location = Some(encrypt_to_self(&keys, &format!("Room {i}")));
                req
            })
            .collect();

        let decrypted = decrypt_private_events_core(&nsec, &[], requests, None)
            .await
            .expect("all events decrypt");

        assert_eq!(decrypted.len(), count);
        for (i, fields) in decrypted.iter().enumerate() {
            assert_eq!(fields.id, format!("event-{i}"));
            let (title, description) = if i % 2 == 1 {
                (format!("Json title {i}"), format!("Json desc {i}"))
            } else {
                (format!("Title {i}"), format!("Description {i}"))
            };
            assert_eq!(fields.title.as_deref(), Some(title.as_str()));
            assert_eq!(fields.description.as_deref(), Some(description.as_str()));
            assert_eq!(fields.location, Some(format!("Room {i}")));
        }
    }

    #[tokio::test]
    async fn decrypt_many_events_keeps_partial_successes_and_invalid_pubkeys() {
        let keys = Keys::generate();
        let nsec = keys.secret_key().to_bech32().unwrap();
        let count = DECRYPT_CONCURRENCY * 3;
        let requests = (0..count)
            .map(|i| {
                if i % 3 == 0 {
                    request(&format!("event-{i}"), &keys, "not-a-ciphertext")
                } else if i % 3 == 1 {
                    let mut req = request(
                        &format!("event-{i}"),
                        &keys,
                        &encrypt_to_self(&keys, &format!("Title {i}")),
                    );
                    req.pubkey = "not-a-pubkey".to_string();
                    req
                } else {
                    request(
                        &format!("event-{i}"),
                        &keys,
                        &encrypt_to_self(&keys, &format!("Title {i}")),
                    )
                }
            })
            .collect();

        let decrypted = decrypt_private_events_core(&nsec, &[], requests, None)
            .await
            .expect("some events decrypt");

        assert_eq!(decrypted.len(), count);
        for (i, fields) in decrypted.iter().enumerate() {
            assert_eq!(fields.id, format!("event-{i}"));
            let expected = (i % 3 == 2).then(|| format!("Title {i}"));
            assert_eq!(fields.title, expected, "event-{i}");
        }
    }

    #[tokio::test]
    async fn decrypt_without_ciphertexts_is_not_an_error() {
        let keys = Keys::generate();
        let nsec = keys.secret_key().to_bech32().unwrap();
        let mut empty = request("empty", &keys, "");
        empty.encrypted_title = None;
        let decrypted = decrypt_private_events_core(&nsec, &[], vec![empty], None)
            .await
            .expect("nothing to decrypt");
        assert_eq!(decrypted.len(), 1);
        assert_eq!(decrypted[0].description.as_deref(), Some(""));
    }
}
