//! Local (signer-free) crypto for group events: NIP-44 to the group key,
//! opaque HMAC `d` tags, and validation of what a group event may contain.

use hmac::{Hmac, Mac};
use nostr_sdk::prelude::*;
use sha2::Sha256;

use super::model::{APP_DATA_KIND, GroupEntry, INNER_KINDS, Payload};

/// Opaque, deterministic address for an entry: the same calendar identifier
/// always maps to the same `d` within a group, so edits replace and devices
/// converge, while relays and non-members learn nothing from it.
pub fn d_tag(group_keys: &Keys, identifier: &str) -> String {
    let mut mac = Hmac::<Sha256>::new_from_slice(&group_keys.secret_key().to_secret_bytes())
        .expect("HMAC accepts any key length");
    mac.update(b"ev:");
    mac.update(identifier.as_bytes());
    hex::encode(mac.finalize().into_bytes())
}

pub fn identifier_of(event: &Event) -> Option<&str> {
    event.tags.identifier()
}

/// Build the relay-visible event: kind 30078, signed by the group key, the
/// only tag is the opaque `d`.
pub fn seal(
    group_keys: &Keys,
    d: &str,
    payload: &Payload,
    created_at: Timestamp,
) -> Result<Event, String> {
    let json = serde_json::to_string(payload).map_err(|e| e.to_string())?;
    let content = nip44::encrypt(
        group_keys.secret_key(),
        &group_keys.public_key(),
        json,
        nip44::Version::V2,
    )
    .map_err(|e| format!("Group encrypt failed: {e}"))?;
    EventBuilder::new(Kind::from(APP_DATA_KIND), content)
        .tag(Tag::identifier(d))
        .custom_created_at(created_at)
        .sign_with_keys(group_keys)
        .map_err(|e| format!("Group sign failed: {e}"))
}

