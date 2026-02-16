import { useMutation, useQueryClient } from '@tanstack/react-query';
import { nostrApi, CalendarEventRequest, NostrEvent } from '@/lib/api';
import { ParsedEvent, parseNostrEvent } from '@/lib/nostr-utils';
import { useAppStore } from '@/lib/store';

const EVENT_QUERY_KEYS = ['events-view'];

function invalidateAllEvents(queryClient: ReturnType<typeof useQueryClient>) {
  for (const key of EVENT_QUERY_KEYS) {
    queryClient.invalidateQueries({ queryKey: [key] });
  }
}

async function cancelAllEvents(queryClient: ReturnType<typeof useQueryClient>) {
  for (const key of EVENT_QUERY_KEYS) {
    await queryClient.cancelQueries({ queryKey: [key] });
  }
}

function snapshotAllEvents(queryClient: ReturnType<typeof useQueryClient>) {
  const snapshots: [readonly unknown[], unknown][] = [];
  for (const key of EVENT_QUERY_KEYS) {
    snapshots.push(...queryClient.getQueriesData({ queryKey: [key] }));
  }
  return snapshots;
}

function optimisticUpdateAllEvents(
  queryClient: ReturnType<typeof useQueryClient>,
  updater: (old: ParsedEvent[] | undefined) => ParsedEvent[]
) {
  for (const key of EVENT_QUERY_KEYS) {
    queryClient.setQueriesData({ queryKey: [key] }, updater);
  }
}

/**
 * Handles publishing and deleting calendar events with optimistic updates.
 * Pending events are persisted to the Zustand store to survive crashes.
 */
