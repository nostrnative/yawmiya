import { SettingPage, SettingItem } from './shared';
import { Bell, Clock, Activity } from 'lucide-react';

interface NotificationSettingsProps {
  notificationsEnabled: boolean;
  setNotificationsEnabled: (enabled: boolean) => void;
  requestNotificationPermission: () => void;
  reminderInterval: number;
  setReminderInterval: (interval: number) => void;
  subscriptionEnabled: boolean;
  setSubscriptionEnabled: (enabled: boolean) => void;
  subscriptionNotificationEnabled: boolean;
  setSubscriptionNotificationEnabled: (enabled: boolean) => void;
  onBack: () => void;
  description?: string;
}

export function NotificationSettings({
  notificationsEnabled,
  setNotificationsEnabled,
  requestNotificationPermission,
  reminderInterval,
  setReminderInterval,
  subscriptionEnabled,
  setSubscriptionEnabled,
  subscriptionNotificationEnabled,
  setSubscriptionNotificationEnabled,
  onBack,
  description,
}: NotificationSettingsProps) {
  return (
    <SettingPage
      title='Notifications'
      description={description}
      onBack={onBack}
    >
      <SettingItem
        label='Reminders'
        description='Desktop notifications for upcoming events.'
        icon={Bell}
      >
        <button
          onClick={() =>
            notificationsEnabled
              ? setNotificationsEnabled(false)
              : requestNotificationPermission()
          }
          className={`relative h-6 w-11 rounded-full transition-colors ${notificationsEnabled ? 'bg-indigo-600' : 'bg-zinc-200 dark:bg-zinc-800'}`}
        >
          <div
            className={`absolute top-1 h-4 w-4 rounded-full bg-white transition-all ${notificationsEnabled ? 'left-6' : 'left-1'}`}
          />
        </button>
      </SettingItem>
      {notificationsEnabled && (
        <SettingItem
          label='Reminder Interval'
          description='Minutes before event starts.'
          icon={Clock}
        >
          <div className='flex items-center gap-2'>
            <input
              type='number'
              value={reminderInterval}
              onChange={(e) =>
                setReminderInterval(parseInt(e.target.value) || 1)
              }
              className='w-16 rounded-lg bg-zinc-100 px-2 py-1 text-center text-sm font-bold dark:bg-zinc-800'
            />
            <span className='text-[10px] font-black text-zinc-400 uppercase'>
              Min
            </span>
          </div>
        </SettingItem>
      )}
      <SettingItem
        label='Live Updates'
        description='Real-time RSVP status changes.'
        icon={Activity}
      >
        <button
          onClick={() => setSubscriptionEnabled(!subscriptionEnabled)}
          className={`relative h-6 w-11 rounded-full transition-colors ${subscriptionEnabled ? 'bg-indigo-600' : 'bg-zinc-200 dark:bg-zinc-800'}`}
        >
          <div
            className={`absolute top-1 h-4 w-4 rounded-full bg-white transition-all ${subscriptionEnabled ? 'left-6' : 'left-1'}`}
          />
        </button>
      </SettingItem>
      <SettingItem
        label='System Notifications'
        description='Show toasts for new invitations.'
        icon={Bell}
      >
        <button
          onClick={() =>
            setSubscriptionNotificationEnabled(!subscriptionNotificationEnabled)
          }
          disabled={!subscriptionEnabled}
          className={`relative h-6 w-11 rounded-full transition-colors ${subscriptionNotificationEnabled && subscriptionEnabled ? 'bg-green-600' : 'bg-zinc-200 dark:bg-zinc-800'} ${!subscriptionEnabled && 'opacity-50'}`}
        >
          <div
            className={`absolute top-1 h-4 w-4 rounded-full bg-white transition-all ${subscriptionNotificationEnabled && subscriptionEnabled ? 'left-6' : 'left-1'}`}
          />
        </button>
      </SettingItem>
    </SettingPage>
  );
}
