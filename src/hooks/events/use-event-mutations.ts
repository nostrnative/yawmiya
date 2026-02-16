import { useMutation, useQueryClient } from '@tanstack/react-query';
import { nostrApi, CalendarEventRequest } from '@/lib/api';
import { ParsedEvent } from '@/lib/nostr-utils';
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

      const results = [];
      const normalEvents = [];

      for (const e of eventsWithTimestamp) {
        if (e.is_invisible) {
          const month = new Date(e.start * 1000).toISOString().slice(0, 7);
          const result = await nostrApi.sendInvisibleEvent(month, e);
          results.push(result.id);
        } else {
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
        results.push(...publishedIds);
      }

      return results;
    },
    onMutate: async (newEvents) => {
      await cancelAllEvents(queryClient);
      const previousEvents = snapshotAllEvents(queryClient);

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
              !(e.identifier === req.identifier && e.pubkey === pubkey)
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
    onSuccess: (ids, variables) => {
      for (let i = 0; i < variables.length; i++) {
        const req = variables[i];
        const publishedId = ids[i];
        if (req.old_event_id) removePendingEvent(req.old_event_id);
        if (req.identifier) removePendingEvent(req.identifier);
        if (publishedId) removePendingEvent(publishedId);
      }
    },
    onSettled: () => {
      invalidateAllEvents(queryClient);
    },
  });

  const deleteEventMutation = useMutation({
    mutationFn: async (id: string | string[]) => {
      if (!nsec) throw new Error('No nsec');

      const idsToDelete = Array.isArray(id) ? id : [id];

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
    onMutate: async (deletedEventId) => {
      await cancelAllEvents(queryClient);
      const previousEvents = snapshotAllEvents(queryClient);

      const idsToDelete = Array.isArray(deletedEventId)
        ? deletedEventId
        : [deletedEventId];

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
    onSettled: () => {
      invalidateAllEvents(queryClient);
    },
  });

  return { publishEventMutation, deleteEventMutation };
}
