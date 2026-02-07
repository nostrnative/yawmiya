import { useState } from 'react';
import { ParsedCalendar } from '@/lib/nostr-utils';
import { SettingPage } from './shared';
import {
  Calendar as CalendarIcon,
  Check,
  Trash2,
  Edit2,
  Save,
  X,
} from 'lucide-react';

interface CalendarSettingsProps {
  selectedCalendarId: string | null;
  setSelectedCalendarId: (id: string | null) => void;
  calendars: ParsedCalendar[];
  handleDeleteCalendar: (id: string) => void;
  handleUpdateCalendar: (calendar: {
    name: string;
    description?: string;
    identifier: string;
  }) => void;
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
  handleUpdateCalendar,
  newCalName,
  setNewCalName,
  handleCreateCalendar,
  onBack,
  description,
}: CalendarSettingsProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editDesc, setEditDesc] = useState('');

  const startEditing = (cal: ParsedCalendar) => {
    setEditingId(cal.identifier);
    setEditName(cal.name);
    setEditDesc(cal.description || '');
  };

  const cancelEditing = () => {
    setEditingId(null);
    setEditName('');
    setEditDesc('');
  };

  const saveEdit = async () => {
    if (!editingId || !editName.trim()) return;
    await handleUpdateCalendar({
      identifier: editingId,
      name: editName,
      description: editDesc,
    });
    setEditingId(null);
  };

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
            className={`flex cursor-pointer flex-col rounded-2xl border p-4 transition-all ${selectedCalendarId === cal.identifier ? 'border-indigo-600 bg-indigo-50 shadow-sm dark:bg-indigo-900/20' : 'border-zinc-100 bg-white hover:bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-950 dark:hover:bg-zinc-900'}`}
          >
            <div className='flex items-center justify-between'>
              {editingId === cal.identifier ? (
                <div
                  className='flex flex-1 flex-col gap-2 pr-4'
                  onClick={(e) => e.stopPropagation()}
                >
                  <input
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    className='rounded-lg border-zinc-200 bg-white px-3 py-1 text-sm dark:border-zinc-800 dark:bg-zinc-950'
                    placeholder='Calendar name'
                    autoFocus
                  />
                  <textarea
                    value={editDesc}
                    onChange={(e) => setEditDesc(e.target.value)}
                    className='rounded-lg border-zinc-200 bg-white px-3 py-1 text-sm dark:border-zinc-800 dark:bg-zinc-950'
                    placeholder='Description (optional)'
                    rows={2}
                  />
                </div>
              ) : (
                <div className='flex flex-1 flex-col truncate'>
                  <span className='truncate text-sm font-bold'>{cal.name}</span>
                  {cal.description && (
                    <span className='truncate text-xs text-zinc-500'>
                      {cal.description}
                    </span>
                  )}
                </div>
              )}

              <div className='flex items-center gap-2'>
                {editingId === cal.identifier ? (
                  <>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        saveEdit();
                      }}
                      className='p-1 text-green-600 hover:text-green-700'
                    >
                      <Save size={16} />
                    </button>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        cancelEditing();
                      }}
                      className='p-1 text-zinc-400 hover:text-zinc-600'
                    >
                      <X size={16} />
                    </button>
                  </>
                ) : (
                  <>
                    {selectedCalendarId === cal.identifier && (
                      <Check size={16} className='text-indigo-600' />
                    )}
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        startEditing(cal);
                      }}
                      className='p-1 text-zinc-400 hover:text-indigo-600'
                    >
                      <Edit2 size={16} />
                    </button>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDeleteCalendar(cal.identifier);
                      }}
                      className='p-1 text-zinc-400 hover:text-red-500'
                    >
                      <Trash2 size={16} />
                    </button>
                  </>
                )}
              </div>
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
