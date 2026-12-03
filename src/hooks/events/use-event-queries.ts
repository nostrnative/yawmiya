import { useMemo, useCallback, useEffect } from 'react';
import { addMonths } from 'date-fns';
import {
  useQuery,
  useQueryClient,
  keepPreviousData,
} from '@tanstack/react-query';
import { nostrApi, NostrEvent, GroupSync } from '@/lib/api';
import {
  isPlaceholderOfDecrypted,
  parseNostrEvent,
  ParsedEvent,
  parseRSVP,
} from '@/lib/nostr-utils';
import { rekeyPendingKey, toInvisibleEvents } from '@/lib/groups';
import { useAppStore } from '@/lib/store';
import {
  applyDecrypted,
  buildDecryptRequest,
  decryptInBatches,
  memoisedPlaintext,
  type DecryptedFields,
} from './decrypt-private';
import { getViewFetchParams, FetchParams } from './fetch-params';

type ViewType = 'year' | 'month' | 'week' | 'day';

const VIEW_STALE_TIME = 5 * 60_000;
const VIEW_GC_TIME = 1000 * 60 * 60 * 24;
/** How long a prefetched relay response may stand in for a fresh fetch. */
const RAW_PREFETCH_TTL = 2 * 60_000;

/**
 * Relay responses for neighbouring months, fetched ahead of navigation.
 * Only the network round trip is done ahead of time: decrypting private
 * events waits until the month is actually shown, so prefetching never
 * queues remote-signer requests in front of the month on screen.
 */
const rawPrefetch = new Map<string, { at: number; events: NostrEvent[] }>();

/**
 * How long a view must stay on screen before its private events are sent to
 * the signer. A remote signer answers roughly one request at a time, so months
 * the user only skips through must not queue requests in front of the month
 * they stop on.
 */
export const DECRYPT_SETTLE_MS = 500;

/** Raw (encrypted) private events by id, for decrypting whatever is shown. */
const rawPrivateById = new Map<string, NostrEvent>();

function rememberRawPrivate(events: NostrEvent[]): void {
  if (rawPrivateById.size > 5000) rawPrivateById.clear();
  for (const e of events) rawPrivateById.set(e.id, e);
}

/** Forget prefetched relay responses and raw private events (tests). */
export function resetEventQueryCaches(): void {
  rawPrefetch.clear();
  rawPrivateById.clear();
}

