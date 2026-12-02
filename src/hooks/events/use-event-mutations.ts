import { useRef } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { nostrApi, CalendarEventRequest, NostrEvent } from '@/lib/api';
import { ParsedEvent, parseNostrEvent } from '@/lib/nostr-utils';
import { useAppStore } from '@/lib/store';
import { withRecipientOutboxRelays } from '@/lib/outbox';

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
  // Invitees of events being deleted, by event id. `onMutate` records them
  // before it drops the events from the query cache; the deletion is then
  // also sent to their relays.
  const deletedInvitees = useRef(new Map<string, string[]>());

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
          // Same identifier = same group address, so edits replace in place
          // and an existing entry stays in its calendar; group_pk only
          // places new entries.
          const published = await nostrApi.publishGroupEvent(
            nsec,
            getAllRelays(),
            e,
            clientNsec || undefined,
            e.group_pk
          );
          results.push(
            e.group_pk ? { ...published, group_pk: e.group_pk } : published
          );
        } else {
          // Keep placeholder to maintain order
          results.push('');
          normalEvents.push(e);
        }
      }

      if (normalEvents.length > 0) {
        const publishedIds = await nostrApi.publishBatchEvents(
          nsec,
          await withRecipientOutboxRelays(
            getAllRelays(),
            normalEvents.flatMap((e) => e.p_tags ?? []),
            pubkey
          ),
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
          // A member may edit someone else's invisible event (it is
          // re-signed by them), so match those by identifier alone.
          updated = updated.filter(
            (e) =>
              e.id !== req.old_event_id &&
              !(
                e.identifier === req.identifier &&
                (e.pubkey === pubkey || (req.is_invisible && e.is_invisible))
              )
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
            ...(req.group_pk ? { groupPk: req.group_pk } : {}),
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

      // Put the published invisible events straight into the cache so the UI
      // shows the real event instead of the optimistic placeholder.
      const parsedInvisible: ParsedEvent[] = [];
      for (let i = 0; i < variables.length; i++) {
        const req = variables[i];
        const res = results[i];
        if (req.is_invisible && typeof res !== 'string') {
          parsedInvisible.push({
            ...parseNostrEvent({ ...res, is_private: false }),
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
            return old.map((e) => newById.get(e.identifier) || e);
          }
        );
      }
    },
    onSettled: async () => {
      // Small delay to allow relays to process
      await new Promise((resolve) => setTimeout(resolve, 500));
      invalidateAllEvents(queryClient);
      await queryClient.refetchQueries({ queryKey: ['events-view'] });
    },
  });

  const deleteEventMutation = useMutation({
    mutationFn: async (idOrEvent: string | string[] | ParsedEvent) => {
      if (!nsec) throw new Error('No nsec');

      const deleteInvisible = (identifier: string) =>
        nostrApi.deleteGroupEvent(
          nsec,
          getAllRelays(),
          identifier,
          clientNsec || undefined
        );

      // Check if we passed a full event object (used for invisible events)
      if (
        typeof idOrEvent === 'object' &&
        !Array.isArray(idOrEvent) &&
        idOrEvent !== null
      ) {
        if ((idOrEvent as ParsedEvent).is_invisible) {
          const ev = idOrEvent as ParsedEvent;
          await deleteInvisible(ev.identifier);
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
      const normalInvitees: string[] = [];
      const invisibleEvents = [];

      for (const deleteId of idsToDelete) {
        const event = allCachedEvents.find((e) => e.id === deleteId);
        if (event?.is_invisible) {
          invisibleEvents.push(event);
        } else {
          normalIds.push(deleteId);
          normalInvitees.push(...(deletedInvitees.current.get(deleteId) ?? []));
          deletedInvitees.current.delete(deleteId);
        }
      }

      const results = [];

      // Delete invisible events from their group calendar
      for (const ev of invisibleEvents) {
        await deleteInvisible(ev.identifier);
        results.push(ev.id);
      }

      // Delete normal events via Nostr
      if (normalIds.length > 0) {
        const result = await nostrApi.deleteEvent(
          nsec,
          await withRecipientOutboxRelays(
            getAllRelays(),
            normalInvitees,
            pubkey
          ),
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
            if (idsToDelete.includes(event.id) && event.invitees?.length) {
              deletedInvitees.current.set(event.id, event.invitees);
            }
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
