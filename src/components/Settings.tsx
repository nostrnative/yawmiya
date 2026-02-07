import { useState, useCallback, useEffect } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAppStore } from '@/lib/store';
import { nostrApi, UserProfile } from '@/lib/api';
import { formatPubkey } from '@/lib/utils';
import { useCalendars } from '@/hooks/useCalendars';
import { useCalendarContacts } from '@/hooks/useCalendarContacts';
import {
  Trash2,
  X,
  Search,
  Bell,
  RefreshCw,
  User,
  Calendar as CalendarIcon,
  Shield,
  Copy,
  Check,
  Eye,
  EyeOff,
  Palette,
  Activity,
  LogOut,
  Clock,
  Link,
  Globe,
  Database,
} from 'lucide-react';

interface SettingSectionProps {
  title: string;
  description: string;
  children: React.ReactNode;
  className?: string;
}

function SettingSection({
  title,
  description,
  children,
  className = '',
  icon: Icon,
}: SettingSectionProps & { icon?: any }) {
  return (
    <section
      className={`grid grid-cols-1 gap-x-8 gap-y-6 py-10 lg:grid-cols-3 ${className}`}
    >
      <div>
        <div className='mb-1 flex items-center gap-2'>
          {Icon && <Icon className='h-5 w-5 text-zinc-400' />}
          <h3 className='text-base leading-7 font-semibold text-zinc-900 dark:text-zinc-50'>
            {title}
          </h3>
        </div>
        <p className='mt-1 text-sm leading-6 text-zinc-500'>{description}</p>
      </div>
      <div className='lg:col-span-2'>{children}</div>
    </section>
  );
}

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
    interestedContactPubkeys,
    lastSyncTimestamp,
  } = useAppStore();

  const { calendars, createCalendar, deleteCalendar } = useCalendars();
  const { updateContactList } = useCalendarContacts();
  const [inputNsec, setInputNsec] = useState(nsec || '');
  const [newRelay, setNewRelay] = useState('');
  const [inputLocalRelay, setInputLocalRelay] = useState(localRelay || '');
  const [newCalName, setNewCalName] = useState('');
  const [loading, setLoading] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState('');
  const [manualNpub, setManualNpub] = useState('');
  const [showAddContactModal, setShowAddContactModal] = useState<
    'public' | 'private' | null
  >(null);
  const [addContactSearch, setAddContactSearch] = useState('');
  const [processingPubkey, setProcessingPubkey] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [showNsec, setShowNsec] = useState(false);
  const queryClient = useQueryClient();

  const { data: userNpub } = useQuery({
    queryKey: ['userNpub', pubkey],
    queryFn: () =>
      pubkey
        ? (nostrApi.hexToNpub(pubkey) as Promise<string>)
        : Promise.resolve(''),
    enabled: !!pubkey,
  });

  const [copiedNpub, setCopiedNpub] = useState(false);

  const handleCopyNpub = async () => {
    if (userNpub || pubkey) {
      await navigator.clipboard.writeText(userNpub || pubkey!);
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
    if (nsec) {
      updateSync();
    }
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
    setProcessingPubkey('manual');
    try {
      const hex = manualNpub.trim().startsWith('npub')
        ? await nostrApi.npubToHex(manualNpub.trim())
        : manualNpub.trim();

      const currentList =
        listType === 'public' ? publicContactPubkeys : privateContactPubkeys;
      if (currentList.includes(hex)) {
        setManualNpub('');
        setProcessingPubkey(null);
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
      console.error(e);
    } finally {
      setTimeout(() => setProcessingPubkey(null), 100);
    }
  };

  const handleRemoveCalendarContact = async (
    pubkey: string,
    listType: 'public' | 'private'
  ) => {
    const currentList =
      listType === 'public' ? publicContactPubkeys : privateContactPubkeys;
    const newList = currentList.filter((pk) => pk !== pubkey);

    setProcessingPubkey(pubkey);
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
    } finally {
      setTimeout(() => setProcessingPubkey(null), 100);
    }
  };

  const profilesQuery = useQuery({
    queryKey: ['profiles', contacts.map((c) => c.pubkey)],
    queryFn: async () => {
      const pks = contacts.map((c) => c.pubkey);
      if (pks.length === 0) return {};
      const fetchedProfiles = await nostrApi.fetchProfiles(pks, getAllRelays());
      const profileMap: Record<string, UserProfile> = {};
      fetchedProfiles.forEach((p) => {
        profileMap[p.pubkey] = p;
      });
      return profileMap;
    },
    enabled: contacts.length > 0,
  });

  const profiles = profilesQuery.data || {};

  const { data: followListProfilesQuery } = useQuery({
    queryKey: ['profiles', [...publicContactPubkeys, ...privateContactPubkeys]],
    queryFn: async () => {
      const pks = Array.from(
        new Set([...publicContactPubkeys, ...privateContactPubkeys])
      );
      if (pks.length === 0) return {};
      const fetchedProfiles = await nostrApi.fetchProfiles(pks, getAllRelays());
      const profileMap: Record<string, UserProfile> = {};
      fetchedProfiles.forEach((p) => {
        profileMap[p.pubkey] = p;
      });
      return profileMap;
    },
    enabled:
      publicContactPubkeys.length > 0 || privateContactPubkeys.length > 0,
  });

  const followListProfiles = followListProfilesQuery || {};

  const renderContactCard = (
    pk: string,
    listType: 'public' | 'private',
    isFollowList: boolean = false
  ) => {
    const profile = isFollowList ? followListProfiles[pk] : profiles[pk];
    const name = profile?.display_name || profile?.name || formatPubkey(pk);

    return (
      <div
        key={pk}
        className='flex items-center gap-3 rounded-lg border border-zinc-100 bg-zinc-50 p-2 dark:border-zinc-800/50 dark:bg-zinc-900/50'
      >
        <div className='flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-800'>
          {profile?.picture ? (
            <img
              src={profile.picture}
              alt={name}
              className='h-full w-full object-cover'
            />
          ) : (
            <User className='h-4 w-4 text-zinc-400' />
          )}
        </div>
        <div className='min-w-0 flex-1'>
          <div className='truncate text-xs font-medium text-zinc-900 dark:text-zinc-100'>
            {name}
          </div>
        </div>
        <button
          onClick={() => handleRemoveCalendarContact(pk, listType)}
          disabled={processingPubkey === pk}
          className='rounded-md p-1.5 text-zinc-400 hover:bg-red-50 hover:text-red-500 disabled:opacity-50 dark:hover:bg-red-950/30'
        >
          {processingPubkey === pk ? (
            <RefreshCw size={12} className='animate-spin' />
          ) : (
            <Trash2 size={12} />
          )}
        </button>
      </div>
    );
  };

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
      setError(
        'Failed to generate keys: ' +
          (e instanceof Error ? e.message : String(e))
      );
      setLoading(false);
    }
  };

  const addRelay = () => {
    if (newRelay && !relays.includes(newRelay)) {
      setRelays([...relays, newRelay]);
      setNewRelay('');
    }
  };

  const removeRelay = (relay: string) => {
    setRelays(relays.filter((r) => r !== relay));
  };

  const handleCreateCalendar = async () => {
    if (!newCalName.trim()) return;
    try {
      await createCalendar({
        name: newCalName,
        description: '',
        identifier: crypto.randomUUID(),
      });
      setNewCalName('');
    } catch (e) {
      console.error(e);
    }
  };

  const handleManualSync = async (forceAll: boolean = false) => {
    setSyncing(true);
    setError('');
    try {
      await nostrApi.triggerSync(forceAll);
      queryClient.invalidateQueries();
    } catch (e) {
      setError('Sync failed: ' + (e instanceof Error ? e.message : String(e)));
    } finally {
      setSyncing(false);
    }
  };

  const handleDeleteCalendar = async (identifier: string) => {
    if (!confirm('Delete this calendar?')) return;
    try {
      await deleteCalendar(identifier);
      if (selectedCalendarId === identifier) {
        setSelectedCalendarId(null);
      }
    } catch (e) {
      console.error(e);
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

  if (nsec) {
    return (
      <div className='mx-auto max-w-5xl px-4 py-10 sm:px-6 lg:px-8'>
        <div className='space-y-10'>
          <div>
            <h2 className='text-3xl font-extrabold tracking-tight text-zinc-900 dark:text-zinc-50'>
              Settings
            </h2>
            <p className='mt-2 text-sm text-zinc-500'>
              Manage your identity, synchronization, and app preferences.
            </p>
          </div>

          <div className='divide-y divide-zinc-200 dark:divide-zinc-800'>
            <SettingSection
              title='Identity & Keys'
              description='Keep your private keys confidential and safe.'
            >
              <div className='rounded-xl border border-zinc-200 bg-zinc-50/50 p-6 dark:border-zinc-800 dark:bg-zinc-900/50'>
                <div className='space-y-4'>
                  <div>
                    <label className='block text-xs font-bold tracking-widest text-zinc-400 uppercase'>
                      Public Key (npub)
                    </label>
                    <div className='mt-2 flex shadow-sm'>
                      <input
                        type='text'
                        readOnly
                        value={userNpub || (pubkey ? formatPubkey(pubkey) : '')}
                        className='block w-full flex-1 rounded-l-lg border-0 bg-white px-3 py-2.5 font-mono text-sm ring-1 ring-zinc-300 ring-inset focus:ring-2 focus:ring-indigo-600 focus:ring-inset dark:bg-zinc-950 dark:text-zinc-100 dark:ring-zinc-800'
                      />
                      <button
                        onClick={handleCopyNpub}
                        className='relative -ml-px inline-flex items-center gap-x-1.5 rounded-r-lg bg-white px-4 py-2 text-sm font-semibold text-zinc-900 ring-1 ring-zinc-300 ring-inset hover:bg-zinc-50 dark:bg-zinc-950 dark:text-zinc-200 dark:ring-zinc-800 dark:hover:bg-zinc-900'
                      >
                        {copiedNpub ? (
                          <Check size={16} className='text-green-600' />
                        ) : (
                          <Copy size={16} />
                        )}
                      </button>
                    </div>
                  </div>
                  <div>
                    <label className='block text-xs font-bold tracking-widest text-zinc-400 uppercase'>
                      Private Key (nsec)
                    </label>
                    <div className='mt-2 flex shadow-sm'>
                      <input
                        type={showNsec ? 'text' : 'password'}
                        readOnly
                        value={nsec || ''}
                        className='block w-full flex-1 rounded-l-lg border-0 bg-white px-3 py-2.5 font-mono text-sm ring-1 ring-zinc-300 ring-inset focus:ring-2 focus:ring-indigo-600 focus:ring-inset dark:bg-zinc-950 dark:text-zinc-100 dark:ring-zinc-800'
                      />
                      <button
                        onClick={() => setShowNsec(!showNsec)}
                        className='relative -ml-px inline-flex items-center bg-white px-4 py-2 text-sm font-semibold text-zinc-900 ring-1 ring-zinc-300 ring-inset hover:bg-zinc-50 dark:bg-zinc-950 dark:text-zinc-200 dark:ring-zinc-800 dark:hover:bg-zinc-900'
                      >
                        {showNsec ? <EyeOff size={16} /> : <Eye size={16} />}
                      </button>
                      <button
                        onClick={handleCopyNsec}
                        className='relative -ml-px inline-flex items-center rounded-r-lg bg-white px-4 py-2 text-sm font-semibold text-zinc-900 ring-1 ring-zinc-300 ring-inset hover:bg-zinc-50 dark:bg-zinc-950 dark:text-zinc-200 dark:ring-zinc-800 dark:hover:bg-zinc-900'
                      >
                        {copied ? (
                          <Check size={16} className='text-green-600' />
                        ) : (
                          <Copy size={16} />
                        )}
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </SettingSection>

            <SettingSection
              title='Appearance'
              description='Customize your visual experience.'
            >
              <div className='flex flex-wrap gap-4'>
                {[
                  { id: 'light', label: 'Light', icon: Palette },
                  { id: 'dark', label: 'Dark', icon: Activity },
                  { id: 'system', label: 'System', icon: Activity },
                ].map((t) => (
                  <button
                    key={t.id}
                    onClick={() =>
                      setTheme(t.id as 'light' | 'dark' | 'system')
                    }
                    className={`flex min-w-[80px] flex-col items-center gap-3 rounded-xl border p-4 text-sm font-semibold transition-all hover:shadow-md ${theme === t.id ? 'border-indigo-600 bg-indigo-50 text-indigo-600 ring-1 ring-indigo-600 dark:bg-indigo-900/20' : 'border-zinc-200 bg-white text-zinc-600 hover:border-zinc-300 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-400'}`}
                  >
                    <t.icon size={16} />
                    <span>{t.label}</span>
                  </button>
                ))}
              </div>
            </SettingSection>

            <SettingSection
              title='Notifications'
              description='Control reminders and live updates.'
            >
              <div className='space-y-4'>
                <div className='flex items-center justify-between rounded-xl border border-zinc-200 p-5 dark:border-zinc-800'>
                  <div className='flex items-center gap-4'>
                    <div className='rounded-lg bg-orange-50 p-2 dark:bg-orange-950/30'>
                      <Bell className='h-5 w-5 text-orange-600' />
                    </div>
                    <div>
                      <span className='block text-sm font-semibold text-zinc-900 dark:text-zinc-100'>
                        Reminders
                      </span>
                      <span className='text-xs text-zinc-500'>
                        Desktop notifications for events.
                      </span>
                    </div>
                  </div>
                  <button
                    onClick={() => {
                      if (!notificationsEnabled)
                        requestNotificationPermission();
                      else setNotificationsEnabled(false);
                    }}
                    className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 focus:outline-none ${notificationsEnabled ? 'bg-indigo-600' : 'bg-zinc-200 dark:bg-zinc-800'}`}
                  >
                    <span
                      className={`inline-block h-5 w-5 transform rounded-full bg-white shadow ring-0 transition duration-200 ${notificationsEnabled ? 'translate-x-5' : 'translate-x-0'}`}
                    />
                  </button>
                </div>
                {notificationsEnabled && (
                  <div className='flex items-center justify-between rounded-xl bg-zinc-50 p-4 dark:bg-zinc-900/50'>
                    <div className='flex items-center gap-3'>
                      <Clock className='h-5 w-5 text-zinc-400' />
                      <span className='text-sm font-medium'>Interval</span>
                    </div>
                    <div className='flex items-center gap-2'>
                      <input
                        type='number'
                        min='1'
                        max='60'
                        value={reminderInterval}
                        onChange={(e) =>
                          setReminderInterval(parseInt(e.target.value) || 1)
                        }
                        className='w-16 rounded-lg border border-zinc-200 bg-white px-2 py-1 text-center text-sm font-bold dark:border-zinc-800 dark:bg-zinc-950'
                      />
                      <span className='text-xs font-bold text-zinc-400 uppercase'>
                        Min
                      </span>
                    </div>
                  </div>
                )}
                <div className='flex items-center justify-between rounded-xl border border-zinc-200 p-5 dark:border-zinc-800'>
                  <div className='flex items-center gap-4'>
                    <div className='rounded-lg bg-blue-50 p-2 dark:bg-blue-950/30'>
                      <Activity className='h-5 w-5 text-blue-600' />
                    </div>
                    <div>
                      <span className='block text-sm font-semibold text-zinc-900 dark:text-zinc-100'>
                        Live Updates
                      </span>
                      <span className='text-xs text-zinc-500'>
                        Real-time RSVP changes.
                      </span>
                    </div>
                  </div>
                  <button
                    onClick={() => setSubscriptionEnabled(!subscriptionEnabled)}
                    className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 focus:outline-none ${subscriptionEnabled ? 'bg-indigo-600' : 'bg-zinc-200 dark:bg-zinc-800'}`}
                  >
                    <span
                      className={`inline-block h-5 w-5 transform rounded-full bg-white shadow ring-0 transition duration-200 ${subscriptionEnabled ? 'translate-x-5' : 'translate-x-0'}`}
                    />
                  </button>
                </div>
                <div className='flex items-center justify-between rounded-xl border border-zinc-200 p-5 dark:border-zinc-800'>
                  <div className='flex items-center gap-4'>
                    <div className='rounded-lg bg-green-50 p-2 dark:bg-green-950/30'>
                      <Check className='h-5 w-5 text-green-600' />
                    </div>
                    <div>
                      <span className='block text-sm font-semibold text-zinc-900 dark:text-zinc-100'>
                        Event Status Notifications
                      </span>
                      <span className='text-xs text-zinc-500'>
                        Show system toasts for invitations and RSVPs.
                      </span>
                    </div>
                  </div>
                  <button
                    onClick={() =>
                      setSubscriptionNotificationEnabled(
                        !subscriptionNotificationEnabled
                      )
                    }
                    disabled={!subscriptionEnabled}
                    className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 focus:outline-none ${subscriptionNotificationEnabled && subscriptionEnabled ? 'bg-green-600' : 'bg-zinc-200 dark:bg-zinc-800'}`}
                  >
                    <span
                      className={`inline-block h-5 w-5 transform rounded-full bg-white shadow ring-0 transition duration-200 ${subscriptionNotificationEnabled && subscriptionEnabled ? 'translate-x-5' : 'translate-x-0'}`}
                    />
                  </button>
                </div>
              </div>
            </SettingSection>

            <SettingSection
              title='Sync & Data'
              description='Relay and database synchronization.'
            >
              <div className='space-y-6'>
                <div className='flex items-center justify-between rounded-xl border border-zinc-200 p-5 dark:border-zinc-800'>
                  <div className='flex items-center gap-4'>
                    <div className='rounded-lg bg-indigo-50 p-2 dark:bg-indigo-950/30'>
                      <RefreshCw className='h-5 w-5 text-indigo-600' />
                    </div>
                    <div>
                      <span className='block text-sm font-semibold text-zinc-900 dark:text-zinc-100'>
                        Background Sync
                      </span>
                      <span className='text-xs text-zinc-500'>
                        Update data automatically.
                      </span>
                    </div>
                  </div>
                  <button
                    onClick={() => setSyncEnabled(!syncEnabled)}
                    className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 focus:outline-none ${syncEnabled ? 'bg-indigo-600' : 'bg-zinc-200 dark:bg-zinc-800'}`}
                  >
                    <span
                      className={`inline-block h-5 w-5 transform rounded-full bg-white shadow ring-0 transition duration-200 ${syncEnabled ? 'translate-x-5' : 'translate-x-0'}`}
                    />
                  </button>
                </div>
                {syncEnabled && (
                  <div className='space-y-6 rounded-xl bg-zinc-50 p-6 dark:bg-zinc-900/50'>
                    <div className='space-y-2'>
                      <div className='flex items-center gap-2 text-xs font-bold tracking-widest text-zinc-400 uppercase'>
                        <Link className='h-3 w-3' />
                        Local Relay URL
                      </div>
                      <input
                        type='text'
                        placeholder='wss://localhost:8080'
                        value={inputLocalRelay}
                        onChange={(e) => handleLocalRelayChange(e.target.value)}
                        className='block w-full rounded-lg border-0 bg-white px-3 py-2.5 font-mono text-sm ring-1 ring-zinc-300 ring-inset focus:ring-2 focus:ring-indigo-600 focus:ring-inset dark:bg-zinc-950 dark:text-zinc-100 dark:ring-zinc-800'
                      />
                    </div>
                    <div className='flex items-center justify-between'>
                      <span className='text-sm font-medium text-zinc-700 dark:text-zinc-300'>
                        Sync Interval
                      </span>
                      <div className='flex items-center gap-2'>
                        <input
                          type='number'
                          min='1'
                          max='60'
                          value={syncIntervalMinutes}
                          onChange={(e) =>
                            setSyncIntervalMinutes(
                              parseInt(e.target.value) || 1
                            )
                          }
                          className='w-16 rounded-lg border border-zinc-200 bg-white px-2 py-1 text-center text-sm font-bold dark:border-zinc-800 dark:bg-zinc-950'
                        />
                        <span className='text-xs font-bold text-zinc-400 uppercase'>
                          Min
                        </span>
                      </div>
                    </div>
                  </div>
                )}
                <div className='rounded-xl border border-zinc-200 p-6 dark:border-zinc-800'>
                  <h4 className='mb-4 text-xs font-bold tracking-widest text-zinc-400 uppercase'>
                    Connected Relays ({relays.length})
                  </h4>
                  <div className='mb-4 flex gap-2'>
                    <input
                      type='text'
                      placeholder='wss://...'
                      value={newRelay}
                      onChange={(e) => setNewRelay(e.target.value)}
                      className='block w-full flex-1 rounded-lg border-0 bg-white px-3 py-2 text-sm ring-1 ring-zinc-300 ring-inset focus:ring-2 focus:ring-indigo-600 focus:ring-inset dark:bg-zinc-50/5 dark:text-zinc-100 dark:ring-zinc-800'
                    />
                    <button
                      onClick={addRelay}
                      className='rounded-lg bg-zinc-900 px-4 py-2 text-sm font-semibold text-white hover:bg-zinc-800 dark:bg-zinc-50 dark:text-zinc-900 dark:hover:bg-zinc-200'
                    >
                      Add
                    </button>
                  </div>
                  <div className='grid grid-cols-1 gap-2 sm:grid-cols-2'>
                    {relays.map((relay) => (
                      <div
                        key={relay}
                        className='flex items-center justify-between rounded-lg bg-zinc-50 px-3 py-2 dark:bg-zinc-900/50'
                      >
                        <span className='truncate text-xs font-medium'>
                          {relay}
                        </span>
                        <button
                          onClick={() => removeRelay(relay)}
                          className='text-zinc-400 hover:text-red-500'
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
                <div className='flex gap-4'>
                  <button
                    onClick={() => handleManualSync(false)}
                    disabled={syncing}
                    className='flex flex-1 items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-3 text-sm font-bold text-white shadow-lg shadow-indigo-500/20 transition-all hover:bg-indigo-500 active:scale-95 disabled:opacity-50'
                  >
                    {syncing ? (
                      <RefreshCw className='h-4 w-4 animate-spin' />
                    ) : (
                      <Globe size={18} />
                    )}{' '}
                    Sync Now
                  </button>
                  <button
                    onClick={() => handleManualSync(true)}
                    disabled={syncing}
                    className='flex flex-1 items-center justify-center gap-2 rounded-xl border border-zinc-200 bg-white px-4 py-3 text-sm font-bold text-zinc-900 hover:bg-zinc-50 active:scale-95 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-100'
                  >
                    <Database size={18} /> Full Sync
                  </button>
                </div>
              </div>
            </SettingSection>

            <SettingSection
              title='Calendars'
              description='Manage your calendar collections.'
            >
              <div className='space-y-4'>
                <div className='grid grid-cols-1 gap-3 sm:grid-cols-2'>
                  <div
                    onClick={() => setSelectedCalendarId(null)}
                    className={`flex cursor-pointer items-center justify-between rounded-xl border p-4 transition-all ${selectedCalendarId === null ? 'border-indigo-600 bg-indigo-50 dark:bg-indigo-900/20' : 'border-zinc-200 bg-white hover:border-zinc-300 dark:border-zinc-800 dark:bg-zinc-900'}`}
                  >
                    <div className='flex items-center gap-3'>
                      <CalendarIcon size={18} className='text-zinc-400' />
                      <span className='text-sm font-bold'>
                        Default Calendar
                      </span>
                    </div>
                    {selectedCalendarId === null && (
                      <Check size={16} className='text-indigo-600' />
                    )}
                  </div>
                  {calendars.map((cal) => (
                    <div
                      key={cal.identifier}
                      onClick={() => setSelectedCalendarId(cal.identifier)}
                      className={`group flex cursor-pointer items-center justify-between rounded-xl border p-4 transition-all ${selectedCalendarId === cal.identifier ? 'border-indigo-600 bg-indigo-50 dark:bg-indigo-900/20' : 'border-zinc-200 bg-white hover:border-zinc-300 dark:border-zinc-800 dark:bg-zinc-900'}`}
                    >
                      <span className='truncate text-sm font-bold'>
                        {cal.name}
                      </span>
                      <div className='flex items-center gap-2'>
                        {selectedCalendarId === cal.identifier && (
                          <Check size={16} className='text-indigo-600' />
                        )}
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            handleDeleteCalendar(cal.identifier);
                          }}
                          className='text-zinc-400 opacity-0 group-hover:opacity-100 hover:text-red-500'
                        >
                          <Trash2 size={16} />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
                <div className='flex gap-2 rounded-xl border border-zinc-200 bg-zinc-50 p-3 dark:border-zinc-800 dark:bg-zinc-900/30'>
                  <input
                    type='text'
                    placeholder='New calendar name...'
                    value={newCalName}
                    onChange={(e) => setNewCalName(e.target.value)}
                    className='block w-full flex-1 rounded-lg border-0 bg-white px-3 py-2 text-sm ring-1 ring-zinc-300 ring-inset focus:ring-2 focus:ring-indigo-600 focus:ring-inset dark:bg-zinc-950 dark:text-zinc-100 dark:ring-zinc-800'
                  />
                  <button
                    onClick={handleCreateCalendar}
                    disabled={!newCalName.trim()}
                    className='rounded-lg bg-zinc-900 px-5 py-2 text-sm font-semibold text-white hover:bg-zinc-800 disabled:opacity-50 dark:bg-zinc-50 dark:text-zinc-900'
                  >
                    Create
                  </button>
                </div>
              </div>
            </SettingSection>

            <SettingSection
              title='Follow Lists'
              description="Subscribe to others' calendars."
            >
              <div className='grid grid-cols-1 gap-8 md:grid-cols-2'>
                <div className='space-y-4'>
                  <div className='flex items-center justify-between'>
                    <h4 className='text-xs font-bold tracking-widest text-zinc-400 uppercase'>
                      Public
                    </h4>
                    <button
                      onClick={() => setShowAddContactModal('public')}
                      className='text-xs font-bold text-indigo-600 hover:text-indigo-500'
                    >
                      Add New
                    </button>
                  </div>
                  <div className='space-y-2'>
                    {publicContactPubkeys.length === 0 ? (
                      <p className='text-xs text-zinc-400 italic'>None</p>
                    ) : (
                      publicContactPubkeys.map((pk) =>
                        renderContactCard(pk, 'public', true)
                      )
                    )}
                  </div>
                </div>
                <div className='space-y-4'>
                  <div className='flex items-center justify-between'>
                    <h4 className='text-xs font-bold tracking-widest text-zinc-400 uppercase'>
                      Private
                    </h4>
                    <button
                      onClick={() => setShowAddContactModal('private')}
                      className='text-xs font-bold text-indigo-600 hover:text-indigo-500'
                    >
                      Add New
                    </button>
                  </div>
                  <div className='space-y-2'>
                    {privateContactPubkeys.length === 0 ? (
                      <p className='text-xs text-zinc-400 italic'>None</p>
                    ) : (
                      privateContactPubkeys.map((pk) =>
                        renderContactCard(pk, 'private', true)
                      )
                    )}
                  </div>
                </div>
              </div>
            </SettingSection>

            <SettingSection
              title='Privacy & Safety'
              description='Control your visibility and filtering.'
            >
              <div className='space-y-4'>
                <div className='flex items-center justify-between rounded-xl border border-zinc-200 p-5 dark:border-zinc-800'>
                  <div className='flex items-center gap-4'>
                    <div className='rounded-lg bg-zinc-50 p-2 dark:bg-zinc-800/50'>
                      <Shield className='h-5 w-5 text-zinc-500' />
                    </div>
                    <div>
                      <span className='block text-sm font-semibold'>
                        Contact Filtering
                      </span>
                      <span className='text-xs text-zinc-500'>
                        Only show events from followed users.
                      </span>
                    </div>
                  </div>
                  <button
                    onClick={() => setOnlyContacts(!onlyContacts)}
                    className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 focus:outline-none ${onlyContacts ? 'bg-indigo-600' : 'bg-zinc-200 dark:bg-zinc-800'}`}
                  >
                    <span
                      className={`inline-block h-5 w-5 transform rounded-full bg-white shadow ring-0 transition duration-200 ${onlyContacts ? 'translate-x-5' : 'translate-x-0'}`}
                    />
                  </button>
                </div>
                <div className='flex items-center justify-between rounded-xl border border-zinc-200 p-5 dark:border-zinc-800'>
                  <div className='flex items-center gap-4'>
                    <div className='rounded-lg bg-zinc-50 p-2 dark:bg-zinc-800/50'>
                      <X className='h-5 w-5 text-zinc-500' />
                    </div>
                    <div>
                      <span className='block text-sm font-semibold'>
                        Hide Declined
                      </span>
                      <span className='text-xs text-zinc-500'>
                        Automatically hide events you have declined.
                      </span>
                    </div>
                  </div>
                  <button
                    onClick={() => setHideDeclinedEvents(!hideDeclinedEvents)}
                    className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 focus:outline-none ${hideDeclinedEvents ? 'bg-indigo-600' : 'bg-zinc-200 dark:bg-zinc-800'}`}
                  >
                    <span
                      className={`inline-block h-5 w-5 transform rounded-full bg-white shadow ring-0 transition duration-200 ${hideDeclinedEvents ? 'translate-x-5' : 'translate-x-0'}`}
                    />
                  </button>
                </div>
              </div>
            </SettingSection>

            <SettingSection
              title='Danger Zone'
              description=''
              className='group/danger'
            >
              <div className='relative overflow-hidden rounded-2xl border-2 border-dashed border-red-200 bg-red-50/30 p-8 transition-all hover:border-red-400 dark:border-red-900/30 dark:bg-red-950/10'>
                <div className='relative z-10 flex flex-col items-center gap-6 text-center sm:flex-row sm:text-left'>
                  <div className='flex h-16 w-16 shrink-0 rotate-12 items-center justify-center rounded-2xl bg-red-600 text-white shadow-xl shadow-red-500/40 transition-transform group-hover/danger:rotate-0'>
                    <LogOut size={32} strokeWidth={2.5} />
                  </div>
                  <div className='flex-1'>
                    <h4 className='text-lg font-black tracking-tight text-red-600 dark:text-red-500'>
                      BEGONE, FOUL DATA!
                    </h4>
                    <p className='mt-1 text-sm leading-relaxed text-red-700/70 dark:text-red-400/60'>
                      Logging out will scrub your session. You better have your
                      nsec backed up, or it's "bye-bye" forever!
                    </p>
                  </div>
                  <button
                    onClick={logout}
                    className='group relative flex items-center gap-3 overflow-hidden rounded-xl bg-red-600 px-8 py-4 text-sm font-black text-white shadow-lg shadow-red-500/30 transition-all hover:scale-105 hover:bg-red-500 active:scale-95'
                  >
                    <span className='relative z-10 flex items-center gap-2'>
                      <LogOut size={18} />
                      ESCAPEEE!
                    </span>
                    <div className='absolute inset-0 -translate-x-full bg-gradient-to-r from-transparent via-white/20 to-transparent transition-transform duration-500 group-hover:translate-x-full' />
                  </button>
                </div>
                {/* Decorative fanny blobs */}
                <div className='absolute -top-10 -right-10 h-32 w-32 rounded-full bg-red-500/10 blur-3xl' />
                <div className='absolute -bottom-10 -left-10 h-32 w-32 rounded-full bg-red-500/10 blur-3xl' />
              </div>
            </SettingSection>
          </div>
        </div>

        {/* Modal */}
        {showAddContactModal && (
          <div className='fixed inset-0 z-[60] flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm'>
            <div className='w-full max-w-lg overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-2xl dark:border-zinc-800 dark:bg-zinc-950'>
              <div className='flex items-center justify-between border-b border-zinc-100 bg-zinc-50/50 p-6 dark:border-zinc-800/50'>
                <h3 className='text-xl font-bold text-zinc-900 dark:text-zinc-50'>
                  Add to {showAddContactModal} List
                </h3>
                <button
                  onClick={() => setShowAddContactModal(null)}
                  className='rounded-lg bg-white p-2 text-zinc-500 shadow-sm transition-colors hover:text-red-500 dark:bg-zinc-800'
                >
                  <X size={20} />
                </button>
              </div>
              <div className='space-y-6 p-6'>
                <div className='space-y-2'>
                  <label className='text-xs font-bold tracking-widest text-zinc-400 uppercase'>
                    Manual Entry
                  </label>
                  <div className='flex gap-2'>
                    <input
                      type='text'
                      placeholder='npub1... or hex...'
                      value={manualNpub}
                      onChange={(e) => setManualNpub(e.target.value)}
                      className='block w-full flex-1 rounded-lg border-0 bg-zinc-50 px-3 py-2 text-sm ring-1 ring-zinc-200 ring-inset focus:ring-2 focus:ring-indigo-600 dark:bg-zinc-900 dark:ring-zinc-800'
                    />
                    <button
                      onClick={() => handleAddManualNpub(showAddContactModal!)}
                      disabled={!manualNpub.trim() || !!processingPubkey}
                      className='rounded-lg bg-indigo-600 px-4 py-2 text-sm font-bold text-white transition-colors hover:bg-indigo-500 disabled:opacity-50'
                    >
                      Add
                    </button>
                  </div>
                </div>
                <div className='space-y-4'>
                  <div className='relative'>
                    <Search
                      className='absolute top-1/2 left-3 -translate-y-1/2 text-zinc-400'
                      size={18}
                    />
                    <input
                      type='text'
                      placeholder='Search contacts...'
                      value={addContactSearch}
                      onChange={(e) => setAddContactSearch(e.target.value)}
                      className='block w-full rounded-lg border-0 bg-zinc-50 py-2 pr-3 pl-10 text-sm ring-1 ring-zinc-200 ring-inset focus:ring-2 focus:ring-indigo-600 dark:bg-zinc-900 dark:ring-zinc-800'
                    />
                  </div>
                  <div className='max-h-60 space-y-1 overflow-y-auto pr-1'>
                    {contacts
                      .filter((c) => {
                        if (c.pubkey === pubkey) return false;
                        const profile = profiles[c.pubkey];
                        const name =
                          profile?.display_name ||
                          profile?.name ||
                          c.alias ||
                          '';
                        return (
                          name
                            .toLowerCase()
                            .includes(addContactSearch.toLowerCase()) ||
                          c.pubkey
                            .toLowerCase()
                            .includes(addContactSearch.toLowerCase())
                        );
                      })
                      .map((contact) => {
                        const isAlready = (
                          showAddContactModal === 'public'
                            ? publicContactPubkeys
                            : privateContactPubkeys
                        ).includes(contact.pubkey);
                        return (
                          <div
                            key={contact.pubkey}
                            className='flex items-center gap-3 rounded-lg p-2 hover:bg-zinc-50 dark:hover:bg-zinc-900/50'
                          >
                            <div className='flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-800'>
                              {profiles[contact.pubkey]?.picture ? (
                                <img
                                  src={profiles[contact.pubkey].picture || ''}
                                  className='h-full w-full object-cover'
                                />
                              ) : (
                                <User size={16} className='text-zinc-400' />
                              )}
                            </div>
                            <div className='min-w-0 flex-1'>
                              <div className='truncate text-sm font-bold'>
                                {profiles[contact.pubkey]?.display_name ||
                                  profiles[contact.pubkey]?.name ||
                                  'Unknown'}
                              </div>
                            </div>
                            {!isAlready && (
                              <button
                                onClick={async () => {
                                  const list =
                                    showAddContactModal === 'public'
                                      ? publicContactPubkeys
                                      : privateContactPubkeys;
                                  setProcessingPubkey(contact.pubkey);
                                  try {
                                    await updateContactList({
                                      identifier: (showAddContactModal ===
                                      'public'
                                        ? 'calendar-contacts-public'
                                        : 'calendar-contacts-private') as
                                        | 'calendar-contacts-public'
                                        | 'calendar-contacts-private',
                                      contacts: [...list, contact.pubkey],
                                      is_private:
                                        showAddContactModal === 'private',
                                    });
                                  } finally {
                                    setProcessingPubkey(null);
                                  }
                                }}
                                className='rounded-lg bg-green-50 px-3 py-1.5 text-[10px] font-bold text-green-600 uppercase transition-all hover:bg-green-100 dark:bg-green-950/30'
                              >
                                Add
                              </button>
                            )}
                          </div>
                        );
                      })}
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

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
