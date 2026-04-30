import { useState } from 'react';
import { Zap, CheckCircle2, AlertCircle, Loader2 } from 'lucide-react';
import { useAppStore } from '@/lib/store';
import { resolveLightningAddress } from '@/lib/lnurl';
import { SettingPage } from './shared';

interface TestResult {
  ok: boolean;
  nostrPubkey?: string;
  allowsNostr?: boolean;
  message?: string;
}

export function ZapSettings({ onBack }: { onBack: () => void }) {
  const { zapSettings, setZapSettings } = useAppStore();

  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<TestResult | null>(null);

  const handleTestAddress = async () => {
    if (!zapSettings.creatorLightningAddress) return;
    setTesting(true);
    setTestResult(null);
    try {
      const params = await resolveLightningAddress(
        zapSettings.creatorLightningAddress
      );
      setTestResult({
        ok: true,
        nostrPubkey: params.nostrPubkey,
        allowsNostr: params.allowsNostr,
      });
    } catch (e) {
      setTestResult({ ok: false, message: (e as Error).message });
    } finally {
      setTesting(false);
    }
  };

  return (
    <SettingPage
      title='Zap & Lightning'
      description='Configure the creator payment address for NIP-57 zaps.'
      onBack={onBack}
    >
      <div className='py-6'>
        <div className='mb-6 flex items-center gap-3'>
          <div className='rounded-xl bg-amber-50 p-2.5 dark:bg-amber-900/20'>
            <Zap className='h-5 w-5 text-amber-500' />
          </div>
          <div>
            <h4 className='text-sm font-bold text-zinc-900 dark:text-zinc-100'>
              Creator Lightning Address
            </h4>
            <p className='text-xs text-zinc-500'>
              Where zap payments are sent. Leave empty to disable the Zap
              button.
            </p>
          </div>
        </div>

        <div className='rounded-2xl border border-zinc-100 bg-zinc-50/50 p-6 dark:border-zinc-800 dark:bg-zinc-900/30'>
          <div className='space-y-4'>
            {/* Lightning address */}
            <div className='space-y-1.5'>
              <label className='text-[10px] font-black text-zinc-400 uppercase'>
                Lightning Address
              </label>
              <input
                type='text'
                value={zapSettings.creatorLightningAddress}
                onChange={(e) =>
                  setZapSettings({
                    creatorLightningAddress: e.target.value.trim(),
                  })
                }
                placeholder='creator@domain.com'
                className='w-full rounded-lg bg-zinc-100 px-3 py-2 text-sm dark:bg-zinc-800'
              />
            </div>

            {/* Creator nostr pubkey */}
            <div className='space-y-1.5'>
              <label className='text-[10px] font-black text-zinc-400 uppercase'>
                Creator Nostr Public Key (hex)
              </label>
              <input
                type='text'
                value={zapSettings.creatorPubkey}
                onChange={(e) =>
                  setZapSettings({ creatorPubkey: e.target.value.trim() })
                }
                placeholder='32-byte hex pubkey (e.g. 32e1827635…)'
                className='w-full rounded-lg bg-zinc-100 px-3 py-2 font-mono text-xs dark:bg-zinc-800'
              />
              <p className='text-[10px] text-zinc-400'>
                Required for NIP-57 zaps. Without it only plain lightning
                payments are possible.
              </p>
            </div>

            {/* Test address button */}
            <div className='flex items-center gap-3 pt-2'>
              <button
                onClick={handleTestAddress}
                disabled={testing || !zapSettings.creatorLightningAddress}
                className='flex items-center gap-2 rounded-lg bg-amber-500 px-4 py-2 text-xs font-bold text-white transition-colors hover:bg-amber-600 disabled:cursor-not-allowed disabled:opacity-50'
              >
                {testing ? (
                  <Loader2 className='h-3 w-3 animate-spin' />
                ) : (
                  <Zap className='h-3 w-3' />
                )}
                Test Address
              </button>

              {testResult && (
                <div
                  className={`flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold ${
                    testResult.ok
                      ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-900/20 dark:text-emerald-400'
                      : 'bg-red-50 text-red-700 dark:bg-red-900/20 dark:text-red-400'
                  }`}
                >
                  {testResult.ok ? (
                    <CheckCircle2 className='h-3 w-3' />
                  ) : (
                    <AlertCircle className='h-3 w-3' />
                  )}
                  {testResult.ok ? 'Reachable' : 'Failed'}
                </div>
              )}
            </div>

            {/* Test result details */}
            {testResult?.ok && (
              <div className='rounded-xl bg-white p-4 text-xs dark:bg-zinc-800'>
                <div className='space-y-1.5'>
                  <div className='flex items-center justify-between'>
                    <span className='text-zinc-400'>Allows Nostr (NIP-57)</span>
                    <span
                      className={
                        testResult.allowsNostr
                          ? 'font-bold text-emerald-600 dark:text-emerald-400'
                          : 'text-zinc-500'
                      }
                    >
                      {testResult.allowsNostr ? 'Yes' : 'No'}
                    </span>
                  </div>
                  {testResult.nostrPubkey && (
                    <div className='flex flex-col gap-1'>
                      <span className='text-zinc-400'>Wallet nostrPubkey</span>
                      <span className='font-mono text-[9px] break-all text-zinc-600 dark:text-zinc-300'>
                        {testResult.nostrPubkey}
                      </span>
                    </div>
                  )}
                </div>
              </div>
            )}

            {testResult?.ok === false && (
              <p className='text-xs text-red-600 dark:text-red-400'>
                {testResult.message}
              </p>
            )}
          </div>
        </div>
      </div>
    </SettingPage>
  );
}
