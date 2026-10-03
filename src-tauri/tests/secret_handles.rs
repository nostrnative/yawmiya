//! Secret handles (`keyref:<pubkey>`) resolve to working signers through the
//! vendored Nostr core, for local keys and for NIP-46 bunkers.
//!
//! The resolver is process-global, so every test here shares one file-backed
//! store (no OS keychain is touched).

use std::sync::Arc;
use std::sync::atomic::{AtomicUsize, Ordering};

use nostr_connect::prelude::*;
use nostr_relay_builder::prelude::*;
use once_cell::sync::Lazy;
use tauri_template_lib::nostr::utils::get_client_with_signer;
use tauri_template_lib::nostr::{bunker, keys};
use tauri_template_lib::secrets::{self, SecretStore, account};

static STORE: Lazy<Arc<SecretStore>> = Lazy::new(|| {
    let dir = std::path::PathBuf::from(env!("CARGO_TARGET_TMPDIR"))
        .join(format!("secret-handles-{}", std::process::id()));
    secrets::install(SecretStore::file_only(dir))
});

#[derive(Debug, Clone, Default)]
struct AutoApprove {
    connects: Arc<AtomicUsize>,
}

impl NostrConnectSignerActions for AutoApprove {
    fn approve(&self, _public_key: &PublicKey, req: &NostrConnectRequest) -> bool {
        if matches!(req, NostrConnectRequest::Connect { .. }) {
            self.connects.fetch_add(1, Ordering::SeqCst);
        }
        true
    }
}

async fn start_relay() -> (LocalRelay, String) {
    let relay = LocalRelay::new(RelayBuilder::default());
    relay.run().await.expect("relay starts");
    let url = relay.url().await.to_string();
    (relay, url)
}

