import { NostrEvent } from './api';

export interface ParsedEvent {
  id: string;
  title: string;
  description: string;
  start: number;
  end?: number;
  location?: string;
  isAllDay: boolean;
  identifier: string;
  reminderMinutes?: number;
  createdAt: number;
  kind: number;
  calendarIds: string[];
  color?: string;
  pubkey: string;
  invitees: string[];
  isPrivate: boolean;
  parent?: string;
  freq?: string;
  until?: number;
  startTzid?: string;
  endTzid?: string;
  emailNotifications?: string[];
  emailMethod?: 'smtp' | 'llm' | 'service' | 'none';
  emailServicePayment?: 'ecash' | 'lightning';
  rawTags: string[][];
  isPending?: boolean;
  oldEventId?: string;
  is_invisible?: boolean;
  /** Private calendar (group pubkey) of an invisible event. */
  groupPk?: string;
  needsDecryption?: boolean;
}

export interface ParsedCalendar {
  id: string;
  name: string;
  description: string;
  identifier: string;
  eventCoordinates: string[];
}

export interface ParsedRSVP {
  id: string;
  pubkey: string;
  status: 'accepted' | 'declined' | 'tentative';
  eventId: string;
  createdAt: number;
  fb?: 'free' | 'busy';
  content?: string;
}

export function parseNostrEvent(event: NostrEvent): ParsedEvent {
  let title = '';
  let start = 0;
  let end: number | undefined;
  let location = '';
  let identifier = '';
  let reminderMinutes: number | undefined;
  let color: string | undefined;
  const calendarIds: string[] = [];
  const invitees: string[] = [];
  let parent: string | undefined;
  let freq: string | undefined;
  let until: number | undefined;
  let startTzid: string | undefined;
  let endTzid: string | undefined;
  const emailNotifications: string[] = [];
  let emailMethod: 'smtp' | 'llm' | 'service' | 'none' | undefined;
  let emailServicePayment: 'ecash' | 'lightning' | undefined;

  // Collect all tag sources: public tags first, then private tags override
  const allTags = [...event.tags];
  if (event.is_private && event.private_tags) {
    allTags.push(...event.private_tags);
  }

  let description = '';

  for (const tag of allTags) {
    const [tagName, value] = tag;
    if (tagName === 'title') title = value;
    if (tagName === 'color') color = value;
    if (tagName === 'start') {
      // NIP-52: kind 31922 uses YYYY-MM-DD strings, kind 31923 uses unix timestamps
      if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
        // Date string → convert to unix timestamp at midnight UTC
        start = Math.floor(new Date(value + 'T00:00:00Z').getTime() / 1000);
      } else {
        start = parseInt(value);
      }
    }
    if (tagName === 'end') {
      if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
        // Date string → convert to unix timestamp at midnight UTC
        end = Math.floor(new Date(value + 'T00:00:00Z').getTime() / 1000);
      } else {
        end = parseInt(value);
      }
    }
    if (tagName === 'location') location = value;
    if (tagName === 'd') identifier = value;
    if (tagName === 'reminder') reminderMinutes = parseInt(value);
    if (tagName === 'parent') parent = value;
    if (tagName === 'freq') freq = value;
    if (tagName === 'until') until = parseInt(value);
    if (tagName === 'start_tzid') startTzid = value;
    if (tagName === 'end_tzid') endTzid = value;
    if (tagName === 'email_notification') emailNotifications.push(value);
    if (tagName === 'email_method') {
      if (['smtp', 'llm', 'service', 'none'].includes(value)) {
        emailMethod = value as 'smtp' | 'llm' | 'service' | 'none';
      }
    }
    if (tagName === 'email_service_payment') {
      if (['ecash', 'lightning'].includes(value)) {
        emailServicePayment = value as 'ecash' | 'lightning';
      }
    }
    if (tagName === 'description') description = value;
    if (tagName === 'p' && value) invitees.push(value);
    if (tagName === 'a' && value.startsWith('31924:')) {
      const parts = value.split(':');
      if (parts.length >= 3) {
        calendarIds.push(parts[2]);
      }
    }
  }

  // An end before the start (published by older clients) would never match
  // any day in the views, so treat such an event as ending when it starts.
  if (end !== undefined && end < start) end = start;

  // For private events, tags contain encrypted ciphertext — use placeholders.
  // Decryption happens asynchronously via a separate decrypt query.
  // We only use the placeholder if the title hasn't been decrypted yet.
  const needsDecryption =
    event.is_private && (!title || title === 'Private Event');
  if (event.is_private && needsDecryption) {
    title = 'Private Event';
    description = '';
    location = '';
  } else if (!description && !event.is_private) {
    // For non-private events, use content as description (standard Nostr behavior).
    description = event.content;
  }

  return {
    id: event.id,
    title,
    description,
    start,
    end,
    location,
    isAllDay:
      event.kind === 31922 ||
      (!!end && end - start >= 86400 && isMidnight(start)),
    identifier,
    reminderMinutes,
    createdAt: event.created_at,
    kind: event.kind,
    calendarIds,
    color,
    pubkey: event.pubkey,
    invitees,
    isPrivate: event.is_private,
    parent,
    freq,
    until,
    startTzid,
    endTzid,
    emailNotifications,
    emailMethod,
    emailServicePayment,
    rawTags: event.tags,
    is_invisible: event.is_invisible,
    ...(event.group_pk ? { groupPk: event.group_pk } : {}),
    needsDecryption,
  };
}

