use nostr_sdk::prelude::*;
use std::borrow::Cow;
use std::time::Duration;

use crate::SyncSettingsState;

#[derive(serde::Deserialize, Debug)]
pub struct CalendarEventRequest {
    pub title: String,
    pub description: Option<String>,
    pub start: i64,
    pub end: Option<i64>,
    pub location: Option<String>,
    pub is_all_day: bool,
    pub identifier: String, // d-tag
    pub reminder_minutes: Option<i64>,
    pub old_event_id: Option<String>,
    pub calendar_id: Option<String>,
    pub color: Option<String>,
    pub p_tags: Option<Vec<String>>,
}

#[derive(serde::Deserialize, Debug)]
pub struct CalendarRequest {
    pub name: String,
    pub description: Option<String>,
    pub identifier: String, // d-tag
}

#[derive(serde::Serialize, serde::Deserialize)]
pub struct Contact {
    pub pubkey: String,
    pub alias: Option<String>,
}

#[derive(serde::Serialize)]
pub struct UserProfile {
    pub pubkey: String,
    pub name: Option<String>,
    pub display_name: Option<String>,
    pub about: Option<String>,
    pub picture: Option<String>,
    pub banner: Option<String>,
    pub website: Option<String>,
    pub nip05: Option<String>,
}

#[tauri::command]
pub async fn fetch_profiles(
    pubkeys: Vec<String>,
    relays: Vec<String>,
    sync_settings_state: tauri::State<'_, SyncSettingsState>,
) -> Result<Vec<UserProfile>, String> {
    let prioritized_relays = get_prioritized_relays(&sync_settings_state, &relays).await;
    let mut pks = Vec::new();
    for pk in pubkeys {
        if let Ok(p) = parse_public_key(&pk) {
            pks.push(p);
        }
    }

    if pks.is_empty() {
        return Ok(Vec::new());
    }

    let ephemeral_keys = Keys::generate();
    let client = get_client(&ephemeral_keys, &prioritized_relays).await?;

    let filter = Filter::new().authors(pks).kind(Kind::Metadata);

    let events = client
        .fetch_events(filter, Duration::from_secs(10))
        .await
        .map_err(|e| e.to_string())?;

    let mut profiles = Vec::new();
    for event in events {
        if let Ok(content) = serde_json::from_str::<serde_json::Value>(&event.content) {
            profiles.push(UserProfile {
                pubkey: event.pubkey.to_hex(),
                name: content["name"].as_str().map(|s| s.to_string()),
                display_name: content["display_name"].as_str().map(|s| s.to_string()),
                about: content["about"].as_str().map(|s| s.to_string()),
                picture: content["picture"].as_str().map(|s| s.to_string()),
                banner: content["banner"].as_str().map(|s| s.to_string()),
                website: content["website"].as_str().map(|s| s.to_string()),
                nip05: content["nip05"].as_str().map(|s| s.to_string()),
            });
        }
    }

    Ok(profiles)
}

#[derive(serde::Serialize, Debug)]
pub struct EventResponse {
    pub id: String,
    pub pubkey: String,
    pub created_at: i64,
    pub kind: u16,
    pub tags: Vec<Vec<String>>,
    pub content: String,
}

// Helper to safely parse a public key (handles hex and bech32)
fn parse_public_key(pk: &str) -> Result<PublicKey, String> {
    match PublicKey::from_hex(pk) {
        Ok(p) => Ok(p),
        Err(_) => PublicKey::from_bech32(pk).map_err(|e| e.to_string()),
    }
}

// Helper to quickly connect to relays
async fn get_client(keys: &Keys, relays: &[String]) -> Result<Client, String> {
    let client = Client::new(keys.clone());
    for relay in relays {
        client.add_relay(relay).await.map_err(|e| e.to_string())?;
    }
    client.connect().await;
    Ok(client)
}

async fn get_prioritized_relays(
    sync_settings_state: &tauri::State<'_, SyncSettingsState>,
    relays: &[String],
) -> Vec<String> {
    let settings = sync_settings_state.settings.read().await;
    if let (Some(local_relay), true) = (settings.local_relay.clone(), settings.enabled) {
        let mut result = vec![local_relay.clone()];
        result.extend(relays.iter().filter(|r| *r != &local_relay).cloned());
        result
    } else {
        relays.to_vec()
    }
}

#[tauri::command]
pub async fn generate_new_nsec() -> String {
    let keys = Keys::generate();
    keys.secret_key().to_bech32().unwrap()
}

