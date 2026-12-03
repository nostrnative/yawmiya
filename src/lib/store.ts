import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { CalendarEventRequest } from './api';
import {
  isPlaceholderOfDecrypted,
  ParsedEvent,
  redactPrivateEvent,
} from './nostr-utils';
import {
  forgetAccountSecrets,
  isRawSecret,
  secretsApi,
  StoredAccount,
} from './secrets';
import { redactBunkerUri, signerKind, SignerKind } from './signer';
import { AccountRelayLists, fetchRelayLists } from './nostr';
import {
  mergeAccountRelays,
  normalizeRelayUrl,
  remoteSignerRelays,
  uniqueRelays,
  withIndexerRelays,
} from './relays';

export const DEFAULT_CREATOR_LIGHTNING_ADDRESS = 'thefux@minibits.cash';

/** Previous default, replaced in persisted state by the v7 → v8 migration. */
const FORMER_CREATOR_LIGHTNING_ADDRESS = 'gnarlyfinder777@walletofsatoshi.com';

export interface UserAccount {
  /**
   * Handle (`keyref:<pubkey>`) for the signer credential, resolved in Rust.
   * Accounts persisted before v6 may still hold the raw key or bunker URI
   * until {@link migrateLegacySecrets} moves it to secure storage.
   */
  nsec: string | null;
  /** Handle for the NIP-46 client key (same caveat as `nsec`). */
  clientNsec: string | null;
  /** Non-secret: whether signing happens locally or on a remote signer. */
  signerType: SignerKind;
  /** Non-secret: remote signer URI without its one-time secret. */
  remoteSignerUri: string | null;
  pubkey: string | null;
  relays: string[];
  lastSyncTimestamp: number | null;
  pendingEvents: CalendarEventRequest[];
  cachedEvents: ParsedEvent[];
  selectedContactPubkeys: string[];
  interestedContactPubkeys: string[];
  publicContactPubkeys: string[];
  privateContactPubkeys: string[];
  selectedCalendarId: string | null;
  statusFilters: {
    accepted: boolean;
    tentative: boolean;
    declined: boolean;
    self: boolean;
  };
}

interface AppState {
  accounts: Record<string, UserAccount>;
  activePubkey: string | null;

  // Global settings (shared across accounts)
  theme: 'light' | 'dark' | 'system';
  notificationsEnabled: boolean;
  reminderInterval: number;
  localRelay: string | null;
  syncEnabled: boolean;
  syncIntervalMinutes: number;
  onlyContacts: boolean;
  hideDeclinedEvents: boolean;
  subscriptionEnabled: boolean;
  subscriptionNotificationEnabled: boolean;
  weekStartsOn: 0 | 1 | 5 | 6;
  useDifferentTimestamp: boolean;
  userTimezone: string | null;
  lastNotificationVisit: number;
  lastNotificationCollectedAt: number;
  currentDateISO: string;
  calendarView: 'year' | 'month' | 'week' | 'day';
  emailSettings: {
    method: 'smtp' | 'llm' | 'service' | 'none';
    smtp: {
      host: string;
      port: number;
      user: string;
      pass: string;
      from: string;
    };
    llmInstruction: string;
    serviceSettings: {
      endpoint: string;
      apiKey: string;
      paymentMethod: 'ecash' | 'lightning';
    };
    publicEmails: string[];
    privateEmails: string[];
  };
  zapSettings: {
    creatorLightningAddress: string;
    creatorPubkey: string;
  };

  // Actions
  /** Add (or replace) an account whose secrets Rust already stored. */
  addAccount: (account: StoredAccount) => void;
  switchAccount: (pubkey: string) => void;
  removeAccount: (pubkey: string) => void;
  updateActiveAccount: (updates: Partial<UserAccount>) => void;

  // Legacy/Helper getters (map to active account)
  getnsec: () => string | null;
  getPubkey: () => string | null;

