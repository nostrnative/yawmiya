//! Sync engine for group-key private calendars.
//!
//! Startup / refresh (see design §5.5):
//! 1. fetch the user's self-encrypted index (kind 30078, `d` = INDEX_D_TAG),
//!    decrypt it with the signer only if it changed, merge with the local copy
//!    and republish if the relay copy is missing anything;
//! 2. fetch gift-wrapped key shares addressed to the user (see `invites`):
//!    invites from others become pending, own backups / rotations merge;
//! 3. fetch every active group's events by group pubkey, accept admin-signed
//!    metadata first, then decrypt and verify entries locally (no signer)
//!    against the synced membership, keeping the newest version per address.
//!
//! All relay traffic goes through the account's normal client, so any device
//! that can see the account relays sees the same calendar.

use std::cmp::max;
use std::collections::{BTreeSet, HashMap};
use std::path::Path;
use std::sync::Arc;
use std::time::Duration;

use nostr_sdk::prelude::*;
use tokio::sync::Mutex;

use super::crypto;
use super::inner;
use super::invites;
use super::meta::{self, GroupMeta, Rejection};
use super::model::{
    APP_DATA_KIND, GroupEntry, GroupIndex, GroupStatus, INDEX_D_TAG, Payload, now_ms,
};
use super::store::{self, PersistedAccount};
use crate::nostr::models::CalendarEventRequest;
use crate::nostr::utils::{describe_send_error, describe_signer_call_error};

pub(super) const FETCH_TIMEOUT: Duration = Duration::from_secs(10);
/// Re-read this much history on incremental syncs to absorb clock skew and
/// relays that are slow to index.
const SINCE_SLACK_SECS: u64 = 600;

pub(super) struct Stored {
    pub(super) created_at: Timestamp,
    pub(super) id: EventId,
    pub(super) payload: Payload,
}

impl Stored {
    /// NIP-01 addressable ordering: newest wins, lowest id breaks ties.
    fn is_superseded_by(&self, created_at: Timestamp, id: &EventId) -> bool {
        created_at > self.created_at || (created_at == self.created_at && *id < self.id)
    }
}

#[derive(Default)]
pub(super) struct AccountState {
    pub(super) persisted: PersistedAccount,
    /// (group_pk, d) → newest known version.
    pub(super) entries: HashMap<(String, String), Stored>,
    /// group_pk → time of the last completed fetch.
    pub(super) synced_until: HashMap<String, Timestamp>,
}

impl AccountState {
    /// Pubkeys allowed to author inner events: the accepted meta when there
    /// is one, otherwise the index entry (personal groups, fresh invites).
    pub(super) fn authors(&self, g: &GroupEntry) -> Vec<String> {
        self.persisted
            .metas
            .get(&g.group_pk)
            .map_or_else(|| g.members.clone(), |m| m.meta.authors())
    }

    pub(super) fn current_meta(&self, g: &GroupEntry) -> GroupMeta {
        self.persisted
            .metas
            .get(&g.group_pk)
            .map_or_else(|| GroupMeta::initial(g), |m| m.meta.clone())
    }

    pub(super) fn admins(&self, g: &GroupEntry) -> Vec<String> {
        self.persisted
            .metas
            .get(&g.group_pk)
            .map_or_else(|| g.anchor_admins().to_vec(), |m| m.meta.admins())
    }

    /// Change the index locally; it is republished by the next `flush`.
    pub(super) fn set_index(&mut self, index: GroupIndex) {
        self.persisted.index = index;
        self.persisted.dirty = true;
    }

    pub(super) fn upsert_group(&mut self, entry: GroupEntry) {
        let index = self.persisted.index.upsert(entry);
        self.set_index(index);
    }

    pub(super) fn active_group(&self, group_pk: &str) -> Result<GroupEntry, String> {
        if self.is_retired(group_pk) {
            return Err(REKEYED.into());
        }
        self.persisted
            .index
            .find(group_pk)
            .filter(|g| g.is_active())
            .cloned()
            .ok_or_else(|| "Private calendar not found".to_string())
    }