#[tauri::command]
pub async fn parse_pubkey(pubkey: String) -> Result<String, String> {
    let pk = parse_public_key(&pubkey)?;
    Ok(pk.to_hex())
}

#[tauri::command]
pub async fn verify_nsec(nsec: String) -> Result<String, String> {
    let keys = Keys::parse(&nsec).map_err(|e| e.to_string())?;
    Ok(keys.public_key().to_hex())
}

#[tauri::command]
pub async fn fetch_contact_list(
    pubkey: String,
    relays: Vec<String>,
    sync_settings_state: tauri::State<'_, SyncSettingsState>,
) -> Result<Vec<Contact>, String> {
    let public_key = parse_public_key(&pubkey)?;
    let prioritized_relays = get_prioritized_relays(&sync_settings_state, &relays).await;
    let ephemeral_keys = Keys::generate();
    let client = get_client(&ephemeral_keys, &prioritized_relays).await?;

    let filter = Filter::new()
        .authors(vec![public_key])
        .kind(Kind::ContactList);

    let events = client
        .fetch_events(filter, Duration::from_secs(10))
        .await
        .map_err(|e| e.to_string())?;

    let mut events: Vec<_> = events.into_iter().collect();

    // Sort by created_at descending to get the most recent
    events.sort_by(|a, b| b.created_at.cmp(&a.created_at));

    if let Some(event) = events.first() {
        let contacts: Vec<Contact> = event
            .tags
            .iter()
            .filter_map(|tag| {
                let t = tag.clone().to_vec();
                if t.len() >= 2 && t[0] == "p" {
                    let pubkey = t[1].clone();
                    let alias = if t.len() >= 4 {
                        Some(t[3].clone())
                    } else {
                        None
                    };
                    Some(Contact { pubkey, alias })
                } else {
                    None
                }
            })
            .collect();
        Ok(contacts)
    } else {
        // If no contact list found (Kind 3), return empty list
        // NIP-02 says: "If a user has no contact list, it should be treated as an empty list."
        Ok(Vec::new())
    }
}

#[tauri::command]
pub async fn send_direct_message(
    nsec: String,
    receiver_pubkey: String,
    message: String,
    relays: Vec<String>,
) -> Result<String, String> {
    let keys = Keys::parse(&nsec).map_err(|e| e.to_string())?;
    let r_pubkey = parse_public_key(&receiver_pubkey)?;
    let client = get_client(&keys, &relays).await?;

    // Encrypt content (NIP-04)
    // Accessing built-in NIP-04 support from nostr_sdk
    let secret = keys.secret_key();
    let encrypted_content =
        nostr::nips::nip04::encrypt(secret, &r_pubkey, &message).map_err(|e| e.to_string())?;

    let kind = Kind::from(4);
    let tags = vec![Tag::custom(
        TagKind::Custom(Cow::Borrowed("p")),
        vec![r_pubkey.to_hex()],
    )];

    let event_builder = EventBuilder::new(kind, encrypted_content).tags(tags);

    let event_id = client
        .send_event_builder(event_builder)
        .await
        .map_err(|e| e.to_string())?;

    Ok(event_id.to_hex())
}

#[tauri::command]
pub async fn fetch_calendar_events(
    pubkey: String,
    relays: Vec<String>,
    range_start: Option<i64>,
    range_end: Option<i64>,
    sync_settings_state: tauri::State<'_, SyncSettingsState>,
) -> Result<Vec<EventResponse>, String> {
    let public_key = parse_public_key(&pubkey)?;
    let prioritized_relays = get_prioritized_relays(&sync_settings_state, &relays).await;
    let ephemeral_keys = Keys::generate();
    let client = get_client(&ephemeral_keys, &prioritized_relays).await?;

    let filter = Filter::new()
        .authors(vec![public_key])
        .kinds([Kind::from(31922), Kind::from(31923)]);

    let events = client
        .fetch_events(filter, Duration::from_secs(10))
        .await
        .map_err(|e| e.to_string())?;

    let response = events
        .into_iter()
        .filter_map(|e| {
            let mut start_val: Option<i64> = None;
            let mut end_val: Option<i64> = None;

            for tag in e.tags.iter() {
                let t = tag.clone().to_vec();
                if t.len() >= 2 {
                    if t[0] == "start" {
                        start_val = t[1].parse::<i64>().ok();
                    } else if t[0] == "end" {
                        end_val = t[1].parse::<i64>().ok();
                    }
                }
            }

            // Fallback to created_at if no start tag, though NIP-52 requires start
            let start = start_val.unwrap_or(e.created_at.as_secs() as i64);

            let mut include = true;
            if let Some(rs) = range_start {
                if let Some(ee) = end_val {
                    if ee < rs {
                        include = false;
                    }
                } else if start < rs {
                    include = false;
                }
            }
            if let Some(re) = range_end {
                if start > re {
                    include = false;
                }
            }

            if include {
                Some(EventResponse {
                    id: e.id.to_hex(),
                    pubkey: e.pubkey.to_hex(),
                    created_at: e.created_at.as_secs() as i64,
                    kind: e.kind.as_u16(),
                    tags: e.tags.iter().map(|t| t.clone().to_vec()).collect(),
                    content: e.content.to_string(),
                })
            } else {
                None
            }
        })
        .collect();

    Ok(response)
}

