import { useState } from 'react';
import { useAppStore } from '@/lib/store';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { nostrApi, UserProfile } from '@/lib/api';
import { isRemoteSigner } from '@/lib/signer';
import { clearDecryptCache } from '@/hooks/events/decrypt-private';
import { User, Trash2, CheckCircle2, Plus, X } from 'lucide-react';
import { SettingPage } from './shared';
import ConfirmationModal from '../shared/ConfirmationModal';
import LoginForm from '../accounts/LoginForm';

interface AccountSettingsProps {
  onBack: () => void;
}

export function AccountSettings({ onBack }: AccountSettingsProps) {
  const { accounts, activePubkey, switchAccount, removeAccount, getAllRelays } =
    useAppStore();
  const queryClient = useQueryClient();
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [showAddAccount, setShowAddAccount] = useState(false);

  const accountList = Object.values(accounts);

  const { data: profiles } = useQuery({
    queryKey: ['accountProfiles', Object.keys(accounts)],
    queryFn: async () => {
      const pks = Object.keys(accounts);
      if (pks.length === 0) return {};
      const fetched = await nostrApi.fetchProfiles(pks, getAllRelays());
      const map: Record<string, UserProfile> = {};
      fetched.forEach((p) => {
        map[p.pubkey] = p;
      });
      return map;
    },
    enabled: Object.keys(accounts).length > 0,
  });

  const handleSwitch = (pubkey: string) => {
    switchAccount(pubkey);
    queryClient.clear();
  };

  const handleConfirmDelete = () => {
    if (confirmDelete) {
      const removed = accounts[confirmDelete];
      if (removed?.nsec && isRemoteSigner(removed.nsec)) {
        // Best effort: drop the cached NIP-46 session for this signer.
        nostrApi
          .bunkerDisconnect(removed.nsec, removed.clientNsec ?? undefined)
          .catch(() => undefined);
      }
      clearDecryptCache(confirmDelete);
      removeAccount(confirmDelete);
      queryClient.clear();
      setConfirmDelete(null);
    }
  };

  return (
    <>
      <ConfirmationModal
        isOpen={!!confirmDelete}
        title='Remove Account?'
        description='This will remove the identity and its local cache. You can always re-add it using your private key.'
        confirmLabel='Remove'
        onConfirm={handleConfirmDelete}
        onCancel={() => setConfirmDelete(null)}
      />

      {showAddAccount && (
        <div className='fixed inset-0 z-[70] flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm'>
          <div className='relative w-full max-w-md'>
            <button
              onClick={() => setShowAddAccount(false)}
              className='absolute top-3 right-3 z-10 rounded-full p-2.5 text-zinc-400 transition-colors hover:bg-zinc-100 hover:text-zinc-600 dark:hover:bg-zinc-800 dark:hover:text-zinc-200'
            >
              <X size={20} />
            </button>
            <LoginForm
              title='Add Account'
              description='Connect a different Nostr identity.'
              onSuccess={() => setShowAddAccount(false)}
            />
          </div>
        </div>
      )}

      <SettingPage
        title='Accounts'
        description='Manage your connected identities'
        onBack={onBack}
        headerActions={
          <button
            onClick={() => setShowAddAccount(true)}
            className='rounded-full p-2 transition-colors hover:bg-zinc-100 dark:hover:bg-zinc-800'
          >
            <Plus className='h-5 w-5 text-zinc-600 dark:text-zinc-400' />
          </button>
        }
      >
        <div className='space-y-2 py-4'>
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

          <button
            onClick={() => setShowAddAccount(true)}
            className='mt-4 flex w-full items-center justify-center gap-2 rounded-2xl border border-zinc-100 bg-zinc-50 py-4 text-sm font-bold text-zinc-900 transition-all hover:bg-zinc-100 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-50 dark:hover:bg-zinc-800'
          >
            <Plus size={18} />
            Add New Account
          </button>
        </div>
      </SettingPage>
    </>
  );
}
