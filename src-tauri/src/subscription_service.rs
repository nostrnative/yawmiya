use nostr_sdk::prelude::*;
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::sync::Arc;
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_notification::NotificationExt;
use tokio::sync::RwLock;

#[derive(Clone, serde::Serialize, serde::Deserialize)]
pub struct SubscriptionSettings {
    pub pubkey: Option<String>,
    pub relays: Vec<String>,
    pub nsec: Option<String>,
    pub enabled: bool,
    pub notification_enabled: bool,
    pub last_notification_collected_at: Option<u64>,
}

impl Default for SubscriptionSettings {
    fn default() -> Self {
        Self {
            pubkey: None,
            relays: Vec::new(),
            nsec: None,
            enabled: true,
            notification_enabled: true,
            last_notification_collected_at: None,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "type")]
pub enum CalendarEventNotification {
    NewEvent {
        event: EventData,
        is_invitation: bool,
    },
    NewRSVP {
        rsvp: EventData,
        event_id: String,
        status: String,
    },
    UpdatedEvent {
        event: EventData,
    },
    DeletedEvent {
        event_id: String,
    },
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EventData {
    pub id: String,
    pub pubkey: String,
    pub created_at: i64,
    pub kind: u16,
    pub tags: Vec<Vec<String>>,
    pub content: String,
}

#[derive(Clone)]
pub struct SubscriptionService {
    settings: Arc<RwLock<SubscriptionSettings>>,
    client: Arc<RwLock<Option<Client>>>,
    is_running: Arc<RwLock<bool>>,
    processed_events: Arc<RwLock<HashSet<String>>>, // Track processed event IDs
}

impl SubscriptionService {
    pub fn new() -> Self {
        Self {
            settings: Arc::new(RwLock::new(SubscriptionSettings::default())),
            client: Arc::new(RwLock::new(None)),
            is_running: Arc::new(RwLock::new(false)),
            processed_events: Arc::new(RwLock::new(HashSet::new())),
        }
    }

    async fn save_settings(app: &AppHandle, settings: &SubscriptionSettings) -> Result<(), String> {
        let path = app
            .path()
            .app_config_dir()
            .map_err(|e| e.to_string())?
            .join("subscription_settings.json");
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        }
        let json = serde_json::to_string(settings).map_err(|e| e.to_string())?;
        std::fs::write(path, json).map_err(|e| e.to_string())?;
        Ok(())
    }

    async fn load_settings(app: &AppHandle) -> Option<SubscriptionSettings> {
        let path = app
            .path()
            .app_config_dir()
            .ok()?
            .join("subscription_settings.json");
        let json = std::fs::read_to_string(path).ok()?;
        serde_json::from_str(&json).ok()
    }

    pub async fn update_settings(&self, new_settings: SubscriptionSettings, app: AppHandle) {
        {
            let mut settings = self.settings.write().await;
            *settings = new_settings.clone();
        }

        // Persist settings
        let _ = Self::save_settings(&app, &new_settings).await;
    }

    pub async fn run_loop(&self, app: AppHandle) {
        // Load persisted settings
        if let Some(persisted) = Self::load_settings(&app).await {
            let mut settings = self.settings.write().await;
            *settings = persisted;
        }

        let mut interval = tokio::time::interval(Duration::from_secs(10));

        loop {
            interval.tick().await;

            let settings = {
                let settings_guard = self.settings.read().await;
                settings_guard.clone()
            };

            if !settings.enabled || settings.pubkey.is_none() {
                // Stop current subscription if running
                if *self.is_running.read().await {
                    self.stop_subscription().await;
                }
                continue;
            }

            // Check if we need to start or restart subscription
            let needs_restart = {
                let is_running = *self.is_running.read().await;
                let client_guard = self.client.read().await;
                !is_running || client_guard.is_none()
            };

            if needs_restart {
                if let Err(_e) = self.start_subscription(app.clone(), &settings).await {
                    // Wait longer before retrying on error
                    tokio::time::sleep(Duration::from_secs(30)).await;
                }
            }
        }
    }

