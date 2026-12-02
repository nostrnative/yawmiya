import { describe, it, expect } from 'vitest';
import {
  INDEXER_RELAYS,
  MAX_ACCOUNT_RELAYS,
  MAX_RECIPIENT_RELAYS,
  MAX_RELAYS_PER_RECIPIENT,
  mergeAccountRelays,
  normalizeRelayUrl,
  recipientRelays,
  remoteSignerRelays,
  uniqueRelays,
  withIndexerRelays,
  withRecipientRelays,
} from '../relays';

describe('normalizeRelayUrl', () => {
  it('strips trailing slashes and lowercases scheme and host', () => {
    expect(normalizeRelayUrl('wss://relay.damus.io/')).toBe(
      'wss://relay.damus.io'
    );
    expect(normalizeRelayUrl('  WSS://Nostr.Oxtr.Dev//  ')).toBe(
      'wss://nostr.oxtr.dev'
    );
    expect(normalizeRelayUrl('ws://localhost:4869')).toBe(
      'ws://localhost:4869'
    );
    expect(normalizeRelayUrl('wss://relay.example.com/inbox/')).toBe(
      'wss://relay.example.com/inbox'
    );
  });

  it('rejects non-websocket and malformed URLs', () => {
    expect(normalizeRelayUrl('https://relay.damus.io')).toBeNull();
    expect(normalizeRelayUrl('relay.damus.io')).toBeNull();
    expect(normalizeRelayUrl('')).toBeNull();
  });
});

describe('uniqueRelays / withIndexerRelays', () => {
  it('dedupes after normalising and drops invalid entries', () => {
    expect(
      uniqueRelays([
        'wss://nos.lol/',
        'wss://nos.lol',
        'not a relay',
        'wss://relay.primal.net',
      ])
    ).toEqual(['wss://nos.lol', 'wss://relay.primal.net']);
  });

  it('appends indexer relays after the account relays', () => {
    const relays = withIndexerRelays([
      'wss://nostr.oxtr.dev/',
      'wss://relay.damus.io/',
    ]);
    expect(relays.slice(0, 2)).toEqual([
      'wss://nostr.oxtr.dev',
      'wss://relay.damus.io',
    ]);
    for (const indexer of INDEXER_RELAYS) expect(relays).toContain(indexer);
    expect(new Set(relays).size).toBe(relays.length);
  });
});

describe('remoteSignerRelays', () => {
  it('reads every relay parameter of a bunker URI', () => {
    const uri =
      'bunker://' +
      'f'.repeat(64) +
      '?relay=wss://relay.damus.io/&relay=wss%3A%2F%2Fnostr.oxtr.dev%2F';
    expect(remoteSignerRelays(uri)).toEqual([
      'wss://relay.damus.io',
      'wss://nostr.oxtr.dev',
    ]);
  });

  it('returns nothing for a missing or unparsable URI', () => {
    expect(remoteSignerRelays(null)).toEqual([]);
    expect(remoteSignerRelays('not a uri')).toEqual([]);
    expect(remoteSignerRelays(`bunker://${'f'.repeat(64)}`)).toEqual([]);
  });
});

describe('mergeAccountRelays', () => {
  it('appends new discovered relays after the current ones', () => {
    expect(
      mergeAccountRelays(
        ['wss://relay.damus.io', 'wss://nos.lol'],
        ['wss://relay.damus.io/', 'wss://nostr.oxtr.dev/', 'wss://nos.lol']
      )
    ).toEqual([
      'wss://relay.damus.io',
      'wss://nos.lol',
      'wss://nostr.oxtr.dev',
    ]);
  });

  it('never drops a current relay, even past the cap or when unparsable', () => {
    const current = Array.from(
      { length: MAX_ACCOUNT_RELAYS + 2 },
      (_, i) => `wss://r${i}.example.com`
    );
    current.push('my-custom-relay');
    const merged = mergeAccountRelays(current, ['wss://new.example.com']);
    expect(merged).toEqual(current);
  });

  it('stops adding discovered relays at the cap', () => {
    const discovered = Array.from(
      { length: 20 },
      (_, i) => `wss://d${i}.example.com`
    );
    const merged = mergeAccountRelays(['wss://relay.damus.io'], discovered, 4);
    expect(merged).toEqual([
      'wss://relay.damus.io',
      'wss://d0.example.com',
      'wss://d1.example.com',
      'wss://d2.example.com',
    ]);
  });

  it('collapses duplicates in the current list', () => {
    expect(mergeAccountRelays(['wss://nos.lol/', 'wss://nos.lol'], [])).toEqual(
      ['wss://nos.lol']
    );
  });
});

describe('recipientRelays', () => {
  it('prefers NIP-65 read relays, then inbox relays, capped per recipient', () => {
    expect(
      recipientRelays({
        nip65ReadRelays: ['wss://read.one/', 'not a relay'],
        inboxRelays: ['wss://read.one', 'wss://inbox.one', 'wss://inbox.two'],
      })
    ).toEqual(['wss://read.one', 'wss://inbox.one', 'wss://inbox.two']);
    expect(
      recipientRelays({
        nip65ReadRelays: [
          'wss://a.io',
          'wss://b.io',
          'wss://c.io',
          'wss://d.io',
        ],
        inboxRelays: ['wss://inbox.one'],
      })
    ).toHaveLength(MAX_RELAYS_PER_RECIPIENT);
  });
});

describe('withRecipientRelays', () => {
  it('appends recipient relays the author does not already use', () => {
    expect(
      withRecipientRelays(
        ['wss://nostr.oxtr.dev/', 'wss://relay.damus.io'],
        [
          ['wss://relay.damus.io', 'wss://bob.inbox'],
          ['wss://bob.inbox', 'wss://carol.read'],
        ]
      )
    ).toEqual([
      'wss://nostr.oxtr.dev/',
      'wss://relay.damus.io',
      'wss://bob.inbox',
      'wss://carol.read',
    ]);
  });

  it('adds at most MAX_RECIPIENT_RELAYS relays', () => {
    const recipients = Array.from({ length: 10 }, (_, i) => [
      `wss://r${i}a.io`,
      `wss://r${i}b.io`,
    ]);
    const relays = withRecipientRelays(['wss://own.io'], recipients);
    expect(relays).toHaveLength(1 + MAX_RECIPIENT_RELAYS);
    expect(relays[0]).toBe('wss://own.io');
  });
});
