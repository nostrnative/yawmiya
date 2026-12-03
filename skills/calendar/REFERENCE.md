# Calendar wire reference

Ground truth: `src-tauri/src/nostr/calendar/{mod.rs,rsvp.rs}`, `src-tauri/src/groups/`,
`src/lib/nostr-utils.ts`, `src/components/EditEventModal.tsx`, `src/hooks/`.
"App field" = `ParsedEvent` (read side) / `CalendarEventRequest` (write side).

## Kinds

| Kind  | What                                                                       | Replaceable key                           | Author            |
| ----- | -------------------------------------------------------------------------- | ----------------------------------------- | ----------------- |
| 31922 | All-day (date) event                                                       | `pubkey`+`d`                              | organizer         |
| 31923 | Timed event                                                                | `pubkey`+`d`                              | organizer         |
| 31924 | Calendar (collection)                                                      | `pubkey`+`d`                              | owner             |
| 31925 | RSVP                                                                       | `pubkey`+`d` (random per RSVP, see below) | invitee           |
| 5     | Deletion (NIP-09)                                                          | -                                         | original author   |
| 30000 | Calendar contact / email lists (`d` = `calendar-*`)                        | `pubkey`+`d`                              | owner             |
| 30078 | Group ("invisible"/private-calendar) entries, group meta, user group index | `pubkey`+`d`                              | group key / owner |
| 4     | "Send reminder" DM (NIP-44 content, app quirk)                             | -                                         | sender            |
| 9734  | Zap request (NIP-57, to the event author)                                  | -                                         | zapper            |

## Calendar event tags (31922 / 31923), in the order the app writes them

| Tag                                                                                                                     | Format                                                                                                            | App field                                                  | Written when                                               |
| ----------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- | ---------------------------------------------------------- |
| `d`                                                                                                                     | lowercase UUIDv4 (`crypto.randomUUID()`)                                                                          | `identifier`                                               | always; keep it on update                                  |
| `start`                                                                                                                 | 31923: unix seconds string. 31922: `YYYY-MM-DD`                                                                   | `start` (31922 read as UTC midnight)                       | always                                                     |
| `D`                                                                                                                     | `floor(start/86400)`; second `D` = `floor(end/86400)` if a different day                                          | - (query bucket)                                           | 31923 only                                                 |
| `private`                                                                                                               | `"true"`                                                                                                          | `isPrivate`                                                | private events only, placed before `title`                 |
| `title`                                                                                                                 | plain text, or NIP-44 ciphertext if private                                                                       | `title`                                                    | always                                                     |
| `end`                                                                                                                   | same format as `start`. **31922: INCLUSIVE last day** (app quirk; NIP-52 says exclusive); single-day = start date | `end`                                                      | timed: when set (UI always sets); all-day: always          |
| `location`                                                                                                              | plain text; private: NIP-44 ciphertext, or `""` if empty                                                          | `location`                                                 | always (may be `""`)                                       |
| `reminder`                                                                                                              | minutes before start (UI: 15, 60, 1440, 10080 or custom)                                                          | `reminderMinutes`                                          | only if > 0. Local desktop notification only               |
| `color`                                                                                                                 | `#rrggbb` (UI presets e.g. `#ef4444`, `#3b82f6`)                                                                  | `color`                                                    | if chosen                                                  |
| `p`                                                                                                                     | 64-hex pubkey, one tag per invitee                                                                                | `invitees`                                                 | public events only (UI drops invitees of private events)   |
| `parent`                                                                                                                | UUID shared by all occurrences of a series                                                                        | `parent`                                                   | recurring                                                  |
| `freq`                                                                                                                  | `daily`\|`weekly`\|`monthly`\|`yearly`                                                                            | `freq`                                                     | recurring                                                  |
| `until`                                                                                                                 | unix seconds of UTC midnight of the "repeat until" date                                                           | `until`                                                    | recurring with an end                                      |
| `start_tzid`                                                                                                            | IANA zone, UI default `UTC`                                                                                       | `startTzid`                                                | 31923 only                                                 |
| `end_tzid`                                                                                                              | IANA zone, defaults to `start_tzid`                                                                               | `endTzid`                                                  | 31923 only                                                 |
| `created_at`                                                                                                            | real publish unix time                                                                                            | -                                                          | only with the `useDifferentTimestamp` setting (see quirks) |
| `a`                                                                                                                     | `31924:<author hex>:<calendar d>`                                                                                 | `calendarIds` (3rd segment)                                | if assigned to a calendar                                  |
| `email_notification`, `email_method` (`smtp`\|`llm`\|`service`\|`none`), `email_service_payment` (`ecash`\|`lightning`) | -                                                                                                                 | `emailNotifications`, `emailMethod`, `emailServicePayment` | **read only**: parsed, never written by the current app    |

