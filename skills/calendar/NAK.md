# nak adapter

Every command below was run against a local `nak serve` relay with throwaway keys
(see "Verification"). Requires `nak`, `jq`, `node` (for `scripts/`).

## Setup

```sh
RELAY="wss://relay.example"          # the user's relays; several may be listed
S=skills/calendar/scripts
SIGNER="bunker://..."                # the signer the user configured; never an nsec you were handed in chat
ME=$(nak decode npub1...)            # npub -> hex (also: nak key public <sec>)
```

`--sec` accepts a bunker URL (NIP-46), so the owner's key never has to be on disk. Bunker
secrets are single-use: pin one client key for all calls (`--connect-as "$CLIENT_KEY"` or
`NOSTR_CLIENT_KEY`), otherwise the second call fails with `unauthorized`. Known bug in the
tested nak build: `nak decrypt --sec bunker://...` sends `nip44_encrypt` and returns new
ciphertext; decrypt via another NIP-46 client (nostr-tools `BunkerSigner`, nostr-sdk
`NostrConnect`) or check the output is not base64. Build
events as **JSON on stdin** (`... | nak event --sec "$SIGNER" "$RELAY"`): `-t name=value`
splits values on `;`, which corrupts titles and descriptions. Use `jq --arg` to embed
untrusted text. Drop the relay argument to sign without publishing (dry run, show the user).

## Read

```sh
# everything of one npub (owned events, invitations, calendars, RSVPs, deletions, lists)
{ nak req -k 31922 -k 31923 -k 31924 -k 31925 -k 5 -a "$ME" "$RELAY"
  nak req -k 31922 -k 31923 -t p="$ME" "$RELAY"
  nak req -k 30000 -a "$ME" "$RELAY"; } 2>/dev/null | node $S/parse-events.mjs > cal.json
jq '.events[] | {title, start, end, startTzid, invitees, isPrivate}' cal.json

# latest version of one event (no #p!); lowest id breaks created_at ties
nak req -k 31923 -a "$ORG" -t d="$D" "$RELAY" | jq -s 'sort_by(-.created_at, .id)[0]'

# deletions of it by its author, both forms
nak req -k 5 -a "$ORG" -t e="$ID" "$RELAY"
nak req -k 5 -a "$ORG" -t a="31923:$ORG:$D" "$RELAY"

# RSVPs: for an event / mine / received
nak req -k 31925 -t a="31923:$ORG:$D" "$RELAY" | node $S/parse-events.mjs | jq .rsvps
nak req -k 31925 -a "$ME" "$RELAY"
nak req -k 31925 -t p="$ME" "$RELAY"

# view-range queries the app uses
nak req -k 31923 -a "$ME" -t D=20799 "$RELAY"            # floor(unix/86400)
nak req -k 31922 -a "$ME" -t start=2026-12-14 "$RELAY"
nak req -k 31922 -k 31923 -t a="31924:$ME:$CAL" "$RELAY"   # one calendar

# private event fields: ONLY with the author's own signer
nak decrypt --sec "$SIGNER" -p "$ME" "$CIPHERTEXT"
```

## Create

```sh
# timed (31923): wall time in start_tzid -> unix (e.g. TZ=Europe/Berlin date -j -f ... +%s)
jq -nc --arg t "$TITLE" --arg desc "$DESC" '{title:$t, description:$desc,
  start:1797066000, end:1797069600, startTzid:"Europe/Berlin", location:"Room 1",
  reminderMinutes:15, color:"#3b82f6"}' \
  | node $S/build-event.mjs | nak event --sec "$SIGNER" "$RELAY"

# all-day (31922), endDate is the INCLUSIVE last day
jq -nc '{title:"Offsite", startDate:"2026-12-14", endDate:"2026-12-15", isAllDay:true}' \
  | node $S/build-event.mjs | nak event --sec "$SIGNER" "$RELAY"

# private: encrypt to yourself first, then pass ciphertext
CT_T=$(nak encrypt --sec "$SIGNER" -p "$ME" "$TITLE")
CT_D=$(nak encrypt --sec "$SIGNER" -p "$ME" "${DESC:- }")
jq -nc --arg t "$CT_T" --arg c "$CT_D" '{title:$t, description:$c, start:1797152400,
  end:1797156000, isPrivate:true, location:""}' \
  | node $S/build-event.mjs | nak event --sec "$SIGNER" "$RELAY"

# calendar (31924)
jq -nc --arg d "$(uuidgen | tr A-Z a-z)" '{kind:31924, content:"",
  tags:[["d",$d],["name","Work"],["description","Work stuff"]]}' \
  | nak event --sec "$SIGNER" "$RELAY"
```

## Update / invite / uninvite / move to calendar

Fetch the latest version, change fields, republish with the **same `d`** and all fields
(replacement, not patch):

