//! Shared private calendars: create, invite, remove (rotate), leave, and
//! accept / decline invites (design §5.2–§5.4).
//!
//! Admin operations hold the account lock across their signer calls: they
//! are rare and user-initiated, and must not interleave with a sync that
//! could accept a meta or rewrite the index halfway through.

use std::cmp::max;
use std::path::Path;

use nostr_sdk::prelude::*;
use serde::Serialize;

use super::invites;
use super::manager::{AccountState, GroupsManager, Stored, flush, send, sync_all, sync_entries};
use super::meta::{self, GroupMeta, MetaMember};
use super::model::{GroupEntry, GroupStatus, now_ms};
use super::rotation;
use super::share::{InviteSummary, KeyShare};
use super::store;
use crate::nostr::utils::{describe_send_error, describe_signer_call_error};

const MAX_NAME_LEN: usize = 64;

/// What the webview sees of a group: never the secret.
#[derive(Serialize, Clone, Debug)]
pub struct GroupSummary {
    pub group_pk: String,
    pub name: String,
    pub personal: bool,
    pub epoch: u64,
    pub members: Vec<MetaMember>,
    pub is_admin: bool,
    pub invited_by: Option<String>,
    pub created_at_ms: u64,
}

/// Result of an explicit invite check.
#[derive(Serialize, Clone, Debug)]
pub struct InviteCheck {
    /// All pending invites after the check.
    pub invites: Vec<InviteSummary>,
    /// Gift wraps opened by this call (at most `invites::CHECK_BATCH`).
    pub scanned: usize,
    /// Unopened gift wraps left; call again to continue.
    pub remaining: usize,
}

fn pending_summaries(acct: &AccountState) -> Vec<InviteSummary> {
    acct.persisted
        .pending_invites
        .iter()
        .map(InviteSummary::from)
        .collect()
}

fn summary(acct: &AccountState, g: &GroupEntry, me: &PublicKey) -> GroupSummary {
    let meta = acct.current_meta(g);
    GroupSummary {
        group_pk: g.group_pk.clone(),
        name: if g.personal {
            g.name.clone()
        } else {
            meta.name.clone()
        },
        personal: g.personal,
        epoch: meta.epoch,
        members: meta.members.clone(),
        is_admin: meta.is_admin(&me.to_hex()),
        invited_by: g.invited_by.clone(),
        created_at_ms: g.created_at_ms,
    }
}

fn parse_pubkey(input: &str) -> Result<PublicKey, String> {
    PublicKey::parse(input.trim()).map_err(|_| format!("Not a valid npub or hex pubkey: {input}"))
}

fn shared_group(acct: &AccountState, group_pk: &str) -> Result<GroupEntry, String> {
    let g = acct.active_group(group_pk)?;
    if g.personal {
        return Err("The personal calendar can't be shared; create a named one".into());
    }
    Ok(g)
}

fn require_admin(acct: &AccountState, g: &GroupEntry, me: &PublicKey) -> Result<(), String> {
    if acct.admins(g).contains(&me.to_hex()) {
        Ok(())
    } else {
        Err("Only an admin of this calendar can change its members".into())
    }
}

/// Sign `meta` as the current user, publish it under the group key and make
/// it the accepted meta locally.
async fn publish_meta(
    client: &Client,
    acct: &mut AccountState,
    g: &GroupEntry,
    keys: &Keys,
    meta: &GroupMeta,
) -> Result<(), String> {
    let prev = acct
        .persisted
        .metas
        .get(&g.group_pk)
        .map_or(0, |m| m.created_at);
    let created_at = Timestamp::from(max(Timestamp::now().as_secs(), prev + 1));
    let builder = meta::inner_builder(&g.group_pk, meta)?.custom_created_at(created_at);
    let inner = client
        .sign_event_builder(builder)
        .await
        .map_err(|e| describe_send_error(&e))?;
    let signed = meta::verify_inner(&g.group_pk, &inner)?;
    let outer = meta::seal_meta(keys, &inner, created_at)?;
    send(client, &outer, "calendar members").await?;
    acct.persisted.metas.insert(g.group_pk.clone(), signed);
    Ok(())
}

/// Gift-wrap the group key to each recipient (NIP-59). Returns the wraps.
async fn share_key(
    client: &Client,
    me: &PublicKey,
    g: &GroupEntry,
    prev: Option<String>,
    recipients: &[PublicKey],
) -> Result<Vec<Event>, String> {
    let rumor = KeyShare::for_entry(g, me, prev).rumor(me)?;
    let signer = client.signer().await.map_err(|e| e.to_string())?;
    let mut wraps = Vec::with_capacity(recipients.len());
    for recipient in recipients {
        let wrap = EventBuilder::gift_wrap(&signer, recipient, rumor.clone(), [])
            .await
            .map_err(|e| describe_signer_call_error("wrap calendar key", e))?;
        send(client, &wrap, "calendar invite").await?;
        wraps.push(wrap);
    }
    Ok(wraps)
}

