import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { RefreshCw, Calendar as CalendarIcon } from 'lucide-react';
import { useAppStore } from '@/lib/store';
import { nostrApi } from '@/lib/api';

interface LoginFormProps {
  title?: string;
  description?: string;
  onSuccess?: () => void;
}

export default function LoginForm({
  title = 'Welcome Back',
  description = 'Connect your identity to continue.',
  onSuccess,
}: LoginFormProps) {
  const [inputNsec, setInputNsec] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const { addAccount } = useAppStore();
  const queryClient = useQueryClient();

  const verifyAndConnect = async (keyToVerify: string) => {
    setLoading(true);
    setError('');
    try {
      let currentClientNsec = undefined;
      if (keyToVerify.trim().startsWith('bunker://')) {
        currentClientNsec = await nostrApi.generateNsec();
      }
      const verifiedPubkey = await nostrApi.verifyNsec(
        keyToVerify.trim(),
        currentClientNsec
      );
      addAccount(
        keyToVerify.trim(),
        verifiedPubkey,
        currentClientNsec || undefined
      );
      queryClient.clear();
      onSuccess?.();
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

  return (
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
            Private Key or Bunker{' '}
            <span className='ml-1 rounded bg-amber-100 px-1 py-0.5 text-[9px] font-bold tracking-widest text-amber-600 normal-case dark:bg-amber-900/30 dark:text-amber-400'>
              beta
            </span>
          </label>
          <input
            type='password'
            value={inputNsec}
            onChange={(e) => setInputNsec(e.target.value)}
            className='w-full rounded-xl border border-zinc-200 bg-zinc-50 px-4 py-3 text-sm focus:ring-2 focus:ring-indigo-500 dark:border-zinc-700 dark:bg-zinc-900'
            placeholder='nsec1... or bunker://... (beta)'
          />
        </div>
        <button
          onClick={() => verifyAndConnect(inputNsec)}
          disabled={loading || !inputNsec.trim()}
          className='flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 py-3.5 font-bold text-white shadow-lg shadow-indigo-500/20 transition-all hover:bg-indigo-500 hover:text-white active:scale-[0.98] disabled:opacity-50'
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
}