export function useEventMutations() {
  const {
    activePubkey: pubkey,
    accounts,
    getAllRelays,
    useDifferentTimestamp,
    addPendingEvent,
    removePendingEvent,
    setCachedEvents,
    removeCachedEvents,
  } = useAppStore();

  const activeAccount = pubkey ? accounts[pubkey] : null;
  const nsec = activeAccount?.nsec;
  const clientNsec = activeAccount?.clientNsec;

  const queryClient = useQueryClient();

  const publishEventMutation = useMutation({
    mutationFn: async (events: CalendarEventRequest[]) => {
      if (!nsec) throw new Error('No nsec');

      const eventsWithTimestamp = events.map((e) => ({
        ...e,
        use_different_timestamp: useDifferentTimestamp,
      }));

      const results: (string | NostrEvent)[] = [];
      const normalEvents: CalendarEventRequest[] = [];

      for (const e of eventsWithTimestamp) {
        if (e.is_invisible) {
          const month = new Date(e.start * 1000).toISOString().slice(0, 7);
          let result;
          if (e.old_identifier) {
            result = await nostrApi.updateInvisibleEvent(
              month,
              e.old_identifier,
              e
            );
          } else {
            result = await nostrApi.sendInvisibleEvent(month, e);
          }
          results.push(result);
        } else {
          // Keep placeholder to maintain order
          results.push('');
          normalEvents.push(e);
        }
      }

      if (normalEvents.length > 0) {
        const publishedIds = await nostrApi.publishBatchEvents(
          nsec,
          getAllRelays(),
          normalEvents,
          clientNsec || undefined
        );

        let publishedIdx = 0;
        for (let i = 0; i < results.length; i++) {
          if (results[i] === '') {
            results[i] = publishedIds[publishedIdx++];
          }
        }
      }

      return results;
    },
    onMutate: async (newEvents) => {
      await cancelAllEvents(queryClient);
      const previousEvents = snapshotAllEvents(queryClient);

      // Remove old invisible events from Zustand cache immediately
      const oldInvisibleIds = newEvents
        .filter((e) => e.is_invisible && e.old_identifier)
        .map((e) => e.old_identifier!);
      if (oldInvisibleIds.length > 0) {
        removeCachedEvents(oldInvisibleIds);
      }

      // Persist to store immediately so they survive a crash/refresh
      for (const event of newEvents) {
        const state = useAppStore.getState();
        const account = state.activePubkey
          ? state.accounts[state.activePubkey]
          : null;
        const pending = account?.pendingEvents || [];

        const isAlreadyPending = pending.some(
          (p) =>
            (event.identifier && p.identifier === event.identifier) ||
            (event.old_event_id && p.id === event.old_event_id)
        );
        if (!isAlreadyPending) {
          addPendingEvent({
            ...event,
            id: event.old_event_id || `pending-${Date.now()}-${Math.random()}`,
          });
        }
      }

      // Optimistic cache update
      optimisticUpdateAllEvents(queryClient, (old) => {
        if (!old) return [];

        let updated = [...old];

        for (const req of newEvents) {
          updated = updated.filter(
            (e) =>
              e.id !== req.old_event_id &&
              !(e.identifier === req.identifier && e.pubkey === pubkey) &&
              !(req.old_identifier && e.identifier === req.old_identifier)
          );

          updated.push({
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
            is_invisible: req.is_invisible || false,
            rawTags: [],
          });
        }

        return updated;
      });

      return { previousEvents };
    },
    onError: (_err, _newEvents, context) => {
      if (context?.previousEvents) {
        for (const [key, data] of context.previousEvents) {
          queryClient.setQueryData(key as readonly string[], data);
        }
      }
    },
    onSuccess: (results, variables) => {
      for (let i = 0; i < variables.length; i++) {
        const req = variables[i];
        const res = results[i];
        const publishedId = typeof res === 'string' ? res : res.id;

        if (req.old_event_id) removePendingEvent(req.old_event_id);
        if (req.identifier) removePendingEvent(req.identifier);
        if (publishedId) removePendingEvent(publishedId);
      }

      // Remove old invisible events from cache before adding updated ones
      const oldIdentifiersToRemove: string[] = [];
      for (const req of variables) {
        if (req.is_invisible && req.old_identifier) {
          oldIdentifiersToRemove.push(req.old_identifier);
        }
      }
      if (oldIdentifiersToRemove.length > 0) {
        removeCachedEvents(oldIdentifiersToRemove);
        // Also remove from TanStack Query cache
        const idSet = new Set(oldIdentifiersToRemove);
        optimisticUpdateAllEvents(
          queryClient,
          (old: ParsedEvent[] | undefined) =>
            old?.filter((e) => !idSet.has(e.identifier)) || []
        );
      }

      // If any of the events were invisible, we should manually add them to the cache
      // because they might not be immediately available in the next fetch
      const parsedInvisible: ParsedEvent[] = [];
      for (let i = 0; i < variables.length; i++) {
        const req = variables[i];
        const res = results[i];
        if (req.is_invisible && typeof res !== 'string') {
          parsedInvisible.push({
            ...parseNostrEvent(res),
            is_invisible: true,
            isPending: false,
          });
        }
      }

      if (parsedInvisible.length > 0) {
        setCachedEvents(parsedInvisible);

        // Replace optimistic entries in TanStack Query cache with real data
        optimisticUpdateAllEvents(
          queryClient,
          (old: ParsedEvent[] | undefined) => {
            if (!old) return parsedInvisible;
            const newById = new Map(
              parsedInvisible.map((e) => [e.identifier, e])
            );
            // Replace temp entries that match by identifier, and also
            // remove any lingering old entries by old_identifier
            const oldIdSet = new Set(oldIdentifiersToRemove);
            return old
              .map((e) => newById.get(e.identifier) || e)
              .filter((e) => !oldIdSet.has(e.identifier));
          }
        );
      }
    },
    onSettled: async () => {
      // Small delay to allow relays/MLS to process
      await new Promise((resolve) => setTimeout(resolve, 500));
      invalidateAllEvents(queryClient);
      await queryClient.refetchQueries({ queryKey: ['events-view'] });
    },
  });

  const deleteEventMutation = useMutation({
    mutationFn: async (idOrEvent: string | string[] | ParsedEvent) => {
      if (!nsec) throw new Error('No nsec');

      // Check if we passed a full event object (used for invisible events)
      if (
        typeof idOrEvent === 'object' &&
        !Array.isArray(idOrEvent) &&
        idOrEvent !== null
      ) {
        if ((idOrEvent as ParsedEvent).is_invisible) {
          const ev = idOrEvent as ParsedEvent;
          const month = new Date(ev.start * 1000).toISOString().slice(0, 7);
          await nostrApi.deleteInvisibleEvent(month, ev.identifier);
          return ev.id;
        }
      }

      const idsToDelete = Array.isArray(idOrEvent)
        ? idOrEvent
        : [
            typeof idOrEvent === 'string'
              ? idOrEvent
              : (idOrEvent as ParsedEvent).id,
          ];

      // We need to check if any of these events are invisible
      const snapshots = snapshotAllEvents(queryClient);
      const allCachedEvents = snapshots.flatMap(
        ([, data]) => (data as ParsedEvent[]) || []
      );

      const normalIds = [];
      const invisibleEvents = [];

      for (const deleteId of idsToDelete) {
        const event = allCachedEvents.find((e) => e.id === deleteId);
        if (event?.is_invisible) {
          invisibleEvents.push(event);
        } else {
          normalIds.push(deleteId);
        }
      }

      const results = [];

      // Delete invisible events via MDK
      for (const ev of invisibleEvents) {
        const month = new Date(ev.start * 1000).toISOString().slice(0, 7);
        console.log(
          '[useEventMutations] Deleting invisible event from cache:',
          ev.identifier
        );
        await nostrApi.deleteInvisibleEvent(month, ev.identifier);
        results.push(ev.id);
      }

      // Delete normal events via Nostr
      if (normalIds.length > 0) {
        const result = await nostrApi.deleteEvent(
          nsec,
          getAllRelays(),
          normalIds,
          clientNsec || undefined
        );
        results.push(result);
      }

      return results.join(',');
    },
    onMutate: async (idOrEvent) => {
      await cancelAllEvents(queryClient);
      const previousEvents = snapshotAllEvents(queryClient);

      let idsToDelete: string[] = [];
      if (
        typeof idOrEvent === 'object' &&
        !Array.isArray(idOrEvent) &&
        idOrEvent !== null
      ) {
        idsToDelete = [(idOrEvent as ParsedEvent).id];
      } else {
        idsToDelete = Array.isArray(idOrEvent)
          ? idOrEvent
          : [idOrEvent as string];
      }

      // Find identifiers of events being deleted so we can remove from Zustand cache
      const identifiersToRemove: string[] = [];
      for (const [, data] of previousEvents) {
        const events = data as ParsedEvent[] | undefined;
        if (events) {
          for (const event of events) {
            if (idsToDelete.includes(event.id) && event.identifier) {
              identifiersToRemove.push(event.identifier);
            }
          }
        }
      }

      optimisticUpdateAllEvents(queryClient, (old) => {
        if (!old) return [];
        return old.filter((event) => !idsToDelete.includes(event.id));
      });

      // Also remove from Zustand's additive cache
      if (identifiersToRemove.length > 0) {
        removeCachedEvents(identifiersToRemove);
      }

      return { previousEvents };
    },
    onError: (_err, _id, context) => {
      if (context?.previousEvents) {
        for (const [key, data] of context.previousEvents) {
          queryClient.setQueryData(key as readonly string[], data);
        }
      }
    },
    onSettled: async () => {
      // Small delay to allow relays to process the deletion
      await new Promise((resolve) => setTimeout(resolve, 500));
      invalidateAllEvents(queryClient);
      await queryClient.refetchQueries({ queryKey: ['events-view'] });
    },
  });

  return { publishEventMutation, deleteEventMutation };
}
