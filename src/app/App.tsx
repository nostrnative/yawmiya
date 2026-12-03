import { useEffect, useState, useMemo } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import {
  QueryClient,
  QueryClientProvider,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { discoverAccountRelays, useAppStore } from '@/lib/store';
import Settings from '@/components/Settings';
import Calendar from '@/components/Calendar';
import { nostrApi, UserProfile } from '@/lib/api';
import { useBackgroundSubscription } from '@/hooks/useBackgroundSubscription';
import { useRefetchOnRelayChange } from '@/hooks/useRefetchOnRelayChange';
import RealtimeNotifications from '@/components/RealtimeNotifications';

// Settings sub-pages
import { IdentitySettings } from '@/components/settings/IdentitySettings';
import { AppearanceSettings } from '@/components/settings/AppearanceSettings';
import { NotificationSettings } from '@/components/settings/NotificationSettings';
import { SyncSettings } from '@/components/settings/SyncSettings';
import { CalendarSettings } from '@/components/settings/CalendarSettings';
import { ContactSettings } from '@/components/settings/ContactSettings';
import { PrivacySettings } from '@/components/settings/PrivacySettings';
import { EmailSettings } from '@/components/settings/EmailSettings';
import { DataMigrationSettings } from '@/components/settings/DataMigrationSettings';
import { AccountSettings } from '@/components/settings/AccountSettings';
import { ZapSettings } from '@/components/settings/ZapSettings';
import { GroupSettings } from '@/components/settings/GroupSettings';
import { useCalendars } from '@/hooks/useCalendars';
import ConfirmationModal from '@/components/shared/ConfirmationModal';

const queryClient = new QueryClient();

import NotificationsView from '@/components/views/NotificationsView';

function AppContent() {
  const {
    activePubkey: pubkey,
    theme,
    notificationsEnabled,
    reminderInterval,
    localRelay,
    syncEnabled,
    syncIntervalMinutes,
    onlyContacts,
    accounts,
    setLastSyncTimestamp,
  } = useAppStore();

  const activeAccount = pubkey ? accounts[pubkey] : null;
  const nsec = useMemo(() => activeAccount?.nsec || null, [activeAccount]);
  const clientNsec = useMemo(
    () => activeAccount?.clientNsec || null,
    [activeAccount]
  );
  const relays = useMemo(() => activeAccount?.relays || [], [activeAccount]);
  const lastSyncTimestamp = useMemo(
    () => activeAccount?.lastSyncTimestamp || null,
    [activeAccount]
  );
  const interestedContactPubkeys = useMemo(
    () => activeAccount?.interestedContactPubkeys || [],
    [activeAccount]
  );

  useEffect(() => {
    const removeLoader = async () => {
      // Wait for store hydration
      await new Promise((resolve) => {
        const unsub = useAppStore.persist.onFinishHydration(() => {
          unsub();
          resolve(true);
        });
        if (useAppStore.persist.hasHydrated()) {
          unsub();
          resolve(true);
        }
      });

      // Give React a moment to render the content behind the loader
      await new Promise((resolve) => setTimeout(resolve, 100));

      const loader = document.getElementById('initial-loader');
      if (loader) {
        loader.style.transition =
          'opacity 0.6s ease-in-out, transform 0.6s ease-in-out';
        loader.style.opacity = '0';
        loader.style.transform = 'scale(1.05)';
        setTimeout(() => {
          loader.remove();
        }, 600);
      }
    };

    removeLoader();
  }, []);

  // Initialize background subscription service
  useBackgroundSubscription();

  // On login and app start, add the relays the account advertises (NIP-65)
  // and its signer relays.
  useEffect(() => {
    if (!pubkey) return;
    discoverAccountRelays(pubkey);
  }, [pubkey]);

  // Discovery and manual edits in Settings both refetch from the new list.
  useRefetchOnRelayChange(pubkey, relays);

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

  if (!nsec) {
    return (
      <main className='h-screen w-screen overflow-hidden bg-white font-sans text-zinc-900 dark:bg-zinc-950 dark:text-zinc-50'>
        <div className='flex h-full w-full flex-col px-[env(safe-area-inset-left)] pt-[env(safe-area-inset-top)] pr-[env(safe-area-inset-right)] pb-[env(safe-area-inset-bottom)]'>
          <div className='flex h-full items-center justify-center'>
            <Settings />
          </div>
        </div>
      </main>
    );
  }

  return (
    <main className='h-screen w-screen overflow-hidden bg-white font-sans text-zinc-900 dark:bg-zinc-950 dark:text-zinc-50'>
      <div className='flex h-full w-full flex-col px-[env(safe-area-inset-left)] pt-[env(safe-area-inset-top)] pr-[env(safe-area-inset-right)] pb-[env(safe-area-inset-bottom)]'>
        <Routes>
          <Route path='/' element={<Calendar />} />
          <Route path='/settings' element={<Settings />} />
          <Route path='/settings/accounts' element={<AccountsWrapper />} />
          <Route path='/settings/identity' element={<IdentityWrapper />} />
          <Route path='/settings/appearance' element={<AppearanceWrapper />} />
          <Route
            path='/settings/notifications'
            element={<NotificationsWrapper />}
          />
          <Route path='/notifications' element={<NotificationsView />} />
          <Route path='/settings/sync' element={<SyncWrapper />} />
          <Route path='/settings/calendars' element={<CalendarsWrapper />} />
          <Route path='/settings/contacts' element={<ContactsWrapper />} />
          <Route path='/settings/privacy' element={<PrivacyWrapper />} />
          <Route path='/settings/email' element={<EmailWrapper />} />
          <Route path='/settings/migration' element={<MigrationWrapper />} />
          <Route path='/settings/zap' element={<ZapWrapper />} />
          <Route
            path='/settings/private-calendars'
            element={<PrivateCalendarsWrapper />}
          />
          <Route path='*' element={<Navigate to='/' replace />} />
        </Routes>
      </div>
      <RealtimeNotifications />
    </main>
  );
}

function AccountsWrapper() {
  return (
    <div className='fixed inset-0 z-50 overflow-y-auto bg-white dark:bg-zinc-950'>
      <AccountSettings onBack={() => window.history.back()} />
    </div>
  );
}

function PrivateCalendarsWrapper() {
  return (
    <div className='fixed inset-0 z-50 overflow-y-auto bg-white dark:bg-zinc-950'>
      <GroupSettings onBack={() => window.history.back()} />
    </div>
  );
}

function MigrationWrapper() {
  return (
    <div className='fixed inset-0 z-50 overflow-y-auto bg-white dark:bg-zinc-950'>
      <DataMigrationSettings onBack={() => window.history.back()} />
    </div>
  );
}

function IdentityWrapper() {
  const { accounts, activePubkey: pubkey } = useAppStore();
  const activeAccount = pubkey ? accounts[pubkey] : null;
  // Profile already loaded by the Settings page (no extra relay fetch).
  const profile = useQueryClient().getQueryData<UserProfile | null>([
    'userProfile',
    pubkey,
  ]);

  const { data: userNpub } = useQuery({
    queryKey: ['userNpub', pubkey],
    queryFn: async () => {
      if (!pubkey) return '';
      const result = await nostrApi.hexToNpub(pubkey);
      return typeof result === 'string' ? result : '';
    },
    enabled: !!pubkey,
  });

  return (
    <div className='fixed inset-0 z-50 overflow-y-auto bg-white dark:bg-zinc-950'>
      <IdentitySettings
        userNpub={userNpub || ''}
        account={activeAccount && pubkey ? { ...activeAccount, pubkey } : null}
        displayName={profile?.display_name || profile?.name || null}
        onBack={() => window.history.back()}
      />
    </div>
  );
}

function AppearanceWrapper() {
  const {
    theme,
    setTheme,
    weekStartsOn,
    setWeekStartsOn,
    userTimezone,
    setUserTimezone,
  } = useAppStore();
  return (
    <div className='fixed inset-0 z-50 overflow-y-auto bg-white dark:bg-zinc-950'>
      <AppearanceSettings
        theme={theme}
        setTheme={setTheme}
        weekStartsOn={weekStartsOn}
        setWeekStartsOn={setWeekStartsOn}
        userTimezone={userTimezone}
        setUserTimezone={setUserTimezone}
        onBack={() => window.history.back()}
      />
    </div>
  );
}

function NotificationsWrapper() {
  const {
    notificationsEnabled,
    setNotificationsEnabled,
    reminderInterval,
    setReminderInterval,
    subscriptionEnabled,
    setSubscriptionEnabled,
    subscriptionNotificationEnabled,
    setSubscriptionNotificationEnabled,
  } = useAppStore();

  const requestNotificationPermission = async () => {
    const { isPermissionGranted, requestPermission, sendNotification } =
      await import('@tauri-apps/plugin-notification');
    let permission = await isPermissionGranted();
    if (!permission) {
      const permissionStatus = await requestPermission();
      permission = permissionStatus === 'granted';
    }
    setNotificationsEnabled(permission);
    if (permission) {
      sendNotification({
        title: 'Notifications Enabled',
        body: 'You will be notified of important updates.',
      });
    }
  };

  return (
    <div className='fixed inset-0 z-50 overflow-y-auto bg-white dark:bg-zinc-950'>
      <NotificationSettings
        notificationsEnabled={notificationsEnabled}
        setNotificationsEnabled={setNotificationsEnabled}
        requestNotificationPermission={requestNotificationPermission}
        reminderInterval={reminderInterval}
        setReminderInterval={setReminderInterval}
        subscriptionEnabled={subscriptionEnabled}
        setSubscriptionEnabled={setSubscriptionEnabled}
        subscriptionNotificationEnabled={subscriptionNotificationEnabled}
        setSubscriptionNotificationEnabled={setSubscriptionNotificationEnabled}
        onBack={() => window.history.back()}
      />
    </div>
  );
}

function SyncWrapper() {
  const {
    syncEnabled,
    setSyncEnabled,
    syncIntervalMinutes,
    setSyncIntervalMinutes,
    localRelay,
    setLocalRelay,
    setRelays,
    activePubkey,
    accounts,
    clearCachedEvents,
  } = useAppStore();

  const relays = activePubkey ? accounts[activePubkey]?.relays || [] : [];

  const [syncing, setSyncing] = useState(false);
  const [newRelay, setNewRelay] = useState('');
  const queryClient = useQueryClient();

  const handleManualSync = async (forceAll: boolean = false) => {
    setSyncing(true);
    try {
      await nostrApi.triggerSync(forceAll);
      queryClient.invalidateQueries();
    } finally {
      setSyncing(false);
    }
  };

  return (
    <div className='fixed inset-0 z-50 overflow-y-auto bg-white dark:bg-zinc-950'>
      <SyncSettings
        syncEnabled={syncEnabled}
        setSyncEnabled={setSyncEnabled}
        syncIntervalMinutes={syncIntervalMinutes}
        setSyncIntervalMinutes={setSyncIntervalMinutes}
        inputLocalRelay={localRelay || ''}
        handleLocalRelayChange={(v) => setLocalRelay(v)}
        relays={relays}
        newRelay={newRelay}
        setNewRelay={setNewRelay}
        addRelay={() => {
          if (newRelay) setRelays([...relays, newRelay]);
          setNewRelay('');
        }}
        removeRelay={(r: string) =>
          setRelays(relays.filter((x: string) => x !== r))
        }
        handleManualSync={handleManualSync}
        handleClearCache={() => {
          clearCachedEvents();
        }}
        syncing={syncing}
        onBack={() => window.history.back()}
      />
    </div>
  );
}

function CalendarsWrapper() {
  const { setSelectedCalendarId, activePubkey, accounts } = useAppStore();
  const selectedCalendarId = activePubkey
    ? accounts[activePubkey]?.selectedCalendarId
    : null;
  const { calendars, deleteCalendar, updateCalendar, createCalendar } =
    useCalendars();
  const [newCalName, setNewCalName] = useState('');
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);

  return (
    <div className='fixed inset-0 z-50 overflow-y-auto bg-white dark:bg-zinc-950'>
      <ConfirmationModal
        isOpen={!!confirmDelete}
        title='Delete Calendar?'
        description='Are you sure you want to delete this calendar?'
        confirmLabel='Delete'
        onConfirm={async () => {
          if (confirmDelete) {
            await deleteCalendar(confirmDelete);
            setConfirmDelete(null);
          }
        }}
        onCancel={() => setConfirmDelete(null)}
      />
      <CalendarSettings
        selectedCalendarId={selectedCalendarId}
        setSelectedCalendarId={setSelectedCalendarId}
        calendars={calendars}
        handleDeleteCalendar={(id) => setConfirmDelete(id)}
        handleUpdateCalendar={updateCalendar}
        newCalName={newCalName}
        setNewCalName={setNewCalName}
        handleCreateCalendar={async () => {
          await createCalendar({
            name: newCalName,
            identifier: crypto.randomUUID(),
          });
          setNewCalName('');
        }}
        onBack={() => window.history.back()}
      />
    </div>
  );
}

