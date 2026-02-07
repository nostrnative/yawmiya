import { SettingPage } from './shared';
import { formatPubkey } from '@/lib/utils';
import { User, Trash2, X, Search } from 'lucide-react';
import { UserProfile, Contact, CalendarContactListRequest } from '@/lib/api';

interface ContactSettingsProps {
  publicContactPubkeys: string[];
  privateContactPubkeys: string[];
  followListProfiles: Record<string, UserProfile>;
  handleRemoveCalendarContact: (pk: string, type: 'public' | 'private') => void;
  setShowAddContactModal: (type: 'public' | 'private' | null) => void;
  showAddContactModal: 'public' | 'private' | null;
  manualNpub: string;
  setManualNpub: (value: string) => void;
  handleAddManualNpub: (type: 'public' | 'private') => void;
  addContactSearch: string;
  setAddContactSearch: (value: string) => void;
  contacts: Contact[];
  profiles: Record<string, UserProfile>;
  pubkey: string | null;
  updateContactList: (req: CalendarContactListRequest) => Promise<string>;
  onBack: () => void;
  description?: string;
}

export function ContactSettings({
  publicContactPubkeys,
  privateContactPubkeys,
  followListProfiles,
  handleRemoveCalendarContact,
  setShowAddContactModal,
  showAddContactModal,
  manualNpub,
  setManualNpub,
  handleAddManualNpub,
  addContactSearch,
  setAddContactSearch,
  contacts,
  profiles,
  pubkey,
  updateContactList,
  onBack,
  description,
}: ContactSettingsProps) {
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
          onClick={() => handleRemoveCalendarContact(pk, type)}
          className='p-1 text-zinc-400 hover:text-red-500'
        >
          <Trash2 size={12} />
        </button>
      </div>
    );
  };

  return (
    <SettingPage title='Follow Lists' description={description} onBack={onBack}>
      <div className='space-y-6 py-6'>
        <div className='space-y-3'>
          <div className='flex items-center justify-between px-1'>
            <h4 className='text-xs font-black tracking-widest text-zinc-400 uppercase'>
              Public
            </h4>
            <button
              onClick={() => setShowAddContactModal('public')}
              className='text-xs font-bold text-indigo-600'
            >
              Add New
            </button>
          </div>
          <div className='grid grid-cols-1 gap-2 sm:grid-cols-2'>
            {publicContactPubkeys.map((pk) => renderContact(pk, 'public'))}
          </div>
        </div>
        <div className='space-y-3'>
          <div className='flex items-center justify-between px-1'>
            <h4 className='text-xs font-black tracking-widest text-zinc-400 uppercase'>
              Private
            </h4>
            <button
              onClick={() => setShowAddContactModal('private')}
              className='text-xs font-bold text-indigo-600'
            >
              Add New
            </button>
          </div>
          <div className='grid grid-cols-1 gap-2 sm:grid-cols-2'>
            {privateContactPubkeys.map((pk) => renderContact(pk, 'private'))}
          </div>
        </div>
      </div>

      {showAddContactModal && (
        <div className='fixed inset-0 z-[100] flex items-center justify-center bg-black/60 p-4 backdrop-blur-md'>
          <div className='w-full max-w-lg overflow-hidden rounded-3xl border border-zinc-200 bg-white shadow-2xl dark:border-zinc-800 dark:bg-zinc-950'>
            <div className='flex items-center justify-between border-b border-zinc-100 p-6 dark:border-zinc-800'>
              <h3 className='text-xl font-bold'>Add Contact</h3>
              <button
                onClick={() => setShowAddContactModal(null)}
                className='rounded-xl p-2 hover:bg-zinc-100 dark:hover:bg-zinc-800'
              >
                <X size={20} />
              </button>
            </div>
            <div className='space-y-6 p-6'>
              <div className='flex gap-2'>
                <input
                  value={manualNpub}
                  onChange={(e) => setManualNpub(e.target.value)}
                  placeholder='npub... or hex...'
                  className='flex-1 rounded-xl border-none bg-zinc-50 px-4 py-3 text-sm ring-1 ring-zinc-200 dark:bg-zinc-900 dark:ring-zinc-800'
                />
                <button
                  onClick={() => handleAddManualNpub(showAddContactModal)}
                  className='rounded-xl bg-indigo-600 px-6 py-3 font-bold text-white'
                >
                  Add
                </button>
              </div>
              <div className='relative'>
                <Search
                  size={18}
                  className='absolute top-1/2 left-4 -translate-y-1/2 text-zinc-400'
                />
                <input
                  value={addContactSearch}
                  onChange={(e) => setAddContactSearch(e.target.value)}
                  placeholder='Search contacts...'
                  className='w-full rounded-xl border-none bg-zinc-50 py-3 pr-4 pl-12 text-sm ring-1 ring-zinc-200 dark:bg-zinc-900 dark:ring-zinc-800'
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
                        c.pubkey.includes(addContactSearch))
                  )
                  .map((c) => (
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
                        onClick={async () => {
                          const list =
                            showAddContactModal === 'public'
                              ? publicContactPubkeys
                              : privateContactPubkeys;
                          await updateContactList({
                            identifier:
                              showAddContactModal === 'public'
                                ? 'calendar-contacts-public'
                                : 'calendar-contacts-private',
                            contacts: [...list, c.pubkey],
                            is_private: showAddContactModal === 'private',
                          });
                        }}
                        className='rounded-xl bg-green-100 px-4 py-2 text-[10px] font-black text-green-600 uppercase dark:bg-green-950/30'
                      >
                        Add
                      </button>
                    </div>
                  ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </SettingPage>
  );
}