/// Everything a member removal needs, computed before touching any relay.
struct Rotation {
    old: GroupEntry,
    old_keys: Keys,
    closed_meta: GroupMeta,
    new_entry: GroupEntry,
    new_keys: Keys,
    next_meta: GroupMeta,
}

/// Rotation phase 1 (design §5.4 steps 1–2a): persist the new key, move
/// every live entry under it and publish its meta. Nothing here reveals the
/// new key to anyone, so the caller can roll back on failure.
async fn rekey(
    client: &Client,
    dir: &Path,
    me: &PublicKey,
    acct: &mut AccountState,
    plan: &Rotation,
) -> Result<(), String> {
    let new_pk = plan.new_entry.group_pk.clone();
    // Both keys on disk before anything is published.
    acct.upsert_group(plan.new_entry.clone());
    store::save(dir, me, &acct.persisted)?;

    let live: Vec<_> = acct
        .entries
        .iter()
        .filter(|((pk, _), _)| *pk == plan.old.group_pk)
        .map(|(_, s)| s.payload.clone())
        .collect();
    let created_at = Timestamp::now();
    for r in rotation::reencrypt(&live, &plan.new_keys, created_at)? {
        send(client, &r.event, "group event").await?;
        acct.entries.insert(
            (new_pk.clone(), r.d),
            Stored {
                created_at,
                id: r.event.id,
                payload: r.payload,
            },
        );
    }
    acct.synced_until.insert(new_pk, created_at);
    publish_meta(
        client,
        acct,
        &plan.new_entry,
        &plan.new_keys,
        &plan.next_meta,
    )
    .await
}

/// Rotation phase 2 (steps 3–5): key shares to everyone who stays (and to
/// self), close the old key without pointing at the successor, retire it in
/// the index. Best effort: returns what failed.
async fn hand_over(
    client: &Client,
    me: &PublicKey,
    acct: &mut AccountState,
    plan: &Rotation,
) -> Vec<String> {
    let mut problems = Vec::new();
    let mut recipients: Vec<PublicKey> = plan
        .next_meta
        .member_pks()
        .iter()
        .filter(|pk| **pk != me.to_hex())
        .filter_map(|pk| PublicKey::from_hex(pk).ok())
        .collect();
    recipients.push(*me);
    let prev = Some(plan.old.group_pk.clone());
    for recipient in recipients {
        match share_key(client, me, &plan.new_entry, prev.clone(), &[recipient]).await {
            Ok(wraps) => invites::remember_own_wraps(acct, &wraps),
            Err(e) => problems.push(format!(
                "new key not delivered to {}: {e} (invite them again)",
                recipient.to_bech32().unwrap_or_else(|_| recipient.to_hex())
            )),
        }
    }
    let (old, old_keys) = (&plan.old, &plan.old_keys);
    if let Err(e) = publish_meta(client, acct, old, old_keys, &plan.closed_meta).await {
        problems.push(format!("old calendar not closed: {e}"));
    }
    acct.upsert_group(plan.old.with_status(GroupStatus::Rotated, now_ms()));
    problems
}

impl GroupsManager {
    /// Active groups (after a sync), for the settings page and the picker.
    pub async fn list_groups(
        &self,
        client: &Client,
        dir: &Path,
    ) -> Result<Vec<GroupSummary>, String> {
        let me = client.public_key().await.map_err(|e| e.to_string())?;
        let account = self.account(dir, &me).await;
        let mut acct = account.lock().await;
        sync_all(client, &me, &mut acct, dir).await?;
        Ok(acct
            .persisted
            .index
            .active()
            .map(|g| summary(&acct, g, &me))
            .collect())
    }

    /// Pending invites as of the last sync (no relay traffic).
    pub async fn list_invites(
        &self,
        client: &Client,
        dir: &Path,
    ) -> Result<Vec<InviteSummary>, String> {
        let me = client.public_key().await.map_err(|e| e.to_string())?;
        let account = self.account(dir, &me).await;
        let acct = account.lock().await;
        Ok(pending_summaries(&acct))
    }

