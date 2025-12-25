mod commands;
mod reminders;
mod sync;

use reminders::{ReminderManager, ReminderSettings};
use std::sync::Arc;
use sync::{SyncManager, SyncSettings};
use tokio::sync::RwLock;

#[derive(Clone)]
struct SyncSettingsState {
    settings: Arc<RwLock<SyncSettings>>,
}

#[tauri::command]
async fn update_reminder_settings(
    settings: ReminderSettings,
    manager: tauri::State<'_, ReminderManager>,
) -> Result<(), String> {
    manager.update_settings(settings).await;
    Ok(())
}

#[tauri::command]
async fn update_sync_settings(
    settings: SyncSettings,
    manager: tauri::State<'_, SyncManager>,
    state: tauri::State<'_, SyncSettingsState>,
) -> Result<(), String> {
    manager.update_settings(settings.clone()).await;
    let mut current = state.settings.write().await;
    *current = settings;
    Ok(())
}

#[tauri::command]
async fn trigger_sync(
    manager: tauri::State<'_, SyncManager>,
    app: tauri::AppHandle,
) -> Result<(), String> {
    manager.manual_sync(app).await
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let reminder_manager = ReminderManager::new();
    let reminder_manager_clone = reminder_manager.clone();

    let sync_manager = SyncManager::new();
    let sync_manager_clone = sync_manager.clone();

    let sync_settings_state = SyncSettingsState {
        settings: Arc::new(RwLock::new(SyncSettings::default())),
    };

    tauri::Builder::default()
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .manage(reminder_manager)
        .manage(sync_manager)
        .manage(sync_settings_state)
        .setup(|app| {
            let handle = app.handle().clone();
            let handle_clone = handle.clone();

            tauri::async_runtime::spawn(async move {
                reminder_manager_clone.run_loop(handle).await;
            });

            tauri::async_runtime::spawn(async move {
                sync_manager_clone.run_loop(handle_clone).await;
            });

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::greet,
            commands::nostr::verify_nsec,
            commands::nostr::parse_pubkey,
            commands::nostr::generate_new_nsec,
            commands::nostr::fetch_calendar_events,
            commands::nostr::fetch_event_details,
            commands::nostr::publish_calendar_event,
            commands::nostr::publish_batch_calendar_events,
            commands::nostr::delete_calendar_event,
            commands::nostr::fetch_contact_list,
            commands::nostr::update_contact_list,
            commands::nostr::fetch_profiles,
            commands::nostr::send_direct_message,
            commands::nostr::fetch_calendars,
            commands::nostr::publish_calendar,
            commands::nostr::delete_calendar,
            commands::nostr::fetch_rsvps,
            commands::nostr::fetch_user_rsvps,
            commands::nostr::fetch_received_rsvps,
            commands::nostr::publish_rsvp,
            update_reminder_settings,
            update_sync_settings,
            trigger_sync
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
