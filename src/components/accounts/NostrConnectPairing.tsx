import { useCallback, useEffect, useRef, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { Check, Copy, ExternalLink, RefreshCw } from 'lucide-react';
import { open as openShell } from '@tauri-apps/plugin-shell';
import { nostrApi, BunkerConnection } from '@/lib/api';
import {
  NOSTRCONNECT_APP_NAME,
  NOSTRCONNECT_RELAYS,
  isSafeAuthUrl,
} from '@/lib/signer';

interface NostrConnectPairingProps {
  onConnected: (connection: BunkerConnection) => void;
  relays?: string[];
  /** Poll interval in ms (tests shorten it). */
  pollIntervalMs?: number;
}

type PairingState =
  | { phase: 'starting' }
  | { phase: 'waiting'; token: string; uri: string }
  | { phase: 'error'; message: string };

/**
 * Client-initiated NIP-46 pairing: show a `nostrconnect://` QR code, the
 * signer app scans it, and we poll until it connects.
 */
export default function NostrConnectPairing({
  onConnected,
  relays = NOSTRCONNECT_RELAYS,
  pollIntervalMs = 1500,
}: NostrConnectPairingProps) {
  const [state, setState] = useState<PairingState>({ phase: 'starting' });
  const [copied, setCopied] = useState(false);
  const tokenRef = useRef<string | null>(null);
  const doneRef = useRef(false);

  const start = useCallback(async () => {
    doneRef.current = false;
    setState({ phase: 'starting' });
    try {
      const pairing = await nostrApi.nostrConnectStart(
        relays,
        NOSTRCONNECT_APP_NAME
      );
      if (doneRef.current) {
        // Unmounted while the backend was starting: do not leave it waiting.
        nostrApi.nostrConnectCancel(pairing.token).catch(() => undefined);
        return;
      }
      tokenRef.current = pairing.token;
      setState({ phase: 'waiting', token: pairing.token, uri: pairing.uri });
    } catch (e) {
      setState({
        phase: 'error',
        message: e instanceof Error ? e.message : String(e),
      });
    }
  }, [relays]);

  useEffect(() => {
    start();
    return () => {
      doneRef.current = true;
      const token = tokenRef.current;
      if (token) nostrApi.nostrConnectCancel(token).catch(() => undefined);
    };
  }, [start]);

  useEffect(() => {
    if (state.phase !== 'waiting') return;
    const { token } = state;
    const timer = setInterval(async () => {
      if (doneRef.current) return;
      try {
        const authUrls = await nostrApi
          .bunkerTakeAuthUrls({ token })
          .catch(() => [] as string[]);
        for (const url of authUrls) {
          if (isSafeAuthUrl(url)) openShell(url).catch(() => undefined);
        }
        const status = await nostrApi.nostrConnectPoll(token);
        if (status.status === 'connected') {
          doneRef.current = true;
          clearInterval(timer);
          onConnected({
            user_pubkey: status.user_pubkey,
            bunker_uri: status.bunker_uri,
            client_nsec: status.client_nsec,
          });
        } else if (status.status === 'failed') {
          doneRef.current = true;
          clearInterval(timer);
          setState({ phase: 'error', message: status.error });
        } else if (status.status === 'unknown') {
          doneRef.current = true;
          clearInterval(timer);
          setState({
            phase: 'error',
            message: 'Pairing expired. Generate a new code.',
          });
        }
      } catch (e) {
        doneRef.current = true;
        clearInterval(timer);
        setState({
          phase: 'error',
          message: e instanceof Error ? e.message : String(e),
        });
      }
    }, pollIntervalMs);
    return () => clearInterval(timer);
  }, [state, onConnected, pollIntervalMs]);

  const handleCopy = async () => {
    if (state.phase !== 'waiting') return;
    await navigator.clipboard.writeText(state.uri);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleOpen = async () => {
    if (state.phase !== 'waiting') return;
    try {
      await openShell(state.uri);
    } catch {
      // No handler installed: the QR / copy path still works.
    }
  };

  if (state.phase === 'starting') {
    return (
      <div
        className='flex items-center justify-center gap-2 py-10 text-sm text-zinc-500'
        role='status'
      >
        <RefreshCw className='h-4 w-4 animate-spin' /> Preparing pairing code…
      </div>
    );
  }

  if (state.phase === 'error') {
    return (
      <div className='space-y-3'>
        <div
          role='alert'
          className='rounded-xl bg-red-50 p-3 text-center text-xs font-medium text-red-600 dark:bg-red-950/20'
        >
          {state.message}
        </div>
        <button
          type='button'
          onClick={start}
          className='w-full rounded-xl border border-zinc-200 py-3 text-sm font-bold text-zinc-600 transition-all hover:bg-zinc-50 dark:border-zinc-800 dark:text-zinc-400 dark:hover:bg-zinc-900'
        >
          Generate a new code
        </button>
      </div>
    );
  }

  return (
    <div className='space-y-4'>
      <p className='text-center text-xs text-zinc-500'>
        Scan with Amber, nsec.app or any NIP-46 signer, then approve the
        connection.
      </p>
      <div className='flex justify-center'>
        <div
          className='rounded-2xl bg-white p-3 shadow-inner'
          data-testid='nostrconnect-qr'
        >
          <QRCodeSVG value={state.uri} size={208} level='M' />
        </div>
      </div>
      <div className='flex gap-2'>
        <button
          type='button'
          onClick={handleCopy}
          className='flex flex-1 items-center justify-center gap-2 rounded-xl border border-zinc-200 py-2.5 text-xs font-bold text-zinc-600 hover:bg-zinc-50 dark:border-zinc-800 dark:text-zinc-400 dark:hover:bg-zinc-900'
        >
          {copied ? (
            <Check size={14} className='text-green-600' />
          ) : (
            <Copy size={14} />
          )}
          Copy link
        </button>
        <button
          type='button'
          onClick={handleOpen}
          className='flex flex-1 items-center justify-center gap-2 rounded-xl border border-zinc-200 py-2.5 text-xs font-bold text-zinc-600 hover:bg-zinc-50 dark:border-zinc-800 dark:text-zinc-400 dark:hover:bg-zinc-900'
        >
          <ExternalLink size={14} /> Open signer app
        </button>
      </div>
      <div
        className='flex items-center justify-center gap-2 text-xs text-zinc-400'
        role='status'
      >
        <RefreshCw className='h-3 w-3 animate-spin' /> Waiting for your signer…
      </div>
    </div>
  );
}
