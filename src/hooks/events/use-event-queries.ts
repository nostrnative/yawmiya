import { useMemo, useCallback, useRef } from 'react';
import {
  useQuery,
  useQueryClient,
  keepPreviousData,
} from '@tanstack/react-query';
import { nostrApi, NostrEvent } from '@/lib/api';
import { parseNostrEvent, ParsedEvent, parseRSVP } from '@/lib/nostr-utils';
import { useAppStore } from '@/lib/store';
import { getViewFetchParams, FetchParams } from './fetch-params';

type ViewType = 'year' | 'month' | 'week' | 'day';

/**
 * View-based event fetching:
 *
 * Fetches events matching the current view (year/month/week/day).
 * When the user navigates (changes date or switches view), a new query
 * fires with the appropriate filter for that time range.
 *
 * Private events are fetched without decryption (fast), then decrypted
 * asynchronously in a separate query to avoid bunker signer timeouts.
 *
 * Results are merged into the Zustand `cachedEvents` store (additive),
 * so events from previously visited ranges remain available.
 */
export function useEventQueries(currentDate: Date, view: ViewType = 'month') {
  const {
    activePubkey: pubkey,
    accounts,
    getAllRelays,
    useDifferentTimestamp,
    onlyContacts,
    weekStartsOn,
    setCachedEvents,
    removeCachedEvents,
    mdkSettings,
  } = useAppStore();

  const activeAccount = pubkey ? accounts[pubkey] : null;
  const nsec = activeAccount?.nsec;
  const clientNsec = activeAccount?.clientNsec;
  const selectedCalendarId = activeAccount?.selectedCalendarId;
  const selectedContactPubkeys = useMemo(
    () => activeAccount?.selectedContactPubkeys || [],
    [activeAccount?.selectedContactPubkeys]
  );
  const publicContactPubkeys = useMemo(
    () => activeAccount?.publicContactPubkeys || [],
    [activeAccount?.publicContactPubkeys]
  );
  const privateContactPubkeys = useMemo(
    () => activeAccount?.privateContactPubkeys || [],
    [activeAccount?.privateContactPubkeys]
  );

  // Store raw private events from the last fetch for the decrypt query
  const privateRawEventsRef = useRef<NostrEvent[]>([]);

  const fetchEvents = useCallback(
    async (params: FetchParams): Promise<ParsedEvent[]> => {
      if (!pubkey) return [];

      const { rangeStart, rangeEnd, isoDates, dTags } = params;

      const authors: string[] =
        selectedContactPubkeys.length > 0
          ? [pubkey, ...selectedContactPubkeys]
          : [pubkey];

      const relays = getAllRelays();
      const commonArgs = [
        pubkey,
        relays,
        nsec || undefined,
        rangeStart,
        rangeEnd,
        authors,
        clientNsec || undefined,
      ] as const;

      // Build all filters for a single consolidated fetch
      const allFilters: Record<string, unknown>[] = [
        { kinds: [31923], authors, '#D': dTags },
        { kinds: [31922], authors, '#start': isoDates },
        { kinds: [31922, 31923], '#p': [pubkey] },
      ];

      if (selectedCalendarId) {
        allFilters.push({
          kinds: [31922, 31923],
          '#a': [`31924:${pubkey}:${selectedCalendarId}`],
        });
      }

      const [relayEvents, mdkEvents] = await Promise.all([
        nostrApi.fetchEvents(...commonArgs, allFilters),
        mdkSettings.enabled
          ? (async () => {
              const startMonth = new Date(rangeStart * 1000)
                .toISOString()
                .slice(0, 7);
              const endMonth = new Date(rangeEnd * 1000)
                .toISOString()
                .slice(0, 7);
              const months = [startMonth];
              if (endMonth !== startMonth) months.push(endMonth);

              const mdkResults = await Promise.all(
                months.map((m) => nostrApi.fetchInvisibleEvents(m))
              );
              return mdkResults
                .flat()
                .map((ev) => ({ ...ev, is_invisible: true }));
            })()
          : Promise.resolve([]),
      ]);

      const rawEvents = [...relayEvents, ...mdkEvents];
      console.log('[useEventQueries] Total raw events:', rawEvents.length);

      // Store private events for reference
      const freshPrivateEvents = rawEvents.filter((e) => e.is_private);
      console.log(
        '[useEventQueries] Private events found:',
        freshPrivateEvents.length
      );

      if (freshPrivateEvents.length > 0) {
        privateRawEventsRef.current = freshPrivateEvents;

        // Decrypt immediately after receiving
        if (nsec) {
          const requests = freshPrivateEvents.map((e) => ({
            id: e.id,
            pubkey: e.pubkey,
            encrypted_title: e.tags.find((t) => t[0] === 'title')?.[1],
            encrypted_content: e.content || undefined,
            encrypted_location: e.tags.find(
              (t) => t[0] === 'location' && t[1]
            )?.[1],
          }));

          console.log('[useEventQueries] Decrypting requests:', requests);

          try {
            const results = await nostrApi.decryptPrivateEvents(
              nsec,
              relays,
              requests,
              clientNsec || undefined
            );

            console.log('[useEventQueries] Decryption results:', results);

            // Create a map for easy lookup during parsing
            const decryptMap = new Map(results.map((r) => [r.id, r]));

            // Update rawEvents with decrypted fields where available
            rawEvents.forEach((e) => {
              if (e.is_private) {
                const decrypted = decryptMap.get(e.id);
                if (decrypted) {
                  if (decrypted.title) {
                    console.log(
                      '[useEventQueries] Decrypting with nsec:',
                      nsec.substring(0, 10) + '...',
                      'and relays:',
                      relays
                    );
                    console.log(
                      '[useEventQueries] Decrypting requests:',
                      requests
                    );
                    e.tags = e.tags.filter((t) => t[0] !== 'title');
                    e.tags.push(['title', decrypted.title]);
                  }
                  if (decrypted.description) {
                    e.content = decrypted.description;
                  }
                  if (decrypted.location) {
                    e.tags = e.tags.filter((t) => t[0] !== 'location');
                    e.tags.push(['location', decrypted.location]);
                  }
                }
              }
            });
          } catch (error) {
            console.error(
              '[useEventQueries] Immediate decryption failed:',
              error
            );
          }
        } else {
          console.warn('[useEventQueries] No nsec available for decryption');
        }
      }

      const parsed = rawEvents.map(parseNostrEvent);

      // Deduplicate by identifier, keeping the most recent version
      const uniqueMap = new Map<string, ParsedEvent>();
      for (const event of parsed) {
        const existing = uniqueMap.get(event.identifier);
        if (!existing || event.createdAt > existing.createdAt) {
          uniqueMap.set(event.identifier, event);
        }
      }

      // Merge with cached events to ensure stability during relay propagation.
      // We return everything that is either fresh from the relay OR already in our cache
      // and within the current time range, as long as it wasn't recently pruned.
      const resultMap = new Map<string, ParsedEvent>();

      // 1. Start with what's in the Zustand cache for this range
      const { accounts } = useAppStore.getState();
      const cached = accounts[pubkey]?.cachedEvents || [];
      for (const e of cached) {
        if (e.start >= rangeStart && e.start <= rangeEnd) {
          resultMap.set(e.identifier, e);
        }
      }

      // 2. Overlay fresh relay data — fresher events win
      for (const e of parsed) {
        const existing = resultMap.get(e.identifier);
        if (!existing || e.createdAt >= existing.createdAt) {
          resultMap.set(e.identifier, e);
        }
      }

      // 3. Prune deleted events:
      // Any cached event whose start falls within this fetch range
      // but wasn't returned by the relay has been deleted.
      // GRACE PERIOD: Don't prune events created in the last 5 minutes to allow for relay propagation.
      const now = Math.floor(Date.now() / 1000);
      const freshIdentifiers = new Set(uniqueMap.keys());
      const stale = cached.filter(
        (e) =>
          e.start >= rangeStart &&
          e.start <= rangeEnd &&
          !freshIdentifiers.has(e.identifier) &&
          now - e.createdAt > 300 // 5 minute grace period
      );

      if (stale.length > 0) {
        const staleIdentifiers = new Set(stale.map((e) => e.identifier));
        removeCachedEvents(Array.from(staleIdentifiers));
        for (const id of staleIdentifiers) {
          resultMap.delete(id);
        }
      }

      // 4. Update the Zustand cache with all fresh data
      setCachedEvents(parsed);

      return Array.from(resultMap.values());
    },
    [
      pubkey,
      getAllRelays,
      nsec,
      clientNsec,
      selectedContactPubkeys,
      selectedCalendarId,
      setCachedEvents,
      removeCachedEvents,
      mdkSettings,
    ]
  );

  // --- View-based fetch params ---
  const viewParams = useMemo(
    () => getViewFetchParams(currentDate, view, weekStartsOn),
    // keyRange encodes the exact view+date, so it's a stable memo key
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [currentDate.getTime(), view, weekStartsOn]
  );

  // For week/day views, keep previous data visible while fetching in the background
  const useBackgroundFetch =
    view === 'week' || view === 'day' || view === 'month';

  const viewQuery = useQuery({
    queryKey: [
      'events-view',
      pubkey,
      viewParams.keyRange,
      onlyContacts,
      useDifferentTimestamp,
      selectedCalendarId,
      selectedContactPubkeys,
      publicContactPubkeys,
      privateContactPubkeys,
    ],
    queryFn: () => fetchEvents(viewParams),
    enabled: !!pubkey,
    staleTime: 5 * 60_000,
    gcTime: 1000 * 60 * 60 * 24,
    refetchInterval: 5 * 60_000,
    ...(useBackgroundFetch && { placeholderData: keepPreviousData }),
  });

  // --- User RSVPs for filtering ---
  const userRSVPsQuery = useQuery({
    queryKey: ['userRSVPs', pubkey],
    queryFn: () =>
      pubkey ? nostrApi.fetchUserRSVPs(pubkey, getAllRelays()) : [],
    enabled: !!pubkey,
    staleTime: 60_000,
  });

  const userRSVPMap = useMemo(() => {
    const map = new Map<string, 'accepted' | 'declined' | 'tentative'>();
    if (!userRSVPsQuery.data) return map;

    const sorted = [...userRSVPsQuery.data].sort(
      (a, b) => b.created_at - a.created_at
    );

    for (const ev of sorted) {
      const parsed = parseRSVP(ev);
      if (parsed && !map.has(parsed.eventId)) {
        map.set(parsed.eventId, parsed.status);
      }
    }
    return map;
  }, [userRSVPsQuery.data]);

  const queryClient = useQueryClient();

  const eventsQuery = {
    data: viewQuery.data || [],
    // Only show loading on initial fetch (no data yet),
    // not on background refetches when navigating between dates
    isLoading: useBackgroundFetch
      ? viewQuery.isPending && !viewQuery.isPlaceholderData
      : viewQuery.isLoading,
    refetch: async () => {
      await queryClient.invalidateQueries({ queryKey: ['events-view'] });
      await viewQuery.refetch();
    },
  };

  return { eventsQuery, userRSVPMap };
}
