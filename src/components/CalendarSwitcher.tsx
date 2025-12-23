import { useState } from 'react';
import { useCalendars } from '@/hooks/useCalendars';
import { useAppStore } from '@/lib/store';
import { Plus, Trash2, Calendar as CalendarIcon, X } from 'lucide-react';
import { cn } from '@/lib/utils';

export default function CalendarSwitcher() {
  const { calendars, createCalendar, deleteCalendar } = useCalendars();
  const { selectedCalendarId, setSelectedCalendarId } = useAppStore();
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newCalName, setNewCalName] = useState('');
  const [newCalDesc, setNewCalDesc] = useState('');

  const handleCreate = async () => {
    if (!newCalName.trim()) return;
    try {
      await createCalendar({
        name: newCalName,
        description: newCalDesc,
        identifier: crypto.randomUUID(),
      });
      setShowCreateModal(false);
      setNewCalName('');
      setNewCalDesc('');
    } catch (e) {
      console.error(e);
    }
  };

  const handleDelete = async (identifier: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!confirm('Delete this calendar?')) return;
    try {
      await deleteCalendar(identifier);
      if (selectedCalendarId === identifier) {
        setSelectedCalendarId(null);
      }
    } catch (e) {
      console.error(e);
    }
  };

  return (
    <div className='flex flex-col gap-2 p-2'>
      <div className='flex items-center justify-between px-2 py-1'>
        <span className='text-xs font-semibold text-zinc-500 uppercase'>
          Calendars
        </span>
        <button
          onClick={() => setShowCreateModal(true)}
          className='rounded-md p-1 hover:bg-zinc-100 dark:hover:bg-zinc-800'
        >
          <Plus className='h-4 w-4' />
        </button>
      </div>

      <div className='flex flex-col gap-1'>
        <button
          onClick={() => setSelectedCalendarId(null)}
          className={cn(
            'flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors',
            selectedCalendarId === null
              ? 'bg-indigo-50 text-indigo-600 dark:bg-indigo-900/20 dark:text-indigo-400'
              : 'text-zinc-600 hover:bg-zinc-50 dark:text-zinc-400 dark:hover:bg-zinc-800/50'
          )}
        >
          <CalendarIcon className='h-4 w-4' />
          <span>All Events</span>
        </button>

        {calendars.map((cal) => (
          <button
            key={cal.identifier}
            onClick={() => setSelectedCalendarId(cal.identifier)}
            className={cn(
              'group flex items-center justify-between rounded-lg px-3 py-2 text-sm font-medium transition-colors',
              selectedCalendarId === cal.identifier
                ? 'bg-indigo-50 text-indigo-600 dark:bg-indigo-900/20 dark:text-indigo-400'
                : 'text-zinc-600 hover:bg-zinc-50 dark:text-zinc-400 dark:hover:bg-zinc-800/50'
            )}
          >
            <div className='flex items-center gap-3 truncate'>
              <div className='h-2 w-2 rounded-full bg-indigo-500' />
              <span className='truncate'>{cal.name}</span>
            </div>
            <button
              onClick={(e) => handleDelete(cal.identifier, e)}
              className='opacity-0 transition-opacity group-hover:opacity-100 hover:text-red-500'
            >
              <Trash2 className='h-3.5 w-3.5' />
            </button>
          </button>
        ))}
      </div>

      {showCreateModal && (
        <div className='fixed inset-0 z-[60] flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm'>
          <div className='w-full max-w-sm rounded-xl bg-white p-6 shadow-xl dark:bg-zinc-900'>
            <div className='mb-4 flex items-center justify-between'>
              <h3 className='text-lg font-semibold'>New Calendar</h3>
              <button onClick={() => setShowCreateModal(false)}>
                <X className='h-5 w-5' />
              </button>
            </div>
            <div className='space-y-4'>
              <div>
                <label className='mb-1 block text-sm font-medium'>Name</label>
                <input
                  type='text'
                  value={newCalName}
                  onChange={(e) => setNewCalName(e.target.value)}
                  className='w-full rounded-lg border border-zinc-200 p-2 dark:border-zinc-700 dark:bg-zinc-800'
                  placeholder='Work, Personal, etc.'
                  autoFocus
                />
              </div>
              <div>
                <label className='mb-1 block text-sm font-medium'>
                  Description
                </label>
                <textarea
                  value={newCalDesc}
                  onChange={(e) => setNewCalDesc(e.target.value)}
                  className='w-full rounded-lg border border-zinc-200 p-2 dark:border-zinc-700 dark:bg-zinc-800'
                  placeholder='Short description...'
                  rows={2}
                />
              </div>
              <button
                onClick={handleCreate}
                disabled={!newCalName.trim()}
                className='w-full rounded-lg bg-indigo-600 py-2 font-medium text-white hover:bg-indigo-700 disabled:opacity-50'
              >
                Create
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
