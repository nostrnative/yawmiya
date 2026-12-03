// Inlined from tauri-plugin-nostrnative (calendar + profile + keys + messages).
// Thin invoke wrappers preserving "<cmd>" identifiers so
// the Rust side (an in-app Tauri plugin) keeps the same command surface.

import { invoke } from '@tauri-apps/api/core';
import { withIndexerRelays } from '../relays';

// ---------- Types ----------

export interface CalendarEventRequest {
  title: string;
  description?: string;
  start: number;
  end?: number;
  location?: string;
  is_all_day: boolean;
  identifier: string; // d-tag
  reminder_minutes?: number;
  old_event_id?: string;
  calendar_id?: string;
  color?: string;
  p_tags?: string[];
  is_private?: boolean;
  parent?: string;
  freq?: string;
  until?: number;
  use_different_timestamp?: boolean;
}

export interface CalendarRequest {
  name: string;
  description?: string;
  identifier: string; // d-tag
}

export interface CalendarContactListRequest {
  identifier: string;
  contacts: string[];
  is_private: boolean;
}

export interface Contact {
  pubkey: string;
  npub?: string;
  alias?: string | null;
}

export interface UserProfile {
  pubkey: string;
  npub?: string;
  name?: string | null;
  display_name?: string | null;
  about?: string | null;
  picture?: string | null;
  banner?: string | null;
  website?: string | null;
  nip05?: string | null;
}

export interface CalendarEventResponse {
  id: string;
  pubkey: string;
  created_at: number;
  kind: number;
  tags: string[][];
  content: string;
  is_private: boolean;
  bech32?: string;
  private_tags?: string[][];
  calendar_contacts?: string[];
}

export interface PnsDerivedKeys {
  public_key: string;
  secret_key: string;
}

export interface DecryptEventRequest {
  id: string;
  pubkey: string;
  encrypted_title?: string;
  encrypted_content?: string;
  encrypted_location?: string;
}

export interface DecryptedEventFields {
  id: string;
  title?: string;
  description?: string;
  location?: string;
}

// ---------- Keys ----------

export async function hexToNpub(hex: string): Promise<string> {
  return await invoke('hex_to_npub', { hex });
}

export async function npubToHex(npub: string): Promise<string> {
  return await invoke('npub_to_hex', { npub });
}

export async function nsecToHex(nsec: string): Promise<string> {
  return await invoke('nsec_to_hex', { nsec });
}

export async function generateNewNsec(): Promise<string> {
  return await invoke('generate_new_nsec');
}

export async function parsePubkey(pubkey: string): Promise<string> {
  return await invoke('parse_pubkey', { pubkey });
}

export async function verifyNsec(
  nsec: string,
  clientNsec?: string
): Promise<string> {
  return await invoke('verify_nsec', { nsec, clientNsec });
}

// ---------- NIP-46 remote signer (bunker / nostrconnect) ----------

export interface BunkerConnection {
  /** Hex public key of the user the signer controls. */
  user_pubkey: string;
  /** Canonical bunker:// URI without the one-time secret. Persist this. */
  bunker_uri: string;
  /** Client key (nsec) that identifies this app to the signer. Persist this. */
  client_nsec: string;
}

export interface NostrConnectPairing {
  token: string;
  /** nostrconnect:// URI to render as a QR code or deep link. */
  uri: string;
  client_nsec: string;
}

export type PairingStatus =
  | { status: 'pending' }
  | ({ status: 'connected' } & BunkerConnection)
  | { status: 'failed'; error: string }
  | { status: 'unknown' };

/** Connect to a bunker:// signer (or reuse the cached session). */
export async function bunkerConnect(
  uri: string,
  clientNsec?: string
): Promise<BunkerConnection> {
  return await invoke('bunker_connect', { uri, clientNsec });
}