`content` = description (Markdown, rendered in the UI). A `description` tag, if present,
overrides content on read. Readers clamp `end < start` to `end = start`. The UI also shows a
timed event as all-day when it spans ≥ 24 h and starts at local midnight.

### Times and time zones

- Timed: the UI reads the wall-clock date/time **in `start_tzid`** (end in `end_tzid`), converts
  to unix seconds, and stores the zone names. Convert with the zone, not the machine's local time.
- All-day: dates only, no tz tags, no `D` tags.

### Quirks to respect

- **created_at quirk**: with the (persisted, UI-hidden, default off) `useDifferentTimestamp`
  setting the app signs `created_at = start` and stores the real time in a `["created_at", t]`
  tag. Replaceable resolution still uses the event's `created_at`, so such an update only
  wins if its start moved later (equal start: lowest id wins). Agents should publish with the
  real current time and no `created_at` tag; never "fix" others' events.
- **Identity**: the app de-duplicates by `d` alone (newest `created_at`), even across both
  kinds. Editing timed↔all-day republishes the same `d` under the other kind and does not
  delete the old one. Resolve per `(pubkey, d)` across 31922+31923; when you change the kind,
  also delete the old-kind version.
- **Replaceable resolution**: newest `created_at`; tie → lexically lowest `id`.

## Recurrence

No RRULE. The UI materializes occurrences (limit: `until`, else 12 months, capped at 5 years
ahead) as separate events, each with a **new `d`**, all sharing `parent`, `freq`, `until`.
Monthly/yearly use calendar arithmetic (`date-fns addMonths/addYears`). Editing one occurrence
keeps `parent`, drops `freq`/`until`. "Delete this and future" = kind 5 for every occurrence
with the same `parent` and `start >=` the chosen one. Changing freq/until starts a new
`parent` UUID. Quirk: the app's "update this and future" republishes a new series (first
occurrence keeps its `d`) but does not delete the old future occurrences; an agent doing
this should delete them explicitly.

## Private events (self-encrypted)

- `["private","true"]`; `title` tag, `content`, non-empty `location` are each NIP-44 v2
  ciphertext **from the author to the author's own pubkey** (conversation key = ECDH(author sk,
  author pk)). Empty title/description are encrypted as `" "`.
- Only the author's key (or the author's NIP-46 bunker) can read or write them. An agent
  with its own key cannot decrypt the owner's private events and must show them as
  "Private Event" with schedule only. Never ask for the owner's nsec.
- Old format: decrypted content may be JSON `{"title","description"}`; then it wins.
- Private events carry no `p` tags (no invitations, no RSVPs).

## Invitations

Invite = republish the event with a `p` tag per invitee; uninvite = republish without it.
Invitees are not notified otherwise. The app sends events with `p` tags (and their deletions)
to the author's relays **plus** up to 3 relays per recipient (NIP-65 read relays, then NIP-17
inbox relays, max 15 extra).

## RSVP (31925)

Tags, in order: `["a","<31922|31923>:<organizer hex>:<d>"]` (or `["e",<id>]` for a non-addressable
target), `["status","accepted"|"tentative"|"declined"]`, optional `["fb","free"|"busy"]`
(**omitted when declined**), `["p",<organizer hex>]`, `["d",<random 64-hex>]`. `content` =
optional note. The app generates a new random `d` for every RSVP, so RSVPs accumulate; the
**latest `created_at` per (RSVP author, target) wins** (tie → lowest id). No RSVP = unanswered.
Queries: by target `{"kinds":[31925],"#a":[coord]}`; mine `{"kinds":[31925],"authors":[me]}`;
received `{"kinds":[31925],"#p":[me]}`.

