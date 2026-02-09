import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { CalendarEventRequest } from './api';
import { ParsedEvent } from './nostr-utils';

interface AppState {
  nsec: string | null;
  clientNsec: string | null;
  pubkey: string | null;
  relays: string[];
  notificationsEnabled: boolean;
  reminderInterval: number;
  selectedCalendarId: string | null;
  theme: 'light' | 'dark' | 'system';
  localRelay: string | null;
  syncEnabled: boolean;
  syncIntervalMinutes: number;
  onlyContacts: boolean;
  hideDeclinedEvents: boolean;
  subscriptionEnabled: boolean;
  subscriptionNotificationEnabled: boolean;
  useDifferentTimestamp: boolean;
  lastSyncTimestamp: number | null;
  lastNotificationVisit: number;
  lastNotificationCollectedAt: number;
  pendingEvents: CalendarEventRequest[];
  cachedEvents: ParsedEvent[];
  selectedContactPubkeys: string[];
  interestedContactPubkeys: string[];
  publicContactPubkeys: string[];
  privateContactPubkeys: string[];
  statusFilters: {
    accepted: boolean;
    tentative: boolean;
    declined: boolean;
    self: boolean;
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
  setCredentials: (nsec: string, pubkey: string, clientNsec?: string) => void;
  setRelays: (relays: string[]) => void;
  setNotificationsEnabled: (enabled: boolean) => void;
  setReminderInterval: (interval: number) => void;
  setSelectedCalendarId: (id: string | null) => void;
  setTheme: (theme: 'light' | 'dark' | 'system') => void;
  setLocalRelay: (relay: string | null) => void;
  setSyncEnabled: (enabled: boolean) => void;
  setSyncIntervalMinutes: (interval: number) => void;
  setOnlyContacts: (only: boolean) => void;
  setHideDeclinedEvents: (hide: boolean) => void;
  setSubscriptionEnabled: (enabled: boolean) => void;
  setSubscriptionNotificationEnabled: (enabled: boolean) => void;
  setUseDifferentTimestamp: (use: boolean) => void;
  setLastSyncTimestamp: (timestamp: number | null) => void;
  setLastNotificationVisit: (timestamp: number) => void;
  setLastNotificationCollectedAt: (timestamp: number) => void;
  addPendingEvent: (event: CalendarEventRequest) => void;
  removePendingEvent: (eventId: string) => void;
  clearPendingEvents: () => void;
  setCachedEvents: (events: ParsedEvent[]) => void;
  setSelectedContactPubkeys: (pubkeys: string[]) => void;
  toggleSelectedContactPubkey: (pubkey: string) => void;
  setInterestedContactPubkeys: (pubkeys: string[]) => void;
  toggleInterestedContactPubkey: (pubkey: string) => void;
  setPublicContactPubkeys: (pubkeys: string[]) => void;
  setPrivateContactPubkeys: (pubkeys: string[]) => void;
  setEmailSettings: (settings: Partial<AppState['emailSettings']>) => void;
  setStatusFilters: (filters: {
    accepted: boolean;
    tentative: boolean;
    declined: boolean;
    self: boolean;
  }) => void;
  getAllRelays: () => string[];
  logout: () => void;
}

export const useAppStore = create<AppState>()(
  persist(
    (set, get) => ({
      nsec: null,
      clientNsec: null,
      pubkey: null,
      relays: [
        'wss://relay.damus.io',
        'wss://nos.lol',
        'wss://relay.primal.net',
        'wss://relay.0xchat.com',
      ],
      notificationsEnabled: false,
      reminderInterval: 1,
      selectedCalendarId: null,
      theme: 'system',
      localRelay: null,
      syncEnabled: false,
      syncIntervalMinutes: 5,
      onlyContacts: true,
      hideDeclinedEvents: false,
      subscriptionEnabled: true,
      subscriptionNotificationEnabled: true,
      useDifferentTimestamp: false,
      lastSyncTimestamp: null,
      lastNotificationVisit: 0,
      lastNotificationCollectedAt: 0,
      pendingEvents: [],
      cachedEvents: [],
      selectedContactPubkeys: [],
      interestedContactPubkeys: [],
      publicContactPubkeys: [],
      privateContactPubkeys: [],
      statusFilters: {
        accepted: true,
        tentative: true,
        declined: true,
        self: true,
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
      setCredentials: (nsec, pubkey, clientNsec) =>
        set({ nsec, pubkey, clientNsec: clientNsec || null }),
      setRelays: (relays) => set({ relays }),
      setNotificationsEnabled: (enabled) =>
        set({ notificationsEnabled: enabled }),
      setReminderInterval: (interval) => set({ reminderInterval: interval }),
      setSelectedCalendarId: (id) => set({ selectedCalendarId: id }),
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
      setUseDifferentTimestamp: (use) => set({ useDifferentTimestamp: use }),
      setLastSyncTimestamp: (timestamp) =>
        set({ lastSyncTimestamp: timestamp }),
      setLastNotificationVisit: (timestamp) =>
        set({ lastNotificationVisit: timestamp }),
      setLastNotificationCollectedAt: (timestamp) =>
        set({ lastNotificationCollectedAt: timestamp }),
      addPendingEvent: (event: CalendarEventRequest) =>
        set((state) => ({ pendingEvents: [...state.pendingEvents, event] })),
      removePendingEvent: (idOrIdentifier: string) =>
        set((state) => ({
          pendingEvents: state.pendingEvents.filter(
            (e) =>
              e.identifier !== idOrIdentifier &&
              e.old_event_id !== idOrIdentifier &&
              e.id !== idOrIdentifier
          ),
        })),
      clearPendingEvents: () => set({ pendingEvents: [] }),
      setCachedEvents: (events: ParsedEvent[]) => set({ cachedEvents: events }),
      setSelectedContactPubkeys: (pubkeys) =>
        set({ selectedContactPubkeys: pubkeys }),
      toggleSelectedContactPubkey: (pk) => {
        const { selectedContactPubkeys } = get();
        if (selectedContactPubkeys.includes(pk)) {
          set({
            selectedContactPubkeys: selectedContactPubkeys.filter(
              (k) => k !== pk
            ),
          });
        } else {
          set({ selectedContactPubkeys: [...selectedContactPubkeys, pk] });
        }
      },
      setInterestedContactPubkeys: (pubkeys) =>
        set({ interestedContactPubkeys: pubkeys }),
      toggleInterestedContactPubkey: (pk) => {
        const { interestedContactPubkeys, selectedContactPubkeys } = get();
        if (interestedContactPubkeys.includes(pk)) {
          set({
            interestedContactPubkeys: interestedContactPubkeys.filter(
              (k) => k !== pk
            ),
            selectedContactPubkeys: selectedContactPubkeys.filter(
              (k) => k !== pk
            ),
          });
        } else {
          set({ interestedContactPubkeys: [...interestedContactPubkeys, pk] });
        }
      },
      setPublicContactPubkeys: (pubkeys) =>
        set({ publicContactPubkeys: pubkeys }),
      setPrivateContactPubkeys: (pubkeys) =>
        set({ privateContactPubkeys: pubkeys }),
      setStatusFilters: (filters) => set({ statusFilters: filters }),
      setEmailSettings: (settings) =>
        set((state) => ({
          emailSettings: { ...state.emailSettings, ...settings },
        })),
      getAllRelays: () => {
        const state = get();
        const allRelays = [...state.relays];
        if (state.syncEnabled && state.localRelay) {
          if (!allRelays.includes(state.localRelay)) {
            allRelays.unshift(state.localRelay);
          }
        }
        return allRelays;
      },
      logout: () =>
        set({
          nsec: null,
          clientNsec: null,
          pubkey: null,
          selectedCalendarId: null,
          selectedContactPubkeys: [],
          interestedContactPubkeys: [],
          publicContactPubkeys: [],
          privateContactPubkeys: [],
        }),
    }),
    {
      name: 'calendar-storage',
    }
  )
);
