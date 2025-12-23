import { useEffect } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useAppStore } from '@/lib/store';
import Settings from '@/components/Settings';
import Calendar from '@/components/Calendar';
import { nostrApi } from '@/lib/api';

const queryClient = new QueryClient();

function AppContent() {
  const { nsec, pubkey, relays, reminderInterval, notificationsEnabled } =
    useAppStore();

  useEffect(() => {
    nostrApi.updateReminderSettings({
      pubkey,
      relays,
      interval_minutes: reminderInterval,
      enabled: notificationsEnabled,
    });
  }, [pubkey, relays, reminderInterval, notificationsEnabled]);

  return (
    <main className='h-screen w-screen overflow-hidden bg-white pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] font-sans text-zinc-900 dark:bg-zinc-950 dark:text-zinc-50'>
      {nsec ? (
        <Calendar />
      ) : (
        <div className='flex h-full items-center justify-center'>
          <Settings />
        </div>
      )}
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
