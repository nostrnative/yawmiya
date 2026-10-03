//! Sync engine for group-key private calendars.
//!
//! Startup / refresh (see design §5.5):
//! 1. fetch the user's self-encrypted index (kind 30078, `d` = INDEX_D_TAG),
//!    decrypt it with the signer only if it changed, merge with the local copy
//!    and republish if the relay copy is missing anything;
//! 2. fetch every active group's events by group pubkey, decrypt and verify
//!    them locally (no signer), keep the newest version per address.
//!
//! All relay traffic goes through the account's normal client, so any device
//! that can see the account relays sees the same calendar.

use std::cmp::max;
use std::collections::HashMap;
use std::path::Path;
use std::sync::Arc;
use std::time::Duration;

use nostr_sdk::prelude::*;
use tokio::sync::Mutex;

use super::crypto;
use super::inner;
use super::model::{APP_DATA_KIND, GroupEntry, GroupIndex, INDEX_D_TAG, Payload, now_ms};
use super::store::{self, PersistedAccount};
use crate::nostr::models::CalendarEventRequest;
use crate::nostr::utils::{describe_send_error, describe_signer_call_error};

const FETCH_TIMEOUT: Duration = Duration::from_secs(10);
/// Re-read this much history on incremental syncs to absorb clock skew and
/// relays that are slow to index.
const SINCE_SLACK_SECS: u64 = 600;

struct Stored {
    created_at: Timestamp,
    id: EventId,
    payload: Payload,
}

impl Stored {
    /// NIP-01 addressable ordering: newest wins, lowest id breaks ties.
    fn is_superseded_by(&self, created_at: Timestamp, id: &EventId) -> bool {
        created_at > self.created_at || (created_at == self.created_at && *id < self.id)
    }
}

#[derive(Default)]
struct AccountState {
    persisted: PersistedAccount,
    /// (group_pk, d) → newest known version.
    entries: HashMap<(String, String), Stored>,
    /// group_pk → time of the last completed fetch.
    synced_until: HashMap<String, Timestamp>,
}

/// Result of a sync: live events plus identifiers known to be deleted.
///
/// Deletions are explicit (from tombstones) so callers never have to infer
/// them from an event missing in a possibly partial relay response.
#[derive(serde::Serialize, Debug)]
pub struct GroupSync {
    pub events: Vec<Event>,
    pub deleted: Vec<String>,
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

    async fn account(&self, dir: &Path, me: &PublicKey) -> Arc<Mutex<AccountState>> {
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

    /// Sync the index and all groups, then return every live calendar event
    /// and every identifier known to be deleted.
    pub async fn fetch_events(&self, client: &Client, dir: &Path) -> Result<GroupSync, String> {
        let me = client.public_key().await.map_err(|e| e.to_string())?;
        let account = self.account(dir, &me).await;
        let mut acct = account.lock().await;
        sync_index(client, &me, &mut acct, dir).await?;
        sync_entries(client, &mut acct).await?;
        Ok(snapshot(&acct))
    }

    /// Create or replace a calendar event. An existing entry stays in its
    /// group; a new one goes to the personal group (created on first use).
    pub async fn publish_event(
        &self,
        client: &Client,
        dir: &Path,
        req: CalendarEventRequest,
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
        let group = match locate(&acct, &req.identifier) {
            Some(g) => g,
            None => ensure_personal(client, &me, &mut acct, dir).await?,
        };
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
        let group = match locate(&acct, identifier) {
            Some(g) => g,
            None => {
                sync_index(client, &me, &mut acct, dir).await?;
                sync_entries(client, &mut acct).await?;
                locate(&acct, identifier).ok_or("Event not found")?
            }
        };
        let keys = group.keys()?;
        let d = crypto::d_tag(&keys, identifier);
        let tombstone = Payload::tombstone(identifier, now_ms());
        write_entry(client, &mut acct, &keys, d, tombstone).await
    }
}

/// The active group that currently holds a live entry for `identifier`.
fn locate(acct: &AccountState, identifier: &str) -> Option<GroupEntry> {
    acct.persisted.index.active().find_map(|g| {
        let keys = g.keys().ok()?;
        let key = (g.group_pk.clone(), crypto::d_tag(&keys, identifier));
        acct.entries
            .get(&key)
            .filter(|s| !s.payload.deleted)
            .map(|_| g.clone())
    })
}

fn snapshot(acct: &AccountState) -> GroupSync {
    let (deleted, live): (Vec<&Stored>, Vec<&Stored>) =
        acct.entries.values().partition(|s| s.payload.deleted);
    GroupSync {
        events: live
            .iter()
            .filter_map(|s| s.payload.inner.clone())
            .collect(),
        deleted: deleted
            .iter()
            .filter_map(|s| s.payload.identifier.clone())
            .collect(),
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
    let p = &mut acct.persisted;
    p.index = p.index.merge(&GroupIndex {
        groups: vec![entry.clone()],
        ..GroupIndex::default()
    });
    p.dirty = true;
    // Persist before publishing so a failed publish never loses the secret.
    store::save(dir, me, p)?;
    publish_index(client, me, p).await?;
    store::save(dir, me, p)?;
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
    if p.dirty {
        publish_index(client, me, p).await?;
    }
    store::save(dir, me, p)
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

async fn sync_entries(client: &Client, acct: &mut AccountState) -> Result<(), String> {
    let groups: Vec<GroupEntry> = acct.persisted.index.active().cloned().collect();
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
    for filter in filters {
        let events = client
            .fetch_events(filter, FETCH_TIMEOUT)
            .await
            .map_err(|e| format!("Failed to fetch group events: {e}"))?;
        for ev in events {
            ingest(acct, &groups, ev);
        }
    }
    for g in &groups {
        acct.synced_until.insert(g.group_pk.clone(), started);
    }
    Ok(())
}

fn ingest(acct: &mut AccountState, groups: &[GroupEntry], ev: Event) {
    let author = ev.pubkey.to_hex();
    let Some(group) = groups.iter().find(|g| g.group_pk == author) else {
        return;
    };
    let Ok(keys) = group.keys() else { return };
    match crypto::open(group, &keys, &ev) {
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

async fn send(client: &Client, event: &Event, what: &str) -> Result<(), String> {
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
