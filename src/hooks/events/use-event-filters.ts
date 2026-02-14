import { useMemo } from 'react';
import { CalendarEventRequest } from '@/lib/api';
import { ParsedEvent } from '@/lib/nostr-utils';

interface FilterConfig {
  pubkey: string | null;
  selectedContactPubkeys: string[];
  selectedCalendarId: string | null;
  statusFilters: {
    accepted: boolean;
    tentative: boolean;
    declined: boolean;
    self: boolean;
  };
  hideDeclinedEvents: boolean;
  userRSVPMap: Map<string, 'accepted' | 'declined' | 'tentative'>;
}

/**
 * Merges cached events, fresh relay events, and pending events.
 * Always uses cached events as the base (additive across years),
 * then overlays fresh relay data (which wins if newer).
 * Finally applies the filter chain: author → calendar → RSVP status.
 */
export function useEventFilters(
  relayEvents: ParsedEvent[] | undefined,
  cachedEvents: ParsedEvent[],
  pendingEvents: CalendarEventRequest[],
  config: FilterConfig
) {
  const {
    pubkey,
    selectedContactPubkeys,
    selectedCalendarId,
    statusFilters,
    hideDeclinedEvents,
    userRSVPMap,
  } = config;

  return useMemo(() => {
    // Start with cached events as the base (accumulated across all years)
    const eventMap = new Map<string, ParsedEvent>();

    for (const e of cachedEvents) {
      eventMap.set(e.identifier, e);
    }

    // Overlay fresh relay data — fresher events win
    if (relayEvents) {
      for (const e of relayEvents) {
        const existing = eventMap.get(e.identifier);
        if (!existing || e.createdAt >= existing.createdAt) {
          eventMap.set(e.identifier, e);
        }
      }
    }

    // Collect IDs for deduplication with pending events
    const seenIdentifiers = new Set(eventMap.keys());
    const seenIds = new Set<string>();
    for (const e of eventMap.values()) {
      seenIds.add(e.id);
    }

    const merged = Array.from(eventMap.values());

    // Add pending events that aren't already present
    for (const p of pendingEvents) {
      const isPresent =
        (p.identifier && seenIdentifiers.has(p.identifier)) ||
        (p.id && seenIds.has(p.id)) ||
        (p.old_event_id && seenIds.has(p.old_event_id));

      if (!isPresent) {
        merged.push({
          id: p.id || `pending-${Date.now()}`,
          title: p.title,
          description: p.description || '',
          start: p.start,
          end: p.end,
          location: p.location,
          isAllDay: p.is_all_day,
          identifier: p.identifier,
          reminderMinutes: p.reminder_minutes,
          createdAt: Math.floor(Date.now() / 1000),
          kind: p.is_all_day ? 31922 : 31923,
          calendarIds: p.calendar_id ? [p.calendar_id] : [],
          color: p.color,
          pubkey: pubkey!,
          invitees: p.p_tags || [],
          isPrivate: p.is_private || false,
          isPending: true,
          rawTags: [],
        });
      }
    }

    // Apply filter chain
    return merged.filter((event) => {
      // 1. Author filter
      if (selectedContactPubkeys.length > 0) {
        const allowed = [pubkey, ...selectedContactPubkeys];
        if (
          !allowed.includes(event.pubkey) &&
          !event.invitees.some((i: string) => i === pubkey)
        ) {
          return false;
        }
      } else if (!selectedCalendarId) {
        // Default view: only show my events or events I'm invited to
        if (
          event.pubkey !== pubkey &&
          !event.invitees.some((i: string) => i === pubkey)
        ) {
          return false;
        }
      }

      // 2. Calendar filter
      if (selectedCalendarId) {
        if (!event.calendarIds.includes(selectedCalendarId)) {
          return false;
        }
      }

      // 3. RSVP status filter
      if (event.pubkey === pubkey) {
        return statusFilters.self;
      }

      const coordinate = `${event.kind}:${event.pubkey}:${event.identifier}`;
      const status = userRSVPMap.get(coordinate) || userRSVPMap.get(event.id);

      if (status === 'declined') {
        return hideDeclinedEvents ? false : statusFilters.declined;
      }
      if (status === 'accepted') return statusFilters.accepted;
      if (status === 'tentative') return statusFilters.tentative;

      return true;
    });
  }, [
    relayEvents,
    cachedEvents,
    pendingEvents,
    pubkey,
    selectedContactPubkeys,
    selectedCalendarId,
    statusFilters,
    hideDeclinedEvents,
    userRSVPMap,
  ]);
}
