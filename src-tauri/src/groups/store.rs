//! On-device copy of the user's group index, one file per account.
//!
//! It holds group secrets, so it lives in the app data dir (never in the
//! webview's localStorage) with owner-only permissions. It lets a cold start
//! skip the signer round trip when the relay copy hasn't changed.

use std::path::{Path, PathBuf};

use nostr_sdk::prelude::PublicKey;
use serde::{Deserialize, Serialize};

use super::model::GroupIndex;

#[derive(Serialize, Deserialize, Default, Clone, Debug)]
pub struct PersistedAccount {
    pub index: GroupIndex,
    /// Id of the relay index event `index` was last reconciled with.
    pub remote_event_id: Option<String>,
    pub remote_created_at: u64,
    /// `index` has groups the relay copy lacks and must be republished.
    pub dirty: bool,
}

fn path_for(dir: &Path, account: &PublicKey) -> PathBuf {
    dir.join("groups")
        .join(format!("{}.json", account.to_hex()))
}

pub fn load(dir: &Path, account: &PublicKey) -> PersistedAccount {
    let path = path_for(dir, account);
    match std::fs::read_to_string(&path) {
        Ok(s) => serde_json::from_str(&s).unwrap_or_else(|e| {
            eprintln!("[groups] ignoring unreadable {}: {e}", path.display());
            PersistedAccount::default()
        }),
        Err(_) => PersistedAccount::default(),
    }
}

pub fn save(dir: &Path, account: &PublicKey, state: &PersistedAccount) -> Result<(), String> {
    let path = path_for(dir, account);
    let parent = path.parent().ok_or("invalid groups path")?;
    std::fs::create_dir_all(parent).map_err(|e| format!("create {}: {e}", parent.display()))?;
    let tmp = path.with_extension("json.tmp");
    let json = serde_json::to_vec(state).map_err(|e| e.to_string())?;
    write_private(&tmp, &json)?;
    std::fs::rename(&tmp, &path).map_err(|e| format!("save {}: {e}", path.display()))
}

#[cfg(unix)]
fn write_private(path: &Path, bytes: &[u8]) -> Result<(), String> {
    use std::io::Write;
    use std::os::unix::fs::OpenOptionsExt;
    let mut f = std::fs::OpenOptions::new()
        .write(true)
        .create(true)
        .truncate(true)
        .mode(0o600)
        .open(path)
        .map_err(|e| format!("open {}: {e}", path.display()))?;
    f.write_all(bytes).map_err(|e| e.to_string())
}

#[cfg(not(unix))]
fn write_private(path: &Path, bytes: &[u8]) -> Result<(), String> {
    std::fs::write(path, bytes).map_err(|e| format!("write {}: {e}", path.display()))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::groups::model::{GroupEntry, now_ms};
    use nostr_sdk::prelude::Keys;

    #[test]
    fn save_then_load_round_trips_per_account() {
        let dir = tempfile::tempdir().unwrap();
        let a = Keys::generate().public_key();
        let b = Keys::generate().public_key();
        let (entry, _) = GroupEntry::new_personal(&a, now_ms());
        let state = PersistedAccount {
            index: GroupIndex {
                v: 1,
                groups: vec![entry.clone()],
            },
            remote_event_id: Some("abc".into()),
            remote_created_at: 7,
            dirty: true,
        };
        save(dir.path(), &a, &state).unwrap();
        let loaded = load(dir.path(), &a);
        assert_eq!(loaded.index.groups, vec![entry]);
        assert!(loaded.dirty);
        assert!(
            load(dir.path(), &b).index.groups.is_empty(),
            "accounts are isolated"
        );
    }

    #[cfg(unix)]
    #[test]
    fn index_file_is_owner_only() {
        use std::os::unix::fs::PermissionsExt;
        let dir = tempfile::tempdir().unwrap();
        let a = Keys::generate().public_key();
        save(dir.path(), &a, &PersistedAccount::default()).unwrap();
        let mode = std::fs::metadata(path_for(dir.path(), &a))
            .unwrap()
            .permissions()
            .mode();
        assert_eq!(mode & 0o777, 0o600);
    }

    #[test]
    fn corrupt_file_loads_as_empty() {
        let dir = tempfile::tempdir().unwrap();
        let a = Keys::generate().public_key();
        let p = path_for(dir.path(), &a);
        std::fs::create_dir_all(p.parent().unwrap()).unwrap();
        std::fs::write(&p, b"{nope").unwrap();
        assert!(load(dir.path(), &a).index.groups.is_empty());
    }
}
