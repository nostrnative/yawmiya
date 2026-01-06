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

**Yawmiya** (Arabic for _Daily_ or _Journal_) is a next-generation calendar built with **Tauri v2**, **React 19**, and the **Nostr protocol**. It reclaims your schedule from centralized providers, offering a seamless, cross-platform experience with privacy at its core.

## ✨ Key Features

- 🌐 **Decentralized Sync**: Your calendar follows you across devices via Nostr relays (NIP-52). No cloud accounts required.
- 📱 **Cross-Platform**: Native performance on Desktop and Mobile.

  **IMPORTANT**: Currently, only **Android** builds are officially supported and tested for mobile.

- 🔒 **Privacy First**: All data is signed locally with your private keys. You own your schedule.
- 🎨 **Modern Aesthetic**: A beautiful, fluid interface built with Tailwind v4 and Shadcn UI.
- 🔔 **Local Intelligence**: System-level notifications and reminders that work offline.

## 🚀 Tech Stack

| Layer        | Technology                                    |
| :----------- | :-------------------------------------------- |
| **Frontend** | React 19, TypeScript, Tailwind CSS, Shadcn UI |
| **Backend**  | Tauri v2, Rust                                |
| **Protocol** | Nostr (NIP-52)                                |
| **State**    | Zustand, TanStack Query                       |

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
