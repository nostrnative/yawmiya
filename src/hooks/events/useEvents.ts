import { useAppStore } from '@/lib/store';
import { useEventQueries } from './use-event-queries';
import { useEventMutations } from './use-event-mutations';
import { useEventFilters } from './use-event-filters';
import { useEventSync } from './use-event-sync';

/**
 * Main hook for calendar events. Composes focused sub-hooks for:
 * - Fetching events and RSVPs from Nostr relays (year + month tiers)
 * - Additive caching across years via Zustand
 * - Publishing and deleting events with optimistic updates
 * - Filtering by author, calendar, and RSVP status
 * - Background sync for contacts and pending events
 */
export function useEvents(
  currentDate: Date,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  _view?: 'year' | 'month' | 'week' | 'day'
) {
  const {
    activePubkey: pubkey,
    accounts,
    hideDeclinedEvents,
  } = useAppStore();

  const activeAccount = pubkey ? accounts[pubkey] : null;
  const nsec = activeAccount?.nsec || null;
  const selectedContactPubkeys = activeAccount?.selectedContactPubkeys || [];
  const selectedCalendarId = activeAccount?.selectedCalendarId || null;
  const statusFilters = activeAccount?.statusFilters || {
    accepted: true,
    tentative: true,
    declined: true,
    self: true,
  };
  const pendingEvents = activeAccount?.pendingEvents || [];
  const cachedEvents = activeAccount?.cachedEvents || [];

  // Fetch events & RSVPs (year + month queries, both feed into Zustand cache)
  const { eventsQuery, userRSVPMap } = useEventQueries(currentDate);

  // Mutations
  const { publishEventMutation, deleteEventMutation } = useEventMutations();

  // Filter & merge: cached events (all years) + fresh relay data + pending
  const filteredEvents = useEventFilters(
    eventsQuery.data,
    cachedEvents,
    pendingEvents,
    {
      pubkey,
      selectedContactPubkeys,
      selectedCalendarId,
      statusFilters,
      hideDeclinedEvents,
      userRSVPMap,
    }
  );

  // Background sync
  useEventSync(
    pubkey,
    selectedContactPubkeys,
    pendingEvents,
    publishEventMutation,
    nsec
  );

  return {
    events: filteredEvents,
    allEvents: eventsQuery.data || [],
    isLoading: eventsQuery.isLoading,
    publishEvents: publishEventMutation.mutateAsync,
    isPublishing: publishEventMutation.isPending,
    deleteEvent: deleteEventMutation.mutateAsync,
    isDeleting: deleteEventMutation.isPending,
    refetch: eventsQuery.refetch,
    pendingEventsCount: pendingEvents.length,
  };
}