    /// User-triggered invite discovery: opens at most `CHECK_BATCH` of the
    /// newest unprocessed gift wraps (2 signer decrypts each), for any
    /// signer. This is the only path that unwraps for remote signers.
    pub async fn check_invites(&self, client: &Client, dir: &Path) -> Result<InviteCheck, String> {
        let me = client.public_key().await.map_err(|e| e.to_string())?;
        let account = self.account(dir, &me).await;
        let mut acct = account.lock().await;
        let outcome = invites::scan(client, &me, &mut acct, Some(invites::CHECK_BATCH)).await;
        // Persist processed ids even if the scan stopped early; publish the
        // index if a self-backup or a rotation was merged.
        flush(client, &me, &mut acct, dir).await?;
        let outcome = outcome?;
        Ok(InviteCheck {
            invites: pending_summaries(&acct),
            scanned: outcome.scanned,
            remaining: outcome.remaining,
        })
    }

    pub async fn create_group(
        &self,
        client: &Client,
        dir: &Path,
        name: &str,
    ) -> Result<GroupSummary, String> {
        let name = name.trim();
        if name.is_empty() || name.chars().count() > MAX_NAME_LEN {
            return Err(format!("Name must be 1-{MAX_NAME_LEN} characters"));
        }
        let me = client.public_key().await.map_err(|e| e.to_string())?;
        let account = self.account(dir, &me).await;
        let mut acct = account.lock().await;
        let (entry, keys) = GroupEntry::new_shared(&me, name, now_ms());
        acct.upsert_group(entry.clone());
        // The secret is on disk before anything references it on relays.
        store::save(dir, &me, &acct.persisted)?;
        publish_meta(
            client,
            &mut acct,
            &entry,
            &keys,
            &GroupMeta::initial(&entry),
        )
        .await?;
        // Self-wrap backup (design §5.4); never unwrapped by this device.
        let wraps = share_key(client, &me, &entry, None, &[me]).await?;
        invites::remember_own_wraps(&mut acct, &wraps);
        flush(client, &me, &mut acct, dir).await?;
        Ok(summary(&acct, &entry, &me))
    }

    /// Add members (npub or hex) and send each of them the key.
    pub async fn invite_members(
        &self,
        client: &Client,
        dir: &Path,
        group_pk: &str,
        invitees: &[String],
    ) -> Result<GroupSummary, String> {
        let me = client.public_key().await.map_err(|e| e.to_string())?;
        let mut recipients = Vec::new();
        for input in invitees {
            let pk = parse_pubkey(input)?;
            if pk != me && !recipients.contains(&pk) {
                recipients.push(pk);
            }
        }
        if recipients.is_empty() {
            return Err("Nobody to invite".into());
        }
        let account = self.account(dir, &me).await;
        let mut acct = account.lock().await;
        // Build on the newest membership, not a stale local copy.
        sync_entries(client, &me, &mut acct).await?;
        let g = shared_group(&acct, group_pk)?;
        require_admin(&acct, &g, &me)?;
        let current = acct.current_meta(&g);
        let hexes: Vec<String> = recipients.iter().map(PublicKey::to_hex).collect();
        let next = current.with_members_added(&hexes);
        if next != current || !acct.persisted.metas.contains_key(&g.group_pk) {
            publish_meta(client, &mut acct, &g, &g.keys()?, &next).await?;
        }
        // Re-sending to an existing member is harmless (they ignore groups
        // they hold) and recovers a lost invite. Carrying the predecessor
        // lets a member who missed a rotation's key share switch silently.
        share_key(client, &me, &g, g.prev_group_pk.clone(), &recipients).await?;
        store::save(dir, &me, &acct.persisted)?;
        Ok(summary(&acct, &g, &me))
    }

    /// Remove a member by rotating to a new key (design §5.4). Returns the
    /// successor group.
    pub async fn remove_member(
        &self,
        client: &Client,
        dir: &Path,
        group_pk: &str,
        member: &str,
    ) -> Result<GroupSummary, String> {
        let me = client.public_key().await.map_err(|e| e.to_string())?;
        let removed = parse_pubkey(member)?.to_hex();
        if removed == me.to_hex() {
            return Err("Use leave to remove yourself".into());
        }
        let account = self.account(dir, &me).await;
        let mut acct = account.lock().await;
        sync_entries(client, &me, &mut acct).await?;
        let old = shared_group(&acct, group_pk)?;
        require_admin(&acct, &old, &me)?;
        let current = acct.current_meta(&old);
        if !current.is_member(&removed) {
            return Err("Not a member of this calendar".into());
        }
        let next_meta = current.rotated(&removed, &old.group_pk);
        let (fresh, new_keys) = GroupEntry::new_shared(&me, &old.name, now_ms());
        let plan = Rotation {
            old_keys: old.keys()?,
            new_entry: GroupEntry {
                epoch: next_meta.epoch,
                members: next_meta.member_pks(),
                admins: next_meta.admins(),
                invited_by: old.invited_by.clone(),
                created_at_ms: old.created_at_ms,
                prev_group_pk: Some(old.group_pk.clone()),
                ..fresh
            },
            new_keys,
            // Closed under the old key with the members who stay (no
            // successor pointer): they learn to wait for the new key, the
            // removed member learns only that they are out.
            closed_meta: GroupMeta {
                members: next_meta.members.clone(),
                former: next_meta.former.clone(),
                ..current.closed()
            },
            next_meta,
            old,
        };

        let snapshot = acct.persisted.clone();
        if let Err(e) = rekey(client, dir, &me, &mut acct, &plan).await {
            // Nobody holds the new key yet: forget it entirely, so the old
            // calendar stays the only active one and a retry starts over
            // instead of minting yet another key.
            let new_pk = &plan.new_entry.group_pk;
            acct.persisted = snapshot;
            acct.entries.retain(|(pk, _), _| pk != new_pk);
            acct.synced_until.remove(new_pk);
            store::save(dir, &me, &acct.persisted)?;
            return Err(e);
        }
        // From here on the rotation is committed: members may already hold
        // the new key, so failures are reported, never rolled back.
        let problems = hand_over(client, &me, &mut acct, &plan).await;
        flush(client, &me, &mut acct, dir).await?;
        if problems.is_empty() {
            Ok(summary(&acct, &plan.new_entry, &me))
        } else {
            Err(format!(
                "Member removed and calendar re-keyed, but: {}",
                problems.join("; ")
            ))
        }
    }

