import { create } from 'zustand';
import { persist } from 'zustand/middleware';

interface AppState {
  nsec: string | null;
  pubkey: string | null;
  relays: string[];
  notificationsEnabled: boolean;
  setCredentials: (nsec: string, pubkey: string) => void;
  setRelays: (relays: string[]) => void;
  setNotificationsEnabled: (enabled: boolean) => void;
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
        'wss://nostr.chaima.info',
      ],
      notificationsEnabled: false,
      setCredentials: (nsec, pubkey) => set({ nsec, pubkey }),
      setRelays: (relays) => set({ relays }),
      setNotificationsEnabled: (enabled) =>
        set({ notificationsEnabled: enabled }),
      logout: () => set({ nsec: null, pubkey: null }),
    }),
    {
      name: 'calendar-storage',
    }
  )
);
