import { describe, it, expect, beforeEach, vi } from 'vitest';
import { invoke } from '@tauri-apps/api/core';
import {
  useAppStore,
  DEFAULT_CREATOR_LIGHTNING_ADDRESS,
  discoverAccountRelays,
  migrateLegacySecrets,
  UserAccount,
} from '../store';
import { MAX_ACCOUNT_RELAYS } from '../relays';
import { secretsApi, StoredAccount } from '../secrets';
import type { ParsedEvent } from '../nostr-utils';

const PK_A = 'a'.repeat(64);
const PK_B = 'b'.repeat(64);
const BUNKER = `bunker://${'c'.repeat(64)}?relay=wss://relay.nsec.app`;
const mockInvoke = vi.mocked(invoke);

/** What `secrets_store_account` returns for an account. */
function stored(
  pubkey: string,
  signerType: 'local' | 'bunker' = 'local',
  withClient = false
): StoredAccount {
  return {
    pubkey,
    signerRef: `keyref:${pubkey}`,
    clientRef: withClient ? `keyref:${pubkey}:client` : null,
    signerType,
    remoteSignerUri: signerType === 'bunker' ? BUNKER : null,
  };
}

async function resetStore() {
  mockInvoke.mockResolvedValue(undefined);
  const s = useAppStore.getState();
  for (const pubkey of Object.keys(s.accounts)) {
    s.removeAccount(pubkey);
  }
  // Let the fire-and-forget secret deletions finish before the next test
  // installs its own invoke mock.
  await new Promise((r) => setTimeout(r, 0));
}

