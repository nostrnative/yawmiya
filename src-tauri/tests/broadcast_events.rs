//! `broadcast_account_events` copies an account's signed calendar events from
//! the relays that hold them to the other relays of its list, unchanged.

use std::collections::BTreeSet;
use std::time::Duration;

use nostr_relay_builder::prelude::*;
use nostr_sdk::Client;
use tauri_template_lib::nostr::{broadcast_account_events, latest_broadcast_events};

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
    assert_eq!(summary.relays.len(), 2);
    for result in &summary.relays {
        assert_eq!((result.accepted, result.failed), (3, 0), "{result:?}");
    }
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
    let by_relay: Vec<_> = summary
        .relays
        .iter()
        .map(|r| (r.relay.as_str(), r.accepted, r.failed))
        .collect();
    assert_eq!(by_relay, [(relay_a.as_str(), 1, 0), (dead.as_str(), 0, 1)]);
}
