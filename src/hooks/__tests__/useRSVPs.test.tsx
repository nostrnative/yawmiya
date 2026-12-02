import { describe, it, expect, beforeEach, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { invoke } from '@tauri-apps/api/core';
import type { ReactNode } from 'react';
import { useRSVPs } from '../useRSVPs';
import { useAppStore } from '@/lib/store';
import { nostrApi } from '@/lib/api';

vi.mock('@/lib/api', () => ({
  nostrApi: {
    publishRSVP: vi.fn(async () => 'rsvp-id'),
    fetchRSVPs: vi.fn(async () => []),
  },
}));

const api = vi.mocked(nostrApi);
const mockInvoke = vi.mocked(invoke);
const AUTHOR = 'a'.repeat(64);
const CAROL = 'c'.repeat(64);
const OWN_RELAY = 'wss://nostr.oxtr.dev';

function wrapper({ children }: { children: ReactNode }) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
}

describe('useRSVPs publish (NIP-65 outbox)', () => {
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

  it('sends an RSVP to the read relays of the event author', async () => {
    const { result } = renderHook(
      () => useRSVPs(`31923:${CAROL}:meeting`, CAROL),
      { wrapper }
    );
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    await result.current.publishRSVP({ status: 'accepted' });
    expect(api.publishRSVP).toHaveBeenCalledWith(
      `keyref:${AUTHOR}`,
      [OWN_RELAY, 'wss://cccc.read'],
      `31923:${CAROL}:meeting`,
      'accepted',
      CAROL,
      undefined,
      undefined,
      undefined
    );
  });
});
