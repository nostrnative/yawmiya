//! Discovery of key shares addressed to the user (design §5.5 step 2).
//!
//! `REQ {kinds:[1059], #p:[me], since: cursor - 2 days}` (NIP-59 backdates
//! wraps by up to two days). Every wrap costs two signer decrypts to open, and
//! the account may receive unrelated wraps (NIP-17 DMs), so each wrap id is
//! unwrapped at most once and remembered in the account file.
//!
//! Scanning policy (decided from the client's signer, never from the UI):
//! - local key: every sync scans all unprocessed wraps (decrypts are free);
//! - anything else (NIP-46 bunker / nostrconnect, ...): syncs never unwrap.
//!   The user triggers `check_group_invites`, which opens at most
//!   [`CHECK_BATCH`] of the newest unprocessed wraps per call and reports how
//!   many are left, so a DM-heavy account can't flood the remote signer.

use std::collections::HashMap;

use nostr_sdk::prelude::*;

use super::manager::{AccountState, FETCH_TIMEOUT};
use super::model::{GroupStatus, now_ms};
use super::share::{self, Disposition, KeyShare, PendingInvite};

/// NIP-59 randomises `created_at` up to this far into the past.
const WRAP_BACKDATE_SECS: u64 = 2 * 24 * 60 * 60;
/// How far back a device that never looked for invites starts.
const INITIAL_LOOKBACK_SECS: u64 = 90 * 24 * 60 * 60;
/// Give up on a wrap that failed to open this many times.
const MAX_UNWRAP_ATTEMPTS: u8 = 3;
/// Wraps opened per explicit check (2 signer decrypts each).
pub const CHECK_BATCH: usize = 20;
/// Bounds on what gift wrap spam can make us store per account.
pub const MAX_PENDING_INVITES: usize = 50;
pub const MAX_PROCESSED_WRAPS: usize = 5000;

/// What one scan did.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct ScanOutcome {
    /// Wraps this call tried to open.
    pub scanned: usize,
    /// Unprocessed wraps still waiting in the fetch window.
    pub remaining: usize,
}

/// Only a local key may unwrap automatically: decrypting is free there.
/// Fails closed: any other or unknown signer counts as remote.
pub async fn signer_is_local(client: &Client) -> bool {
    client
        .signer()
        .await
        .is_ok_and(|s| matches!(s.backend(), SignerBackend::Keys))
}

/// `since` for the next gift wrap fetch.
pub fn window_start(cursor: u64, now: u64) -> u64 {
    if cursor == 0 {
        now.saturating_sub(INITIAL_LOOKBACK_SECS)
    } else {
        cursor.saturating_sub(WRAP_BACKDATE_SECS)
    }
}

/// Wraps that still need unwrapping, newest first.
pub fn unprocessed(events: Vec<Event>, processed: &HashMap<String, u64>) -> Vec<Event> {
    let mut fresh: Vec<Event> = events
        .into_iter()
        .filter(|ev| ev.kind == Kind::GiftWrap && !processed.contains_key(&ev.id.to_hex()))
        .collect();
    fresh.sort_by(|a, b| b.created_at.cmp(&a.created_at).then(a.id.cmp(&b.id)));
    fresh.dedup_by_key(|ev| ev.id);
    fresh
}

/// Forget wraps relays can no longer return for a window starting at `since`.
pub fn prune(processed: &HashMap<String, u64>, since: u64) -> HashMap<String, u64> {
    processed
        .iter()
        .filter(|(_, created_at)| **created_at >= since)
        .map(|(id, created_at)| (id.clone(), *created_at))
        .collect()
}

/// Open unprocessed wraps addressed to `me`: all of them, or at most `limit`
/// (newest first). The cursor only advances once nothing is left, so a
/// limited scan never skips older wraps.
pub async fn scan(
    client: &Client,
    me: &PublicKey,
    acct: &mut AccountState,
    limit: Option<usize>,
) -> Result<ScanOutcome, String> {
    let started = Timestamp::now().as_secs();
    let since = window_start(acct.persisted.wrap_cursor, started);
    let filter = Filter::new()
        .kind(Kind::GiftWrap)
        .pubkey(*me)
        .since(Timestamp::from(since));
    let events = client
        .fetch_events(filter, FETCH_TIMEOUT)
        .await
        .map_err(|e| format!("Failed to fetch invites: {e}"))?;
    let fresh = unprocessed(
        events.into_iter().collect(),
        &acct.persisted.processed_wraps,
    );
    let total = fresh.len();
    let batch: Vec<Event> = fresh
        .into_iter()
        .take(limit.unwrap_or(usize::MAX))
        .collect();

    let mut settled = 0;
    let mut scanned = 0;
    if !batch.is_empty() {
        let signer = client.signer().await.map_err(|e| e.to_string())?;
        let remote = !matches!(signer.backend(), SignerBackend::Keys);
        for wrap in &batch {
            scanned += 1;
            match open_one(&signer, remote, me, acct, wrap).await {
                Opened::Settled => settled += 1,
                Opened::Retry => {}
                // Remote signer offline / timing out / refusing: don't burn
                // the rest of the batch (or the wrap's attempts) on it.
                Opened::SignerUnavailable => break,
            }
        }
    }
    let remaining = total - settled;
    if remaining == 0 {
        let p = &mut acct.persisted;
        p.wrap_cursor = started;
        p.processed_wraps = prune(&p.processed_wraps, window_start(started, started));
    }
    Ok(ScanOutcome { scanned, remaining })
}