/**
 * True when `incoming` is the undecrypted "Private Event" placeholder of the
 * very event (same id) that `existing` already holds decrypted. Caches must
 * keep `existing` then: e.g. the realtime subscription delivers private events
 * without decrypting them, and its copy has the same createdAt.
 */
export function isPlaceholderOfDecrypted(
  incoming: ParsedEvent,
  existing: ParsedEvent | undefined
): boolean {
  return (
    !!incoming.needsDecryption &&
    !!existing &&
    existing.id === incoming.id &&
    !existing.needsDecryption
  );
}

const PRIVATE_FIELD_TAGS = new Set(['title', 'location', 'description']);

/**
 * Strip decrypted plaintext from a private event so it can be persisted to
 * disk. Public events are returned unchanged. Private events keep their
 * schedule metadata but come back as "Private Event" until decrypted again
 * (which needs the key or the remote signer).
 */
export function redactPrivateEvent(event: ParsedEvent): ParsedEvent {
  if (!event.isPrivate) return event;
  return {
    ...event,
    title: 'Private Event',
    description: '',
    location: '',
    needsDecryption: true,
    rawTags: event.rawTags.filter((t) => !PRIVATE_FIELD_TAGS.has(t[0])),
  };
}

function isMidnight(timestamp: number): boolean {
  const date = new Date(timestamp * 1000);
  return date.getHours() === 0 && date.getMinutes() === 0;
}

export function parseCalendar(event: NostrEvent): ParsedCalendar {
  let name = '';
  let description = '';
  let identifier = '';
  const eventCoordinates: string[] = [];

  for (const tag of event.tags) {
    const [tagName, value] = tag;
    if (tagName === 'name') name = value;
    if (tagName === 'description') description = value;
    if (tagName === 'd') identifier = value;
    if (tagName === 'a') eventCoordinates.push(value);
  }

  return {
    id: event.id,
    name: name || identifier,
    description: description || event.content,
    identifier,
    eventCoordinates,
  };
}

export function parseRSVP(event: NostrEvent): ParsedRSVP | null {
  if (event.kind !== 31925) return null;

  let status: 'accepted' | 'declined' | 'tentative' | null = null;
  let eventId = '';
  let fb: 'free' | 'busy' | undefined;

  for (const tag of event.tags) {
    const [tagName, value] = tag;
    if (tagName === 'status') {
      if (['accepted', 'declined', 'tentative'].includes(value)) {
        status = value as 'accepted' | 'declined' | 'tentative';
      }
    }
    if (tagName === 'a') eventId = value;
    if (tagName === 'e' && !eventId) eventId = value;
    if (tagName === 'fb' && (value === 'free' || value === 'busy')) {
      fb = value;
    }
  }

  if (!status || !eventId) return null;

  return {
    id: event.id,
    pubkey: event.pubkey,
    status,
    eventId,
    createdAt: event.created_at,
    fb,
    content: event.content || undefined,
  };
}
