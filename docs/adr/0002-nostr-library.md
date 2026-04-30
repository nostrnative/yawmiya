# ADR-0002: Nostr Library — nostr-sdk (Rust) + tauri-plugin-nostrnative

**Status:** Accepted (in-code, 2026-04-17). Supersedes earlier `nostr-tools` JS-adapter draft.
**Date:** 2026-04-17
**Owner:** CTO

## Decision

Use **`nostr-sdk 0.44`** (Rust crate) as the Nostr protocol layer, bridged to the Tauri frontend via **`tauri-plugin-nostrnative 0.1.6`**.

## Context

An earlier draft of this ADR (written before the repo was cloned) proposed `nostr-tools` as a JS-side library behind a `packages/nostr` adapter. Once the actual Yawmiya codebase was examined, the decision was already made in-product: the protocol layer lives entirely in Rust and `nostr-sdk 0.44` is already wired in `src-tauri/Cargo.toml`. The JS-adapter proposal is withdrawn.

Yawmiya is a **Tauri v2** application. The Rust backend is the source of truth for all Nostr operations — event construction, signing, relay pooling, NIP-44 encryption, and NIP-52 calendar kinds. The React frontend communicates with the Rust layer exclusively via Tauri commands exposed by `tauri-plugin-nostrnative`.

## Evaluation

| Axis                  | nostr-sdk (Rust)                                          | JS nostr-tools / NDK                                  |
| --------------------- | --------------------------------------------------------- | ----------------------------------------------------- |
| Protocol completeness | Full — NIP-01 through NIP-52, NIP-44, relay pool, signing | Partial — NIP-52 requires hand-rolled parsers in both |
| Performance           | Native Rust async (tokio), minimal overhead               | Interpreted JS, larger bundle, no native threading    |
| Security surface      | Keys stay in Rust process, never touch webview            | Keys in JS context, more exposure surface             |
| Tauri integration     | `tauri-plugin-nostrnative` provides typed Tauri commands  | Would require custom IPC bridge — extra complexity    |
| Lock-in               | Low for protocol ops; plugin bridges via typed commands   | Medium — JS object model leaks into UI                |
| Already in codebase   | Yes — `nostr-sdk 0.44` in `src-tauri/Cargo.toml`          | No                                                    |

## Why nostr-sdk + tauri-plugin-nostrnative

1. **Already in production code.** The decision is made; this ADR documents it.
2. **Key security.** Private keys (`nsec`) and signing operations never leave the Rust process. The webview only receives signed events or processed data through typed Tauri commands.
3. **Performance.** Relay pool management, crypto operations (NIP-44), and event validation run natively in async Rust — no GC pauses, no JS event loop contention.
4. **NIP-52 native support.** `nostr-sdk` 0.44 provides first-class calendar event types (kinds 31922/31923/31924/31925), reducing hand-rolled parser surface.
5. **Consistent with Tauri architecture.** The Tauri plugin model is exactly the right boundary: typed commands, no leaked types, clean interface versioning.

## Withdrawn alternative — nostr-tools JS adapter

The `packages/nostr` + `nostr-tools` proposal assumed a web SPA architecture (ADR-0001 revisions 1–3). It is irrelevant for a Tauri app where Rust is the backend. Keeping it open would cause confusion about where protocol logic lives.

## Consequences

- **Good:** Single protocol implementation in one language. No protocol logic duplication between Rust and JS.
- **Good:** Strong security posture — signing and key material isolated to native process.
- **Accepted trade-off:** Frontend developers must use Tauri command APIs to interact with Nostr; direct JS relay access is not available.
- **Reversible:** The Tauri command interface (`tauri-plugin-nostrnative`) can be swapped for a different Rust Nostr implementation behind the same command surface.

## Related

- [ADR-0001](./0001-foundations.md) — full stack and repo layout
