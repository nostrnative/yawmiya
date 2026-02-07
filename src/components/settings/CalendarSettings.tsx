import { SettingPage } from './shared';
import { Calendar as CalendarIcon, Check, Trash2 } from 'lucide-react';

interface CalendarSettingsProps {
  selectedCalendarId: string | null;
  setSelectedCalendarId: (id: string | null) => void;
  calendars: any[];
  handleDeleteCalendar: (id: string) => void;
  newCalName: string;
  setNewCalName: (name: string) => void;
  handleCreateCalendar: () => void;
  onBack: () => void;
  description?: string;
}

export function CalendarSettings({
  selectedCalendarId,
  setSelectedCalendarId,
  calendars,
  handleDeleteCalendar,
  newCalName,
  setNewCalName,
  handleCreateCalendar,
  onBack,
  description,
}: CalendarSettingsProps) {
  return (
    <SettingPage title='Calendars' description={description} onBack={onBack}>
      <div className='space-y-3 py-6'>
        <div
          onClick={() => setSelectedCalendarId(null)}
          className={`flex cursor-pointer items-center justify-between rounded-2xl border p-4 transition-all ${selectedCalendarId === null ? 'border-indigo-600 bg-indigo-50 shadow-sm dark:bg-indigo-900/20' : 'border-zinc-100 bg-white hover:bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-950 dark:hover:bg-zinc-900'}`}
        >
          <div className='flex items-center gap-3'>
            <CalendarIcon size={18} className='text-zinc-400' />
            <span className='text-sm font-bold'>Default Calendar</span>
          </div>
          {selectedCalendarId === null && (
            <Check size={16} className='text-indigo-600' />
          )}
        </div>
        {calendars.map((cal) => (
          <div
            key={cal.identifier}
            onClick={() => setSelectedCalendarId(cal.identifier)}
            className={`flex cursor-pointer items-center justify-between rounded-2xl border p-4 transition-all ${selectedCalendarId === cal.identifier ? 'border-indigo-600 bg-indigo-50 shadow-sm dark:bg-indigo-900/20' : 'border-zinc-100 bg-white hover:bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-950 dark:hover:bg-zinc-900'}`}
          >
            <span className='truncate text-sm font-bold'>{cal.name}</span>
            <div className='flex items-center gap-2'>
              {selectedCalendarId === cal.identifier && (
                <Check size={16} className='text-indigo-600' />
              )}
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  handleDeleteCalendar(cal.identifier);
                }}
                className='p-1 text-zinc-400 hover:text-red-500'
              >
                <Trash2 size={16} />
              </button>
            </div>
          </div>
        ))}
      </div>
      <div className='py-6'>
        <div className='flex gap-2 rounded-2xl border border-zinc-100 bg-zinc-50 p-2 dark:border-zinc-800 dark:bg-zinc-900/30'>
          <input
            value={newCalName}
            onChange={(e) => setNewCalName(e.target.value)}
            placeholder='New calendar...'
            className='flex-1 rounded-xl border-none bg-white px-4 py-2 text-sm ring-1 ring-zinc-200 dark:bg-zinc-950 dark:ring-zinc-800'
          />
          <button
            onClick={handleCreateCalendar}
            disabled={!newCalName.trim()}
            className='rounded-xl bg-zinc-900 px-5 py-2 text-sm font-bold text-white disabled:opacity-50 dark:bg-zinc-50 dark:text-zinc-900'
          >
            Create
          </button>
        </div>
      </div>
    </SettingPage>
  );
}
