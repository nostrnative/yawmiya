# Android end-to-end tests

Drives the real APK on an Android emulator over `adb`, against a local relay
and a prototype NIP-46 signer (`../nostrnative/examples/dev_signer.rs`).

## What it covers

| Scenario                              | Checks                                                                                                         |
| ------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `bunker_login`                        | Paste a `bunker://` URI, one `connect` with the secret, client authorized                                      |
| `identity_page`                       | Remote-signer badge, npub matches the signer, secret never rendered                                            |
| `local_relays`                        | Relay settings: add the test relay, remove public relays                                                       |
| `create_public` / `create_private`    | Signing and NIP-44 encryption go through the signer                                                            |
| `views`                               | Week, Day, Year, Month render and show the event                                                               |
| `restart_reconnect`                   | Force-stop + relaunch reconnects **without** the secret, decrypts private events, no repeated decrypt requests |
| `cold_start_cycles`                   | Five force-stop + launch cycles with zero app crashes (guards the boot-receiver crash)                         |
| `edit_event` / `delete_event`         | Update and delete, deletion survives restart                                                                   |
| `slow_signer`                         | 6 s per request still completes                                                                                |
| `offline_signer`                      | Signer down: UI stays responsive, "queued" notice shown, event published once the signer is back               |
| `signer_denies`                       | User rejects in the signer: sticky "not saved" notice, event dropped, no crash                                 |
| `revoked_client`                      | Signer revokes the app: public data loads, private stays locked (no plaintext on disk), no crash               |
| `qr_pairing`                          | `nostrconnect://` QR decoded from the screen, signer pairs over public relays                                  |
| `local_key_account`                   | Generated nsec account works next to remote-signer accounts                                                    |
| `switch_accounts` / `remove_accounts` | Switching and removing every account, state survives restart                                                   |

## Running

Prerequisites: a booted emulator (`Pixel_9a` AVD used in development),
`python3` with `opencv-python` (QR decoding), and a release APK:

```bash
npx tauri android build --apk true --target aarch64
python3 e2e/android/run_e2e.py                 # full suite, ~25 min
python3 e2e/android/run_e2e.py --only bunker_login,create_private --no-install
python3 e2e/android/run_e2e.py --serial emulator-5554   # several devices attached
```

Screenshots, `signer.log`, `relay.log` and `report.json` land in
`e2e/android/artifacts/<timestamp>/`. The signer log shows every request the
app made (method, event kind, timing), which is the quickest way to spot
chatty or stuck flows.

## Cross-device sync (two emulators + desktop)

`cross_device.py` checks that invisible (group calendar) events reach every
device of one account. Device A logs in with the raw nsec, device B through
the dev signer (bunker); both start with no app data, so B can only learn
about A's events from the relay.

```bash
# two instances of the same AVD
emulator -avd Pixel_9a -read-only -port 5554 &
emulator -avd Pixel_9a -read-only -port 5556 &
python3 e2e/android/cross_device.py --serial-a emulator-5554 --serial-b emulator-5556 --hold
# with the --hold run still alive, assert titles on both devices:
python3 e2e/android/cross_device.py --check "Title one,Title two"
```

`--hold` keeps the relay up and writes the account nsec to the artifacts dir
so a desktop build can join the same account (`e2e/desktop/ax.js` drives the
macOS app through accessibility actions without moving the mouse). Run the
desktop binary under another name (e.g. a copy called `yawmiya-e2e`) so it
gets its own WebKit profile instead of your real one; it still shares
`~/Library/Application Support/com.hath.yawmiya`, so remove
`groups/<test pubkey>.json`, `secrets/<test pubkey>.*.secret` and
`subscription_settings.json` afterwards (`run_desktop.sh` does this, and runs
the app with `YAWMIYA_SECRET_BACKEND=file` so your keychain is never used).

## The prototype signer

```bash
cd ../nostrnative
cargo run --example dev_signer -- --local-relay 7777 --advertise ws://10.0.2.2:7777
```

It prints a `bunker://` URI with a one-time secret and remembers approved
clients in `--state` (default `./dev-signer-state`). Useful flags:
`--delay-ms`, `--deny sign_event|kind:31923`, `--auth-url`, `--revoke HEX`,
`--nostrconnect URI` (answer a QR code), `--relay-only`.

## Gotchas the suite already handles

- uiautomator writes `text='…'` with single quotes when the text contains `"`.
- Month cells collapse extra events into "+N"; presence checks use Day view.
- `ESC` closes Radix dialogs, so the keyboard is hidden with `BACK` only.
- A busy host (Spotlight indexing, builds) can stall the emulator; adb calls retry.
- Pass `--serial` when more than one device is attached.
