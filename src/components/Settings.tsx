import { useState, useCallback, useEffect } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAppStore } from '@/lib/store';
import { nostrApi } from '@/lib/api';
import { formatPubkey } from '@/lib/utils';
import { useCalendars } from '@/hooks/useCalendars';
import { useCalendarContacts } from '@/hooks/useCalendarContacts';
import {
  RefreshCw,
  User,
  Calendar as CalendarIcon,
  Shield,
  Copy,
  Check,
  Bell,
  Palette,
} from 'lucide-react';

import { SettingItem } from './settings/shared';
import { IdentitySettings } from './settings/IdentitySettings';
import { AppearanceSettings } from './settings/AppearanceSettings';
import { NotificationSettings } from './settings/NotificationSettings';
import { SyncSettings } from './settings/SyncSettings';
import { CalendarSettings } from './settings/CalendarSettings';
import { ContactSettings } from './settings/ContactSettings';
import { PrivacySettings } from './settings/PrivacySettings';

export default function Settings() {
  const {
    nsec,
    clientNsec,
    pubkey,
    setCredentials,
    relays,
    setRelays,
    logout,
    notificationsEnabled,
    setNotificationsEnabled,
    reminderInterval,
    setReminderInterval,
    selectedCalendarId,
    setSelectedCalendarId,
    theme,
    setTheme,
    localRelay,
    setLocalRelay,
    syncEnabled,
    setSyncEnabled,
    syncIntervalMinutes,
    setSyncIntervalMinutes,
    onlyContacts,
    setOnlyContacts,
    hideDeclinedEvents,
    setHideDeclinedEvents,
    subscriptionEnabled,
    setSubscriptionEnabled,
    subscriptionNotificationEnabled,
    setSubscriptionNotificationEnabled,
    getAllRelays,
    publicContactPubkeys,
    privateContactPubkeys,
    lastSyncTimestamp,
    interestedContactPubkeys,
  } = useAppStore();

  const { calendars, createCalendar, deleteCalendar, updateCalendar } =
    useCalendars();
  const { updateContactList } = useCalendarContacts();
  const [inputNsec, setInputNsec] = useState(nsec || '');
  const [newRelay, setNewRelay] = useState('');
  const [inputLocalRelay, setInputLocalRelay] = useState(localRelay || '');
  const [newCalName, setNewCalName] = useState('');
  const [newCalDesc, setNewCalDesc] = useState('');
  const [loading, setLoading] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState('');
  const [manualNpub, setManualNpub] = useState('');
  const [showAddContactModal, setShowAddContactModal] = useState<
    'public' | 'private' | null
  >(null);
  const [addContactSearch, setAddContactSearch] = useState('');
  const [copied, setCopied] = useState(false);
  const [showNsec, setShowNsec] = useState(false);
  const [activeSection, setActiveSection] = useState<string | null>(null);
  const queryClient = useQueryClient();

  const { data: userProfile } = useQuery({
    queryKey: ['userProfile', pubkey],
    queryFn: async () => {
      if (!pubkey) return null;
      const profiles = await nostrApi.fetchProfiles([pubkey], getAllRelays());
      return profiles[0] || null;
    },
    enabled: !!pubkey,
  });

  const { data: userNpub } = useQuery({
    queryKey: ['userNpub', pubkey],
    queryFn: async () => {
      if (!pubkey) return '';
      try {
        const result = await nostrApi.hexToNpub(pubkey);
        return typeof result === 'string' ? result : '';
      } catch (e) {
        console.error('Failed to convert hex to npub:', e);
        return '';
      }
    },
    enabled: !!pubkey,
    staleTime: Infinity,
    gcTime: Infinity,
  });

  const [copiedNpub, setCopiedNpub] = useState(false);

  const handleCopyNpub = async () => {
    if (userNpub) {
      await navigator.clipboard.writeText(userNpub);
      setCopiedNpub(true);
      setTimeout(() => setCopiedNpub(false), 2000);
    }
  };

  const handleCopyNsec = async () => {
    if (nsec) {
      await navigator.clipboard.writeText(nsec);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  const handleLocalRelayChange = (value: string) => {
    setInputLocalRelay(value);
    setLocalRelay(value || null);
  };

  const updateSync = useCallback(async () => {
    await nostrApi.updateSyncSettings({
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

  useEffect(() => {
    if (nsec) updateSync();
  }, [nsec, updateSync]);

  const contactsQuery = useQuery({
    queryKey: ['contacts', pubkey],
    queryFn: () =>
      pubkey ? nostrApi.fetchContactList(pubkey, getAllRelays()) : [],
    enabled: !!pubkey && !!nsec,
  });

  const contacts = contactsQuery.data || [];

  const handleAddManualNpub = async (listType: 'public' | 'private') => {
    if (!manualNpub.trim()) return;
    try {
      const hex = manualNpub.trim().startsWith('npub')
        ? await nostrApi.npubToHex(manualNpub.trim())
        : manualNpub.trim();

      const currentList =
        listType === 'public' ? publicContactPubkeys : privateContactPubkeys;
      if (currentList.includes(hex)) {
        setManualNpub('');
        return;
      }

      await updateContactList({
        identifier:
          listType === 'public'
            ? 'calendar-contacts-public'
            : 'calendar-contacts-private',
        contacts: [...currentList, hex],
        is_private: listType === 'private',
      });
      setManualNpub('');
    } catch (e) {
      setError('Invalid npub/pubkey');
    }
  };

  const handleRemoveCalendarContact = async (
    pubkeyToRemove: string,
    listType: 'public' | 'private'
  ) => {
    const currentList =
      listType === 'public' ? publicContactPubkeys : privateContactPubkeys;
    const newList = currentList.filter((pk) => pk !== pubkeyToRemove);
    try {
      await updateContactList({
        identifier:
          listType === 'public'
            ? 'calendar-contacts-public'
            : 'calendar-contacts-private',
        contacts: newList,
        is_private: listType === 'private',
      });
    } catch (e) {
      console.error(e);
    }
  };

  const profilesQuery = useQuery({
    queryKey: ['profiles', contacts.map((c) => c.pubkey)],
    queryFn: async () => {
      const pks = contacts.map((c) => c.pubkey);
      if (pks.length === 0) return {};
      const fetchedProfiles = await nostrApi.fetchProfiles(pks, getAllRelays());
      const profileMap: Record<string, any> = {};
      fetchedProfiles.forEach((p) => {
        profileMap[p.pubkey] = p;
      });
      return profileMap;
    },
    enabled: contacts.length > 0,
  });

  const profiles = profilesQuery.data || {};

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
      const profileMap: Record<string, any> = {};
      fetchedProfiles.forEach((p) => {
        profileMap[p.pubkey] = p;
      });
      return profileMap;
    },
    enabled:
      publicContactPubkeys.length > 0 || privateContactPubkeys.length > 0,
  });

  const followListProfiles = followListProfilesQuery.data || {};

  const verifyAndConnect = async (keyToVerify: string) => {
    setLoading(true);
    setError('');
    try {
      let currentClientNsec = clientNsec;
      if (keyToVerify.trim().startsWith('bunker://') && !currentClientNsec) {
        currentClientNsec = await nostrApi.generateNsec();
      }
      const verifiedPubkey = await nostrApi.verifyNsec(keyToVerify.trim());
      setCredentials(
        keyToVerify.trim(),
        verifiedPubkey,
        currentClientNsec || undefined
      );
      queryClient.invalidateQueries();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  };

  const handleGenerateKeys = async () => {
    setLoading(true);
    try {
      const newKey = await nostrApi.generateNsec();
      setInputNsec(newKey);
      await verifyAndConnect(newKey);
    } catch (e) {
      setError('Failed to generate keys');
      setLoading(false);
    }
  };

  const addRelay = () => {
    if (newRelay && !relays.includes(newRelay)) {
      setRelays([...relays, newRelay]);
      setNewRelay('');
    }
  };

  const removeRelay = (relay: string) =>
    setRelays(relays.filter((r) => r !== relay));

  const handleCreateCalendar = async () => {
    if (!newCalName.trim()) return;
    try {
      await createCalendar({
        name: newCalName,
        description: newCalDesc,
        identifier: crypto.randomUUID(),
      });
      setNewCalName('');
      setNewCalDesc('');
    } catch {
      console.error('Failed to create calendar');
    }
  };

  const handleUpdateCalendar = async (calendar: {
    name: string;
    description?: string;
    identifier: string;
  }) => {
    try {
      await updateCalendar(calendar);
    } catch {
      console.error('Failed to update calendar');
    }
  };

  const handleManualSync = async (forceAll: boolean = false) => {
    setSyncing(true);
    setError('');
    try {
      await nostrApi.triggerSync(forceAll);
      queryClient.invalidateQueries();
    } catch (e) {
      setError('Sync failed');
    } finally {
      setSyncing(false);
    }
  };

  const handleDeleteCalendar = async (identifier: string) => {
    if (!confirm('Delete this calendar?')) return;
    try {
      await deleteCalendar(identifier);
      if (selectedCalendarId === identifier) setSelectedCalendarId(null);
    } catch {
      console.error('Failed to delete calendar');
    }
  };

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

  if (!nsec) {
    return (
      <div className='mx-auto max-w-md px-4 py-20'>
        <div className='rounded-3xl border border-zinc-200 bg-white p-8 shadow-2xl dark:border-zinc-800 dark:bg-zinc-950'>
          <div className='mb-8 text-center'>
            <div className='mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-indigo-600 text-white shadow-lg shadow-indigo-500/40'>
              <CalendarIcon size={32} />
            </div>
            <h2 className='text-2xl font-bold text-zinc-900 dark:text-zinc-50'>
              Welcome Back
            </h2>
            <p className='mt-1 text-sm text-zinc-500'>
              Connect your identity to continue.
            </p>
          </div>
          <div className='space-y-6'>
            <div>
              <label className='mb-1.5 block text-xs font-bold tracking-widest text-zinc-400 uppercase'>
                Private Key or Bunker
              </label>
              <input
                type='password'
                value={inputNsec}
                onChange={(e) => setInputNsec(e.target.value)}
                className='w-full rounded-xl border border-zinc-200 bg-zinc-50 px-4 py-3 text-sm focus:ring-2 focus:ring-indigo-500 dark:border-zinc-700 dark:bg-zinc-900'
                placeholder='nsec1... or bunker://...'
              />
            </div>
            <button
              onClick={() => verifyAndConnect(inputNsec)}
              disabled={loading || !inputNsec.trim()}
              className='flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 py-3.5 font-bold text-white shadow-lg shadow-indigo-500/20 transition-all hover:bg-indigo-50 active:scale-[0.98] disabled:opacity-50'
            >
              {loading ? (
                <RefreshCw className='h-5 w-5 animate-spin' />
              ) : (
                'Connect Identity'
              )}
            </button>
            <div className='relative'>
              <div className='absolute inset-0 flex items-center'>
                <span className='w-full border-t border-zinc-100 dark:border-zinc-800' />
              </div>
              <div className='relative flex justify-center'>
                <span className='bg-white px-4 text-[10px] font-bold tracking-[0.2em] text-zinc-400 uppercase dark:bg-zinc-950'>
                  Or
                </span>
              </div>
            </div>
            <button
              onClick={handleGenerateKeys}
              disabled={loading}
              className='w-full rounded-xl border border-zinc-200 py-3 text-sm font-bold text-zinc-600 transition-all hover:bg-zinc-50 dark:border-zinc-800 dark:text-zinc-400 dark:hover:bg-zinc-900'
            >
              Generate New Identity
            </button>
            {error && (
              <div className='rounded-xl bg-red-50 p-3 text-center text-xs font-medium text-red-600 dark:bg-red-950/20'>
                {error}
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  if (activeSection === 'keys')
    return (
      <div className='fixed inset-0 z-50 overflow-y-auto bg-white dark:bg-zinc-950'>
        <IdentitySettings
          userNpub={userNpub}
          nsec={nsec}
          showNsec={showNsec}
          setShowNsec={setShowNsec}
          copiedNpub={copiedNpub}
          copied={copied}
          handleCopyNpub={handleCopyNpub}
          handleCopyNsec={handleCopyNsec}
          onBack={() => setActiveSection(null)}
          description='Keep your private keys confidential and safe.'
        />
      </div>
    );
  if (activeSection === 'appearance')
    return (
      <div className='fixed inset-0 z-50 overflow-y-auto bg-white dark:bg-zinc-950'>
        <AppearanceSettings
          theme={theme}
          setTheme={setTheme}
          onBack={() => setActiveSection(null)}
          description='Customize your visual experience.'
        />
      </div>
    );
  if (activeSection === 'notifications')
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
          setSubscriptionNotificationEnabled={
            setSubscriptionNotificationEnabled
          }
          onBack={() => setActiveSection(null)}
          description='Control reminders and live updates.'
        />
      </div>
    );
  if (activeSection === 'sync')
    return (
      <div className='fixed inset-0 z-50 overflow-y-auto bg-white dark:bg-zinc-950'>
        <SyncSettings
          syncEnabled={syncEnabled}
          setSyncEnabled={setSyncEnabled}
          syncIntervalMinutes={syncIntervalMinutes}
          setSyncIntervalMinutes={setSyncIntervalMinutes}
          inputLocalRelay={inputLocalRelay}
          handleLocalRelayChange={handleLocalRelayChange}
          relays={relays}
          newRelay={newRelay}
          setNewRelay={setNewRelay}
          addRelay={addRelay}
          removeRelay={removeRelay}
          handleManualSync={handleManualSync}
          syncing={syncing}
          onBack={() => setActiveSection(null)}
          description='Relay and database synchronization.'
        />
      </div>
    );
  if (activeSection === 'calendars')
    return (
      <div className='fixed inset-0 z-50 overflow-y-auto bg-white dark:bg-zinc-950'>
        <CalendarSettings
          selectedCalendarId={selectedCalendarId}
          setSelectedCalendarId={setSelectedCalendarId}
          calendars={calendars}
          handleDeleteCalendar={handleDeleteCalendar}
          handleUpdateCalendar={handleUpdateCalendar}
          newCalName={newCalName}
          setNewCalName={setNewCalName}
          handleCreateCalendar={handleCreateCalendar}
          onBack={() => setActiveSection(null)}
          description='Manage your calendar collections.'
        />
      </div>
    );
  if (activeSection === 'contacts')
    return (
      <div className='fixed inset-0 z-50 overflow-y-auto bg-white dark:bg-zinc-950'>
        <ContactSettings
          publicContactPubkeys={publicContactPubkeys}
          privateContactPubkeys={privateContactPubkeys}
          followListProfiles={followListProfiles}
          handleRemoveCalendarContact={handleRemoveCalendarContact}
          setShowAddContactModal={setShowAddContactModal}
          showAddContactModal={showAddContactModal}
          manualNpub={manualNpub}
          setManualNpub={setManualNpub}
          handleAddManualNpub={handleAddManualNpub}
          addContactSearch={addContactSearch}
          setAddContactSearch={setAddContactSearch}
          contacts={contacts}
          profiles={profiles}
          pubkey={pubkey}
          updateContactList={updateContactList}
          onBack={() => setActiveSection(null)}
          description="Subscribe to others' calendars."
        />
      </div>
    );
  if (activeSection === 'privacy')
    return (
      <div className='fixed inset-0 z-50 overflow-y-auto bg-white dark:bg-zinc-950'>
        <PrivacySettings
          onlyContacts={onlyContacts}
          setOnlyContacts={setOnlyContacts}
          hideDeclinedEvents={hideDeclinedEvents}
          setHideDeclinedEvents={setHideDeclinedEvents}
          logout={logout}
          onBack={() => setActiveSection(null)}
          description='Control your visibility and filtering.'
        />
      </div>
    );
  if (activeSection === 'appearance')
    return (
      <div className='fixed inset-0 z-50 overflow-y-auto bg-white dark:bg-zinc-950'>
        <AppearanceSettings
          theme={theme}
          setTheme={setTheme}
          onBack={() => setActiveSection(null)}
        />
      </div>
    );
  if (activeSection === 'notifications')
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
          setSubscriptionNotificationEnabled={
            setSubscriptionNotificationEnabled
          }
          onBack={() => setActiveSection(null)}
        />
      </div>
    );
  if (activeSection === 'sync')
    return (
      <div className='fixed inset-0 z-50 overflow-y-auto bg-white dark:bg-zinc-950'>
        <SyncSettings
          syncEnabled={syncEnabled}
          setSyncEnabled={setSyncEnabled}
          syncIntervalMinutes={syncIntervalMinutes}
          setSyncIntervalMinutes={setSyncIntervalMinutes}
          inputLocalRelay={inputLocalRelay}
          handleLocalRelayChange={handleLocalRelayChange}
          relays={relays}
          newRelay={newRelay}
          setNewRelay={setNewRelay}
          addRelay={addRelay}
          removeRelay={removeRelay}
          handleManualSync={handleManualSync}
          syncing={syncing}
          onBack={() => setActiveSection(null)}
        />
      </div>
    );
  if (activeSection === 'calendars')
    return (
      <div className='fixed inset-0 z-50 overflow-y-auto bg-white dark:bg-zinc-950'>
        <CalendarSettings
          selectedCalendarId={selectedCalendarId}
          setSelectedCalendarId={setSelectedCalendarId}
          calendars={calendars}
          handleDeleteCalendar={handleDeleteCalendar}
          handleUpdateCalendar={handleUpdateCalendar}
          newCalName={newCalName}
          setNewCalName={setNewCalName}
          handleCreateCalendar={handleCreateCalendar}
          onBack={() => setActiveSection(null)}
        />
      </div>
    );
  if (activeSection === 'contacts')
    return (
      <div className='fixed inset-0 z-50 overflow-y-auto bg-white dark:bg-zinc-950'>
        <ContactSettings
          publicContactPubkeys={publicContactPubkeys}
          privateContactPubkeys={privateContactPubkeys}
          followListProfiles={followListProfiles}
          handleRemoveCalendarContact={handleRemoveCalendarContact}
          setShowAddContactModal={setShowAddContactModal}
          showAddContactModal={showAddContactModal}
          manualNpub={manualNpub}
          setManualNpub={setManualNpub}
          handleAddManualNpub={handleAddManualNpub}
          addContactSearch={addContactSearch}
          setAddContactSearch={setAddContactSearch}
          contacts={contacts}
          profiles={profiles}
          pubkey={pubkey}
          updateContactList={updateContactList}
          onBack={() => setActiveSection(null)}
        />
      </div>
    );
  if (activeSection === 'privacy')
    return (
      <div className='fixed inset-0 z-50 overflow-y-auto bg-white dark:bg-zinc-950'>
        <PrivacySettings
          onlyContacts={onlyContacts}
          setOnlyContacts={setOnlyContacts}
          hideDeclinedEvents={hideDeclinedEvents}
          setHideDeclinedEvents={setHideDeclinedEvents}
          logout={logout}
          onBack={() => setActiveSection(null)}
        />
      </div>
    );

  return (
    <div className='mx-auto max-w-xl px-4 py-10'>
      <div className='mb-12 flex flex-col items-center text-center'>
        <div className='group relative mb-4'>
          <div className='h-24 w-24 rounded-[2rem] bg-gradient-to-tr from-indigo-600 to-violet-600 p-1 shadow-2xl transition-transform duration-300 group-hover:scale-105'>
            <div className='flex h-full w-full items-center justify-center overflow-hidden rounded-[1.8rem] bg-white dark:bg-zinc-950'>
              {userProfile?.picture ? (
                <img
                  src={userProfile.picture}
                  alt='Profile'
                  className='h-full w-full object-cover'
                />
              ) : (
                <User size={40} className='text-zinc-300' />
              )}
            </div>
          </div>
          {userProfile?.nip05 && (
            <div className='absolute -bottom-2 left-1/2 -translate-x-1/2 rounded-full border border-zinc-100 bg-white px-3 py-1 text-[10px] font-bold text-indigo-600 shadow-lg dark:border-zinc-800 dark:bg-zinc-900'>
              {userProfile.nip05}
            </div>
          )}
        </div>
        <h2 className='text-3xl font-black tracking-tight text-zinc-900 dark:text-zinc-50'>
          {userProfile?.display_name || userProfile?.name || 'Anon'}
        </h2>
        <button
          onClick={handleCopyNpub}
          className='mt-2 flex items-center gap-1.5 text-xs font-bold text-zinc-400 transition-colors hover:text-indigo-500'
        >
          {userNpub
            ? userNpub.length > 20
              ? formatPubkey(userNpub)
              : userNpub
            : '...'}
          {copiedNpub ? (
            <Check size={12} className='text-green-500' />
          ) : (
            <Copy size={12} />
          )}
        </button>
      </div>

      <div className='space-y-2'>
        <SettingItem
          label='Identity & Keys'
          description='Keep your private keys confidential and safe.'
          icon={Shield}
          onClick={() => setActiveSection('keys')}
        />
        <SettingItem
          label='Appearance'
          description='Customize your visual experience.'
          icon={Palette}
          onClick={() => setActiveSection('appearance')}
        />
        <SettingItem
          label='Notifications'
          description='Control reminders and live updates.'
          icon={Bell}
          onClick={() => setActiveSection('notifications')}
        />
        <SettingItem
          label='Sync & Data'
          description='Relay and database synchronization.'
          icon={RefreshCw}
          onClick={() => setActiveSection('sync')}
        />
        <SettingItem
          label='Calendars'
          description='Manage your calendar collections.'
          icon={CalendarIcon}
          onClick={() => setActiveSection('calendars')}
        />
        <SettingItem
          label='Follow Lists'
          description="Subscribe to others' calendars."
          icon={User}
          onClick={() => setActiveSection('contacts')}
        />
        <SettingItem
          label='Privacy & Safety'
          description='Control your visibility and filtering.'
          icon={Shield}
          onClick={() => setActiveSection('privacy')}
        />
      </div>

      <div className='mt-12 text-center'>
        <p className='text-[10px] font-black tracking-[0.3em] text-zinc-300 uppercase dark:text-zinc-700'>
          Calendar App v0.1.0
        </p>
      </div>
    </div>
  );
}
