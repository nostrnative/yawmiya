import { describe, it, expect, beforeEach, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { invoke } from '@tauri-apps/api/core';
import type { ReactNode } from 'react';
import { resetEventQueryCaches, useEventQueries } from '../use-event-queries';
import { clearDecryptCache } from '../decrypt-private';
import { getMonthFetchParams } from '../fetch-params';
import { useAppStore } from '@/lib/store';
import type { GroupSync, NostrEvent } from '@/lib/api';

const ME = 'a'.repeat(64);
const mockInvoke = vi.mocked(invoke);
const JUNE_15 = new Date('2026-06-15T12:00:00.000Z');

function calendarEvent(identifier: string, start: number): NostrEvent {
  return {
    id: `${identifier}-id`.padEnd(64, '0'),
    pubkey: ME,
    created_at: 1_780_000_000,
    kind: 31923,
    tags: [
      ['d', identifier],
      ['title', identifier],
      ['start', String(start)],
    ],
    content: '',
    is_private: false,
  } as NostrEvent;
}

function wrapper({ children }: { children: ReactNode }) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

describe('useEventQueries', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetEventQueryCaches();
    clearDecryptCache();
    const s = useAppStore.getState();
    for (const pk of Object.keys(s.accounts)) s.removeAccount(pk);
    s.addAccount({
      pubkey: ME,
      signerRef: `keyref:${ME}`,
      clientRef: null,
      signerType: 'local',
      remoteSignerUri: null,
    });
    useAppStore.getState().setRelays(['wss://relay.example']);
  });

  it('shows relay events before the group calendar sync resolves', async () => {
    const groupSync = deferred<GroupSync>();
    const publicEvent = calendarEvent('public', 1_781_524_800);
    const invisibleEvent = calendarEvent('shared', 1_781_611_200);
    mockInvoke.mockImplementation(async (cmd) => {
      if (cmd === 'fetch_calendar_events') return [publicEvent];
      if (cmd === 'fetch_group_events') return groupSync.promise;
      return [];
    });

    const { result } = renderHook(() => useEventQueries(JUNE_15, 'month'), {
      wrapper,
    });

    await waitFor(() =>
      expect(result.current.eventsQuery.data.map((e) => e.identifier)).toEqual([
        'public',
      ])
    );
    expect(mockInvoke).toHaveBeenCalledWith(
      'fetch_group_events',
      expect.anything()
    );

    groupSync.resolve({ events: [invisibleEvent], deleted: [] });
    await waitFor(() =>
      expect(
        result.current.eventsQuery.data.map((e) => e.identifier).sort()
      ).toEqual(['public', 'shared'])
    );
    const shared = result.current.eventsQuery.data.find(
      (e) => e.identifier === 'shared'
    );
    expect(shared?.is_invisible).toBe(true);
  });

  it('prefetches the previous and next month after the current one', async () => {
    mockInvoke.mockImplementation(async (cmd) => {
      if (cmd === 'fetch_group_events') return { events: [], deleted: [] };
      return [];
    });
    const fetchedRangeStarts = () =>
      mockInvoke.mock.calls
        .filter(([cmd]) => cmd === 'fetch_calendar_events')
        .map(([, args]) => (args as { rangeStart: number }).rangeStart);
    const monthStart = (iso: string) =>
      getMonthFetchParams(new Date(iso)).rangeStart;

    const qc = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const { rerender } = renderHook(
      ({ date }) => useEventQueries(date, 'month'),
      {
        initialProps: { date: JUNE_15 },
        wrapper: ({ children }: { children: ReactNode }) => (
          <QueryClientProvider client={qc}>{children}</QueryClientProvider>
        ),
      }
    );

    await waitFor(() =>
      expect(fetchedRangeStarts()).toEqual([
        monthStart('2026-06-15T12:00:00Z'),
        monthStart('2026-05-15T12:00:00Z'),
        monthStart('2026-07-15T12:00:00Z'),
      ])
    );

    // Moving to the prefetched July fetches only August.
    rerender({ date: new Date('2026-07-15T12:00:00.000Z') });
    await waitFor(() => expect(fetchedRangeStarts()).toHaveLength(4));
    expect(fetchedRangeStarts()[3]).toBe(monthStart('2026-08-15T12:00:00Z'));
  });

  it('decrypts only a month that stays on screen, not one skipped through', async () => {
    const juneStart = getMonthFetchParams(JUNE_15).rangeStart;
    const augStart = getMonthFetchParams(
      new Date('2026-08-15T12:00:00Z')
    ).rangeStart;
    const junePrivate = {
      ...calendarEvent('june-private', 1_781_524_800),
      is_private: true,
    } as NostrEvent;
    const augPrivate = {
      ...calendarEvent('aug-private', 1_786_795_200),
      is_private: true,
    } as NostrEvent;
    mockInvoke.mockImplementation(async (cmd, args) => {
      if (cmd === 'fetch_group_events') return { events: [], deleted: [] };
      if (cmd === 'decrypt_private_events') {
        const reqs = (args as { events: { id: string }[] }).events;
        return reqs.map((r) => ({ id: r.id, title: 'Plain' }));
      }
      if (cmd === 'fetch_calendar_events') {
        const { rangeStart } = args as { rangeStart: number };
        if (rangeStart === juneStart) return [junePrivate];
        if (rangeStart === augStart) return [augPrivate];
      }
      return [];
    });
    const decryptedIds = () =>
      mockInvoke.mock.calls
        .filter(([cmd]) => cmd === 'decrypt_private_events')
        .flatMap(([, a]) =>
          (a as { events: { id: string }[] }).events.map((r) => r.id)
        );

    const qc = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const { result, rerender } = renderHook(
      ({ date }) => useEventQueries(date, 'month'),
      {
        initialProps: { date: JUNE_15 },
        wrapper: ({ children }: { children: ReactNode }) => (
          <QueryClientProvider client={qc}>{children}</QueryClientProvider>
        ),
      }
    );
    // June is shown (as a placeholder) but the user moves on at once.
    await waitFor(() =>
      expect(
        result.current.eventsQuery.data.some(
          (e) => e.identifier === 'june-private'
        )
      ).toBe(true)
    );
    rerender({ date: new Date('2026-07-15T12:00:00.000Z') });
    rerender({ date: new Date('2026-08-15T12:00:00.000Z') });

    // August stays on screen and gets decrypted; June never reached the signer.
    await waitFor(
      () =>
        expect(
          result.current.eventsQuery.data.find(
            (e) => e.identifier === 'aug-private'
          )?.title
        ).toBe('Plain'),
      { timeout: 3000 }
    );
    expect(decryptedIds()).toEqual([augPrivate.id]);
  });

  it('prefetching a month never asks the signer to decrypt', async () => {
    // A private event in July (next month): prefetch must not decrypt it.
    const julyPrivate = {
      ...calendarEvent('july-private', 1_783_944_000),
      is_private: true,
    } as NostrEvent;
    mockInvoke.mockImplementation(async (cmd, args) => {
      if (cmd === 'fetch_group_events') return { events: [], deleted: [] };
      if (cmd === 'decrypt_private_events') {
        const reqs = (args as { events: { id: string }[] }).events;
        return reqs.map((r) => ({ id: r.id, title: 'Plain' }));
      }
      if (cmd === 'fetch_calendar_events') {
        const { rangeStart } = args as { rangeStart: number };
        return rangeStart ===
          getMonthFetchParams(new Date('2026-07-15T12:00:00Z')).rangeStart
          ? [julyPrivate]
          : [];
      }
      return [];
    });
    const decryptCalls = () =>
      mockInvoke.mock.calls.filter(([cmd]) => cmd === 'decrypt_private_events');
    const fetchCalls = () =>
      mockInvoke.mock.calls.filter(([cmd]) => cmd === 'fetch_calendar_events');

    const qc = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const { result, rerender } = renderHook(
      ({ date }) => useEventQueries(date, 'month'),
      {
        initialProps: { date: JUNE_15 },
        wrapper: ({ children }: { children: ReactNode }) => (
          <QueryClientProvider client={qc}>{children}</QueryClientProvider>
        ),
      }
    );
    await waitFor(() => expect(fetchCalls()).toHaveLength(3));
    expect(decryptCalls()).toHaveLength(0);

    // Showing July reuses the prefetched relay response and only then
    // decrypts July's private event.
    rerender({ date: new Date('2026-07-15T12:00:00.000Z') });
    await waitFor(
      () =>
        expect(
          result.current.eventsQuery.data.find(
            (e) => e.identifier === 'july-private'
          )?.title
        ).toBe('Plain'),
      { timeout: 3000 }
    );
    expect(decryptCalls()).toHaveLength(1);
    const julyFetches = fetchCalls().filter(
      ([, a]) =>
        (a as { rangeStart: number }).rangeStart ===
        getMonthFetchParams(new Date('2026-07-15T12:00:00Z')).rangeStart
    );
    expect(julyFetches).toHaveLength(1);
  });

  it('removes a cached invisible event only on a group tombstone', async () => {
    const gone = calendarEvent('gone', 1_781_524_800);
    const kept = calendarEvent('kept', 1_781_611_200);
    mockInvoke.mockImplementation(async (cmd) => {
      if (cmd === 'fetch_group_events') {
        return { events: [gone, kept], deleted: [] };
      }
      return [];
    });
    const first = renderHook(() => useEventQueries(JUNE_15, 'month'), {
      wrapper,
    });
    await waitFor(() =>
      expect(first.result.current.eventsQuery.data).toHaveLength(2)
    );
    first.unmount();

    mockInvoke.mockImplementation(async (cmd) => {
      if (cmd === 'fetch_group_events')
        return { events: [], deleted: ['gone'] };
      return [];
    });
    const { result } = renderHook(() => useEventQueries(JUNE_15, 'month'), {
      wrapper,
    });
    await waitFor(() =>
      expect(
        useAppStore
          .getState()
          .accounts[ME].cachedEvents.map((e) => e.identifier)
      ).toEqual(['kept'])
    );
    expect(result.current.eventsQuery.data.map((e) => e.identifier)).toEqual([
      'kept',
    ]);
  });
});
