//! Cross-device sync of private group calendars against an in-process relay.
//!
//! Each "device" is its own `GroupsManager` with its own data dir and its own
//! client, exactly like two app installs logged into the same account.

use std::sync::{Arc, Mutex};
use std::time::Duration;

use nostr_connect::prelude::*;
use nostr_relay_builder::prelude::*;
use nostr_sdk::Client;
use tauri_template_lib::groups::model::{APP_DATA_KIND, INDEX_D_TAG};
use tauri_template_lib::groups::share::InviteSummary;
use tauri_template_lib::groups::{GroupSummary, GroupSync, GroupsManager, InviteCheck};
use tauri_template_lib::nostr::keys;
use tauri_template_lib::nostr::models::CalendarEventRequest;
use tauri_template_lib::nostr::utils::get_client_with_signer;

async fn start_relay() -> (LocalRelay, String) {
    // The default limit (60 events/min per connection) throttles a bunker
    // answering dozens of decrypts; real relays vary, tests shouldn't.
    let relay = LocalRelay::new(RelayBuilder::default().rate_limit(RateLimit {
        max_reqs: 500,
        notes_per_minute: 10_000,
    }));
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
        titles_of(&self.sync().await)
    }

    async fn publish(&self, identifier: &str, title: &str) -> Event {
        self.publish_to(None, identifier, title).await.unwrap()
    }

    async fn publish_in(&self, group_pk: &str, identifier: &str, title: &str) -> Event {
        self.publish_to(Some(group_pk), identifier, title)
            .await
            .unwrap()
    }

    async fn publish_to(
        &self,
        group_pk: Option<&str>,
        identifier: &str,
        title: &str,
    ) -> Result<Event, String> {
        self.manager
            .publish_event(
                &self.client().await,
                self.dir.path(),
                event(identifier, title),
                group_pk.map(str::to_string),
            )
            .await
    }

    async fn create_group(&self, name: &str) -> GroupSummary {
        self.manager
            .create_group(&self.client().await, self.dir.path(), name)
            .await
            .unwrap()
    }

    async fn invite(&self, group_pk: &str, member: &str) -> GroupSummary {
        self.manager
            .invite_members(
                &self.client().await,
                self.dir.path(),
                group_pk,
                &[member.to_string()],
            )
            .await
            .unwrap()
    }

    async fn invites(&self) -> Vec<InviteSummary> {
        self.manager
            .list_invites(&self.client().await, self.dir.path())
            .await
            .unwrap()
    }

    async fn check_invites(&self) -> InviteCheck {
        self.manager
            .check_invites(&self.client().await, self.dir.path())
            .await
            .unwrap()
    }

    async fn accept(&self, invite_id: &str) -> GroupSummary {
        self.manager
            .accept_invite(&self.client().await, self.dir.path(), invite_id)
            .await
            .unwrap()
    }

    async fn remove(&self, group_pk: &str, member: &str) -> GroupSummary {
        self.manager
            .remove_member(&self.client().await, self.dir.path(), group_pk, member)
            .await
            .unwrap()
    }

    async fn groups(&self) -> Vec<GroupSummary> {
        self.manager
            .list_groups(&self.client().await, self.dir.path())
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

fn titles_of(sync: &GroupSync) -> Vec<String> {
    let mut titles: Vec<String> = sync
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

/// Signer round trips a remote signer served, by type.
#[derive(Debug, Default, Clone, Copy, PartialEq, Eq)]
struct SignerCalls {
    sign: usize,
    encrypt: usize,
    decrypt: usize,
}

impl SignerCalls {
    fn minus(self, before: SignerCalls) -> SignerCalls {
        SignerCalls {
            sign: self.sign - before.sign,
            encrypt: self.encrypt - before.encrypt,
            decrypt: self.decrypt - before.decrypt,
        }
    }
}

/// Auto-approves like a permissive bunker and counts every request.
#[derive(Debug, Clone, Default)]
struct CountingApprove(Arc<Mutex<SignerCalls>>);

impl CountingApprove {
    fn calls(&self) -> SignerCalls {
        *self.0.lock().unwrap()
    }
}

impl NostrConnectSignerActions for CountingApprove {
    fn approve(&self, _public_key: &PublicKey, req: &NostrConnectRequest) -> bool {
        let mut calls = self.0.lock().unwrap();
        match req {
            NostrConnectRequest::SignEvent(_) => calls.sign += 1,
            NostrConnectRequest::Nip44Encrypt { .. } | NostrConnectRequest::Nip04Encrypt { .. } => {
                calls.encrypt += 1
            }
            NostrConnectRequest::Nip44Decrypt { .. } | NostrConnectRequest::Nip04Decrypt { .. } => {
                calls.decrypt += 1
            }
            _ => {}
        }
        true
    }
}

/// Serve `user` as a NIP-46 bunker on `url`; returns its URI and counter.
fn spawn_bunker(user: &Keys, url: &str) -> (String, CountingApprove) {
    let remote = NostrConnectRemoteSigner::new(
        NostrConnectKeys {
            signer: Keys::generate(),
            user: user.clone(),
        },
        [url],
        None,
        None,
    )
    .expect("remote signer");
    let uri = remote.bunker_uri().to_string();
    let counter = CountingApprove::default();
    let actions = counter.clone();
    tokio::spawn(async move {
        let _ = remote.serve(actions).await;
    });
    (uri, counter)
}

fn group<'a>(groups: &'a [GroupSummary], group_pk: &str) -> Option<&'a GroupSummary> {
    groups.iter().find(|g| g.group_pk == group_pk)
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn shared_calendar_invite_accept_and_rotate_on_removal() {
    let (_relay, url) = start_relay().await;
    let nsec_x = keys::generate_new_nsec();
    let nsec_y = keys::generate_new_nsec();
    let x = Device::new(&nsec_x, None, &url);
    let y = Device::new(&nsec_y, None, &url);
    let x_pk = Keys::parse(&nsec_x).unwrap().public_key();
    let y_pk = Keys::parse(&nsec_y).unwrap().public_key();

    // X creates a named calendar next to their personal one.
    let team = x.create_group("Team").await;
    assert!(team.is_admin && !team.personal);
    x.publish_in(&team.group_pk, "x-1", "Planning").await;
    x.publish("x-private", "X private").await;
    let invited = x.invite(&team.group_pk, &y_pk.to_bech32().unwrap()).await;
    assert_eq!(invited.members.len(), 2);

    // Y sees a pending invite, but nothing of the calendar before accepting.
    assert!(y.titles().await.is_empty());
    let pending = y.invites().await;
    assert_eq!(pending.len(), 1);
    assert_eq!(pending[0].name, "Team");
    assert_eq!(pending[0].invited_by, x_pk.to_hex());
    let joined = y.accept(&pending[0].id).await;
    assert!(!joined.is_admin);
    assert!(y.invites().await.is_empty());
    assert_eq!(y.titles().await, vec!["Planning"], "never X's personal");

    // Y writes into the shared calendar; X sees it, authored by Y.
    let ys = y.publish_in(&team.group_pk, "y-1", "Y's slot").await;
    assert_eq!(ys.pubkey, y_pk);
    let synced = x.sync().await;
    assert_eq!(
        titles_of(&synced),
        vec!["Planning", "X private", "Y's slot"]
    );
    assert_eq!(synced.event_groups.get("y-1"), Some(&team.group_pk));

    // Any member may edit any entry: it stays in its group, re-signed.
    let edited = y.publish("x-1", "Planning (edited by Y)").await;
    assert_eq!(edited.pubkey, y_pk);
    assert_eq!(
        x.titles().await,
        vec!["Planning (edited by Y)", "X private", "Y's slot"]
    );

    // X removes Y: the calendar moves to a new key.
    let rotated = x.remove(&team.group_pk, &y_pk.to_hex()).await;
    assert_ne!(rotated.group_pk, team.group_pk);
    assert_eq!(rotated.epoch, 1);
    assert_eq!(rotated.members.len(), 1);
    x.publish_in(&rotated.group_pk, "x-2", "After").await;

    // Y can't read anything written after the rotation, and the old
    // calendar is closed and reported deleted on Y's side.
    let y_view = y.sync().await;
    assert!(
        titles_of(&y_view).is_empty(),
        "got {:?}",
        titles_of(&y_view)
    );
    for id in ["x-1", "y-1"] {
        assert!(y_view.deleted.contains(&id.to_string()));
    }
    assert!(
        y_view.rekey_pending.is_empty(),
        "removed: nothing to wait for"
    );
    assert!(group(&y.groups().await, &rotated.group_pk).is_none());
    assert!(group(&y.groups().await, &team.group_pk).is_none());
    assert!(y.invites().await.is_empty(), "no key share for Y");
    assert!(
        y.publish_to(Some(&team.group_pk), "y-2", "Too late")
            .await
            .is_err()
    );

    // X still reads everything, including Y's entries from before.
    let everything = vec!["After", "Planning (edited by Y)", "X private", "Y's slot"];
    assert_eq!(x.titles().await, everything);
    let x_groups = x.groups().await;
    assert!(
        group(&x_groups, &team.group_pk).is_none(),
        "old key retired"
    );
    assert!(group(&x_groups, &rotated.group_pk).is_some());

    // A fresh device of X rebuilds the same view from the relays alone.
    let x2 = Device::new(&nsec_x, None, &url);
    assert_eq!(x2.titles().await, everything);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn remaining_member_follows_a_rotation_without_reaccepting() {
    let (_relay, url) = start_relay().await;
    let [x, y, z] = [(); 3].map(|_| Device::new(&keys::generate_new_nsec(), None, &url));
    let pk = |d: &Device| Keys::parse(&d.signer).unwrap().public_key().to_hex();

    let team = x.create_group("Team").await;
    x.invite(&team.group_pk, &pk(&y)).await;
    x.invite(&team.group_pk, &pk(&z)).await;
    for d in [&y, &z] {
        d.sync().await;
        let invite = d.invites().await.remove(0);
        d.accept(&invite.id).await;
    }
    z.publish_in(&team.group_pk, "z-1", "Z before").await;

    let rotated = x.remove(&team.group_pk, &pk(&y)).await;
    x.publish_in(&rotated.group_pk, "x-1", "X after").await;

    // Z (local key) switches to the new key silently in the same fetch: no
    // invite to accept, no re-key banner.
    let z_view = z.sync().await;
    assert!(z_view.rekey_pending.is_empty());
    assert_eq!(titles_of(&z_view), vec!["X after", "Z before"]);
    assert!(z.invites().await.is_empty());
    let z_groups = z.groups().await;
    assert!(group(&z_groups, &rotated.group_pk).is_some());
    assert!(group(&z_groups, &team.group_pk).is_none());
    // Z keeps writing into the rotated calendar; Y sees none of it.
    z.publish_in(&rotated.group_pk, "z-2", "Z after").await;
    assert_eq!(x.titles().await, vec!["X after", "Z after", "Z before"]);
    assert!(y.titles().await.is_empty());
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn bunker_devices_share_a_calendar_with_bounded_signer_cost() {
    let (_relay, url) = start_relay().await;
    let x_keys = Keys::generate();
    let y_keys = Keys::generate();
    let (x_uri, x_calls) = spawn_bunker(&x_keys, &url);
    let (y_uri, y_calls) = spawn_bunker(&y_keys, &url);
    let x = Device::new(&x_uri, Some(keys::generate_new_nsec()), &url);
    let y = Device::new(&y_uri, Some(keys::generate_new_nsec()), &url);

    let before = x_calls.calls();
    let family = x.create_group("Family").await;
    let create = x_calls.calls().minus(before);

    x.publish_in(&family.group_pk, "dinner", "Dinner").await;
    let before = x_calls.calls();
    x.invite(&family.group_pk, &y_keys.public_key().to_hex())
        .await;
    let invite = x_calls.calls().minus(before);

    // A remote signer never unwraps during a sync; the explicit check does.
    let before = y_calls.calls();
    y.sync().await;
    assert_eq!(y_calls.calls().minus(before), SignerCalls::default());
    assert!(y.invites().await.is_empty());
    let before = y_calls.calls();
    let check = y.check_invites().await;
    let receive = y_calls.calls().minus(before);
    assert_eq!((check.scanned, check.remaining), (1, 0));
    let pending = check.invites;
    assert_eq!(pending.len(), 1);

    let before = y_calls.calls();
    y.accept(&pending[0].id).await;
    let accept = y_calls.calls().minus(before);
    assert_eq!(y.titles().await, vec!["Dinner"]);

    // Re-fetching never unwraps a processed invite again, not even after an
    // app restart (the processed set lives in the account file).
    let before = y_calls.calls();
    y.sync().await;
    let refetch = y_calls.calls().minus(before);
    let y = Device {
        manager: GroupsManager::new(),
        ..y
    };
    assert_eq!(y.titles().await, vec!["Dinner"]);
    let after_restart = y_calls.calls().minus(before);

    // And the writer's own self-wrap backup is never unwrapped by itself.
    let before = x_calls.calls();
    x.sync().await;
    let x_refetch = x_calls.calls().minus(before);

    eprintln!(
        "NIP-46 round trips: create={create:?} invite={invite:?} receive={receive:?} \
         accept={accept:?} refetch={refetch:?} restart={after_restart:?} \
         admin_refetch={x_refetch:?}"
    );
    let calls = |sign, encrypt, decrypt| SignerCalls {
        sign,
        encrypt,
        decrypt,
    };
    // meta sign + self-wrap (seal encrypt + sign) + index (encrypt + sign)
    assert_eq!(create, calls(3, 2, 0));
    // meta sign + one wrap (seal encrypt + sign)
    assert_eq!(invite, calls(2, 1, 0));
    // wrap + seal decrypt, once
    assert_eq!(receive, calls(0, 0, 2));
    // index encrypt + sign
    assert_eq!(accept, calls(1, 1, 0));
    assert_eq!(refetch, SignerCalls::default());
    assert_eq!(after_restart, SignerCalls::default());
    assert_eq!(x_refetch, SignerCalls::default());

    // The bunker member writes back; the admin reads it.
    y.publish_in(&family.group_pk, "lunch", "Lunch").await;
    assert_eq!(x.titles().await, vec!["Dinner", "Lunch"]);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn bunker_member_is_told_to_fetch_the_new_key_and_cannot_write_the_old() {
    let (_relay, url) = start_relay().await;
    let b_keys = Keys::generate();
    let (b_uri, _b_calls) = spawn_bunker(&b_keys, &url);
    let a = Device::new(&keys::generate_new_nsec(), None, &url);
    let b = Device::new(&b_uri, Some(keys::generate_new_nsec()), &url);
    let c = Device::new(&keys::generate_new_nsec(), None, &url);
    let c_pk = Keys::parse(&c.signer).unwrap().public_key();

    let team = a.create_group("Team").await;
    a.invite(&team.group_pk, &b_keys.public_key().to_hex())
        .await;
    a.invite(&team.group_pk, &c_pk.to_hex()).await;
    let b_invite = b.check_invites().await.invites.remove(0);
    b.accept(&b_invite.id).await;
    c.sync().await;
    let c_invite = c.invites().await.remove(0);
    c.accept(&c_invite.id).await;
    b.publish_in(&team.group_pk, "b-1", "B's slot").await;
    assert!(b.sync().await.rekey_pending.is_empty());

    // A removes C: B (remote signer, no automatic unwrapping) learns about
    // it from the closed meta and is told to fetch the new key.
    let rotated = a.remove(&team.group_pk, &c_pk.to_hex()).await;
    a.publish_in(&rotated.group_pk, "a-after", "After").await;
    let view = b.sync().await;
    assert_eq!(view.rekey_pending, vec![team.group_pk.clone()]);
    // Old entries stay listed (read-only) instead of vanishing.
    assert_eq!(titles_of(&view), vec!["B's slot"]);
    assert!(view.deleted.is_empty());

    // Nothing may be encrypted under the old key the removed member holds:
    // not into the old group, not as an edit of its entries.
    for attempt in [
        b.publish_to(Some(&team.group_pk), "b-2", "New").await,
        b.publish_to(None, "b-1", "Edited").await,
    ] {
        assert!(attempt.unwrap_err().contains("re-keyed"));
    }
    let delete = b
        .manager
        .delete_event(&b.client().await, b.dir.path(), "b-1")
        .await;
    assert!(delete.unwrap_err().contains("re-keyed"));

    // C (removed) is not told to wait for a key it will never get.
    assert!(c.sync().await.rekey_pending.is_empty());

    // The explicit check merges the rotation; the flag clears and B writes
    // into the new calendar (edits of old entries land there too).
    let check = b.check_invites().await;
    assert!(check.invites.is_empty(), "rotation merges silently");
    let view = b.sync().await;
    assert!(view.rekey_pending.is_empty());
    assert_eq!(titles_of(&view), vec!["After", "B's slot"]);
    b.publish_in(&rotated.group_pk, "b-2", "New").await;
    b.publish("b-1", "Edited").await;
    let synced = b.sync().await;
    assert_eq!(synced.event_groups.get("b-1"), Some(&rotated.group_pk));
    assert_eq!(a.titles().await, vec!["After", "Edited", "New"]);
    assert!(
        !c.titles().await.contains(&"New".to_string()),
        "removed member reads nothing new"
    );
}

/// Publish `n` NIP-17-style DMs (kind 14 rumors, gift-wrapped) to `to`.
async fn send_dms(url: &str, to: &PublicKey, n: usize) {
    let sender = Keys::generate();
    let poster = Client::new(sender.clone());
    poster.add_relay(url).await.unwrap();
    poster.connect().await;
    for i in 0..n {
        let rumor = EventBuilder::new(Kind::PrivateDirectMessage, format!("hi #{i}"))
            .tag(Tag::public_key(*to))
            .build(sender.public_key());
        let wrap = EventBuilder::gift_wrap(&sender, to, rumor, [])
            .await
            .unwrap();
        poster.send_event(&wrap).await.unwrap();
    }
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn bunker_member_with_many_dms_only_unwraps_in_explicit_batches() {
    let (_relay, url) = start_relay().await;
    let y_keys = Keys::generate();
    let (y_uri, y_calls) = spawn_bunker(&y_keys, &url);
    let x = Device::new(&keys::generate_new_nsec(), None, &url);
    let y = Device::new(&y_uri, Some(keys::generate_new_nsec()), &url);

    send_dms(&url, &y_keys.public_key(), 30).await;
    let team = x.create_group("Team").await;
    x.publish_in(&team.group_pk, "kickoff", "Kickoff").await;
    x.invite(&team.group_pk, &y_keys.public_key().to_hex())
        .await;

    // Calendar fetches never open gift wraps for a remote signer.
    let before = y_calls.calls();
    y.sync().await;
    y.sync().await;
    assert_eq!(y_calls.calls().minus(before), SignerCalls::default());
    assert!(y.invites().await.is_empty());

    // Explicit checks open at most 20 wraps (40 decrypts) per call until
    // all 31 wraps (30 DMs + 1 invite) are done; the invite is found.
    let mut per_call = Vec::new();
    let mut invite = None;
    loop {
        let before = y_calls.calls();
        let check = y.check_invites().await;
        let used = y_calls.calls().minus(before);
        assert!(check.scanned <= 20, "batch too large: {}", check.scanned);
        assert_eq!(used.decrypt, 2 * check.scanned);
        assert_eq!((used.sign, used.encrypt), (0, 0));
        per_call.push((check.scanned, check.remaining, used.decrypt));
        invite = invite.or_else(|| check.invites.first().cloned());
        if check.remaining == 0 {
            break;
        }
        assert!(per_call.len() < 5, "check never finishes: {per_call:?}");
    }
    eprintln!("check_group_invites (scanned, remaining, decrypts): {per_call:?}");
    assert_eq!(per_call, vec![(20, 11, 40), (11, 0, 22)]);
    let invite = invite.expect("the real invite is found");
    assert_eq!(invite.name, "Team");
    y.accept(&invite.id).await;
    assert_eq!(y.titles().await, vec!["Kickoff"]);

    // Nothing is ever unwrapped twice.
    let before = y_calls.calls();
    let again = y.check_invites().await;
    y.sync().await;
    assert_eq!((again.scanned, again.remaining), (0, 0));
    assert_eq!(y_calls.calls().minus(before), SignerCalls::default());
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn local_key_member_still_discovers_invites_automatically() {
    let (_relay, url) = start_relay().await;
    let nsec_y = keys::generate_new_nsec();
    let y_pk = Keys::parse(&nsec_y).unwrap().public_key();
    let x = Device::new(&keys::generate_new_nsec(), None, &url);
    let y = Device::new(&nsec_y, None, &url);

    send_dms(&url, &y_pk, 30).await;
    let team = x.create_group("Team").await;
    x.invite(&team.group_pk, &y_pk.to_hex()).await;

    // A plain calendar fetch scans everything for a local key.
    y.sync().await;
    let pending = y.invites().await;
    assert_eq!(pending.len(), 1);
    assert_eq!(pending[0].name, "Team");
    let check = y.check_invites().await;
    assert_eq!((check.scanned, check.remaining), (0, 0));
}
