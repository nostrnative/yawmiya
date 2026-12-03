import { useEffect, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';

/**
 * Refetch every query when the active account's relay list changes, whether
 * relay discovery grew it or the user edited it in Settings: what was loaded
 * from the old list misses events that live only on the new relays. Logging
 * in or switching accounts is not a relay change.
 */
export function useRefetchOnRelayChange(
  pubkey: string | null,
  relays: readonly string[]
) {
  const queryClient = useQueryClient();
  const relaysKey = relays.join(',');
  const loaded = useRef({ pubkey, relaysKey });

  useEffect(() => {
    const previous = loaded.current;
    loaded.current = { pubkey, relaysKey };
    if (previous.pubkey === pubkey && previous.relaysKey !== relaysKey) {
      queryClient.invalidateQueries();
    }
  }, [queryClient, pubkey, relaysKey]);
}
