import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  RefreshCw,
  Calendar as CalendarIcon,
  KeyRound,
  Link2,
  QrCode,
} from 'lucide-react';
import { open as openShell } from '@tauri-apps/plugin-shell';
import { discoverAccountRelays, useAppStore } from '@/lib/store';
import { nostrApi, BunkerConnection } from '@/lib/api';
import { secretsApi } from '@/lib/secrets';
import { isBunkerUri, isNostrConnectUri, isSafeAuthUrl } from '@/lib/signer';
import NostrConnectPairing from './NostrConnectPairing';

export type LoginMode = 'nsec' | 'bunker' | 'qr';

interface LoginFormProps {
  title?: string;
  description?: string;
  onSuccess?: () => void;
  initialMode?: LoginMode;
}

const MODES: { id: LoginMode; label: string; icon: typeof KeyRound }[] = [
  { id: 'nsec', label: 'Private key', icon: KeyRound },
  { id: 'bunker', label: 'Bunker URL', icon: Link2 },
  { id: 'qr', label: 'Scan QR', icon: QrCode },
];

const inputClass =
  'w-full rounded-xl border border-zinc-200 bg-zinc-50 px-4 py-3 text-sm focus:ring-2 focus:ring-indigo-500 dark:border-zinc-700 dark:bg-zinc-900';
const primaryButtonClass =
  'flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 py-3.5 font-bold text-white shadow-lg shadow-indigo-500/20 transition-all hover:bg-indigo-500 hover:text-white active:scale-[0.98] disabled:opacity-50';
const secondaryButtonClass =
  'w-full rounded-xl border border-zinc-200 py-3 text-sm font-bold text-zinc-600 transition-all hover:bg-zinc-50 dark:border-zinc-800 dark:text-zinc-400 dark:hover:bg-zinc-900';

function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

