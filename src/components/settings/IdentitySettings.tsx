import { useState } from 'react';
import { SettingPage } from './shared';
import { Check, Copy, Eye, EyeOff } from 'lucide-react';

interface IdentitySettingsProps {
  userNpub?: string;
  nsec: string | null;
  onBack: () => void;
  description?: string;
}

export function IdentitySettings({
  userNpub,
  nsec,
  onBack,
  description,
}: IdentitySettingsProps) {
  const [showNsec, setShowNsec] = useState(false);
  const [copiedNpub, setCopiedNpub] = useState(false);
  const [copiedNsec, setCopiedNsec] = useState(false);

  const handleCopyNpub = async () => {
    if (userNpub) {
      await navigator.clipboard.writeText(userNpub);
      setCopiedNpub(true);
      setTimeout(() => setCopiedNpub(false), 2000);
    }
  };

  const handleCopyNsec = async () => {
    if (nsec) {
      await navigator.clipboard.writeText(nsec);
      setCopiedNsec(true);
      setTimeout(() => setCopiedNsec(false), 2000);
    }
  };

  return (
    <SettingPage
      title='Identity & Keys'
      description={description}
      onBack={onBack}
    >
      <div className='py-6'>
        <label className='block text-xs font-bold tracking-widest text-zinc-400 uppercase'>
          Public Key (npub)
        </label>
        <div className='mt-2 flex shadow-sm'>
          <input
            type='text'
            readOnly
            value={userNpub || ''}
            className='block w-full flex-1 rounded-l-lg border-0 bg-white px-3 py-2.5 font-mono text-sm ring-1 ring-zinc-300 ring-inset focus:ring-2 focus:ring-indigo-600 focus:ring-inset dark:bg-zinc-950 dark:text-zinc-100 dark:ring-zinc-800'
          />
          <button
            onClick={handleCopyNpub}
            className='relative -ml-px inline-flex items-center gap-x-1.5 rounded-r-lg bg-white px-4 py-2 text-sm font-semibold text-zinc-900 ring-1 ring-zinc-300 ring-inset hover:bg-zinc-50 dark:bg-zinc-950 dark:text-zinc-200 dark:ring-zinc-800 dark:hover:bg-zinc-900'
          >
            {copiedNpub ? (
              <Check size={16} className='text-green-600' />
            ) : (
              <Copy size={16} />
            )}
          </button>
        </div>
      </div>

      <div className='py-6'>
        <label className='block text-xs font-bold tracking-widest text-zinc-400 uppercase'>
          Private Key (nsec)
        </label>
        <div className='mt-2 flex shadow-sm'>
          <input
            type={showNsec ? 'text' : 'password'}
            readOnly
            value={nsec || ''}
            className='block w-full flex-1 rounded-l-lg border-0 bg-white px-3 py-2.5 font-mono text-sm ring-1 ring-zinc-300 ring-inset focus:ring-2 focus:ring-indigo-600 focus:ring-inset dark:bg-zinc-950 dark:text-zinc-100 dark:ring-zinc-800'
          />
          <button
            onClick={() => setShowNsec(!showNsec)}
            className='relative -ml-px inline-flex items-center bg-white px-4 py-2 text-sm font-semibold text-zinc-900 ring-1 ring-zinc-300 ring-inset hover:bg-zinc-50 dark:bg-zinc-950 dark:text-zinc-200 dark:ring-zinc-800 dark:hover:bg-zinc-900'
          >
            {showNsec ? <EyeOff size={16} /> : <Eye size={16} />}
          </button>
          <button
            onClick={handleCopyNsec}
            className='relative -ml-px inline-flex items-center rounded-r-lg bg-white px-4 py-2 text-sm font-semibold text-zinc-900 ring-1 ring-zinc-300 ring-inset hover:bg-zinc-50 dark:bg-zinc-950 dark:text-zinc-200 dark:ring-zinc-800 dark:hover:bg-zinc-900'
          >
            {copiedNsec ? (
              <Check size={16} className='text-green-600' />
            ) : (
              <Copy size={16} />
            )}
          </button>
        </div>
      </div>
    </SettingPage>
  );
}
