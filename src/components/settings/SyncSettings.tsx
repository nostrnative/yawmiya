import { SettingPage, SettingItem } from './shared';
import {
  RefreshCw,
  Clock,
  Link,
  Globe,
  Database,
  Trash2,
  CalendarRange,
} from 'lucide-react';

interface SyncSettingsProps {
  syncEnabled: boolean;
  setSyncEnabled: (enabled: boolean) => void;
  syncIntervalMinutes: number;
  setSyncIntervalMinutes: (interval: number) => void;
  fetchRangeMonths: number;
  setFetchRangeMonths: (months: number) => void;
  inputLocalRelay: string;
  handleLocalRelayChange: (value: string) => void;
  relays: string[];
  newRelay: string;
  setNewRelay: (value: string) => void;
  addRelay: () => void;
  removeRelay: (relay: string) => void;
  handleManualSync: (forceAll: boolean) => void;
  syncing: boolean;
  onBack: () => void;
  description?: string;
}

export function SyncSettings({
  syncEnabled,
  setSyncEnabled,
  syncIntervalMinutes,
  setSyncIntervalMinutes,
  fetchRangeMonths,
  setFetchRangeMonths,
  inputLocalRelay,
  handleLocalRelayChange,
  relays,
  newRelay,
  setNewRelay,
  addRelay,
  removeRelay,
  handleManualSync,
  syncing,
  onBack,
  description,
}: SyncSettingsProps) {
  return (
    <SettingPage title='Sync & Data' description={description} onBack={onBack}>
      <SettingItem
        label='Background Sync'
        description='Automatically keep events up to date.'
        icon={RefreshCw}
      >
        <button
          onClick={() => setSyncEnabled(!syncEnabled)}
          className={`relative h-6 w-11 rounded-full transition-colors ${syncEnabled ? 'bg-indigo-600' : 'bg-zinc-200 dark:bg-zinc-800'}`}
        >
          <div
            className={`absolute top-1 h-4 w-4 rounded-full bg-white transition-all ${syncEnabled ? 'left-6' : 'left-1'}`}
          />
        </button>
      </SettingItem>
      <SettingItem
        label='Sync Interval'
        description='Frequency of background updates.'
        icon={Clock}
      >
        <div className='flex items-center gap-2'>
          <input
            type='number'
            value={syncIntervalMinutes}
            onChange={(e) =>
              setSyncIntervalMinutes(parseInt(e.target.value) || 1)
            }
            className='w-16 rounded-lg bg-zinc-100 px-2 py-1 text-center text-sm font-bold dark:bg-zinc-800'
          />
          <span className='text-[10px] font-black text-zinc-400 uppercase'>
            Min
          </span>
        </div>
      </SettingItem>
      <SettingItem
        label='Fetch Range'
        description='Months before and after current view to fetch.'
        icon={CalendarRange}
      >
        <div className='flex items-center gap-2'>
          <input
            type='number'
            min={1}
            max={6}
            value={fetchRangeMonths}
            onChange={(e) =>
              setFetchRangeMonths(parseInt(e.target.value) || 3)
            }
            className='w-16 rounded-lg bg-zinc-100 px-2 py-1 text-center text-sm font-bold dark:bg-zinc-800'
          />
          <span className='text-[10px] font-black text-zinc-400 uppercase'>
            Months
          </span>
        </div>
      </SettingItem>
      <SettingItem
        label='Local Relay'
        description='wss://localhost:8080'
        icon={Link}
      >
        <input
          type='text'
          value={inputLocalRelay}
          onChange={(e) => handleLocalRelayChange(e.target.value)}
          className='max-w-[200px] flex-1 rounded-lg bg-zinc-100 px-3 py-1.5 font-mono text-xs dark:bg-zinc-800'
          placeholder='wss://...'
        />
      </SettingItem>
      <div className='space-y-4 py-6'>
        <h4 className='text-xs font-bold tracking-widest text-zinc-400 uppercase'>
          Connected Relays ({relays.length})
        </h4>
        <div className='flex gap-2'>
          <input
            value={newRelay}
            onChange={(e) => setNewRelay(e.target.value)}
            placeholder='wss://...'
            className='flex-1 rounded-xl bg-zinc-100 px-4 py-2 text-sm dark:bg-zinc-800'
          />
          <button
            onClick={addRelay}
            className='rounded-xl bg-indigo-600 px-4 py-2 text-sm font-bold text-white'
          >
            Add
          </button>
        </div>
        <div className='grid grid-cols-1 gap-2'>
          {relays.map((r) => (
            <div
              key={r}
              className='flex items-center justify-between rounded-xl border border-zinc-100 bg-zinc-50 p-3 dark:border-zinc-800 dark:bg-zinc-900/50'
            >
              <span className='truncate text-xs font-medium'>{r}</span>
              <button
                onClick={() => removeRelay(r)}
                className='text-zinc-400 hover:text-red-500'
              >
                <Trash2 size={14} />
              </button>
            </div>
          ))}
        </div>
      </div>
      <div className='flex gap-3 py-6'>
        <button
          onClick={() => handleManualSync(false)}
          disabled={syncing}
          className='flex flex-1 items-center justify-center gap-2 rounded-2xl bg-indigo-600 py-3 font-bold text-white transition-colors hover:bg-indigo-500 disabled:opacity-50'
        >
          {syncing ? (
            <RefreshCw size={16} className='animate-spin' />
          ) : (
            <Globe size={16} />
          )}{' '}
          Sync Now
        </button>
        <button
          onClick={() => handleManualSync(true)}
          disabled={syncing}
          className='flex flex-1 items-center justify-center gap-2 rounded-2xl bg-zinc-100 py-3 font-bold text-zinc-900 transition-colors hover:bg-zinc-200 disabled:opacity-50 dark:bg-zinc-800 dark:text-zinc-100 dark:hover:bg-zinc-700'
        >
          <Database size={16} /> Full Sync
        </button>
      </div>
    </SettingPage>
  );
}
