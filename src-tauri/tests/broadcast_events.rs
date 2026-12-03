//! `broadcast_account_events` copies an account's signed calendar events from
//! the relays that hold them to the other relays of its list, unchanged.

use std::collections::BTreeSet;
use std::time::Duration;

use nostr_relay_builder::prelude::*;
use nostr_sdk::Client;
use tauri_template_lib::nostr::{
    RelayBroadcastResult, broadcast_account_events, latest_broadcast_events,
};

async fn start_relay() -> (LocalRelay, String) {
    let relay = LocalRelay::new(RelayBuilder::default());
    relay.run().await.expect("relay starts");
    let url = relay.url().await.to_string();
    (relay, url)
}

async fn store(relay: &str, events: &[&Event]) {
    let client = Client::default();
    client.add_relay(relay).await.unwrap();
    client.connect().await;
    for event in events {
        client.send_event(event).await.expect("relay accepts event");
    }
    client.shutdown().await;
}

async fn stored(relay: &str) -> BTreeSet<(EventId, String)> {
    let client = Client::default();
    client.add_relay(relay).await.unwrap();
    client.connect().await;
    let events = client
        .fetch_events(Filter::new(), Duration::from_secs(5))
        .await
        .unwrap();
    client.shutdown().await;
    events
        .into_iter()
        .map(|e| (e.id, e.sig.to_string()))
        .collect()
}

fn calendar_event(keys: &Keys, d: &str, title: &str, at: u64) -> Event {
    EventBuilder::new(Kind::from(31923), "")
        .tags([Tag::identifier(d), Tag::custom(TagKind::Title, [title])])
        .custom_created_at(Timestamp::from(at))
        .sign_with_keys(keys)
        .unwrap()
}

/// Per relay: (relay, already_had, sent, accepted, failed, check_failed).
fn counts(relays: &[RelayBroadcastResult]) -> Vec<(&str, usize, usize, usize, usize, bool)> {
    relays
        .iter()
        .map(|r| {
            (
                r.relay.as_str(),
                r.already_had,
                r.sent,
                r.accepted,
                r.failed,
                r.check_failed,
            )
        })
        .collect()
}

fn ids(events: &[Event]) -> BTreeSet<(EventId, String)> {
    events.iter().map(|e| (e.id, e.sig.to_string())).collect()
}

#[test]
fn latest_broadcast_events_keeps_newest_version_and_honours_deletions() {
    let keys = Keys::generate();
    let other = Keys::generate();
    let old = calendar_event(&keys, "a", "old", 1_000);
    let new = calendar_event(&keys, "a", "new", 2_000);
    let gone = calendar_event(&keys, "b", "gone", 1_000);
    let deletion = EventBuilder::delete(EventDeletionRequest::new().id(gone.id))
        .custom_created_at(Timestamp::from(3_000))
        .sign_with_keys(&keys)
        .unwrap();
    let note = EventBuilder::text_note("not a calendar event")
        .sign_with_keys(&keys)
        .unwrap();
    let foreign = calendar_event(&other, "a", "someone else", 5_000);

    let kept = latest_broadcast_events(
        &keys.public_key(),
        [new.clone(), old, gone, deletion.clone(), note, foreign],
    );

    assert_eq!(ids(&kept), ids(&[new, deletion]));
}

