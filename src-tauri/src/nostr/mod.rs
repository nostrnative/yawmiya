//! Inlined nostrnative commands (calendar + profile + keys + messages slice).
//!
//! Commands are registered directly on the app's main `invoke_handler` in
//! `lib.rs` (no Tauri plugin wrapper) so the frontend invokes them via the
//! global command namespace as `invoke("<cmd>")`. See `README.md` for the
//! extraction story.

pub mod bunker;
pub mod calendar;
pub mod keys;
pub mod messages;
pub mod models;
pub mod profile;
pub mod utils;

mod commands;

pub use commands::*;