  setRelays: (relays: string[]) => void;
  setNotificationsEnabled: (enabled: boolean) => void;
  setReminderInterval: (interval: number) => void;
  setSelectedCalendarId: (id: string | null) => void;
  setSelectedCalendar: (id: string | null) => void;
  setTheme: (theme: 'light' | 'dark' | 'system') => void;
  setLocalRelay: (relay: string | null) => void;
  setSyncEnabled: (enabled: boolean) => void;
  setSyncIntervalMinutes: (interval: number) => void;
  setOnlyContacts: (only: boolean) => void;
  setHideDeclinedEvents: (hide: boolean) => void;
  setSubscriptionEnabled: (enabled: boolean) => void;
  setSubscriptionNotificationEnabled: (enabled: boolean) => void;
  setWeekStartsOn: (day: 0 | 1 | 5 | 6) => void;
  setUseDifferentTimestamp: (use: boolean) => void;
  setUserTimezone: (tz: string | null) => void;
  setLastSyncTimestamp: (timestamp: number | null) => void;
  setLastNotificationVisit: (timestamp: number) => void;
  setLastNotificationCollectedAt: (timestamp: number) => void;
  setCurrentDateISO: (iso: string) => void;
  setCalendarView: (view: 'year' | 'month' | 'week' | 'day') => void;
  addPendingEvent: (event: CalendarEventRequest) => void;
  removePendingEvent: (eventId: string) => void;
  clearPendingEvents: () => void;
  setCachedEvents: (events: ParsedEvent[]) => void;
  removeCachedEvents: (identifiers: string[]) => void;
  clearCachedEvents: () => void;
  setSelectedContactPubkeys: (pubkeys: string[]) => void;
  setSelectedContacts: (pubkeys: string[]) => void;
  toggleSelectedContactPubkey: (pubkey: string) => void;
  setInterestedContactPubkeys: (pubkeys: string[]) => void;
  toggleInterestedContactPubkey: (pubkey: string) => void;
  setPublicContactPubkeys: (pubkeys: string[]) => void;
  setPrivateContactPubkeys: (pubkeys: string[]) => void;
  setEmailSettings: (settings: Partial<AppState['emailSettings']>) => void;
  setZapSettings: (settings: Partial<AppState['zapSettings']>) => void;
  setStatusFilters: (filters: UserAccount['statusFilters']) => void;
  getAllRelays: () => string[];
  logout: () => void;
}

const DEFAULT_RELAYS = [
  'wss://relay.damus.io',
  'wss://nos.lol',
  'wss://relay.primal.net',
];

/** Former default relay that no longer accepts connections. */
const DEAD_DEFAULT_RELAY = 'wss://relay.0xchat.com';

const createAccount = (stored: StoredAccount): UserAccount => ({
  nsec: stored.signerRef,
  pubkey: stored.pubkey,
  clientNsec: stored.clientRef || null,
  signerType: stored.signerType,
  remoteSignerUri: stored.remoteSignerUri || null,
  relays: [...DEFAULT_RELAYS],
  lastSyncTimestamp: null,
  pendingEvents: [],
  cachedEvents: [],
  selectedContactPubkeys: [],
  interestedContactPubkeys: [],
  publicContactPubkeys: [],
  privateContactPubkeys: [],
  selectedCalendarId: null,
  statusFilters: {
    accepted: true,
    tentative: true,
    declined: true,
    self: true,
  },
});