#[tokio::test]
async fn broadcast_copies_signed_events_unchanged_to_target_relays() {
    let keys = Keys::generate();
    let (_relay_a, relay_a) = start_relay().await;
    let (_relay_b, relay_b) = start_relay().await;
    let (_relay_c, relay_c) = start_relay().await;

    // Relay A only saw the first version of "a"; relay B already holds the
    // newer one. A stale copy must not be broadcast next to it.
    let old = calendar_event(&keys, "a", "old", 1_000);
    let new = calendar_event(&keys, "a", "new", 2_000);
    let other = calendar_event(&keys, "c", "other", 1_500);
    let rsvp = EventBuilder::new(Kind::from(31925), "")
        .tags([Tag::identifier("rsvp-1")])
        .sign_with_keys(&keys)
        .unwrap();
    store(&relay_a, &[&old, &other, &rsvp]).await;
    store(&relay_b, &[&new]).await;

    let summary = broadcast_account_events(
        keys.public_key().to_hex(),
        vec![relay_a.clone(), relay_b.clone()],
        vec![relay_b.clone(), relay_c.clone()],
    )
    .await
    .unwrap();

    assert_eq!(summary.events_found, 3);
    assert_eq!(
        counts(&summary.relays),
        [
            (relay_b.as_str(), 1, 2, 2, 0, false),
            (relay_c.as_str(), 0, 3, 3, 0, false)
        ]
    );
    let expected = ids(&[new, other, rsvp]);
    assert_eq!(stored(&relay_c).await, expected);
    assert_eq!(stored(&relay_b).await, expected);
}

#[tokio::test]
async fn broadcast_reports_unreachable_relays_as_failed() {
    let keys = Keys::generate();
    let (_relay_a, relay_a) = start_relay().await;
    let event = calendar_event(&keys, "a", "only", 1_000);
    store(&relay_a, &[&event]).await;
    let dead = "ws://127.0.0.1:1".to_string();

    let summary = broadcast_account_events(
        keys.public_key().to_hex(),
        vec![relay_a.clone()],
        vec![relay_a.clone(), dead.clone()],
    )
    .await
    .unwrap();

    assert_eq!(summary.events_found, 1);
    assert_eq!(
        counts(&summary.relays),
        [
            (relay_a.as_str(), 1, 0, 0, 0, false),
            (dead.as_str(), 0, 1, 0, 1, true)
        ]
    );
}

#[tokio::test]
async fn broadcast_sends_each_relay_only_the_events_it_is_missing() {
    let keys = Keys::generate();
    let (_relay_a, relay_a) = start_relay().await;
    let (_relay_b, relay_b) = start_relay().await;
    let (_relay_c, relay_c) = start_relay().await;

    let old = calendar_event(&keys, "a", "old", 1_000);
    let new = calendar_event(&keys, "a", "new", 2_000);
    let other = calendar_event(&keys, "c", "other", 1_500);
    let relay_list = |at: u64, relay: &str| {
        EventBuilder::new(Kind::RelayList, "")
            .tags([Tag::custom(
                TagKind::single_letter(Alphabet::R, false),
                [relay],
            )])
            .custom_created_at(Timestamp::from(at))
            .sign_with_keys(&keys)
            .unwrap()
    };
    let list = relay_list(3_000, "wss://old.example");
    let newer_list = relay_list(4_000, "wss://new.example");
    store(&relay_a, &[&new, &other, &list]).await;
    // Relay B holds an older version of "a" (so it lacks the newer one),
    // "other" itself, and a relay list newer than the one being broadcast.
    store(&relay_b, &[&old, &other, &newer_list]).await;

    let run = || {
        broadcast_account_events(
            keys.public_key().to_hex(),
            vec![relay_a.clone()],
            vec![relay_b.clone(), relay_c.clone()],
        )
    };
    let summary = run().await.unwrap();

    assert_eq!(summary.events_found, 3);
    assert_eq!(
        counts(&summary.relays),
        [
            (relay_b.as_str(), 2, 1, 1, 0, false),
            (relay_c.as_str(), 0, 3, 3, 0, false)
        ]
    );
    assert_eq!(
        stored(&relay_b).await,
        ids(&[new.clone(), other.clone(), newer_list])
    );
    assert_eq!(stored(&relay_c).await, ids(&[new, other, list]));

    let again = run().await.unwrap();
    assert_eq!(
        counts(&again.relays),
        [
            (relay_b.as_str(), 3, 0, 0, 0, false),
            (relay_c.as_str(), 3, 0, 0, 0, false)
        ]
    );
}
