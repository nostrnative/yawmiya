import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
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
  Bell,
  Palette,
  ChevronLeft,
  Mail,
  Plus,
  X,
  Users,
} from 'lucide-react';

import { SettingItem } from './settings/shared';
import AccountSwitcher from './accounts/AccountSwitcher';

export default function Settings() {
  const {
    activePubkey: pubkey,
    accounts,
    addAccount,
    getAllRelays,
  } = useAppStore();
  const nsec = pubkey ? accounts[pubkey]?.nsec : null;

  const navigate = useNavigate();
  const [inputNsec, setInputNsec] = useState(''); // Clear by default for adding new
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [showAddAccount, setShowAddAccount] = useState(false);
  const [showAccountModal, setShowAccountModal] = useState(false);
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

  const verifyAndConnect = async (keyToVerify: string) => {
    setLoading(true);
    setError('');
    try {
      let currentClientNsec = undefined;
      if (keyToVerify.trim().startsWith('bunker://')) {
        currentClientNsec = await nostrApi.generateNsec();
      }
      const verifiedPubkey = await nostrApi.verifyNsec(keyToVerify.trim());
      addAccount(
        keyToVerify.trim(),
        verifiedPubkey,
        currentClientNsec || undefined
      );
      queryClient.clear(); // Complete clear to prevent data leak
      navigate('/');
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
    } catch {
      setError('Failed to generate keys');
      setLoading(false);
    }
  };

  const renderLoginForm = (
    title = 'Welcome Back',
    description = 'Connect your identity to continue.'
  ) => (
    <div className='rounded-3xl border border-zinc-200 bg-white p-8 shadow-2xl dark:border-zinc-800 dark:bg-zinc-950'>
      <div className='mb-8 text-center'>
        <div className='mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-indigo-600 text-white shadow-lg shadow-indigo-500/40'>
          <CalendarIcon size={32} />
        </div>
        <h2 className='text-2xl font-bold text-zinc-900 dark:text-zinc-50'>
          {title}
        </h2>
        <p className='mt-1 text-sm text-zinc-500'>{description}</p>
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
  );

  if (!nsec) {
    return (
      <div className='mx-auto max-w-md px-4 py-20'>{renderLoginForm()}</div>
    );
  }

  return (
    <div className='h-full overflow-y-auto'>
      {showAddAccount && (
        <div className='fixed inset-0 z-[70] flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm'>
          <div className='relative w-full max-w-md'>
            <button
              onClick={() => setShowAddAccount(false)}
              className='absolute right-0 rounded-full p-2 transition-colors'
            >
              <X size={24} />
            </button>
            {renderLoginForm(
              'Add Account',
              'Connect a different Nostr identity.'
            )}
          </div>
        </div>
      )}

      {showAccountModal && (
        <div
          className='fixed inset-0 z-[60] flex items-end justify-center bg-black/50 backdrop-blur-sm sm:items-center'
          onClick={() => setShowAccountModal(false)}
        >
          <div
            className='flex max-h-[85vh] w-full flex-col rounded-t-3xl border border-zinc-200 bg-white p-6 pb-12 shadow-2xl sm:max-w-md sm:rounded-3xl sm:pb-6 dark:border-zinc-800 dark:bg-zinc-950'
            onClick={(e) => e.stopPropagation()}
          >
            <div className='mb-6 flex items-center justify-between'>
              <div>
                <h3 className='text-xl font-bold text-zinc-900 dark:text-zinc-50'>
                  Switch Account
                </h3>
                <p className='text-xs text-zinc-500'>
                  Manage your connected identities
                </p>
              </div>
              <button
                onClick={() => setShowAccountModal(false)}
                className='rounded-full p-2 hover:bg-zinc-100 dark:hover:bg-zinc-800'
              >
                <X className='h-5 w-5' />
              </button>
            </div>

            <div className='flex-1 overflow-y-auto'>
              <AccountSwitcher onSelect={() => setShowAccountModal(false)} />

              <button
                onClick={() => {
                  setShowAccountModal(false);
                  setShowAddAccount(true);
                  setInputNsec('');
                }}
                className='mt-4 flex w-full items-center justify-center gap-2 rounded-2xl border border-zinc-100 bg-zinc-50 py-4 text-sm font-bold text-zinc-900 transition-all hover:bg-zinc-100 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-50 dark:hover:bg-zinc-800'
              >
                <Plus size={18} />
                Add New Account
              </button>
            </div>
          </div>
        </div>
      )}

      <div className='sticky top-0 z-20 bg-zinc-50 pt-[env(safe-area-inset-top)] dark:bg-zinc-900'>
        <div className='mx-auto max-w-3xl px-4 py-4'>
          <div className='flex items-center gap-4'>
            <button
              onClick={() => navigate('/')}
              className='rounded-full p-2 transition-colors hover:bg-zinc-100 dark:hover:bg-zinc-800'
            >
              <ChevronLeft className='h-6 w-6' />
            </button>
            <h2 className='text-2xl font-bold text-zinc-900 dark:text-zinc-50'>
              Settings
            </h2>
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
              onClick={() => setShowAccountModal(true)}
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
              label='Notifications'
              description='Control reminders and live updates.'
              icon={Bell}
              onClick={() => navigate('/settings/notifications')}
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
              label='Email Integration'
              description='SMTP, LLM Agents and Paid Services.'
              icon={Mail}
              onClick={() => navigate('/settings/email')}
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
