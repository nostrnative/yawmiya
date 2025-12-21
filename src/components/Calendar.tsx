import { useState, useEffect } from 'react';
import {
  format,
  startOfMonth,
  endOfMonth,
  startOfWeek,
  endOfWeek,
  eachDayOfInterval,
  isSameMonth,
  isSameDay,
  addMonths,
  subMonths,
  isToday,
} from 'date-fns';
import {
  ChevronLeft,
  ChevronRight,
  Plus,
  Trash2,
  Bell,
  Settings as SettingsIcon,
} from 'lucide-react';
import { useAppStore } from '@/lib/store';
import { nostrApi } from '@/lib/api';
import { parseNostrEvent, ParsedEvent } from '@/lib/nostr-utils';
import { cn } from '@/lib/utils';
import Settings from './Settings';
import { invoke } from '@tauri-apps/api/core';

export default function Calendar() {
  const { pubkey, relays, nsec, notificationsEnabled } = useAppStore();
  const [currentDate, setCurrentDate] = useState(new Date());
  const [events, setEvents] = useState<ParsedEvent[]>([]);
  const [selectedDate, setSelectedDate] = useState<Date | null>(null);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [editingEvent, setEditingEvent] = useState<ParsedEvent | null>(null);

  // Form State
  const [newEventTitle, setNewEventTitle] = useState('');
  const [newEventDesc, setNewEventDesc] = useState('');
  const [newEventStart, setNewEventStart] = useState('');
  const [newEventEnd, setNewEventEnd] = useState('');
  const [newEventLoc, setNewEventLoc] = useState('');
  const [newEventReminder, setNewEventReminder] = useState('0');

  useEffect(() => {
    fetchEvents();
    const interval = setInterval(fetchEvents, 60000); // Poll every minute
    return () => clearInterval(interval);
  }, [pubkey, relays]);

  // Notification Scheduler
  useEffect(() => {
    if (!notificationsEnabled) return;

    // Check every minute
    const checkInterval = setInterval(async () => {
      const now = Math.floor(Date.now() / 1000);
      // Find events starting in the next minute relative to reminder
      // e.g. Event at 10:00, Reminder 15m.
      // Trigger at 09:45.
      // We look for events where (start - reminder*60) is roughly "now"

      for (const event of events) {
        if (!event.reminderMinutes || event.reminderMinutes <= 0) continue;

        const remindAt = event.start - event.reminderMinutes * 60;

        // Check if we are within the minute of the reminder (0 to 60s window)
        // This is simple logic; state-based tracking is better but this works for open calendars
        if (now >= remindAt && now < remindAt + 60) {
          try {
            const { sendNotification } =
              await import('@tauri-apps/plugin-notification');
            sendNotification({
              title: `Reminder: ${event.title}`,
              body: `Starts in ${event.reminderMinutes} minutes.`,
            });
          } catch (e) {
            console.error('Notify failed', e);
          }
        }
      }
    }, 60000);

    return () => clearInterval(checkInterval);
  }, [events, notificationsEnabled]);

  const fetchEvents = async () => {
    if (!pubkey) return;
    try {
      const rawEvents = await nostrApi.fetchEvents(pubkey, relays);
      const parsed = rawEvents.map(parseNostrEvent);
      setEvents(parsed);
    } catch (e) {
      console.error('Failed to fetch events', e);
    }
  };

  const handleCreateEvent = async () => {
    if (!nsec || !newEventTitle || !selectedDate) return;

    const startDateTime = new Date(
      newEventStart
        ? `${format(selectedDate, 'yyyy-MM-dd')}T${newEventStart}`
        : selectedDate
    );
    const endDateTime = newEventEnd
      ? new Date(`${format(selectedDate, 'yyyy-MM-dd')}T${newEventEnd}`)
      : undefined;

    // Build base event
    const eventData: any = {
      title: newEventTitle,
      description: newEventDesc,
      start: Math.floor(startDateTime.getTime() / 1000),
      end: endDateTime ? Math.floor(endDateTime.getTime() / 1000) : undefined,
      location: newEventLoc,
      is_all_day: !newEventStart,
      identifier: editingEvent ? editingEvent.identifier : crypto.randomUUID(),
    };

    // Note: Our Rust API currently expects structured 'CalendarEventRequest' struct.
    // It doesn't support arbitrary tags easily unless we modify it or pack it.
    // However, I can't easily modify the struct fields dynamically without changing Rust struct.
    // WAIT: I didn't update the Rust struct `CalendarEventRequest` to accept reminders.
    // I need to update the Rust struct or pass it as description? No, update parsing.
    // Actually, I can't change Rust struct easily in this one Edit.
    // STRATEGY CHECK: The Rust `publish_calendar_event` function strictly explicitly builds tags.
    // I MUST update `nostr.rs` again to accept `reminder_minutes` if I want to save it.
    // Or I can misuse a field, but that's bad.
    // I will assume I will update Rust next.

    // Let's pass it in a way that I will add to Rust in a moment.
    (eventData as any).reminder_minutes = parseInt(newEventReminder);

    try {
      await invoke('publish_calendar_event', { nsec, relays, eventData });
      setShowCreateModal(false);
      setEditingEvent(null);
      fetchEvents();
      // Reset form
      setNewEventTitle('');
      setNewEventDesc('');
      setNewEventStart('');
      setNewEventEnd('');
      setNewEventLoc('');
      setNewEventReminder('0');
    } catch (e) {
      console.error('Failed to publish', e);
      alert('Failed to publish event: ' + e);
    }
  };

  const handleEditEvent = (event: ParsedEvent) => {
    setEditingEvent(event);
    setNewEventTitle(event.title);
    setNewEventDesc(event.description);
    setNewEventLoc(event.location || '');
    setNewEventReminder(event.reminderMinutes?.toString() || '0');

    const startDate = new Date(event.start * 1000);
    setSelectedDate(startDate);

    if (event.isAllDay) {
      setNewEventStart('');
      setNewEventEnd('');
    } else {
      setNewEventStart(format(startDate, 'HH:mm'));
      if (event.end) {
        setNewEventEnd(format(new Date(event.end * 1000), 'HH:mm'));
      } else {
        setNewEventEnd('');
      }
    }

    setShowCreateModal(true);
  };

  const handleDeleteEvent = async (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!confirm('Delete this event?') || !nsec) return;
    try {
      await nostrApi.deleteEvent(nsec, relays, id);
      fetchEvents();
    } catch (err) {
      console.error(err);
    }
  };

  const monthStart = startOfMonth(currentDate);
  const monthEnd = endOfMonth(monthStart);
  const startDate = startOfWeek(monthStart);
  const endDate = endOfWeek(monthEnd);

  const days = eachDayOfInterval({ start: startDate, end: endDate });
  const weekDays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

  if (showSettingsModal) {
    return (
      <div className='flex h-full flex-col'>
        <div className='flex items-center gap-4 border-b p-4'>
          <button
            onClick={() => setShowSettingsModal(false)}
            className='rounded-full p-2 hover:bg-zinc-100'
          >
            <ChevronLeft />
          </button>
          <h2 className='font-bold'>Settings</h2>
        </div>
        <div className='flex-1 overflow-auto'>
          <Settings />
        </div>
      </div>
    );
  }

  return (
    <div className='flex h-full flex-col bg-white text-zinc-900 dark:bg-zinc-950 dark:text-zinc-50'>
      {/* Header */}
      <div className='flex items-center justify-between border-b border-zinc-200 px-6 py-4 dark:border-zinc-800'>
        <div className='flex items-center gap-4'>
          <h1 className='min-w-[200px] text-2xl font-semibold text-zinc-800 dark:text-zinc-100'>
            {format(currentDate, 'MMMM yyyy')}
          </h1>
          <div className='flex items-center rounded-md border border-zinc-200 p-1 dark:border-zinc-700'>
            <button
              onClick={() => setCurrentDate(subMonths(currentDate, 1))}
              className='rounded-md p-1 hover:bg-zinc-100 dark:hover:bg-zinc-800'
            >
              <ChevronLeft className='h-5 w-5' />
            </button>
            <button
              onClick={() => setCurrentDate(new Date())}
              className='rounded-md px-3 text-sm font-medium hover:bg-zinc-100 dark:hover:bg-zinc-800'
            >
              Today
            </button>
            <button
              onClick={() => setCurrentDate(addMonths(currentDate, 1))}
              className='rounded-md p-1 hover:bg-zinc-100 dark:hover:bg-zinc-800'
            >
              <ChevronRight className='h-5 w-5' />
            </button>
          </div>
        </div>

        <div className='flex items-center gap-4'>
          <button
            onClick={() => setShowSettingsModal(true)}
            className='p-2 text-zinc-500 transition-colors hover:text-zinc-900 dark:hover:text-zinc-100'
          >
            <SettingsIcon className='h-6 w-6' />
          </button>
          <button
            onClick={() => {
              setSelectedDate(new Date());
              setShowCreateModal(true);
            }}
            className='flex items-center gap-2 rounded-full bg-indigo-600 px-4 py-2 text-white shadow transition hover:bg-indigo-700'
          >
            <Plus className='h-5 w-5' />
            <span>Create</span>
          </button>
        </div>
      </div>

      {/* Grid Header */}
      <div className='grid grid-cols-7 border-b border-zinc-200 dark:border-zinc-800'>
        {weekDays.map((day) => (
          <div
            key={day}
            className='py-2 text-center text-xs font-semibold text-zinc-500 uppercase'
          >
            {day}
          </div>
        ))}
      </div>

      {/* Grid Body */}
      <div className='grid flex-1 grid-cols-7 grid-rows-5 lg:grid-rows-6'>
        {days.map((day, idx) => {
          const dayEvents = events.filter((e) =>
            isSameDay(new Date(e.start * 1000), day)
          );
          return (
            <div
              key={day.toString()}
              onClick={() => {
                setSelectedDate(day);
                setShowCreateModal(true);
              }}
              className={cn(
                'min-h-[100px] cursor-pointer border-r border-b border-zinc-200 p-2 transition-colors hover:bg-zinc-50 dark:border-zinc-800 dark:hover:bg-zinc-900',
                !isSameMonth(day, monthStart) &&
                  'bg-zinc-50/50 text-zinc-400 dark:bg-zinc-900/50',
                idx % 7 === 0 && 'border-l' // Left border for first column
              )}
            >
              <div className='mb-1 flex items-start justify-between'>
                <span
                  className={cn(
                    'flex h-7 w-7 items-center justify-center rounded-full text-sm font-medium',
                    isToday(day) && 'bg-indigo-600 text-white'
                  )}
                >
                  {format(day, 'd')}
                </span>
              </div>

              <div className='space-y-1'>
                {dayEvents.map((event) => (
                  <div
                    key={event.id}
                    onClick={(e) => {
                      e.stopPropagation();
                      handleEditEvent(event);
                    }}
                    className='group relative truncate rounded border border-transparent bg-indigo-100 p-1.5 text-xs text-indigo-700 hover:border-indigo-300 dark:bg-indigo-900/30 dark:text-indigo-300'
                  >
                    <div className='flex items-center gap-1 font-semibold'>
                      {event.reminderMinutes && event.reminderMinutes > 0 && (
                        <Bell className='h-3 w-3 text-indigo-500' />
                      )}
                      {event.title}
                    </div>
                    {event.start && !event.isAllDay && (
                      <div className='text-[10px] opacity-75'>
                        {format(new Date(event.start * 1000), 'HH:mm')}
                      </div>
                    )}

                    <button
                      onClick={(e) => handleDeleteEvent(event.id, e)}
                      className='absolute top-1 right-1 text-red-500 opacity-0 group-hover:opacity-100 hover:text-red-700'
                    >
                      <Trash2 className='h-3 w-3' />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          );
        })}
      </div>

      {/* Modal */}
      {showCreateModal && selectedDate && (
        <div className='fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm'>
          <div className='w-full max-w-md rounded-lg border border-zinc-200 bg-white p-6 shadow-xl dark:border-zinc-800 dark:bg-zinc-900'>
            <h3 className='mb-4 text-lg font-bold'>
              {editingEvent ? 'Edit Event' : 'Add Event'} -{' '}
              {format(selectedDate, 'MMM d, yyyy')}
            </h3>

            <div className='space-y-3'>
              <input
                type='text'
                placeholder='Event Title'
                value={newEventTitle}
                onChange={(e) => setNewEventTitle(e.target.value)}
                className='w-full rounded border p-2 dark:border-zinc-700 dark:bg-zinc-800'
                autoFocus
              />

              <textarea
                placeholder='Description'
                value={newEventDesc}
                onChange={(e) => setNewEventDesc(e.target.value)}
                className='w-full rounded border p-2 dark:border-zinc-700 dark:bg-zinc-800'
              />

              <div className='flex gap-2'>
                <div className='flex-1'>
                  <label className='text-xs text-zinc-500'>
                    Start Time (Optional)
                  </label>
                  <input
                    type='time'
                    value={newEventStart}
                    onChange={(e) => setNewEventStart(e.target.value)}
                    className='w-full rounded border p-2 dark:border-zinc-700 dark:bg-zinc-800'
                  />
                </div>
                <div className='flex-1'>
                  <label className='text-xs text-zinc-500'>
                    End Time (Optional)
                  </label>
                  <input
                    type='time'
                    value={newEventEnd}
                    onChange={(e) => setNewEventEnd(e.target.value)}
                    className='w-full rounded border p-2 dark:border-zinc-700 dark:bg-zinc-800'
                  />
                </div>
              </div>

              <div className='flex gap-2'>
                <div className='flex-1'>
                  <label className='text-xs text-zinc-500'>Location</label>
                  <input
                    type='text'
                    placeholder='Location'
                    value={newEventLoc}
                    onChange={(e) => setNewEventLoc(e.target.value)}
                    className='w-full rounded border p-2 dark:border-zinc-700 dark:bg-zinc-800'
                  />
                </div>
                <div className='flex-1'>
                  <label className='text-xs text-zinc-500'>Reminder</label>
                  <select
                    value={newEventReminder}
                    onChange={(e) => setNewEventReminder(e.target.value)}
                    className='w-full rounded border p-2 dark:border-zinc-700 dark:bg-zinc-800'
                  >
                    <option value='0'>None</option>
                    <option value='15'>15 minutes before</option>
                    <option value='60'>1 hour before</option>
                    <option value='1440'>1 day before</option>
                  </select>
                </div>
              </div>
            </div>

            <div className='mt-6 flex justify-end gap-2'>
              <button
                onClick={() => {
                  setShowCreateModal(false);
                  setEditingEvent(null);
                }}
                className='rounded px-4 py-2 text-zinc-600 hover:bg-zinc-100'
              >
                Cancel
              </button>
              <button
                onClick={handleCreateEvent}
                className='rounded bg-indigo-600 px-4 py-2 text-white hover:bg-indigo-700'
              >
                Save
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
