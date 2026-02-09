import { useAppStore } from '@/lib/store';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { nostrApi } from '@/lib/api';
import { User, LogOut, Plus, CheckCircle2 } from 'lucide-react';
import { useNavigate } from 'react-router-dom';

export default function AccountSwitcher() {
  const { accounts, activePubkey, switchAccount, removeAccount, getAllRelays } =
    useAppStore();
  const queryClient = useQueryClient();
  const navigate = useNavigate();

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
  };

  const handleLogout = (pubkey: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (confirm('Are you sure you want to remove this account?')) {
      removeAccount(pubkey);
      queryClient.clear();
    }
  };

  const handleAddAccount = () => {
    // Navigate to settings which now defaults to "Connect Identity" if we force it
    // Or we could have a dedicated login route.
    // For now, let's use the logout-state logic in Settings.
    navigate('/settings');
  };

  return (
    <div className='space-y-3 p-4'>
      <div className='mb-2 flex items-center justify-between'>
        <h3 className='text-xs font-bold tracking-widest text-zinc-400 uppercase'>
          Accounts
        </h3>
        <button
          onClick={handleAddAccount}
          className='rounded-lg p-1 text-zinc-500 transition-colors hover:bg-zinc-100 dark:hover:bg-zinc-800'
        >
          <Plus size={18} />
        </button>
      </div>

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
                onClick={(e) => handleLogout(acc.pubkey!, e)}
                className='rounded-xl p-2 text-zinc-400 opacity-0 transition-all group-hover:opacity-100 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-900/20'
              >
                <LogOut size={16} />
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}
