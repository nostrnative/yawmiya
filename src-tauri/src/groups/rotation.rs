//! Re-encryption of a group's live entries under a new key (design §5.4).
//!
//! Only the outer envelope changes: the inner NIP-52 events keep their
//! original member signatures, so authorship survives the rotation. The
//! `d` tags change automatically because they are keyed by the group secret.
//! Tombstones are not carried over: the new key starts with live entries only.

use nostr_sdk::prelude::*;

use super::crypto;
use super::model::Payload;

pub struct Reencrypted {
    pub d: String,
    pub event: Event,
    pub payload: Payload,
}

pub fn reencrypt<'a>(
    payloads: impl IntoIterator<Item = &'a Payload>,
    new_keys: &Keys,
    created_at: Timestamp,
) -> Result<Vec<Reencrypted>, String> {
    payloads
        .into_iter()
        .filter(|p| !p.deleted && p.inner.is_some())
        .map(|p| {
            let identifier = p
                .entry_identifier()
                .ok_or("entry without identifier")?
                .to_string();
            let d = crypto::d_tag(new_keys, &identifier);
            let event = crypto::seal(new_keys, &d, p, created_at)?;
            Ok(Reencrypted {
                d,
                event,
                payload: p.clone(),
            })
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn inner(author: &Keys, identifier: &str, title: &str) -> Event {
        EventBuilder::new(Kind::from(31923), "")
            .tags([Tag::identifier(identifier), Tag::title(title)])
            .sign_with_keys(author)
            .unwrap()
    }

    #[test]
    fn live_entries_move_to_the_new_key_with_original_signatures() {
        let admin = Keys::generate();
        let member = Keys::generate();
        let old = Keys::generate();
        let new = Keys::generate();
        let by_member = inner(&member, "m-1", "Member's");
        let payloads = vec![
            Payload::live(inner(&admin, "a-1", "Admin's"), 1),
            Payload::live(by_member.clone(), 1),
            Payload::tombstone("gone", 1),
        ];

        let out = reencrypt(&payloads, &new, Timestamp::from(10)).unwrap();
        assert_eq!(out.len(), 2, "tombstones are dropped");

        // Former members stay valid authors of the carried-over entries.
        let authors = vec![admin.public_key().to_hex(), member.public_key().to_hex()];
        for r in &out {
            assert_eq!(r.event.pubkey, new.public_key());
            let (d, _) = crypto::open(&authors, &new, &r.event).unwrap();
            assert_eq!(d, r.d);
            assert!(crypto::open(&authors, &old, &r.event).is_err());
        }
        let moved = out
            .iter()
            .find(|r| r.payload.entry_identifier() == Some("m-1"))
            .unwrap();
        assert_eq!(moved.payload.inner.as_ref().unwrap().id, by_member.id);
        assert_eq!(moved.d, crypto::d_tag(&new, "m-1"));
        assert_ne!(moved.d, crypto::d_tag(&old, "m-1"));
    }
}
