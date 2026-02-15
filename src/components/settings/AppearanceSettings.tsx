import { SettingPage, SettingItem } from './shared';
import TimezoneSelector from '../TimezoneSelector';

interface AppearanceSettingsProps {
  theme: 'light' | 'dark' | 'system';
  setTheme: (theme: 'light' | 'dark' | 'system') => void;
  weekStartsOn: 0 | 1 | 5 | 6;
  setWeekStartsOn: (day: 0 | 1 | 5 | 6) => void;
  userTimezone: string | null;
  setUserTimezone: (tz: string | null) => void;
  onBack: () => void;
  description?: string;
}

const weekStartOptions: { value: 0 | 1 | 5 | 6; label: string }[] = [
  { value: 1, label: 'Monday' },
  { value: 0, label: 'Sunday' },
  { value: 5, label: 'Friday' },
  { value: 6, label: 'Saturday' },
];

export function AppearanceSettings({
  theme,
  setTheme,
  weekStartsOn,
  setWeekStartsOn,
  userTimezone,
  setUserTimezone,
  onBack,
  description,
}: AppearanceSettingsProps) {
  return (
    <SettingPage title='Appearance' description={description} onBack={onBack}>
      <SettingItem
        label='Theme'
        description='Switch between light, dark, or system modes.'
      >
        <div className='flex rounded-xl bg-zinc-100 p-1 dark:bg-zinc-800'>
          {(['light', 'dark', 'system'] as const).map((t) => (
            <button
              key={t}
              onClick={() => setTheme(t)}
              className={`rounded-lg px-4 py-1.5 text-xs font-bold transition-all ${theme === t ? 'bg-white text-indigo-600 shadow-sm dark:bg-zinc-700 dark:text-indigo-400' : 'text-zinc-500'}`}
            >
              {t.charAt(0).toUpperCase() + t.slice(1)}
            </button>
          ))}
        </div>
      </SettingItem>
      <SettingItem
        label='Timezone'
        description='Override the default browser timezone.'
      >
        <TimezoneSelector
          value={userTimezone || 'utc-placeholder-internal-id'}
          onChange={(val) =>
            setUserTimezone(val === 'utc-placeholder-internal-id' ? null : val)
          }
          placeholder='Local (Auto)'
          className='w-full max-w-xs'
        />
      </SettingItem>
      <SettingItem
        label='Week starts on'
        description='Choose which day the week begins on.'
      >
        <div className='flex rounded-xl bg-zinc-100 p-1 dark:bg-zinc-800'>
          {weekStartOptions.map((opt) => (
            <button
              key={opt.value}
              onClick={() => setWeekStartsOn(opt.value)}
              className={`rounded-lg px-3 py-1.5 text-xs font-bold transition-all ${weekStartsOn === opt.value ? 'bg-white text-indigo-600 shadow-sm dark:bg-zinc-700 dark:text-indigo-400' : 'text-zinc-500'}`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </SettingItem>
    </SettingPage>
  );
}
