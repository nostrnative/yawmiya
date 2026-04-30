use nostr::nip57::ZapRequestData;
use nostr::{EventBuilder, EventId, Filter, JsonUtil, Keys, Kind, RelayUrl};
use nostr_sdk::Client;
use serde::Deserialize;
use std::time::Duration;

#[derive(Deserialize)]
pub struct ZapRequestParams {
    pub recipient_pubkey: String,
    pub relays: Vec<String>,
    pub amount_msats: Option<u64>,
    pub message: Option<String>,
    pub event_id: Option<String>,
    /// NIP-57 optional lnurl tag — bech32-encoded LNURL of the recipient endpoint (LUD-01)
    pub lnurl: Option<String>,
}

#[tauri::command]
pub async fn sign_zap_request(nsec: String, params: ZapRequestParams) -> Result<String, String> {
    let keys = Keys::parse(&nsec).map_err(|e| e.to_string())?;

    let recipient_pubkey =
        nostr::PublicKey::from_hex(&params.recipient_pubkey).map_err(|e| e.to_string())?;

    let relay_urls: Vec<RelayUrl> = params
        .relays
        .iter()
        .filter_map(|r| RelayUrl::parse(r).ok())
        .collect();

    let mut data = ZapRequestData::new(recipient_pubkey, relay_urls);

    if let Some(msg) = params.message {
        data = data.message(msg);
    }

    if let Some(msats) = params.amount_msats {
        data = data.amount(msats);
    }

    if let Some(eid_hex) = params.event_id {
        let eid = EventId::from_hex(&eid_hex).map_err(|e| e.to_string())?;
        data = data.event_id(eid);
    }

    if let Some(lnurl) = params.lnurl {
        data = data.lnurl(lnurl);
    }

    let event = EventBuilder::public_zap_request(data)
        .sign_with_keys(&keys)
        .map_err(|e| e.to_string())?;

    event.as_json().map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn fetch_zap_receipt(
    event_id: String,
    relays: Vec<String>,
) -> Result<Option<String>, String> {
    let eid = EventId::from_hex(&event_id).map_err(|e| e.to_string())?;

    let client = Client::default();

    for relay in &relays {
        if let Ok(url) = RelayUrl::parse(relay) {
            let _ = client.add_read_relay(url).await;
        }
    }

    client.connect().await;

    let filter = Filter::new().kind(Kind::ZapReceipt).event(eid);

    let timeout = Duration::from_secs(60);
    let events = client
        .fetch_events(filter, timeout)
        .await
        .map_err(|e| e.to_string())?;

    let _ = client.shutdown().await;

    let receipt = events.into_iter().next();
    match receipt {
        Some(e) => Ok(Some(e.as_json().map_err(|e| e.to_string())?)),
        None => Ok(None),
    }
}
