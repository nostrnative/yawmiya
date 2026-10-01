#!/usr/bin/env bash
# Sync the vendored Nostr core from the upstream nostrnative checkout.
#
# The app vendors a slice of tauri-plugin-nostrnative (keys, bunker, calendar,
# profile, messages) under src-tauri/src/nostr so CI can build without a sibling
# checkout. Fix bugs upstream, then run this script to pull them in.
#
# Usage: scripts/sync-nostrnative.sh [path/to/nostrnative]
set -euo pipefail
SRC="${1:-$(dirname "$0")/../../nostrnative}"
DEST="$(dirname "$0")/../src-tauri/src/nostr"
FILES=(
  utils.rs keys.rs bunker.rs profile.rs messages.rs
  calendar/mod.rs calendar/rsvp.rs calendar/calendar_sync.rs
)
for f in "${FILES[@]}"; do
  [[ -f "$SRC/src/$f" ]] || { echo "missing $SRC/src/$f" >&2; exit 1; }
  sed 's/crate::/crate::nostr::/g' "$SRC/src/$f" > "$DEST/$f"
  echo "synced $f"
done
# models.rs and commands.rs are app-specific subsets: diff, don't overwrite.
if ! diff -q <(sed 's/crate::nostr::/crate::/g' "$DEST/models.rs") "$SRC/src/models.rs" >/dev/null; then
  echo "note: models.rs differs from upstream (expected: app keeps a subset)"
fi
# Integration test: same flow, different crate path.
mkdir -p "$(dirname "$0")/../src-tauri/tests"
sed -e 's/tauri_plugin_nostrnative::get_client_with_signer/tauri_template_lib::nostr::utils::get_client_with_signer/g' \
    -e 's/tauri_plugin_nostrnative::/tauri_template_lib::nostr::/g' \
    "$SRC/tests/nip46_flow.rs" > "$(dirname "$0")/../src-tauri/tests/nip46_flow.rs"
echo "synced tests/nip46_flow.rs"
