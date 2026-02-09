mod reminders;
mod subscription_service;
mod email;

use reminders::{ReminderManager, ReminderSettings};
use std::sync::Arc;
use subscription_service::{SubscriptionService, SubscriptionSettings};
use tauri_plugin_nostrnative::calendar::calendar_sync::{SyncManager, SyncSettings};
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
    force_all: Option<bool>,
) -> Result<(), String> {
    manager.manual_sync(app, force_all.unwrap_or(false)).await
}

#[tauri::command]
async fn update_subscription_settings(
    settings: SubscriptionSettings,
    service: tauri::State<'_, SubscriptionService>,
    app: tauri::AppHandle,
) -> Result<(), String> {
    service.update_settings(settings, app).await;
    Ok(())
}

#[tauri::command]
async fn is_subscription_running(
    service: tauri::State<'_, SubscriptionService>,
) -> Result<bool, String> {
    Ok(service.is_running().await)
}

#[tauri::command]
fn get_app_version() -> String {
    env!("CARGO_PKG_VERSION").to_string()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let reminder_manager = ReminderManager::new();
    let reminder_manager_clone = reminder_manager.clone();

    let sync_manager = SyncManager::new();
    let sync_manager_clone = sync_manager.clone();

    let subscription_service = SubscriptionService::new();
    let subscription_service_clone = subscription_service.clone();

    let sync_settings_state = SyncSettingsState {
        settings: Arc::new(RwLock::new(SyncSettings::default())),
    };

    tauri::Builder::default()
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_nostrnative::init())
        .manage(reminder_manager)
        .manage(sync_manager)
        .manage(sync_settings_state)
        .manage(subscription_service)
        .setup(|app| {
            let handle = app.handle().clone();
            let handle_clone = handle.clone();
            let handle_clone2 = handle.clone();

            tauri::async_runtime::spawn(async move {
                reminder_manager_clone.run_loop(handle).await;
            });

            tauri::async_runtime::spawn(async move {
                sync_manager_clone.run_loop(handle_clone).await;
            });

            tauri::async_runtime::spawn(async move {
                subscription_service_clone.run_loop(handle_clone2).await;
            });

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            update_reminder_settings,
            update_sync_settings,
            trigger_sync,
            update_subscription_settings,
            is_subscription_running,
            get_app_version,
            email::send_email,
            email::send_email_via_llm,
            email::send_email_via_service,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