```sh
nak req -k 31923 -a "$ME" -t d="$D" "$RELAY" | jq -s 'sort_by(-.created_at, .id)[0]' > cur.json
jq -c --arg g "$GUEST" --arg cal "$CAL" --arg me "$ME" '
  {identifier:(.tags[]|select(.[0]=="d")[1]), title:"Planning v2", description:.content,
   start:((.tags[]|select(.[0]=="start")[1])|tonumber), end:((.tags[]|select(.[0]=="end")[1])|tonumber),
   startTzid:"Europe/Berlin", location:"Room 2", reminderMinutes:15, color:"#3b82f6",
   invitees:[$g], calendarId:$cal, pubkey:$me}' cur.json \
  | node $S/build-event.mjs | nak event --sec "$SIGNER" "$RELAY"

# uninvite: same event minus the p tag
jq -c '.tags |= map(select(.[0]!="p")) | {kind,content,tags}' cur.json \
  | nak event --sec "$SIGNER" "$RELAY"
```

Also publish invitation changes to each invitee's read relays
(`nak req -k 10002 -a "$GUEST" <indexer>`; `read`/unmarked `r` tags, max 3).

## RSVP (as the invitee, with the invitee's own signer)

```sh
COORD="31923:$ORG:$D"   # after re-validating: latest by author+kind+d, not deleted, I'm in p
jq -nc --arg a "$COORD" --arg p "$ORG" --arg d "$(nak key public "$(nak key generate)")" \
  --arg note "$NOTE" '{kind:31925, content:$note,
  tags:[["a",$a],["status","accepted"],["fb","busy"],["p",$p],["d",$d]]}' \
  | nak event --sec "$SIGNER" "$RELAY"
# status: accepted | tentative | declined (omit fb when declined)
```

## Delete

```sh
# event: current id + coordinate + kind
jq -nc --arg e "$ID" --arg a "31923:$ME:$D" \
  '{kind:5, content:"", tags:[["e",$e],["a",$a],["k","31923"]]}' | nak event --sec "$SIGNER" "$RELAY"
# calendar (app form)
jq -nc --arg a "31924:$ME:$CAL" '{kind:5, content:"", tags:[["a",$a],["k","31924"]]}' \
  | nak event --sec "$SIGNER" "$RELAY"
```

## Reminder DM (kind 4, NIP-44 content)

```sh
jq -nc --arg c "$(nak encrypt --sec "$SIGNER" -p "$TO" "$MSG")" --arg p "$TO" \
  '{kind:4, content:$c, tags:[["p",$p]]}' | nak event --sec "$SIGNER" "$RELAY"
```

## Group calendar entry (only with a group secret you legitimately hold)

```sh
GD=$(printf 'ev:%s' "$ID" | openssl dgst -sha256 -mac HMAC -macopt hexkey:"$GSK" | awk '{print $NF}')
INNER=$(echo "$TEMPLATE" | nak event --sec "$SIGNER")            # signed, NOT published
PAYLOAD=$(jq -nc --argjson i "$INNER" --argjson ms "$(($(date +%s)*1000))" \
  '{v:1, inner:$i, deleted:false, updated_at_ms:$ms}')
jq -nc --arg d "$GD" --arg c "$(nak encrypt --sec "$GSK" -p "$GPK" "$PAYLOAD")" \
  '{kind:30078, content:$c, tags:[["d",$d]]}' | nak event --sec "$GSK" "$RELAY"
# read: nak req -k 30078 -a "$GPK" "$RELAY"; nak decrypt --sec "$GSK" -p "$GPK" "$CONTENT"
```

## Other clients

Same templates work anywhere: nostr-tools (`finalizeEvent`, `nip44.v2`, `SimplePool.querySync`),
nostr-sdk (`EventBuilder::new(kind, content).tags(..)`, `Filter`), NDK, or raw NIP-01
`["REQ", sub, filter]` / `["EVENT", event]` over a websocket. `scripts/*.mjs` are plain
Node (no deps) and read/write JSON, so they pipe into any of them.

## Verification

2026-12-03, `nak serve --hostname 127.0.0.1` with keys from `nak key generate`, nak "debug"
build: 50/51 checks passed (the failure is the bunker-decrypt bug above): npub decode; create timed/all-day/private/calendar; fetch+parse;
update replaces (1 version on relay); invite (`p`) and calendar (`a`); `#p` discovery then
re-validation without `#p` + both deletion forms; guest RSVP accepted→tentative (latest
wins, 1 per pubkey); received RSVPs via `#p`; private title decrypts only with owner key;
uninvite; delete (`e`+`a`+`k`) and calendar delete; deleted event absent after parse even
when the relay still serves it; forged deletion by another key ignored; the app's own
`parseNostrEvent`/`parseRSVP`/`parseCalendar` give identical fields; `nak verify` on all
events; group entry seal/open + HMAC `d`; kind-4 reminder DM; `#D`/`#start`/`#a` view
queries; the combined read pipeline; event signing and NIP-44 encrypt through `nak bunker`.
