import { useMemo, useEffect, useCallback } from 'react';
import {
  useQuery,
  useMutation,
  useQueryClient,
  keepPreviousData,
} from '@tanstack/react-query';
import { nostrApi, CalendarEventRequest } from '@/lib/api';
import { parseNostrEvent, ParsedEvent, parseRSVP } from '@/lib/nostr-utils';
import { useAppStore } from '@/lib/store';
import {
  addMonths,
  subMonths,
  startOfMonth,
  endOfMonth,
  startOfYear,
  endOfYear,
  addYears,
  subYears,
  format,
  eachDayOfInterval,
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
    const startInterval = subYears(anchor, 2);
    const endInterval = endOfYear(addYears(anchor, 7));

    rangeStart = Math.floor(startInterval.getTime() / 1000);
    rangeEnd = Math.floor(endInterval.getTime() / 1000);
    keyRange = anchor.getFullYear().toString();
    viewGroup = 'year';

    const days = eachDayOfInterval({
      start: startInterval,
      end: endInterval,
    });

    const isoDates = days.map((date) => format(date, 'yyyy-MM-dd'));
    const dTags = days.map((date) =>
      Math.floor(date.getTime() / 86400000).toString()
    );

    return {
      rangeStart,
      rangeEnd,
      keyRange,
      viewGroup,
      isoDates,
      dTags,
    };
  } else {
    // Fetch 5 months: 2 Previous, Current, 2 Next
    const currentMonth = startOfMonth(currentDate);
    const startInterval = startOfMonth(subMonths(currentMonth, 2));
    const endInterval = endOfMonth(addMonths(currentMonth, 2));

    rangeStart = Math.floor(startInterval.getTime() / 1000);
    rangeEnd = Math.floor(endInterval.getTime() / 1000);
    // Include view in the keyRange to ensure view changes trigger new fetches
    // Month is 0-indexed in JS, but let's make it 1-indexed for the log and key
    keyRange = `${view}-${currentMonth.getFullYear()}-${currentMonth.getMonth() + 1}`;
    viewGroup = 'detailed';

    // Generate all ISO dates in the 3-month range for Kind 31922 #start filtering
    const days = eachDayOfInterval({
      start: startInterval,
      end: endInterval,
    });

    const isoDates = days.map((date) => format(date, 'yyyy-MM-dd'));

    // Generate all D-tag values for the range for Kind 31923 #D filtering
    const dTags = days.map((date) =>
      Math.floor(date.getTime() / 86400000).toString()
    );

    return {
      rangeStart,
      rangeEnd,
      keyRange,
      viewGroup,
      isoDates,
      dTags,
    };
  }

  return { rangeStart, rangeEnd, keyRange, viewGroup };
}

