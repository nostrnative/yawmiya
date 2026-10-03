//! Private calendars backed by a per-group nostr keypair.
//!
//! Replaces the device-local MDK/MLS "invisible events": entries are kind
//! 30078 events signed by the group key and NIP-44 encrypted to it, and the
//! group secrets reach the user's other devices through a self-encrypted
//! index on the account relays. Shared calendars add admin-signed metadata
//! (members, roles, epoch) and NIP-59 gift-wrapped key shares; removing a
//! member rotates the key. Design: `docs/invisible-events-redesign.md`.

pub mod commands;
mod crypto;
mod inner;
mod invites;
mod manager;
pub mod meta;
pub mod model;
mod rotation;
pub mod share;
mod sharing;
mod store;

pub use manager::{GroupSync, GroupsManager};
pub use sharing::{GroupSummary, InviteCheck};

/// Files of the removed device-local MDK/MLS store. Their events could never
/// sync and are not migrated, so they are deleted on startup.
const LEGACY_MDK_FILES: [&str; 4] = [
    "mdk_mls.db",
    "mdk_mls.db-wal",
    "mdk_mls.db-shm",
    "mdk_keys.json",
];

/// Delete leftovers of the old MDK store from the app data dir.
pub fn remove_legacy_mdk_files(dir: &std::path::Path) {
    for name in LEGACY_MDK_FILES {
        let path = dir.join(name);
        match std::fs::remove_file(&path) {
            Ok(()) => eprintln!("[groups] removed legacy {}", path.display()),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
            Err(e) => eprintln!("[groups] could not remove {}: {e}", path.display()),
        }
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn removes_only_legacy_mdk_files() {
        let dir = tempfile::tempdir().unwrap();
        for name in super::LEGACY_MDK_FILES {
            std::fs::write(dir.path().join(name), b"x").unwrap();
        }
        std::fs::write(dir.path().join("subscription_settings.json"), b"{}").unwrap();
        super::remove_legacy_mdk_files(dir.path());
        super::remove_legacy_mdk_files(dir.path()); // idempotent
        let left: Vec<_> = std::fs::read_dir(dir.path())
            .unwrap()
            .map(|e| e.unwrap().file_name().into_string().unwrap())
            .collect();
        assert_eq!(left, vec!["subscription_settings.json"]);
    }
}