export const useAppStore = create<AppState>()(
  persist(
    (set, get) => ({
      accounts: {},
      activePubkey: null,

      theme: 'system',
      notificationsEnabled: false,
      reminderInterval: 1,
      localRelay: null,
      syncEnabled: false,
      syncIntervalMinutes: 5,
      onlyContacts: true,
      hideDeclinedEvents: false,
      subscriptionEnabled: true,
      subscriptionNotificationEnabled: true,
      weekStartsOn: 1,
      useDifferentTimestamp: false,
      userTimezone: null,
      lastNotificationVisit: 0,
      lastNotificationCollectedAt: 0,
      currentDateISO: new Date().toISOString(),
      calendarView: 'month',
      emailSettings: {
        method: 'none',
        smtp: {
          host: '',
          port: 587,
          user: '',
          pass: '',
          from: '',
        },
        llmInstruction:
          'Please send an email about this calendar event to the specified recipients.',
        serviceSettings: {
          endpoint: '',
          apiKey: '',
          paymentMethod: 'lightning',
        },
        publicEmails: [],
        privateEmails: [],
      },
      zapSettings: {
        creatorLightningAddress: DEFAULT_CREATOR_LIGHTNING_ADDRESS,
        creatorPubkey: '',
      },

      // Actions
      addAccount: (stored) => {
        const { accounts } = get();
        const existing = accounts[stored.pubkey];
        const fresh = createAccount(stored);
        // A re-login keeps the account's relays, caches and settings and
        // only replaces its signer.
        const account: UserAccount = existing
          ? {
              ...existing,
              nsec: fresh.nsec,
              clientNsec: fresh.clientNsec,
              signerType: fresh.signerType,
              remoteSignerUri: fresh.remoteSignerUri,
            }
          : fresh;
        set({
          accounts: { ...accounts, [stored.pubkey]: account },
          activePubkey: stored.pubkey,
        });
      },

      switchAccount: (pubkey) => {
        const { accounts } = get();
        if (accounts[pubkey]) {
          set({ activePubkey: pubkey });
        }
      },

      removeAccount: (pubkey) => {
        const { accounts, activePubkey } = get();
        const removed = accounts[pubkey];
        const newAccounts = { ...accounts };
        delete newAccounts[pubkey];

        set({
          accounts: newAccounts,
          activePubkey:
            activePubkey === pubkey
              ? Object.keys(newAccounts)[0] || null
              : activePubkey,
        });
        if (removed) {
          // Drop the NIP-46 session, then the keychain entries.
          forgetAccountSecrets(pubkey, removed).catch((e) =>
            console.warn('[secrets] could not delete account secrets', e)
          );
        }
      },

      updateActiveAccount: (updates) => {
        const { accounts, activePubkey } = get();
        if (!activePubkey || !accounts[activePubkey]) return;

        set({
          accounts: {
            ...accounts,
            [activePubkey]: { ...accounts[activePubkey], ...updates },
          },
        });
      },

      getnsec: () => {
        const { accounts, activePubkey } = get();
        return activePubkey ? accounts[activePubkey]?.nsec : null;
      },

      getPubkey: () => get().activePubkey,

      setRelays: (relays) => get().updateActiveAccount({ relays }),

      setNotificationsEnabled: (enabled) =>
        set({ notificationsEnabled: enabled }),
      setReminderInterval: (interval) => set({ reminderInterval: interval }),

      setSelectedCalendarId: (id) =>
        get().updateActiveAccount({ selectedCalendarId: id }),

      setSelectedCalendar: (id) =>
        get().updateActiveAccount({
          selectedCalendarId: id,
          selectedContactPubkeys: [],
        }),

      setTheme: (theme) => set({ theme }),
      setLocalRelay: (relay) => set({ localRelay: relay }),
      setSyncEnabled: (enabled) => set({ syncEnabled: enabled }),
      setSyncIntervalMinutes: (interval) =>
        set({ syncIntervalMinutes: interval }),
      setOnlyContacts: (only) => set({ onlyContacts: only }),
      setHideDeclinedEvents: (hide) => set({ hideDeclinedEvents: hide }),
      setSubscriptionEnabled: (enabled) =>
        set({ subscriptionEnabled: enabled }),
      setSubscriptionNotificationEnabled: (enabled) =>
        set({ subscriptionNotificationEnabled: enabled }),
      setWeekStartsOn: (day) => set({ weekStartsOn: day }),
      setUseDifferentTimestamp: (use) => set({ useDifferentTimestamp: use }),
      setUserTimezone: (tz) => set({ userTimezone: tz }),

      setLastSyncTimestamp: (timestamp) =>
        get().updateActiveAccount({ lastSyncTimestamp: timestamp }),

      setLastNotificationVisit: (timestamp) =>
        set({ lastNotificationVisit: timestamp }),
      setLastNotificationCollectedAt: (timestamp) =>
        set({ lastNotificationCollectedAt: timestamp }),
      setCurrentDateISO: (iso) => set({ currentDateISO: iso }),
      setCalendarView: (view) => set({ calendarView: view }),
      addPendingEvent: (event: CalendarEventRequest) => {
        const { accounts, activePubkey } = get();
        if (!activePubkey) return;
        const account = accounts[activePubkey];
        get().updateActiveAccount({
          pendingEvents: [...account.pendingEvents, event],
        });
      },

      removePendingEvent: (idOrIdentifier: string) => {
        const { accounts, activePubkey } = get();
        if (!activePubkey) return;
        const account = accounts[activePubkey];
        get().updateActiveAccount({
          pendingEvents: account.pendingEvents.filter(
            (e) =>
              e.identifier !== idOrIdentifier &&
              e.old_event_id !== idOrIdentifier &&
              e.id !== idOrIdentifier
          ),
        });
      },

      clearPendingEvents: () =>
        get().updateActiveAccount({ pendingEvents: [] }),

      setCachedEvents: (events: ParsedEvent[]) => {
        const { accounts, activePubkey } = get();
        if (!activePubkey) return;
        const existing = accounts[activePubkey]?.cachedEvents || [];

        // Merge: keep newest version of each event by identifier
        const map = new Map<string, ParsedEvent>();
        for (const e of existing) {
          map.set(e.identifier, e);
        }
        for (const e of events) {
          const prev = map.get(e.identifier);
          if (isPlaceholderOfDecrypted(e, prev)) continue;
          if (!prev || e.createdAt >= prev.createdAt) {
            map.set(e.identifier, e);
          }
        }
        get().updateActiveAccount({
          cachedEvents: Array.from(map.values()),
        });
      },

      removeCachedEvents: (identifiers: string[]) => {
        const { accounts, activePubkey } = get();
        if (!activePubkey) return;
        const existing = accounts[activePubkey]?.cachedEvents || [];
        const idSet = new Set(identifiers);
        get().updateActiveAccount({
          cachedEvents: existing.filter((e) => !idSet.has(e.identifier)),
        });
      },

      clearCachedEvents: () => {
        get().updateActiveAccount({
          cachedEvents: [],
          pendingEvents: [],
          lastSyncTimestamp: null,
        });
      },

      setSelectedContactPubkeys: (pubkeys) =>
        get().updateActiveAccount({ selectedContactPubkeys: pubkeys }),

      setSelectedContacts: (pubkeys) =>
        get().updateActiveAccount({
          selectedContactPubkeys: pubkeys,
          selectedCalendarId: null,
        }),

      toggleSelectedContactPubkey: (pk) => {
        const { accounts, activePubkey } = get();
        if (!activePubkey) return;
        const { selectedContactPubkeys } = accounts[activePubkey];
        if (selectedContactPubkeys.includes(pk)) {
          get().updateActiveAccount({
            selectedContactPubkeys: selectedContactPubkeys.filter(
              (k) => k !== pk
            ),
          });
        } else {
          get().updateActiveAccount({
            selectedContactPubkeys: [...selectedContactPubkeys, pk],
          });
        }
      },

      setInterestedContactPubkeys: (pubkeys) =>
        get().updateActiveAccount({ interestedContactPubkeys: pubkeys }),

      toggleInterestedContactPubkey: (pk) => {
        const { accounts, activePubkey } = get();
        if (!activePubkey) return;
        const { interestedContactPubkeys, selectedContactPubkeys } =
          accounts[activePubkey];
        if (interestedContactPubkeys.includes(pk)) {
          get().updateActiveAccount({
            interestedContactPubkeys: interestedContactPubkeys.filter(
              (k) => k !== pk
            ),
            selectedContactPubkeys: selectedContactPubkeys.filter(
              (k) => k !== pk
            ),
          });
        } else {
          get().updateActiveAccount({
            interestedContactPubkeys: [...interestedContactPubkeys, pk],
          });
        }
      },

      setPublicContactPubkeys: (pubkeys) =>
        get().updateActiveAccount({ publicContactPubkeys: pubkeys }),
      setPrivateContactPubkeys: (pubkeys) =>
        get().updateActiveAccount({ privateContactPubkeys: pubkeys }),

      setStatusFilters: (filters) =>
        get().updateActiveAccount({ statusFilters: filters }),

      setEmailSettings: (settings) =>
        set((state) => ({
          emailSettings: { ...state.emailSettings, ...settings },
        })),

      setZapSettings: (settings) =>
        set((state) => ({
          zapSettings: { ...state.zapSettings, ...settings },
        })),

      getAllRelays: () => {
        const state = get();
        const { accounts, activePubkey, localRelay, syncEnabled } = state;
        const relays = activePubkey ? accounts[activePubkey]?.relays || [] : [];
        const allRelays = [...relays];
        if (syncEnabled && localRelay) {
          if (!allRelays.includes(localRelay)) {
            allRelays.unshift(localRelay);
          }
        }
        return allRelays;
      },

      logout: () => {
        const { activePubkey } = get();
        if (activePubkey) {
          get().removeAccount(activePubkey);
        }
      },
    }),
    {
      name: 'calendar-storage',
      version: 8,
      // Never write decrypted private-event plaintext to disk: it is
      // re-decrypted (with the key or remote signer) after a restart.
      partialize: (state) => ({
        ...state,
        accounts: Object.fromEntries(
          Object.entries(state.accounts).map(([pk, account]) => [
            pk,
            {
              ...account,
              cachedEvents: account.cachedEvents.map(redactPrivateEvent),
            },
          ])
        ),
      }),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any -- legacy migration handles arbitrary persisted shapes
      migrate: (persistedState: any, version: number) => {
        if (version === 0 || version === 1) {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any -- accessing legacy shape
          const old = persistedState as any;
          if (old.pubkey) {
            const account: UserAccount = {
              nsec: old.nsec,
              clientNsec: old.clientNsec,
              signerType: signerKind(old.nsec),
              remoteSignerUri: null,
              pubkey: old.pubkey,
              relays: old.relays || DEFAULT_RELAYS,
              lastSyncTimestamp: old.lastSyncTimestamp,
              pendingEvents: old.pendingEvents || [],
              cachedEvents: old.cachedEvents || [],
              selectedContactPubkeys: old.selectedContactPubkeys || [],
              interestedContactPubkeys: old.interestedContactPubkeys || [],
              publicContactPubkeys: old.publicContactPubkeys || [],
              privateContactPubkeys: old.privateContactPubkeys || [],
              selectedCalendarId: old.selectedCalendarId,
              statusFilters: old.statusFilters || {
                accepted: true,
                tentative: true,
                declined: true,
                self: true,
              },
            };
            return {
              ...old,
              accounts: { [old.pubkey]: account },
              activePubkey: old.pubkey,
              // Remove old top-level fields
              nsec: undefined,
              clientNsec: undefined,
              pubkey: undefined,
              relays: undefined,
              lastSyncTimestamp: undefined,
              pendingEvents: undefined,
              cachedEvents: undefined,
              selectedContactPubkeys: undefined,
              interestedContactPubkeys: undefined,
              publicContactPubkeys: undefined,
              privateContactPubkeys: undefined,
              selectedCalendarId: undefined,
              statusFilters: undefined,
            };
          }
        }
        // v2 → v3: add zapSettings with empty defaults
        if (version < 3) {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const s = persistedState as any;
          if (!s.zapSettings) {
            s.zapSettings = {
              creatorLightningAddress: DEFAULT_CREATOR_LIGHTNING_ADDRESS,
              creatorPubkey: '',
            };
          }
        }
        // v3 → v4: backfill the default creator lightning address for users
        // who upgraded with an empty value.
        if (version < 4) {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const s = persistedState as any;
          if (!s.zapSettings) {
            s.zapSettings = {
              creatorLightningAddress: DEFAULT_CREATOR_LIGHTNING_ADDRESS,
              creatorPubkey: '',
            };
          } else if (!s.zapSettings.creatorLightningAddress) {
            s.zapSettings.creatorLightningAddress =
              DEFAULT_CREATOR_LIGHTNING_ADDRESS;
          }
        }
        // v4 → v5: invisible events moved from device-local MDK groups to
        // relay-synced group calendars; the MDK settings are gone.
        if (version < 5) {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          delete (persistedState as any).mdkSettings;
        }
        // v5 → v6: account secrets move to the OS keychain / app-private
        // files. That needs Rust, so `migrateLegacySecrets` does it after
        // hydration; here record the non-secret signer metadata the UI reads
        // instead of inspecting the (soon opaque) credential.
        if (version < 6) {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const s = persistedState as any;
          for (const account of Object.values(s.accounts ?? {}) as Array<
            Partial<UserAccount>
          >) {
            account.signerType = signerKind(account.nsec);
            account.remoteSignerUri =
              account.signerType === 'bunker' && account.nsec
                ? redactBunkerUri(account.nsec)
                : null;
          }
        }
        // v6 → v7: the former default relay.0xchat.com is dead; drop it
        // from every account (falling back to the defaults if nothing is
        // left).
        if (version < 7) {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const s = persistedState as any;
          for (const account of Object.values(s.accounts ?? {}) as Array<
            Partial<UserAccount>
          >) {
            if (!Array.isArray(account.relays)) continue;
            const relays = account.relays.filter(
              (relay) =>
                (normalizeRelayUrl(relay) ?? relay) !== DEAD_DEFAULT_RELAY
            );
            account.relays = relays.length > 0 ? relays : [...DEFAULT_RELAYS];
          }
        }
        // v7 → v8: the creator lightning address changed; move users still
        // on the former default, but keep any address they set themselves.
        if (version < 8) {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const s = persistedState as any;
          if (
            s.zapSettings?.creatorLightningAddress ===
            FORMER_CREATOR_LIGHTNING_ADDRESS
          ) {
            s.zapSettings.creatorLightningAddress =
              DEFAULT_CREATOR_LIGHTNING_ADDRESS;
          }
        }
        return persistedState;
      },
    }
  )
);

