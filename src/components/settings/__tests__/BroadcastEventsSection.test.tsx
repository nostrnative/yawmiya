import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { BroadcastEventsSection } from '../BroadcastEventsSection';
import { nostrApi } from '@/lib/api';
import type { RelayBroadcastResult } from '@/lib/nostr';
import { useAppStore, type UserAccount } from '@/lib/store';

vi.mock('@/lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api')>();
  return {
    ...actual,
    nostrApi: { ...actual.nostrApi, broadcastAccountEvents: vi.fn() },
  };
});

const broadcast = vi.mocked(nostrApi.broadcastAccountEvents);

/** A relay result; `accepted` defaults to everything sent minus failures. */
function result(
  relay: string,
  counts: Partial<Omit<RelayBroadcastResult, 'relay'>>
): RelayBroadcastResult {
  const sent = counts.sent ?? 0;
  const failed = counts.failed ?? 0;
  return {
    relay,
    alreadyHad: 0,
    accepted: sent - failed,
    checkFailed: false,
    ...counts,
    sent,
    failed,
  };
}
const PK = 'a'.repeat(64);

function useAccount(relays: string[], remoteSignerUri: string | null) {
  useAppStore.setState({
    activePubkey: PK,
    accounts: {
      [PK]: {
        pubkey: PK,
        relays,
        remoteSignerUri,
        cachedEvents: [],
      } as unknown as UserAccount,
    },
    localRelay: 'ws://localhost:4869',
    syncEnabled: false,
  });
}

describe('BroadcastEventsSection', () => {
  beforeEach(() => {
    broadcast.mockReset();
  });

  it('broadcasts only after confirmation, reading signer relays too', async () => {
    useAccount(
      ['wss://nostr.oxtr.dev', 'wss://relay.damus.io'],
      `bunker://${'b'.repeat(64)}?relay=wss://relay.nsec.app`
    );
    broadcast.mockResolvedValue({
      eventsFound: 82,
      relays: [
        result('wss://nostr.oxtr.dev', { alreadyHad: 45, sent: 37 }),
        result('wss://relay.damus.io', { sent: 82, failed: 82 }),
      ],
    });
    const user = userEvent.setup();
    render(<BroadcastEventsSection />);

    await user.click(screen.getByRole('button', { name: /broadcast events/i }));
    expect(broadcast).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Broadcast' }));

    await waitFor(() =>
      expect(screen.getByRole('status')).toHaveTextContent(
        'Sent 37 events to 1 relay · 1 relay failed'
      )
    );
    expect(broadcast).toHaveBeenCalledWith(
      PK,
      ['wss://nostr.oxtr.dev', 'wss://relay.damus.io', 'wss://relay.nsec.app'],
      ['wss://nostr.oxtr.dev', 'wss://relay.damus.io']
    );
    expect(screen.getByText('wss://relay.damus.io: 0/82')).toBeInTheDocument();
    expect(screen.queryByText(/nostr\.oxtr\.dev:/)).not.toBeInTheDocument();
  });

  it('cancelling the confirmation publishes nothing', async () => {
    useAccount(['wss://relay.damus.io'], null);
    const user = userEvent.setup();
    render(<BroadcastEventsSection />);

    await user.click(screen.getByRole('button', { name: /broadcast events/i }));
    await user.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(broadcast).not.toHaveBeenCalled();
  });

  it('disables the button while broadcasting', async () => {
    useAccount(['wss://relay.damus.io'], null);
    let finish: (v: Awaited<ReturnType<typeof broadcast>>) => void = () => {};
    broadcast.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    const user = userEvent.setup();
    render(<BroadcastEventsSection />);

    await user.click(screen.getByRole('button', { name: /broadcast events/i }));
    await user.click(screen.getByRole('button', { name: 'Broadcast' }));

    expect(
      screen.getByRole('button', { name: /broadcasting/i })
    ).toBeDisabled();
    finish({
      eventsFound: 1,
      relays: [result('wss://relay.damus.io', { sent: 1 })],
    });
    await waitFor(() =>
      expect(screen.getByRole('status')).toHaveTextContent(
        'Sent 1 event to 1 relay'
      )
    );
  });

  it('reports when no events were found', async () => {
    useAccount(['wss://relay.damus.io'], null);
    broadcast.mockResolvedValue({
      eventsFound: 0,
      relays: [result('wss://relay.damus.io', {})],
    });
    const user = userEvent.setup();
    render(<BroadcastEventsSection />);

    await user.click(screen.getByRole('button', { name: /broadcast events/i }));
    await user.click(screen.getByRole('button', { name: 'Broadcast' }));

    await waitFor(() =>
      expect(screen.getByRole('status')).toHaveTextContent(
        'No calendar events found on your relays.'
      )
    );
  });

  it('summarises up-to-date, updated and failed relays together', async () => {
    useAccount(['wss://a.example', 'wss://b.example', 'wss://c.example'], null);
    broadcast.mockResolvedValue({
      eventsFound: 40,
      relays: [
        result('wss://a.example', { alreadyHad: 40 }),
        result('wss://b.example', { alreadyHad: 3, sent: 37 }),
        result('wss://c.example', { sent: 40, failed: 30, checkFailed: true }),
      ],
    });
    const user = userEvent.setup();
    render(<BroadcastEventsSection />);

    await user.click(screen.getByRole('button', { name: /broadcast events/i }));
    expect(
      screen.getByText(/only to the relays missing them/)
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Broadcast' }));

    await waitFor(() =>
      expect(screen.getByRole('status')).toHaveTextContent(
        '1 relay already up to date · sent 37 events to 1 relay · 1 relay failed'
      )
    );
    expect(screen.getByText('wss://c.example: 10/40')).toBeInTheDocument();
  });
});