    /// A group that must never be written to again: rotated in the index,
    /// or its accepted meta is closed. Writing there would encrypt under a
    /// key the removed member still holds.
    pub(super) fn is_retired(&self, group_pk: &str) -> bool {
        self.persisted
            .index
            .find(group_pk)
            .is_some_and(|g| g.status == GroupStatus::Rotated)
            || self
                .persisted
                .metas
                .get(group_pk)
                .is_some_and(|m| m.meta.closed)
    }

    /// Rotated groups the user is still a member of (per the admin-signed
    /// closed meta) whose successor key hasn't been merged yet. Derived from
    /// the persisted index and metas, so it survives restarts and clears by
    /// itself once the key share lands (the successor links back via
    /// `prev_group_pk`).
    pub(super) fn rekey_pending(&self, me: &PublicKey) -> Vec<String> {
        let me = me.to_hex();
        let groups = &self.persisted.index.groups;
        groups
            .iter()
            .filter(|g| g.status == GroupStatus::Rotated)
            .filter(|g| {
                self.persisted
                    .metas
                    .get(&g.group_pk)
                    .is_some_and(|m| m.meta.closed && m.meta.is_member(&me))
            })
            .filter(|g| {
                !groups
                    .iter()
                    .any(|s| s.prev_group_pk.as_deref() == Some(g.group_pk.as_str()))
            })
            .map(|g| g.group_pk.clone())
            .collect()
    }
}

/// Error for any write aimed at a re-keyed (rotated / closed) calendar.
pub const REKEYED: &str =
    "This calendar was re-keyed; open Private Calendars to pick up the new key";

/// Result of a sync: live events plus identifiers known to be deleted.
///
/// Deletions are explicit (from tombstones, or entries of a calendar the
/// user left or lost access to) so callers never have to infer them from an
/// event missing in a possibly partial relay response.
#[derive(serde::Serialize, Debug)]
pub struct GroupSync {
    pub events: Vec<Event>,
    pub deleted: Vec<String>,
    /// Calendar identifier → group pubkey holding it.
    pub event_groups: HashMap<String, String>,
    /// Re-keyed calendars whose new key hasn't arrived yet (run
    /// `check_group_invites`). Their events are still listed, read-only:
    /// writes to them are refused.
    pub rekey_pending: Vec<String>,
}

#[derive(Default)]
pub struct GroupsManager {
    /// One lock per account: the index read-modify-write and the entry map
    /// are serialized per account, never across accounts.
    accounts: Mutex<HashMap<PublicKey, Arc<Mutex<AccountState>>>>,
}

impl GroupsManager {
    pub fn new() -> Self {
        Self::default()
    }

    pub(super) async fn account(&self, dir: &Path, me: &PublicKey) -> Arc<Mutex<AccountState>> {
        let mut accounts = self.accounts.lock().await;
        accounts
            .entry(*me)
            .or_insert_with(|| {
                Arc::new(Mutex::new(AccountState {
                    persisted: store::load(dir, me),
                    ..AccountState::default()
                }))
            })
            .clone()
    }

    /// Sync the index, invites and all groups, then return every live
    /// calendar event and every identifier known to be deleted.
    pub async fn fetch_events(&self, client: &Client, dir: &Path) -> Result<GroupSync, String> {
        let me = client.public_key().await.map_err(|e| e.to_string())?;
        let account = self.account(dir, &me).await;
        let mut acct = account.lock().await;
        sync_all(client, &me, &mut acct, dir).await?;
        Ok(snapshot(&acct, &me))
    }