    async fn start_subscription(
        &self,
        app: AppHandle,
        settings: &SubscriptionSettings,
    ) -> Result<(), String> {
        // Stop any existing subscription
        self.stop_subscription().await;

        let pubkey = settings.pubkey.as_ref().ok_or("No pubkey provided")?;
        let user_pubkey = PublicKey::from_hex(pubkey).map_err(|e| e.to_string())?;

        // Create new client
        let keys = Keys::generate(); // Ephemeral keys for subscription
        let client = Client::new(keys);

        // Connect to relays
        let mut connected_relays = 0;
        for relay in &settings.relays {
            if let Ok(url) = RelayUrl::parse(relay) {
                match client.add_relay(url).await {
                    Ok(_) => {
                        connected_relays += 1;
                    }
                    Err(_e) => {}
                }
            }
        }

        if connected_relays == 0 {
            return Err("No relays could be added".to_string());
        }

        // Connect to relays
        client.connect().await;

        // Create subscription filters
        let filters = self.create_filters(&user_pubkey).await;

        // Subscribe to events
        let mut subscribed_filters = 0;
        for filter in filters {
            match client.subscribe(filter, None).await {
                Ok(_) => {
                    subscribed_filters += 1;
                }
                Err(_e) => {}
            }
        }

        if subscribed_filters == 0 {
            return Err("No filters could be subscribed".to_string());
        }

        // Store client and set running flag
        {
            let mut client_guard = self.client.write().await;
            *client_guard = Some(client.clone());
        }

        {
            let mut running = self.is_running.write().await;
            *running = true;
        }

        // Start notification handling
        self.handle_notifications(app, user_pubkey, client, settings.notification_enabled)
            .await;

        Ok(())
    }

    async fn create_filters(&self, user_pubkey: &PublicKey) -> Vec<Filter> {
        vec![
            // Calendar events authored by user (for updates/deletions)
            Filter::new()
                .author(*user_pubkey)
                .kinds([Kind::from(31922), Kind::from(31923)]),
            // Calendar events where user is invited (p-tagged)
            Filter::new()
                .kinds([
                    Kind::from(31922),
                    Kind::from(31923),
                    Kind::from(31924),
                    Kind::from(31925),
                ])
                .pubkey(*user_pubkey),
            // RSVPs to user's events
            Filter::new().kind(Kind::from(31925)).pubkey(*user_pubkey),
            // User's own RSVPs (for tracking)
            Filter::new().author(*user_pubkey).kinds([
                Kind::from(31922),
                Kind::from(31923),
                Kind::from(31924),
                Kind::from(31925),
            ]),
            // Event deletions by user
            Filter::new().author(*user_pubkey).kind(Kind::from(5)),
        ]
    }

