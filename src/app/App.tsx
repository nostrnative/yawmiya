import { useEffect } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useAppStore } from '@/lib/store';
import Settings from '@/components/Settings';
import Calendar from '@/components/Calendar';
import { nostrApi } from '@/lib/api';
import { useBackgroundSubscription } from '@/hooks/useBackgroundSubscription';
import RealtimeNotifications from '@/components/RealtimeNotifications';

const queryClient = new QueryClient();

function AppContent() {
  const {
    nsec,
    clientNsec,
    pubkey,
    relays,
    reminderInterval,
    notificationsEnabled,
    theme,
    localRelay,
    syncEnabled,
    syncIntervalMinutes,
    onlyContacts,
    lastSyncTimestamp,
    setLastSyncTimestamp,
    interestedContactPubkeys,
  } = useAppStore();

  // Initialize background subscription service
  useBackgroundSubscription();

  useEffect(() => {
    import('@tauri-apps/api/event').then(({ listen }) => {
      const unlisten = listen<number>('sync-completed', (event) => {
        setLastSyncTimestamp(event.payload);
      });
      return () => {
        unlisten.then((f) => f());
      };
    });
  }, [setLastSyncTimestamp]);

  useEffect(() => {
    const root = window.document.documentElement;
    root.classList.remove('light', 'dark');

    if (theme === 'system') {
      const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
      const applySystemTheme = () => {
        root.classList.remove('light', 'dark');
        root.classList.add(mediaQuery.matches ? 'dark' : 'light');
      };

      applySystemTheme();

      mediaQuery.addEventListener('change', applySystemTheme);
      return () => mediaQuery.removeEventListener('change', applySystemTheme);
    }

    root.classList.add(theme);
  }, [theme]);

  useEffect(() => {
    nostrApi.updateReminderSettings({
      pubkey,
      relays,
      interval_minutes: reminderInterval,
      enabled: notificationsEnabled,
      only_contacts: onlyContacts,
    });
  }, [pubkey, relays, reminderInterval, notificationsEnabled, onlyContacts]);

  useEffect(() => {
    nostrApi.updateSyncSettings({
      local_relay: localRelay,
      remote_relays: relays,
      pubkey,
      nsec,
      client_nsec: clientNsec,
      interval_minutes: syncIntervalMinutes,
      enabled: syncEnabled,
      only_contacts: onlyContacts,
      last_sync_timestamp: lastSyncTimestamp,
      interested_contact_pubkeys: interestedContactPubkeys,
    });
  }, [
    localRelay,
    relays,
    pubkey,
    nsec,
    clientNsec,
    syncIntervalMinutes,
    syncEnabled,
    onlyContacts,
    lastSyncTimestamp,
    interestedContactPubkeys,
  ]);

  return (
    <main className='h-screen w-screen overflow-hidden bg-white font-sans text-zinc-900 dark:bg-zinc-950 dark:text-zinc-50'>
      <div className='flex h-full w-full flex-col px-[env(safe-area-inset-left)] pt-[env(safe-area-inset-top)] pr-[env(safe-area-inset-right)] pb-[env(safe-area-inset-bottom)]'>
        {nsec ? (
          <Calendar />
        ) : (
          <div className='flex h-full items-center justify-center'>
            <Settings />
          </div>
        )}
      </div>
      <RealtimeNotifications />
    </main>
  );
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <AppContent />
    </QueryClientProvider>
  );
}
