import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { invoke } from '@tauri-apps/api/core';
import {
  RECIPIENT_LOOKUP_TIMEOUT_MS,
  withRecipientOutboxRelays,
} from '../outbox';
import { INDEXER_RELAYS } from '../relays';

const mockInvoke = vi.mocked(invoke);
const OWN = ['wss://nostr.oxtr.dev'];

/** Each test uses fresh pubkeys: lookups are cached for the app run. */
let nextKey = 0;
const freshPubkey = () => (nextKey++).toString(16).padStart(64, '0');

function relayListsFor(lists: Record<string, string[]>) {
  const queried: Array<{ pubkey: string; relays: string[] }> = [];
  mockInvoke.mockImplementation(async (cmd, args) => {
    if (cmd !== 'fetch_relay_lists') throw new Error(`unexpected ${cmd}`);
    const { pubkey, relays } = args as { pubkey: string; relays: string[] };
    queried.push({ pubkey, relays });
    if (!(pubkey in lists)) throw new Error('offline');
    return {
      nip65Relays: lists[pubkey],
      nip65ReadRelays: lists[pubkey],
      inboxRelays: [],
    };
  });
  return queried;
}

describe('withRecipientOutboxRelays', () => {
  beforeEach(() => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('adds the read relays of p-tagged users, looked up on the indexers', async () => {
    const bob = freshPubkey();
    const carol = freshPubkey();
    const queried = relayListsFor({
      [bob]: ['wss://bob.read/'],
      [carol]: ['wss://carol.read', 'wss://nostr.oxtr.dev'],
    });

    await expect(
      withRecipientOutboxRelays(OWN, [bob, carol, bob], 'author')
    ).resolves.toEqual([
      'wss://nostr.oxtr.dev',
      'wss://bob.read',
      'wss://carol.read',
    ]);
    expect(queried).toEqual([
      { pubkey: bob, relays: INDEXER_RELAYS },
      { pubkey: carol, relays: INDEXER_RELAYS },
    ]);
  });

  it('skips the author and empty entries without a lookup', async () => {
    const author = freshPubkey();
    const queried = relayListsFor({});
    await expect(
      withRecipientOutboxRelays(OWN, [author, undefined, ''], author)
    ).resolves.toBe(OWN);
    expect(queried).toEqual([]);
  });

  it('caches lookups for the session', async () => {
    const bob = freshPubkey();
    const queried = relayListsFor({ [bob]: ['wss://bob.read'] });
    await withRecipientOutboxRelays(OWN, [bob]);
    await expect(withRecipientOutboxRelays(OWN, [bob])).resolves.toEqual([
      'wss://nostr.oxtr.dev',
      'wss://bob.read',
    ]);
    expect(queried).toHaveLength(1);
  });

  it('publishes to the own relays when a lookup fails, and retries it next time', async () => {
    const bob = freshPubkey();
    const queried = relayListsFor({});
    await expect(withRecipientOutboxRelays(OWN, [bob])).resolves.toEqual(OWN);
    await withRecipientOutboxRelays(OWN, [bob]);
    expect(queried).toHaveLength(2);
  });

  it('does not wait longer than the lookup timeout', async () => {
    vi.useFakeTimers();
    const slow = freshPubkey();
    const fast = freshPubkey();
    mockInvoke.mockImplementation(async (_cmd, args) => {
      const { pubkey } = args as { pubkey: string };
      if (pubkey === slow) await new Promise(() => undefined);
      return {
        nip65Relays: [],
        nip65ReadRelays: ['wss://fast.read'],
        inboxRelays: [],
      };
    });

    const result = withRecipientOutboxRelays(OWN, [slow, fast]);
    await vi.advanceTimersByTimeAsync(RECIPIENT_LOOKUP_TIMEOUT_MS);
    await expect(result).resolves.toEqual([
      'wss://nostr.oxtr.dev',
      'wss://fast.read',
    ]);
  });
});