describe('account store', () => {
  beforeEach(resetStore);

  it('adds a local-key account by handle and makes it active', () => {
    useAppStore.getState().addAccount(stored(PK_A));
    const s = useAppStore.getState();
    expect(s.activePubkey).toBe(PK_A);
    expect(s.accounts[PK_A].nsec).toBe(`keyref:${PK_A}`);
    expect(s.accounts[PK_A].clientNsec).toBeNull();
    expect(s.accounts[PK_A].signerType).toBe('local');
    expect(s.accounts[PK_A].relays.length).toBeGreaterThan(0);
    expect(s.getnsec()).toBe(`keyref:${PK_A}`);
  });

  it('a re-login keeps the account relays and settings and replaces the signer', () => {
    useAppStore.getState().addAccount(stored(PK_A));
    useAppStore.getState().setRelays(['wss://nostr.oxtr.dev']);
    useAppStore.getState().setSelectedCalendarId('work');

    useAppStore.getState().addAccount(stored(PK_A, 'bunker', true));

    const acct = useAppStore.getState().accounts[PK_A];
    expect(acct.relays).toEqual(['wss://nostr.oxtr.dev']);
    expect(acct.selectedCalendarId).toBe('work');
    expect(acct.signerType).toBe('bunker');
    expect(acct.clientNsec).toBe(`keyref:${PK_A}:client`);
    expect(acct.remoteSignerUri).toBe(BUNKER);
    expect(useAppStore.getState().activePubkey).toBe(PK_A);
  });

  it('adds a bunker account with its client key handle', () => {
    useAppStore.getState().addAccount(stored(PK_B, 'bunker', true));
    const acct = useAppStore.getState().accounts[PK_B];
    expect(acct.nsec).toBe(`keyref:${PK_B}`);
    expect(acct.clientNsec).toBe(`keyref:${PK_B}:client`);
    expect(acct.signerType).toBe('bunker');
    expect(acct.remoteSignerUri).toBe(BUNKER);
  });

  it('a re-login for a removed account waits for the pending delete', async () => {
    useAppStore.getState().addAccount(stored(PK_A));
    const order: string[] = [];
    const blocked: Array<() => void> = [];
    const finishDelete = () => blocked.forEach((r) => r());
    mockInvoke.mockImplementation(async (cmd) => {
      order.push(`${cmd}:start`);
      if (cmd === 'secrets_delete_account') {
        await new Promise<void>((r) => blocked.push(r));
      }
      order.push(`${cmd}:end`);
      return cmd === 'secrets_store_account' ? stored(PK_A) : undefined;
    });
    useAppStore.getState().removeAccount(PK_A);
    const relogin = secretsApi.storeAccount('nsec1again', null, PK_A);
    await vi.waitFor(() =>
      expect(order).toContain('secrets_delete_account:start')
    );
    expect(order).not.toContain('secrets_store_account:start');
    finishDelete();
    await relogin;
    expect(order).toEqual([
      'secrets_delete_account:start',
      'secrets_delete_account:end',
      'secrets_store_account:start',
      'secrets_store_account:end',
    ]);
  });

  it('deletes stored secrets on removal, closing a bunker session first', async () => {
    useAppStore.getState().addAccount(stored(PK_B, 'bunker', true));
    mockInvoke.mockClear();
    useAppStore.getState().removeAccount(PK_B);
    await vi.waitFor(() =>
      expect(mockInvoke).toHaveBeenCalledWith('secrets_delete_account', {
        pubkey: PK_B,
      })
    );
    expect(mockInvoke.mock.calls.map((c) => c[0])).toEqual([
      'bunker_disconnect',
      'secrets_delete_account',
    ]);
    expect(mockInvoke).toHaveBeenCalledWith('bunker_disconnect', {
      uri: `keyref:${PK_B}`,
      clientNsec: `keyref:${PK_B}:client`,
    });
  });

  it('switches between accounts and ignores unknown pubkeys', () => {
    const s = useAppStore.getState();
    s.addAccount(stored(PK_A));
    s.addAccount(stored(PK_B));
    expect(useAppStore.getState().activePubkey).toBe(PK_B);
    useAppStore.getState().switchAccount(PK_A);
    expect(useAppStore.getState().activePubkey).toBe(PK_A);
    useAppStore.getState().switchAccount('nope');
    expect(useAppStore.getState().activePubkey).toBe(PK_A);
  });

  it('removes the active account and falls back to another one', () => {
    const s = useAppStore.getState();
    s.addAccount(stored(PK_A));
    s.addAccount(stored(PK_B));
    useAppStore.getState().removeAccount(PK_B);
    expect(useAppStore.getState().activePubkey).toBe(PK_A);
    useAppStore.getState().removeAccount(PK_A);
    expect(useAppStore.getState().activePubkey).toBeNull();
    expect(useAppStore.getState().accounts).toEqual({});
  });

  it('updates only the active account', () => {
    const s = useAppStore.getState();
    s.addAccount(stored(PK_A));
    s.addAccount(stored(PK_B));
    useAppStore.getState().updateActiveAccount({ selectedCalendarId: 'work' });
    expect(useAppStore.getState().accounts[PK_B].selectedCalendarId).toBe(
      'work'
    );
    expect(useAppStore.getState().accounts[PK_A].selectedCalendarId).toBeNull();
  });

  it('merges local relay into the relay list without duplicates', () => {
    useAppStore.getState().addAccount(stored(PK_A));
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
    expect(migrated.accounts[PK_A].signerType).toBe('local');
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

  it('v7 → v8 moves the former default creator address', () => {
    const migrated = migrate(
      {
        accounts: {},
        activePubkey: null,
        zapSettings: {
          creatorLightningAddress: 'gnarlyfinder777@walletofsatoshi.com',
          creatorPubkey: '',
        },
      },
      7
    ) as ReturnType<typeof useAppStore.getState>;
    expect(migrated.zapSettings.creatorLightningAddress).toBe(
      'thefux@minibits.cash'
    );
  });

  it('v7 → v8 keeps a custom creator address', () => {
    const migrated = migrate(
      {
        accounts: {},
        activePubkey: null,
        zapSettings: {
          creatorLightningAddress: 'someone@example.org',
          creatorPubkey: '',
        },
      },
      7
    ) as ReturnType<typeof useAppStore.getState>;
    expect(migrated.zapSettings.creatorLightningAddress).toBe(
      'someone@example.org'
    );
  });

  it('v6 → v7 drops the dead relay.0xchat.com from every account', () => {
    const migrated = migrate(
      {
        accounts: {
          [PK_A]: {
            pubkey: PK_A,
            relays: ['wss://relay.damus.io', 'wss://relay.0xchat.com/'],
          },
          [PK_B]: { pubkey: PK_B, relays: ['wss://relay.0xchat.com'] },
        },
        activePubkey: PK_A,
      },
      6
    ) as ReturnType<typeof useAppStore.getState>;
    expect(migrated.accounts[PK_A].relays).toEqual(['wss://relay.damus.io']);
    expect(migrated.accounts[PK_B].relays).toEqual([
      'wss://relay.damus.io',
      'wss://nos.lol',
      'wss://relay.primal.net',
    ]);
  });

  it('new accounts do not use relay.0xchat.com', () => {
    useAppStore.getState().addAccount(stored(PK_A));
    expect(useAppStore.getState().accounts[PK_A].relays).not.toContain(
      'wss://relay.0xchat.com'
    );
  });

  it('v5 → v6 records non-secret signer metadata', () => {
    const secretUri = `${BUNKER}&secret=onetime`;
    const migrated = migrate(
      {
        accounts: {
          [PK_A]: { pubkey: PK_A, nsec: 'nsec1raw', clientNsec: null },
          [PK_B]: { pubkey: PK_B, nsec: secretUri, clientNsec: 'nsec1c' },
        },
        activePubkey: PK_A,
      },
      5
    ) as ReturnType<typeof useAppStore.getState>;
    expect(migrated.accounts[PK_A].signerType).toBe('local');
    expect(migrated.accounts[PK_A].remoteSignerUri).toBeNull();
    expect(migrated.accounts[PK_B].signerType).toBe('bunker');
    const shown = migrated.accounts[PK_B].remoteSignerUri ?? '';
    expect(shown).toContain('relay.nsec.app');
    expect(shown).not.toContain('secret');
  });
});

describe('migrateLegacySecrets (raw keys → secure storage)', () => {
  const RAW_NSEC = 'nsec1rawlocalsecretkey';
  const RAW_CLIENT = 'nsec1rawclientsecretkey';
  const SECRET_BUNKER = `${BUNKER}&secret=onetime`;

  function legacyAccount(
    pubkey: string,
    nsec: string,
    clientNsec: string | null,
    signerType: 'local' | 'bunker'
  ): UserAccount {
    useAppStore.getState().addAccount(stored(pubkey, signerType));
    return {
      ...useAppStore.getState().accounts[pubkey],
      nsec,
      clientNsec,
    };
  }

  function seedLegacyState() {
    const a = legacyAccount(PK_A, RAW_NSEC, null, 'local');
    const b = legacyAccount(PK_B, SECRET_BUNKER, RAW_CLIENT, 'bunker');
    useAppStore.setState({ accounts: { [PK_A]: a, [PK_B]: b } });
  }

  function storeMock() {
    mockInvoke.mockImplementation(async (cmd, args) => {
      if (cmd !== 'secrets_store_account') return undefined;
      const { pubkey, clientSecret } = args as {
        pubkey: string;
        clientSecret: string | null;
      };
      return stored(
        pubkey,
        pubkey === PK_B ? 'bunker' : 'local',
        clientSecret !== null
      );
    });
  }

  beforeEach(resetStore);

  it('replaces raw secrets with handles and persists no secret', async () => {
    seedLegacyState();
    expect(window.localStorage.getItem('calendar-storage')).toContain(RAW_NSEC);
    storeMock();

    await expect(migrateLegacySecrets()).resolves.toBe(2);

    expect(mockInvoke).toHaveBeenCalledWith('secrets_store_account', {
      signer: RAW_NSEC,
      clientSecret: null,
      pubkey: PK_A,
    });
    expect(mockInvoke).toHaveBeenCalledWith('secrets_store_account', {
      signer: SECRET_BUNKER,
      clientSecret: RAW_CLIENT,
      pubkey: PK_B,
    });
    const { accounts } = useAppStore.getState();
    expect(accounts[PK_A].nsec).toBe(`keyref:${PK_A}`);
    expect(accounts[PK_A].clientNsec).toBeNull();
    expect(accounts[PK_B].nsec).toBe(`keyref:${PK_B}`);
    expect(accounts[PK_B].clientNsec).toBe(`keyref:${PK_B}:client`);
    expect(accounts[PK_B].signerType).toBe('bunker');

    const persisted = window.localStorage.getItem('calendar-storage') ?? '';
    expect(persisted).toContain(`keyref:${PK_A}`);
    for (const secret of [RAW_NSEC, RAW_CLIENT, 'secret=onetime', 'nsec1']) {
      expect(persisted).not.toContain(secret);
    }
  });

  it('is idempotent', async () => {
    seedLegacyState();
    storeMock();
    await migrateLegacySecrets();
    const after = window.localStorage.getItem('calendar-storage');
    mockInvoke.mockClear();

    await expect(migrateLegacySecrets()).resolves.toBe(0);
    expect(mockInvoke).not.toHaveBeenCalled();
    expect(window.localStorage.getItem('calendar-storage')).toBe(after);
  });

  it('keeps the raw secret (never drops it) when secure storage fails', async () => {
    seedLegacyState();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    mockInvoke.mockRejectedValue('keychain and file fallback unavailable');

    await expect(migrateLegacySecrets()).resolves.toBe(0);
    const { accounts } = useAppStore.getState();
    expect(accounts[PK_A].nsec).toBe(RAW_NSEC);
    expect(accounts[PK_B].nsec).toBe(SECRET_BUNKER);
    expect(accounts[PK_B].clientNsec).toBe(RAW_CLIENT);

    // The next start retries and succeeds.
    storeMock();
    await expect(migrateLegacySecrets()).resolves.toBe(2);
    expect(useAppStore.getState().accounts[PK_A].nsec).toBe(`keyref:${PK_A}`);
  });

  it('does not resurrect an account removed during migration', async () => {
    seedLegacyState();
    let release: () => void = () => {};
    mockInvoke.mockImplementation(async (cmd, args) => {
      if (cmd !== 'secrets_store_account') return undefined;
      await new Promise<void>((r) => (release = r));
      return stored((args as { pubkey: string }).pubkey);
    });
    const running = migrateLegacySecrets();
    await vi.waitFor(() => expect(mockInvoke).toHaveBeenCalled());
    useAppStore.getState().removeAccount(PK_A);
    release();
    await vi.waitFor(() =>
      expect(
        mockInvoke.mock.calls.filter((c) => c[0] === 'secrets_store_account')
      ).toHaveLength(2)
    );
    release();
    await running;
    expect(useAppStore.getState().accounts[PK_A]).toBeUndefined();
  });
});

describe('setCachedEvents', () => {
  beforeEach(resetStore);

  const base: ParsedEvent = {
    id: 'e1',
    title: 'Test',
    description: 'notes',
    start: 1_900_000_000,
    location: '',
    isAllDay: false,
    identifier: 'private-1',
    createdAt: 100,
    kind: 31923,
    calendarIds: [],
    pubkey: PK_A,
    invitees: [],
    isPrivate: true,
    rawTags: [['title', 'Test']],
    needsDecryption: false,
  };
  const placeholder: ParsedEvent = {
    ...base,
    title: 'Private Event',
    description: '',
    rawTags: [['title', 'Private Event']],
    needsDecryption: true,
  };
  const cached = () => useAppStore.getState().accounts[PK_A].cachedEvents;

  it('keeps the decrypted copy when a realtime placeholder of the same event arrives', () => {
    useAppStore.getState().addAccount(stored(PK_A));
    useAppStore.getState().setCachedEvents([base]);
    useAppStore.getState().setCachedEvents([placeholder]);
    expect(cached()).toHaveLength(1);
    expect(cached()[0].title).toBe('Test');
    expect(cached()[0].needsDecryption).toBe(false);
  });

  it('replaces a placeholder with the decrypted copy', () => {
    useAppStore.getState().addAccount(stored(PK_A));
    useAppStore.getState().setCachedEvents([placeholder]);
    useAppStore.getState().setCachedEvents([base]);
    expect(cached()[0].title).toBe('Test');
  });

  it('accepts a newer version of the event even before it is decrypted', () => {
    useAppStore.getState().addAccount(stored(PK_A));
    useAppStore.getState().setCachedEvents([base]);
    useAppStore
      .getState()
      .setCachedEvents([{ ...placeholder, id: 'e2', createdAt: 200 }]);
    expect(cached()[0].id).toBe('e2');
    expect(cached()[0].needsDecryption).toBe(true);
  });
});

describe('persistence', () => {
  it('never writes private-event plaintext to storage', () => {
    const PK = 'c'.repeat(64);
    useAppStore.getState().addAccount(stored(PK));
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

describe('discoverAccountRelays (NIP-65 outbox)', () => {
  beforeEach(resetStore);

  it('merges signer, NIP-65 and inbox relays and keeps user relays', async () => {
    useAppStore.getState().addAccount(stored(PK_B, 'bunker'));
    useAppStore.getState().setRelays(['wss://my.relay/']);
    const queried: string[][] = [];
    mockInvoke.mockImplementation(async (cmd, args) => {
      if (cmd !== 'fetch_relay_lists') return undefined;
      queried.push((args as { relays: string[] }).relays);
      return {
        nip65Relays: ['wss://relay.primal.net/', 'wss://my.relay'],
        nip65ReadRelays: [],
        inboxRelays: ['wss://inbox.example.com'],
        unreachableRelays: [],
      };
    });

    await expect(discoverAccountRelays(PK_B)).resolves.toBe(true);

    expect(queried[0]).toEqual([
      'wss://my.relay',
      'wss://purplepag.es',
      'wss://user.kindpag.es',
      'wss://relay.damus.io',
    ]);
    expect(useAppStore.getState().accounts[PK_B].relays).toEqual([
      'wss://my.relay',
      'wss://relay.nsec.app',
      'wss://relay.primal.net',
      'wss://inbox.example.com',
    ]);
    // A second run finds nothing new.
    await expect(discoverAccountRelays(PK_B)).resolves.toBe(false);
  });

  it('keeps the signer relays when a long NIP-65 list fills the cap', async () => {
    useAppStore.getState().addAccount(stored(PK_B, 'bunker'));
    useAppStore.getState().setRelays(['wss://my.relay']);
    const nip65Relays = Array.from(
      { length: 12 },
      (_, i) => `wss://nip65-${i}.example.com`
    );
    mockInvoke.mockImplementation(async (cmd) => {
      if (cmd !== 'fetch_relay_lists') return undefined;
      return {
        nip65Relays,
        nip65ReadRelays: nip65Relays,
        inboxRelays: [],
        unreachableRelays: [],
      };
    });

    await expect(discoverAccountRelays(PK_B)).resolves.toBe(true);

    const relays = useAppStore.getState().accounts[PK_B].relays;
    expect(relays).toHaveLength(MAX_ACCOUNT_RELAYS);
    expect(relays.slice(0, 2)).toEqual([
      'wss://my.relay',
      'wss://relay.nsec.app',
    ]);
    expect(relays.slice(2)).toEqual(nip65Relays.slice(0, 8));
  });

  it('adds the signer relays to a list that is already full', async () => {
    useAppStore.getState().addAccount(stored(PK_B, 'bunker'));
    const full = Array.from(
      { length: MAX_ACCOUNT_RELAYS },
      (_, i) => `wss://full-${i}.example.com`
    );
    useAppStore.getState().setRelays(full);
    mockInvoke.mockImplementation(async (cmd) => {
      if (cmd !== 'fetch_relay_lists') return undefined;
      return {
        nip65Relays: ['wss://extra.example.com'],
        nip65ReadRelays: [],
        inboxRelays: [],
        unreachableRelays: [],
      };
    });

    await expect(discoverAccountRelays(PK_B)).resolves.toBe(true);

    // Accounts filled up by an earlier discovery still pick up the signer
    // relays, but the NIP-65 list does not grow the list past the cap.
    expect(useAppStore.getState().accounts[PK_B].relays).toEqual([
      ...full,
      'wss://relay.nsec.app',
    ]);
  });

  it('skips listed relays that refused a connection but keeps user relays', async () => {
    useAppStore.getState().addAccount(stored(PK_B));
    useAppStore.getState().setRelays(['wss://down.example.com']);
    mockInvoke.mockImplementation(async (cmd) => {
      if (cmd !== 'fetch_relay_lists') return undefined;
      return {
        nip65Relays: [
          'wss://down.example.com',
          'wss://relay.0xchat.com',
          'wss://nos.lol',
        ],
        nip65ReadRelays: [],
        inboxRelays: ['wss://dead-inbox.example.com'],
        unreachableRelays: [
          'wss://down.example.com/',
          'wss://relay.0xchat.com/',
          'wss://dead-inbox.example.com/',
        ],
      };
    });

    await expect(discoverAccountRelays(PK_B)).resolves.toBe(true);

    expect(useAppStore.getState().accounts[PK_B].relays).toEqual([
      'wss://down.example.com',
      'wss://nos.lol',
    ]);
  });

  it('still adds the signer relays when the relay lists cannot be fetched', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    useAppStore.getState().addAccount(stored(PK_B, 'bunker'));
    useAppStore.getState().setRelays(['wss://nos.lol']);
    mockInvoke.mockImplementation(async (cmd) => {
      if (cmd === 'fetch_relay_lists') throw new Error('offline');
      return undefined;
    });

    await expect(discoverAccountRelays(PK_B)).resolves.toBe(true);
    expect(useAppStore.getState().accounts[PK_B].relays).toEqual([
      'wss://nos.lol',
      'wss://relay.nsec.app',
    ]);
  });

  it('does nothing for an unknown account', async () => {
    await expect(discoverAccountRelays(PK_A)).resolves.toBe(false);
  });
});
