//! Key shares (design §5.4): how a group secret reaches another member or
//! the user's own devices. A `KeyShare` is the content of a NIP-59 rumor
//! (kind 30078, `d` = `nostr-calendar:group-key`), sealed by the sender and
//! gift-wrapped to the recipient.

use nostr_sdk::prelude::*;
use serde::{Deserialize, Serialize};

use super::model::{APP_DATA_KIND, GroupEntry, GroupIndex, GroupStatus};

pub const KEY_SHARE_D_TAG: &str = "nostr-calendar:group-key";
pub const KEY_SHARE_VERSION: u8 = 1;

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct KeyShare {
    pub v: u8,
    pub group_pk: String,
    pub group_sk: String,
    pub epoch: u64,
    pub name: String,
    pub invited_by: String,
    /// Set when this share replaces a rotated key the recipient already has.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub prev_group_pk: Option<String>,
}

impl KeyShare {
    pub fn for_entry(entry: &GroupEntry, invited_by: &PublicKey, prev: Option<String>) -> Self {
        Self {
            v: KEY_SHARE_VERSION,
            group_pk: entry.group_pk.clone(),
            group_sk: entry.group_sk.clone(),
            epoch: entry.epoch,
            name: entry.name.clone(),
            invited_by: invited_by.to_hex(),
            prev_group_pk: prev,
        }
    }

    pub fn rumor(&self, author: &PublicKey) -> Result<UnsignedEvent, String> {
        let json = serde_json::to_string(self).map_err(|e| e.to_string())?;
        Ok(EventBuilder::new(Kind::from(APP_DATA_KIND), json)
            .tag(Tag::identifier(KEY_SHARE_D_TAG))
            .build(*author))
    }

    /// Parse and validate the rumor of an unwrapped gift. `sender` is the
    /// seal's (verified) author, which must be who the share claims invited
    /// us, and the secret must actually belong to the group pubkey.
    pub fn from_rumor(sender: &PublicKey, rumor: &UnsignedEvent) -> Result<Self, String> {
        if rumor.kind != Kind::from(APP_DATA_KIND) {
            return Err("not a key share".into());
        }
        if rumor.tags.identifier() != Some(KEY_SHARE_D_TAG) {
            return Err("not a key share".into());
        }
        let share: KeyShare =
            serde_json::from_str(&rumor.content).map_err(|e| format!("bad key share: {e}"))?;
        if share.v != KEY_SHARE_VERSION {
            return Err(format!("unsupported key share version {}", share.v));
        }
        if share.invited_by != sender.to_hex() {
            return Err("key share sender mismatch".into());
        }
        let keys = Keys::parse(&share.group_sk).map_err(|e| format!("bad group key: {e}"))?;
        if keys.public_key().to_hex() != share.group_pk {
            return Err("group key does not match group pubkey".into());
        }
        Ok(share)
    }

    /// Index entry for an accepted share. Membership is bootstrapped with the
    /// inviter (the trust anchor for the group's meta) and the recipient; the
    /// synced meta then becomes authoritative.
    pub fn to_entry(&self, me: &PublicKey, now_ms: u64) -> GroupEntry {
        let mut members = vec![self.invited_by.clone()];
        if self.invited_by != me.to_hex() {
            members.push(me.to_hex());
        }
        GroupEntry {
            group_pk: self.group_pk.clone(),
            group_sk: self.group_sk.clone(),
            name: self.name.clone(),
            members,
            personal: false,
            status: GroupStatus::Active,
            created_at_ms: now_ms,
            updated_at_ms: now_ms,
            epoch: self.epoch,
            admins: vec![self.invited_by.clone()],
            invited_by: Some(self.invited_by.clone()),
            prev_group_pk: self.prev_group_pk.clone(),
        }
    }
}

/// An invite from someone else, waiting for the user. Holds the secret, so
/// it only lives in the 0600 account file, never in the webview.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct PendingInvite {
    /// Gift wrap event id.
    pub id: String,
    pub share: KeyShare,
    pub received_at: u64,
}

