import { useMemo, useEffect, useCallback } from 'react';
import {
  useQuery,
  useMutation,
  useQueryClient,
  keepPreviousData,
} from '@tanstack/react-query';
import { nostrApi, CalendarEventRequest } from '@/lib/api';
import { parseNostrEvent, ParsedEvent } from '@/lib/nostr-utils';
import { useAppStore } from '@/lib/store';
import {
  addMonths,
  subMonths,
  startOfMonth,
  endOfMonth,
  startOfWeek,
  endOfWeek,
  startOfYear,
  endOfYear,
  addYears,
  subYears,
} from 'date-fns';

function getFetchParams(
  currentDate: Date,
  view: 'year' | 'month' | 'week' | 'day'
) {
  let rangeStart: number;
  let rangeEnd: number;
  let keyRange: string;
  let viewGroup: string;

  if (view === 'year') {
    const anchor = startOfYear(currentDate);
    // Large range for year view: 10 years
    rangeStart = Math.floor(subYears(anchor, 2).getTime() / 1000);
    rangeEnd = Math.floor(endOfYear(addYears(anchor, 7)).getTime() / 1000);
    keyRange = anchor.getFullYear().toString();
    viewGroup = 'year';
  } else {
    // For month, week, day views, we unified-fetch the full month (+ padding)
    // This allows switching between these views without refetching if same month.
    const anchor = startOfMonth(currentDate);
    rangeStart = Math.floor(startOfWeek(anchor).getTime() / 1000);
    rangeEnd = Math.floor(endOfWeek(endOfMonth(anchor)).getTime() / 1000);
    keyRange = `${anchor.getFullYear()}-${anchor.getMonth()}`;
    viewGroup = 'detailed';
  }

  return { rangeStart, rangeEnd, keyRange, viewGroup };
}

export function useEvents(
  currentDate: Date,
  view: 'year' | 'month' | 'week' | 'day'
) {
  const { pubkey, nsec, selectedCalendarId, getAllRelays, onlyContacts } =
    useAppStore();
  const queryClient = useQueryClient();

  const fetchEvents = useCallback(
    async (params: ReturnType<typeof getFetchParams>) => {
      if (!pubkey) return [];

      const { rangeStart, rangeEnd } = params;

      let authors: string[] | undefined;
      if (onlyContacts) {
        const contacts = await queryClient.fetchQuery({
          queryKey: ['contacts', pubkey],
          queryFn: () => nostrApi.fetchContactList(pubkey!, getAllRelays()),
          staleTime: 300000,
        });
        authors = contacts.map((c: any) => c.pubkey);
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
    [pubkey, onlyContacts, getAllRelays]
  );

  const fetchParams = useMemo(
    () => getFetchParams(currentDate, view),
    [currentDate, view]
  );

  const eventsQuery = useQuery({
    queryKey: [
      'events',
      pubkey,
      fetchParams.viewGroup,
      fetchParams.keyRange,
      onlyContacts,
    ],
    queryFn: () => fetchEvents(fetchParams),
    enabled: !!pubkey,
    staleTime: 60000,
    gcTime: 300000, // 5 minutes
    refetchInterval: 60000,
    placeholderData: keepPreviousData,
  });

  // Prefetch next/prev windows
  useEffect(() => {
    if (!pubkey) return;

    const nextDate =
      view === 'year' ? addYears(currentDate, 1) : addMonths(currentDate, 1);
    const prevDate =
      view === 'year' ? subYears(currentDate, 1) : subMonths(currentDate, 1);

    const nextParams = getFetchParams(nextDate, view);
    const prevParams = getFetchParams(prevDate, view);

    const prefetch = (params: ReturnType<typeof getFetchParams>) => {
      queryClient.prefetchQuery({
        queryKey: [
          'events',
          pubkey,
          params.viewGroup,
          params.keyRange,
          onlyContacts,
        ],
        queryFn: () => fetchEvents(params),
        staleTime: 60000,
      });
    };

    prefetch(nextParams);
    prefetch(prevParams);
  }, [currentDate, view, pubkey, onlyContacts, queryClient, fetchEvents]);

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