    /// Create or replace a calendar event. An existing entry stays in its
    /// group; a new one goes to `group_pk` when given, else to the personal
    /// group (created on first use). Any member may edit any entry of a
    /// shared group: the edit is re-signed by the editor.
    pub async fn publish_event(
        &self,
        client: &Client,
        dir: &Path,
        req: CalendarEventRequest,
        group_pk: Option<String>,
    ) -> Result<Event, String> {
        let me = client.public_key().await.map_err(|e| e.to_string())?;
        // Sign first, outside the account lock: a slow remote-signer approval
        // must not stall syncs.
        let inner = client
            .sign_event_builder(inner::build(&req, &me))
            .await
            .map_err(|e| describe_send_error(&e))?;
        let account = self.account(dir, &me).await;
        let mut acct = account.lock().await;
        if locate(&acct, &req.identifier).is_none() && locate_retired(&acct, &req.identifier) {
            // Never silently re-home an entry of a re-keyed calendar.
            return Err(REKEYED.into());
        }
        let group = match (locate(&acct, &req.identifier), group_pk) {
            (Some(g), _) => g,
            (None, Some(pk)) => acct.active_group(&pk)?,
            (None, None) => ensure_personal(client, &me, &mut acct, dir).await?,
        };
        if acct.is_retired(&group.group_pk) {
            return Err(REKEYED.into());
        }
        if !acct.authors(&group).contains(&me.to_hex()) {
            return Err("You are not a member of this private calendar".into());
        }
        let keys = group.keys()?;
        let d = crypto::d_tag(&keys, &req.identifier);
        write_entry(
            client,
            &mut acct,
            &keys,
            d,
            Payload::live(inner.clone(), now_ms()),
        )
        .await?;
        Ok(inner)
    }

    pub async fn delete_event(
        &self,
        client: &Client,
        dir: &Path,
        identifier: &str,
    ) -> Result<(), String> {
        let me = client.public_key().await.map_err(|e| e.to_string())?;
        let account = self.account(dir, &me).await;
        let mut acct = account.lock().await;
        if locate(&acct, identifier).is_none() {
            sync_all(client, &me, &mut acct, dir).await?;
        }
        let group = match locate(&acct, identifier) {
            Some(g) => g,
            None if locate_retired(&acct, identifier) => return Err(REKEYED.into()),
            None => return Err("Event not found".into()),
        };
        if acct.is_retired(&group.group_pk) {
            return Err(REKEYED.into());
        }
        let keys = group.keys()?;
        let d = crypto::d_tag(&keys, identifier);
        let tombstone = Payload::tombstone(identifier, now_ms());
        write_entry(client, &mut acct, &keys, d, tombstone).await
    }
}

/// Full refresh. Invite discovery is best effort: a relay or signer hiccup
/// there must never hide the calendar. Only local-key accounts discover
/// invites here; remote signers use the explicit, batched
/// `GroupsManager::check_invites` (see `invites`).
pub(super) async fn sync_all(
    client: &Client,
    me: &PublicKey,
    acct: &mut AccountState,
    dir: &Path,
) -> Result<(), String> {
    sync_index(client, me, acct, dir).await?;
    if invites::signer_is_local(client).await
        && let Err(e) = invites::scan(client, me, acct, None).await
    {
        eprintln!("[groups] invite sync failed: {e}");
    }
    sync_entries(client, me, acct).await?;
    flush(client, me, acct, dir).await
}

/// Persist, and republish the index if it changed.
pub(super) async fn flush(
    client: &Client,
    me: &PublicKey,
    acct: &mut AccountState,
    dir: &Path,
) -> Result<(), String> {
    // Save before publishing so a failed publish never loses a secret.
    store::save(dir, me, &acct.persisted)?;
    if acct.persisted.dirty {
        publish_index(client, me, &mut acct.persisted).await?;
        store::save(dir, me, &acct.persisted)?;
    }
    Ok(())
}

/// The first group matching `which` that holds a live entry for `identifier`.
fn holder(
    acct: &AccountState,
    identifier: &str,
    which: impl Fn(&GroupEntry) -> bool,
) -> Option<GroupEntry> {
    acct.persisted
        .index
        .groups
        .iter()
        .filter(|g| which(g))
        .find_map(|g| {
            let keys = g.keys().ok()?;
            let key = (g.group_pk.clone(), crypto::d_tag(&keys, identifier));
            acct.entries
                .get(&key)
                .filter(|s| !s.payload.deleted)
                .map(|_| g.clone())
        })
}