/// What the webview may see of a pending invite (no secret).
#[derive(Serialize, Clone, Debug)]
pub struct InviteSummary {
    pub id: String,
    pub group_pk: String,
    pub name: String,
    pub invited_by: String,
    pub epoch: u64,
    pub received_at: u64,
}

impl From<&PendingInvite> for InviteSummary {
    fn from(p: &PendingInvite) -> Self {
        Self {
            id: p.id.clone(),
            group_pk: p.share.group_pk.clone(),
            name: p.share.name.clone(),
            invited_by: p.share.invited_by.clone(),
            epoch: p.share.epoch,
            received_at: p.received_at,
        }
    }
}

#[derive(Debug, PartialEq, Eq)]
pub enum Disposition {
    /// Nothing to do (already known, declined, already pending...).
    Ignore(&'static str),
    /// A self-wrap backup of a group the index lacks: merge silently.
    MergeOwn,
    /// The admin of a group we hold rotated its key: switch silently.
    Rotate { prev: String },
    /// Someone invited us: ask the user.
    Pending,
}

pub struct Context<'a> {
    pub me: &'a PublicKey,
    pub index: &'a GroupIndex,
    pub declined: &'a [String],
    pub pending: &'a [PendingInvite],
}

/// Decide what to do with a validated key share. `admins_of` returns the
/// current admins of a group we already hold (from its accepted meta).
pub fn classify(
    share: &KeyShare,
    ctx: &Context<'_>,
    admins_of: impl Fn(&GroupEntry) -> Vec<String>,
) -> Disposition {
    let from_me = share.invited_by == ctx.me.to_hex();
    match ctx.index.find(&share.group_pk) {
        // Someone invites us back into a calendar we left: ask again.
        Some(g) if g.status == GroupStatus::Left && !from_me => {}
        Some(_) => return Disposition::Ignore("group already in index"),
        None => {}
    }
    if from_me {
        return Disposition::MergeOwn;
    }
    if let Some(prev) = share
        .prev_group_pk
        .as_deref()
        .and_then(|pk| ctx.index.find(pk))
        .filter(|g| g.status != GroupStatus::Left)
        && admins_of(prev).contains(&share.invited_by)
    {
        return Disposition::Rotate {
            prev: prev.group_pk.clone(),
        };
    }
    if ctx.declined.contains(&share.group_pk) {
        return Disposition::Ignore("invite was declined");
    }
    if ctx
        .pending
        .iter()
        .any(|p| p.share.group_pk == share.group_pk)
    {
        return Disposition::Ignore("invite already pending");
    }
    Disposition::Pending
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::groups::model::now_ms;

    fn share_from(admin: &Keys, name: &str) -> (KeyShare, GroupEntry) {
        let (entry, _) = GroupEntry::new_shared(&admin.public_key(), name, now_ms());
        (
            KeyShare::for_entry(&entry, &admin.public_key(), None),
            entry,
        )
    }

    #[test]
    fn key_share_round_trips_through_a_rumor() {
        let admin = Keys::generate();
        let (share, _) = share_from(&admin, "Team");
        let rumor = share.rumor(&admin.public_key()).unwrap();
        assert_eq!(rumor.tags.identifier(), Some(KEY_SHARE_D_TAG));
        let back = KeyShare::from_rumor(&admin.public_key(), &rumor).unwrap();
        assert_eq!(back, share);
        let json = serde_json::to_value(&share).unwrap();
        assert!(json.get("prev_group_pk").is_none(), "omitted when unset");
        for field in ["v", "group_pk", "group_sk", "epoch", "name", "invited_by"] {
            assert!(json.get(field).is_some(), "{field} on the wire");
        }
    }

    #[test]
    fn rejects_share_claiming_another_inviter() {
        let admin = Keys::generate();
        let impostor = Keys::generate();
        let (share, _) = share_from(&admin, "Team");
        let rumor = share.rumor(&impostor.public_key()).unwrap();
        assert!(
            KeyShare::from_rumor(&impostor.public_key(), &rumor)
                .unwrap_err()
                .contains("sender")
        );
    }

    #[test]
    fn rejects_share_whose_secret_does_not_match() {
        let admin = Keys::generate();
        let (mut share, _) = share_from(&admin, "Team");
        share.group_sk = Keys::generate().secret_key().to_secret_hex();
        let rumor = share.rumor(&admin.public_key()).unwrap();
        assert!(KeyShare::from_rumor(&admin.public_key(), &rumor).is_err());
    }

    #[test]
    fn rejects_unrelated_rumors_like_dms() {
        let someone = Keys::generate();
        let dm = EventBuilder::new(Kind::from(14), "hi").build(someone.public_key());
        assert!(KeyShare::from_rumor(&someone.public_key(), &dm).is_err());
    }

    #[test]
    fn accepted_share_anchors_meta_trust_on_the_inviter() {
        let admin = Keys::generate();
        let me = Keys::generate().public_key();
        let (share, _) = share_from(&admin, "Team");
        let e = share.to_entry(&me, 5);
        assert_eq!(e.admins, vec![admin.public_key().to_hex()]);
        assert_eq!(e.members, vec![admin.public_key().to_hex(), me.to_hex()]);
        assert!(!e.personal && e.is_active());
    }

    fn ctx<'a>(me: &'a PublicKey, index: &'a GroupIndex) -> Context<'a> {
        Context {
            me,
            index,
            declined: &[],
            pending: &[],
        }
    }

    #[test]
    fn classify_routes_shares() {
        let me = Keys::generate().public_key();
        let admin = Keys::generate();
        let (own_entry, _) = GroupEntry::new_shared(&me, "Mine", now_ms());
        let own = KeyShare::for_entry(&own_entry, &me, None);
        let (invite, _) = share_from(&admin, "Team");
        let empty = GroupIndex::default();
        let no_admins = |_: &GroupEntry| Vec::new();
        assert_eq!(
            classify(&own, &ctx(&me, &empty), no_admins),
            Disposition::MergeOwn
        );
        assert_eq!(
            classify(&invite, &ctx(&me, &empty), no_admins),
            Disposition::Pending
        );

        let with_own = GroupIndex {
            v: 1,
            groups: vec![own_entry],
        };
        assert_eq!(
            classify(&own, &ctx(&me, &with_own), no_admins),
            Disposition::Ignore("group already in index")
        );

        let declined = vec![invite.group_pk.clone()];
        let c = Context {
            declined: &declined,
            ..ctx(&me, &empty)
        };
        assert_eq!(
            classify(&invite, &c, no_admins),
            Disposition::Ignore("invite was declined")
        );

        let pending = vec![PendingInvite {
            id: "w1".into(),
            share: invite.clone(),
            received_at: 1,
        }];
        let c = Context {
            pending: &pending,
            ..ctx(&me, &empty)
        };
        assert_eq!(
            classify(&invite, &c, no_admins),
            Disposition::Ignore("invite already pending")
        );
    }

    #[test]
    fn rotation_share_from_an_admin_switches_silently() {
        let me = Keys::generate().public_key();
        let admin = Keys::generate();
        let (old, old_entry) = share_from(&admin, "Team");
        let held = GroupIndex {
            v: 1,
            groups: vec![old.to_entry(&me, 1)],
        };
        let (mut next, _) = share_from(&admin, "Team");
        next.prev_group_pk = Some(old_entry.group_pk.clone());
        let ctx = ctx(&me, &held);
        let admin_hex = admin.public_key().to_hex();
        assert_eq!(
            classify(&next, &ctx, |_| vec![admin_hex.clone()]),
            Disposition::Rotate {
                prev: old_entry.group_pk.clone()
            }
        );
        // From a non-admin it is just an ordinary invite.
        assert_eq!(classify(&next, &ctx, |_| Vec::new()), Disposition::Pending);
    }
}
