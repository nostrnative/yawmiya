use serde::{Deserialize, Serialize};

#[derive(Deserialize, Debug, Clone)]
pub struct CalendarEventRequest {
    pub title: String,
    pub description: Option<String>,
    pub start: i64,
    pub end: Option<i64>,
    pub location: Option<String>,
    pub is_all_day: bool,
    pub identifier: String, // d-tag
    pub reminder_minutes: Option<i64>,
    pub old_event_id: Option<String>,
    pub calendar_id: Option<String>,
    pub color: Option<String>,
    pub p_tags: Option<Vec<String>>,
    pub is_private: Option<bool>,
    pub parent: Option<String>,
    pub freq: Option<String>,
    pub until: Option<i64>,
    pub use_different_timestamp: Option<bool>,
    pub start_tzid: Option<String>,
    pub end_tzid: Option<String>,
    pub start_date: Option<String>,
    pub end_date: Option<String>,
}

#[derive(Deserialize, Debug, Clone)]
pub struct CalendarRequest {
    pub name: String,
    pub description: Option<String>,
    pub identifier: String, // d-tag
}

#[derive(Serialize, Deserialize, Debug, Clone)]
pub struct CalendarContactListRequest {
    pub identifier: String,    // d-tag
    pub contacts: Vec<String>, // pubkeys
    pub is_private: bool,
}

#[derive(Serialize, Deserialize, Debug, Clone)]
pub struct Contact {
    pub pubkey: String,
    pub npub: Option<String>,
    pub alias: Option<String>,
}

#[derive(Serialize, Deserialize, Debug, Clone)]
pub struct UserProfile {
    pub pubkey: String,
    pub npub: Option<String>,
    pub name: Option<String>,
    pub display_name: Option<String>,
    pub about: Option<String>,
    pub picture: Option<String>,
    pub banner: Option<String>,
    pub website: Option<String>,
    pub nip05: Option<String>,
}

#[derive(Serialize, Deserialize, Debug, Clone)]
pub struct CalendarEventResponse {
    pub id: String,
    pub pubkey: String,
    pub created_at: i64,
    pub kind: u16,
    pub tags: Vec<Vec<String>>,
    pub content: String,
    pub is_private: bool,
    pub bech32: Option<String>,
    pub private_tags: Option<Vec<Vec<String>>>,
    pub calendar_contacts: Option<Vec<String>>,
}

#[derive(Serialize, Deserialize, Debug, Clone)]
pub struct PnsDerivedKeys {
    pub public_key: String,
    pub secret_key: String,
}

#[derive(Deserialize, Debug, Clone)]
pub struct DecryptEventRequest {
    pub id: String,
    pub pubkey: String,
    pub encrypted_title: Option<String>,
    pub encrypted_content: Option<String>,
    pub encrypted_location: Option<String>,
}

#[derive(Serialize, Debug, Clone)]
pub struct DecryptedEventFields {
    pub id: String,
    pub title: Option<String>,
    pub description: Option<String>,
    pub location: Option<String>,
}
