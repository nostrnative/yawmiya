import { describe, it, expect, beforeEach, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { invoke } from '@tauri-apps/api/core';
import type { ReactNode } from 'react';
import { useEventMutations } from '../use-event-mutations';
import { useAppStore } from '@/lib/store';
import { nostrApi } from '@/lib/api';

vi.mock('@/lib/api', () => ({
  nostrApi: {
    publishBatchEvents: vi.fn(async () => ['new-id']),
    deleteEvent: vi.fn(async () => 'deleted'),
  },
}));

const api = vi.mocked(nostrApi);
const mockInvoke = vi.mocked(invoke);
const AUTHOR = 'a'.repeat(64);
const BOB = 'b'.repeat(64);
const OWN_RELAY = 'wss://nostr.oxtr.dev';

function wrapper({ children }: { children: ReactNode }) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
}

describe('useEventMutations publish (NIP-65 outbox)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockInvoke.mockImplementation(async (cmd, args) => {
      if (cmd !== 'fetch_relay_lists') return undefined;
      const { pubkey } = args as { pubkey: string };
      return {
        nip65Relays: [],
        nip65ReadRelays: [`wss://${pubkey.slice(0, 4)}.read`],
        inboxRelays: [],
      };
    });
    const s = useAppStore.getState();
    for (const pk of Object.keys(s.accounts)) s.removeAccount(pk);
    s.addAccount({
      pubkey: AUTHOR,
      signerRef: `keyref:${AUTHOR}`,
      clientRef: null,
      signerType: 'local',
      remoteSignerUri: null,
    });
    useAppStore.getState().setRelays([OWN_RELAY]);
  });

  it('sends an invite to the read relays of its invitees', async () => {
    const { result } = renderHook(() => useEventMutations(), { wrapper });
    await result.current.publishEventMutation.mutateAsync([
      {
        identifier: 'meeting',
        title: 'Meeting',
        start: 1_800_000_000,
        is_all_day: false,
        p_tags: [BOB, AUTHOR],
      } as never,
    ]);
    expect(api.publishBatchEvents).toHaveBeenCalledWith(
      `keyref:${AUTHOR}`,
      [OWN_RELAY, 'wss://bbbb.read'],
      expect.any(Array),
      undefined
    );
  });

  it('sends a deletion to the read relays of the deleted event invitees', async () => {
    const qc = new QueryClient();
    qc.setQueryData(
      ['events-view', 'month'],
      [{ id: 'old-id', identifier: 'meeting', invitees: [BOB] }]
    );
    const { result } = renderHook(() => useEventMutations(), {
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={qc}>{children}</QueryClientProvider>
      ),
    });
    // Settling refetches the seeded query, which has no query function;
    // only the publish arguments matter here.
    result.current.deleteEventMutation.mutate('old-id');
    await waitFor(() =>
      expect(api.deleteEvent).toHaveBeenCalledWith(
        `keyref:${AUTHOR}`,
        [OWN_RELAY, 'wss://bbbb.read'],
        ['old-id'],
        undefined
      )
    );
  });
});
