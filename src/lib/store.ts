import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { CalendarEventRequest } from './api';
import { ParsedEvent, redactPrivateEvent } from './nostr-utils';

export const DEFAULT_CREATOR_LIGHTNING_ADDRESS =
  'gnarlyfinder777@walletofsatoshi.com';

interface UserAccount {
  nsec: string | null;
  clientNsec: string | null;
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
  mdkSettings: {
    relay_url: string;
    enabled: boolean;
  };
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
  addAccount: (nsec: string, pubkey: string, clientNsec?: string) => void;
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
  setMdkSettings: (settings: Partial<AppState['mdkSettings']>) => void;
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
  'wss://relay.0xchat.com',
];

const createAccount = (
  nsec: string,
  pubkey: string,
  clientNsec?: string
): UserAccount => ({
  nsec,
  pubkey,
  clientNsec: clientNsec || null,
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
      mdkSettings: {
        relay_url: 'ws://localhost:8080',
        enabled: false,
      },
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
      addAccount: (nsec, pubkey, clientNsec) => {
        const { accounts } = get();
        const newAccount = createAccount(nsec, pubkey, clientNsec);
        set({
          accounts: { ...accounts, [pubkey]: newAccount },
          activePubkey: pubkey,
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
        const newAccounts = { ...accounts };
        delete newAccounts[pubkey];

        set({
          accounts: newAccounts,
          activePubkey:
            activePubkey === pubkey
              ? Object.keys(newAccounts)[0] || null
              : activePubkey,
        });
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
      setMdkSettings: (settings) =>
        set((state) => ({
          mdkSettings: { ...state.mdkSettings, ...settings },
        })),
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
      version: 4,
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
        return persistedState;
      },
    }
  )
);
