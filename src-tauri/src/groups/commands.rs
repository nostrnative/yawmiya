//! Tauri commands for group-key private calendars ("invisible events").

use std::path::PathBuf;

use nostr_sdk::prelude::Event;
use tauri::Manager;

use super::{GroupSync, GroupsManager};
use crate::nostr::models::CalendarEventRequest;
use crate::nostr::utils::get_client_with_signer;

fn data_dir(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    app.path().app_data_dir().map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn fetch_group_events(
    key: String,
    relays: Vec<String>,
    client_nsec: Option<String>,
    manager: tauri::State<'_, GroupsManager>,
    app: tauri::AppHandle,
) -> Result<GroupSync, String> {
    let client = get_client_with_signer(&key, &relays, client_nsec.as_deref()).await?;
    manager.fetch_events(&client, &data_dir(&app)?).await
}

#[tauri::command]
pub async fn publish_group_event(
    key: String,
    relays: Vec<String>,
    event: CalendarEventRequest,
    client_nsec: Option<String>,
    manager: tauri::State<'_, GroupsManager>,
    app: tauri::AppHandle,
) -> Result<Event, String> {
    let client = get_client_with_signer(&key, &relays, client_nsec.as_deref()).await?;
    manager
        .publish_event(&client, &data_dir(&app)?, event)
        .await
}

#[tauri::command]
pub async fn delete_group_event(
    key: String,
    relays: Vec<String>,
    identifier: String,
    client_nsec: Option<String>,
    manager: tauri::State<'_, GroupsManager>,
    app: tauri::AppHandle,
) -> Result<(), String> {
    let client = get_client_with_signer(&key, &relays, client_nsec.as_deref()).await?;
    manager
        .delete_event(&client, &data_dir(&app)?, &identifier)
        .await
}
