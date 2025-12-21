# Tauri v2 + React 19 Template

This template works out-of-the-box for cross-platform development (Desktop & Mobile).

## Project Structure

- `src/app`: Main application logic, providers, routing.
- `src/features`: Feature-based architecture (hooks, api, components per feature).
- `src/components`: Shared UI components (Shadcn UI).
- `src/lib`: Utilities and libraries.
- `src-tauri/commands`: Modular Rust commands.
- `src-tauri/capabilities`: Tauri v2 security capabilities.

## Getting Started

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

## Building APK

Use the provided script to build a signed APK:

```bash
./build_apk.sh
```

## Adding Shadcn Components

```bash
npx shadcn-ui@latest add button
```

## State Management

- **UI State**: Uses `zustand` (setup in `src/stores`).
- **Server State**: Uses `react-query` (setup in `src/app/App.tsx`).