/// The active group that currently holds a live entry for `identifier`.
fn locate(acct: &AccountState, identifier: &str) -> Option<GroupEntry> {
    holder(acct, identifier, |g| {
        g.is_active() && !acct.is_retired(&g.group_pk)
    })
}

/// Whether a live entry for `identifier` sits in a re-keyed calendar.
fn locate_retired(acct: &AccountState, identifier: &str) -> bool {
    holder(acct, identifier, |g| acct.is_retired(&g.group_pk)).is_some()
}

/// Groups whose entries are synced and listed: active ones, plus re-keyed
/// ones still waiting for their new key (listed read-only).
fn visible_groups(acct: &AccountState, me: &PublicKey) -> Vec<GroupEntry> {
    let pending = acct.rekey_pending(me);
    acct.persisted
        .index
        .groups
        .iter()
        .filter(|g| g.is_active() || pending.contains(&g.group_pk))
        .cloned()
        .collect()
}

fn snapshot(acct: &AccountState, me: &PublicKey) -> GroupSync {
    let visible_entries = visible_groups(acct, me);
    let active: BTreeSet<&str> = visible_entries
        .iter()
        .map(|g| g.group_pk.as_str())
        .collect();
    let mut events = Vec::new();
    let mut event_groups = HashMap::new();
    let mut gone = BTreeSet::new();
    for ((group_pk, _), stored) in &acct.entries {
        let Some(id) = stored.payload.entry_identifier() else {
            continue;
        };
        match (&stored.payload.inner, active.contains(group_pk.as_str())) {
            (Some(inner), true) if !stored.payload.deleted => {
                event_groups.insert(id.to_string(), group_pk.clone());
                events.push(inner.clone());
            }
            // Tombstones, and anything in a calendar the user left or was
            // rotated out of, must disappear from every cache.
            _ => {
                gone.insert(id.to_string());
            }
        }
    }
    let deleted = gone
        .into_iter()
        .filter(|id| !event_groups.contains_key(id))
        .collect();
    GroupSync {
        events,
        deleted,
        event_groups,
        rekey_pending: acct.rekey_pending(me),
    }
}

async fn ensure_personal(
    client: &Client,
    me: &PublicKey,
    acct: &mut AccountState,
    dir: &Path,
) -> Result<GroupEntry, String> {
    if let Some(g) = acct.persisted.index.personal() {
        return Ok(g.clone());
    }
    // Another device may already have created it.
    sync_index(client, me, acct, dir).await?;
    if let Some(g) = acct.persisted.index.personal() {
        return Ok(g.clone());
    }
    let (entry, _) = GroupEntry::new_personal(me, now_ms());
    acct.set_index(acct.persisted.index.merge(&GroupIndex {
        groups: vec![entry.clone()],
        ..GroupIndex::default()
    }));
    flush(client, me, acct, dir).await?;
    Ok(entry)
}

async fn sync_index(
    client: &Client,
    me: &PublicKey,
    acct: &mut AccountState,
    dir: &Path,
) -> Result<(), String> {
    let filter = Filter::new()
        .kind(Kind::from(APP_DATA_KIND))
        .author(*me)
        .identifier(INDEX_D_TAG);
    let newest = client
        .fetch_events(filter, FETCH_TIMEOUT)
        .await
        .map_err(|e| format!("Failed to fetch group index: {e}"))?
        .into_iter()
        .max_by(|a, b| a.created_at.cmp(&b.created_at).then(b.id.cmp(&a.id)));

    let p = &mut acct.persisted;
    match newest {
        Some(ev) if p.remote_event_id.as_deref() != Some(ev.id.to_hex().as_str()) => {
            let signer = client.signer().await.map_err(|e| e.to_string())?;
            let json = signer
                .nip44_decrypt(me, &ev.content)
                .await
                .map_err(|e| describe_signer_call_error("decrypt group index", e))?;
            let remote: GroupIndex =
                serde_json::from_str(&json).map_err(|e| format!("Unreadable group index: {e}"))?;
            let merged = p.index.merge(&remote);
            // Merging with an empty index normalises the remote ordering.
            p.dirty = merged != remote.merge(&GroupIndex::default());
            p.index = merged;
            p.remote_event_id = Some(ev.id.to_hex());
            p.remote_created_at = ev.created_at.as_secs();
        }
        Some(_) => {}
        // Nothing on these relays: (re)seed them from the local copy.
        None => p.dirty = !p.index.groups.is_empty(),
    }
    flush(client, me, acct, dir).await
}

