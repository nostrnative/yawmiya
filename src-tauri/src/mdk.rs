use mdk_core::prelude::*;
use mdk_sqlite_storage::MdkSqliteStorage;
use nostr::event::builder::EventBuilder;
use nostr::{Event, EventId, Keys, Kind, RelayUrl, Tag, TagKind};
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
}

impl MdkManager {
    pub fn new() -> Self {
        Self {
            inner: Arc::new(RwLock::new(None)),
            settings: Arc::new(RwLock::new(MdkSettings::default())),
        }
    }

    pub async fn init(&self, app: &AppHandle, user_keys: Keys) -> Result<(), String> {
        let app_dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
        let db_path = app_dir.join("mdk_mls.db");
        let keys_path = app_dir.join("mdk_keys.json");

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

        let welcome_rumor = result.welcome_rumors.first().ok_or("No welcome rumor")?;
        inner
            .mdk
            .process_welcome(&EventId::all_zeros(), welcome_rumor)
            .map_err(|e| format!("Process welcome failed: {}", e))?;

        let welcomes = inner
            .mdk
            .get_pending_welcomes(None)
            .map_err(|e| format!("Get pending welcomes failed: {}", e))?;
        let welcome = welcomes
            .iter()
            .find(|w| w.group_name == month)
            .ok_or_else(|| {
                let available: Vec<String> =
                    welcomes.iter().map(|w| w.group_name.clone()).collect();
                format!(
                    "Welcome for month {} not found. Available welcomes: {:?}",
                    month, available
                )
            })?;
        inner
            .mdk
            .accept_welcome(welcome)
            .map_err(|e| format!("Accept welcome failed: {}", e))?;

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

        let event = EventBuilder::new(kind, "")
            .tags(tags)
            .build(inner.user_keys.public_key());

        let message_event = inner
            .mdk
            .create_message(&group.mls_group_id, event)
            .map_err(|e| e.to_string())?;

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

    pub async fn fetch_invisible_events(&self, month: &str) -> Result<Vec<Event>, String> {
        let group = self.ensure_monthly_group(month).await?;

        let inner_guard = self.inner.read().await;
        let inner = inner_guard.as_ref().ok_or("MDK not initialized")?;

        let messages = inner
            .mdk
            .get_messages(&group.mls_group_id, None)
            .map_err(|e| e.to_string())?;

        let mut events = Vec::new();
        for msg in messages {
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
}
