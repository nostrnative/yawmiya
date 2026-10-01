import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { nostrApi, CalendarEventRequest } from '@/lib/api';

const CONTACT_SYNC_INTERVAL_MS = 15_000;
const CONTACT_SYNC_MAX_RETRIES = 5;
const PENDING_RETRY_DELAY_MS = 30_000;

/**
 * Background sync effects:
 * 1. Syncs contact events when contacts are selected (polls relay periodically)
 * 2. Retries publishing pending events that failed initially
 */
export function useEventSync(
  pubkey: string | null,
  selectedContactPubkeys: string[],
  pendingEvents: CalendarEventRequest[],
  publishMutation: {
    mutate: (events: CalendarEventRequest[]) => void;
    isPending: boolean;
  },
  nsec: string | null
) {
  const queryClient = useQueryClient();

  // Background sync for contact events
  useEffect(() => {
    if (!pubkey || selectedContactPubkeys.length === 0) return;

    let retryCount = 0;
    let cancelled = false;

    const performSync = async () => {
      if (cancelled || retryCount >= CONTACT_SYNC_MAX_RETRIES) return;

      try {
        await nostrApi.triggerSync(true);
        setTimeout(() => {
          if (!cancelled) {
            queryClient.invalidateQueries({ queryKey: ['events-view'] });
          }
        }, 3000);
      } catch {
        retryCount++;
      }
    };

    performSync();

    const interval = setInterval(() => {
      if (retryCount < CONTACT_SYNC_MAX_RETRIES) {
        performSync();
      } else {
        clearInterval(interval);
      }
    }, CONTACT_SYNC_INTERVAL_MS);

    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [pubkey, selectedContactPubkeys, queryClient]);

  // Retry pending events
  useEffect(() => {
    // Never retry while a publish is in flight: a remote signer can take
    // longer than the retry delay to approve, and a second request would
    // prompt the user twice for the same event.
    if (pendingEvents.length === 0 || !nsec || publishMutation.isPending) {
      return;
    }

    const timer = setTimeout(() => {
      if (!publishMutation.isPending) publishMutation.mutate(pendingEvents);
    }, PENDING_RETRY_DELAY_MS);

    return () => clearTimeout(timer);
  }, [pendingEvents, nsec, publishMutation]);
}
