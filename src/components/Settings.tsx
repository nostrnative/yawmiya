import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { useAppStore } from '@/lib/store';
import { nostrApi } from '@/lib/api';
import { formatPubkey } from '@/lib/utils';
import {
  RefreshCw,
  User,
  Calendar as CalendarIcon,
  Shield,
  Copy,
  Check,
  Palette,
  ChevronLeft,
  Mail,
  Users,
  Database,
  Zap,
  Lock,
} from 'lucide-react';

import { SettingItem } from './settings/shared';
import { useGroupInvites } from '@/hooks/useGroups';
import ZapButton from './ZapButton';
import LoginForm from './accounts/LoginForm';

export default function Settings() {
  const { activePubkey: pubkey, accounts, getAllRelays } = useAppStore();
  const nsec = pubkey ? accounts[pubkey]?.nsec : null;

  const navigate = useNavigate();
  const groupInvites = useGroupInvites();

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
      } catch {
        return '';
      }
    },
    enabled: !!pubkey,
    staleTime: Infinity,
    gcTime: Infinity,
  });

  const { data: version } = useQuery({
    queryKey: ['appVersion'],
    queryFn: () => nostrApi.getAppVersion(),
    staleTime: Infinity,
  });

  const [copiedNpub, setCopiedNpub] = useState(false);

  const handleCopyNpub = async () => {
    if (userNpub) {
      await navigator.clipboard.writeText(userNpub);
      setCopiedNpub(true);
      setTimeout(() => setCopiedNpub(false), 2000);
    }
  };

  if (!nsec) {
    return (
      <div className='mx-auto max-w-md px-4 py-20'>
        <LoginForm onSuccess={() => navigate('/')} />
      </div>
    );
  }

  return (
    <div className='h-full overflow-y-auto'>
      <div className='sticky top-0 z-20 bg-zinc-50 dark:bg-zinc-900'>
        <div className='mx-auto max-w-3xl px-4'>
          <div className='flex items-center gap-4 py-4'>
            <button
              onClick={() => navigate('/')}
              className='rounded-full p-2 transition-colors hover:bg-zinc-100 dark:hover:bg-zinc-800'
            >
              <ChevronLeft className='h-6 w-6' />
            </button>
            <h2 className='text-2xl font-bold text-zinc-900 dark:text-zinc-50'>
              Settings
            </h2>
            <div className='ml-auto'>
              <ZapButton />
            </div>
          </div>
        </div>
      </div>

      <div className='mx-auto max-w-3xl'>
        <div className='relative z-0'>
          <div className='mb-12 flex flex-col items-center px-4 pt-4 text-center'>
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

          <div className='space-y-2 px-4'>
            <SettingItem
              label='Switch Account'
              description={`Logged in as ${userProfile?.display_name || userProfile?.name || 'Anon'}`}
              icon={Users}
              onClick={() => navigate('/settings/accounts')}
            />
            <SettingItem
              label='Identity & Keys'
              description='Keep your private keys confidential and safe.'
              icon={Shield}
              onClick={() => navigate('/settings/identity')}
            />
            <SettingItem
              label='Appearance'
              description='Customize your visual experience.'
              icon={Palette}
              onClick={() => navigate('/settings/appearance')}
            />
            <SettingItem
              label='Sync & Data'
              description='Relay and database synchronization.'
              icon={RefreshCw}
              onClick={() => navigate('/settings/sync')}
            />
            <SettingItem
              label='Calendars'
              description='Manage your calendar collections.'
              icon={CalendarIcon}
              onClick={() => navigate('/settings/calendars')}
            />
            <SettingItem
              label='Private Calendars'
              description={
                groupInvites.length > 0
                  ? `${groupInvites.length} pending invite${groupInvites.length === 1 ? '' : 's'}`
                  : 'Encrypted calendars you can share.'
              }
              icon={Lock}
              onClick={() => navigate('/settings/private-calendars')}
            >
              {groupInvites.length > 0 && (
                <span
                  aria-label={`${groupInvites.length} pending invites`}
                  className='rounded-full bg-indigo-600 px-2 py-0.5 text-[10px] font-black text-white'
                >
                  {groupInvites.length}
                </span>
              )}
            </SettingItem>
            <SettingItem
              label='Follow Lists'
              description="Subscribe to others' calendars."
              icon={User}
              onClick={() => navigate('/settings/contacts')}
            />
            <SettingItem
              label='Privacy & Safety'
              description='Control your visibility and filtering.'
              icon={Shield}
              onClick={() => navigate('/settings/privacy')}
            />
            <SettingItem
              label='Zap & Lightning'
              description='Creator lightning address for NIP-57 zaps.'
              icon={Zap}
              onClick={() => navigate('/settings/zap')}
            />
            <SettingItem
              label='Email Integration'
              description='SMTP, LLM Agents and Paid Services.'
              icon={Mail}
              onClick={() => navigate('/settings/email')}
            />
            <SettingItem
              label='Data Migration'
              description='NIP-52 Compliance (D tags)'
              icon={Database}
              onClick={() => navigate('/settings/migration')}
            />
          </div>

          <div className='mt-12 pb-10 text-center'>
            <p className='animate-shimmer inline-block bg-gradient-to-r from-zinc-500 via-zinc-300 to-zinc-500 bg-[length:200%_auto] bg-clip-text text-[10px] font-black tracking-[0.3em] text-transparent uppercase drop-shadow-[0_0_1px_rgba(0,0,0,0.1)] dark:from-zinc-400 dark:via-zinc-200 dark:to-zinc-400 dark:drop-shadow-[0_0_1px_rgba(255,255,255,0.3)]'>
              Yawmiya {version ? `v${version}` : '...'}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
