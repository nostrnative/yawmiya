use ::nostr::event::builder::EventBuilder;
use ::nostr::{Event, Keys, Kind, RelayUrl, Tag, TagKind};
use mdk_core::prelude::*;
use mdk_sqlite_storage::MdkSqliteStorage;
use serde::{Deserialize, Serialize};
use std::borrow::Cow;
use std::collections::HashMap;
use std::sync::Arc;
use tauri::AppHandle;
use tauri::Manager;
use tokio::sync::RwLock;

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct MdkSettings {
    pub relay_url: String,
    pub enabled: bool,
}

impl Default for MdkSettings {
    fn default() -> Self {
        Self {
            relay_url: "ws://localhost:4869".to_string(),
            enabled: false,
        }
    }
}

pub struct MdkManager {
    inner: Arc<RwLock<Option<MdkInner>>>,
    settings: Arc<RwLock<MdkSettings>>,
    db_path: Arc<RwLock<Option<std::path::PathBuf>>>,
}

struct MdkInner {
    mdk: MDK<MdkSqliteStorage>,
    app_keys: Keys,
    user_keys: Keys,
    groups: HashMap<String, GroupData>, // Month -> GroupData
}

#[derive(Clone)]
struct GroupData {
    mls_group_id: GroupId,
    #[allow(unused)]
    nostr_group_id: Vec<u8>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct CalendarEventRequest {
    pub id: Option<String>,
    pub title: String,
    pub description: Option<String>,
    pub start: i64,
    pub end: Option<i64>,
    pub location: Option<String>,
    pub identifier: String,
    pub reminder_minutes: Option<u64>,
    pub is_all_day: bool,
    pub old_event_id: Option<String>,
    pub calendar_id: Option<String>,
    pub color: Option<String>,
    pub p_tags: Option<Vec<String>>,
    pub freq: Option<String>,
    pub until: Option<i64>,
    pub start_tzid: Option<String>,
    pub end_tzid: Option<String>,
}

impl MdkManager {
    pub fn new() -> Self {
        Self {
            inner: Arc::new(RwLock::new(None)),
            settings: Arc::new(RwLock::new(MdkSettings::default())),
            db_path: Arc::new(RwLock::new(None)),
        }
    }

    pub async fn init(&self, app: &AppHandle, user_keys: Keys) -> Result<(), String> {
        let app_dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
        let db_path = app_dir.join("mdk_mls.db");
        let keys_path = app_dir.join("mdk_keys.json");

        {
            let mut db_path_guard = self.db_path.write().await;
            *db_path_guard = Some(db_path.clone());
        }

        if !app_dir.exists() {
            std::fs::create_dir_all(&app_dir).map_err(|e| e.to_string())?;
        }

        let app_keys = if keys_path.exists() {
            let content = std::fs::read_to_string(&keys_path).map_err(|e| e.to_string())?;
            let secret_key: String = serde_json::from_str(&content).map_err(|e| e.to_string())?;
            Keys::parse(&secret_key).map_err(|e| e.to_string())?
        } else {
            let keys = Keys::generate();
            let secret_key = keys.secret_key().to_secret_hex();
            std::fs::write(&keys_path, serde_json::to_string(&secret_key).unwrap())
                .map_err(|e| e.to_string())?;
            keys
        };

        let storage = MdkSqliteStorage::new_unencrypted(db_path).map_err(|e| e.to_string())?;
        let mdk = MDK::new(storage);

        let mut groups_map = HashMap::new();
        if let Ok(groups) = mdk.get_groups() {
            for group in groups {
                groups_map.insert(
                    group.name.clone(),
                    GroupData {
                        mls_group_id: group.mls_group_id,
                        nostr_group_id: group.nostr_group_id.to_vec(),
                    },
                );
            }
        }

        let mut inner_guard = self.inner.write().await;
        *inner_guard = Some(MdkInner {
            mdk,
            app_keys,
            user_keys,
            groups: groups_map,
        });

        Ok(())
    }

    pub async fn update_settings(&self, settings: MdkSettings) {
        let mut current = self.settings.write().await;
        *current = settings;
    }

    pub async fn get_settings(&self) -> MdkSettings {
        self.settings.read().await.clone()
    }

