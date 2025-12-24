import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { nostrApi, CalendarEventRequest } from '@/lib/api';
import { parseNostrEvent, ParsedEvent } from '@/lib/nostr-utils';
import { useAppStore } from '@/lib/store';
import {
  startOfMonth,
  endOfMonth,
  startOfWeek,
  endOfWeek,
  startOfDay,
  endOfDay,
  startOfYear,
  endOfYear,
  addYears,
  subYears,
} from 'date-fns';

export function useEvents(
  currentDate: Date,
  view: 'year' | 'month' | 'week' | 'day'
) {
  const { pubkey, nsec, selectedCalendarId, getAllRelays, onlyContacts } =
    useAppStore();
  const queryClient = useQueryClient();

  const eventsQuery = useQuery({
    queryKey: ['events', pubkey, currentDate.toISOString(), view, onlyContacts],
    queryFn: async () => {
      if (!pubkey) return [];

      let rangeStart: number | undefined;
      let rangeEnd: number | undefined;

      if (view === 'year') {
        rangeStart = Math.floor(
          subYears(startOfYear(currentDate), 2).getTime() / 1000
        );
        rangeEnd = Math.floor(
          endOfYear(addYears(currentDate, 7)).getTime() / 1000
        );
      } else if (view === 'month') {
        rangeStart = Math.floor(
          startOfWeek(startOfMonth(currentDate)).getTime() / 1000
        );
        rangeEnd = Math.floor(
          endOfWeek(endOfMonth(currentDate)).getTime() / 1000
        );
      } else if (view === 'week') {
        rangeStart = Math.floor(startOfWeek(currentDate).getTime() / 1000);
        rangeEnd = Math.floor(endOfWeek(currentDate).getTime() / 1000);
      } else if (view === 'day') {
        rangeStart = Math.floor(startOfDay(currentDate).getTime() / 1000);
        rangeEnd = Math.floor(endOfDay(currentDate).getTime() / 1000);
      }

      let authors: string[] | undefined;
      if (onlyContacts) {
        const contacts = await nostrApi.fetchContactList(
          pubkey,
          getAllRelays()
        );
        authors = contacts.map((c) => c.pubkey);
        // Include self as well, though the backend also fetches owned events explicitly
        if (!authors.includes(pubkey)) {
          authors.push(pubkey);
        }
      }

      const rawEvents = await nostrApi.fetchEvents(
        pubkey,
        getAllRelays(),
        rangeStart,
        rangeEnd,
        authors
      );

      const parsed = rawEvents.map(parseNostrEvent);

      // Deduplicate: Keep only the latest event for each identifier
      const uniqueEventsMap = parsed.reduce(
        (acc, event) => {
          if (
            !acc[event.identifier] ||
            event.createdAt > acc[event.identifier].createdAt
          ) {
            acc[event.identifier] = event;
          }
          return acc;
        },
        {} as Record<string, ParsedEvent>
      );

      return Object.values(uniqueEventsMap);
    },
    enabled: !!pubkey,
    staleTime: 60000,
    refetchInterval: 60000,
  });

  const publishEventMutation = useMutation({
    mutationFn: (events: CalendarEventRequest[]) => {
      if (!nsec) throw new Error('No nsec');
      return nostrApi.publishBatchEvents(nsec, getAllRelays(), events);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['events'] });
    },
  });

  const deleteEventMutation = useMutation({
    mutationFn: (id: string) => {
      if (!nsec) throw new Error('No nsec');
      return nostrApi.deleteEvent(nsec, getAllRelays(), id);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['events'] });
    },
  });

  const filteredEvents = eventsQuery.data
    ? eventsQuery.data.filter((event) => {
        if (!selectedCalendarId) return true;
        return event.calendarIds.includes(selectedCalendarId);
      })
    : [];

  return {
    events: filteredEvents,
    allEvents: eventsQuery.data || [],
    isLoading: eventsQuery.isLoading,
    publishEvents: publishEventMutation.mutateAsync,
    isPublishing: publishEventMutation.isPending,
    deleteEvent: deleteEventMutation.mutateAsync,
    isDeleting: deleteEventMutation.isPending,
    refetch: eventsQuery.refetch,
  };
}
