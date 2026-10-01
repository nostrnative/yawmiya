import { useEffect, useRef, useState } from 'react';
import {
  X,
  Zap,
  Copy,
  Check,
  Loader2,
  CheckCircle2,
  AlertCircle,
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { useAppStore, DEFAULT_CREATOR_LIGHTNING_ADDRESS } from '@/lib/store';
import { nostrApi } from '@/lib/api';
import {
  resolveLightningAddress,
  fetchInvoice,
  checkInvoicePaid,
  LnurlPayParams,
} from '@/lib/lnurl';
import {
  buildZapRequestParams,
  encodeLnurl,
  verifyZapReceipt,
} from '@/lib/zap';
import { cn } from '@/lib/utils';
import { open as openShell } from '@tauri-apps/plugin-shell';

const PRESET_AMOUNTS = [21, 100, 500, 2100];

type ZapPath = 'zap' | 'lightning';
type ModalState =
  | { phase: 'amount' }
  | {
      phase: 'paying';
      bolt11: string;
      verifyUrl: string | null;
      signedZapRequestJson: string | null;
      zapReceiptPubkey: string | null;
    }
  | {
      phase: 'polling';
      bolt11: string;
      signedZapRequestJson: string;
      zapReceiptPubkey: string | null;
    }
  | { phase: 'success' }
  | { phase: 'error'; message: string };

interface Props {
  onClose: () => void;
}

export default function ZapModal({ onClose }: Props) {
  const { accounts, activePubkey, zapSettings, getAllRelays } = useAppStore();
  const nsec = activePubkey ? (accounts[activePubkey]?.nsec ?? null) : null;
  const clientNsec = activePubkey
    ? (accounts[activePubkey]?.clientNsec ?? undefined)
    : undefined;
  const relays = getAllRelays();

  const [amount, setAmount] = useState<number>(21);
  const [customAmount, setCustomAmount] = useState('');
  const [comment, setComment] = useState('');
  const [zapPath, setZapPath] = useState<ZapPath>('zap');
  const [btcUsd, setBtcUsd] = useState<number | null>(null);
  const [lnurlParams, setLnurlParams] = useState<LnurlPayParams | null>(null);
  const [loadingParams, setLoadingParams] = useState(true);
  const [paramsError, setParamsError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [modalState, setModalState] = useState<ModalState>({ phase: 'amount' });

  const pollAbortRef = useRef<boolean>(false);

  const payingBolt11 = modalState.phase === 'paying' ? modalState.bolt11 : null;
  const payingVerifyUrl =
    modalState.phase === 'paying' ? modalState.verifyUrl : null;
  const payingSignedZapRequestJson =
    modalState.phase === 'paying' ? modalState.signedZapRequestJson : null;
  const payingZapReceiptPubkey =
    modalState.phase === 'paying' ? modalState.zapReceiptPubkey : null;

  const effectiveAmount = customAmount ? parseInt(customAmount, 10) : amount;
  const amountMsats = effectiveAmount * 1000;

  useEffect(() => {
    let cancelled = false;

    const init = async () => {
      setLoadingParams(true);
      setParamsError(null);
      try {
        const params = await resolveLightningAddress(
          zapSettings.creatorLightningAddress ||
            DEFAULT_CREATOR_LIGHTNING_ADDRESS
        );
        if (!cancelled) setLnurlParams(params);
        if (!params.allowsNostr || !params.nostrPubkey) {
          if (!cancelled) setZapPath('lightning');
        }
      } catch (e) {
        if (!cancelled) setParamsError((e as Error).message);
      } finally {
        if (!cancelled) setLoadingParams(false);
      }

      try {
        const res = await fetch('https://mempool.space/api/v1/prices');
        if (res.ok) {
          const data = await res.json();
          if (!cancelled && data.USD) setBtcUsd(data.USD);
        }
      } catch {
        // sats-only fallback — no error shown
      }
    };

    init();
    return () => {
      cancelled = true;
    };
  }, [zapSettings.creatorLightningAddress]);

  useEffect(() => {
    return () => {
      pollAbortRef.current = true;
    };
  }, []);

  // Background receipt poll while the paying phase QR is shown.
  // Fires only on the zap path (signedZapRequestJson present).
  // Stops automatically when the phase changes or the modal unmounts.
  useEffect(() => {
    if (!payingBolt11 || !payingSignedZapRequestJson) return;
    const bolt11 = payingBolt11;
    const signedZapRequestJson = payingSignedZapRequestJson;
    const zapReceiptPubkey = payingZapReceiptPubkey;

    let zapRequestEvent: { id: string } | null = null;
    try {
      zapRequestEvent = JSON.parse(signedZapRequestJson);
    } catch {
      return;
    }
    if (!zapRequestEvent?.id) return;

    const eventId = zapRequestEvent.id;
    let alive = true;

    const poll = async () => {
      while (alive) {
        try {
          const receiptJson = await nostrApi.fetchZapReceipt(
            eventId,
            getAllRelays()
          );
          if (!alive) return;
          if (receiptJson) {
            if (!zapReceiptPubkey) {
              setModalState({
                phase: 'error',
                message:
                  'Zap receipt unverifiable: LNURL endpoint missing nostrPubkey',
              });
              return;
            }
            const receipt = JSON.parse(receiptJson);
            const valid = verifyZapReceipt(
              receipt,
              signedZapRequestJson,
              bolt11,
              zapReceiptPubkey
            );
            setModalState(
              valid
                ? { phase: 'success' }
                : {
                    phase: 'error',
                    message: 'Zap receipt verification failed',
                  }
            );
            return;
          }
          // No receipt yet — fetchZapReceipt waited ~60s; loop and try again.
        } catch {
          if (!alive) return;
          await new Promise((r) => setTimeout(r, 3000));
        }
      }
    };

    poll();
    return () => {
      alive = false;
    };
  }, [
    payingBolt11,
    payingSignedZapRequestJson,
    payingZapReceiptPubkey,
    getAllRelays,
  ]);

  // Background invoice poll for the lightning path via LUD-21 verify URL.
  // Fires only when there is no zap request (zap path uses the receipt poll above)
  // and the LNURL provider returned a verify URL with the invoice.
  useEffect(() => {
    if (!payingBolt11 || payingSignedZapRequestJson) return;
    if (!payingVerifyUrl) return;

    const verifyUrl = payingVerifyUrl;
    let alive = true;

    const poll = async () => {
      while (alive) {
        try {
          const settled = await checkInvoicePaid(verifyUrl);
          if (!alive) return;
          if (settled) {
            setModalState({ phase: 'success' });
            return;
          }
        } catch {
          if (!alive) return;
        }
        await new Promise((r) => setTimeout(r, 3000));
      }
    };

    poll();
    return () => {
      alive = false;
    };
  }, [payingBolt11, payingSignedZapRequestJson, payingVerifyUrl]);

  const fiatLabel = (sats: number) => {
    if (!btcUsd) return null;
    const usd = (sats / 100_000_000) * btcUsd;
    return `≈ $${usd.toFixed(usd < 0.01 ? 4 : 2)}`;
  };

  const handlePay = async () => {
    if (!lnurlParams) return;

    const min = lnurlParams.minSendable;
    const max = lnurlParams.maxSendable;

    if (amountMsats < min) {
      setModalState({
        phase: 'error',
        message: `Minimum amount is ${min / 1000} sats`,
      });
      return;
    }
    if (amountMsats > max) {
      setModalState({
        phase: 'error',
        message: `Maximum amount is ${max / 1000} sats`,
      });
      return;
    }

    if (
      zapPath === 'zap' &&
      lnurlParams.allowsNostr &&
      !lnurlParams.nostrPubkey
    ) {
      setModalState({
        phase: 'error',
        message:
          'Zap unavailable: LNURL endpoint did not provide a nostrPubkey',
      });
      return;
    }

    try {
      let signedZapRequestJson: string | null = null;

      let zapReceiptPubkey: string | null = null;

      if (
        zapPath === 'zap' &&
        nsec &&
        zapSettings.creatorPubkey &&
        lnurlParams.allowsNostr &&
        lnurlParams.nostrPubkey
      ) {
        const [username, domain] = (
          zapSettings.creatorLightningAddress ||
          DEFAULT_CREATOR_LIGHTNING_ADDRESS
        ).split('@');
        const lnurl =
          username && domain
            ? encodeLnurl(`https://${domain}/.well-known/lnurlp/${username}`)
            : undefined;
        const params = buildZapRequestParams(
          zapSettings.creatorPubkey,
          relays,
          amountMsats,
          comment || undefined,
          undefined,
          lnurl
        );
        signedZapRequestJson = await nostrApi.signZapRequest(
          nsec,
          params,
          clientNsec
        );
        zapReceiptPubkey = lnurlParams.nostrPubkey;
      }

      const invoice = await fetchInvoice(
        lnurlParams.callback,
        amountMsats,
        signedZapRequestJson ?? undefined,
        // commentAllowed is a LUD-12 cap on the LNURL comment param; for zaps the
        // user text travels in the kind:9734 `message` field, so this cap is a
        // reasonable bound but not strictly the same field.
        zapPath === 'lightning' && comment ? comment : undefined
      );

      setModalState({
        phase: 'paying',
        bolt11: invoice.pr,
        verifyUrl: invoice.verify ?? null,
        signedZapRequestJson,
        zapReceiptPubkey,
      });

      // Best-effort: open the user's Lightning wallet. Not fatal if no handler is registered.
      openShell(`lightning:${invoice.pr}`).catch(() => {});
    } catch (e) {
      setModalState({ phase: 'error', message: (e as Error).message });
    }
  };

  const handleIPayd = () => {
    const state = modalState;
    if (state.phase !== 'paying') return;

    if (state.signedZapRequestJson) {
      startPolling(
        state.bolt11,
        state.signedZapRequestJson,
        state.zapReceiptPubkey
      );
    } else {
      setModalState({ phase: 'success' });
    }
  };

  const startPolling = (
    bolt11: string,
    signedZapRequestJson: string,
    receiptPubkey: string | null
  ) => {
    pollAbortRef.current = false;

    let zapRequestEvent: { id: string } | null = null;
    try {
      zapRequestEvent = JSON.parse(signedZapRequestJson);
    } catch {
      setModalState({ phase: 'success' });
      return;
    }

    if (!zapRequestEvent?.id) {
      setModalState({ phase: 'success' });
      return;
    }

    setModalState({
      phase: 'polling',
      bolt11,
      signedZapRequestJson,
      zapReceiptPubkey: receiptPubkey,
    });

    const eventId = zapRequestEvent.id;

    // Single call — the Rust side waits up to 60s on the relay subscription.
    // Cancel only short-circuits the result; the in-flight Tauri call cannot be
    // cancelled from JS and will run to completion in the background.
    const run = async () => {
      try {
        const receiptJson = await nostrApi.fetchZapReceipt(eventId, relays);
        if (pollAbortRef.current) return;

        if (receiptJson) {
          if (!receiptPubkey) {
            // Receipt arrived but no key to verify against — fail safe rather than silently succeed
            setModalState({
              phase: 'error',
              message:
                'Zap receipt unverifiable: LNURL endpoint missing nostrPubkey',
            });
            return;
          }
          const receipt = JSON.parse(receiptJson);
          const valid = verifyZapReceipt(
            receipt,
            signedZapRequestJson,
            bolt11,
            receiptPubkey
          );
          setModalState(
            valid
              ? { phase: 'success' }
              : { phase: 'error', message: 'Zap receipt verification failed' }
          );
          return;
        }
      } catch {
        // fall through to success — user already paid
      }

      if (!pollAbortRef.current) {
        // No receipt found within timeout — treat as success
        setModalState({ phase: 'success' });
      }
    };

    run();
  };

  const handleCancelPolling = () => {
    pollAbortRef.current = true;
    setModalState({ phase: 'amount' });
  };

  const handleCopyBolt11 = async () => {
    const state = modalState;
    if (state.phase !== 'paying') return;
    await navigator.clipboard.writeText(state.bolt11);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const canZap =
    lnurlParams?.allowsNostr &&
    !!lnurlParams?.nostrPubkey &&
    !!zapSettings.creatorPubkey &&
    !!nsec;
  const commentMax = lnurlParams?.commentAllowed ?? 0;

  return (
    <div className='fixed inset-0 z-50 flex items-end justify-center sm:items-center'>
      <div
        className='fixed inset-0 bg-black/50 backdrop-blur-sm'
        onClick={onClose}
      />
      <div className='relative z-10 w-full max-w-md rounded-t-3xl bg-white p-6 shadow-2xl sm:rounded-3xl dark:bg-zinc-900'>
        {/* Header */}
        <div className='mb-6 flex items-center justify-between'>
          <div className='flex items-center gap-2'>
            <Zap className='h-5 w-5 text-amber-500' />
            <h2 className='text-lg font-bold text-zinc-900 dark:text-zinc-50'>
              Send to Creator
            </h2>
          </div>
          <button
            onClick={onClose}
            className='rounded-full p-1.5 text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800'
          >
            <X className='h-4 w-4' />
          </button>
        </div>

        {/* Loading LNURL params */}
        {loadingParams && (
          <div className='flex justify-center py-8'>
            <Loader2 className='h-6 w-6 animate-spin text-zinc-400' />
          </div>
        )}

        {/* LNURL error */}
        {!loadingParams && paramsError && (
          <div className='rounded-xl bg-red-50 p-4 text-sm text-red-700 dark:bg-red-900/20 dark:text-red-400'>
            <p className='font-bold'>Could not reach lightning address</p>
            <p className='mt-1 text-xs opacity-80'>{paramsError}</p>
          </div>
        )}

        {/* Success state */}
        {modalState.phase === 'success' && (
          <div className='flex flex-col items-center gap-4 py-8'>
            <CheckCircle2 className='h-12 w-12 text-emerald-500' />
            <p className='text-lg font-bold text-zinc-900 dark:text-zinc-50'>
              Zap sent!
            </p>
            <p className='text-sm text-zinc-500'>
              Thank you for supporting the creator.
            </p>
            <button
              onClick={onClose}
              className='mt-2 rounded-xl bg-indigo-600 px-6 py-2.5 text-sm font-bold text-white hover:bg-indigo-700'
            >
              Close
            </button>
          </div>
        )}

        {/* Error state */}
        {modalState.phase === 'error' && (
          <div className='flex flex-col items-center gap-4 py-6'>
            <AlertCircle className='h-10 w-10 text-red-500' />
            <p className='text-sm font-bold text-zinc-900 dark:text-zinc-50'>
              Payment failed
            </p>
            <p className='text-center text-xs text-zinc-500'>
              {modalState.message}
            </p>
            <button
              onClick={() => setModalState({ phase: 'amount' })}
              className='mt-2 rounded-xl bg-zinc-100 px-6 py-2.5 text-sm font-bold text-zinc-700 hover:bg-zinc-200 dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700'
            >
              Try again
            </button>
          </div>
        )}

        {/* Receipt polling state */}
        {modalState.phase === 'polling' && (
          <div className='flex flex-col items-center gap-4 py-8'>
            <Loader2 className='h-8 w-8 animate-spin text-amber-500' />
            <p className='text-sm font-bold text-zinc-900 dark:text-zinc-50'>
              Waiting for zap receipt…
            </p>
            <p className='text-center text-xs text-zinc-400'>
              Checking relays for confirmation (up to 60s)
            </p>
            <button
              onClick={handleCancelPolling}
              className='mt-2 rounded-xl bg-zinc-100 px-6 py-2.5 text-sm font-bold text-zinc-700 hover:bg-zinc-200 dark:bg-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-700'
            >
              Cancel
            </button>
          </div>
        )}

        {/* Paying state — QR + deeplink */}
        {modalState.phase === 'paying' && (
          <div className='flex flex-col items-center gap-4 py-4'>
            <div className='rounded-2xl bg-white p-3 shadow-sm dark:bg-zinc-100'>
              <QRCodeSVG
                value={`LIGHTNING:${modalState.bolt11.toUpperCase()}`}
                size={200}
                level='M'
              />
            </div>
            <p className='text-center text-xs text-zinc-500'>
              Scan with any Lightning wallet, or tap &quot;Open Wallet&quot; to
              launch an installed app.
            </p>
            <div className='flex w-full gap-2'>
              <button
                onClick={() =>
                  openShell(`lightning:${modalState.bolt11}`).catch(() => {})
                }
                className='flex flex-1 items-center justify-center gap-2 rounded-xl bg-amber-500 px-4 py-2.5 text-sm font-bold text-white hover:bg-amber-600'
              >
                <Zap className='h-4 w-4' />
                Open Wallet
              </button>
              <button
                onClick={handleCopyBolt11}
                className='flex items-center gap-2 rounded-xl bg-zinc-100 px-4 py-2.5 text-sm font-bold text-zinc-700 hover:bg-zinc-200 dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700'
              >
                {copied ? (
                  <Check className='h-4 w-4 text-emerald-500' />
                ) : (
                  <Copy className='h-4 w-4' />
                )}
                {copied ? 'Copied!' : 'Copy'}
              </button>
            </div>
            <button
              onClick={handleIPayd}
              className='w-full rounded-xl bg-zinc-100 py-3 text-sm font-bold text-zinc-700 hover:bg-zinc-200 dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700'
            >
              I paid ⚡
            </button>
            {(modalState.signedZapRequestJson || modalState.verifyUrl) && (
              <p className='flex items-center gap-1.5 text-xs text-zinc-400'>
                <Loader2 className='h-3 w-3 animate-spin' />
                Checking for payment…
              </p>
            )}
            <button
              onClick={onClose}
              className='text-xs text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-300'
            >
              Cancel
            </button>
          </div>
        )}

        {/* Amount picker */}
        {!loadingParams && !paramsError && modalState.phase === 'amount' && (
          <>
            {/* Path toggle — only if zap is possible */}
            {canZap && (
              <div className='mb-5 flex rounded-xl bg-zinc-100 p-1 dark:bg-zinc-800'>
                {(['zap', 'lightning'] as ZapPath[]).map((p) => (
                  <button
                    key={p}
                    onClick={() => setZapPath(p)}
                    className={cn(
                      'flex-1 rounded-lg py-2 text-xs font-bold capitalize transition-all',
                      zapPath === p
                        ? 'bg-white text-zinc-900 shadow-sm dark:bg-zinc-700 dark:text-white'
                        : 'text-zinc-500 hover:text-zinc-700 dark:hover:text-zinc-300'
                    )}
                  >
                    {p === 'zap' ? '⚡ Zap (NIP-57)' : '🔗 Lightning'}
                  </button>
                ))}
              </div>
            )}

            {/* Preset chips */}
            <div className='mb-4 grid grid-cols-4 gap-2'>
              {PRESET_AMOUNTS.map((sats) => (
                <button
                  key={sats}
                  onClick={() => {
                    setAmount(sats);
                    setCustomAmount('');
                  }}
                  className={cn(
                    'flex flex-col items-center rounded-xl border py-3 transition-all',
                    !customAmount && amount === sats
                      ? 'border-amber-400 bg-amber-50 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300'
                      : 'border-zinc-200 hover:border-zinc-300 dark:border-zinc-700'
                  )}
                >
                  <span className='text-sm font-bold'>
                    {sats.toLocaleString()}
                  </span>
                  <span className='text-[9px] text-zinc-400'>sats</span>
                  {btcUsd && (
                    <span className='mt-0.5 text-[9px] text-zinc-400'>
                      {fiatLabel(sats)}
                    </span>
                  )}
                </button>
              ))}
            </div>

            {/* Custom amount */}
            <div className='mb-4'>
              <label className='mb-1.5 block text-[10px] font-black text-zinc-400 uppercase'>
                Custom amount (sats)
              </label>
              <input
                type='number'
                min={1}
                value={customAmount}
                onChange={(e) => setCustomAmount(e.target.value)}
                placeholder='Enter custom amount…'
                className='w-full rounded-xl bg-zinc-100 px-4 py-2.5 text-sm dark:bg-zinc-800'
              />
              {customAmount && btcUsd && (
                <p className='mt-1 text-xs text-zinc-400'>
                  {fiatLabel(parseInt(customAmount, 10) || 0)}
                </p>
              )}
            </div>

            {/* Comment */}
            {commentMax > 0 && (
              <div className='mb-5'>
                <label className='mb-1.5 block text-[10px] font-black text-zinc-400 uppercase'>
                  Message (optional)
                </label>
                <textarea
                  value={comment}
                  onChange={(e) =>
                    setComment(e.target.value.slice(0, commentMax))
                  }
                  rows={2}
                  placeholder='Say something nice…'
                  className='w-full resize-none rounded-xl bg-zinc-100 px-4 py-2.5 text-sm dark:bg-zinc-800'
                />
                <p className='mt-1 text-right text-[10px] text-zinc-400'>
                  {comment.length}/{commentMax}
                </p>
              </div>
            )}

            <button
              onClick={handlePay}
              disabled={!effectiveAmount || effectiveAmount < 1}
              className='w-full rounded-xl bg-amber-500 py-3 text-sm font-bold text-white transition-colors hover:bg-amber-600 disabled:cursor-not-allowed disabled:opacity-50'
            >
              Pay {effectiveAmount.toLocaleString()} sats ⚡
            </button>
          </>
        )}
      </div>
    </div>
  );
}