    async fn ensure_monthly_group(&self, month: &str) -> Result<GroupData, String> {
        let mut inner_guard = self.inner.write().await;
        let inner = inner_guard.as_mut().ok_or("MDK not initialized")?;

        if let Some(group) = inner.groups.get(month) {
            return Ok(group.clone());
        }

        let settings = self.settings.read().await;
        let relay_url = RelayUrl::parse(&settings.relay_url).map_err(|e| e.to_string())?;

        let (user_kp_encoded, user_kp_tags, _) = inner
            .mdk
            .create_key_package_for_event(&inner.user_keys.public_key(), vec![relay_url.clone()])
            .map_err(|e| e.to_string())?;

        let user_kp_event = EventBuilder::new(Kind::MlsKeyPackage, user_kp_encoded)
            .tags(user_kp_tags)
            .build(inner.user_keys.public_key())
            .sign(&inner.user_keys)
            .await
            .map_err(|e| e.to_string())?;

        let config = NostrGroupConfigData::new(
            month.to_string(),
            format!("Invisible events for {}", month),
            None,
            None,
            None,
            vec![relay_url.clone()],
            vec![inner.app_keys.public_key(), inner.user_keys.public_key()],
        );

        let result = inner
            .mdk
            .create_group(&inner.app_keys.public_key(), vec![user_kp_event], config)
            .map_err(|e| format!("Create group failed: {}", e))?;

        let group_data = GroupData {
            mls_group_id: result.group.mls_group_id,
            nostr_group_id: result.group.nostr_group_id.to_vec(),
        };

        inner.groups.insert(month.to_string(), group_data.clone());

        Ok(group_data)
    }

    pub async fn send_invisible_event(
        &self,
        month: &str,
        req: CalendarEventRequest,
    ) -> Result<Event, String> {
        let group = self.ensure_monthly_group(month).await?;

        let mut inner_guard = self.inner.write().await;
        let inner = inner_guard.as_mut().ok_or("MDK not initialized")?;

        let kind = if req.is_all_day {
            Kind::Custom(31922)
        } else {
            Kind::Custom(31923)
        };
        let mut tags = vec![Tag::identifier(req.identifier), Tag::title(req.title)];

        if let Some(desc) = req.description {
            tags.push(Tag::description(desc));
        }

        if req.is_all_day {
            let start_date = chrono::DateTime::from_timestamp(req.start, 0)
                .map(|dt| dt.format("%Y-%m-%d").to_string())
                .unwrap_or_default();
            tags.push(Tag::custom(
                TagKind::Custom(Cow::Borrowed("start")),
                vec![start_date],
            ));
        } else {
            tags.push(Tag::custom(
                TagKind::Custom(Cow::Borrowed("start")),
                vec![req.start.to_string()],
            ));
            if let Some(end) = req.end {
                tags.push(Tag::custom(
                    TagKind::Custom(Cow::Borrowed("end")),
                    vec![end.to_string()],
                ));
            }
        }

        if let Some(loc) = req.location {
            tags.push(Tag::custom(TagKind::from("location"), vec![loc]));
        }

        if let Some(color) = req.color {
            tags.push(Tag::custom(
                TagKind::Custom(Cow::Borrowed("color")),
                vec![color],
            ));
        }

        if let Some(freq) = req.freq {
            tags.push(Tag::custom(
                TagKind::Custom(Cow::Borrowed("freq")),
                vec![freq],
            ));
        }

        if let Some(until) = req.until {
            tags.push(Tag::custom(
                TagKind::Custom(Cow::Borrowed("until")),
                vec![until.to_string()],
            ));
        }

        if let Some(tzid) = req.start_tzid {
            tags.push(Tag::custom(
                TagKind::Custom(Cow::Borrowed("start_tzid")),
                vec![tzid],
            ));
        }

        if let Some(tzid) = req.end_tzid {
            tags.push(Tag::custom(
                TagKind::Custom(Cow::Borrowed("end_tzid")),
                vec![tzid],
            ));
        }

        if let Some(p_tags) = req.p_tags {
            for p in p_tags {
                if let Ok(pk) = ::nostr::PublicKey::from_hex(&p) {
                    tags.push(Tag::public_key(pk));
                }
            }
        }

        let event = EventBuilder::new(kind, "")
            .tags(tags)
            .build(inner.user_keys.public_key());

        let message_event = inner
            .mdk
            .create_message(&group.mls_group_id, event)
            .map_err(|e| e.to_string())?;

        // Automatically publish to the MDK relay
        let _ = self.publish_mdk_event(message_event.clone()).await;

        Ok(message_event)
    }