function needsSecretMigration(account: UserAccount): boolean {
  return isRawSecret(account.nsec) || isRawSecret(account.clientNsec);
}

let migrationInFlight: Promise<number> | null = null;

/**
 * Move raw keys / bunker URIs persisted by older versions into secure storage
 * and keep only their handles. Idempotent: accounts that already hold
 * handles are skipped. If Rust cannot store a secret the raw value is kept
 * (it still works) and the next start retries, so nobody is locked out.
 *
 * Resolves to the number of accounts migrated.
 */
export function migrateLegacySecrets(): Promise<number> {
  migrationInFlight ??= runSecretMigration().finally(() => {
    migrationInFlight = null;
  });
  return migrationInFlight;
}

async function runSecretMigration(): Promise<number> {
  let migrated = 0;
  const pending = Object.entries(useAppStore.getState().accounts).filter(
    ([, account]) => needsSecretMigration(account)
  );
  for (const [pubkey, account] of pending) {
    if (!isRawSecret(account.nsec)) {
      console.warn(
        `[secrets] account ${pubkey.slice(0, 8)} has a raw client key but no raw signer; skipping`
      );
      continue;
    }
    try {
      const stored = await secretsApi.storeAccount(
        account.nsec as string,
        isRawSecret(account.clientNsec) ? account.clientNsec : null,
        pubkey
      );
      useAppStore.setState((state) => {
        const current = state.accounts[pubkey];
        // Removed or re-logged-in meanwhile: nothing to replace.
        if (!current || current.nsec !== account.nsec) return {};
        return {
          accounts: {
            ...state.accounts,
            [pubkey]: {
              ...current,
              nsec: stored.signerRef,
              clientNsec: stored.clientRef,
              signerType: stored.signerType,
              remoteSignerUri:
                stored.remoteSignerUri ?? current.remoteSignerUri,
            },
          },
        };
      });
      migrated += 1;
    } catch (e) {
      console.error(
        `[secrets] could not move account ${pubkey.slice(0, 8)} to secure storage; will retry on next start`,
        e
      );
    }
  }
  return migrated;
}