async fn publish_index(
    client: &Client,
    me: &PublicKey,
    p: &mut PersistedAccount,
) -> Result<(), String> {
    let json = serde_json::to_string(&p.index).map_err(|e| e.to_string())?;
    let signer = client.signer().await.map_err(|e| e.to_string())?;
    let content = signer
        .nip44_encrypt(me, &json)
        .await
        .map_err(|e| describe_signer_call_error("encrypt group index", e))?;
    let created_at = Timestamp::from(max(Timestamp::now().as_secs(), p.remote_created_at + 1));
    let builder = EventBuilder::new(Kind::from(APP_DATA_KIND), content)
        .tag(Tag::identifier(INDEX_D_TAG))
        .custom_created_at(created_at);
    let event = client
        .sign_event_builder(builder)
        .await
        .map_err(|e| describe_send_error(&e))?;
    send(client, &event, "group index").await?;
    p.remote_event_id = Some(event.id.to_hex());
    p.remote_created_at = created_at.as_secs();
    p.dirty = false;
    Ok(())
}

pub(super) async fn sync_entries(
    client: &Client,
    me: &PublicKey,
    acct: &mut AccountState,
) -> Result<(), String> {
    let groups = visible_groups(acct, me);
    if groups.is_empty() {
        return Ok(());
    }
    let kind = Kind::from(APP_DATA_KIND);
    let pk_of = |g: &GroupEntry| PublicKey::from_hex(&g.group_pk).ok();
    let (known, fresh): (Vec<&GroupEntry>, Vec<&GroupEntry>) = groups
        .iter()
        .partition(|g| acct.synced_until.contains_key(&g.group_pk));

    let mut filters = Vec::new();
    if !fresh.is_empty() {
        filters.push(
            Filter::new()
                .kind(kind)
                .authors(fresh.iter().filter_map(|g| pk_of(g))),
        );
    }
    if let Some(oldest) = known
        .iter()
        .filter_map(|g| acct.synced_until.get(&g.group_pk))
        .min()
    {
        let since = Timestamp::from(oldest.as_secs().saturating_sub(SINCE_SLACK_SECS));
        filters.push(
            Filter::new()
                .kind(kind)
                .authors(known.iter().filter_map(|g| pk_of(g)))
                .since(since),
        );
    }

    let started = Timestamp::now();
    let mut fetched = Vec::new();
    for filter in filters {
        let events = client
            .fetch_events(filter, FETCH_TIMEOUT)
            .await
            .map_err(|e| format!("Failed to fetch group events: {e}"))?;
        fetched.extend(events);
    }
    // Membership first: entries are verified against the meta that is
    // current after this batch, so a new member's first entry isn't dropped
    // just because it arrived in the same response as the meta adding them.
    let keyed: Vec<(GroupEntry, Keys)> = groups
        .iter()
        .filter_map(|g| g.keys().ok().map(|k| (g.clone(), k)))
        .collect();
    // (group pubkey, meta address) pairs, computed once per sync.
    let meta_addrs: Vec<(PublicKey, String)> = keyed
        .iter()
        .map(|(_, k)| (k.public_key(), crypto::meta_d_tag(k)))
        .collect();
    let (mut metas, entries): (Vec<Event>, Vec<Event>) = fetched.into_iter().partition(|ev| {
        meta_addrs
            .iter()
            .any(|(pk, d)| *pk == ev.pubkey && crypto::identifier_of(ev) == Some(d.as_str()))
    });
    metas.sort_by_key(|ev| ev.created_at);
    for ev in metas {
        ingest_meta(acct, &keyed, &ev);
    }
    for ev in entries {
        ingest(acct, &keyed, ev);
    }
    for g in &groups {
        acct.synced_until.insert(g.group_pk.clone(), started);
    }
    Ok(())
}

