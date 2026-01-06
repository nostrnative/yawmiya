<p align="center">
  <img src="assets/logo.png" width="128" height="128" alt="Yawmiya Logo">
</p>

# Yawmiya (يومية)

Yawmiya is a modern, cross-platform calendar application built with Tauri v2, React 19, and the Nostr protocol. It offers a decentralized and private way to manage your schedule, events, and reminders.

## Features

- **Decentralized Sync**: Powered by the Nostr protocol (NIP-52) for seamless synchronization across devices without central servers.
- **Cross-Platform**: Native performance on Desktop (Windows, macOS, Linux) and Mobile (Android, iOS).
  > [!NOTE]
  > Currently, only Android builds are officially supported and tested for mobile.
- **Privacy First**: Your data stays under your control, signed with your Nostr keys.
- **Modern UI**: Polished and responsive interface built with React 19, Tailwind CSS, and Shadcn UI.
- **Local Reminders**: Stay on top of your events with system-level notifications.

## Project Structure

- `src/app`: Main application logic, providers, routing.
- `src/components`: Shared UI components (Shadcn UI).
- `src/hooks`: Custom React hooks for business logic and data fetching.
- `src/lib`: API definitions, state management (Zustand), and utilities.
- `src-tauri/src`: Rust backend logic, including Nostr integration and local notifications.

## Getting Started

### Prerequisites

- Node.js (Latest LTS)
- Rust and Cargo
- Mobile SDKs (if developing for Android/iOS)

### Installation

1. Install dependencies:

   ```bash
   npm install
   ```

2. Run development server (Desktop):

   ```bash
   npm run tauri dev
   ```

3. Run on Android:

   ```bash
   npm run android dev
   ```

## Development

### Building APK

Use the provided script to build a signed APK:

```bash
./build_apk.sh
```

### Adding UI Components

```bash
npx shadcn-ui@latest add button
```

## Tech Stack

- **Frontend**: React 19, TypeScript, Tailwind CSS, Shadcn UI
- **Backend**: Tauri v2, Rust
- **Protocol**: Nostr (NIP-52)
- **State Management**: Zustand, React Query