    async fn handle_notifications(
        &self,
        app: AppHandle,
        user_pubkey: PublicKey,
        client: Client,
        notification_enabled: bool,
    ) {
        let is_running = self.is_running.clone();
        let processed_events = self.processed_events.clone();
        let settings_state = self.settings.clone();

        tokio::spawn(async move {
            let mut notifications = client.notifications();

            while *is_running.read().await {
                match tokio::time::timeout(Duration::from_secs(30), notifications.recv()).await {
                    Ok(Ok(notification)) => {
                        match notification {
                            RelayPoolNotification::Event { event, .. } => {
                                let event_id = event.id.to_hex();

                                // Check if we've already processed this event
                                {
                                    let mut processed = processed_events.write().await;
                                    if processed.contains(&event_id) {
                                        continue;
                                    }
                                    processed.insert(event_id.clone());

                                    // Limit memory usage by keeping only recent events
                                    if processed.len() > 1000 {
                                        processed.clear();
                                    }
                                }

                                if let Some(calendar_notification) =
                                    Self::process_event(&event, &user_pubkey).await
                                {
                                    // Filter by last notification collected date
                                    let mut should_notify = true;
                                    {
                                        let settings = settings_state.read().await;
                                        if let Some(last_collected) =
                                            settings.last_notification_collected_at
                                        {
                                            if event.created_at.as_secs() <= last_collected {
                                                should_notify = false;
                                            }
                                        }
                                    }

                                    if should_notify {
                                        // Emit to frontend
                                        let _ = app.emit(
                                            "calendar-event-notification",
                                            &calendar_notification,
                                        );

                                        // Show system notification if enabled (only for important events)
                                        if notification_enabled {
                                            match &calendar_notification {
                                                CalendarEventNotification::NewEvent {
                                                    is_invitation,
                                                    ..
                                                } => {
                                                    if *is_invitation {
                                                        Self::show_system_notification(
                                                            &app,
                                                            &calendar_notification,
                                                        )
                                                        .await;
                                                    }
                                                }
                                                CalendarEventNotification::NewRSVP { .. } => {
                                                    // Don't show system notification for RSVPs, frontend will handle
                                                }
                                                _ => {
                                                    Self::show_system_notification(
                                                        &app,
                                                        &calendar_notification,
                                                    )
                                                    .await;
                                                }
                                            }
                                        }

                                        // Update last notification collected timestamp
                                        {
                                            let mut settings = settings_state.write().await;
                                            let current_last = settings
                                                .last_notification_collected_at
                                                .unwrap_or(0);
                                            if event.created_at.as_secs() > current_last {
                                                settings.last_notification_collected_at =
                                                    Some(event.created_at.as_secs());

                                                // Persist updated timestamp
                                                let settings_clone = settings.clone();
                                                let app_clone = app.clone();
                                                tokio::spawn(async move {
                                                    let _ = Self::save_settings(
                                                        &app_clone,
                                                        &settings_clone,
                                                    )
                                                    .await;
                                                });
                                            }
                                        }
                                    }
                                }
                            }
                            RelayPoolNotification::Message { message, .. } => {
                                if let RelayMessage::Event { event, .. } = message {
                                    let event_id = event.id.to_hex();

                                    // Check if we've already processed this event
                                    {
                                        let mut processed = processed_events.write().await;
                                        if processed.contains(&event_id) {
                                            continue;
                                        }
                                        processed.insert(event_id.clone());

                                        // Limit memory usage by keeping only recent events
                                        if processed.len() > 1000 {
                                            processed.clear();
                                        }
                                    }

                                    if let Some(calendar_notification) =
                                        Self::process_event(&event, &user_pubkey).await
                                    {
                                        // Filter by last notification collected date
                                        let mut should_notify = true;
                                        {
                                            let settings = settings_state.read().await;
                                            if let Some(last_collected) =
                                                settings.last_notification_collected_at
                                            {
                                                if event.created_at.as_secs() <= last_collected {
                                                    should_notify = false;
                                                }
                                            }
                                        }

                                        if should_notify {
                                            // Emit to frontend
                                            let _ = app.emit(
                                                "calendar-event-notification",
                                                &calendar_notification,
                                            );

                                            // Show system notification if enabled (only for important events)
                                            if notification_enabled {
                                                match &calendar_notification {
                                                    CalendarEventNotification::NewEvent {
                                                        is_invitation,
                                                        ..
                                                    } => {
                                                        if *is_invitation {
                                                            Self::show_system_notification(
                                                                &app,
                                                                &calendar_notification,
                                                            )
                                                            .await;
                                                        }
                                                    }
                                                    CalendarEventNotification::NewRSVP {
                                                        ..
                                                    } => {
                                                        // Don't show system notification for RSVPs, frontend will handle
                                                    }
                                                    _ => {
                                                        Self::show_system_notification(
                                                            &app,
                                                            &calendar_notification,
                                                        )
                                                        .await;
                                                    }
                                                }
                                            }

                                            // Update last notification collected timestamp
                                            {
                                                let mut settings = settings_state.write().await;
                                                let current_last = settings
                                                    .last_notification_collected_at
                                                    .unwrap_or(0);
                                                if event.created_at.as_secs() > current_last {
                                                    settings.last_notification_collected_at =
                                                        Some(event.created_at.as_secs());
                                                }
                                            }
                                        }
                                    }
                                }
                            }
                            RelayPoolNotification::Shutdown => {
                                break;
                            }
                        }
                    }
                    Ok(Err(_e)) => {
                        break;
                    }
                    Err(_) => {
                        // Timeout, continue loop
                        continue;
                    }
                }
            }
        });
    }

