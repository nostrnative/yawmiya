//! Private calendars backed by a per-group nostr keypair.
//!
//! Replaces the device-local MDK/MLS "invisible events": entries are kind
//! 30078 events signed by the group key and NIP-44 encrypted to it, and the
//! group secrets reach the user's other devices through a self-encrypted
//! index on the account relays. Design: `docs/invisible-events-redesign.md`.

pub mod commands;
mod crypto;
mod inner;
mod manager;
pub mod model;
mod store;

pub use manager::{GroupSync, GroupsManager};
