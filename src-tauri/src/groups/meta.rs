//! Group metadata on relays (design §5.2, §5.6).
//!
//! The meta event is a kind-30078 entry signed by the group key at
//! `d = HMAC(group_sk, "meta")`, NIP-44 encrypted to the group key like every
//! other group entry. Its payload carries an `inner` event signed by an admin
//! whose content is the `GroupMeta` JSON. Holding the group key lets any
//! member write the outer event, but only an admin can produce an inner
//! signature that readers accept, so membership changes are attributable.
//!
//! Acceptance rule: a candidate meta is accepted only when its inner signer
//! is an admin of the previously accepted meta (or, before any meta was
//! accepted, an admin from the index entry: the creator or whoever shared
//! the key) and it is strictly newer by `(epoch, created_at)`. A closed meta
//! is terminal.

use nostr_sdk::prelude::*;
use serde::{Deserialize, Serialize};

use super::crypto;
use super::model::{APP_DATA_KIND, GroupEntry};

pub const META_VERSION: u8 = 1;
const INNER_D_PREFIX: &str = "nostr-calendar:group-meta:";

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Role {
    Admin,
    Member,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct MetaMember {
    pub pubkey: String,
    pub role: Role,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct GroupMeta {
    pub v: u8,
    pub name: String,
    pub epoch: u64,
    pub members: Vec<MetaMember>,
    /// Members removed by a rotation. Their entries were re-encrypted under
    /// the new key and stay readable; they can no longer write (no key).
    #[serde(default)]
    pub former: Vec<String>,
    pub created_by: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub prev_group_pk: Option<String>,
    /// Set under the old key after a rotation: stop syncing this group.
    #[serde(default)]
    pub closed: bool,
}

impl GroupMeta {
    /// The meta a group starts with, derived from its index entry.
    pub fn initial(entry: &GroupEntry) -> Self {
        let admins = entry.anchor_admins();
        let mut members: Vec<MetaMember> = entry
            .members
            .iter()
            .map(|pk| MetaMember {
                pubkey: pk.clone(),
                role: if admins.contains(pk) {
                    Role::Admin
                } else {
                    Role::Member
                },
            })
            .collect();
        for admin in admins {
            if !members.iter().any(|m| &m.pubkey == admin) {
                members.push(MetaMember {
                    pubkey: admin.clone(),
                    role: Role::Admin,
                });
            }
        }
        Self {
            v: META_VERSION,
            name: entry.name.clone(),
            epoch: entry.epoch,
            members,
            former: Vec::new(),
            created_by: admins.first().cloned().unwrap_or_default(),
            prev_group_pk: None,
            closed: false,
        }
    }

    pub fn admins(&self) -> Vec<String> {
        self.members
            .iter()
            .filter(|m| m.role == Role::Admin)
            .map(|m| m.pubkey.clone())
            .collect()
    }

    pub fn member_pks(&self) -> Vec<String> {
        self.members.iter().map(|m| m.pubkey.clone()).collect()
    }

    pub fn is_member(&self, pubkey: &str) -> bool {
        self.members.iter().any(|m| m.pubkey == pubkey)
    }

    pub fn is_admin(&self, pubkey: &str) -> bool {
        self.members
            .iter()
            .any(|m| m.pubkey == pubkey && m.role == Role::Admin)
    }

    /// Pubkeys whose inner events are valid in this group.
    pub fn authors(&self) -> Vec<String> {
        let mut authors = self.member_pks();
        authors.extend(self.former.iter().cloned());
        authors
    }

    pub fn with_members_added(&self, pubkeys: &[String]) -> Self {
        let mut members = self.members.clone();
        for pk in pubkeys {
            if !members.iter().any(|m| &m.pubkey == pk) {
                members.push(MetaMember {
                    pubkey: pk.clone(),
                    role: Role::Member,
                });
            }
        }
        let former = self
            .former
            .iter()
            .filter(|pk| !pubkeys.contains(pk))
            .cloned()
            .collect();
        Self {
            members,
            former,
            ..self.clone()
        }
    }

    /// Meta for the successor key after `removed` was taken out.
    pub fn rotated(&self, removed: &str, prev_group_pk: &str) -> Self {
        let mut former = self.former.clone();
        if !former.iter().any(|pk| pk == removed) {
            former.push(removed.to_string());
        }
        Self {
            epoch: self.epoch + 1,
            members: self
                .members
                .iter()
                .filter(|m| m.pubkey != removed)
                .cloned()
                .collect(),
            former,
            prev_group_pk: Some(prev_group_pk.to_string()),
            closed: false,
            ..self.clone()
        }
    }

    pub fn closed(&self) -> Self {
        Self {
            closed: true,
            ..self.clone()
        }
    }
}

/// An accepted meta plus who signed it and when (the trust chain state).
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct SignedMeta {
    pub meta: GroupMeta,
    pub signer: String,
    pub created_at: u64,
    pub inner_id: String,
}

#[derive(Serialize, Deserialize)]
struct Envelope {
    v: u8,
    inner: Event,
}

fn inner_d(group_pk: &str) -> String {
    format!("{INNER_D_PREFIX}{group_pk}")
}

/// Unsigned admin event carrying `meta`; the `d` binds it to one group so
/// an admin's meta for group A can't be replayed into group B.
pub fn inner_builder(group_pk: &str, meta: &GroupMeta) -> Result<EventBuilder, String> {
    let json = serde_json::to_string(meta).map_err(|e| e.to_string())?;
    Ok(EventBuilder::new(Kind::from(APP_DATA_KIND), json).tag(Tag::identifier(inner_d(group_pk))))
}

/// Validate an admin-signed inner meta event for `group_pk`.
pub fn verify_inner(group_pk: &str, inner: &Event) -> Result<SignedMeta, String> {
    inner
        .verify()
        .map_err(|e| format!("meta signature invalid: {e}"))?;
    if inner.kind != Kind::from(APP_DATA_KIND) {
        return Err("unexpected meta kind".into());
    }
    if inner.tags.identifier() != Some(inner_d(group_pk).as_str()) {
        return Err("meta belongs to another group".into());
    }
    let meta: GroupMeta =
        serde_json::from_str(&inner.content).map_err(|e| format!("bad meta: {e}"))?;
    if meta.v != META_VERSION {
        return Err(format!("unsupported meta version {}", meta.v));
    }
    Ok(SignedMeta {
        meta,
        signer: inner.pubkey.to_hex(),
        created_at: inner.created_at.as_secs(),
        inner_id: inner.id.to_hex(),
    })
}

/// Relay-visible meta event: group-signed, NIP-44 to the group key.
pub fn seal_meta(group_keys: &Keys, inner: &Event, created_at: Timestamp) -> Result<Event, String> {
    let json = serde_json::to_string(&Envelope {
        v: META_VERSION,
        inner: inner.clone(),
    })
    .map_err(|e| e.to_string())?;
    crypto::seal_json(
        group_keys,
        &crypto::meta_d_tag(group_keys),
        json,
        created_at,
    )
}

pub fn open_meta(group_keys: &Keys, outer: &Event) -> Result<SignedMeta, String> {
    let (d, json) = crypto::unseal(group_keys, outer)?;
    if d != crypto::meta_d_tag(group_keys) {
        return Err("not a meta event".into());
    }
    let envelope: Envelope =
        serde_json::from_str(&json).map_err(|e| format!("bad meta envelope: {e}"))?;
    verify_inner(&group_keys.public_key().to_hex(), &envelope.inner)
}

#[derive(Debug, PartialEq, Eq)]
pub enum Rejection {
    /// The exact meta that is already accepted (common on every re-fetch).
    AlreadyAccepted,
    NotAdmin,
    Stale,
    Closed,
}

/// Decide whether `candidate` may replace `prev` (see module docs).
pub fn accept(
    prev: Option<&SignedMeta>,
    anchor_admins: &[String],
    candidate: &SignedMeta,
) -> Result<(), Rejection> {
    if let Some(p) = prev {
        if p.inner_id == candidate.inner_id {
            return Err(Rejection::AlreadyAccepted);
        }
        if p.meta.closed {
            return Err(Rejection::Closed);
        }
    }
    let trusted = prev.map_or_else(|| anchor_admins.to_vec(), |p| p.meta.admins());
    if !trusted.contains(&candidate.signer) {
        return Err(Rejection::NotAdmin);
    }
    if let Some(p) = prev
        && (candidate.meta.epoch, candidate.created_at) <= (p.meta.epoch, p.created_at)
    {
        return Err(Rejection::Stale);
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::groups::model::now_ms;

    struct Fixture {
        admin: Keys,
        member: Keys,
        group: GroupEntry,
        group_keys: Keys,
    }

    fn fixture() -> Fixture {
        let admin = Keys::generate();
        let member = Keys::generate();
        let (group, group_keys) = GroupEntry::new_shared(&admin.public_key(), "Team", now_ms());
        Fixture {
            admin,
            member,
            group,
            group_keys,
        }
    }

    fn signed(f: &Fixture, by: &Keys, meta: &GroupMeta, created_at: u64) -> (SignedMeta, Event) {
        let inner = inner_builder(&f.group.group_pk, meta)
            .unwrap()
            .custom_created_at(Timestamp::from(created_at))
            .sign_with_keys(by)
            .unwrap();
        let outer = seal_meta(&f.group_keys, &inner, Timestamp::from(created_at)).unwrap();
        (open_meta(&f.group_keys, &outer).unwrap(), outer)
    }

    #[test]
    fn meta_round_trips_and_hides_membership() {
        let f = fixture();
        let meta =
            GroupMeta::initial(&f.group).with_members_added(&[f.member.public_key().to_hex()]);
        let (sm, outer) = signed(&f, &f.admin, &meta, 100);
        assert_eq!(sm.meta, meta);
        assert_eq!(sm.signer, f.admin.public_key().to_hex());
        assert_eq!(
            outer.tags.identifier(),
            Some(crypto::meta_d_tag(&f.group_keys).as_str())
        );
        assert_eq!(outer.tags.len(), 1, "only the opaque d tag is public");
        assert!(!outer.content.contains("Team"));
        assert!(!outer.as_json().contains(&f.member.public_key().to_hex()));
    }

    #[test]
    fn first_meta_needs_an_anchor_admin() {
        let f = fixture();
        let meta = GroupMeta::initial(&f.group);
        let (by_admin, _) = signed(&f, &f.admin, &meta, 100);
        let (by_member, _) = signed(&f, &f.member, &meta, 100);
        assert_eq!(accept(None, &f.group.admins, &by_admin), Ok(()));
        assert_eq!(
            accept(None, &f.group.admins, &by_member),
            Err(Rejection::NotAdmin)
        );
    }

    #[test]
    fn updates_must_come_from_an_admin_of_the_previous_meta() {
        let f = fixture();
        let m = f.member.public_key().to_hex();
        let base = GroupMeta::initial(&f.group).with_members_added(std::slice::from_ref(&m));
        let (prev, _) = signed(&f, &f.admin, &base, 100);

        // A plain member holds the group key but can't rewrite membership.
        let hijack = GroupMeta {
            members: vec![MetaMember {
                pubkey: m.clone(),
                role: Role::Admin,
            }],
            ..base.clone()
        };
        let (forged, _) = signed(&f, &f.member, &hijack, 200);
        assert_eq!(
            accept(Some(&prev), &f.group.admins, &forged),
            Err(Rejection::NotAdmin)
        );

        // The admin can, but only with something newer.
        let (newer, _) = signed(&f, &f.admin, &base.with_members_added(&["cc".into()]), 200);
        assert_eq!(accept(Some(&prev), &f.group.admins, &newer), Ok(()));
        let (older, _) = signed(&f, &f.admin, &base, 50);
        assert_eq!(
            accept(Some(&prev), &f.group.admins, &older),
            Err(Rejection::Stale)
        );
        assert_eq!(
            accept(Some(&prev), &f.group.admins, &prev),
            Err(Rejection::AlreadyAccepted)
        );
    }

    #[test]
    fn closed_meta_is_terminal() {
        let f = fixture();
        let base = GroupMeta::initial(&f.group);
        let (closed, _) = signed(&f, &f.admin, &base.closed(), 100);
        let (reopen, _) = signed(&f, &f.admin, &base, 200);
        assert_eq!(
            accept(Some(&closed), &f.group.admins, &reopen),
            Err(Rejection::Closed)
        );
    }

    #[test]
    fn meta_of_another_group_is_rejected() {
        let f = fixture();
        let other = fixture();
        let inner = inner_builder(&other.group.group_pk, &GroupMeta::initial(&f.group))
            .unwrap()
            .sign_with_keys(&f.admin)
            .unwrap();
        let outer = seal_meta(&f.group_keys, &inner, Timestamp::now()).unwrap();
        assert!(
            open_meta(&f.group_keys, &outer)
                .unwrap_err()
                .contains("another group")
        );
    }

    #[test]
    fn rotation_moves_removed_member_to_former() {
        let f = fixture();
        let m = f.member.public_key().to_hex();
        let base = GroupMeta::initial(&f.group).with_members_added(std::slice::from_ref(&m));
        let next = base.rotated(&m, &f.group.group_pk);
        assert_eq!(next.epoch, base.epoch + 1);
        assert!(!next.is_member(&m));
        assert!(next.authors().contains(&m), "old entries stay valid");
        assert_eq!(
            next.prev_group_pk.as_deref(),
            Some(f.group.group_pk.as_str())
        );
        assert!(next.is_admin(&f.admin.public_key().to_hex()));
        // Re-inviting a former member makes them a member again.
        let back = next.with_members_added(std::slice::from_ref(&m));
        assert!(back.is_member(&m) && back.former.is_empty());
    }
}