/** Tear down the cached session for this bunker (e.g. on logout). */
export async function bunkerDisconnect(
  uri: string,
  clientNsec?: string
): Promise<boolean> {
  return await invoke('bunker_disconnect', { uri, clientNsec });
}

/**
 * Drain https auth_url challenges the signer asked the user to open, for a
 * pairing (`token`) or a bunker login (`clientNsec`).
 */
export async function bunkerTakeAuthUrls(scope: {
  token?: string;
  clientNsec?: string;
}): Promise<string[]> {
  return await invoke('bunker_take_auth_urls', scope);
}

/** Start a client-initiated (QR code) pairing. */
export async function nostrConnectStart(
  relays: string[],
  appName?: string
): Promise<NostrConnectPairing> {
  return await invoke('nostrconnect_start', { relays, appName });
}

export async function nostrConnectPoll(token: string): Promise<PairingStatus> {
  return await invoke('nostrconnect_poll', { token });
}

export async function nostrConnectCancel(token: string): Promise<void> {
  return await invoke('nostrconnect_cancel', { token });
}

// ---------- Calendar ----------

export async function deriveCalendarKeys(
  deviceKeyHex: string
): Promise<PnsDerivedKeys> {
  return await invoke('derive_calendar_keys', {
    deviceKeyHex,
  });
}

export async function fetchCalendarEvents(
  pubkey: string,
  key: string | undefined,
  relays: string[],
  rangeStart?: number,
  rangeEnd?: number,
  authors?: string[],
  clientNsec?: string,
  filters?: unknown[]
): Promise<CalendarEventResponse[]> {
  return await invoke('fetch_calendar_events', {
    pubkey,
    key,
    relays,
    rangeStart,
    rangeEnd,
    authors,
    clientNsec,
    filters,
  });
}

export async function publishBatchCalendarEvents(
  key: string,
  relays: string[],
  events: CalendarEventRequest[],
  clientNsec?: string
): Promise<string[]> {
  return await invoke('publish_batch_calendar_events', {
    key,
    relays,
    events,
    clientNsec,
  });
}

export async function publishCalendarEvent(
  key: string,
  relays: string[],
  eventData: CalendarEventRequest,
  clientNsec?: string
): Promise<string> {
  return await invoke('publish_calendar_event', {
    key,
    relays,
    eventData,
    clientNsec,
  });
}

export async function deleteCalendarEvent(
  key: string,
  relays: string[],
  eventIds: string[],
  clientNsec?: string
): Promise<string> {
  return await invoke('delete_calendar_event', {
    key,
    relays,
    eventIds,
    clientNsec,
  });
}

export async function fetchCalendars(
  pubkey: string,
  relays: string[]
): Promise<CalendarEventResponse[]> {
  return await invoke('fetch_calendars', { pubkey, relays });
}

export async function publishCalendar(
  key: string,
  relays: string[],
  calendar: CalendarRequest,
  clientNsec?: string
): Promise<string> {
  return await invoke('publish_calendar', {
    key,
    relays,
    calendar,
    clientNsec,
  });
}

export async function deleteCalendar(
  key: string,
  relays: string[],
  identifier: string,
  clientNsec?: string
): Promise<string> {
  return await invoke('delete_calendar', {
    key,
    relays,
    identifier,
    clientNsec,
  });
}

export async function fetchCalendarContactLists(
  pubkey: string,
  key: string | undefined,
  relays: string[],
  clientNsec?: string
): Promise<CalendarEventResponse[]> {
  return await invoke('fetch_calendar_contact_lists', {
    pubkey,
    key,
    relays,
    clientNsec,
  });
}

export async function publishCalendarContactList(
  key: string,
  relays: string[],
  request: CalendarContactListRequest,
  clientNsec?: string
): Promise<string> {
  return await invoke('publish_calendar_contact_list', {
    key,
    relays,
    request,
    clientNsec,
  });
}