    async fn process_event(
        event: &Event,
        user_pubkey: &PublicKey,
    ) -> Option<CalendarEventNotification> {
        let event_data = EventData {
            id: event.id.to_hex(),
            pubkey: event.pubkey.to_hex(),
            created_at: event.created_at.as_secs() as i64,
            kind: event.kind.as_u16(),
            tags: event.tags.iter().map(|t| t.clone().to_vec()).collect(),
            content: event.content.to_string(),
        };

        match event.kind.as_u16() {
            // Calendar events
            31922 | 31923 => {
                let is_invitation = event.pubkey != *user_pubkey
                    && event.tags.iter().any(|tag| {
                        let vec = tag.as_slice();
                        vec.first() == Some(&"p".to_string())
                            && vec.get(1) == Some(&user_pubkey.to_hex())
                    });

                Some(CalendarEventNotification::NewEvent {
                    event: event_data,
                    is_invitation,
                })
            }
            // RSVPs
            31925 => {
                // Find the event ID this RSVP is for
                let event_id = event
                    .tags
                    .iter()
                    .find_map(|tag| {
                        let vec = tag.as_slice();
                        if vec.first() == Some(&"a".to_string())
                            || vec.first() == Some(&"e".to_string())
                        {
                            vec.get(1).cloned()
                        } else {
                            None
                        }
                    })
                    .unwrap_or_default();

                // Find the RSVP status
                let status = event
                    .tags
                    .iter()
                    .find_map(|tag| {
                        let vec = tag.as_slice();
                        if vec.first() == Some(&"status".to_string()) {
                            vec.get(1).cloned()
                        } else {
                            None
                        }
                    })
                    .unwrap_or_default();

                Some(CalendarEventNotification::NewRSVP {
                    rsvp: event_data,
                    event_id,
                    status,
                })
            }
            // Deletions
            5 => {
                // Find deleted event ID
                let deleted_event_id = event
                    .tags
                    .iter()
                    .find_map(|tag| {
                        let vec = tag.as_slice();
                        if vec.first() == Some(&"e".to_string())
                            || vec.first() == Some(&"a".to_string())
                        {
                            vec.get(1).cloned()
                        } else {
                            None
                        }
                    })
                    .unwrap_or_default();

                Some(CalendarEventNotification::DeletedEvent {
                    event_id: deleted_event_id,
                })
            }
            _ => None,
        }
    }

    async fn show_system_notification(app: &AppHandle, notification: &CalendarEventNotification) {
        let (title, body) = match notification {
            CalendarEventNotification::NewEvent {
                event,
                is_invitation,
            } => {
                if *is_invitation {
                    let event_title = event
                        .tags
                        .iter()
                        .find_map(|tag| {
                            if tag.first() == Some(&"title".to_string()) {
                                tag.get(1).cloned()
                            } else {
                                None
                            }
                        })
                        .unwrap_or_else(|| "Untitled Event".to_string());

                    (
                        "New Event Invitation".to_string(),
                        format!("You've been invited to '{}'", event_title),
                    )
                } else {
                    return; // Don't show notifications for own events
                }
            }
            CalendarEventNotification::NewRSVP { status, .. } => (
                "New RSVP".to_string(),
                format!("Someone {} to your event", status),
            ),
            CalendarEventNotification::UpdatedEvent { .. } => (
                "Event Updated".to_string(),
                "One of your events has been updated".to_string(),
            ),
            CalendarEventNotification::DeletedEvent { .. } => (
                "Event Deleted".to_string(),
                "An event has been deleted".to_string(),
            ),
        };

        if let Err(_e) = app
            .notification()
            .builder()
            .title(&title)
            .body(&body)
            .show()
        {}
    }

    pub async fn stop_subscription(&self) {
        {
            let mut running = self.is_running.write().await;
            *running = false;
        }

        if let Some(client) = self.client.write().await.take() {
            client.shutdown().await;
        }

        // Clear processed events cache
        {
            let mut processed = self.processed_events.write().await;
            processed.clear();
        }
    }

    pub async fn is_running(&self) -> bool {
        *self.is_running.read().await
    }
}

impl Drop for SubscriptionService {
    fn drop(&mut self) {
        let is_running = self.is_running.clone();
        let client = self.client.clone();
        tokio::spawn(async move {
            {
                let mut running = is_running.write().await;
                *running = false;
            }
            if let Some(client) = client.write().await.take() {
                client.shutdown().await;
            }
        });
    }
}
