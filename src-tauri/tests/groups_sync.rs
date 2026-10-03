//! Cross-device sync of private group calendars against an in-process relay.
//!
//! Each "device" is its own `GroupsManager` with its own data dir and its own
//! client, exactly like two app installs logged into the same account.

use std::time::Duration;

use nostr_connect::prelude::*;
use nostr_relay_builder::prelude::*;
use nostr_sdk::Client;
use tauri_template_lib::groups::model::{APP_DATA_KIND, INDEX_D_TAG};
use tauri_template_lib::groups::{GroupSync, GroupsManager};
use tauri_template_lib::nostr::keys;
use tauri_template_lib::nostr::models::CalendarEventRequest;
use tauri_template_lib::nostr::utils::get_client_with_signer;

async fn start_relay() -> (LocalRelay, String) {
    let relay = LocalRelay::new(RelayBuilder::default());
    relay.run().await.expect("relay starts");
    let url = relay.url().await.to_string();
    (relay, url)
}

struct Device {
    manager: GroupsManager,
    dir: tempfile::TempDir,
    signer: String,
    client_nsec: Option<String>,
    relay: String,
}

impl Device {
    fn new(signer: &str, client_nsec: Option<String>, relay: &str) -> Self {
        Self {
            manager: GroupsManager::new(),
            dir: tempfile::tempdir().unwrap(),
            signer: signer.to_string(),
            client_nsec,
            relay: relay.to_string(),
        }
    }

    async fn client(&self) -> Client {
        get_client_with_signer(
            &self.signer,
            std::slice::from_ref(&self.relay),
            self.client_nsec.as_deref(),
        )
        .await
        .unwrap()
    }

    async fn sync(&self) -> GroupSync {
        self.manager
            .fetch_events(&self.client().await, self.dir.path())
            .await
            .unwrap()
    }

    async fn titles(&self) -> Vec<String> {
        let mut titles: Vec<String> = self
            .sync()
            .await
            .events
            .iter()
            .filter_map(|e| {
                e.tags
                    .iter()
                    .find(|t| t.as_slice().first().map(String::as_str) == Some("title"))
                    .and_then(|t| t.as_slice().get(1).cloned())
            })
            .collect();
        titles.sort();
        titles
    }

    async fn publish(&self, identifier: &str, title: &str) -> Event {
        self.manager
            .publish_event(
                &self.client().await,
                self.dir.path(),
                event(identifier, title),
            )
            .await
            .unwrap()
    }

    async fn delete(&self, identifier: &str) {
        self.manager
            .delete_event(&self.client().await, self.dir.path(), identifier)
            .await
            .unwrap()
    }
}

