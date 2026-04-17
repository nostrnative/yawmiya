# ADR-0001: Foundations — Stack and Repo Layout

**Status:** Accepted (revision 4). Supersedes revisions 1–3.
**Date:** 2026-04-17
**Owner:** CTO

## What changed and why

Revisions 1–3 were written from inference, before the repo was cloned. Once cloned, the product turned out to be a pre-existing **Tauri v2 + React 19 + Rust** cross-platform calendar called **Yawmiya**, not a web SPA. Every stack decision in revisions 1–3 was wrong for this product. This revision documents the actual stack as the accepted decision.

## Accepted stack

### Frontend

- **React 19 + TypeScript + Vite** (already wired).
- **Tailwind v4** + **shadcn/ui** (Radix primitives in `src/components/ui/`).
- **React Router v7**, **Zustand** (`src/lib/store.ts`), **TanStack Query**.
- **Flat layout**: `src/{app,components,hooks,lib}` — not a pnpm workspace.
- **npm + `package-lock.json`** (committed). Not pnpm. Do not migrate without a fresh ADR.

### Tauri shell

- **Tauri v2** — desktop (all platforms) + Android via `build_apk.sh`.
- Plugins: `tauri-plugin-{dialog, fs, shell, notification}`, **`tauri-plugin-nostrnative` (calendar feature)**.
- Capabilities config in `src-tauri/capabilities/`, app config in `src-tauri/tauri.conf.json`.

### Rust backend (`src-tauri/`)

- **Nostr**: `nostr-sdk 0.44` + `nostr 0.44` for direct protocol access, `tauri-plugin-nostrnative` for the Tauri bridge.
- **Private calendars / MLS**: `openmls 0.6`, `mdk-core`, `mdk-sqlite-storage` (Marmot protocol MLS for NIP-104-shaped private groups).
- **Storage**: `rusqlite 0.32` with `bundled-sqlcipher-vendored-openssl` — encrypted local SQLite.
- **Email reminders**: `lettre 0.11` (tokio+rustls SMTP).
- **HTTP**: `reqwest 0.12` (rustls).
- **Async**: `tokio 1.48` full features.
- **Observability**: `tracing 0.1` + `tracing-subscriber 0.3`. Rust tracing JSON is the right choice for the backend.

### CI

- **Gitea Actions**: `.gitea/workflows/ci.yml` — frontend job (`npm ci` → lint → typecheck → format:check), Rust job (system deps install → `cargo fmt --check` → `cargo clippy --all-targets -- -D warnings` → `cargo test --all`). Cached cargo registry + target.
- **PR artifacts**: `.gitea/workflows/pr-artifacts.yml` — builds platform installers (macOS `.dmg`, Linux `.AppImage` + `.deb`, Windows `.msi`, Android `.apk`) for every PR.
- **Release**: `.gitea/workflows/release.yml` — triggered on `v*` tags.
- **No GitHub Actions**: `.github/workflows/` removed; repo is Gitea-only.

### "Preview deploy" for a Tauri app

Tauri native apps do not deploy to a URL. The Phase 0 acceptance bullet about "preview deploy" is reinterpreted as **PR artifact builds**: an installable `.apk` / `.dmg` / `.msi` / `.AppImage` attached to each PR via CI artifacts.

### LLM integration

- **Claude Sonnet 4.6** via Anthropic HTTP API from **Rust** using `reqwest`. Key stays in Rust (never in the webview bundle).
- Expose a Tauri command (e.g. `llm_propose_event`) callable from TS. Input: NL string + caller timezone. Output: typed NIP-52 kind:31923 event shell.

### Observability

- **Rust tracing JSON** for the backend.
- **Sentry SaaS for the React frontend** — swap to self-hosted Glitchtip if privacy posture tightens.
- PII rules: never log event `content`, `p`/`e`/`relay` tags, SMTP recipients, `nsec*`, `bunker://` URIs, or invitee pubkeys. Single `beforeSend` in JS, single redaction helper in Rust.

## Withdrawn decisions (from earlier revisions)

- Cloudflare Pages + Pages Functions BFF — **withdrawn**, not the right form factor.
- pnpm workspaces `apps/web` + `packages/*` — **withdrawn**, repo is flat npm.
- `nostr-tools` in a `packages/nostr` adapter — **withdrawn**. See ADR-0002.
- "No Rust day-one" — **withdrawn**. Rust is the backend.
- "Vite + React SPA" characterization — **withdrawn**, app is Tauri.

## ADR-0002 note (Nostr library)

Decision is **`nostr-sdk 0.44`** (Rust) plus `tauri-plugin-nostrnative 0.1.6` (Tauri bridge). See [ADR-0002](./0002-nostr-library.md).

## Consequences

- **Good:** A working codebase exists. Phase 0 acceptance shifts from "build the foundations" to "document the foundations + ship the LLM stub." Most of the wiring is already done.
- **Accepted trade-offs:** Tauri adds platform-specific build complexity (gtk, webkit2gtk, appindicator, librsvg, javascriptcoregtk, libsoup) — the CI workflow already accounts for them.
- **Reversible:** LLM provider (Anthropic → other), email backend (SMTP → API), Sentry SaaS → Glitchtip.
- **Hard to reverse without a full rewrite:** Tauri v2 shell, nostr-sdk, MDK/openmls, sqlcipher storage. Those are the load-bearing choices.
