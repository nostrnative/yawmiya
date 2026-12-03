import { describe, it, expect, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useRefetchOnRelayChange } from '../useRefetchOnRelayChange';

const PK_A = 'a'.repeat(64);
const PK_B = 'b'.repeat(64);

function setup(pubkey: string | null, relays: string[]) {
  const queryClient = new QueryClient();
  const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
  const hook = renderHook(
    (props: { pubkey: string | null; relays: string[] }) =>
      useRefetchOnRelayChange(props.pubkey, props.relays),
    { wrapper, initialProps: { pubkey, relays } }
  );
  return { invalidate, rerender: hook.rerender };
}

describe('useRefetchOnRelayChange', () => {
  it('refetches all queries when a relay is added or removed', () => {
    const { invalidate, rerender } = setup(PK_A, ['wss://nos.lol']);
    expect(invalidate).not.toHaveBeenCalled();

    rerender({
      pubkey: PK_A,
      relays: ['wss://nos.lol', 'wss://nostr.oxtr.dev'],
    });
    expect(invalidate).toHaveBeenCalledTimes(1);
    expect(invalidate).toHaveBeenCalledWith();

    rerender({ pubkey: PK_A, relays: ['wss://nostr.oxtr.dev'] });
    expect(invalidate).toHaveBeenCalledTimes(2);
  });

  it('does not refetch when the relays are re-created unchanged', () => {
    const { invalidate, rerender } = setup(PK_A, ['wss://nos.lol']);
    rerender({ pubkey: PK_A, relays: ['wss://nos.lol'] });
    expect(invalidate).not.toHaveBeenCalled();
  });

  it('does not refetch on login or account switch', () => {
    const { invalidate, rerender } = setup(null, []);
    rerender({ pubkey: PK_A, relays: ['wss://nos.lol'] });
    rerender({ pubkey: PK_B, relays: ['wss://relay.damus.io'] });
    expect(invalidate).not.toHaveBeenCalled();
  });
});
