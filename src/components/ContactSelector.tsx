import { useState, useEffect, useMemo } from 'react';
import { useQuery, useIsFetching } from '@tanstack/react-query';
import { Search, User, Check, Loader2 } from 'lucide-react';
import { nostrApi, Contact, UserProfile } from '@/lib/api';
import { useAppStore } from '@/lib/store';
import { cn, formatPubkey } from '@/lib/utils';

interface ContactSelectorProps {
  onSelect: (pubkeys: string[]) => void;
  selectedPubkeys: string[];
  multiple?: boolean;
  pubkeyFilter?: string[];
  disabled?: boolean;
}

export default function ContactSelector({
  onSelect,
  selectedPubkeys,
  multiple = false,
  disabled,
}: ContactSelectorProps) {
  const { activePubkey, accounts } = useAppStore();
  const activeAccount = activePubkey ? accounts[activePubkey] : null;
  const pubkey = activePubkey;
  const relays = useMemo(() => activeAccount?.relays || [], [activeAccount]);
  const publicContactPubkeys = useMemo(
    () => activeAccount?.publicContactPubkeys || [],
    [activeAccount]
  );
  const privateContactPubkeys = useMemo(
    () => activeAccount?.privateContactPubkeys || [],
    [activeAccount]
  );
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [profiles, setProfiles] = useState<Record<string, UserProfile>>({});
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState('');

  const isFetchingEvents = useIsFetching({ queryKey: ['events'] });

  const { data: followListProfilesQuery } = useQuery({
    queryKey: ['profiles', [...publicContactPubkeys, ...privateContactPubkeys]],
    queryFn: async () => {
      const pks = Array.from(
        new Set([...publicContactPubkeys, ...privateContactPubkeys])
      );
      if (pks.length === 0) return {};
      const fetchedProfiles = await nostrApi.fetchProfiles(pks, relays);
      const profileMap: Record<string, UserProfile> = {};
      fetchedProfiles.forEach((p) => {
        profileMap[p.pubkey] = p;
      });
      return profileMap;
    },
    enabled:
      publicContactPubkeys.length > 0 || privateContactPubkeys.length > 0,
  });

  const followListProfiles = useMemo(
    () => followListProfilesQuery || {},
    [followListProfilesQuery]
  );

  useEffect(() => {
    if (pubkey && relays.length > 0) {
      const fetchFollowedContacts = async () => {
        setLoading(true);

        // Combine public and private follow lists from the store
        const followedPubkeys = Array.from(
          new Set([...publicContactPubkeys, ...privateContactPubkeys])
        );

        // Map them to Contact objects using profiles from the store/cache
        // Normalize pubkeys to hex (store may contain npubs)
        const initialContacts: Contact[] = await Promise.all(
          followedPubkeys.map(async (pk) => {
            const hex = pk.startsWith('npub')
              ? await nostrApi.parsePubkey(pk)
              : pk;
            const profile = followListProfiles[pk] || followListProfiles[hex];
            return {
              pubkey: hex,
              npub: pk.startsWith('npub') ? pk : profile?.npub,
              alias: profile?.display_name || profile?.name || null,
            };
          })
        );

        // Ensure all selected pubkeys are in the list for display
        const contactPubkeysSet = new Set(initialContacts.map((c) => c.pubkey));
        const additionalContacts: Contact[] = [];

        const pksToFetchExtra: string[] = [];
        for (const spk of selectedPubkeys) {
          if (!contactPubkeysSet.has(spk) && spk !== pubkey) {
            additionalContacts.push({ pubkey: spk, alias: null });
            contactPubkeysSet.add(spk);
            pksToFetchExtra.push(spk);
          }
        }

        if (pksToFetchExtra.length > 0) {
          try {
            const extraProfiles = await nostrApi.fetchProfiles(
              pksToFetchExtra,
              relays
            );
            setProfiles((prev) => {
              const newProfiles = { ...prev };
              let changed = false;
              extraProfiles.forEach((p) => {
                if (
                  newProfiles[p.pubkey]?.picture !== p.picture ||
                  newProfiles[p.pubkey]?.name !== p.name
                ) {
                  newProfiles[p.pubkey] = p;
                  changed = true;
                }
              });
              return changed ? newProfiles : prev;
            });
          } catch {
            console.error('Failed to fetch extra profiles');
          }
        }

        const allContacts = [...initialContacts, ...additionalContacts];
        setContacts((prev) => {
          const isSame =
            prev.length === allContacts.length &&
            prev.every((c, i) => c.pubkey === allContacts[i].pubkey);
          return isSame ? prev : allContacts;
        });
        setLoading(false);
      };
      fetchFollowedContacts();
    }
  }, [
    pubkey,
    relays,
    selectedPubkeys,
    publicContactPubkeys,
    privateContactPubkeys,
    followListProfiles,
  ]);

  const toggleSelection = (pk: string) => {
    if (multiple) {
      if (selectedPubkeys.includes(pk)) {
        onSelect(selectedPubkeys.filter((k) => k !== pk));
      } else {
        onSelect([...selectedPubkeys, pk]);
      }
    } else {
      onSelect([pk]);
    }
  };

  const filteredContacts = contacts.filter((c) => {
    const profile = profiles[c.pubkey] || followListProfiles[c.pubkey];
    const term = search.toLowerCase();

    // If no search, show everything that passed the pubkeyFilter
    if (!search) return true;

    // Search logic
    return (
      (c.alias && c.alias.toLowerCase().includes(term)) ||
      (profile?.name && profile.name.toLowerCase().includes(term)) ||
      (profile?.display_name &&
        profile.display_name.toLowerCase().includes(term)) ||
      c.pubkey.toLowerCase().includes(term) ||
      (profile?.npub && profile.npub.toLowerCase().includes(term))
    );
  });

  const isNpubOrHex = (s: string) => {
    // Basic heuristic
    const lower = s.toLowerCase();
    if (lower.startsWith('npub1') && s.length > 50) return true;
    if (/^[0-9a-f]{64}$/.test(lower)) return true;
    return false;
  };

  const showManualOption = search && isNpubOrHex(search);

  const handleManualEntry = async () => {
    if (!search) return;
    const hex = search.startsWith('npub')
      ? await nostrApi.parsePubkey(search)
      : search;
    toggleSelection(hex);
    // Add to local contact list implicitly for UI consistency if not exists
    if (!contacts.some((c) => c.pubkey === hex)) {
      const newContact: Contact = { pubkey: hex, alias: null };
      setContacts((prev) => [...prev, newContact]);
      // Fetch profile in detached way
      const fetchDetachedProfiles = async () => {
        const fetchedProfiles = await nostrApi.fetchProfiles([hex], relays);
        if (fetchedProfiles.length > 0) {
          setProfiles((prev) => ({ ...prev, [hex]: fetchedProfiles[0] }));
        }
      };
      fetchDetachedProfiles();
    }
  };

  return (
    <div className='flex flex-col gap-2'>
      <div
        className={cn('relative', disabled && 'pointer-events-none opacity-50')}
      >
        <Search className='absolute top-2.5 left-3 h-4 w-4 text-zinc-400' />
        <input
          type='text'
          placeholder='Search contacts or enter npub...'
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          disabled={disabled}
          className='w-full rounded-lg border border-zinc-200 py-2 pr-4 pl-9 outline-none focus:ring-2 focus:ring-indigo-500 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100'
        />
      </div>

      <div
        className={cn(
          'max-h-[120px] overflow-y-auto rounded-lg border border-zinc-200 bg-zinc-50 p-2 dark:border-zinc-700 dark:bg-zinc-800/50',
          disabled && 'pointer-events-none opacity-50'
        )}
      >
        {showManualOption && (
          <button
            onClick={handleManualEntry}
            type='button'
            className={cn(
              'mb-2 flex w-full items-center gap-3 rounded-lg p-3 text-left transition-colors',
              selectedPubkeys.includes(search) ||
                (search.length === 64 && selectedPubkeys.includes(search))
                ? 'border border-indigo-200 bg-indigo-50 dark:border-indigo-800 dark:bg-indigo-900/30'
                : 'border border-dashed border-transparent border-zinc-300 hover:bg-white dark:border-zinc-600 dark:hover:bg-zinc-700/50'
            )}
          >
            <div className='flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full bg-indigo-100 dark:bg-indigo-900/50'>
              <User className='h-4 w-4 text-indigo-600 dark:text-indigo-300' />
            </div>
            <div className='min-w-0 flex-1'>
              <div className='truncate font-medium text-zinc-900 dark:text-zinc-100'>
                Use entered Pubkey
              </div>
              <div className='truncate text-xs text-zinc-500'>
                {search.length > 20 ? formatPubkey(search) : search}
              </div>
            </div>
            {selectedPubkeys.includes(search) && (
              <Check className='h-4 w-4 text-indigo-600' />
            )}
          </button>
        )}

        {loading && (
          <div className='p-4 text-center text-zinc-500'>
            Loading contacts...
          </div>
        )}

        {!loading && filteredContacts.length === 0 && (
          <div className='p-4 text-center text-xs text-zinc-500'>
            No followed calendars found
          </div>
        )}

        {filteredContacts
          .filter((c) => c.pubkey !== pubkey)
          .map((contact) => {
            const profile =
              profiles[contact.pubkey] || followListProfiles[contact.pubkey];
            const name =
              profile?.display_name ||
              profile?.name ||
              contact.alias ||
              formatPubkey(contact.npub || contact.pubkey);

            const isSelected = selectedPubkeys.includes(contact.pubkey);
            const showPubkey =
              profile?.display_name || profile?.name || contact.alias;
            const isLoadingEvents = isSelected && isFetchingEvents > 0;

            return (
              <button
                key={contact.pubkey}
                onClick={() => toggleSelection(contact.pubkey)}
                type='button'
                className={cn(
                  'mb-1 flex w-full items-center gap-3 rounded-lg p-2 text-left transition-colors',
                  isSelected
                    ? 'border border-indigo-200 bg-indigo-50 dark:border-indigo-800 dark:bg-indigo-900/30'
                    : 'border border-transparent hover:bg-white dark:hover:bg-zinc-700/50'
                )}
              >
                <div className='flex h-8 w-8 flex-shrink-0 items-center justify-center overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-600'>
                  {profile?.picture ? (
                    <img
                      src={profile.picture}
                      alt={name}
                      className='h-full w-full object-cover'
                      onError={(e) => {
                        (e.target as HTMLImageElement).src = '';
                        (e.target as HTMLImageElement).style.display = 'none';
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
                  {showPubkey && (
                    <div className='truncate text-xs text-zinc-500'>
                      {formatPubkey(contact.npub || contact.pubkey)}
                    </div>
                  )}
                </div>
                {isLoadingEvents ? (
                  <Loader2 className='h-4 w-4 animate-spin text-indigo-600' />
                ) : (
                  isSelected && <Check className='h-4 w-4 text-indigo-600' />
                )}
              </button>
            );
          })}
      </div>
    </div>
  );
}
