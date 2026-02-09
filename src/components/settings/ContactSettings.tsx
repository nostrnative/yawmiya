import { SettingPage } from './shared';
import { formatPubkey } from '@/lib/utils';
import {
  User,
  Trash2,
  X,
  Search,
  Loader2,
  Mail,
  RefreshCw,
} from 'lucide-react';
import { UserProfile } from '@/lib/api';
import { nostrApi } from '@/lib/api';
import { useAppStore } from '@/lib/store';
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCalendarContacts } from '@/hooks/useCalendarContacts';

interface ContactSettingsProps {
  onBack: () => void;
  description?: string;
}

export function ContactSettings({ onBack, description }: ContactSettingsProps) {
  const queryClient = useQueryClient();
  const {
    activePubkey,
    accounts,
    getAllRelays,
    emailSettings,
    setEmailSettings,
  } = useAppStore();
  const activeAccount = activePubkey ? accounts[activePubkey] : null;
  const pubkey = activePubkey;
  const nsec = activeAccount?.nsec;
  const publicContactPubkeys = activeAccount?.publicContactPubkeys || [];
  const privateContactPubkeys = activeAccount?.privateContactPubkeys || [];
  const { updateContactList, contactLists: rawContactLists } =
    useCalendarContacts();
  console.log('contact: ', rawContactLists);

  const [isRefreshing, setIsRefreshing] = useState(false);

  const handleRefresh = async () => {
    if (isRefreshing) return;
    setIsRefreshing(true);
    try {
      // Refetch all related queries using queryClient
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: ['calendarContactLists', pubkey],
        }),
        queryClient.invalidateQueries({ queryKey: ['contacts', pubkey] }),
        queryClient.invalidateQueries({ queryKey: ['followProfiles'] }),
        queryClient.invalidateQueries({ queryKey: ['allProfiles'] }),
      ]);
    } finally {
      setIsRefreshing(false);
    }
  };

  const contactLists = {
    publicContacts:
      rawContactLists
        .find((e) =>
          e.tags.some(
            (t) => t[0] === 'd' && t[1] === 'calendar-contacts-public'
          )
        )
        ?.tags.filter((t) => t[0] === 'p' && !t[1].includes('@'))
        .map((t) => t[1]) || [],
    privateContacts:
      rawContactLists
        .find((e) =>
          e.tags.some(
            (t) => t[0] === 'd' && t[1] === 'calendar-contacts-private'
          )
        )
        ?.private_tags?.filter(
          (t: string[]) => t[0] === 'p' && !t[1].includes('@')
        )
        .map((t: string[]) => t[1]) || [],
    publicEmails:
      rawContactLists
        .find((e) =>
          e.tags.some((t) => t[0] === 'd' && t[1] === 'calendar-emails-public')
        )
        ?.tags.filter(
          (t) => t[0] === 'email' || (t[0] === 'p' && t[1].includes('@'))
        )
        .map((t) => t[1]) || [],
    privateEmails:
      rawContactLists
        .find((e) =>
          e.tags.some((t) => t[0] === 'd' && t[1] === 'calendar-emails-private')
        )
        ?.private_tags?.filter(
          (t: string[]) =>
            t[0] === 'email' || (t[0] === 'p' && t[1].includes('@'))
        )
        .map((t: string[]) => t[1]) || [],
  };

  const [showAddModal, setShowAddModal] = useState<{
    type: 'public' | 'private';
    mode: 'nostr' | 'email';
  } | null>(null);
  const [manualInput, setManualInput] = useState('');
  const [addContactSearch, setAddContactSearch] = useState('');
  const [actionLoading, setActionLoading] = useState(false);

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

  const followListProfiles = followListProfilesQuery.data || {};
  const contacts = contactsQuery.data || [];

  const handleRemoveCalendarContact = async (
    pk: string,
    type: 'public' | 'private'
  ) => {
    const list =
      type === 'public' ? publicContactPubkeys : privateContactPubkeys;
    await updateContactList({
      identifier:
        type === 'public'
          ? 'calendar-contacts-public'
          : 'calendar-contacts-private',
      contacts: list.filter((x: string) => x !== pk),
      is_private: type === 'private',
    });
  };

  const handleAddManual = async () => {
    if (!manualInput || actionLoading || !showAddModal) return;

    if (showAddModal.mode === 'nostr') {
      const type = showAddModal.type;
      const list =
        type === 'public' ? publicContactPubkeys : privateContactPubkeys;

      if (list.includes(manualInput)) {
        setManualInput('');
        return;
      }

      setActionLoading(true);
      try {
        await updateContactList({
          identifier:
            type === 'public'
              ? 'calendar-contacts-public'
              : 'calendar-contacts-private',
          contacts: [...list, manualInput],
          is_private: type === 'private',
        });
        setManualInput('');
        setShowAddModal(null);
      } finally {
        setActionLoading(false);
      }
    } else {
      // Email Validation
      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      if (!emailRegex.test(manualInput.trim())) {
        alert('Please enter a valid email address');
        return;
      }

      const type = showAddModal.type;
      const listKey = type === 'public' ? 'publicEmails' : 'privateEmails';
      const identifier =
        type === 'public'
          ? 'calendar-emails-public'
          : 'calendar-emails-private';

      const currentList = emailSettings?.[listKey] || [];

      if (!currentList.includes(manualInput.trim())) {
        setActionLoading(true);
        try {
          await updateContactList({
            identifier,
            contacts: [...currentList, manualInput.trim()],
            is_private: type === 'private',
          });

          setEmailSettings({
            [listKey]: [...currentList, manualInput.trim()],
          });
          setManualInput('');
          setShowAddModal(null);
        } catch (error) {
          console.error('Failed to update email list:', error);
          alert('Failed to save email to relay.');
        } finally {
          setActionLoading(false);
        }
      }
    }
  };

  const handleToggleContact = async (cPubkey: string) => {
    if (!showAddModal || actionLoading || showAddModal.mode !== 'nostr') return;

    const type = showAddModal.type;
    const list =
      type === 'public' ? publicContactPubkeys : privateContactPubkeys;
    const isSelected = list.includes(cPubkey);

    setActionLoading(true);
    try {
      await updateContactList({
        identifier:
          type === 'public'
            ? 'calendar-contacts-public'
            : 'calendar-contacts-private',
        contacts: isSelected
          ? list.filter((pk) => pk !== cPubkey)
          : [...list, cPubkey],
        is_private: type === 'private',
      });
    } finally {
      setActionLoading(false);
    }
  };

  const handleRemoveContact = async (
    pk: string,
    type: 'public' | 'private'
  ) => {
    if (actionLoading) return;
    setActionLoading(true);
    try {
      await handleRemoveCalendarContact(pk, type);
    } finally {
      setActionLoading(false);
    }
  };

  const handleRemoveEmail = async (
    email: string,
    type: 'public' | 'private'
  ) => {
    const listKey = type === 'public' ? 'publicEmails' : 'privateEmails';
    const identifier =
      type === 'public' ? 'calendar-emails-public' : 'calendar-emails-private';

    const newList = (emailSettings?.[listKey] || []).filter(
      (e: string) => e !== email
    );

    setActionLoading(true);
    try {
      await updateContactList({
        identifier,
        contacts: newList,
        is_private: type === 'private',
      });

      setEmailSettings({
        [listKey]: newList,
      });
    } catch (error) {
      console.error('Failed to remove email:', error);
    } finally {
      setActionLoading(false);
    }
  };

  const renderContact = (pk: string, type: 'public' | 'private') => {
    const p = followListProfiles[pk];
    const name = p?.display_name || p?.name || formatPubkey(pk);
    return (
      <div
        key={pk}
        className='flex items-center gap-3 rounded-xl border border-zinc-100 bg-zinc-50 p-2 dark:border-zinc-800 dark:bg-zinc-900/50'
      >
        <div className='flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-800'>
          {p?.picture ? (
            <img src={p.picture} className='h-full w-full object-cover' />
          ) : (
            <User size={14} className='text-zinc-400' />
          )}
        </div>
        <span className='flex-1 truncate text-xs font-bold'>{name}</span>
        <button
          onClick={() => handleRemoveContact(pk, type)}
          disabled={actionLoading}
          className='p-1 text-zinc-400 transition-colors hover:text-red-500 disabled:opacity-50'
        >
          {actionLoading ? (
            <Loader2 size={12} className='animate-spin' />
          ) : (
            <Trash2 size={12} />
          )}
        </button>
      </div>
    );
  };

  const renderEmail = (email: string, type: 'public' | 'private') => {
    return (
      <div
        key={email}
        className='flex items-center gap-3 rounded-xl border border-zinc-100 bg-zinc-50 p-2 dark:border-zinc-800 dark:bg-zinc-900/50'
      >
        <div className='flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-800'>
          <Mail size={14} className='text-zinc-400' />
        </div>
        <span className='flex-1 truncate text-xs font-bold text-zinc-600 dark:text-zinc-400'>
          {email}
        </span>
        <button
          onClick={() => handleRemoveEmail(email, type)}
          disabled={actionLoading}
          className='p-1 text-zinc-400 transition-colors hover:text-red-500 disabled:opacity-50'
        >
          {actionLoading ? (
            <Loader2 size={12} className='animate-spin' />
          ) : (
            <Trash2 size={12} />
          )}
        </button>
      </div>
    );
  };

  const profilesQuery = useQuery({
    queryKey: ['allProfiles', contacts],
    queryFn: async () => {
      const pks = contacts.map((c) => c.pubkey);
      if (pks.length === 0) return {};
      const fetchedProfiles = await nostrApi.fetchProfiles(pks, getAllRelays());
      const profileMap: Record<string, UserProfile> = {};
      fetchedProfiles.forEach((p) => (profileMap[p.pubkey] = p));
      return profileMap;
    },
    enabled: contacts.length > 0,
  });

  const profiles = profilesQuery.data || {};

  return (
    <SettingPage
      title='Follow Lists'
      description={description}
      onBack={onBack}
      headerActions={
        <button
          onClick={handleRefresh}
          disabled={isRefreshing}
          className='rounded-full p-2 transition-colors hover:bg-zinc-100 disabled:opacity-50 dark:hover:bg-zinc-800'
          aria-label='Refresh'
        >
          {isRefreshing ? (
            <Loader2
              size={20}
              className='animate-spin text-zinc-600 dark:text-zinc-400'
            />
          ) : (
            <RefreshCw size={20} className='text-zinc-600 dark:text-zinc-400' />
          )}
        </button>
      }
    >
      <div className='relative z-0 space-y-8 py-6'>
        {/* Nostr Section */}
        <div className='space-y-6'>
          <div className='relative overflow-hidden rounded-2xl bg-zinc-50 p-4 dark:bg-zinc-900/40'>
            <div className='relative z-10 space-y-2'>
              <p className='text-sm leading-relaxed font-medium text-zinc-700 dark:text-zinc-300'>
                Add Nostr contacts to your follow lists for seamless event
                notifications.
              </p>
              <div className='flex items-center gap-3 text-[11px] font-bold tracking-wider uppercase'>
                <span className='flex items-center gap-1.5 text-indigo-600 dark:text-indigo-400'>
                  <div className='h-1.5 w-1.5 rounded-full bg-indigo-600 dark:bg-indigo-400' />
                  Public: Plain Text
                </span>
                <span className='flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400'>
                  <div className='h-1.5 w-1.5 rounded-full bg-emerald-600 dark:bg-emerald-400' />
                  Private: Encrypted
                </span>
              </div>
            </div>
          </div>
          <div className='space-y-3'>
            <div className='flex items-center justify-between px-1'>
              <h4 className='text-xs font-black tracking-widest text-zinc-400 uppercase'>
                Nostr Public
              </h4>
              <button
                onClick={() =>
                  setShowAddModal({ type: 'public', mode: 'nostr' })
                }
                className='text-xs font-bold text-indigo-600'
              >
                Add New
              </button>
            </div>
            <div className='grid grid-cols-1 gap-2 sm:grid-cols-2'>
              {contactLists.publicContacts.map((pk) =>
                renderContact(pk, 'public')
              )}
            </div>
          </div>
          <div className='space-y-3'>
            <div className='flex items-center justify-between px-1'>
              <h4 className='text-xs font-black tracking-widest text-zinc-400 uppercase'>
                Nostr Private
              </h4>
              <button
                onClick={() =>
                  setShowAddModal({ type: 'private', mode: 'nostr' })
                }
                className='text-xs font-bold text-indigo-600'
              >
                Add New
              </button>
            </div>
            <div className='grid grid-cols-1 gap-2 sm:grid-cols-2'>
              {contactLists.privateContacts.map((pk) =>
                renderContact(pk, 'private')
              )}
            </div>
          </div>
        </div>

        {/* Email Section */}
        <div className='space-y-6 border-t border-zinc-100 pt-8 dark:border-zinc-800'>
          <div className='relative overflow-hidden rounded-2xl bg-zinc-50 p-4 dark:bg-zinc-900/40'>
            <div className='relative z-10 space-y-2'>
              <p className='text-sm leading-relaxed font-medium text-zinc-700 dark:text-zinc-300'>
                Add email addresses for participants who prefer email
                notifications and invites.
              </p>
              <div className='flex items-center gap-3 text-[11px] font-bold tracking-wider uppercase'>
                <span className='flex items-center gap-1.5 text-indigo-600 dark:text-indigo-400'>
                  <div className='h-1.5 w-1.5 rounded-full bg-indigo-600 dark:bg-indigo-400' />
                  Public: Plain Text
                </span>
                <span className='flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400'>
                  <div className='h-1.5 w-1.5 rounded-full bg-emerald-600 dark:bg-emerald-400' />
                  Private: Encrypted
                </span>
              </div>
            </div>
          </div>
          <div className='space-y-3'>
            <div className='flex items-center justify-between px-1'>
              <div className='flex items-center gap-2'>
                <Mail size={14} className='text-zinc-400' />
                <h4 className='text-xs font-black tracking-widest text-zinc-400 uppercase'>
                  Email Public
                </h4>
              </div>
              <button
                onClick={() =>
                  setShowAddModal({ type: 'public', mode: 'email' })
                }
                className='text-xs font-bold text-indigo-600'
              >
                Add New
              </button>
            </div>
            <div className='grid grid-cols-1 gap-2 sm:grid-cols-2'>
              {contactLists.publicEmails.map((e) => renderEmail(e, 'public'))}
            </div>
          </div>

          <div className='space-y-3'>
            <div className='flex items-center justify-between px-1'>
              <div className='flex items-center gap-2'>
                <Mail size={14} className='text-zinc-400' />
                <h4 className='text-xs font-black tracking-widest text-zinc-400 uppercase'>
                  Email Private
                </h4>
              </div>
              <button
                onClick={() =>
                  setShowAddModal({ type: 'private', mode: 'email' })
                }
                className='text-xs font-bold text-indigo-600'
              >
                Add New
              </button>
            </div>
            <div className='grid grid-cols-1 gap-2 sm:grid-cols-2'>
              {contactLists.privateEmails.map((e) => renderEmail(e, 'private'))}
            </div>
          </div>
        </div>
      </div>

      {showAddModal && (
        <div className='fixed inset-0 z-[100] flex items-center justify-center bg-black/60 p-4 backdrop-blur-md'>
          <div className='w-full max-w-lg overflow-hidden rounded-3xl border border-zinc-200 bg-white shadow-2xl dark:border-zinc-800 dark:bg-zinc-950'>
            <div className='flex items-center justify-between border-b border-zinc-100 p-6 dark:border-zinc-800'>
              <h3 className='text-xl font-bold'>
                Add {showAddModal.mode === 'nostr' ? 'Contact' : 'Email'}
              </h3>
              <button
                onClick={() => setShowAddModal(null)}
                className='rounded-xl p-2 hover:bg-zinc-100 dark:hover:bg-zinc-800'
              >
                <X size={20} />
              </button>
            </div>
            <div className='space-y-6 p-6'>
              <div className='flex gap-2'>
                <input
                  value={manualInput}
                  onChange={(e) => setManualInput(e.target.value)}
                  placeholder={
                    showAddModal.mode === 'nostr'
                      ? 'npub... or hex...'
                      : 'email@example.com'
                  }
                  onKeyDown={(e) => e.key === 'Enter' && handleAddManual()}
                  disabled={actionLoading}
                  className='flex-1 rounded-xl border-none bg-zinc-50 px-4 py-3 text-sm ring-1 ring-zinc-200 focus:ring-2 focus:ring-indigo-500 disabled:opacity-50 dark:bg-zinc-900 dark:ring-zinc-800'
                />
                <button
                  onClick={handleAddManual}
                  disabled={actionLoading || !manualInput}
                  className='flex items-center justify-center rounded-xl bg-indigo-600 px-6 py-3 font-bold text-white transition-all hover:bg-indigo-700 disabled:opacity-50'
                >
                  {actionLoading ? (
                    <Loader2 size={18} className='animate-spin' />
                  ) : (
                    'Add'
                  )}
                </button>
              </div>

              {showAddModal.mode === 'nostr' && (
                <>
                  <div className='relative'>
                    <Search
                      size={18}
                      className='absolute top-1/2 left-4 -translate-y-1/2 text-zinc-400'
                    />
                    <input
                      value={addContactSearch}
                      onChange={(e) => setAddContactSearch(e.target.value)}
                      placeholder='Search contacts...'
                      disabled={actionLoading}
                      className='w-full rounded-xl border-none bg-zinc-50 py-3 pr-4 pl-12 text-sm ring-1 ring-zinc-200 focus:ring-2 focus:ring-indigo-500 disabled:opacity-50 dark:bg-zinc-900 dark:ring-zinc-800'
                    />
                  </div>
                  <div className='max-h-60 space-y-1 overflow-y-auto'>
                    {contacts
                      .filter(
                        (c) =>
                          c.pubkey !== pubkey &&
                          (profiles[c.pubkey]?.name
                            ?.toLowerCase()
                            .includes(addContactSearch.toLowerCase()) ||
                            profiles[c.pubkey]?.display_name
                              ?.toLowerCase()
                              .includes(addContactSearch.toLowerCase()) ||
                            c.pubkey.includes(addContactSearch))
                      )
                      .map((c) => {
                        const isSelected = (
                          showAddModal.type === 'public'
                            ? publicContactPubkeys
                            : privateContactPubkeys
                        ).includes(c.pubkey);

                        return (
                          <div
                            key={c.pubkey}
                            className='flex items-center gap-3 rounded-2xl p-3 hover:bg-zinc-50 dark:hover:bg-zinc-900'
                          >
                            <div className='h-10 w-10 overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-800'>
                              {profiles[c.pubkey]?.picture && (
                                <img
                                  src={profiles[c.pubkey].picture!}
                                  className='h-full w-full object-cover'
                                />
                              )}
                            </div>
                            <span className='flex-1 text-sm font-bold'>
                              {profiles[c.pubkey]?.display_name ||
                                profiles[c.pubkey]?.name ||
                                'Unknown'}
                            </span>
                            <button
                              onClick={() => handleToggleContact(c.pubkey)}
                              disabled={actionLoading}
                              className={`flex items-center justify-center rounded-xl px-4 py-2 text-[10px] font-black uppercase transition-all ${
                                isSelected
                                  ? 'bg-red-100 text-red-600 dark:bg-red-950/30'
                                  : 'bg-green-100 text-green-600 dark:bg-green-950/30'
                              } disabled:opacity-50`}
                            >
                              {actionLoading ? (
                                <Loader2 size={12} className='animate-spin' />
                              ) : isSelected ? (
                                'Remove'
                              ) : (
                                'Add'
                              )}
                            </button>
                          </div>
                        );
                      })}
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </SettingPage>
  );
}