enum Opened {
    /// Processed, or given up on after repeated permanent failures.
    Settled,
    /// Failed; try again on a later scan.
    Retry,
    /// The remote signer didn't answer; nothing is counted against the wrap.
    SignerUnavailable,
}

/// Unwrap and route one wrap. Only malformed wraps count towards
/// `MAX_UNWRAP_ATTEMPTS`: a remote signer that is offline or refuses must
/// never make us drop a legitimate invite for good. (With a local key a
/// signer error means undecryptable content, which is permanent.)
async fn open_one(
    signer: &std::sync::Arc<dyn NostrSigner>,
    remote: bool,
    me: &PublicKey,
    acct: &mut AccountState,
    wrap: &Event,
) -> Opened {
    let id = wrap.id.to_hex();
    match UnwrappedGift::from_gift_wrap(signer, wrap).await {
        Ok(gift) => {
            mark_processed(acct, wrap);
            handle_gift(acct, me, wrap, &gift);
            Opened::Settled
        }
        Err(nip59::Error::Signer(e)) if remote => {
            eprintln!("[groups] remote signer could not open gift wrap {id}: {e}");
            Opened::SignerUnavailable
        }
        Err(e) => {
            let p = &mut acct.persisted;
            let attempts = p.wrap_failures.get(&id).copied().unwrap_or(0) + 1;
            eprintln!("[groups] cannot open gift wrap {id} (attempt {attempts}): {e}");
            if attempts >= MAX_UNWRAP_ATTEMPTS {
                mark_processed(acct, wrap);
                Opened::Settled
            } else {
                p.wrap_failures.insert(id, attempts);
                Opened::Retry
            }
        }
    }
}

/// Remember wraps we published ourselves so they are never unwrapped.
pub fn remember_own_wraps(acct: &mut AccountState, wraps: &[Event]) {
    for wrap in wraps {
        mark_processed(acct, wrap);
    }
}

fn mark_processed(acct: &mut AccountState, wrap: &Event) {
    let id = wrap.id.to_hex();
    let p = &mut acct.persisted;
    p.wrap_failures.remove(&id);
    p.processed_wraps.insert(id, wrap.created_at.as_secs());
    if p.processed_wraps.len() > MAX_PROCESSED_WRAPS {
        p.processed_wraps = keep_newest_processed(&p.processed_wraps, MAX_PROCESSED_WRAPS);
    }
}

/// Keep the `cap` newest processed wrap ids (by wrap `created_at`, ties by
/// id so the result is deterministic). Forgetting an old id only risks
/// unwrapping that wrap once more; it never loses an invite.
pub fn keep_newest_processed(processed: &HashMap<String, u64>, cap: usize) -> HashMap<String, u64> {
    let mut all: Vec<(&String, &u64)> = processed.iter().collect();
    all.sort_by(|a, b| b.1.cmp(a.1).then(a.0.cmp(b.0)));
    all.into_iter()
        .take(cap)
        .map(|(id, at)| (id.clone(), *at))
        .collect()
}

/// Add an invite, evicting the oldest received ones beyond `cap`, so gift
/// wrap spam can't grow the account file without bound.
pub fn push_capped(
    pending: &[PendingInvite],
    invite: PendingInvite,
    cap: usize,
) -> Vec<PendingInvite> {
    let mut out: Vec<PendingInvite> = pending.to_vec();
    out.push(invite);
    out.sort_by(|a, b| b.received_at.cmp(&a.received_at).then(a.id.cmp(&b.id)));
    out.truncate(cap);
    out.sort_by(|a, b| a.received_at.cmp(&b.received_at).then(a.id.cmp(&b.id)));
    out
}

