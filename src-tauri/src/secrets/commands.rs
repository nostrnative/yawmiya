//! Tauri commands for account secrets. None of them return a secret except
//! [`secrets_reveal_nsec`], which first asks the user in a native dialog.

use std::sync::Arc;

use tauri::State;

use super::account::{self, StoredAccount};
use super::store::SecretStore;
use super::verify;
use crate::nostr::utils::parse_public_key;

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
///
/// The credential is verified first (a bunker must confirm over NIP-46 that
/// it signs for `pubkey`); nothing is written if that fails.
#[tauri::command]
pub async fn secrets_store_account(
    signer: String,
    client_secret: Option<String>,
    pubkey: Option<String>,
    store: Store<'_>,
) -> Result<StoredAccount, String> {
    let verified =
        verify::verify_credential(&signer, client_secret.as_deref(), pubkey.as_deref()).await?;
    blocking(&store, move |s| account::persist_account(s, verified)).await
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
/// script running in the webview cannot read it silently. The dialog names
/// the account by its npub (derived here, not taken from the UI) plus the
/// profile name the UI shows for it, if any.
#[tauri::command]
pub async fn secrets_reveal_nsec(
    pubkey: String,
    display_name: Option<String>,
    app: tauri::AppHandle,
    store: Store<'_>,
) -> Result<String, String> {
    let pubkey = parse_public_key(&pubkey)?.to_hex();
    let prompt = reveal_prompt(&pubkey, display_name.as_deref());
    if !confirm_reveal(&app, prompt).await {
        return Err("Cancelled".to_string());
    }
    blocking(&store, move |s| account::reveal_nsec(s, &pubkey)).await
}

const MAX_NAME_CHARS: usize = 48;

/// Dialog text for revealing the key of `pubkey_hex`.
pub fn reveal_prompt(pubkey_hex: &str, display_name: Option<&str>) -> String {
    let npub = verify::short_npub(pubkey_hex);
    let cleaned: String = display_name
        .unwrap_or_default()
        .chars()
        .filter(|c| !c.is_control())
        .collect();
    let name: String = cleaned.trim().chars().take(MAX_NAME_CHARS).collect();
    let account = if name.is_empty() {
        npub
    } else {
        format!("\u{201c}{name}\u{201d} ({npub})")
    };
    format!(
        "Reveal the private key of {account}?\n\nAnyone with this key controls that Nostr identity. Only reveal it to back it up somewhere safe."
    )
}

async fn confirm_reveal(app: &tauri::AppHandle, prompt: String) -> bool {
    use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};
    let (tx, rx) = tokio::sync::oneshot::channel();
    app.dialog()
        .message(prompt)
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

#[cfg(test)]
mod tests {
    use super::*;
    use nostr_sdk::prelude::{Keys, ToBech32};

    #[test]
    fn prompt_names_the_account_by_npub() {
        let keys = Keys::generate();
        let npub = keys.public_key().to_bech32().unwrap();
        let prompt = reveal_prompt(&keys.public_key().to_hex(), None);
        assert!(prompt.contains(&npub[..9]), "{prompt}");
        assert!(prompt.contains(&npub[npub.len() - 4..]), "{prompt}");
        assert!(prompt.contains("controls that Nostr identity"), "{prompt}");
    }

    #[test]
    fn prompt_includes_a_sanitised_display_name() {
        let pk = Keys::generate().public_key().to_hex();
        let prompt = reveal_prompt(&pk, Some("  Alice\n\u{7}Work  "));
        assert!(
            prompt.contains("\u{201c}AliceWork\u{201d} (npub1"),
            "{prompt}"
        );
        let long = "x".repeat(200);
        let prompt = reveal_prompt(&pk, Some(&long));
        assert!(prompt.contains(&"x".repeat(MAX_NAME_CHARS)));
        assert!(!prompt.contains(&"x".repeat(MAX_NAME_CHARS + 1)));
        let blank = reveal_prompt(&pk, Some("   "));
        assert!(!blank.contains('\u{201c}'), "{blank}");
    }
}
