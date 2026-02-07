import { SettingPage, SettingItem } from './shared';
import { Shield, X, LogOut } from 'lucide-react';

interface PrivacySettingsProps {
  onlyContacts: boolean;
  setOnlyContacts: (enabled: boolean) => void;
  hideDeclinedEvents: boolean;
  setHideDeclinedEvents: (enabled: boolean) => void;
  logout: () => void;
  onBack: () => void;
  description?: string;
}

export function PrivacySettings({
  onlyContacts,
  setOnlyContacts,
  hideDeclinedEvents,
  setHideDeclinedEvents,
  logout,
  onBack,
  description,
}: PrivacySettingsProps) {
  return (
    <SettingPage
      title='Privacy & Safety'
      description={description}
      onBack={onBack}
    >
      <SettingItem
        label='Contact Filtering'
        description='Only show events from users you follow.'
        icon={Shield}
      >
        <button
          onClick={() => setOnlyContacts(!onlyContacts)}
          className={`relative h-6 w-11 rounded-full transition-colors ${onlyContacts ? 'bg-indigo-600' : 'bg-zinc-200 dark:bg-zinc-800'}`}
        >
          <div
            className={`absolute top-1 h-4 w-4 rounded-full bg-white transition-all ${onlyContacts ? 'left-6' : 'left-1'}`}
          />
        </button>
      </SettingItem>
      <SettingItem
        label='Hide Declined'
        description='Hide events you have declined.'
        icon={X}
      >
        <button
          onClick={() => setHideDeclinedEvents(!hideDeclinedEvents)}
          className={`relative h-6 w-11 rounded-full transition-colors ${hideDeclinedEvents ? 'bg-indigo-600' : 'bg-zinc-200 dark:bg-zinc-800'}`}
        >
          <div
            className={`absolute top-1 h-4 w-4 rounded-full bg-white transition-all ${hideDeclinedEvents ? 'left-6' : 'left-1'}`}
          />
        </button>
      </SettingItem>
      <div className='flex flex-col items-center gap-4 py-12'>
        <div className='flex h-16 w-16 items-center justify-center rounded-3xl bg-red-100 text-red-600 dark:bg-red-950/30'>
          <LogOut size={32} />
        </div>
        <div className='space-y-1 text-center'>
          <h4 className='text-lg font-black text-red-600'>Danger Zone</h4>
          <p className='max-w-xs text-xs text-zinc-500'>
            Logging out will clear your local session. Make sure you have your
            keys backed up.
          </p>
        </div>
        <button
          onClick={logout}
          className='rounded-2xl bg-red-600 px-10 py-4 text-sm font-black text-white shadow-xl shadow-red-500/20 transition-all hover:bg-red-500'
        >
          LOGOUT
        </button>
      </div>
    </SettingPage>
  );
}