fn handle_gift(acct: &mut AccountState, me: &PublicKey, wrap: &Event, gift: &UnwrappedGift) {
    // Most wraps are unrelated (DMs): not an error.
    let Ok(share) = KeyShare::from_rumor(&gift.sender, &gift.rumor) else {
        return;
    };
    let p = &acct.persisted;
    let ctx = share::Context {
        me,
        index: &p.index,
        declined: &p.declined_groups,
        pending: &p.pending_invites,
    };
    let disposition = share::classify(&share, &ctx, |g| acct.admins(g));
    let now = now_ms();
    match disposition {
        Disposition::Ignore(_) => {}
        Disposition::MergeOwn => {
            let entry = share.to_entry(me, now);
            acct.upsert_group(entry);
        }
        Disposition::Rotate { prev } => {
            let index = acct.persisted.index.upsert(share.to_entry(me, now));
            let index = match index.find(&prev).cloned() {
                Some(old) if old.is_active() => {
                    index.upsert(old.with_status(GroupStatus::Rotated, now))
                }
                _ => index,
            };
            acct.set_index(index);
        }
        Disposition::Pending => {
            let pending = &mut acct.persisted.pending_invites;
            // The calendar was re-keyed before we answered: the new invite
            // supersedes the old one.
            if let Some(prev) = &share.prev_group_pk {
                pending.retain(|p| &p.share.group_pk != prev);
            }
            let invite = PendingInvite {
                id: wrap.id.to_hex(),
                share,
                // Local receive time: the rumor's timestamp is chosen by the
                // sender and must not decide what survives the cap.
                received_at: Timestamp::now().as_secs(),
            };
            *pending = push_capped(pending, invite, MAX_PENDING_INVITES);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn wrap_at(created_at: u64) -> Event {
        EventBuilder::new(Kind::GiftWrap, "x")
            .custom_created_at(Timestamp::from(created_at))
            .sign_with_keys(&Keys::generate())
            .unwrap()
    }

    #[test]
    fn processed_wraps_are_never_unwrapped_again() {
        let a = wrap_at(10);
        let b = wrap_at(5);
        let processed = HashMap::from([(a.id.to_hex(), 10)]);
        let fresh = unprocessed(vec![a.clone(), b.clone(), b.clone()], &processed);
        assert_eq!(fresh.len(), 1, "processed and duplicate wraps skipped");
        assert_eq!(fresh[0].id, b.id);
    }

    fn pending(id: &str, received_at: u64) -> PendingInvite {
        let admin = Keys::generate();
        let (entry, _) = crate::groups::model::GroupEntry::new_shared(&admin.public_key(), id, 1);
        PendingInvite {
            id: id.to_string(),
            share: KeyShare::for_entry(&entry, &admin.public_key(), None),
            received_at,
        }
    }

    #[test]
    fn pending_invites_are_capped_evicting_the_oldest() {
        let mut list: Vec<PendingInvite> = Vec::new();
        for i in 0..(MAX_PENDING_INVITES as u64 + 7) {
            list = push_capped(
                &list,
                pending(&format!("i{i}"), 100 + i),
                MAX_PENDING_INVITES,
            );
        }
        assert_eq!(list.len(), MAX_PENDING_INVITES);
        assert_eq!(list.first().unwrap().received_at, 107, "7 oldest evicted");
        assert_eq!(
            list.last().unwrap().id,
            format!("i{}", MAX_PENDING_INVITES + 6)
        );
        // A newcomer always lands, even when the list is full.
        let out = push_capped(&list, pending("new", 10_000), MAX_PENDING_INVITES);
        assert!(out.iter().any(|p| p.id == "new"));
        assert_eq!(out.len(), MAX_PENDING_INVITES);
    }

    #[test]
    fn processed_set_keeps_the_newest_ids() {
        let processed: HashMap<String, u64> = (0..12u64).map(|i| (format!("w{i}"), i)).collect();
        let kept = keep_newest_processed(&processed, 5);
        assert_eq!(kept.len(), 5);
        assert!((7..12).all(|i| kept.contains_key(&format!("w{i}"))));
        assert!(!kept.contains_key("w6"));
    }

    #[test]
    fn processed_set_stays_bounded_while_marking() {
        let mut acct = AccountState::default();
        for i in 0..(MAX_PROCESSED_WRAPS as u64 + 25) {
            mark_processed(&mut acct, &wrap_at(1_000 + i));
        }
        assert_eq!(acct.persisted.processed_wraps.len(), MAX_PROCESSED_WRAPS);
        assert!(
            acct.persisted
                .processed_wraps
                .values()
                .all(|at| *at >= 1_025)
        );
    }

    #[test]
    fn batches_start_with_the_newest_wraps() {
        let wraps = vec![wrap_at(5), wrap_at(30), wrap_at(10)];
        let order: Vec<u64> = unprocessed(wraps, &HashMap::new())
            .iter()
            .map(|w| w.created_at.as_secs())
            .collect();
        assert_eq!(order, vec![30, 10, 5]);
    }

    #[test]
    fn non_wrap_events_are_ignored() {
        let note = EventBuilder::text_note("hi")
            .sign_with_keys(&Keys::generate())
            .unwrap();
        assert!(unprocessed(vec![note], &HashMap::new()).is_empty());
    }

    #[test]
    fn window_backs_off_for_nip59_backdating() {
        let now = 1_000_000_000;
        assert_eq!(window_start(0, now), now - INITIAL_LOOKBACK_SECS);
        assert_eq!(window_start(now, now + 60), now - WRAP_BACKDATE_SECS);
    }

    #[test]
    fn prune_keeps_only_wraps_inside_the_window() {
        let processed = HashMap::from([("old".to_string(), 10), ("new".to_string(), 100)]);
        let kept = prune(&processed, 50);
        assert!(kept.contains_key("new") && !kept.contains_key("old"));
    }
}
