import { SettingPage, SettingItem } from './shared';

interface AppearanceSettingsProps {
  theme: 'light' | 'dark' | 'system';
  setTheme: (theme: 'light' | 'dark' | 'system') => void;
  onBack: () => void;
  description?: string;
}

export function AppearanceSettings({
  theme,
  setTheme,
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
    </SettingPage>
  );
}
