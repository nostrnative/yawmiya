import { useMemo, useCallback } from 'react';
import {
  useQuery,
  keepPreviousData,
} from '@tanstack/react-query';
import { nostrApi } from '@/lib/api';
import { parseNostrEvent, ParsedEvent, parseRSVP } from '@/lib/nostr-utils';
import { useAppStore } from '@/lib/store';
import { getYearBaseFetchParams, getMonthFetchParams, FetchParams } from './fetch-params';

interface NostrFilter {
  kinds: number[];
  authors: string[];
  '#D'?: string[];
  '#start'?: string[];
}

/**
 * Two-tier event fetching:
 *
 * 1. **Year query** — fetches all events for the year the user is viewing.
 *    Each year gets its own React Query cache entry (key includes year).
 *    Refetches every 2 minutes so new events appear automatically.
 *
 * 2. **Month query** — fetches the active month only. Refetches every 60s.
 *    Ensures the currently visible month is always fresh.
 *
 * Both queries feed results into the Zustand `cachedEvents` store (additive).
 * The filter hook merges cached + fresh data so events from all visited years
 * are always available, even after switching away.
 */
export function useEventQueries(currentDate: Date) {
  const {
    activePubkey: pubkey,
    accounts,
    getAllRelays,
    useDifferentTimestamp,
    onlyContacts,
    setCachedEvents,
  } = useAppStore();

  const activeAccount = pubkey ? accounts[pubkey] : null;
  const nsec = activeAccount?.nsec;
  const clientNsec = activeAccount?.clientNsec;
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

  const fetchEvents = useCallback(
    async (params: FetchParams): Promise<ParsedEvent[]> => {
      if (!pubkey) return [];

      const { rangeStart, rangeEnd, isoDates, dTags } = params;

      const authors: string[] = selectedContactPubkeys.length > 0
        ? [pubkey, ...selectedContactPubkeys]
        : [pubkey];

      const filters: NostrFilter[] = [
        { kinds: [31923], authors, '#D': dTags },
        { kinds: [31922], authors, '#start': isoDates },
      ];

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

      // Additive merge into Zustand cache (persists across year switches)
      if (parsed.length > 0) {
        setCachedEvents(parsed);
      }

      // Deduplicate by identifier, keeping the most recent version
      const uniqueMap = new Map<string, ParsedEvent>();
      for (const event of parsed) {
        const existing = uniqueMap.get(event.identifier);
        if (!existing || event.createdAt > existing.createdAt) {
          uniqueMap.set(event.identifier, event);
        }
      }

      return Array.from(uniqueMap.values());
    },
    [pubkey, getAllRelays, nsec, clientNsec, selectedContactPubkeys, setCachedEvents]
  );

  // --- Tier 1: Year fetch (all events for the year being viewed) ---
  const currentYear = currentDate.getFullYear();
  const yearParams = useMemo(
    () => getYearBaseFetchParams(currentDate),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [currentYear]
  );

  const yearBaseQuery = useQuery({
    queryKey: [
      'events-year',
      pubkey,
      yearParams.keyRange,
      onlyContacts,
      useDifferentTimestamp,
      selectedContactPubkeys,
      publicContactPubkeys,
      privateContactPubkeys,
    ],
    queryFn: () => fetchEvents(yearParams),
    enabled: !!pubkey,
    staleTime: 2 * 60_000,
    gcTime: 1000 * 60 * 60 * 24,
    refetchInterval: 2 * 60_000, // Background refresh every 2 min
    placeholderData: keepPreviousData,
  });

  // --- Tier 2: Month fetch (active month, always fresh) ---
  const monthParams = useMemo(
    () => getMonthFetchParams(currentDate),
    [currentDate]
  );

  const monthQuery = useQuery({
    queryKey: [
      'events-month',
      pubkey,
      monthParams.keyRange,
      onlyContacts,
      useDifferentTimestamp,
      selectedContactPubkeys,
      publicContactPubkeys,
      privateContactPubkeys,
    ],
    queryFn: () => fetchEvents(monthParams),
    enabled: !!pubkey,
    staleTime: 60_000,
    gcTime: 1000 * 60 * 60 * 24,
    refetchInterval: 60_000,
    placeholderData: keepPreviousData,
  });

  // --- Merge year + month (fresh data for current view) ---
  // The filter hook will additionally merge these with the full Zustand cache,
  // so historical years stay visible even when the query key changes.
  const mergedEvents = useMemo(() => {
    const yearEvents = yearBaseQuery.data || [];
    const monthEvents = monthQuery.data || [];

    const uniqueMap = new Map<string, ParsedEvent>();

    for (const event of yearEvents) {
      uniqueMap.set(event.identifier, event);
    }

    // Month events override (they're fresher)
    for (const event of monthEvents) {
      const existing = uniqueMap.get(event.identifier);
      if (!existing || event.createdAt >= existing.createdAt) {
        uniqueMap.set(event.identifier, event);
      }
    }

    return Array.from(uniqueMap.values());
  }, [yearBaseQuery.data, monthQuery.data]);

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
    data: mergedEvents,
    isLoading: yearBaseQuery.isLoading && monthQuery.isLoading,
    refetch: async () => {
      await Promise.all([yearBaseQuery.refetch(), monthQuery.refetch()]);
    },
  };

  return { eventsQuery, userRSVPMap };
}