    /// Stop syncing a shared calendar on all of the user's devices.
    pub async fn leave_group(
        &self,
        client: &Client,
        dir: &Path,
        group_pk: &str,
    ) -> Result<(), String> {
        let me = client.public_key().await.map_err(|e| e.to_string())?;
        let account = self.account(dir, &me).await;
        let mut acct = account.lock().await;
        let g = acct.active_group(group_pk)?;
        if g.personal {
            return Err("The personal calendar can't be left".into());
        }
        let left = g.with_status(GroupStatus::Left, now_ms());
        acct.upsert_group(left);
        flush(client, &me, &mut acct, dir).await
    }

    pub async fn accept_invite(
        &self,
        client: &Client,
        dir: &Path,
        invite_id: &str,
    ) -> Result<GroupSummary, String> {
        let me = client.public_key().await.map_err(|e| e.to_string())?;
        let account = self.account(dir, &me).await;
        let mut acct = account.lock().await;
        let invite = acct
            .persisted
            .pending_invites
            .iter()
            .find(|p| p.id == invite_id)
            .cloned()
            .ok_or("Invite not found")?;
        let group_pk = invite.share.group_pk.clone();
        acct.persisted
            .pending_invites
            .retain(|p| p.share.group_pk != group_pk);
        let entry = match acct.persisted.index.find(&group_pk) {
            // Accepted on another device meanwhile (or left earlier: rejoin).
            Some(existing) => existing.with_status(GroupStatus::Active, now_ms()),
            None => invite.share.to_entry(&me, now_ms()),
        };
        acct.upsert_group(entry.clone());
        flush(client, &me, &mut acct, dir).await?;
        sync_entries(client, &me, &mut acct).await?;
        store::save(dir, &me, &acct.persisted)?;
        Ok(summary(&acct, &entry, &me))
    }

    pub async fn decline_invite(
        &self,
        client: &Client,
        dir: &Path,
        invite_id: &str,
    ) -> Result<(), String> {
        let me = client.public_key().await.map_err(|e| e.to_string())?;
        let account = self.account(dir, &me).await;
        let mut acct = account.lock().await;
        let p = &mut acct.persisted;
        let group_pk = p
            .pending_invites
            .iter()
            .find(|i| i.id == invite_id)
            .map(|i| i.share.group_pk.clone())
            .ok_or("Invite not found")?;
        p.pending_invites.retain(|i| i.share.group_pk != group_pk);
        if !p.declined_groups.contains(&group_pk) {
            p.declined_groups.push(group_pk);
        }
        store::save(dir, &me, &acct.persisted)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::groups::meta::Role;

    #[test]
    fn summaries_never_carry_the_secret() {
        let me = Keys::generate().public_key();
        let (g, _) = GroupEntry::new_shared(&me, "Team", 1);
        let acct = AccountState::default();
        let s = summary(&acct, &g, &me);
        let json = serde_json::to_string(&s).unwrap();
        assert!(!json.contains(&g.group_sk));
        assert!(s.is_admin);
        assert_eq!(s.members[0].role, Role::Admin);
    }

    #[test]
    fn parses_npub_and_hex() {
        let pk = Keys::generate().public_key();
        assert_eq!(parse_pubkey(&pk.to_bech32().unwrap()).unwrap(), pk);
        assert_eq!(parse_pubkey(&format!(" {} ", pk.to_hex())).unwrap(), pk);
        assert!(parse_pubkey("nope").is_err());
    }
}