function ContactsWrapper() {
  return (
    <div className='fixed inset-0 z-50 overflow-y-auto bg-white dark:bg-zinc-950'>
      <ContactSettings onBack={() => window.history.back()} />
    </div>
  );
}

function PrivacyWrapper() {
  const {
    onlyContacts,
    setOnlyContacts,
    hideDeclinedEvents,
    setHideDeclinedEvents,
    logout,
  } = useAppStore();
  return (
    <div className='fixed inset-0 z-50 overflow-y-auto bg-white dark:bg-zinc-950'>
      <PrivacySettings
        onlyContacts={onlyContacts}
        setOnlyContacts={setOnlyContacts}
        hideDeclinedEvents={hideDeclinedEvents}
        setHideDeclinedEvents={setHideDeclinedEvents}
        logout={logout}
        onBack={() => window.history.back()}
      />
    </div>
  );
}

function EmailWrapper() {
  return (
    <div className='fixed inset-0 z-50 overflow-y-auto bg-white dark:bg-zinc-950'>
      <EmailSettings onBack={() => window.history.back()} />
    </div>
  );
}

function ZapWrapper() {
  return (
    <div className='fixed inset-0 z-50 overflow-y-auto bg-white dark:bg-zinc-950'>
      <ZapSettings onBack={() => window.history.back()} />
    </div>
  );
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <AppContent />
      </BrowserRouter>
    </QueryClientProvider>
  );
}
