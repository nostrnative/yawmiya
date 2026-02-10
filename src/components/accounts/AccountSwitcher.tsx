import { useAppStore } from '@/lib/store';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { nostrApi } from '@/lib/api';
import { User, Trash2, CheckCircle2, AlertTriangle } from 'lucide-react';
import { useState } from 'react';

interface AccountSwitcherProps {
  onSelect?: () => void;
}

export default function AccountSwitcher({ onSelect }: AccountSwitcherProps) {
  const { accounts, activePubkey, switchAccount, removeAccount, getAllRelays } =
    useAppStore();
  const queryClient = useQueryClient();
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);

  const accountList = Object.values(accounts);

  const { data: profiles } = useQuery({
    queryKey: ['accountProfiles', Object.keys(accounts)],
    queryFn: async () => {
      const pks = Object.keys(accounts);
      if (pks.length === 0) return {};
      const fetched = await nostrApi.fetchProfiles(pks, getAllRelays());
      const map: Record<string, any> = {};
      fetched.forEach((p) => {
        map[p.pubkey] = p;
      });
      return map;
    },
    enabled: Object.keys(accounts).length > 0,
  });

  const handleSwitch = (pubkey: string) => {
    switchAccount(pubkey);
    queryClient.clear(); // Ensure total isolation
    onSelect?.();
  };

  const handleConfirmDelete = () => {
    if (confirmDelete) {
      removeAccount(confirmDelete);
      queryClient.clear();
      setConfirmDelete(null);
    }
  };

  return (
    <div className='space-y-3 p-4'>
      {confirmDelete && (
        <div className='fixed inset-0 z-[100] flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm'>
          <div className='w-full max-w-sm rounded-3xl border border-zinc-200 bg-white p-6 shadow-2xl dark:border-zinc-800 dark:bg-zinc-950'>
            <div className='mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-red-50 text-red-600 dark:bg-red-900/20'>
              <AlertTriangle size={24} />
            </div>
            <h3 className='text-lg font-bold text-zinc-900 dark:text-zinc-50'>
              Remove Account?
            </h3>
            <p className='mt-2 text-sm text-zinc-500'>
              This will remove the identity and its local cache. You can always
              re-add it using your private key.
            </p>
            <div className='mt-6 flex gap-3'>
              <button
                onClick={() => setConfirmDelete(null)}
                className='flex-1 rounded-xl border border-zinc-100 bg-zinc-50 py-3 text-sm font-bold text-zinc-900 transition-all hover:bg-zinc-100 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-50 dark:hover:bg-zinc-800'
              >
                Cancel
              </button>
              <button
                onClick={handleConfirmDelete}
                className='flex-1 rounded-xl bg-red-600 py-3 text-sm font-bold text-white shadow-lg shadow-red-500/20 transition-all hover:bg-red-700'
              >
                Remove
              </button>
            </div>
          </div>
        </div>
      )}

      <h3 className='text-xs font-bold tracking-widest text-zinc-400 uppercase'>
        Accounts
      </h3>

      <div className='space-y-2'>
        {accountList.map((acc) => {
          const profile = profiles?.[acc.pubkey || ''];
          const isActive = acc.pubkey === activePubkey;

          return (
            <div
              key={acc.pubkey}
              onClick={() => handleSwitch(acc.pubkey!)}
              className={`group flex cursor-pointer items-center gap-3 rounded-2xl border p-3 transition-all ${
                isActive
                  ? 'border-indigo-100 bg-indigo-50 dark:border-indigo-500/20 dark:bg-indigo-500/10'
                  : 'border-zinc-100 bg-white hover:border-zinc-200 dark:border-zinc-800 dark:bg-zinc-900 dark:hover:border-zinc-700'
              }`}
            >
              <div className='relative h-10 w-10 shrink-0'>
                {profile?.picture ? (
                  <img
                    src={profile.picture}
                    alt=''
                    className='h-full w-full rounded-xl object-cover'
                  />
                ) : (
                  <div className='flex h-full w-full items-center justify-center rounded-xl bg-zinc-100 dark:bg-zinc-800'>
                    <User size={20} className='text-zinc-400' />
                  </div>
                )}
                {isActive && (
                  <div className='absolute -right-1 -bottom-1 rounded-full bg-white p-0.5 dark:bg-zinc-950'>
                    <CheckCircle2 size={14} className='text-indigo-600' />
                  </div>
                )}
              </div>

              <div className='min-w-0 flex-1'>
                <div className='truncate text-sm font-bold dark:text-zinc-200'>
                  {profile?.display_name || profile?.name || 'Anon'}
                </div>
                <div className='truncate font-mono text-[10px] text-zinc-500'>
                  {acc.pubkey?.slice(0, 12)}...
                </div>
              </div>

              <button
                onClick={(e) => {
                  e.stopPropagation();
                  setConfirmDelete(acc.pubkey!);
                }}
                className='rounded-xl p-2 text-zinc-400 transition-all hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-900/20'
              >
                <Trash2 size={16} />
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}
