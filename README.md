<p align="center">
  <img src="assets/logo.png" width="160" height="160" alt="Yawmiya Logo">
</p>

<h1 align="center">Yawmiya (يومية)</h1>

<p align="center">
  <strong>A modern, decentralized, and private calendar application.</strong>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Tauri-v2-FFC131?logo=tauri&logoColor=white" alt="Tauri">
  <img src="https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=white" alt="React">
  <img src="https://img.shields.io/badge/Rust-2024-000000?logo=rust&logoColor=white" alt="Rust">
  <img src="https://img.shields.io/badge/Nostr-NIP--52-8A2BE2?logo=nostr&logoColor=white" alt="Nostr">
  <img src="https://img.shields.io/badge/Tailwind-v4-38B2AC?logo=tailwind-css&logoColor=white" alt="Tailwind">
</p>

---

**Yawmiya** (Arabic for _Daily_ or _Journal_) is a next-generation decentralized calendar built with **Tauri v2**, **React 19**, and the **Nostr protocol**. It reclaims your schedule from centralized providers, offering a sovereign, private, and cross-platform experience.

## 🌟 Sovereign Identity, Absolute Control

Yawmiya is built on the belief that your time is your own. By leveraging the Nostr protocol (NIP-52), we provide a scheduling experience where you own your data, your keys, and your digital persona.

### 🛡️ Core Principles

- **Sovereign Identity**: Total control over your digital persona. No "Sign in with Google" required.
- **Universal Standard**: Full compatibility with **NIP-52** (Calendar Events).
- **Global Sync**: Real-time, relay-based updates across all your devices.
- **End-to-End Privacy**: Encrypted metadata and events ensure your schedule remains your business.

## ✨ Powerful Features

Everything you expect from a modern calendar, built differently.

- 📅 **Nostr Native**: Your data lives on relays you choose, signed by keys only you own.
- 💌 **RSVPs & Invites**: Send invitations to any pubkey. Track RSVPs in real-time with Kind 31925 responses.
- 🔌 **Offline-First**: Total reliability. Sync to a local relay for instant, offline access that pushes to the network when you're back.
- 📂 **Managed Spaces**: Organize your life with distinct Work, Personal, and Travel calendars (Kind 31924).
- 🔐 **Encrypted DMs**: Send private event reminders via encrypted direct messages directly from your calendar.
- 🛰️ **Import & Follow**: Subscribe to public calendars from your favorite creators, teammates, or public figures.
- 🤝 **Collaborative Sovereignty**: Integrated team schedules that remain visually distinct from your personal events.

## 📱 Cross-Platform Experience

Yawmiya delivers a unified experience across Desktop, Web, and Mobile.
**Note**: Currently, **Android** is the primary supported mobile platform.

## 🚀 Tech Stack

| Layer        | Technology                                    |
| :----------- | :-------------------------------------------- |
| **Frontend** | React 19, TypeScript, Tailwind CSS, Shadcn UI |
| **Backend**  | Tauri v2, Rust                                |
| **Protocol** | Nostr (NIP-52)                                |
| **State**    | Zustand, TanStack Query                       |

## 🔐 Signing in with a signer app (NIP-46)

You never have to paste your `nsec` into Yawmiya. On the login screen choose:

- **Private key** – a local `nsec1…` (or generate a fresh identity).
- **Bunker URL** – paste a `bunker://…` URI from Amber, nsec.app or any NIP-46
  signer. Yawmiya performs the handshake once, stores the secret-less bunker
  URI plus its own client key, and reuses that session for every signature,
  encryption and zap request.
- **Scan QR** – Yawmiya shows a `nostrconnect://` code; scan it in your signer
  app and approve. No typing needed.

Handshakes time out after 60 s and signing requests after 90 s with a readable
error. Removing an account disconnects its signer session. Encrypted group
features (MLS) need the raw key and stay off for remote-signer accounts.

## 🛠️ Getting Started

### Prerequisites

- [Node.js](https://nodejs.org/) (Latest LTS)
- [Rust](https://www.rust-lang.org/) (Stable)
- [Android Studio](https://developer.android.com/studio) (for mobile development)

### Installation & Development

```bash
# 1. Clone & Install
npm install

# 2. Start Desktop Dev Environment
npm run tauri dev

# 3. Start Android Dev Environment
npm run android dev
```

### Production Builds

```bash
# Build signed Android APK
./build_apk.sh

# Build Desktop application
npm run tauri build
```

## 📂 Architecture

- `src/app`: Core application logic and providers.
- `src/components`: High-quality UI components.
- `src/hooks`: Reactive business logic & Nostr data fetching.
- `src/lib`: State management and API abstractions.
- `src-tauri/src`: Performant Rust backend for Nostr, sync, and notifications.

## 🤖 Agent skill

[`skills/calendar`](skills/calendar/SKILL.md) lets AI agents read and write Yawmiya's calendar data (events, calendars, invitations, RSVPs, deletions) without the UI, with any Nostr signer. The wire schema is in [`REFERENCE.md`](skills/calendar/REFERENCE.md) and the tested `nak` commands are in [`NAK.md`](skills/calendar/NAK.md).

---

## 🕊️ Reclaim your Yawmiya

Join the decentralized revolution. Yawmiya is **open source**, **transparent**, and **forever free**. Take the first step towards true sovereignty and own your life.

© 2025 The People. Built on Nostr.
