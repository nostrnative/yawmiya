import { useState } from 'react';
import {
  ChevronLeft,
  Lock,
  Globe,
  ShieldCheck,
  RefreshCw,
  ExternalLink,
} from 'lucide-react';
import { useAppStore } from '@/lib/store';
import { Switch } from '@/components/ui/switch';

interface MdkSettingsProps {
  onBack: () => void;
}

export function MdkSettings({ onBack }: MdkSettingsProps) {
  const { mdkSettings, setMdkSettings } = useAppStore();
  const [relayUrl, setRelayUrl] = useState(mdkSettings.relay_url);

  const handleSaveRelay = () => {
    setMdkSettings({ relay_url: relayUrl });
  };

  return (
    <div className='h-full overflow-y-auto'>
      <div className='sticky top-0 z-20 bg-zinc-50 dark:bg-zinc-900'>
        <div className='mx-auto max-w-3xl px-4'>
          <div className='flex items-center gap-4 py-4'>
            <button
              onClick={onBack}
              className='rounded-full p-2 transition-colors hover:bg-zinc-100 dark:hover:bg-zinc-800'
            >
              <ChevronLeft className='h-6 w-6' />
            </button>
            <h2 className='text-2xl font-bold text-zinc-900 dark:text-zinc-50'>
              Invisible Events
            </h2>
          </div>
        </div>
      </div>

      <div className='mx-auto max-w-3xl space-y-6 px-4 pb-10'>
        <div className='rounded-2xl border border-zinc-100 bg-white p-6 shadow-sm dark:border-zinc-800 dark:bg-zinc-900'>
          <div className='mb-4 flex items-center justify-between'>
            <div className='flex items-center gap-3'>
              <div className='rounded-xl bg-indigo-50 p-2 text-indigo-600 dark:bg-indigo-950/30 dark:text-indigo-400'>
                <ShieldCheck size={24} />
              </div>
              <div>
                <h3 className='font-bold text-zinc-900 dark:text-zinc-50'>
                  Enable Invisible Events
                </h3>
                <p className='text-xs text-zinc-500'>
                  Use Marmot Protocoll for private groups.
                </p>
              </div>
            </div>
            <Switch
              checked={mdkSettings.enabled}
              onCheckedChange={(enabled) => setMdkSettings({ enabled })}
            />
          </div>

          <div className='mt-6 space-y-4'>
            <div className='flex items-center gap-2 text-indigo-600 dark:text-indigo-400'>
              <Globe size={18} />
              <span className='text-sm font-bold tracking-wider uppercase'>
                Relay Configuration
              </span>
            </div>
            <div className='space-y-2'>
              <label className='ml-1 text-xs font-bold text-zinc-400 uppercase'>
                Relay URL
              </label>
              <div className='flex gap-2'>
                <input
                  type='text'
                  value={relayUrl}
                  onChange={(e) => setRelayUrl(e.target.value)}
                  placeholder='ws://localhost:8080'
                  className='flex-1 rounded-xl border border-zinc-200 bg-zinc-50 px-4 py-3 text-sm focus:border-indigo-500 focus:outline-none dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-50'
                />
                <button
                  onClick={handleSaveRelay}
                  className='rounded-xl bg-zinc-900 px-6 py-3 text-sm font-bold text-white transition-all hover:bg-zinc-800 dark:bg-indigo-600 dark:hover:bg-indigo-500'
                >
                  Save
                </button>
              </div>
            </div>
          </div>
        </div>

        <div className='rounded-2xl border border-zinc-100 bg-white p-6 shadow-sm dark:border-zinc-800 dark:bg-zinc-900'>
          <div className='mb-4 flex items-center justify-between'>
            <div className='flex items-center gap-3'>
              <div className='rounded-xl bg-purple-50 p-2 text-purple-600 dark:bg-purple-950/30 dark:text-purple-400'>
                <RefreshCw size={24} />
              </div>
              <div>
                <h3 className='font-bold text-zinc-900 dark:text-zinc-50'>
                  Multi-Device Sync
                </h3>
                <p className='text-xs text-zinc-500'>
                  Sync invisible events across your devices.
                </p>
              </div>
            </div>
            <div className='rounded-full bg-zinc-100 px-3 py-1 text-[10px] font-bold text-zinc-500 uppercase dark:bg-zinc-800 dark:text-zinc-400'>
              Coming Soon
            </div>
          </div>
          <div className='mt-4 flex flex-col gap-3 rounded-xl bg-zinc-50 p-4 dark:bg-zinc-950/50'>
            <div className='flex items-center gap-2'>
              <ExternalLink size={16} className='text-zinc-400' />
              <p className='text-xs text-zinc-500 italic'>
                Synchronization across different devices is currently not
                available.
              </p>
            </div>
            <p className='text-[10px] leading-relaxed text-zinc-400'>
              Right now, invisible events are stored locally in groups specific
              to this device. Multi-device support and syncing across different
              devices is in development.
            </p>
          </div>
        </div>

        <div className='rounded-2xl border border-zinc-200/50 bg-zinc-100/50 p-6 dark:border-zinc-800/50 dark:bg-zinc-900/50'>
          <h4 className='mb-2 flex items-center gap-2 font-bold text-zinc-900 dark:text-zinc-50'>
            <Lock size={16} className='text-indigo-500' />
            How it works
          </h4>
          <div className='space-y-3'>
            <p className='text-sm leading-relaxed text-zinc-600 dark:text-zinc-400'>
              Marmot Development Kit (MDK) creates an end-to-end encrypted group
              (MLS) for each month. The app generates its own identity to manage
              the groups and adds your identity as a member. Events stored this
              way are completely invisible to anyone outside the group.
            </p>
            <p className='rounded-lg bg-amber-50/50 p-3 text-xs leading-relaxed font-medium text-amber-700 dark:bg-amber-900/10 dark:text-amber-400'>
              Important: Events created this way are currently limited to this
              device and will not appear on other devices even if using the same
              Nostr identity.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
