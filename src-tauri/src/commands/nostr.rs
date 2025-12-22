use nostr_sdk::prelude::*;
use std::borrow::Cow;
use std::str::FromStr;
use std::time::Duration;

#[derive(serde::Deserialize, Debug)]
pub struct CalendarEventRequest {
    pub title: String,
    pub description: Option<String>,
    pub start: i64,
    pub end: Option<i64>,
    pub location: Option<String>,
    // pub is_all_day: bool, // Removed: We strictly use Kind 31923 (Time-Based)
    pub identifier: String, // d-tag
    pub reminder_minutes: Option<i64>,
}

#[derive(serde::Serialize)]
pub struct Contact {
    pub pubkey: String,
    pub alias: Option<String>,
}

#[derive(serde::Serialize)]
pub struct EventResponse {
    pub id: String,
    pub pubkey: String,
    pub created_at: i64,
    pub kind: u16,
    pub tags: Vec<Vec<String>>,
    pub content: String,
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

#[tauri::command]
pub async fn generate_new_nsec() -> String {
    let keys = Keys::generate();
    keys.secret_key().to_bech32().unwrap()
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
) -> Result<Vec<Contact>, String> {
    let public_key = PublicKey::from_str(&pubkey).map_err(|e| e.to_string())?;
    let ephemeral_keys = Keys::generate();
    let client = get_client(&ephemeral_keys, &relays).await?;

    let filter = Filter::new()
        .author(public_key)
        .kind(Kind::ContactList)
        .limit(1);

    let events = client
        .fetch_events(filter, Duration::from_secs(10))
        .await
        .map_err(|e| e.to_string())?;

    // Get the most recent event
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
        Ok(Vec::new()) // No contact list found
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
    let r_pubkey = PublicKey::from_str(&receiver_pubkey).map_err(|e| e.to_string())?;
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
) -> Result<Vec<EventResponse>, String> {
    let public_key = PublicKey::from_str(&pubkey).map_err(|e| e.to_string())?;
    // Use ephemeral keys for reading
    let ephemeral_keys = Keys::generate();
    let client = get_client(&ephemeral_keys, &relays).await?;

    let filter = Filter::new()
        .author(public_key)
        .kinds([Kind::from(31922), Kind::from(31923)]);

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
pub async fn publish_calendar_event(
    nsec: String,
    relays: Vec<String>,
    event_data: CalendarEventRequest,
) -> Result<String, String> {
    let keys = Keys::parse(&nsec).map_err(|e| e.to_string())?;
    let client = get_client(&keys, &relays).await?;

    // Always use Kind 31923 (Time-Based Calendar Event) per NIP-52
    let kind = Kind::from(31923);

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

    let content = event_data.description.unwrap_or_default();

    let event_builder = EventBuilder::new(kind, content).tags(tags);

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

    // Deleting a specific event ID
    let request = EventDeletionRequest::new().ids([event_id_obj]);
    let event_builder = EventBuilder::delete(request);

    let deletion_id = client
        .send_event_builder(event_builder)
        .await
        .map_err(|e| e.to_string())?;

    Ok(deletion_id.to_hex())
}