export default function LoginForm({
  title = 'Welcome Back',
  description = 'Connect your identity to continue.',
  onSuccess,
  initialMode = 'nsec',
}: LoginFormProps) {
  const [mode, setMode] = useState<LoginMode>(initialMode);
  const [inputNsec, setInputNsec] = useState('');
  const [inputBunker, setInputBunker] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const { addAccount } = useAppStore();
  const queryClient = useQueryClient();
  const connectingRef = useRef(false);
  const [pendingClientNsec, setPendingClientNsec] = useState<string | null>(
    null
  );

  // While a bunker handshake is pending, surface any auth_url challenge the
  // signer sends (nsec.app style) by opening it in the system browser.
  useEffect(() => {
    if (!pendingClientNsec) return;
    const clientNsec = pendingClientNsec;
    const timer = setInterval(async () => {
      try {
        const urls = await nostrApi.bunkerTakeAuthUrls({ clientNsec });
        for (const url of urls) {
          if (isSafeAuthUrl(url)) openShell(url).catch(() => undefined);
        }
      } catch {
        // ignore: polling is best effort
      }
    }, 1000);
    return () => clearInterval(timer);
  }, [pendingClientNsec]);

  // Hand the credential to secure storage (OS keychain / app-private file)
  // and keep only the returned handles in the persisted store.
  const finishLogin = async (
    credential: string,
    pubkey: string,
    clientNsec?: string
  ) => {
    const stored = await secretsApi.storeAccount(
      credential,
      clientNsec,
      pubkey
    );
    addAccount(stored);
    queryClient.clear();
    // Logging in again to the active account leaves `activePubkey` as is, so
    // App's discovery effect would not run.
    discoverAccountRelays(stored.pubkey).then((changed) => {
      if (changed) queryClient.invalidateQueries();
    });
    onSuccess?.();
  };

  const loginWithNsec = async (key: string) => {
    const credential = key.trim();
    if (!credential) return;
    if (isBunkerUri(credential) || isNostrConnectUri(credential)) {
      setMode('bunker');
      setInputBunker(credential);
      setError('');
      return;
    }
    setLoading(true);
    setError('');
    try {
      const pubkey = await nostrApi.verifyNsec(credential);
      await finishLogin(credential, pubkey);
      setInputNsec('');
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setLoading(false);
    }
  };

  const loginWithBunker = async (uri: string) => {
    const credential = uri.trim();
    if (!credential || connectingRef.current) return;
    if (isNostrConnectUri(credential)) {
      setError(
        'That is a nostrconnect:// link. Paste a bunker:// URL from your signer, or use “Scan QR”.'
      );
      return;
    }
    if (!isBunkerUri(credential)) {
      setError('A bunker URL starts with bunker://');
      return;
    }
    connectingRef.current = true;
    setLoading(true);
    setError('');
    try {
      const clientNsec = await nostrApi.generateNsec();
      setPendingClientNsec(clientNsec);
      const conn = await nostrApi.bunkerConnect(credential, clientNsec);
      await finishLogin(conn.bunker_uri, conn.user_pubkey, conn.client_nsec);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      connectingRef.current = false;
      setPendingClientNsec(null);
      setLoading(false);
    }
  };

  const handlePaired = async (conn: BunkerConnection) => {
    setError('');
    try {
      await finishLogin(conn.bunker_uri, conn.user_pubkey, conn.client_nsec);
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  const handleGenerateKeys = async () => {
    setLoading(true);
    setError('');
    try {
      // The new key is created and stored in Rust; it never reaches the UI.
      const stored = await secretsApi.generateAccount();
      addAccount(stored);
      queryClient.clear();
      onSuccess?.();
    } catch (e) {
      setError(`Failed to generate keys: ${errorMessage(e)}`);
    } finally {
      setLoading(false);
    }
  };

  const switchMode = (next: LoginMode) => {
    if (loading) return;
    setError('');
    setMode(next);
  };

  return (
    <div className='rounded-3xl border border-zinc-200 bg-white p-8 shadow-2xl dark:border-zinc-800 dark:bg-zinc-950'>
      <div className='mb-6 text-center'>
        <div className='mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-indigo-600 text-white shadow-lg shadow-indigo-500/40'>
          <CalendarIcon size={32} />
        </div>
        <h2 className='text-2xl font-bold text-zinc-900 dark:text-zinc-50'>
          {title}
        </h2>
        <p className='mt-1 text-sm text-zinc-500'>{description}</p>
      </div>

      <div
        role='tablist'
        aria-label='Login method'
        className='mb-6 grid grid-cols-3 gap-1 rounded-xl bg-zinc-100 p-1 dark:bg-zinc-900'
      >
        {MODES.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type='button'
            role='tab'
            aria-selected={mode === id}
            onClick={() => switchMode(id)}
            className={`flex items-center justify-center gap-1.5 rounded-lg px-2 py-2 text-xs font-bold transition-all ${
              mode === id
                ? 'bg-white text-indigo-600 shadow-sm dark:bg-zinc-800 dark:text-indigo-400'
                : 'text-zinc-500 hover:text-zinc-700 dark:hover:text-zinc-300'
            }`}
          >
            <Icon size={14} />
            {label}
          </button>
        ))}
      </div>

      {mode === 'nsec' && (
        <form
          className='space-y-6'
          onSubmit={(e) => {
            e.preventDefault();
            loginWithNsec(inputNsec);
          }}
        >
          <div>
            <label
              htmlFor='login-nsec'
              className='mb-1.5 block text-xs font-bold tracking-widest text-zinc-400 uppercase'
            >
              Private key
            </label>
            <input
              id='login-nsec'
              type='password'
              autoComplete='off'
              value={inputNsec}
              onChange={(e) => setInputNsec(e.target.value)}
              className={inputClass}
              placeholder='nsec1…'
            />
          </div>
          <button
            type='submit'
            disabled={loading || !inputNsec.trim()}
            className={primaryButtonClass}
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
            type='button'
            onClick={handleGenerateKeys}
            disabled={loading}
            className={secondaryButtonClass}
          >
            Generate New Identity
          </button>
        </form>
      )}

      {mode === 'bunker' && (
        <form
          className='space-y-6'
          onSubmit={(e) => {
            e.preventDefault();
            loginWithBunker(inputBunker);
          }}
        >
          <div>
            <label
              htmlFor='login-bunker'
              className='mb-1.5 block text-xs font-bold tracking-widest text-zinc-400 uppercase'
            >
              Bunker URL
            </label>
            <input
              id='login-bunker'
              type='text'
              autoComplete='off'
              spellCheck={false}
              value={inputBunker}
              onChange={(e) => setInputBunker(e.target.value)}
              className={inputClass}
              placeholder='bunker://…?relay=wss://…'
            />
            <p className='mt-2 text-xs text-zinc-500'>
              Your keys stay in the signer app. Yawmiya asks it to sign and
              decrypt on your behalf.
            </p>
          </div>
          <button
            type='submit'
            disabled={loading || !inputBunker.trim()}
            className={primaryButtonClass}
          >
            {loading ? (
              <>
                <RefreshCw className='h-5 w-5 animate-spin' />
                Waiting for signer approval…
              </>
            ) : (
              'Connect to Signer'
            )}
          </button>
        </form>
      )}

      {mode === 'qr' && <NostrConnectPairing onConnected={handlePaired} />}

      {error && (
        <div
          role='alert'
          className='mt-4 rounded-xl bg-red-50 p-3 text-center text-xs font-medium text-red-600 dark:bg-red-950/20'
        >
          {error}
        </div>
      )}
    </div>
  );
}
