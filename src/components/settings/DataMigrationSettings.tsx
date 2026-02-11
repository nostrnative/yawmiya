import { useState, useMemo } from 'react';
import { SettingPage, SettingItem } from './shared';
import { useEvents } from '@/hooks/useEvents';
import {
  AlertTriangle,
  CheckCircle2,
  RefreshCw,
  ArrowUpCircle,
} from 'lucide-react';
import { useAppStore } from '@/lib/store';
import { CalendarEventRequest } from '@/lib/api';

interface DataMigrationSettingsProps {
  onBack: () => void;
}

export function DataMigrationSettings({ onBack }: DataMigrationSettingsProps) {
  const [isMigrating, setIsMigrating] = useState(false);
  const [migrationStatus, setMigrationStatus] = useState<string | null>(null);

  // Use a wide range to find old events
  const { allEvents, publishEvents } = useEvents(new Date(), 'year');
  const { activePubkey } = useAppStore();

  const eventsToMigrate = useMemo(() => {
    return allEvents.filter((event) => {
      // We only migrate Kind 31923 events that belong to the user
      // and do NOT have a 'D' tag.
      if (event.kind !== 31923 || event.pubkey !== activePubkey) return false;

      const hasDTag = event.rawTags?.some((tag) => tag[0] === 'D');
      return !hasDTag;
    });
  }, [allEvents, activePubkey]);

  const handleMigration = async () => {
    if (eventsToMigrate.length === 0) return;

    setIsMigrating(true);
    setMigrationStatus(`Migrating ${eventsToMigrate.length} events...`);

    try {
      // Map parsed events back to request format for re-publishing
      const requests: CalendarEventRequest[] = eventsToMigrate.map((event) => ({
        title: event.title,
        description: event.description,
        start: event.start,
        end: event.end,
        location: event.location,
        identifier: event.identifier,
        reminder_minutes: event.reminderMinutes,
        is_all_day: event.isAllDay,
        calendar_id: event.calendarIds[0],
        color: event.color,
        p_tags: event.invitees,
        is_private: event.isPrivate,
      }));

      // publishEvents will handle generating the D tags via the updated Rust backend
      await publishEvents(requests);

      setMigrationStatus(
        'Migration successful! Your events now have NIP-52 D tags.'
      );
    } catch (error) {
      console.error('Migration failed:', error);
      setMigrationStatus('Migration failed. Please try again.');
    } finally {
      setIsMigrating(false);
    }
  };

  return (
    <SettingPage
      title='Data Migration'
      description='Update older events to the latest NIP-52 standard.'
      onBack={onBack}
    >
      <div className='space-y-6 py-6'>
        <div className='rounded-2xl border border-amber-100 bg-amber-50 p-4 dark:border-amber-900/30 dark:bg-amber-950/30'>
          <div className='flex gap-3'>
            <AlertTriangle className='h-5 w-5 shrink-0 text-amber-600' />
            <div className='space-y-1'>
              <h4 className='text-sm font-bold text-amber-900 dark:text-amber-200'>
                Action Required
              </h4>
              <p className='text-xs leading-relaxed text-amber-700 dark:text-amber-400'>
                NIP-52 now requires a{' '}
                <code className='rounded bg-amber-100 px-1 dark:bg-amber-900'>
                  D
                </code>{' '}
                tag for time-based events to improve filtering. Older events
                without this tag may not appear in future versions of the app.
              </p>
            </div>
          </div>
        </div>

        <SettingItem
          label='NIP-52 Migration'
          description={
            eventsToMigrate.length > 0
              ? `Found ${eventsToMigrate.length} events needing update.`
              : 'All your events are up to date.'
          }
          icon={ArrowUpCircle}
        >
          {eventsToMigrate.length > 0 &&
            !migrationStatus?.includes('successful') && (
              <button
                onClick={handleMigration}
                disabled={isMigrating}
                className='flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white transition-colors hover:bg-indigo-500 disabled:opacity-50'
              >
                {isMigrating ? (
                  <RefreshCw size={14} className='animate-spin' />
                ) : (
                  <ArrowUpCircle size={14} />
                )}
                Update Now
              </button>
            )}
          {migrationStatus?.includes('successful') && (
            <div className='flex items-center gap-2 text-green-600 dark:text-green-400'>
              <CheckCircle2 size={16} />
              <span className='text-xs font-bold'>Done</span>
            </div>
          )}
        </SettingItem>

        {migrationStatus && (
          <p
            className={`px-2 text-xs font-medium ${
              migrationStatus.includes('failed')
                ? 'text-red-500'
                : 'text-zinc-500'
            }`}
          >
            {migrationStatus}
          </p>
        )}

        <div className='border-t border-zinc-100 pt-4 dark:border-zinc-800'>
          <p className='text-[10px] leading-relaxed text-zinc-400'>
            Note: This process re-publishes your events with the new tags.
            Relays will see these as updates to your existing events.
          </p>
        </div>
      </div>
    </SettingPage>
  );
}