async fn signs_as(client: &nostr_sdk::Client, expected: &str) {
    let event = client
        .sign_event_builder(EventBuilder::text_note("signed through a handle"))
        .await
        .expect("sign");
    assert_eq!(event.pubkey.to_hex(), expected);
    event.verify().expect("valid signature");
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn local_key_handle_resolves_to_a_working_signer() {
    let store = Lazy::force(&STORE);
    let (_relay, url) = start_relay().await;
    let acct = account::generate_account(store).expect("generate");
    assert!(acct.signer_ref.starts_with("keyref:"));

    let client = get_client_with_signer(&acct.signer_ref, std::slice::from_ref(&url), None)
        .await
        .expect("client from handle");
    signs_as(&client, &acct.pubkey).await;
    client
        .send_event_builder(EventBuilder::text_note("published via handle"))
        .await
        .expect("publish");

    assert_eq!(
        keys::verify_nsec(&acct.signer_ref, None).await.unwrap(),
        acct.pubkey
    );
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn bunker_handles_resolve_to_a_working_remote_signer() {
    let store = Lazy::force(&STORE);
    let (_relay, url) = start_relay().await;
    let nc_keys = NostrConnectKeys {
        signer: Keys::generate(),
        user: Keys::generate(),
    };
    let user_pubkey = nc_keys.user.public_key().to_hex();
    // No one-time secret: the in-process signer would otherwise refuse the
    // reconnect below, whereas real signers remember approved client keys.
    let remote =
        NostrConnectRemoteSigner::new(nc_keys, [url.as_str()], None, None).expect("remote signer");
    let bunker_uri = remote.bunker_uri().to_string();
    let actions = AutoApprove::default();
    let serve_actions = actions.clone();
    tokio::spawn(async move {
        let _ = remote.serve(serve_actions).await;
    });

    // Login exactly as the UI does, then hand both secrets to the store.
    let client_nsec = keys::generate_new_nsec();
    let conn = keys::connect_bunker(&bunker_uri, Some(&client_nsec))
        .await
        .expect("bunker login");
    let acct = account::store_account(
        store,
        &conn.bunker_uri,
        Some(&conn.client_nsec),
        Some(&conn.user_pubkey),
    )
    .await
    .expect("store bunker account");
    let client_ref = acct.client_ref.clone().expect("client handle");
    assert_eq!(acct.pubkey, user_pubkey);

    // Handles map onto the session established at login: no new handshake.
    assert!(bunker::has_session(&acct.signer_ref, Some(&client_ref)).await);
    let client = get_client_with_signer(
        &acct.signer_ref,
        std::slice::from_ref(&url),
        Some(&client_ref),
    )
    .await
    .expect("client from handles");
    signs_as(&client, &user_pubkey).await;
    assert_eq!(actions.connects.load(Ordering::SeqCst), 1);

    // After a restart (no cached session) the handles alone reconnect.
    assert!(
        bunker::disconnect(&acct.signer_ref, Some(&client_ref))
            .await
            .unwrap()
    );
    let client = get_client_with_signer(
        &acct.signer_ref,
        std::slice::from_ref(&url),
        Some(&client_ref),
    )
    .await
    .expect("reconnect from handles");
    signs_as(&client, &user_pubkey).await;
    let encrypted = client
        .signer()
        .await
        .unwrap()
        .nip44_encrypt(
            &nostr_sdk::prelude::PublicKey::parse(&user_pubkey).unwrap(),
            "hi",
        )
        .await
        .expect("remote nip44 encrypt");
    assert!(!encrypted.is_empty());
    assert!(
        bunker::disconnect(&acct.signer_ref, Some(&client_ref))
            .await
            .unwrap()
    );
}

#[tokio::test]
async fn unknown_handles_fail_clearly_and_raw_keys_still_work() {
    let store = Lazy::force(&STORE);
    let missing = format!("keyref:{}", Keys::generate().public_key().to_hex());
    let err = get_client_with_signer(&missing, &[], None)
        .await
        .unwrap_err();
    assert!(err.contains("No stored secret"), "{err}");
    let err = keys::verify_nsec(&missing, None).await.unwrap_err();
    assert!(err.contains("No stored secret"), "{err}");

    // Accounts not migrated yet still hold raw keys; those keep working.
    let raw = keys::generate_new_nsec();
    let pk = Keys::parse(&raw).unwrap().public_key().to_hex();
    let client = get_client_with_signer(&raw, &[], None).await.unwrap();
    signs_as(&client, &pk).await;

    // Removing the account makes its handle unusable.
    let acct = account::store_account(store, &raw, None, None)
        .await
        .unwrap();
    store.delete_account(&acct.pubkey).unwrap();
    let err = get_client_with_signer(&acct.signer_ref, &[], None)
        .await
        .unwrap_err();
    assert!(err.contains("No stored secret"), "{err}");
}

/// Start an auto-approving in-process remote signer for `user`.
async fn serve_bunker(url: &str, user: Keys) -> String {
    let nc_keys = NostrConnectKeys {
        signer: Keys::generate(),
        user,
    };
    let remote = NostrConnectRemoteSigner::new(nc_keys, [url], None, None).expect("remote signer");
    let uri = remote.bunker_uri().to_string();
    tokio::spawn(async move {
        let _ = remote.serve(AutoApprove::default()).await;
    });
    uri
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn only_a_bunker_that_signs_for_the_account_is_stored() {
    let store = Lazy::force(&STORE);
    let (_relay, url) = start_relay().await;
    let victim = Keys::generate();
    let victim_pk = victim.public_key().to_hex();

    // The victim already uses a local key on this device.
    let victim_nsec = victim.secret_key().to_bech32().unwrap();
    account::store_account(store, &victim_nsec, None, None)
        .await
        .expect("victim account");

    // An attacker's bunker (signing for the attacker) claimed for the victim
    // is refused after the NIP-46 check, and nothing is overwritten.
    let attacker_uri = serve_bunker(&url, Keys::generate()).await;
    let client = keys::generate_new_nsec();
    let err = account::store_account(store, &attacker_uri, Some(&client), Some(&victim_pk))
        .await
        .unwrap_err();
    assert!(err.contains("signs for"), "{err}");
    assert!(err.contains("nothing was stored"), "{err}");
    let signer_handle = secrets::Handle::new(&victim_pk, secrets::Slot::Signer).unwrap();
    let client_handle = secrets::Handle::new(&victim_pk, secrets::Slot::Client).unwrap();
    assert_eq!(
        store.get(&signer_handle).unwrap().as_deref(),
        Some(victim_nsec.as_str())
    );
    assert_eq!(store.get(&client_handle).unwrap(), None);

    // A bunker that really signs for the account is accepted, even though
    // it switches the account from a local key to a remote signer.
    let own_uri = serve_bunker(&url, victim).await;
    let client = keys::generate_new_nsec();
    let acct = account::store_account(store, &own_uri, Some(&client), Some(&victim_pk))
        .await
        .expect("own bunker accepted");
    assert_eq!(acct.pubkey, victim_pk);
    assert_eq!(acct.signer_type, account::SignerType::Bunker);
    assert_eq!(
        store.get(&signer_handle).unwrap().as_deref(),
        Some(own_uri.as_str())
    );
    let client_ref = acct.client_ref.expect("client handle");
    let signer = get_client_with_signer(&acct.signer_ref, &[url], Some(&client_ref))
        .await
        .expect("client from verified bunker");
    signs_as(&signer, &victim_pk).await;
}