fn ingest_meta(acct: &mut AccountState, groups: &[(GroupEntry, Keys)], ev: &Event) {
    let author = ev.pubkey.to_hex();
    let Some((group, keys)) = groups.iter().find(|(g, _)| g.group_pk == author) else {
        return;
    };
    let candidate = match meta::open_meta(keys, ev) {
        Ok(m) => m,
        Err(e) => return eprintln!("[groups] skipping meta {}: {e}", ev.id),
    };
    let prev = acct.persisted.metas.get(&author);
    match meta::accept(prev, group.anchor_admins(), &candidate) {
        Ok(()) => {
            let closed = candidate.meta.closed;
            acct.persisted.metas.insert(author.clone(), candidate);
            if closed {
                // The admin rotated the key. If we are still a member the
                // new key arrives as a key share; either way stop syncing.
                let current = acct.persisted.index.find(&author).cloned();
                if let Some(g) = current.filter(|g| g.is_active()) {
                    let rotated = g.with_status(GroupStatus::Rotated, now_ms());
                    acct.upsert_group(rotated);
                }
            }
        }
        Err(Rejection::AlreadyAccepted) => {}
        Err(r) => eprintln!("[groups] rejecting meta {}: {r:?}", ev.id),
    }
}

fn ingest(acct: &mut AccountState, groups: &[(GroupEntry, Keys)], ev: Event) {
    let author = ev.pubkey.to_hex();
    let Some((group, keys)) = groups.iter().find(|(g, _)| g.group_pk == author) else {
        return;
    };
    match crypto::open(&acct.authors(group), keys, &ev) {
        Ok((d, payload)) => {
            let key = (author, d);
            let newer = acct
                .entries
                .get(&key)
                .is_none_or(|s| s.is_superseded_by(ev.created_at, &ev.id));
            if newer {
                acct.entries.insert(
                    key,
                    Stored {
                        created_at: ev.created_at,
                        id: ev.id,
                        payload,
                    },
                );
            }
        }
        Err(e) => eprintln!("[groups] skipping event {}: {e}", ev.id),
    }
}

async fn write_entry(
    client: &Client,
    acct: &mut AccountState,
    keys: &Keys,
    d: String,
    payload: Payload,
) -> Result<(), String> {
    let key = (keys.public_key().to_hex(), d);
    // Strictly newer than the version this edit replaces, even with clock skew.
    let prev = acct.entries.get(&key).map_or(0, |s| s.created_at.as_secs());
    let created_at = Timestamp::from(max(Timestamp::now().as_secs(), prev + 1));
    let outer = crypto::seal(keys, &key.1, &payload, created_at)?;
    send(client, &outer, "group event").await?;
    acct.entries.insert(
        key,
        Stored {
            created_at,
            id: outer.id,
            payload,
        },
    );
    Ok(())
}

