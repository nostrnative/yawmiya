import { useState } from 'react';
import { SettingPage } from './shared';
import { Check, Copy, Eye, EyeOff, ShieldCheck } from 'lucide-react';
import { describeSigner } from '@/lib/signer';
import { isRawSecret, secretsApi } from '@/lib/secrets';
import type { UserAccount } from '@/lib/store';

export type IdentityAccount = Pick<
  UserAccount,
  'nsec' | 'signerType' | 'remoteSignerUri'
> & { pubkey: string };

interface IdentitySettingsProps {
  userNpub?: string;
  account: IdentityAccount | null;
  /** Profile name shown for the account; named in the reveal dialog. */
  displayName?: string | null;
  onBack: () => void;
  description?: string;
}

function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/**
 * The private key is only fetched from secure storage when the user asks to
 * see or copy it (Rust shows a native confirmation first), and is held in
 * component state only while this page is open.
 */
function useRevealedKey(
  account: IdentityAccount | null,
  displayName?: string | null
) {
  const [revealed, setRevealed] = useState<string | null>(null);
  const [error, setError] = useState('');
  const reveal = async (): Promise<string | null> => {
    if (revealed) return revealed;
    if (!account) return null;
    setError('');
    // Not migrated to secure storage yet: the raw key is already in memory.
    if (isRawSecret(account.nsec)) {
      setRevealed(account.nsec);
      return account.nsec;
    }
    try {
      const nsec = await secretsApi.revealNsec(account.pubkey, displayName);
      setRevealed(nsec);
      return nsec;
    } catch (e) {
      const msg = errorText(e);
      if (msg !== 'Cancelled') setError(msg);
      return null;
    }
  };
  return { revealed, reveal, error };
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
  account,
  displayName,
  onBack,
  description,
}: IdentitySettingsProps) {
  const [showNsec, setShowNsec] = useState(false);
  const npub = useCopy();
  const secret = useCopy();
  const key = useRevealedKey(account, displayName);
  const remote = account?.signerType === 'bunker';
  const bunkerUri = remote ? (account?.remoteSignerUri ?? '') : '';

  const toggleShow = async () => {
    if (showNsec) {
      setShowNsec(false);
      return;
    }
    if (await key.reveal()) setShowNsec(true);
  };

  const copyKey = async () => {
    const nsec = await key.reveal();
    if (nsec) await secret.copy(nsec);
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
              <p className='font-semibold'>
                {bunkerUri ? describeSigner(bunkerUri) : 'Remote signer'}
              </p>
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
              value={showNsec ? (key.revealed ?? '') : '••••••••••••••••'}
              aria-label='Private key'
              className={fieldClass}
            />
            <button
              onClick={toggleShow}
              aria-label={showNsec ? 'Hide private key' : 'Show private key'}
              className={buttonClass}
            >
              {showNsec ? <EyeOff size={16} /> : <Eye size={16} />}
            </button>
            <button
              onClick={copyKey}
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
          {key.error && (
            <p role='alert' className='mt-2 text-xs text-red-600'>
              {key.error}
            </p>
          )}
          <p className='mt-2 text-xs text-zinc-500'>
            Stored in your device&apos;s secure storage. Anyone with this key
            controls your identity. Prefer a signer app (Amber, nsec.app) for
            day-to-day use.
          </p>
        </div>
      )}
    </SettingPage>
  );
}
