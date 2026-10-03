//! Tauri commands for account secrets. None of them return a secret except
//! [`secrets_reveal_nsec`], which first asks the user in a native dialog.

use std::sync::Arc;

use tauri::State;

use super::account::{self, StoredAccount};
use super::store::SecretStore;

type Store<'a> = State<'a, Arc<SecretStore>>;

/// Keychain I/O can block (D-Bus, Security framework), so keep it off the
/// async workers.
async fn blocking<T, F>(store: &Store<'_>, f: F) -> Result<T, String>
where
    T: Send + 'static,
    F: FnOnce(&SecretStore) -> Result<T, String> + Send + 'static,
{
    let store = Arc::clone(store.inner());
    tauri::async_runtime::spawn_blocking(move || f(&store))
        .await
        .map_err(|e| format!("secret store task failed: {e}"))?
}

/// Move a login credential into secure storage; returns handles to keep.
#[tauri::command]
pub async fn secrets_store_account(
    signer: String,
    client_secret: Option<String>,
    pubkey: Option<String>,
    store: Store<'_>,
) -> Result<StoredAccount, String> {
    blocking(&store, move |s| {
        account::store_account(s, &signer, client_secret.as_deref(), pubkey.as_deref())
    })
    .await
}

/// Create a new local-key identity; the key never reaches the webview.
#[tauri::command]
pub async fn secrets_generate_account(store: Store<'_>) -> Result<StoredAccount, String> {
    blocking(&store, account::generate_account).await
}

/// Delete both secrets of an account (on account removal).
#[tauri::command]
pub async fn secrets_delete_account(pubkey: String, store: Store<'_>) -> Result<(), String> {
    blocking(&store, move |s| s.delete_account(&pubkey)).await
}

/// Return a local account's `nsec` after the user confirms natively, so a
/// script running in the webview cannot read it silently.
#[tauri::command]
pub async fn secrets_reveal_nsec(
    pubkey: String,
    app: tauri::AppHandle,
    store: Store<'_>,
) -> Result<String, String> {
    if !confirm_reveal(&app).await {
        return Err("Cancelled".to_string());
    }
    blocking(&store, move |s| account::reveal_nsec(s, &pubkey)).await
}

async fn confirm_reveal(app: &tauri::AppHandle) -> bool {
    use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};
    let (tx, rx) = tokio::sync::oneshot::channel();
    app.dialog()
        .message(
            "Anyone with your private key controls your Nostr identity. Only reveal it to back it up somewhere safe.",
        )
        .title("Reveal private key?")
        .kind(MessageDialogKind::Warning)
        .buttons(MessageDialogButtons::OkCancelCustom(
            "Reveal".to_string(),
            "Cancel".to_string(),
        ))
        .show(move |confirmed| {
            let _ = tx.send(confirmed);
        });
    rx.await.unwrap_or(false)
}
