import { describe, it, expect, beforeEach } from 'vitest';
import { useAppStore, DEFAULT_CREATOR_LIGHTNING_ADDRESS } from '../store';

const PK_A = 'a'.repeat(64);
const PK_B = 'b'.repeat(64);
const BUNKER = `bunker://${'c'.repeat(64)}?relay=wss://relay.nsec.app`;

function resetStore() {
  const s = useAppStore.getState();
  for (const pubkey of Object.keys(s.accounts)) {
    s.removeAccount(pubkey);
  }
}

describe('account store', () => {
  beforeEach(resetStore);

  it('adds a local-key account and makes it active', () => {
    useAppStore.getState().addAccount('nsec1local', PK_A);
    const s = useAppStore.getState();
    expect(s.activePubkey).toBe(PK_A);
    expect(s.accounts[PK_A].nsec).toBe('nsec1local');
    expect(s.accounts[PK_A].clientNsec).toBeNull();
    expect(s.accounts[PK_A].relays.length).toBeGreaterThan(0);
    expect(s.getnsec()).toBe('nsec1local');
  });

  it('adds a bunker account with its client key', () => {
    useAppStore.getState().addAccount(BUNKER, PK_B, 'nsec1client');
    const acct = useAppStore.getState().accounts[PK_B];
    expect(acct.nsec).toBe(BUNKER);
    expect(acct.clientNsec).toBe('nsec1client');
  });

  it('switches between accounts and ignores unknown pubkeys', () => {
    const s = useAppStore.getState();
    s.addAccount('nsec1a', PK_A);
    s.addAccount('nsec1b', PK_B);
    expect(useAppStore.getState().activePubkey).toBe(PK_B);
    useAppStore.getState().switchAccount(PK_A);
    expect(useAppStore.getState().activePubkey).toBe(PK_A);
    useAppStore.getState().switchAccount('nope');
    expect(useAppStore.getState().activePubkey).toBe(PK_A);
  });

  it('removes the active account and falls back to another one', () => {
    const s = useAppStore.getState();
    s.addAccount('nsec1a', PK_A);
    s.addAccount('nsec1b', PK_B);
    useAppStore.getState().removeAccount(PK_B);
    expect(useAppStore.getState().activePubkey).toBe(PK_A);
    useAppStore.getState().removeAccount(PK_A);
    expect(useAppStore.getState().activePubkey).toBeNull();
    expect(useAppStore.getState().accounts).toEqual({});
  });

  it('updates only the active account', () => {
    const s = useAppStore.getState();
    s.addAccount('nsec1a', PK_A);
    s.addAccount('nsec1b', PK_B);
    useAppStore.getState().updateActiveAccount({ selectedCalendarId: 'work' });
    expect(useAppStore.getState().accounts[PK_B].selectedCalendarId).toBe(
      'work'
    );
    expect(useAppStore.getState().accounts[PK_A].selectedCalendarId).toBeNull();
  });

  it('merges local relay into the relay list without duplicates', () => {
    useAppStore.getState().addAccount('nsec1a', PK_A);
    const relays = useAppStore.getState().getAllRelays();
    expect(new Set(relays).size).toBe(relays.length);
  });
});

describe('persisted state migration', () => {
  const migrate = useAppStore.persist.getOptions().migrate!;

  it('lifts a v1 single-account shape into the accounts map', () => {
    const migrated = migrate(
      {
        pubkey: PK_A,
        nsec: 'nsec1legacy',
        clientNsec: undefined,
        relays: ['wss://one'],
        lastSyncTimestamp: 42,
      },
      1
    ) as ReturnType<typeof useAppStore.getState>;
    expect(migrated.accounts[PK_A].nsec).toBe('nsec1legacy');
    expect(migrated.accounts[PK_A].relays).toEqual(['wss://one']);
    expect(migrated.activePubkey).toBe(PK_A);
  });

  it('backfills zap settings for v3 users with an empty address', () => {
    const migrated = migrate(
      {
        accounts: {},
        activePubkey: null,
        zapSettings: { creatorLightningAddress: '', creatorPubkey: 'x' },
      },
      3
    ) as ReturnType<typeof useAppStore.getState>;
    expect(migrated.zapSettings.creatorLightningAddress).toBe(
      DEFAULT_CREATOR_LIGHTNING_ADDRESS
    );
    expect(migrated.zapSettings.creatorPubkey).toBe('x');
  });

  it('leaves current-version state untouched', () => {
    const state = { accounts: {}, activePubkey: null, zapSettings: { a: 1 } };
    expect(migrate(state, 4)).toBe(state);
  });
});

describe('persistence', () => {
  it('never writes private-event plaintext to storage', () => {
    const PK = 'c'.repeat(64);
    useAppStore.getState().addAccount('nsec1x', PK);
    useAppStore.getState().setCachedEvents([
      {
        id: 'e1',
        title: 'Top secret dentist',
        description: 'Bring insurance card',
        start: 1_900_000_000,
        location: 'Main St',
        isAllDay: false,
        identifier: 'secret',
        createdAt: 1,
        kind: 31923,
        calendarIds: [],
        pubkey: PK,
        invitees: [],
        isPrivate: true,
        rawTags: [
          ['title', 'Top secret dentist'],
          ['location', 'Main St'],
          ['start', '1900000000'],
        ],
      },
    ]);
    const persisted = window.localStorage.getItem('calendar-storage') ?? '';
    expect(persisted).toContain('secret');
    expect(persisted).not.toMatch(
      /Top secret dentist|Bring insurance card|Main St/
    );
    // In memory the decrypted event is still available to the UI.
    expect(useAppStore.getState().accounts[PK].cachedEvents[0].title).toBe(
      'Top secret dentist'
    );
  });
});