const relayDiscoveryInFlight = new Map<string, Promise<boolean>>();

/**
 * NIP-65 outbox discovery: add the relays `pubkey` advertises (kind 10002
 * read and write, kind 10050) and, for remote-signer accounts, the relays of
 * the signer URI to the account's relay list. Relays already on the list are
 * never removed; discovery only grows it up to `MAX_ACCOUNT_RELAYS`. Listed
 * relays that refused a connection are not added.
 *
 * Resolves to whether the account's relays changed. Never rejects: when the
 * relay lists cannot be fetched only the signer relays are merged.
 */
export function discoverAccountRelays(pubkey: string): Promise<boolean> {
  let inFlight = relayDiscoveryInFlight.get(pubkey);
  if (!inFlight) {
    inFlight = runRelayDiscovery(pubkey).finally(() => {
      relayDiscoveryInFlight.delete(pubkey);
    });
    relayDiscoveryInFlight.set(pubkey, inFlight);
  }
  return inFlight;
}

async function runRelayDiscovery(pubkey: string): Promise<boolean> {
  const account = useAppStore.getState().accounts[pubkey];
  if (!account) return false;

  let lists: AccountRelayLists = {
    nip65Relays: [],
    nip65ReadRelays: [],
    inboxRelays: [],
    unreachableRelays: [],
  };
  try {
    lists = await fetchRelayLists(pubkey, withIndexerRelays(account.relays));
  } catch (e) {
    console.warn('[relays] could not fetch relay lists', e);
  }

  let changed = false;
  useAppStore.setState((state) => {
    const current = state.accounts[pubkey];
    if (!current) return {};
    const unreachable = new Set(uniqueRelays(lists.unreachableRelays));
    const listed = uniqueRelays([
      ...lists.nip65Relays,
      ...lists.inboxRelays,
    ]).filter((relay) => !unreachable.has(relay));
    // Signer relays are always added, even past the cap: a bunker account's
    // events may live only there, and an account whose list already filled
    // up (e.g. from a long NIP-65 list) must still pick them up. A bunker URI
    // carries only a handful of relays. The NIP-65 list and DM inbox then
    // fill any remaining room.
    const relays = mergeAccountRelays(
      mergeAccountRelays(
        current.relays,
        remoteSignerRelays(current.remoteSignerUri),
        Infinity
      ),
      listed
    );
    if (
      relays.length === current.relays.length &&
      relays.every((relay, i) => relay === current.relays[i])
    ) {
      return {};
    }
    changed = true;
    return {
      accounts: { ...state.accounts, [pubkey]: { ...current, relays } },
    };
  });
  return changed;
}