pub(super) async fn send(client: &Client, event: &Event, what: &str) -> Result<(), String> {
    let output = client
        .send_event(event)
        .await
        .map_err(|e| format!("Failed to publish {what}: {e}"))?;
    if output.success.is_empty() {
        let reasons: Vec<String> = output
            .failed
            .iter()
            .map(|(relay, err)| format!("{relay}: {err}"))
            .collect();
        return Err(format!(
            "No relay accepted the {what}: {}",
            if reasons.is_empty() {
                "no relays connected".to_string()
            } else {
                reasons.join("; ")
            }
        ));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn stored(payload: Payload) -> Stored {
        Stored {
            created_at: Timestamp::from(1),
            id: EventId::all_zeros(),
            payload,
        }
    }

    fn closed_meta(g: &GroupEntry, members: &[&PublicKey]) -> super::super::meta::SignedMeta {
        let mut meta = GroupMeta::initial(g).closed();
        meta.members = members
            .iter()
            .map(|pk| super::super::meta::MetaMember {
                pubkey: pk.to_hex(),
                role: super::super::meta::Role::Member,
            })
            .collect();
        super::super::meta::SignedMeta {
            meta,
            signer: String::new(),
            created_at: 1,
            inner_id: "x".into(),
        }
    }

    #[test]
    fn rekey_pending_until_a_successor_links_back() {
        let me = Keys::generate().public_key();
        let removed = Keys::generate().public_key();
        let (old, _) = GroupEntry::new_shared(&me, "Team", 1);
        let old = old.with_status(GroupStatus::Rotated, 2);
        let mut acct = AccountState::default();
        acct.persisted.index = GroupIndex {
            v: 1,
            groups: vec![old.clone()],
        };
        acct.persisted
            .metas
            .insert(old.group_pk.clone(), closed_meta(&old, &[&me]));

        assert_eq!(acct.rekey_pending(&me), vec![old.group_pk.clone()]);
        assert!(
            acct.rekey_pending(&removed).is_empty(),
            "removed: not waiting"
        );
        assert!(acct.is_retired(&old.group_pk));
        assert_eq!(acct.active_group(&old.group_pk).unwrap_err(), REKEYED);

        // The key share arrives: the successor points back, the flag clears.
        let (next, _) = GroupEntry::new_shared(&me, "Team", 3);
        acct.upsert_group(GroupEntry {
            prev_group_pk: Some(old.group_pk.clone()),
            ..next
        });
        assert!(acct.rekey_pending(&me).is_empty());
        assert!(acct.is_retired(&old.group_pk), "still never written to");
    }

    #[test]
    fn closed_meta_retires_a_group_even_if_the_index_says_active() {
        let me = Keys::generate().public_key();
        let (g, _) = GroupEntry::new_shared(&me, "Team", 1);
        let mut acct = AccountState::default();
        acct.persisted.index = GroupIndex {
            v: 1,
            groups: vec![g.clone()],
        };
        assert!(!acct.is_retired(&g.group_pk));
        acct.persisted
            .metas
            .insert(g.group_pk.clone(), closed_meta(&g, &[&me]));
        assert!(acct.is_retired(&g.group_pk));
        assert!(acct.active_group(&g.group_pk).is_err());
    }

    fn inner(id: &str) -> Event {
        EventBuilder::new(Kind::from(31923), "")
            .tag(Tag::identifier(id))
            .sign_with_keys(&Keys::generate())
            .unwrap()
    }

    #[test]
    fn snapshot_reports_entries_of_inactive_groups_as_deleted() {
        let owner = Keys::generate().public_key();
        let (active, _) = GroupEntry::new_shared(&owner, "Active", 1);
        let (left, _) = GroupEntry::new_shared(&owner, "Left", 2);
        let left = left.with_status(GroupStatus::Left, 3);
        let mut acct = AccountState::default();
        acct.persisted.index = GroupIndex {
            v: 1,
            groups: vec![active.clone(), left.clone()],
        };
        let put = |acct: &mut AccountState, g: &GroupEntry, d: &str, p: Payload| {
            acct.entries
                .insert((g.group_pk.clone(), d.to_string()), stored(p));
        };
        put(&mut acct, &active, "1", Payload::live(inner("keep"), 1));
        put(&mut acct, &active, "2", Payload::tombstone("dead", 1));
        put(&mut acct, &left, "3", Payload::live(inner("hidden"), 1));
        // Same identifier live in an active group (e.g. after a rotation)
        // must not be reported deleted.
        put(&mut acct, &left, "4", Payload::live(inner("keep"), 1));

        let sync = snapshot(&acct, &Keys::generate().public_key());
        assert_eq!(sync.events.len(), 1);
        assert_eq!(sync.event_groups.get("keep"), Some(&active.group_pk));
        assert_eq!(sync.deleted, vec!["dead".to_string(), "hidden".to_string()]);
    }
}
