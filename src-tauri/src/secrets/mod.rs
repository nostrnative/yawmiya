//! Account secrets kept out of the webview.
//!
//! The UI stores only handles (`keyref:<pubkey>`, `keyref:<pubkey>:client`).
//! The secrets live in the OS keychain on desktop, or in owner-only files in
//! the app's private data dir on mobile / when no keychain is available.
//! [`install`] hooks the store into the vendored Nostr core so every command
//! resolves handles right before it parses a key.

pub mod account;
pub mod backend;
pub mod commands;
pub mod handle;
#[cfg(not(any(target_os = "android", target_os = "ios")))]
mod keychain;
pub mod store;
pub mod verify;

use std::sync::Arc;

pub use handle::{Handle, Slot};
pub use store::SecretStore;

/// Make `store` the process-wide handle resolver and return it for sharing.
pub fn install(store: SecretStore) -> Arc<SecretStore> {
    let store = Arc::new(store);
    let resolver = Arc::clone(&store);
    crate::nostr::utils::set_secret_resolver(move |value| {
        if !handle::is_handle(value) {
            return None;
        }
        // The hook is synchronous and called from async commands; a cache
        // miss may wait on the keychain (D-Bus, Security framework prompt).
        allow_blocking(|| resolver.resolve(value))
    });
    store
}

/// Tell a multi-threaded tokio runtime that `f` may block, so other tasks
/// move off this worker. Elsewhere (no runtime, current-thread) run inline.
fn allow_blocking<T>(f: impl FnOnce() -> T) -> T {
    use tokio::runtime::{Handle, RuntimeFlavor};
    match Handle::try_current() {
        Ok(rt) if rt.runtime_flavor() == RuntimeFlavor::MultiThread => {
            tokio::task::block_in_place(f)
        }
        _ => f(),
    }
}

#[cfg(test)]
mod tests {
    use super::allow_blocking;

    #[test]
    fn allow_blocking_runs_without_a_runtime() {
        assert_eq!(allow_blocking(|| 7), 7);
    }

    #[tokio::test]
    async fn allow_blocking_runs_on_a_current_thread_runtime() {
        assert_eq!(allow_blocking(|| 7), 7);
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn allow_blocking_runs_on_a_multi_thread_runtime() {
        assert_eq!(allow_blocking(|| 7), 7);
        let from_blocking_pool = tokio::task::spawn_blocking(|| allow_blocking(|| 8))
            .await
            .unwrap();
        assert_eq!(from_blocking_pool, 8);
    }
}
