//! The NIP-52 event stored inside a group payload. It never reaches a relay
//! in clear, so it carries the full plaintext event (no private-field
//! encryption, no `D` day buckets).

use nostr_sdk::prelude::*;

use crate::nostr::models::CalendarEventRequest;

fn tag(name: &str, value: impl Into<String>) -> Tag {
    Tag::custom(TagKind::custom(name.to_string()), vec![value.into()])
}

pub fn build(req: &CalendarEventRequest, author: &PublicKey) -> EventBuilder {
    let kind = if req.is_all_day { 31922 } else { 31923 };
    let mut tags = vec![Tag::identifier(&req.identifier), tag("title", &req.title)];

    if req.is_all_day {
        let start = req.start_date.clone().unwrap_or_else(|| {
            chrono::DateTime::from_timestamp(req.start, 0)
                .map(|dt| dt.format("%Y-%m-%d").to_string())
                .unwrap_or_default()
        });
        tags.push(tag("start", start));
        if let Some(end) = &req.end_date {
            tags.push(tag("end", end));
        }
    } else {
        tags.push(tag("start", req.start.to_string()));
        if let Some(end) = req.end {
            tags.push(tag("end", end.to_string()));
        }
        if let Some(tz) = req.start_tzid.as_ref().filter(|t| !t.is_empty()) {
            tags.push(tag("start_tzid", tz));
            let end_tz = req
                .end_tzid
                .as_ref()
                .filter(|t| !t.is_empty())
                .unwrap_or(tz);
            tags.push(tag("end_tzid", end_tz));
        } else if let Some(tz) = req.end_tzid.as_ref().filter(|t| !t.is_empty()) {
            tags.push(tag("end_tzid", tz));
        }
    }

    tags.push(tag("location", req.location.clone().unwrap_or_default()));
    if let Some(r) = req.reminder_minutes.filter(|r| *r > 0) {
        tags.push(tag("reminder", r.to_string()));
    }
    if let Some(c) = &req.color {
        tags.push(tag("color", c));
    }
    for pk in req.p_tags.iter().flatten() {
        tags.push(tag("p", pk));
    }
    if let Some(parent) = &req.parent {
        tags.push(tag("parent", parent));
    }
    if let Some(freq) = &req.freq {
        tags.push(tag("freq", freq));
    }
    if let Some(until) = req.until {
        tags.push(tag("until", until.to_string()));
    }
    if let Some(cal) = req.calendar_id.as_ref().filter(|c| !c.is_empty()) {
        tags.push(tag("a", format!("31924:{}:{cal}", author.to_hex())));
    }

    EventBuilder::new(
        Kind::from(kind),
        req.description.clone().unwrap_or_default(),
    )
    .tags(tags)
}

#[cfg(test)]
mod tests {
    use super::*;

    pub fn request(identifier: &str) -> CalendarEventRequest {
        CalendarEventRequest {
            title: "Standup".into(),
            description: Some("daily".into()),
            start: 1_900_000_000,
            end: Some(1_900_001_800),
            location: Some("Room 1".into()),
            is_all_day: false,
            identifier: identifier.into(),
            reminder_minutes: Some(10),
            old_event_id: None,
            calendar_id: None,
            color: Some("#ff0000".into()),
            p_tags: None,
            is_private: None,
            parent: None,
            freq: Some("weekly".into()),
            until: None,
            use_different_timestamp: None,
            start_tzid: Some("Europe/Berlin".into()),
            end_tzid: None,
            start_date: None,
            end_date: None,
        }
    }

    fn value<'a>(ev: &'a Event, name: &str) -> Option<&'a str> {
        ev.tags
            .iter()
            .find(|t| t.as_slice().first().map(String::as_str) == Some(name))
            .and_then(|t| t.as_slice().get(1).map(String::as_str))
    }

    #[test]
    fn timed_event_carries_plain_nip52_tags() {
        let keys = Keys::generate();
        let ev = build(&request("id-1"), &keys.public_key())
            .sign_with_keys(&keys)
            .unwrap();
        assert_eq!(ev.kind, Kind::from(31923));
        assert_eq!(ev.content, "daily");
        assert_eq!(value(&ev, "d"), Some("id-1"));
        assert_eq!(value(&ev, "title"), Some("Standup"));
        assert_eq!(value(&ev, "start"), Some("1900000000"));
        assert_eq!(value(&ev, "end_tzid"), Some("Europe/Berlin"));
        assert_eq!(value(&ev, "freq"), Some("weekly"));
        assert_eq!(value(&ev, "reminder"), Some("10"));
    }

    #[test]
    fn all_day_event_uses_date_strings() {
        let keys = Keys::generate();
        let mut req = request("id-2");
        req.is_all_day = true;
        req.start_date = Some("2030-03-01".into());
        req.end_date = Some("2030-03-02".into());
        let ev = build(&req, &keys.public_key())
            .sign_with_keys(&keys)
            .unwrap();
        assert_eq!(ev.kind, Kind::from(31922));
        assert_eq!(value(&ev, "start"), Some("2030-03-01"));
        assert_eq!(value(&ev, "end"), Some("2030-03-02"));
        assert_eq!(value(&ev, "start_tzid"), None);
    }
}