export function useEvents(
  currentDate: Date,
  view: 'year' | 'month' | 'week' | 'day'
) {
  const {
    activePubkey: pubkey,
    accounts,
    getAllRelays,
    onlyContacts,
    hideDeclinedEvents,
    useDifferentTimestamp,
    addPendingEvent,
    removePendingEvent,
    setCachedEvents,
  } = useAppStore();

  const activeAccount = pubkey ? accounts[pubkey] : null;
  const nsec = activeAccount?.nsec;
  const clientNsec = activeAccount?.clientNsec;
  const selectedCalendarId = activeAccount?.selectedCalendarId;
  const statusFilters = activeAccount?.statusFilters || {
    accepted: true,
    tentative: true,
    declined: true,
    self: true,
  };
  const selectedContactPubkeys = activeAccount?.selectedContactPubkeys || [];
  const publicContactPubkeys = activeAccount?.publicContactPubkeys || [];
  const privateContactPubkeys = activeAccount?.privateContactPubkeys || [];
  const pendingEvents = activeAccount?.pendingEvents || [];
  const cachedEvents = activeAccount?.cachedEvents || [];

  const queryClient = useQueryClient();

  const fetchEvents = useCallback(
    async (params: ReturnType<typeof getFetchParams>) => {
      if (!pubkey) return [];

      const { rangeStart, rangeEnd, isoDates, dTags, keyRange } = params;

      console.log(`[useEvents] Loading events for: ${keyRange}`);

      let authors: string[] | undefined;

      if (selectedContactPubkeys.length > 0) {
        authors = [pubkey, ...selectedContactPubkeys];
      } else {
        authors = [pubkey];
      }

      // We filter by 'D' tag range for Kind 31923
      // and 'start' tag values for Kind 31922.
      const filters = [
        {
          kinds: [31923],
          authors,
          '#D': dTags || [],
        },
        {
          kinds: [31922],
          authors,
          '#start': isoDates || [],
        },
      ];
      console.log(filters);

      const rawEvents = await nostrApi.fetchEvents(
        pubkey,
        getAllRelays(),
        nsec || undefined,
        rangeStart,
        rangeEnd,
        authors,
        clientNsec || undefined,
        filters
      );

      const parsed = rawEvents.map(parseNostrEvent);

      if (parsed.length > 0) {
        setCachedEvents(parsed);
      }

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
    [
      pubkey,
      getAllRelays,
      useDifferentTimestamp,
      nsec,
      clientNsec,
      selectedContactPubkeys,
    ]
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
      useDifferentTimestamp,
      selectedContactPubkeys,
      publicContactPubkeys,
      privateContactPubkeys,
    ],
    queryFn: () => fetchEvents(fetchParams),
    enabled: !!pubkey,
    staleTime: 60000,
    gcTime: 1000 * 60 * 60 * 24, // Keep in query cache for 24 hours
    refetchInterval: 60000,
    placeholderData: keepPreviousData,
  });

  // Fetch my RSVPs for filtering
  const userRSVPsQuery = useQuery({
    queryKey: ['userRSVPs', pubkey],
    queryFn: () =>
      pubkey ? nostrApi.fetchUserRSVPs(pubkey, getAllRelays()) : [],
    enabled: !!pubkey,
    staleTime: 60000,
  });

  const userRSVPMap = useMemo(() => {
    const map = new Map<string, 'accepted' | 'declined' | 'tentative'>();
    if (!userRSVPsQuery.data) return map;

    // Sort by created_at desc to get latest status
    const sorted = [...userRSVPsQuery.data].sort(
      (a, b) => b.created_at - a.created_at
    );

    sorted.forEach((ev) => {
      const parsed = parseRSVP(ev);
      if (parsed && !map.has(parsed.eventId)) {
        map.set(parsed.eventId, parsed.status);
      }
    });
    return map;
  }, [userRSVPsQuery.data]);

  // Prefetch next/prev windows
  useEffect(() => {
    if (!pubkey) return;

    const nextDate =
      view === 'year' ? addYears(currentDate, 1) : addMonths(currentDate, 5);
    const prevDate =
      view === 'year' ? subYears(currentDate, 1) : subMonths(currentDate, 5);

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
          useDifferentTimestamp,
          selectedContactPubkeys,
          publicContactPubkeys,
          privateContactPubkeys,
        ],
        queryFn: () => fetchEvents(params),

        staleTime: 60000,
      });
    };

    prefetch(nextParams);
    prefetch(prevParams);
  }, [
    pubkey,
    getAllRelays,
    useDifferentTimestamp,
    fetchEvents,
    currentDate,
    view,
    onlyContacts,
    queryClient,
    selectedContactPubkeys,
    publicContactPubkeys,
    privateContactPubkeys,
  ]);

  const publishEventMutation = useMutation({
    mutationFn: async (events: CalendarEventRequest[]) => {
      if (!nsec) throw new Error('No nsec');

      const eventsWithTimestamp = events.map((e) => ({
        ...e,
        use_different_timestamp: useDifferentTimestamp,
      }));

      return await nostrApi.publishBatchEvents(
        nsec,
        getAllRelays(),
        eventsWithTimestamp,
        clientNsec || undefined
      );
    },
    onMutate: async (newEvents) => {
      // Cancel any outgoing refetches (so they don't overwrite our optimistic update)
      await queryClient.cancelQueries({ queryKey: ['events'] });

      // Snapshot the previous value
      const previousEvents = queryClient.getQueriesData({
        queryKey: ['events'],
      });

      // PERSIST to store immediately so they survive a crash/refresh
      newEvents.forEach((event) => {
        const state = useAppStore.getState();
        const activeAccount = state.activePubkey
          ? state.accounts[state.activePubkey]
          : null;
        const pendingEvents = activeAccount?.pendingEvents || [];

        const isAlreadyPending = pendingEvents.some(
          (p: any) =>
            (event.identifier && p.identifier === event.identifier) ||
            (event.old_event_id && p.id === event.old_event_id)
        );
        if (!isAlreadyPending) {
          addPendingEvent({
            ...event,
            id: event.old_event_id || `pending-${Date.now()}-${Math.random()}`,
          });
        }
      });

      // Optimistically update to the cache
      queryClient.setQueriesData(
        { queryKey: ['events'] },
        (old: ParsedEvent[] | undefined) => {
          if (!old) return [];

          let updatedList = [...old];

          newEvents.forEach((req) => {
            // Remove old version if it exists (by ID or identifier)
            updatedList = updatedList.filter(
              (e) =>
                e.id !== req.old_event_id &&
                !(e.identifier === req.identifier && e.pubkey === pubkey)
            );

            const tempEvent: ParsedEvent = {
              id: req.old_event_id || `temp-${Date.now()}-${Math.random()}`,
              title: req.title,
              description: req.description || '',
              start: req.start,
              end: req.end,
              location: req.location,
              isAllDay: req.is_all_day,
              identifier: req.identifier,
              reminderMinutes: req.reminder_minutes,
              createdAt: Math.floor(Date.now() / 1000),
              kind: req.is_all_day ? 31922 : 31923,
              calendarIds: req.calendar_id ? [req.calendar_id] : [],
              color: req.color,
              pubkey: pubkey!,
              invitees: req.p_tags || [],
              isPrivate: req.is_private || false,
              rawTags: [],
            };
            updatedList.push(tempEvent);
          });

          return updatedList;
        }
      );

      return { previousEvents };
    },
    onError: (_err, _newEvents, context) => {
      if (context?.previousEvents) {
        context.previousEvents.forEach(([key, data]) => {
          queryClient.setQueryData(key, data);
        });
      }
    },
    onSuccess: (ids, variables) => {
      // If successful, remove from pending
      variables.forEach((req, index) => {
        const publishedId = ids[index];
        // Remove from pending store
        if (req.old_event_id) removePendingEvent(req.old_event_id);
        if (req.identifier) removePendingEvent(req.identifier);
        if (publishedId) removePendingEvent(publishedId);
      });
    },
    onSettled: () => {
      // Force a refetch to ensure we have the real data from relays
      queryClient.invalidateQueries({ queryKey: ['events'] });
    },
  });

  const deleteEventMutation = useMutation({
    mutationFn: (id: string | string[]) => {
      if (!nsec) throw new Error('No nsec');
      return nostrApi.deleteEvent(
        nsec,
        getAllRelays(),
        id,
        clientNsec || undefined
      );
    },
    onMutate: async (deletedEventId) => {
      await queryClient.cancelQueries({ queryKey: ['events'] });
      const previousEvents = queryClient.getQueriesData({
        queryKey: ['events'],
      });

      const idsToDelete = Array.isArray(deletedEventId)
        ? deletedEventId
        : [deletedEventId];

      queryClient.setQueriesData(
        { queryKey: ['events'] },
        (old: ParsedEvent[] | undefined) => {
          if (!old) return [];
          return old.filter((event) => !idsToDelete.includes(event.id));
        }
      );

      return { previousEvents };
    },
    onError: (_err, _id, context) => {
      if (context?.previousEvents) {
        context.previousEvents.forEach(([key, data]) => {
          queryClient.setQueryData(key, data);
        });
      }
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ['events'] });
    },
  });

  // Background sync for contact events with polling
  useEffect(() => {
    if (!pubkey || selectedContactPubkeys.length === 0) return;

    let retryCount = 0;
    const MAX_RETRIES = 5;
    let isCancelled = false;

    const performSync = async () => {
      if (isCancelled || retryCount >= MAX_RETRIES) return;

      console.log(
        `[useEvents] Triggering background sync for contacts:`,
        selectedContactPubkeys
      );
      try {
        await nostrApi.triggerSync(true);
        // After triggering sync, we wait and then invalidate queries to refresh the view
        setTimeout(() => {
          if (!isCancelled) {
            queryClient.invalidateQueries({ queryKey: ['events'] });
          }
        }, 3000);
      } catch (error) {
        console.error('[useEvents] Failed to trigger sync:', error);
        retryCount++;
      }
    };

    // Initial sync
    performSync();

    // Set up polling interval for background fetching
    const interval = setInterval(() => {
      if (retryCount < MAX_RETRIES) {
        performSync();
      } else {
        clearInterval(interval);
      }
    }, 15000); // Poll every 15 seconds

    return () => {
      isCancelled = true;
      clearInterval(interval);
    };
  }, [pubkey, selectedContactPubkeys, queryClient]);

  // Background sync for pending events
  useEffect(() => {
    if (pendingEvents.length > 0 && nsec) {
      const timer = setTimeout(() => {
        publishEventMutation.mutate(pendingEvents);
      }, 30000); // Try every 30 seconds if there are pending events
      return () => clearTimeout(timer);
    }
  }, [pendingEvents, nsec, publishEventMutation]);

  const filteredEvents = useMemo(() => {
    // Combine relay data with cache. Prefer relay data if available.
    // IMPORTANT: If eventsQuery.data is undefined (e.g. fetch failed), use cachedEvents.
    const relayEvents =
      eventsQuery.data && eventsQuery.data.length > 0
        ? eventsQuery.data
        : cachedEvents;

    const seenIdentifiers = new Set();
    const seenIds = new Set();
    const finalEvents: any[] = [];

    // Add relay/cached events first
    relayEvents.forEach((e) => {
      // If there's a pending event with the same identifier, we might want to skip the relay version
      // if the relay version is older. But usually, relayEvents is already filtered for uniqueness.
      finalEvents.push(e);
      if (e.identifier) seenIdentifiers.add(e.identifier);
      seenIds.add(e.id);
    });

    // Add pending events
    pendingEvents.forEach((p) => {
      const isAlreadyPresent =
        (p.identifier && seenIdentifiers.has(p.identifier)) ||
        (p.id && seenIds.has(p.id)) ||
        (p.old_event_id && seenIds.has(p.old_event_id));

      if (!isAlreadyPresent) {
        finalEvents.push({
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
    });

    return finalEvents.filter((event) => {
      // 0. Authors Filter (Enforce strictly for immediate UI feedback)
      if (selectedContactPubkeys.length > 0) {
        const allowedAuthors = [pubkey, ...selectedContactPubkeys];
        const isAllowed =
          allowedAuthors.includes(event.pubkey) ||
          event.invitees.some((i: string) => i === pubkey);
        if (!isAllowed) {
          return false;
        }
      } else if (
        event.pubkey !== pubkey &&
        !event.invitees.some((i: string) => i === pubkey)
      ) {
        // If no contacts selected, only show self or if I am an invitee
        return false;
      }

      // 1. Calendar Filter
      // Only apply calendar filter if it's not a pending event (or if pending event has the ID)
      if (
        selectedCalendarId &&
        event.calendarIds.length > 0 &&
        !event.calendarIds.includes(selectedCalendarId)
      ) {
        return false;
      }

      // 2. Status Filter
      const isSelf = event.pubkey === pubkey;
      if (isSelf) {
        return statusFilters.self;
      }

      // Check RSVP for this event
      // Construct coordinate for a-tag match
      const coordinate = `${event.kind}:${event.pubkey}:${event.identifier}`;
      const status = userRSVPMap.get(coordinate) || userRSVPMap.get(event.id);

      if (status === 'declined') {
        if (hideDeclinedEvents) return false;
        return statusFilters.declined;
      }
      if (status === 'accepted') return statusFilters.accepted;
      if (status === 'tentative') return statusFilters.tentative;

      // No status (Invited/None) - Show by default unless we add a filter for it
      // For now, treat as visible
      return true;
    });
  }, [
    eventsQuery.data,
    selectedCalendarId,
    hideDeclinedEvents,
    statusFilters,
    pubkey,
    userRSVPMap,
  ]);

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