/// Decrypt and validate a group event. Rejects anything a member could not
/// legitimately have written, including a valid inner event replayed under
/// another entry's address.
pub fn open(
    group: &GroupEntry,
    group_keys: &Keys,
    outer: &Event,
) -> Result<(String, Payload), String> {
    if outer.pubkey != group_keys.public_key() {
        return Err("author is not the group key".into());
    }
    if outer.kind != Kind::from(APP_DATA_KIND) {
        return Err("unexpected kind".into());
    }
    let d = identifier_of(outer).ok_or("missing d tag")?.to_string();
    let json = nip44::decrypt(
        group_keys.secret_key(),
        &group_keys.public_key(),
        &outer.content,
    )
    .map_err(|e| format!("decrypt failed: {e}"))?;
    let payload: Payload = serde_json::from_str(&json).map_err(|e| format!("bad payload: {e}"))?;

    if payload.deleted {
        let id = payload
            .identifier
            .as_deref()
            .ok_or("tombstone without identifier")?;
        if d_tag(group_keys, id) != d {
            return Err("tombstone address does not match its identifier".into());
        }
        return Ok((d, payload));
    }
    let inner = payload.inner.as_ref().ok_or("live payload without event")?;
    inner
        .verify()
        .map_err(|e| format!("inner signature invalid: {e}"))?;
    if !INNER_KINDS.contains(&inner.kind.as_u16()) {
        return Err(format!("inner kind {} not allowed", inner.kind));
    }
    if !group.is_member(&inner.pubkey) {
        return Err("inner author is not a group member".into());
    }
    let inner_id = identifier_of(inner).ok_or("inner event without d tag")?;
    if d_tag(group_keys, inner_id) != d {
        return Err("address does not match inner identifier".into());
    }
    Ok((d, payload))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::groups::model::{GroupEntry, now_ms};

    fn setup() -> (Keys, GroupEntry, Keys) {
        let user = Keys::generate();
        let (entry, group_keys) = GroupEntry::new_personal(&user.public_key(), now_ms());
        (user, entry, group_keys)
    }

    fn inner(user: &Keys, identifier: &str) -> Event {
        EventBuilder::new(Kind::from(31923), "notes")
            .tags([Tag::identifier(identifier), Tag::title("Dentist")])
            .sign_with_keys(user)
            .unwrap()
    }

    #[test]
    fn d_tag_is_deterministic_and_group_scoped() {
        let (_, _, g1) = setup();
        let (_, _, g2) = setup();
        assert_eq!(d_tag(&g1, "abc"), d_tag(&g1, "abc"));
        assert_ne!(d_tag(&g1, "abc"), d_tag(&g1, "abd"));
        assert_ne!(d_tag(&g1, "abc"), d_tag(&g2, "abc"));
        assert_eq!(d_tag(&g1, "abc").len(), 64);
    }

    #[test]
    fn seal_then_open_round_trips_and_hides_content() {
        let (user, entry, gk) = setup();
        let d = d_tag(&gk, "ev-1");
        let outer = seal(
            &gk,
            &d,
            &Payload::live(inner(&user, "ev-1"), 1),
            Timestamp::now(),
        )
        .unwrap();
        assert!(!outer.content.contains("Dentist"));
        assert_eq!(outer.tags.len(), 1, "only the opaque d tag is public");
        let (got_d, payload) = open(&entry, &gk, &outer).unwrap();
        assert_eq!(got_d, d);
        assert_eq!(identifier_of(payload.inner.as_ref().unwrap()), Some("ev-1"));
    }

    #[test]
    fn tombstones_open_without_inner_event() {
        let (_, entry, gk) = setup();
        let outer = seal(
            &gk,
            &d_tag(&gk, "x"),
            &Payload::tombstone("x", 1),
            Timestamp::now(),
        )
        .unwrap();
        let (_, payload) = open(&entry, &gk, &outer).unwrap();
        assert!(payload.deleted);
        assert_eq!(payload.identifier.as_deref(), Some("x"));
    }

    #[test]
    fn rejects_tombstone_aimed_at_another_entry() {
        let (_, entry, gk) = setup();
        let outer = seal(
            &gk,
            &d_tag(&gk, "victim"),
            &Payload::tombstone("other", 1),
            Timestamp::now(),
        )
        .unwrap();
        assert!(
            open(&entry, &gk, &outer)
                .unwrap_err()
                .contains("tombstone address")
        );
    }

    #[test]
    fn rejects_non_member_author() {
        let (_, entry, gk) = setup();
        let stranger = Keys::generate();
        let outer = seal(
            &gk,
            &d_tag(&gk, "e"),
            &Payload::live(inner(&stranger, "e"), 1),
            Timestamp::now(),
        )
        .unwrap();
        assert!(
            open(&entry, &gk, &outer)
                .unwrap_err()
                .contains("not a group member")
        );
    }

    #[test]
    fn rejects_inner_replayed_under_other_address() {
        let (user, entry, gk) = setup();
        let outer = seal(
            &gk,
            &d_tag(&gk, "other"),
            &Payload::live(inner(&user, "e"), 1),
            Timestamp::now(),
        )
        .unwrap();
        assert!(open(&entry, &gk, &outer).unwrap_err().contains("address"));
    }

    #[test]
    fn rejects_event_from_other_group_key() {
        let (user, entry, gk) = setup();
        let (_, _, other) = setup();
        let outer = seal(
            &other,
            &d_tag(&other, "e"),
            &Payload::live(inner(&user, "e"), 1),
            Timestamp::now(),
        )
        .unwrap();
        assert!(open(&entry, &gk, &outer).is_err());
    }

    #[test]
    fn rejects_disallowed_inner_kind() {
        let (user, entry, gk) = setup();
        let note = EventBuilder::text_note("hi")
            .tag(Tag::identifier("e"))
            .sign_with_keys(&user)
            .unwrap();
        let outer = seal(
            &gk,
            &d_tag(&gk, "e"),
            &Payload::live(note, 1),
            Timestamp::now(),
        )
        .unwrap();
        assert!(open(&entry, &gk, &outer).unwrap_err().contains("kind"));
    }
}