## Deletion (kind 5)

- App, events: `{"kind":5,"content":"","tags":[["e",<id>],...]}` (e form only, latest id).
- App, calendars: `[["a","31924:<me>:<d>"],["k","31924"]]`.
- Skill writes for events: `e` (current id) **and** `a` (`kind:pubkey:d`) **and** `k`. Both
  forms are needed: `a` covers versions you have not seen, `e` covers versions whose
  `created_at` is in the future (created_at quirk).
- Readers: a deletion counts only if its author equals the target's author (`e`) or the
  coordinate's pubkey (`a`); `a` removes versions with `created_at <=` the deletion's.
  The app does not filter by kind 5 itself (it only uses them as a realtime refresh
  trigger); it relies on relays dropping deleted events. Many relays do not.

## Calendars (31924)

`{"kind":31924,"content":"","tags":[["d",uuid],["name",n],["description",desc]]}`. Membership
lives on the events (`a` tag), not in the calendar event. Rename = republish same `d`.

## Contact lists (30000)

`d` ∈ `calendar-contacts-public`, `calendar-contacts-private`, `calendar-emails-public`,
`calendar-emails-private`. Public: one `["p", value]` per entry (emails also go in `p`!).
Private: no entry tags; `content` = NIP-44 (self) of JSON `[["p",v],...]`.

## Group calendars ("invisible events", kind 30078)

Each private calendar has its own keypair. Readable/writable **only with the group secret**.

- Entry: outer kind 30078 signed by the **group key**, single tag
  `["d", hex(HMAC-SHA256(key=group_sk bytes, "ev:"+identifier))]`, `content` = NIP-44
  (group sk → group pk) of `{"v":1,"inner":<signed 31922/31923>,"deleted":false,"updated_at_ms":ms}`.
  Inner event is signed by the member (must be in the group's member/former list), is never
  published in clear, has plaintext title/description/location, no `D`/`private` tags, and its
  `d` must hash to the outer `d`. Outer `created_at = max(now, previous + 1)`.
- Delete = same outer `d` with `{"v":1,"inner":null,"deleted":true,"identifier":id,"updated_at_ms":ms}`.
- Meta: outer `d` = HMAC(group_sk, "meta"); inner kind 30078 signed by an admin with
  `d=nostr-calendar:group-meta:<group pk>` and JSON `{v,name,epoch,members:[{pubkey,role}],former,created_by,prev_group_pk?,closed}`.
- Group secrets: the owner's index, kind 30078 `d=nostr-calendar:groups:v1`, NIP-44
  self-encrypted (owner key only). Shares to members: NIP-59 gift wrap (1059) whose rumor is
  kind 30078 `d=nostr-calendar:group-key`, content `{v,group_pk,group_sk,epoch,name,invited_by,prev_group_pk?}`.
  Removing a member rotates the key (new group, old meta `closed`).
- An agent can operate a group calendar only after receiving its own key share; it can never
  read the owner's personal group (secret is in the owner-encrypted index).

## Other UI actions

- **Send reminder**: kind 4, `["p",recipient]`, content NIP-44 (not NIP-04) to recipient. Email
  reminders go through the app backend (SMTP/LLM/service), not Nostr.
- **Zap**: NIP-57 zap request (kind 9734) to the event author with `e` = event id, then the
  author's LNURL callback. Needs a Lightning wallet; out of scope for plain signers.
- **Fetch filters the app uses**: `{"kinds":[31923],"authors":A,"#D":[days]}`,
  `{"kinds":[31922],"authors":A,"#start":[dates]}`, `{"kinds":[31922,31923],"#p":[me]}`,
  `{"kinds":[31922,31923],"#a":["31924:me:cal"]}`; `A` = me + selected contacts.
- Not in the app: images, geohash, RRULE, auto-accept of invitations, per-invitee roles.
