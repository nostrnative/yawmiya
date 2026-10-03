use ::nostr::nips::nip57::ZapRequestData;
use ::nostr::{Event, EventBuilder, EventId, Filter, JsonUtil, Keys, Kind, RelayUrl};
use nostr_sdk::Client;
use serde::Deserialize;
use std::time::Duration;

#[derive(Deserialize, Debug, Clone)]
pub struct ZapRequestParams {
    pub recipient_pubkey: String,
    pub relays: Vec<String>,
    pub amount_msats: Option<u64>,
    pub message: Option<String>,
    pub event_id: Option<String>,
    /// NIP-57 optional lnurl tag — bech32-encoded LNURL of the recipient endpoint (LUD-01)
    pub lnurl: Option<String>,
}

fn zap_request_builder(params: ZapRequestParams) -> Result<EventBuilder, String> {
    let recipient_pubkey =
        ::nostr::PublicKey::from_hex(&params.recipient_pubkey).map_err(|e| e.to_string())?;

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

    Ok(EventBuilder::public_zap_request(data))
}

/// Sign a NIP-57 zap request with either a local key or a NIP-46 remote signer.
pub async fn sign_zap_request_core(
    signer: &str,
    params: ZapRequestParams,
    client_nsec: Option<&str>,
) -> Result<Event, String> {
    let builder = zap_request_builder(params)?;
    // `signer` may be a secret handle; resolve it before inspecting it.
    let signer = crate::nostr::utils::resolve_secret(signer)?;
    if crate::nostr::bunker::is_remote_signer(&signer) {
        let client = crate::nostr::utils::get_client_with_signer(&signer, &[], client_nsec).await?;
        return client
            .sign_event_builder(builder)
            .await
            .map_err(|e| format!("Remote signer could not sign the zap request: {e}"));
    }
    let keys = Keys::parse(signer.trim()).map_err(|e| format!("Invalid private key: {e}"))?;
    builder.sign_with_keys(&keys).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn sign_zap_request(
    nsec: String,
    params: ZapRequestParams,
    client_nsec: Option<String>,
) -> Result<String, String> {
    let event = sign_zap_request_core(&nsec, params, client_nsec.as_deref()).await?;
    Ok(event.as_json())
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
        Some(e) => Ok(Some(e.as_json())),
        None => Ok(None),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use ::nostr::ToBech32;

    fn params(recipient: &Keys) -> ZapRequestParams {
        ZapRequestParams {
            recipient_pubkey: recipient.public_key().to_hex(),
            relays: vec!["wss://relay.example".into(), "not a relay".into()],
            amount_msats: Some(21_000),
            message: Some("zap!".into()),
            event_id: None,
            lnurl: Some("lnurl1dp68gurn8ghj7um9wfmxjcm99e3k7mf0v9cxj0m385ekvcenxc6r2c35xvukxefcv5mkvv34x5ekzd3ev56nyd3hxqurzepexejxxepnxscrvwfnv9nxzcn9xq6xyefhvgcxxcmyxymnserxfq5fns".into()),
        }
    }

    #[tokio::test]
    async fn signs_with_local_key() {
        let signer = Keys::generate();
        let recipient = Keys::generate();
        let nsec = signer.secret_key().to_bech32().unwrap();
        let event = sign_zap_request_core(&nsec, params(&recipient), None)
            .await
            .unwrap();
        assert_eq!(event.kind, Kind::ZapRequest);
        assert_eq!(event.pubkey, signer.public_key());
        assert!(event.verify().is_ok());
        let tags: Vec<Vec<String>> = event.tags.iter().map(|t| t.clone().to_vec()).collect();
        assert!(
            tags.iter()
                .any(|t| t[0] == "p" && t[1] == recipient.public_key().to_hex())
        );
        assert!(tags.iter().any(|t| t[0] == "amount" && t[1] == "21000"));
        assert!(
            tags.iter()
                .any(|t| t[0] == "relays" && t.len() == 2 && t[1] == "wss://relay.example")
        );
        assert!(tags.iter().any(|t| t[0] == "lnurl"));
        assert_eq!(event.content, "zap!");
    }

    #[tokio::test]
    async fn rejects_bad_inputs() {
        let recipient = Keys::generate();
        let err = sign_zap_request_core("nsec1nope", params(&recipient), None)
            .await
            .unwrap_err();
        assert!(err.contains("Invalid private key"), "{err}");

        let signer = Keys::generate().secret_key().to_bech32().unwrap();
        let mut bad = params(&recipient);
        bad.recipient_pubkey = "zz".into();
        assert!(sign_zap_request_core(&signer, bad, None).await.is_err());

        let mut bad = params(&recipient);
        bad.event_id = Some("nothex".into());
        assert!(sign_zap_request_core(&signer, bad, None).await.is_err());
    }

    #[tokio::test]
    async fn bunker_uri_without_relay_fails_fast() {
        let recipient = Keys::generate();
        let uri = format!("bunker://{}", Keys::generate().public_key().to_hex());
        let err = sign_zap_request_core(&uri, params(&recipient), None)
            .await
            .unwrap_err();
        assert!(err.contains("relay"), "{err}");
    }
}
