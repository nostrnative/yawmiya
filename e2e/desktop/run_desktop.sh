#!/bin/zsh
# Desktop leg of the cross-device test (macOS).
#
# Joins the account of a running `cross_device.py --hold` session, checks the
# events created on the emulators are shown, creates one invisible event, and
# cleans up. Drives the app through accessibility actions and per-process key
# events only (no mouse, no global keystrokes).
#
#   e2e/desktop/run_desktop.sh <hold-artifacts-dir> "<expected title>[,...]" "<new title>"
set -euo pipefail
ART=$1; EXPECT=$2; NEW=$3
HERE=${0:A:h}; ROOT=${HERE:h:h}
WORK=$(mktemp -d); APP=yawmiya-e2e; RELAY=ws://127.0.0.1:7777
AS="$HOME/Library/Application Support/com.hath.yawmiya"

swiftc -O "$HERE/typepid.swift" -o "$WORK/typepid"
swiftc -O "$HERE/winid.swift" -o "$WORK/winid"
# A different binary name gives WKWebView its own profile, so the real
# ~/Library/WebKit/yawmiya (your accounts) is never touched.
cp "$ROOT/src-tauri/target/debug/yawmiya" "$WORK/$APP"
NSEC=$(cat "$ART/nsec.txt")
PUBHEX=$(nak key public "$(nak decode "$NSEC" </dev/null)" </dev/null)

ax() { osascript -l JavaScript "$HERE/ax.js" $APP "$@"; }
shot() { screencapture -x -o -l "$("$WORK/winid" $APP | head -1)" "$ART/desktop-$1.png"; }
fail() { echo "[FAIL] $1"; shot fail || true; exit 1; }
cleanup() {
  pkill -f "$WORK/$APP" || true
  rm -rf "$HOME/Library/WebKit/$APP" "$HOME/Library/Caches/$APP" "$WORK"
  rm -f "$AS/groups/$PUBHEX.json" "$AS/subscription_settings.json" "$AS/secrets/$PUBHEX".*.secret
  rmdir "$AS/groups" "$AS/secrets" 2>/dev/null || true
}
trap cleanup EXIT

# File secret backend: an unsigned test build must never touch the keychain.
YAWMIYA_SECRET_BACKEND=file "$WORK/$APP" >"$ART/desktop-app.log" 2>&1 &
PID=$!
for _ in {1..30}; do ax texts 2>/dev/null | grep -q "Connect Identity" && break; sleep 1; done

# Login with the account's nsec.
ax focus 0 >/dev/null; "$WORK/typepid" $PID "$NSEC"; ax press "Connect Identity" >/dev/null
for _ in {1..30}; do ax texts | grep -q "All Events" && break; sleep 1; done
ax texts | grep -q "All Events" || fail "login"

# Relays: only the test relay.
ax press "" 4 >/dev/null; sleep 2            # menu → settings
ax press "Sync & Data" >/dev/null; sleep 2
ax focus 2 >/dev/null; "$WORK/typepid" $PID "$RELAY"; ax press Add >/dev/null; sleep 2
for r in wss://relay.damus.io wss://nos.lol wss://relay.primal.net wss://relay.0xchat.com; do
  ax pressafter $r >/dev/null; sleep 1
done
shot relays
ax texts | grep -qF "$RELAY" || fail "test relay not added"
ax press "" 0 >/dev/null; sleep 2; ax press "" 0 >/dev/null; sleep 2   # back to the calendar
# The events query is not keyed on relays, so refresh after switching them.
ax press "" 0 >/dev/null; sleep 6                                        # refresh

for t in ${(s:,:)EXPECT}; do
  ok=0; for _ in {1..20}; do ax texts | grep -qF "$t" && { ok=1; break; }; sleep 2; done
  [[ $ok == 1 ]] && echo "[PASS] desktop shows '$t'" || fail "desktop missing '$t'"
done
shot synced

# Create an invisible event.
ax press "" 11 >/dev/null; sleep 2           # "+"
ax pressafter "Visible on Nostr" >/dev/null; sleep 1
ax texts | grep -q "Encrypted, synced to all your devices" || fail "invisible toggle"
ax focus 0 >/dev/null; "$WORK/typepid" $PID "$NEW"; ax press Create >/dev/null
ok=0; for _ in {1..20}; do ax texts | grep -qF "$NEW" && { ok=1; break; }; sleep 2; done
[[ $ok == 1 ]] && echo "[PASS] desktop created '$NEW'" || fail "create '$NEW'"
shot created

public=$(nak req -k 31922 -k 31923 $RELAY </dev/null 2>/dev/null | wc -l | tr -d ' ')
leaks=$(nak req -k 30078 $RELAY </dev/null 2>/dev/null | grep -cF "$NEW" || true)
[[ $public == 0 && $leaks == 0 ]] && echo "[PASS] relay holds only ciphertext" || fail "relay leak (public=$public plaintext=$leaks)"

# The synced personal calendar is listed under Settings > Private Calendars.
ax press "" 4 >/dev/null; sleep 2
ax press "Private Calendars" >/dev/null; sleep 5
ax texts | grep -q "Personal" && echo "[PASS] Private Calendars lists the synced calendar" || fail "Private Calendars page"
shot groups
