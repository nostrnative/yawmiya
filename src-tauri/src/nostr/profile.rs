use nostr_sdk::prelude::*;
use std::time::Duration;

use crate::nostr::models::{Contact, UserProfile};
use crate::nostr::utils::{get_client, parse_public_key};

pub async fn fetch_profiles_core(
    pubkeys: Vec<String>,
    relays: &[String],
) -> Result<Vec<UserProfile>, String> {
    let mut pks = Vec::new();
    for pk in pubkeys {
        if let Ok(p) = parse_public_key(&pk) {
            pks.push(p);
        }
    }

    if pks.is_empty() {
        return Ok(Vec::new());
    }

    let ephemeral_keys = Keys::generate();
    let client = get_client(&ephemeral_keys, relays).await?;

    let filter = Filter::new().authors(pks).kind(Kind::Metadata);

    let events = client
        .fetch_events(filter, Duration::from_secs(10))
        .await
        .map_err(|e| e.to_string())?;

    let mut profiles = Vec::new();
    for event in events {
        if let Ok(content) = serde_json::from_str::<serde_json::Value>(&event.content) {
            profiles.push(UserProfile {
                pubkey: event.pubkey.to_hex(),
                npub: event.pubkey.to_bech32().ok(),
                name: content["name"].as_str().map(|s| s.to_string()),
                display_name: content["display_name"].as_str().map(|s| s.to_string()),
                about: content["about"].as_str().map(|s| s.to_string()),
                picture: content["picture"].as_str().map(|s| s.to_string()),
                banner: content["banner"].as_str().map(|s| s.to_string()),
                website: content["website"].as_str().map(|s| s.to_string()),
                nip05: content["nip05"].as_str().map(|s| s.to_string()),
            });
        }
    }

    Ok(profiles)
}

pub async fn fetch_contact_list_core(
    pubkey: &str,
    relays: &[String],
) -> Result<Vec<Contact>, String> {
    let public_key = parse_public_key(pubkey)?;
    let ephemeral_keys = Keys::generate();
    let client = get_client(&ephemeral_keys, relays).await?;

    let filter = Filter::new()
        .authors(vec![public_key])
        .kind(Kind::ContactList);

    let events = client
        .fetch_events(filter, Duration::from_secs(10))
        .await
        .map_err(|e| e.to_string())?;
    println!("events {:?}", events);

    let mut events: Vec<_> = events.into_iter().collect();
    events.sort_by(|a, b| b.created_at.cmp(&a.created_at));

    if let Some(event) = events.first() {
        let contacts: Vec<Contact> = event
            .tags
            .iter()
            .filter_map(|tag| {
                let t = tag.clone().to_vec();
                println!("tag {:?}", t);
                if t.len() >= 2 && t[0] == "p" {
                    let pubkey = t[1].clone();
                    let alias = if t.len() >= 4 {
                        Some(t[3].clone())
                    } else {
                        None
                    };
                    let npub = PublicKey::from_hex(&pubkey)
                        .ok()
                        .and_then(|pk| pk.to_bech32().ok());
                    Some(Contact {
                        pubkey,
                        npub,
                        alias,
                    })
                } else {
                    None
                }
            })
            .collect();
        Ok(contacts)
    } else {
        Ok(Vec::new())
    }
}

pub async fn update_contact_list_core(
    nsec: &str,
    relays: &[String],
    contacts: Vec<Contact>,
    client_nsec: Option<&str>,
) -> Result<String, String> {
    let client = crate::nostr::utils::get_client_with_signer(nsec, relays, client_nsec).await?;

    let mut tags = Vec::new();
    let mut seen_pubkeys = std::collections::HashSet::new();

    for contact in contacts {
        if let Ok(pubkey) = parse_public_key(&contact.pubkey) {
            let hex = pubkey.to_hex();

            if seen_pubkeys.contains(&hex) {
                continue;
            }
            seen_pubkeys.insert(hex.clone());

            tags.push(Tag::custom(
                TagKind::from("p"),
                vec![hex, "".to_string(), contact.alias.unwrap_or_default()],
            ));
        }
    }

    let event_builder = EventBuilder::new(Kind::ContactList, "").tags(tags);

    let event_id = client
        .send_event_builder(event_builder)
        .await
        .map_err(|e| crate::nostr::utils::describe_send_error(&e))?;

    Ok(event_id.to_hex())
}