    pub async fn process_received_event(&self, event: &Event) -> Result<(), String> {
        let mut inner_guard = self.inner.write().await;
        let inner = inner_guard.as_mut().ok_or("MDK not initialized")?;

        inner
            .mdk
            .process_message(event)
            .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub async fn delete_invisible_event(
        &self,
        month: &str,
        identifier: &str,
    ) -> Result<(), String> {
        let group = self.ensure_monthly_group(month).await?;

        let mut inner_guard = self.inner.write().await;
        let inner = inner_guard.as_mut().ok_or("MDK not initialized")?;

        // Try to find the event to get its kind
        let messages = inner
            .mdk
            .get_messages(&group.mls_group_id, None)
            .map_err(|e| e.to_string())?;

        let msg = messages
            .iter()
            .find(|m| {
                m.tags
                    .iter()
                    .any(|t| t.kind() == TagKind::d() && t.content() == Some(identifier))
            })
            .ok_or("Event not found")?;

        let coordinate = format!(
            "{}:{}:{}",
            msg.kind.as_u16(),
            msg.pubkey.to_hex(),
            identifier
        );

        let tags = vec![Tag::parse(["a", &coordinate]).map_err(|e| e.to_string())?];

        let event = EventBuilder::new(Kind::EventDeletion, "Deleting invisible event")
            .tags(tags)
            .build(inner.user_keys.public_key());

        println!("{:?}", event);
        let message_event = inner
            .mdk
            .create_message(&group.mls_group_id, event)
            .map_err(|e| e.to_string())?;

        // Automatically publish the deletion message to the MDK relay
        let _ = self.publish_mdk_event(message_event).await;

        Ok(())
    }

    pub async fn update_invisible_event(
        &self,
        month: &str,
        old_identifier: &str,
        req: CalendarEventRequest,
    ) -> Result<Event, String> {
        // Delete the old event first
        self.delete_invisible_event(month, old_identifier).await?;
        // Send the new event
        self.send_invisible_event(month, req).await
    }

    pub async fn fetch_invisible_events(&self, month: &str) -> Result<Vec<Event>, String> {
        let group = self.ensure_monthly_group(month).await?;

        let inner_guard = self.inner.read().await;
        let inner = inner_guard.as_ref().ok_or("MDK not initialized")?;

        let messages = inner
            .mdk
            .get_messages(&group.mls_group_id, None)
            .map_err(|e| e.to_string())?;

        let mut events = Vec::new();
        let mut deleted_coordinates = std::collections::HashSet::new();

        // Pass 1: Find all deletion events (Kind 5)
        for msg in &messages {
            if msg.kind == Kind::EventDeletion {
                for tag in msg.tags.iter() {
                    if let Some(coordinate) = tag.content() {
                        deleted_coordinates.insert(coordinate.to_string());
                    }
                }
            }
        }

        // Pass 2: Build final list, excluding events that match a deleted coordinate
        for msg in messages {
            if msg.kind == Kind::EventDeletion {
                println!("{:?}", msg);
                continue;
            }

            // Construct this event's coordinate
            let identifier = msg
                .tags
                .iter()
                .find(|t| t.kind() == TagKind::d())
                .and_then(|t| t.content())
                .unwrap_or_default();

            let coordinate = format!(
                "{}:{}:{}",
                msg.kind.as_u16(),
                msg.pubkey.to_hex(),
                identifier
            );

            if deleted_coordinates.contains(&coordinate) {
                continue;
            }

            let event = EventBuilder::new(msg.kind, msg.content)
                .tags(msg.tags)
                .custom_created_at(msg.created_at)
                .build(msg.pubkey)
                .sign(&inner.user_keys)
                .await
                .map_err(|e| e.to_string())?;
            events.push(event);
        }

        Ok(events)
    }

    async fn publish_mdk_event(&self, event: Event) -> Result<(), String> {
        let settings = self.get_settings().await;
        let client = nostr_sdk::Client::new(Keys::generate());
        client
            .add_relay(settings.relay_url)
            .await
            .map_err(|e| e.to_string())?;
        client.connect().await;
        client.send_event(&event).await.map_err(|e| e.to_string())?;
        let _ = client.disconnect().await;
        Ok(())
    }
}
