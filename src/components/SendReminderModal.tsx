import { useState, useEffect } from 'react';
import { X, Search, Send, User } from 'lucide-react';
import { nostrApi, Contact, UserProfile } from '@/lib/api';
import { useAppStore } from '@/lib/store';
import { ParsedEvent } from '@/lib/nostr-utils';
import { format } from 'date-fns';

interface SendReminderModalProps {
  event: ParsedEvent;
  onClose: () => void;
}

export default function SendReminderModal({
  event,
  onClose,
}: SendReminderModalProps) {
  const { pubkey, relays, nsec } = useAppStore();
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [profiles, setProfiles] = useState<Record<string, UserProfile>>({});
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState('');
  const [selectedPubkey, setSelectedPubkey] = useState<string | null>(null);
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);

  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (pubkey && relays.length > 0) {
      setLoading(true);
      nostrApi
        .fetchContactList(pubkey, relays)
        .then((fetchedContacts) => {
          setContacts(fetchedContacts);
          // Fetch profiles for these contacts
          const pks = fetchedContacts.map((c) => c.pubkey);
          if (pks.length > 0) {
            nostrApi.fetchProfiles(pks, relays).then((fetchedProfiles) => {
              const profileMap: Record<string, UserProfile> = {};
              fetchedProfiles.forEach((p) => {
                profileMap[p.pubkey] = p;
              });
              setProfiles(profileMap);
            });
          }
        })
        .catch(console.error)
        .finally(() => setLoading(false));
    }
  }, [pubkey, relays]);

  useEffect(() => {
    const timeStr = format(new Date(event.start * 1000), 'PP p');
    setMessage(
      `Reminder: ${event.title}\nTime: ${timeStr}\n\n${event.description || ''}`
    );
  }, [event]);

  const handleSend = async () => {
    if (!nsec || !selectedPubkey || !message) return;
    setSending(true);
    setError(null);
    try {
      // Ensure we have a hex pubkey for the selected recipient
      const hexPubkey = selectedPubkey.startsWith('npub')
        ? await nostrApi.parsePubkey(selectedPubkey)
        : selectedPubkey;

      await nostrApi.sendDirectMessage(nsec, hexPubkey, message, relays);

      // Add to contact list if new
      const isExisting = contacts.some((c) => c.pubkey === hexPubkey);

      if (!isExisting) {
        const newContact: Contact = {
          pubkey: hexPubkey,
          alias: search.startsWith('npub')
            ? search.substring(0, 12) + '...'
            : null,
        };
        const updatedContacts = [...contacts, newContact];
        await nostrApi.updateContactList(nsec, relays, updatedContacts);
        setContacts(updatedContacts);
      }

      onClose();
    } catch (e) {
      console.error(e);
      setError(
        'Failed to send reminder. Please check the pubkey/npub and try again.' +
          e
      );
    } finally {
      setSending(false);
    }
  };

  const filteredContacts = contacts.filter((c) => {
    // simple search
    if (!search) return true;
    const term = search.toLowerCase();
    const profile = profiles[c.pubkey];
    return (
      (c.alias && c.alias.toLowerCase().includes(term)) ||
      (profile?.name && profile.name.toLowerCase().includes(term)) ||
      (profile?.display_name &&
        profile.display_name.toLowerCase().includes(term)) ||
      c.pubkey.includes(term)
    );
  });

  const isNpubOrHex = (s: string) => {
    // Basic heuristic:
    // npub1... (bech32) is usually ~63 chars
    // hex is 64 chars
    const lower = s.toLowerCase();
    if (lower.startsWith('npub1') && s.length > 50) return true;
    if (/^[0-9a-f]{64}$/.test(lower)) return true;
    return false;
  };

  const showManualOption = search && isNpubOrHex(search);

  return (
    <div className='fixed inset-0 z-[60] flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm'>
      <div className='flex max-h-[80vh] w-full max-w-md flex-col rounded-xl bg-white shadow-xl dark:bg-zinc-900'>
        <div className='flex items-center justify-between border-b border-zinc-200 p-4 dark:border-zinc-800'>
          <h3 className='text-lg font-semibold dark:text-zinc-100'>
            Send Reminder
          </h3>
          <button
            onClick={onClose}
            className='rounded-full p-2 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-zinc-800'
          >
            <X className='h-5 w-5' />
          </button>
        </div>

        <div className='flex flex-1 flex-col gap-4 overflow-hidden p-4'>
          {/* Search */}
          <div className='relative'>
            <Search className='absolute top-2.5 left-3 h-4 w-4 text-zinc-400' />
            <input
              type='text'
              placeholder='Search contacts or enter npub...'
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className='w-full rounded-lg border border-zinc-200 py-2 pr-4 pl-9 outline-none focus:ring-2 focus:ring-indigo-500 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100'
            />
          </div>

          {/* Contact List */}
          <div className='flex-1 space-y-1 overflow-y-auto rounded-lg border border-zinc-200 bg-zinc-50 p-2 dark:border-zinc-700 dark:bg-zinc-800/50'>
            {showManualOption && (
              <button
                onClick={() => setSelectedPubkey(search)}
                className={`flex w-full items-center gap-3 rounded-lg p-3 text-left transition-colors ${
                  selectedPubkey === search
                    ? 'border border-indigo-200 bg-indigo-50 dark:border-indigo-800 dark:bg-indigo-900/30'
                    : 'border border-dashed border-transparent border-zinc-300 hover:bg-white dark:border-zinc-600 dark:hover:bg-zinc-700/50'
                }`}
              >
                <div className='flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full bg-indigo-100 dark:bg-indigo-900/50'>
                  <User className='h-4 w-4 text-indigo-600 dark:text-indigo-300' />
                </div>
                <div className='min-w-0 flex-1'>
                  <div className='truncate font-medium text-zinc-900 dark:text-zinc-100'>
                    Use entered Pubkey
                  </div>
                  <div className='truncate text-xs text-zinc-500'>{search}</div>
                </div>
              </button>
            )}

            {loading ? (
              <div className='p-4 text-center text-zinc-500'>
                Loading contacts...
              </div>
            ) : filteredContacts.length === 0 ? (
              <div className='p-4 text-center text-zinc-500'>
                No contacts found
              </div>
            ) : (
              filteredContacts.map((contact) => {
                const profile = profiles[contact.pubkey];
                const name =
                  profile?.display_name ||
                  profile?.name ||
                  contact.alias ||
                  'Unknown';

                return (
                  <button
                    key={contact.pubkey}
                    onClick={() => setSelectedPubkey(contact.pubkey)}
                    className={`flex w-full items-center gap-3 rounded-lg p-3 text-left transition-colors ${
                      selectedPubkey === contact.pubkey
                        ? 'border border-indigo-200 bg-indigo-50 dark:border-indigo-800 dark:bg-indigo-900/30'
                        : 'border border-transparent hover:bg-white dark:hover:bg-zinc-700/50'
                    }`}
                  >
                    <div className='flex h-8 w-8 flex-shrink-0 items-center justify-center overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-600'>
                      {profile?.picture ? (
                        <img
                          src={profile.picture}
                          alt={name}
                          className='h-full w-full object-cover'
                          onError={(e) => {
                            (e.target as HTMLImageElement).src = '';
                            (e.target as HTMLImageElement).style.display =
                              'none';
                          }}
                        />
                      ) : null}
                      {(!profile?.picture ||
                        (profile?.picture &&
                          profiles[contact.pubkey]?.picture === '')) && (
                        <User className='h-4 w-4 text-zinc-500 dark:text-zinc-300' />
                      )}
                    </div>
                    <div className='min-w-0 flex-1'>
                      <div className='truncate font-medium text-zinc-900 dark:text-zinc-100'>
                        {name}
                      </div>
                      <div className='truncate text-xs text-zinc-500'>
                        {contact.pubkey}
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>

          {/* Message Preview */}
          <div>
            <label className='mb-1 block text-xs font-medium text-zinc-500'>
              Message
            </label>
            <textarea
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              className='h-24 w-full resize-none rounded-lg border border-zinc-200 p-2 text-sm outline-none focus:border-indigo-500 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100'
            />
          </div>

          {error && (
            <div className='rounded-lg bg-red-50 p-2 text-sm text-red-600 dark:bg-red-900/20 dark:text-red-400'>
              {error}
            </div>
          )}
        </div>

        <div className='flex justify-end gap-3 border-t border-zinc-200 p-4 dark:border-zinc-800'>
          <button
            onClick={onClose}
            className='rounded-lg px-4 py-2 text-sm font-medium text-zinc-600 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-zinc-800'
          >
            Cancel
          </button>
          <button
            onClick={handleSend}
            disabled={!selectedPubkey || sending}
            className='flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50'
          >
            <Send className='h-4 w-4' />
            {sending ? 'Sending...' : 'Send'}
          </button>
        </div>
      </div>
    </div>
  );
}
