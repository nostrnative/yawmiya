/**
 * Pure helpers for private (group-key) calendars: shaping sync results for
 * the event cache, ordering groups for the picker and settings page, and
 * deciding who may edit an invisible event.
 */
import type {
  GroupMember,
  GroupSummary,
  GroupSync,
  NostrEvent,
  UserProfile,
} from '@/lib/api';

/** Group sync events as cache-ready invisible events, tagged with their group. */
export function toInvisibleEvents(sync: GroupSync): NostrEvent[] {
  const groups = sync.event_groups ?? {};
  return sync.events.map((ev) => {
    const identifier = ev.tags.find((t) => t[0] === 'd')?.[1];
    const groupPk = identifier ? groups[identifier] : undefined;
    return {
      ...ev,
      is_private: false,
      is_invisible: true,
      ...(groupPk ? { group_pk: groupPk } : {}),
    };
  });
}

/** Personal calendar first, then shared ones by name. */
export function sortGroups(groups: readonly GroupSummary[]): GroupSummary[] {
  return [...groups].sort((a, b) => {
    if (a.personal !== b.personal) return a.personal ? -1 : 1;
    return (
      a.name.localeCompare(b.name) || a.created_at_ms - b.created_at_ms || 0
    );
  });
}

/**
 * Group a new invisible event should go to: the event's current group (an
 * existing entry never moves), else the chosen one if it still exists,
 * else the personal calendar. `undefined` lets the backend pick personal.
 */
export function resolveTargetGroup(
  groups: readonly GroupSummary[],
  eventGroupPk?: string,
  chosen?: string
): string | undefined {
  if (eventGroupPk) return eventGroupPk;
  if (chosen && groups.some((g) => g.group_pk === chosen)) return chosen;
  return groups.find((g) => g.personal)?.group_pk;
}

/**
 * Invisible events live in calendars only members can read, and any member
 * may edit any entry (the edit is re-signed by the editor). Public events
 * stay editable by their author only.
 */
export function canEditEvent(
  event: { pubkey: string; is_invisible?: boolean; id?: string },
  myPubkey: string | null | undefined
): boolean {
  if (!event.id) return true;
  if (!myPubkey) return false;
  return event.pubkey === myPubkey || !!event.is_invisible;
}

/** Admins first, then the current user, then everyone else (stable). */
export function sortMembers(
  members: readonly GroupMember[],
  myPubkey?: string | null
): GroupMember[] {
  const rank = (m: GroupMember) =>
    m.role === 'admin' ? 0 : m.pubkey === myPubkey ? 1 : 2;
  return [...members].sort((a, b) => rank(a) - rank(b));
}

export function memberLabel(
  pubkey: string,
  profiles: Readonly<Record<string, UserProfile | undefined>>,
  fallback: (pubkey: string) => string
): string {
  const p = profiles[pubkey];
  return p?.display_name || p?.name || fallback(pubkey);
}

/** Query key holding the re-keyed calendars reported by the last sync. */
export function rekeyPendingKey(
  pubkey: string | null | undefined
): readonly unknown[] {
  return ['groupRekeyPending', pubkey ?? null];
}

/** Label of the invite-check button after the last check (if any). */
export function inviteCheckLabel(
  last: { remaining: number } | null | undefined
): string {
  return last && last.remaining > 0
    ? `Check more (${last.remaining} left)`
    : 'Check invites';
}

/** Loose client-side check before the backend validates for real. */
export function looksLikePubkey(input: string): boolean {
  const s = input.trim().toLowerCase();
  return /^[0-9a-f]{64}$/.test(s) || /^npub1[02-9ac-hj-np-z]{58}$/.test(s);
}
