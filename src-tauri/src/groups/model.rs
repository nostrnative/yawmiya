//! Wire and storage types for group-key private calendars.
//!
//! See `docs/invisible-events-redesign.md` (design C). A *group* is a private
//! calendar with its own nostr keypair. Calendar entries are addressable
//! kind-30078 events signed by the group key, NIP-44 encrypted to the group
//! key, so any device or member holding the group secret can read them.

use nostr_sdk::prelude::*;
use serde::{Deserialize, Serialize};

/// Kind used for both group events and the per-user group index.
pub const APP_DATA_KIND: u16 = 30078;

/// `d` tag of the user's self-encrypted group index.
pub const INDEX_D_TAG: &str = "nostr-calendar:groups:v1";

pub const PAYLOAD_VERSION: u8 = 1;
pub const INDEX_VERSION: u8 = 1;

/// Calendar event kinds allowed inside a group payload (NIP-52).
pub const INNER_KINDS: [u16; 2] = [31922, 31923];

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum GroupStatus {
    Active,
    Left,
}

/// One group as recorded in the user's index. Holds the group secret, so the
/// index is only ever stored NIP-44 encrypted (relays) or in the app data dir.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct GroupEntry {
    pub group_pk: String,
    pub group_sk: String,
    pub name: String,
    /// Pubkeys (hex) allowed to author entries in this group.
    pub members: Vec<String>,
    /// The auto-created single-member group that backs "invisible events".
    pub personal: bool,
    pub status: GroupStatus,
    pub created_at_ms: u64,
    pub updated_at_ms: u64,
}

impl GroupEntry {
    pub fn new_personal(owner: &PublicKey, now_ms: u64) -> (Self, Keys) {
        let keys = Keys::generate();
        let entry = Self {
            group_pk: keys.public_key().to_hex(),
            group_sk: keys.secret_key().to_secret_hex(),
            name: "Personal".to_string(),
            members: vec![owner.to_hex()],
            personal: true,
            status: GroupStatus::Active,
            created_at_ms: now_ms,
            updated_at_ms: now_ms,
        };
        (entry, keys)
    }

    pub fn keys(&self) -> Result<Keys, String> {
        Keys::parse(&self.group_sk).map_err(|e| format!("Invalid group key: {e}"))
    }

    pub fn is_active(&self) -> bool {
        self.status == GroupStatus::Active
    }

    pub fn is_member(&self, pubkey: &PublicKey) -> bool {
        self.members.contains(&pubkey.to_hex())
    }
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct GroupIndex {
    pub v: u8,
    pub groups: Vec<GroupEntry>,
}

impl Default for GroupIndex {
    fn default() -> Self {
        Self {
            v: INDEX_VERSION,
            groups: Vec::new(),
        }
    }
}

impl GroupIndex {
    /// Union two indexes by `group_pk`, keeping the newer entry on conflict.
    ///
    /// Merge, never overwrite: two devices that each created a group before
    /// seeing the other's index both keep their group.
    pub fn merge(&self, other: &GroupIndex) -> GroupIndex {
        let mut groups = self.groups.clone();
        for theirs in &other.groups {
            match groups.iter().position(|g| g.group_pk == theirs.group_pk) {
                Some(i) if theirs.updated_at_ms > groups[i].updated_at_ms => {
                    groups[i] = theirs.clone();
                }
                Some(_) => {}
                None => groups.push(theirs.clone()),
            }
        }
        groups.sort_by(|a, b| (a.created_at_ms, &a.group_pk).cmp(&(b.created_at_ms, &b.group_pk)));
        GroupIndex {
            v: INDEX_VERSION,
            groups,
        }
    }

    /// The personal group every device converges on: the oldest active one.
    pub fn personal(&self) -> Option<&GroupEntry> {
        self.groups
            .iter()
            .filter(|g| g.personal && g.is_active())
            .min_by(|a, b| (a.created_at_ms, &a.group_pk).cmp(&(b.created_at_ms, &b.group_pk)))
    }

    pub fn active(&self) -> impl Iterator<Item = &GroupEntry> {
        self.groups.iter().filter(|g| g.is_active())
    }

    pub fn find(&self, group_pk: &str) -> Option<&GroupEntry> {
        self.groups.iter().find(|g| g.group_pk == group_pk)
    }
}

/// Decrypted content of a group event.
#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct Payload {
    pub v: u8,
    /// The NIP-52 event, signed by the member who wrote it. `None` for a
    /// tombstone.
    pub inner: Option<Event>,
    pub deleted: bool,
    /// Calendar identifier of a tombstone, so readers can drop exactly the
    /// deleted entry instead of guessing deletions from missing results.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub identifier: Option<String>,
    pub updated_at_ms: u64,
}

impl Payload {
    pub fn live(inner: Event, now_ms: u64) -> Self {
        Self {
            v: PAYLOAD_VERSION,
            inner: Some(inner),
            deleted: false,
            identifier: None,
            updated_at_ms: now_ms,
        }
    }

    pub fn tombstone(identifier: &str, now_ms: u64) -> Self {
        Self {
            v: PAYLOAD_VERSION,
            inner: None,
            deleted: true,
            identifier: Some(identifier.to_string()),
            updated_at_ms: now_ms,
        }
    }
}

pub fn now_ms() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn entry(pk: &str, created: u64, updated: u64, name: &str) -> GroupEntry {
        GroupEntry {
            group_pk: pk.to_string(),
            group_sk: String::new(),
            name: name.to_string(),
            members: vec![],
            personal: true,
            status: GroupStatus::Active,
            created_at_ms: created,
            updated_at_ms: updated,
        }
    }

    #[test]
    fn merge_unions_groups_from_both_devices() {
        let a = GroupIndex {
            v: 1,
            groups: vec![entry("aa", 2, 2, "A")],
        };
        let b = GroupIndex {
            v: 1,
            groups: vec![entry("bb", 1, 1, "B")],
        };
        let merged = a.merge(&b);
        assert_eq!(merged.groups.len(), 2);
        assert_eq!(merged, b.merge(&a), "merge must be order independent");
        assert_eq!(merged.personal().unwrap().group_pk, "bb", "oldest wins");
    }

    #[test]
    fn merge_keeps_newer_entry_on_conflict() {
        let old = GroupIndex {
            v: 1,
            groups: vec![entry("aa", 1, 1, "old")],
        };
        let new = GroupIndex {
            v: 1,
            groups: vec![entry("aa", 1, 5, "new")],
        };
        assert_eq!(old.merge(&new).groups[0].name, "new");
        assert_eq!(new.merge(&old).groups[0].name, "new");
    }

    #[test]
    fn personal_ignores_groups_that_were_left() {
        let mut left = entry("aa", 1, 1, "left");
        left.status = GroupStatus::Left;
        let idx = GroupIndex {
            v: 1,
            groups: vec![left, entry("bb", 2, 2, "kept")],
        };
        assert_eq!(idx.personal().unwrap().group_pk, "bb");
        assert_eq!(idx.active().count(), 1);
    }
}
