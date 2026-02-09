import { useEffect, useState } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import {
  QueryClient,
  QueryClientProvider,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { useAppStore } from '@/lib/store';
import Settings from '@/components/Settings';
import Calendar from '@/components/Calendar';
import { nostrApi, type UserProfile } from '@/lib/api';
import { useBackgroundSubscription } from '@/hooks/useBackgroundSubscription';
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
import { useCalendars } from '@/hooks/useCalendars';
import { useCalendarContacts } from '@/hooks/useCalendarContacts';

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
          <Route path='/settings/identity' element={<IdentityWrapper />} />
          <Route path='/settings/appearance' element={<AppearanceWrapper />} />
          <Route
            path='/settings/notifications'
            element={<NotificationsWrapper />}
          />
          <Route path='/settings/sync' element={<SyncWrapper />} />
          <Route path='/settings/calendars' element={<CalendarsWrapper />} />
          <Route path='/settings/contacts' element={<ContactsWrapper />} />
          <Route path='/settings/privacy' element={<PrivacyWrapper />} />
          <Route path='/settings/email' element={<EmailWrapper />} />
          <Route path='*' element={<Navigate to='/' replace />} />
        </Routes>
      </div>
      <RealtimeNotifications />
    </main>
  );
}

function IdentityWrapper() {
  const { nsec, pubkey } = useAppStore();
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
        nsec={nsec || ''}
        showNsec={false}
        setShowNsec={() => {}}
        copiedNpub={false}
        copied={false}
        handleCopyNpub={() => {}}
        handleCopyNsec={() => {}}
        onBack={() => window.history.back()}
      />
    </div>
  );
}

function AppearanceWrapper() {
  const { theme, setTheme } = useAppStore();
  return (
    <div className='fixed inset-0 z-50 overflow-y-auto bg-white dark:bg-zinc-950'>
      <AppearanceSettings
        theme={theme}
        setTheme={setTheme}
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
    relays,
    setRelays,
  } = useAppStore();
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
        removeRelay={(r) => setRelays(relays.filter((x) => x !== r))}
        handleManualSync={handleManualSync}
        syncing={syncing}
        onBack={() => window.history.back()}
      />
    </div>
  );
}

function CalendarsWrapper() {
  const { selectedCalendarId, setSelectedCalendarId } = useAppStore();
  const { calendars, deleteCalendar, updateCalendar, createCalendar } =
    useCalendars();
  const [newCalName, setNewCalName] = useState('');

  return (
    <div className='fixed inset-0 z-50 overflow-y-auto bg-white dark:bg-zinc-950'>
      <CalendarSettings
        selectedCalendarId={selectedCalendarId}
        setSelectedCalendarId={setSelectedCalendarId}
        calendars={calendars}
        handleDeleteCalendar={async (id) => {
          if (confirm('Delete?')) await deleteCalendar(id);
        }}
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
  const {
    publicContactPubkeys,
    privateContactPubkeys,
    pubkey,
    getAllRelays,
    nsec,
  } = useAppStore();
  const { updateContactList } = useCalendarContacts();

  const contactsQuery = useQuery({
    queryKey: ['contacts', pubkey],
    queryFn: () =>
      pubkey ? nostrApi.fetchContactList(pubkey, getAllRelays()) : [],
    enabled: !!pubkey && !!nsec,
  });

  const followListProfilesQuery = useQuery({
    queryKey: [
      'followProfiles',
      [...publicContactPubkeys, ...privateContactPubkeys],
    ],
    queryFn: async () => {
      const pks = Array.from(
        new Set([...publicContactPubkeys, ...privateContactPubkeys])
      );
      if (pks.length === 0) return {};
      const fetchedProfiles = await nostrApi.fetchProfiles(pks, getAllRelays());
      const profileMap: Record<string, UserProfile> = {};
      fetchedProfiles.forEach((p) => (profileMap[p.pubkey] = p));
      return profileMap;
    },
    enabled:
      publicContactPubkeys.length > 0 || privateContactPubkeys.length > 0,
  });

  return (
    <div className='fixed inset-0 z-50 overflow-y-auto bg-white dark:bg-zinc-950'>
      <ContactSettings
        publicContactPubkeys={publicContactPubkeys}
        privateContactPubkeys={privateContactPubkeys}
        followListProfiles={followListProfilesQuery.data || {}}
        handleRemoveCalendarContact={async (pk, type) => {
          const list =
            type === 'public' ? publicContactPubkeys : privateContactPubkeys;
          await updateContactList({
            identifier:
              type === 'public'
                ? 'calendar-contacts-public'
                : 'calendar-contacts-private',
            contacts: list.filter((x) => x !== pk),
            is_private: type === 'private',
          });
        }}
        contacts={contactsQuery.data || []}
        pubkey={pubkey}
        updateContactList={updateContactList}
        onBack={() => window.history.back()}
        getAllRelays={getAllRelays}
      />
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

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <AppContent />
      </BrowserRouter>
    </QueryClientProvider>
  );
}
