use nostr_sdk::prelude::*;
use std::borrow::Cow;
use std::time::Duration;

use super::models::{CalendarEventRequest, CalendarRequest, EventResponse};
use super::utils::{get_client, get_prioritized_relays, parse_public_key};
use crate::SyncSettingsState;

#[tauri::command]
pub async fn fetch_calendar_events(
    pubkey: String,
    relays: Vec<String>,
    range_start: Option<i64>,
    range_end: Option<i64>,
    authors: Option<Vec<String>>,
    sync_settings_state: tauri::State<'_, SyncSettingsState>,
) -> Result<Vec<EventResponse>, String> {
    let public_key = parse_public_key(&pubkey)?;
    let prioritized_relays = get_prioritized_relays(&sync_settings_state, &relays).await;
    let ephemeral_keys = Keys::generate();
    let client = get_client(&ephemeral_keys, &prioritized_relays).await?;

    let owned_events = client
        .fetch_events(
            Filter::new()
                .authors(vec![public_key])
                .kinds([Kind::from(31922), Kind::from(31923)]),
            Duration::from_secs(10),
        )
        .await
        .map_err(|e| e.to_string())?;

    let mut invited_filter = Filter::new()
        .kinds([Kind::from(31922), Kind::from(31923)])
        .pubkey(public_key);

    if let Some(auths) = authors {
        let pks: Result<Vec<PublicKey>, String> = auths
            .into_iter()
            .map(|a| PublicKey::from_hex(&a).map_err(|e| e.to_string()))
            .collect();
        invited_filter = invited_filter.authors(pks?);
    }

    let invited_events = client
        .fetch_events(invited_filter, Duration::from_secs(10))
        .await
        .map_err(|e| e.to_string())?;

    let events: Vec<_> = owned_events.into_iter().chain(invited_events).collect();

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
            EventId::all_zeros()
        })]);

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
