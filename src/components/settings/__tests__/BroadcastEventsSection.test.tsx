import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { BroadcastEventsSection } from '../BroadcastEventsSection';
import { nostrApi } from '@/lib/api';
import { useAppStore, type UserAccount } from '@/lib/store';

vi.mock('@/lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api')>();
  return {
    ...actual,
    nostrApi: { ...actual.nostrApi, broadcastAccountEvents: vi.fn() },
  };
});

const broadcast = vi.mocked(nostrApi.broadcastAccountEvents);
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
        { relay: 'wss://nostr.oxtr.dev', accepted: 82, failed: 0 },
        { relay: 'wss://relay.damus.io', accepted: 0, failed: 82 },
      ],
    });
    const user = userEvent.setup();
    render(<BroadcastEventsSection />);

    await user.click(screen.getByRole('button', { name: /broadcast events/i }));
    expect(broadcast).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Broadcast' }));

    await waitFor(() =>
      expect(screen.getByRole('status')).toHaveTextContent(
        'Sent 82 events to 1/2 relays'
      )
    );
    expect(broadcast).toHaveBeenCalledWith(
      PK,
      ['wss://nostr.oxtr.dev', 'wss://relay.damus.io', 'wss://relay.nsec.app'],
      ['wss://nostr.oxtr.dev', 'wss://relay.damus.io']
    );
    expect(screen.getByText('wss://relay.damus.io: 0/82')).toBeInTheDocument();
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
      relays: [{ relay: 'wss://relay.damus.io', accepted: 1, failed: 0 }],
    });
    await waitFor(() =>
      expect(screen.getByRole('status')).toHaveTextContent(
        'Sent 1 event to 1/1 relays'
      )
    );
  });

  it('reports when no events were found', async () => {
    useAccount(['wss://relay.damus.io'], null);
    broadcast.mockResolvedValue({
      eventsFound: 0,
      relays: [{ relay: 'wss://relay.damus.io', accepted: 0, failed: 0 }],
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
});
