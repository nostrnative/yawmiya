import { useState } from 'react';
import { SettingPage } from './shared';
import { Check, Copy, Eye, EyeOff, ShieldCheck } from 'lucide-react';
import { describeSigner, isRemoteSigner, redactBunkerUri } from '@/lib/signer';

interface IdentitySettingsProps {
  userNpub?: string;
  nsec: string | null;
  onBack: () => void;
  description?: string;
}

const fieldClass =
  'block w-full flex-1 rounded-l-lg border-0 bg-white px-3 py-2.5 font-mono text-sm ring-1 ring-zinc-300 ring-inset focus:ring-2 focus:ring-indigo-600 focus:ring-inset dark:bg-zinc-950 dark:text-zinc-100 dark:ring-zinc-800';
const buttonClass =
  'relative -ml-px inline-flex items-center gap-x-1.5 px-3 py-2 text-sm font-semibold text-zinc-900 ring-1 ring-zinc-300 ring-inset hover:bg-zinc-50 dark:bg-zinc-950 dark:text-zinc-200 dark:ring-zinc-800 dark:hover:bg-zinc-900';

function useCopy() {
  const [copied, setCopied] = useState(false);
  const copy = async (value?: string | null) => {
    if (!value) return;
    await navigator.clipboard.writeText(value);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };
  return { copied, copy };
}

export function IdentitySettings({
  userNpub,
  nsec,
  onBack,
  description,
}: IdentitySettingsProps) {
  const [showNsec, setShowNsec] = useState(false);
  const npub = useCopy();
  const secret = useCopy();
  const remote = isRemoteSigner(nsec);
  const bunkerUri = remote && nsec ? redactBunkerUri(nsec) : '';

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
            className={fieldClass}
          />
          <button
            onClick={() => npub.copy(userNpub)}
            aria-label='Copy public key'
            className={`${buttonClass} rounded-r-lg`}
          >
            {npub.copied ? (
              <Check size={16} className='text-green-600' />
            ) : (
              <Copy size={16} />
            )}
          </button>
        </div>
      </div>

      {remote ? (
        <div className='py-6'>
          <label className='block text-xs font-bold tracking-widest text-zinc-400 uppercase'>
            Remote signer (NIP-46)
          </label>
          <div className='mt-2 flex items-start gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-200'>
            <ShieldCheck size={18} className='mt-0.5 shrink-0' />
            <div>
              <p className='font-semibold'>{describeSigner(nsec)}</p>
              <p className='mt-1 text-xs opacity-80'>
                Your private key never touches this device. Signing and
                decryption requests go to your signer app, which can revoke this
                connection at any time.
              </p>
            </div>
          </div>
          <div className='mt-3 flex shadow-sm'>
            <input
              type='text'
              readOnly
              value={bunkerUri}
              aria-label='Bunker URL'
              className={fieldClass}
            />
            <button
              onClick={() => secret.copy(bunkerUri)}
              aria-label='Copy bunker URL'
              className={`${buttonClass} rounded-r-lg`}
            >
              {secret.copied ? (
                <Check size={16} className='text-green-600' />
              ) : (
                <Copy size={16} />
              )}
            </button>
          </div>
        </div>
      ) : (
        <div className='py-6'>
          <label className='block text-xs font-bold tracking-widest text-zinc-400 uppercase'>
            Private Key (nsec)
          </label>
          <div className='mt-2 flex shadow-sm'>
            <input
              type={showNsec ? 'text' : 'password'}
              readOnly
              value={nsec || ''}
              aria-label='Private key'
              className={fieldClass}
            />
            <button
              onClick={() => setShowNsec(!showNsec)}
              aria-label={showNsec ? 'Hide private key' : 'Show private key'}
              className={buttonClass}
            >
              {showNsec ? <EyeOff size={16} /> : <Eye size={16} />}
            </button>
            <button
              onClick={() => secret.copy(nsec)}
              aria-label='Copy private key'
              className={`${buttonClass} rounded-r-lg`}
            >
              {secret.copied ? (
                <Check size={16} className='text-green-600' />
              ) : (
                <Copy size={16} />
              )}
            </button>
          </div>
          <p className='mt-2 text-xs text-zinc-500'>
            Anyone with this key controls your identity. Prefer a signer app
            (Amber, nsec.app) for day-to-day use.
          </p>
        </div>
      )}
    </SettingPage>
  );
}