function takeRawPrefetch(key: string): NostrEvent[] | undefined {
  const hit = rawPrefetch.get(key);
  rawPrefetch.delete(key);
  if (!hit || Date.now() - hit.at > RAW_PREFETCH_TTL) return undefined;
  return hit.events;
}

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

  const queryClient = useQueryClient();

  /** The relay round trip for one view range, without decryption. */
  const fetchRawEvents = useCallback(
    async (params: FetchParams): Promise<NostrEvent[]> => {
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

      // Invisible (group calendar) events come from the separate group sync
      // query, so a slow group sync never delays this view.
      return nostrApi.fetchEvents(...commonArgs, allFilters);
    },
    [
      pubkey,
      nsec,
      clientNsec,
      selectedContactPubkeys,
      selectedCalendarId,
      getAllRelays,
    ]
  );

  const fetchEvents = useCallback(
    async (
      params: FetchParams,
      queryKey: readonly unknown[]
    ): Promise<ParsedEvent[]> => {
      if (!pubkey) return [];

      const { rangeStart, rangeEnd } = params;

      let rawEvents =
        takeRawPrefetch(JSON.stringify(queryKey)) ??
        (await fetchRawEvents(params));

      // Private events resolve with plaintext decrypted earlier this session
      // or a placeholder; the signer is only asked once a view has settled on
      // screen (see the decrypt effect below). Never show ciphertext.
      const freshPrivateEvents = rawEvents.filter((e) => e.is_private);
      if (freshPrivateEvents.length > 0) {
        rememberRawPrivate(freshPrivateEvents);
        rawEvents = applyDecrypted(
          rawEvents,
          memoisedPlaintext(pubkey, freshPrivateEvents)
        );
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
        if (isPlaceholderOfDecrypted(e, existing)) continue;
        if (!existing || e.createdAt >= existing.createdAt) {
          resultMap.set(e.identifier, e);
        }
      }

      // 3. Prune deleted events:
      // Any cached event whose start falls within this fetch range
      // but wasn't returned by the relay has been deleted.
      // GRACE PERIOD: Don't prune events created in the last 5 minutes to allow for relay propagation.
      // Invisible events are pruned only by the group sync (see fetchGroupSync).
      const now = Math.floor(Date.now() / 1000);
      const freshIdentifiers = new Set(uniqueMap.keys());
      const stale = cached.filter(
        (e) =>
          !e.is_invisible &&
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
    [pubkey, fetchRawEvents, setCachedEvents, removeCachedEvents]
  );

  // Invisible events live in relay-synced group calendars. Always fetched
  // (no device-local toggle) so every device sees them. The sync is range
  // independent and runs beside the view query, never in front of it.
  const fetchGroupSync = useCallback(async (): Promise<ParsedEvent[]> => {
    if (!pubkey || !nsec) return [];
    let groupSync: GroupSync;
    try {
      groupSync = await nostrApi.fetchGroupEvents(
        nsec,
        getAllRelays(),
        clientNsec || undefined
      );
    } catch (error) {
      // A failed sync proves nothing: the query keeps its last data and the
      // re-key banner keeps its last known state.
      console.error(
        '[useEventQueries] Group calendar sync failed:',
        error instanceof Error ? error.message : String(error)
      );
      throw error;
    }
    // Re-keyed calendars waiting for their new key drive the banner.
    queryClient.setQueryData(
      rekeyPendingKey(pubkey),
      groupSync.rekey_pending ?? []
    );
    // Events of shared calendars keep their author's pubkey (the member who
    // wrote them) and carry the group they live in.
    const parsed = toInvisibleEvents(groupSync).map(parseNostrEvent);

    // Invisible events are only ever removed by an explicit tombstone: a
    // slow relay can return a partial result, which proves nothing.
    const freshIdentifiers = new Set(parsed.map((e) => e.identifier));
    const deleted = new Set(groupSync.deleted);
    const cached = useAppStore.getState().accounts[pubkey]?.cachedEvents || [];
    const staleIdentifiers = new Set(
      cached
        .filter(
          (e) =>
            e.is_invisible &&
            deleted.has(e.identifier) &&
            !freshIdentifiers.has(e.identifier)
        )
        .map((e) => e.identifier)
    );
    if (staleIdentifiers.size > 0) {
      removeCachedEvents(Array.from(staleIdentifiers));
      queryClient.setQueriesData<ParsedEvent[]>(
        { queryKey: ['events-view', pubkey] },
        (current) =>
          current?.filter(
            (e) => !(e.is_invisible && staleIdentifiers.has(e.identifier))
          )
      );
    }

    setCachedEvents(parsed);
    return parsed;
  }, [
    pubkey,
    nsec,
    clientNsec,
    getAllRelays,
    setCachedEvents,
    removeCachedEvents,
    queryClient,
  ]);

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

  // Relays are part of the key so switching relays refetches immediately.
  const relaysKey = getAllRelays().join(',');

  const viewQueryKey = useCallback(
    (keyRange: string) => [
      'events-view',
      pubkey,
      relaysKey,
      keyRange,
      onlyContacts,
      useDifferentTimestamp,
      selectedCalendarId,
      selectedContactPubkeys,
      publicContactPubkeys,
      privateContactPubkeys,
    ],
    [
      pubkey,
      relaysKey,
      onlyContacts,
      useDifferentTimestamp,
      selectedCalendarId,
      selectedContactPubkeys,
      publicContactPubkeys,
      privateContactPubkeys,
    ]
  );

  const viewQuery = useQuery({
    queryKey: viewQueryKey(viewParams.keyRange),
    queryFn: ({ queryKey }) => fetchEvents(viewParams, queryKey),
    enabled: !!pubkey,
    staleTime: VIEW_STALE_TIME,
    gcTime: VIEW_GC_TIME,
    refetchInterval: 5 * 60_000,
    ...(useBackgroundFetch && { placeholderData: keepPreviousData }),
  });

  // Decrypt the private events of the view on screen, once it has stayed on
  // screen for DECRYPT_SETTLE_MS. Results are memoised per (account, event)
  // and patched into this view's data and the persisted cache.
  const shownEvents = viewQuery.isPlaceholderData ? undefined : viewQuery.data;
  useEffect(() => {
    if (!pubkey || !nsec || !shownEvents) return;
    const pending = shownEvents
      .filter((e) => e.needsDecryption && rawPrivateById.has(e.id))
      .map((e) => rawPrivateById.get(e.id)!);
    if (pending.length === 0) return;
    const key = viewQueryKey(viewParams.keyRange);
    const relays = getAllRelays();
    let cancelled = false;
    // Patch each small batch in as soon as it is decrypted.
    const apply = (decrypted: Map<string, DecryptedFields>) => {
      if (useAppStore.getState().activePubkey !== pubkey) return;
      const late = applyDecrypted(
        pending.filter((e) => decrypted.has(e.id)),
        decrypted
      ).map(parseNostrEvent);
      if (late.length === 0) return;
      setCachedEvents(late);
      const lateById = new Map(late.map((e) => [e.id, e]));
      queryClient.setQueryData<ParsedEvent[]>(key, (current) =>
        current?.map((e) => lateById.get(e.id) ?? e)
      );
    };
    const timer = setTimeout(() => {
      decryptInBatches(
        pubkey,
        pending.map(buildDecryptRequest),
        (requests) =>
          nostrApi.decryptPrivateEvents(
            nsec,
            relays,
            requests,
            clientNsec || undefined
          ),
        apply,
        // Leaving the view stops further signer calls for it.
        () => cancelled
      ).catch((error) =>
        console.error(
          '[useEventQueries] Decryption failed:',
          error instanceof Error ? error.message : String(error)
        )
      );
    }, DECRYPT_SETTLE_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [
    shownEvents,
    pubkey,
    nsec,
    clientNsec,
    viewParams,
    viewQueryKey,
    getAllRelays,
    setCachedEvents,
    queryClient,
  ]);

  // Once a month has loaded, prefetch the previous and next month one after
  // the other, so prev/next navigation finds fresh data in the cache.
  // Background refetches of the current month do not re-trigger this.
  const monthLoaded =
    view === 'month' && viewQuery.isSuccess && !viewQuery.isPlaceholderData;
  const currentTime = currentDate.getTime();
  useEffect(() => {
    if (!pubkey || !monthLoaded) return;
    let cancelled = false;
    (async () => {
      for (const offset of [-1, 1]) {
        if (cancelled) return;
        const params = getViewFetchParams(
          addMonths(currentTime, offset),
          'month',
          weekStartsOn
        );
        const key = viewQueryKey(params.keyRange);
        const state = queryClient.getQueryState(key);
        if (state?.data && Date.now() - state.dataUpdatedAt < VIEW_STALE_TIME)
          continue;
        // Prefetch only the relay response; the month's query decrypts its
        // private events when the month is actually shown.
        try {
          const events = await fetchRawEvents(params);
          if (!cancelled)
            rawPrefetch.set(JSON.stringify(key), { at: Date.now(), events });
        } catch (error) {
          console.warn('[useEventQueries] Prefetch failed:', error);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [
    pubkey,
    monthLoaded,
    currentTime,
    weekStartsOn,
    queryClient,
    viewQueryKey,
    fetchRawEvents,
  ]);

  // Under the 'events-view' prefix so every events refresh (manual refresh,
  // publish, group changes) also re-syncs the group calendars, as before.
  const groupSyncQuery = useQuery({
    queryKey: ['events-view', pubkey, relaysKey, 'group-sync'],
    queryFn: fetchGroupSync,
    enabled: !!pubkey && !!nsec,
    staleTime: VIEW_STALE_TIME,
    gcTime: VIEW_GC_TIME,
    refetchInterval: 5 * 60_000,
    retry: false,
  });

  const viewEvents = viewQuery.data;
  const groupEvents = groupSyncQuery.data;
  const events = useMemo(() => {
    if (!groupEvents?.length) return viewEvents || [];
    const byIdentifier = new Map<string, ParsedEvent>();
    for (const e of viewEvents || []) byIdentifier.set(e.identifier, e);
    for (const e of groupEvents) {
      const existing = byIdentifier.get(e.identifier);
      if (!existing || e.createdAt >= existing.createdAt) {
        byIdentifier.set(e.identifier, e);
      }
    }
    return Array.from(byIdentifier.values());
  }, [viewEvents, groupEvents]);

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

  const eventsQuery = {
    data: events,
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
