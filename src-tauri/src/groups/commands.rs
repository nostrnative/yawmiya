//! Tauri commands for group-key private calendars ("invisible events").
//!
//! Nothing returned here carries a group secret: groups and invites reach
//! the webview as `GroupSummary` / `InviteSummary`.

use std::path::PathBuf;

use nostr_sdk::prelude::{Client, Event};
use tauri::Manager;

use super::share::InviteSummary;
use super::{GroupSummary, GroupSync, GroupsManager, InviteCheck};
use crate::nostr::models::CalendarEventRequest;
use crate::nostr::utils::get_client_with_signer;

fn data_dir(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    app.path().app_data_dir().map_err(|e| e.to_string())
}

async fn client(key: &str, relays: &[String], client_nsec: Option<&str>) -> Result<Client, String> {
    get_client_with_signer(key, relays, client_nsec).await
}

#[tauri::command]
pub async fn fetch_group_events(
    key: String,
    relays: Vec<String>,
    client_nsec: Option<String>,
    manager: tauri::State<'_, GroupsManager>,
    app: tauri::AppHandle,
) -> Result<GroupSync, String> {
    let client = client(&key, &relays, client_nsec.as_deref()).await?;
    manager.fetch_events(&client, &data_dir(&app)?).await
}

#[tauri::command]
pub async fn publish_group_event(
    key: String,
    relays: Vec<String>,
    event: CalendarEventRequest,
    group_pk: Option<String>,
    client_nsec: Option<String>,
    manager: tauri::State<'_, GroupsManager>,
    app: tauri::AppHandle,
) -> Result<Event, String> {
    let client = client(&key, &relays, client_nsec.as_deref()).await?;
    manager
        .publish_event(&client, &data_dir(&app)?, event, group_pk)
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
    let client = client(&key, &relays, client_nsec.as_deref()).await?;
    manager
        .delete_event(&client, &data_dir(&app)?, &identifier)
        .await
}

#[tauri::command]
pub async fn list_groups(
    key: String,
    relays: Vec<String>,
    client_nsec: Option<String>,
    manager: tauri::State<'_, GroupsManager>,
    app: tauri::AppHandle,
) -> Result<Vec<GroupSummary>, String> {
    let client = client(&key, &relays, client_nsec.as_deref()).await?;
    manager.list_groups(&client, &data_dir(&app)?).await
}

#[tauri::command]
pub async fn create_group(
    key: String,
    relays: Vec<String>,
    name: String,
    client_nsec: Option<String>,
    manager: tauri::State<'_, GroupsManager>,
    app: tauri::AppHandle,
) -> Result<GroupSummary, String> {
    let client = client(&key, &relays, client_nsec.as_deref()).await?;
    manager.create_group(&client, &data_dir(&app)?, &name).await
}

#[tauri::command]
pub async fn invite_group_members(
    key: String,
    relays: Vec<String>,
    group_pk: String,
    members: Vec<String>,
    client_nsec: Option<String>,
    manager: tauri::State<'_, GroupsManager>,
    app: tauri::AppHandle,
) -> Result<GroupSummary, String> {
    let client = client(&key, &relays, client_nsec.as_deref()).await?;
    manager
        .invite_members(&client, &data_dir(&app)?, &group_pk, &members)
        .await
}

#[tauri::command]
pub async fn remove_group_member(
    key: String,
    relays: Vec<String>,
    group_pk: String,
    member: String,
    client_nsec: Option<String>,
    manager: tauri::State<'_, GroupsManager>,
    app: tauri::AppHandle,
) -> Result<GroupSummary, String> {
    let client = client(&key, &relays, client_nsec.as_deref()).await?;
    manager
        .remove_member(&client, &data_dir(&app)?, &group_pk, &member)
        .await
}

#[tauri::command]
pub async fn leave_group(
    key: String,
    relays: Vec<String>,
    group_pk: String,
    client_nsec: Option<String>,
    manager: tauri::State<'_, GroupsManager>,
    app: tauri::AppHandle,
) -> Result<(), String> {
    let client = client(&key, &relays, client_nsec.as_deref()).await?;
    manager
        .leave_group(&client, &data_dir(&app)?, &group_pk)
        .await
}

#[tauri::command]
pub async fn list_group_invites(
    key: String,
    relays: Vec<String>,
    client_nsec: Option<String>,
    manager: tauri::State<'_, GroupsManager>,
    app: tauri::AppHandle,
) -> Result<Vec<InviteSummary>, String> {
    let client = client(&key, &relays, client_nsec.as_deref()).await?;
    manager.list_invites(&client, &data_dir(&app)?).await
}

/// Explicit, batched invite discovery (the only one for remote signers).
/// Whether a signer is remote is decided in Rust from the resolved signer,
/// never from a frontend flag.
#[tauri::command]
pub async fn check_group_invites(
    key: String,
    relays: Vec<String>,
    client_nsec: Option<String>,
    manager: tauri::State<'_, GroupsManager>,
    app: tauri::AppHandle,
) -> Result<InviteCheck, String> {
    let client = client(&key, &relays, client_nsec.as_deref()).await?;
    manager.check_invites(&client, &data_dir(&app)?).await
}

#[tauri::command]
pub async fn accept_group_invite(
    key: String,
    relays: Vec<String>,
    invite_id: String,
    client_nsec: Option<String>,
    manager: tauri::State<'_, GroupsManager>,
    app: tauri::AppHandle,
) -> Result<GroupSummary, String> {
    let client = client(&key, &relays, client_nsec.as_deref()).await?;
    manager
        .accept_invite(&client, &data_dir(&app)?, &invite_id)
        .await
}

#[tauri::command]
pub async fn decline_group_invite(
    key: String,
    relays: Vec<String>,
    invite_id: String,
    client_nsec: Option<String>,
    manager: tauri::State<'_, GroupsManager>,
    app: tauri::AppHandle,
) -> Result<(), String> {
    let client = client(&key, &relays, client_nsec.as_deref()).await?;
    manager
        .decline_invite(&client, &data_dir(&app)?, &invite_id)
        .await
}