fn event(identifier: &str, title: &str) -> CalendarEventRequest {
    CalendarEventRequest {
        title: title.to_string(),
        description: Some("top secret agenda".to_string()),
        start: 1_900_000_000,
        end: Some(1_900_003_600),
        location: Some("Headquarters Zurich".to_string()),
        is_all_day: false,
        identifier: identifier.to_string(),
        reminder_minutes: None,
        old_event_id: None,
        calendar_id: None,
        color: None,
        p_tags: None,
        is_private: None,
        parent: None,
        freq: None,
        until: None,
        use_different_timestamp: None,
        start_tzid: None,
        end_tzid: None,
        start_date: None,
        end_date: None,
    }
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn event_created_on_one_device_appears_on_another() {
    let (_relay, url) = start_relay().await;
    let nsec = keys::generate_new_nsec();
    let phone = Device::new(&nsec, None, &url);
    let laptop = Device::new(&nsec, None, &url);

    let inner = phone.publish("ev-1", "Dentist").await;
    assert_eq!(inner.kind, Kind::from(31923));

    // A fresh device with nothing on disk finds the group through the index.
    assert_eq!(laptop.titles().await, vec!["Dentist"]);

    // Edits replace in place on every device.
    laptop.publish("ev-1", "Dentist (moved)").await;
    assert_eq!(phone.titles().await, vec!["Dentist (moved)"]);

    // Deletes propagate, and are reported explicitly so a UI never has to
    // guess a deletion from an event missing in a partial relay response.
    phone.delete("ev-1").await;
    let synced = laptop.sync().await;
    assert!(synced.events.is_empty());
    assert_eq!(synced.deleted, vec!["ev-1".to_string()]);
    assert!(phone.titles().await.is_empty());

    // Re-creating a deleted identifier brings it back everywhere.
    laptop.publish("ev-1", "Dentist again").await;
    let synced = phone.sync().await;
    assert!(synced.deleted.is_empty());
    assert_eq!(phone.titles().await, vec!["Dentist again"]);
    laptop.delete("ev-1").await;

    // Both devices converged on a single personal group.
    let index = laptop.dir.path().join("groups");
    assert_eq!(std::fs::read_dir(&index).unwrap().count(), 1);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn devices_that_both_create_a_group_offline_still_converge() {
    let (_relay, url) = start_relay().await;
    let (_offline_relay, offline_url) = start_relay().await;
    let nsec = keys::generate_new_nsec();

    // Race: A creates its personal group while it can only reach a relay B
    // never reads, so neither device sees the other's index.
    let a_offline = Device::new(&nsec, None, &offline_url);
    let b = Device::new(&nsec, None, &url);
    a_offline.publish("from-a", "A offline").await;
    b.publish("from-b", "B's event").await;

    // A reconnects to the shared relay with its on-disk state intact.
    let a = Device {
        relay: url.clone(),
        ..a_offline
    };
    // A merges B's index into its own (and republishes the union). Its
    // offline entry is still in its local view but only on the other relay.
    assert_eq!(a.titles().await, vec!["A offline", "B's event"]);

    // New entries from A land in a group B now knows about.
    a.publish("from-a-2", "A online").await;
    assert_eq!(b.titles().await, vec!["A online", "B's event"]);

    // Both devices hold the same two groups and agree on the personal one.
    let read = |d: &Device| {
        let path = std::fs::read_dir(d.dir.path().join("groups"))
            .unwrap()
            .next()
            .unwrap()
            .unwrap()
            .path();
        let v: serde_json::Value =
            serde_json::from_str(&std::fs::read_to_string(path).unwrap()).unwrap();
        v["index"]["groups"].clone()
    };
    assert_eq!(read(&a).as_array().unwrap().len(), 2);
    assert_eq!(read(&a), read(&b));
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn relays_only_see_opaque_ciphertext() {
    let (_relay, url) = start_relay().await;
    let nsec = keys::generate_new_nsec();
    let device = Device::new(&nsec, None, &url);
    device.publish("secret-id", "Therapy").await;

    let observer = Client::new(Keys::generate());
    observer.add_relay(&url).await.unwrap();
    observer.connect().await;
    let events = observer
        .fetch_events(
            Filter::new().kind(Kind::from(APP_DATA_KIND)),
            Duration::from_secs(5),
        )
        .await
        .unwrap();
    assert_eq!(events.len(), 2, "one index + one group event");
    let user = Keys::parse(&nsec).unwrap().public_key();
    for ev in events.iter() {
        let json = ev.as_json();
        for leak in [
            "Therapy",
            "secret-id",
            "top secret",
            "Headquarters",
            "1900000000",
        ] {
            assert!(!json.contains(leak), "{leak} leaked in {json}");
        }
        if ev.pubkey == user {
            assert_eq!(ev.tags.identifier(), Some(INDEX_D_TAG));
        } else {
            assert_eq!(ev.tags.len(), 1, "group events carry only the d tag");
        }
    }
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn remote_signer_device_reads_and_writes_the_same_calendar() {
    let (_relay, url) = start_relay().await;
    let user = Keys::generate();
    let nsec = user.secret_key().to_bech32().unwrap();

    let remote = NostrConnectRemoteSigner::new(
        NostrConnectKeys {
            signer: Keys::generate(),
            user: user.clone(),
        },
        [url.as_str()],
        None,
        None,
    )
    .expect("remote signer");
    let bunker_uri = remote.bunker_uri().to_string();
    tokio::spawn(async move {
        let _ = remote.serve(AutoApprove).await;
    });

    let laptop = Device::new(&nsec, None, &url);
    let phone = Device::new(&bunker_uri, Some(keys::generate_new_nsec()), &url);

    laptop.publish("ev-1", "Standup").await;
    assert_eq!(phone.titles().await, vec!["Standup"]);

    phone.publish("ev-2", "Lunch").await;
    assert_eq!(laptop.titles().await, vec!["Lunch", "Standup"]);

    phone.delete("ev-1").await;
    assert_eq!(laptop.titles().await, vec!["Lunch"]);
}

#[derive(Debug, Clone)]
struct AutoApprove;

impl NostrConnectSignerActions for AutoApprove {
    fn approve(&self, _public_key: &PublicKey, _req: &NostrConnectRequest) -> bool {
        true
    }
}
