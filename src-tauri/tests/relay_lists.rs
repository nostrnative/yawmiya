//! `fetch_relay_lists` against an in-process relay: the account's relay
//! lists are returned and the listed relays that refuse connections are
//! reported as unreachable.

use nostr_relay_builder::prelude::*;
use nostr_sdk::Client;
use tauri_template_lib::nostr::fetch_relay_lists;

/// Nothing listens on port 1, so connecting is refused at once.
const DEAD_RELAY: &str = "ws://127.0.0.1:1";

#[tokio::test]
async fn reports_listed_relays_that_refuse_connections() {
    let relay = LocalRelay::new(RelayBuilder::default());
    relay.run().await.expect("relay starts");
    let live = relay.url().await.to_string();

    let keys = Keys::generate();
    let relay_list = EventBuilder::relay_list([
        (RelayUrl::parse(&live).unwrap(), None),
        (
            RelayUrl::parse(DEAD_RELAY).unwrap(),
            Some(RelayMetadata::Write),
        ),
    ])
    .sign_with_keys(&keys)
    .unwrap();
    let client = Client::default();
    client.add_relay(&live).await.unwrap();
    client.connect().await;
    client.send_event(&relay_list).await.unwrap();
    client.shutdown().await;

    let lists = fetch_relay_lists(keys.public_key().to_hex(), vec![live.clone()])
        .await
        .unwrap();

    let trimmed = |urls: &[String]| -> Vec<String> {
        urls.iter()
            .map(|url| url.trim_end_matches('/').to_string())
            .collect()
    };
    assert_eq!(
        trimmed(&lists.nip65_relays),
        [live.trim_end_matches('/'), DEAD_RELAY]
    );
    assert_eq!(trimmed(&lists.unreachable_relays), [DEAD_RELAY]);
}