export async function decryptPrivateEvents(
  key: string,
  relays: string[],
  events: DecryptEventRequest[],
  clientNsec?: string
): Promise<DecryptedEventFields[]> {
  return await invoke('decrypt_private_events', {
    key,
    relays,
    events,
    clientNsec,
  });
}

// ---------- RSVP ----------

export async function fetchRsvps(
  eventCoordinate: string,
  relays: string[]
): Promise<CalendarEventResponse[]> {
  return await invoke('fetch_rsvps', {
    eventCoordinate,
    relays,
  });
}

export async function fetchUserRsvps(
  pubkey: string,
  relays: string[]
): Promise<CalendarEventResponse[]> {
  return await invoke('fetch_user_rsvps', {
    pubkey,
    relays,
  });
}

export async function fetchReceivedRsvps(
  pubkey: string,
  relays: string[]
): Promise<CalendarEventResponse[]> {
  return await invoke('fetch_received_rsvps', {
    pubkey,
    relays,
  });
}

export async function publishRsvp(
  key: string,
  relays: string[],
  eventCoordinate: string,
  status: string,
  eventAuthor?: string,
  clientNsec?: string,
  fb?: string,
  content?: string
): Promise<string> {
  return await invoke('publish_rsvp', {
    key,
    relays,
    eventCoordinate,
    status,
    eventAuthor,
    clientNsec,
    fb,
    content,
  });
}

// ---------- Profile ----------

/** Profiles (kind 0) from `relays` plus the indexer relays. */
export async function fetchProfiles(
  pubkeys: string[],
  relays: string[]
): Promise<UserProfile[]> {
  return await invoke('fetch_profiles', {
    pubkeys,
    relays: withIndexerRelays(relays),
  });
}

/** Relays an account advertises (NIP-65 kind 10002, NIP-17 kind 10050). */
export interface AccountRelayLists {
  nip65Relays: string[];
  /** The NIP-65 relays the account reads from (read marker or no marker). */
  nip65ReadRelays: string[];
  inboxRelays: string[];
  /** Relays of these lists that refused a connection when fetched. */
  unreachableRelays: string[];
}

export async function fetchRelayLists(
  pubkey: string,
  relays: string[]
): Promise<AccountRelayLists> {
  return await invoke('fetch_relay_lists', { pubkey, relays });
}

export interface RelayBroadcastResult {
  relay: string;
  /** Events the relay already held (same or newer version). */
  alreadyHad: number;
  /** Events the relay was missing and was sent (all when `checkFailed`). */
  sent: number;
  accepted: number;
  failed: number;
  /** The relay could not be checked, so it was sent every event. */
  checkFailed: boolean;
}

export interface BroadcastSummary {
  eventsFound: number;
  relays: RelayBroadcastResult[];
}

/**
 * Re-send the account's own signed calendar events, RSVPs, deletions and
 * relay lists found on `sourceRelays` to each relay in `targetRelays` that
 * is missing them, unchanged (no signing).
 */
export async function broadcastAccountEvents(
  pubkey: string,
  sourceRelays: string[],
  targetRelays: string[]
): Promise<BroadcastSummary> {
  return await invoke('broadcast_account_events', {
    pubkey,
    sourceRelays,
    targetRelays,
  });
}

export async function fetchContactList(
  pubkey: string,
  relays: string[]
): Promise<Contact[]> {
  return await invoke('fetch_contact_list', {
    pubkey,
    relays,
  });
}

export async function updateContactList(
  nsec: string,
  relays: string[],
  contacts: Contact[],
  clientNsec?: string
): Promise<string> {
  return await invoke('update_contact_list', {
    nsec,
    relays,
    contacts,
    clientNsec,
  });
}

// ---------- Messages ----------

export async function sendDirectMessage(
  nsec: string,
  receiverPubkey: string,
  message: string,
  relays: string[],
  clientNsec?: string
): Promise<string> {
  return await invoke('send_direct_message', {
    nsec,
    receiverPubkey,
    message,
    relays,
    clientNsec,
  });
}
