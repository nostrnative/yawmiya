import { create } from 'zustand';
import { persist } from 'zustand/middleware';

interface AppState {
  nsec: string | null;
  pubkey: string | null;
  relays: string[];
  notificationsEnabled: boolean;
  reminderInterval: number; // in minutes
  selectedCalendarId: string | null;
  setCredentials: (nsec: string, pubkey: string) => void;
  setRelays: (relays: string[]) => void;
  setNotificationsEnabled: (enabled: boolean) => void;
  setReminderInterval: (interval: number) => void;
  setSelectedCalendarId: (id: string | null) => void;
  logout: () => void;
}

export const useAppStore = create<AppState>()(
  persist(
    (set) => ({
      nsec: null,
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
      setCredentials: (nsec, pubkey) => set({ nsec, pubkey }),
      setRelays: (relays) => set({ relays }),
      setNotificationsEnabled: (enabled) =>
        set({ notificationsEnabled: enabled }),
      setReminderInterval: (interval) => set({ reminderInterval: interval }),
      setSelectedCalendarId: (id) => set({ selectedCalendarId: id }),
      logout: () => set({ nsec: null, pubkey: null, selectedCalendarId: null }),
    }),
    {
      name: 'calendar-storage',
    }
  )
);
