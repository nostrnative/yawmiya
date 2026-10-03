//! Private calendars backed by a per-group nostr keypair.
//!
//! Replaces the device-local MDK/MLS "invisible events": entries are kind
//! 30078 events signed by the group key and NIP-44 encrypted to it, and the
//! group secrets reach the user's other devices through a self-encrypted
//! index on the account relays. Shared calendars add admin-signed metadata
//! (members, roles, epoch) and NIP-59 gift-wrapped key shares; removing a
//! member rotates the key. Design: `docs/invisible-events-redesign.md`.

pub mod commands;
mod crypto;
mod inner;
mod invites;
mod manager;
pub mod meta;
pub mod model;
mod rotation;
pub mod share;
mod sharing;
mod store;

pub use manager::{GroupSync, GroupsManager};
pub use sharing::GroupSummary;