#[tauri::command]
pub async fn publish_batch_calendar_events(
    nsec: String,
    relays: Vec<String>,
    events: Vec<CalendarEventRequest>,
) -> Result<Vec<String>, String> {
    let keys = Keys::parse(&nsec).map_err(|e| e.to_string())?;
    let client = get_client(&keys, &relays).await?;

    let mut event_ids = Vec::new();

    for event_data in events {
        if let Some(old_id) = &event_data.old_event_id {
            if let Ok(oid) = EventId::from_hex(old_id) {
                let deletion_req = EventDeletionRequest::new().ids([oid]);
                let del_builder = EventBuilder::delete(deletion_req);
                let _ = client.send_event_builder(del_builder).await;
            }
        }

        let kind = if event_data.is_all_day {
            Kind::from(31922)
        } else {
            Kind::from(31923)
        };

        let mut tags = vec![
            Tag::identifier(&event_data.identifier),
            Tag::custom(
                TagKind::Custom(Cow::Borrowed("title")),
                vec![event_data.title.clone()],
            ),
            Tag::custom(
                TagKind::Custom(Cow::Borrowed("start")),
                vec![event_data.start.to_string()],
            ),
        ];

        if let Some(end) = event_data.end {
            tags.push(Tag::custom(
                TagKind::Custom(Cow::Borrowed("end")),
                vec![end.to_string()],
            ));
        }

        if let Some(loc) = &event_data.location {
            tags.push(Tag::custom(
                TagKind::Custom(Cow::Borrowed("location")),
                vec![loc.clone()],
            ));
        }

        if let Some(reminder) = event_data.reminder_minutes {
            if reminder > 0 {
                tags.push(Tag::custom(
                    TagKind::Custom(Cow::Borrowed("reminder")),
                    vec![reminder.to_string()],
                ));
            }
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

        let content = event_data.description.clone().unwrap_or_default();
        let mut event_builder = EventBuilder::new(kind, content).tags(tags);

        if let Some(cal_id) = &event_data.calendar_id {
            if !cal_id.is_empty() {
                let author = keys.public_key().to_hex();
                let coordinate = format!("31924:{author}:{cal_id}");
                event_builder = event_builder.tag(Tag::custom(
                    TagKind::Custom(Cow::Borrowed("a")),
                    vec![coordinate],
                ));
            }
        }

        match client.send_event_builder(event_builder).await {
            Ok(id) => event_ids.push(id.to_hex()),
            Err(e) => return Err(format!("Failed to publish event: {e}")),
        }
    }

    Ok(event_ids)
}

#[tauri::command]
pub async fn publish_calendar_event(
    nsec: String,
    relays: Vec<String>,
    event_data: CalendarEventRequest,
) -> Result<String, String> {
    let keys = Keys::parse(&nsec).map_err(|e| e.to_string())?;
    let client = get_client(&keys, &relays).await?;

    if let Some(old_id) = &event_data.old_event_id {
        if let Ok(oid) = EventId::from_hex(old_id) {
            let deletion_req = EventDeletionRequest::new().ids([oid]);
            let del_builder = EventBuilder::delete(deletion_req);
            let _ = client.send_event_builder(del_builder).await;
        }
    }

    let kind = if event_data.is_all_day {
        Kind::from(31922)
    } else {
        Kind::from(31923)
    };

    let mut tags = vec![
        Tag::identifier(&event_data.identifier),
        Tag::custom(
            TagKind::Custom(Cow::Borrowed("title")),
            vec![event_data.title],
        ),
        Tag::custom(
            TagKind::Custom(Cow::Borrowed("start")),
            vec![event_data.start.to_string()],
        ),
    ];

    if let Some(end) = event_data.end {
        tags.push(Tag::custom(
            TagKind::Custom(Cow::Borrowed("end")),
            vec![end.to_string()],
        ));
    }

    if let Some(loc) = event_data.location {
        tags.push(Tag::custom(
            TagKind::Custom(Cow::Borrowed("location")),
            vec![loc],
        ));
    }

    if let Some(reminder) = event_data.reminder_minutes {
        if reminder > 0 {
            tags.push(Tag::custom(
                TagKind::Custom(Cow::Borrowed("reminder")),
                vec![reminder.to_string()],
            ));
        }
    }

    if let Some(c) = event_data.color {
        tags.push(Tag::custom(
            TagKind::Custom(Cow::Borrowed("color")),
            vec![c],
        ));
    }

    if let Some(p_tags) = event_data.p_tags {
        for pk in p_tags {
            tags.push(Tag::custom(TagKind::Custom(Cow::Borrowed("p")), vec![pk]));
        }
    }

    let content = event_data.description.unwrap_or_default();
    let mut event_builder = EventBuilder::new(kind, content).tags(tags);

    if let Some(cal_id) = event_data.calendar_id {
        if !cal_id.is_empty() {
            let author = keys.public_key().to_hex();
            let coordinate = format!("31924:{author}:{cal_id}");
            event_builder = event_builder.tag(Tag::custom(
                TagKind::Custom(Cow::Borrowed("a")),
                vec![coordinate],
            ));
        }
    }

    let event_id = client
        .send_event_builder(event_builder)
        .await
        .map_err(|e| e.to_string())?;

    Ok(event_id.to_hex())
}

#[tauri::command]
pub async fn delete_calendar_event(
    nsec: String,
    relays: Vec<String>,
    event_id: String,
) -> Result<String, String> {
    let keys = Keys::parse(&nsec).map_err(|e| e.to_string())?;
    let client = get_client(&keys, &relays).await?;

    let event_id_obj = EventId::from_hex(&event_id).map_err(|e| e.to_string())?;

    let request = EventDeletionRequest::new().ids([event_id_obj]);
    let event_builder = EventBuilder::delete(request);

    let deletion_id = client
        .send_event_builder(event_builder)
        .await
        .map_err(|e| e.to_string())?;

    Ok(deletion_id.to_hex())
}

#[tauri::command]
pub async fn fetch_calendars(
    pubkey: String,
    relays: Vec<String>,
    sync_settings_state: tauri::State<'_, SyncSettingsState>,
) -> Result<Vec<EventResponse>, String> {
    let public_key = parse_public_key(&pubkey)?;
    let prioritized_relays = get_prioritized_relays(&sync_settings_state, &relays).await;
    let ephemeral_keys = Keys::generate();
    let client = get_client(&ephemeral_keys, &prioritized_relays).await?;

    let filter = Filter::new()
        .authors(vec![public_key])
        .kind(Kind::from(31924));

    let events = client
        .fetch_events(filter, Duration::from_secs(10))
        .await
        .map_err(|e| e.to_string())?;

    let response = events
        .into_iter()
        .map(|e| EventResponse {
            id: e.id.to_hex(),
            pubkey: e.pubkey.to_hex(),
            created_at: e.created_at.as_secs() as i64,
            kind: e.kind.as_u16(),
            tags: e.tags.iter().map(|t| t.clone().to_vec()).collect(),
            content: e.content.to_string(),
        })
        .collect();

    Ok(response)
}

#[tauri::command]
pub async fn publish_calendar(
    nsec: String,
    relays: Vec<String>,
    calendar: CalendarRequest,
) -> Result<String, String> {
    let keys = Keys::parse(&nsec).map_err(|e| e.to_string())?;
    let client = get_client(&keys, &relays).await?;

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
        .map_err(|e| e.to_string())?;

    Ok(event_id.to_hex())
}

#[tauri::command]
pub async fn delete_calendar(
    nsec: String,
    relays: Vec<String>,
    identifier: String,
) -> Result<String, String> {
    let keys = Keys::parse(&nsec).map_err(|e| e.to_string())?;
    let client = get_client(&keys, &relays).await?;

    let coordinate = format!("31924:{}:{identifier}", keys.public_key().to_hex());
    let deletion_req = EventDeletionRequest::new().ids([EventId::from_hex(&coordinate)
        .unwrap_or_else(|_| {
            // Fallback or handle differently if it's a coordinate
            // For individual events we use IDs, for addressable we should use identifiers too?
            // Actually Kind 5 (Deletion) can take an 'a' tag.
            EventId::all_zeros()
        })]);

    // Better way to delete addressable event:
    let event_builder = EventBuilder::delete(deletion_req).tag(Tag::custom(
        TagKind::Custom(Cow::Borrowed("a")),
        vec![coordinate],
    ));

    let deletion_id = client
        .send_event_builder(event_builder)
        .await
        .map_err(|e| e.to_string())?;

    Ok(deletion_id.to_hex())
}

#[tauri::command]
pub async fn update_contact_list(
    nsec: String,
    relays: Vec<String>,
    contacts: Vec<Contact>,
) -> Result<String, String> {
    let keys = Keys::parse(&nsec).map_err(|e| e.to_string())?;
    let client = get_client(&keys, &relays).await?;

    let mut tags = Vec::new();
    let mut seen_pubkeys = std::collections::HashSet::new();

    for contact in contacts {
        if let Ok(pubkey) = parse_public_key(&contact.pubkey) {
            let hex = pubkey.to_hex();

            if seen_pubkeys.contains(&hex) {
                continue;
            }
            seen_pubkeys.insert(hex.clone());

            tags.push(
                Tag::parse(vec![
                    "p".to_string(),
                    hex,
                    "".to_string(),
                    contact.alias.unwrap_or_default(),
                ])
                .map_err(|e| e.to_string())?,
            );
        }
    }

    let event_builder = EventBuilder::new(Kind::ContactList, "").tags(tags);

    let event_id = client
        .send_event_builder(event_builder)
        .await
        .map_err(|e| e.to_string())?;

    Ok(event_id.to_hex())
}

#[tauri::command]
pub async fn fetch_rsvps(
    event_coordinate: String,
    relays: Vec<String>,
    sync_settings_state: tauri::State<'_, SyncSettingsState>,
) -> Result<Vec<EventResponse>, String> {
    let prioritized_relays = get_prioritized_relays(&sync_settings_state, &relays).await;
    let keys = Keys::generate();
    let client = get_client(&keys, &prioritized_relays).await?;

    // Try to determine if input is an ID or coordinate
    // For now, let's assume if it contains ':', it's a coordinate
    let filter = if event_coordinate.contains(':') {
        Filter::new()
            .kind(Kind::from(31925))
            .custom_tag(SingleLetterTag::lowercase(Alphabet::A), event_coordinate)
    } else {
        // Assume it's an event ID
        if let Ok(event_id) = EventId::from_hex(&event_coordinate) {
            Filter::new().kind(Kind::from(31925)).event(event_id)
        } else {
            return Err("Invalid event ID".to_string());
        }
    };

    let events = client
        .fetch_events(filter, Duration::from_secs(10))
        .await
        .map_err(|e| e.to_string())?;

    let response = events
        .into_iter()
        .map(|e| EventResponse {
            id: e.id.to_hex(),
            pubkey: e.pubkey.to_hex(),
            created_at: e.created_at.as_secs() as i64,
            kind: e.kind.as_u16(),
            tags: e.tags.iter().map(|t| t.clone().to_vec()).collect(),
            content: e.content.to_string(),
        })
        .collect();

    Ok(response)
}

#[tauri::command]
pub async fn publish_rsvp(
    nsec: String,
    relays: Vec<String>,
    event_coordinate: String,
    status: String,
    event_author: Option<String>,
) -> Result<String, String> {
    let keys = Keys::parse(&nsec).map_err(|e| e.to_string())?;
    let client = get_client(&keys, &relays).await?;

    let mut tags = Vec::new();

    // Check if it's a coordinate or ID
    if event_coordinate.contains(':') {
        tags.push(Tag::custom(
            TagKind::Custom(Cow::Borrowed("a")),
            vec![event_coordinate],
        ));
    } else {
        tags.push(Tag::custom(
            TagKind::Custom(Cow::Borrowed("e")),
            vec![event_coordinate],
        ));
    }

    tags.push(Tag::custom(
        TagKind::Custom(Cow::Borrowed("status")),
        vec![status],
    ));

    if let Some(author) = event_author {
        tags.push(Tag::custom(
            TagKind::Custom(Cow::Borrowed("p")),
            vec![author],
        ));
    }

    // Add identifier (d tag)
    let identifier = Keys::generate().public_key().to_hex();
    tags.push(Tag::identifier(identifier));

    let event_builder = EventBuilder::new(Kind::from(31925), "").tags(tags);

    let event_id = client
        .send_event_builder(event_builder)
        .await
        .map_err(|e| e.to_string())?;

    Ok(event_id.to_hex())
}
