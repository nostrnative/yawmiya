//! Discovery of key shares addressed to the user (design §5.5 step 2).
//!
//! `REQ {kinds:[1059], #p:[me], since: cursor - 2 days}` (NIP-59 backdates
//! wraps by up to two days). Every wrap costs two signer decrypts to open, and
//! the account may receive unrelated wraps (NIP-17 DMs), so each wrap id is
//! unwrapped at most once and remembered in the account file.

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

/// `since` for the next gift wrap fetch.
pub fn window_start(cursor: u64, now: u64) -> u64 {
    if cursor == 0 {
        now.saturating_sub(INITIAL_LOOKBACK_SECS)
    } else {
        cursor.saturating_sub(WRAP_BACKDATE_SECS)
    }
}

/// Wraps that still need unwrapping, oldest first.
pub fn unprocessed(events: Vec<Event>, processed: &HashMap<String, u64>) -> Vec<Event> {
    let mut fresh: Vec<Event> = events
        .into_iter()
        .filter(|ev| ev.kind == Kind::GiftWrap && !processed.contains_key(&ev.id.to_hex()))
        .collect();
    fresh.sort_by_key(|ev| ev.created_at);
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

pub async fn sync_invites(
    client: &Client,
    me: &PublicKey,
    acct: &mut AccountState,
) -> Result<(), String> {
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

    let mut complete = true;
    if !fresh.is_empty() {
        let signer = client.signer().await.map_err(|e| e.to_string())?;
        for wrap in fresh {
            let id = wrap.id.to_hex();
            match UnwrappedGift::from_gift_wrap(&signer, &wrap).await {
                Ok(gift) => {
                    mark_processed(acct, &wrap);
                    handle_gift(acct, me, &wrap, &gift);
                }
                Err(e) => {
                    let p = &mut acct.persisted;
                    let attempts = p.wrap_failures.get(&id).copied().unwrap_or(0) + 1;
                    eprintln!("[groups] cannot open gift wrap {id} (attempt {attempts}): {e}");
                    if attempts >= MAX_UNWRAP_ATTEMPTS {
                        mark_processed(acct, &wrap);
                    } else {
                        p.wrap_failures.insert(id, attempts);
                        complete = false;
                    }
                }
            }
        }
    }
    if complete {
        let p = &mut acct.persisted;
        p.wrap_cursor = started;
        p.processed_wraps = prune(&p.processed_wraps, window_start(started, started));
    }
    Ok(())
}

/// Remember wraps we published ourselves so they are never unwrapped.
pub fn remember_own_wraps(acct: &mut AccountState, wraps: &[Event]) {
    for wrap in wraps {
        mark_processed(acct, wrap);
    }
}

fn mark_processed(acct: &mut AccountState, wrap: &Event) {
    let id = wrap.id.to_hex();
    acct.persisted.wrap_failures.remove(&id);
    acct.persisted
        .processed_wraps
        .insert(id, wrap.created_at.as_secs());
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
            pending.push(PendingInvite {
                id: wrap.id.to_hex(),
                share,
                received_at: gift.rumor.created_at.as_secs(),
            });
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
