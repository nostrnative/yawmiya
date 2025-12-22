import { useState, useEffect } from 'react';
import {
  format,
  startOfMonth,
  endOfMonth,
  startOfWeek,
  endOfWeek,
  eachDayOfInterval,
  isSameMonth,
  addMonths,
  subMonths,
  isToday,
  startOfDay,
  isSameDay,
} from 'date-fns';
import {
  ChevronLeft,
  ChevronRight,
  Plus,
  Trash2,
  Bell,
  Settings as SettingsIcon,
  Menu,
  X,
} from 'lucide-react';
import { useAppStore } from '@/lib/store';
import { nostrApi } from '@/lib/api';
import { parseNostrEvent, ParsedEvent } from '@/lib/nostr-utils';
import { cn } from '@/lib/utils';
import Settings from './Settings';
import { invoke } from '@tauri-apps/api/core';

// Color palette for events
const EVENT_COLORS = [
  {
    bg: 'bg-blue-100',
    text: 'text-blue-700',
    border: 'border-blue-300',
    darkBg: 'dark:bg-blue-900/30',
    darkText: 'dark:text-blue-300',
  },
  {
    bg: 'bg-green-100',
    text: 'text-green-700',
    border: 'border-green-300',
    darkBg: 'dark:bg-green-900/30',
    darkText: 'dark:text-green-300',
  },
  {
    bg: 'bg-purple-100',
    text: 'text-purple-700',
    border: 'border-purple-300',
    darkBg: 'dark:bg-purple-900/30',
    darkText: 'dark:text-purple-300',
  },
  {
    bg: 'bg-red-100',
    text: 'text-red-700',
    border: 'border-red-300',
    darkBg: 'dark:bg-red-900/30',
    darkText: 'dark:text-red-300',
  },
  {
    bg: 'bg-orange-100',
    text: 'text-orange-700',
    border: 'border-orange-300',
    darkBg: 'dark:bg-orange-900/30',
    darkText: 'dark:text-orange-300',
  },
  {
    bg: 'bg-teal-100',
    text: 'text-teal-700',
    border: 'border-teal-300',
    darkBg: 'dark:bg-teal-900/30',
    darkText: 'dark:text-teal-300',
  },
  {
    bg: 'bg-pink-100',
    text: 'text-pink-700',
    border: 'border-pink-300',
    darkBg: 'dark:bg-pink-900/30',
    darkText: 'dark:text-pink-300',
  },
  {
    bg: 'bg-indigo-100',
    text: 'text-indigo-700',
    border: 'border-indigo-300',
    darkBg: 'dark:bg-indigo-900/30',
    darkText: 'dark:text-indigo-300',
  },
];

// Generate consistent color for an event based on its ID
function getEventColor(eventId: string) {
  let hash = 0;
  for (let i = 0; i < eventId.length; i++) {
    const char = eventId.charCodeAt(i);
    hash = (hash << 5) - hash + char;
    hash = hash & hash; // Convert to 32-bit integer
  }
  const index = Math.abs(hash) % EVENT_COLORS.length;
  return EVENT_COLORS[index];
}

// Event layout calculation for consistent multi-day positioning
function calculateEventLayout(events: ParsedEvent[], days: Date[]) {
  const eventLayout = new Map<string, { level: number; color: any }>();
  const dayEventLevels = new Map<string, Set<number>>();

  // Initialize day tracking
  days.forEach((day) => {
    dayEventLevels.set(day.toDateString(), new Set());
  });

  // Sort events by start date, then by duration (longer events first)
  const sortedEvents = [...events].sort((a, b) => {
    const aStart = new Date(a.start * 1000).getTime();
    const bStart = new Date(b.start * 1000).getTime();
    if (aStart !== bStart) return aStart - bStart;

    const aDuration = (a.end || a.start) - a.start;
    const bDuration = (b.end || b.start) - b.start;
    return bDuration - aDuration;
  });

  // Assign levels to events
  sortedEvents.forEach((event) => {
    const eventStart = startOfDay(new Date(event.start * 1000));
    const eventEnd = event.end
      ? startOfDay(new Date(event.end * 1000))
      : eventStart;
    const color = getEventColor(event.id);

    // Find the lowest available level across all days of this event
    let level = 0;
    let levelFound = false;

    while (!levelFound) {
      let levelAvailable = true;

      // Check if this level is available on all days of the event
      for (
        let d = new Date(eventStart);
        d <= eventEnd;
        d.setDate(d.getDate() + 1)
      ) {
        const dayKey = d.toDateString();
        const dayLevels = dayEventLevels.get(dayKey);
        if (dayLevels && dayLevels.has(level)) {
          levelAvailable = false;
          break;
        }
      }

      if (levelAvailable) {
        // Reserve this level for all days of the event
        for (
          let d = new Date(eventStart);
          d <= eventEnd;
          d.setDate(d.getDate() + 1)
        ) {
          const dayKey = d.toDateString();
          const dayLevels = dayEventLevels.get(dayKey);
          if (dayLevels) {
            dayLevels.add(level);
          }
        }
        levelFound = true;
      } else {
        level++;
      }
    }

    eventLayout.set(event.id, { level, color });
  });

  return eventLayout;
}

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
  const [newEventStartDate, setNewEventStartDate] = useState('');
  const [newEventStart, setNewEventStart] = useState('');
  const [newEventEndDate, setNewEventEndDate] = useState('');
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
      // Deduplicate: Keep only the latest event for each identifier
      const uniqueEventsMap = parsed.reduce(
        (acc, event) => {
          if (
            !acc[event.identifier] ||
            event.createdAt > acc[event.identifier].createdAt
          ) {
            acc[event.identifier] = event;
          }
          return acc;
        },
        {} as Record<string, ParsedEvent>
      );

      setEvents(Object.values(uniqueEventsMap));
    } catch (e) {
      console.error('Failed to fetch events', e);
    }
  };

  const resetForm = () => {
    setNewEventTitle('');
    setNewEventDesc('');
    setNewEventStartDate('');
    setNewEventStart('');
    setNewEventEndDate('');
    setNewEventEnd('');
    setNewEventLoc('');
    setNewEventReminder('0');
    setEditingEvent(null);
  };

  const handleOpenCreateModal = (date: Date) => {
    resetForm();
    setSelectedDate(date);
    setNewEventStartDate(format(date, 'yyyy-MM-dd'));
    setNewEventEndDate(format(date, 'yyyy-MM-dd'));
    setShowCreateModal(true);
  };

  const handleCreateEvent = async () => {
    if (!nsec || !newEventTitle || !newEventStartDate) return;

    try {
      const startDateTime = new Date(
        newEventStart
          ? `${newEventStartDate}T${newEventStart}`
          : `${newEventStartDate}T00:00:00`
      );

      let endDateTime: Date | undefined;
      // If end date is provided
      if (newEventEndDate) {
        if (newEventEnd) {
          endDateTime = new Date(`${newEventEndDate}T${newEventEnd}`);
        } else {
          // Date provided but no time.
          // If All Day -> Start of the day (since start is also start of day)
          // Actually, if we want it to include that day, and strict inequality is used...
          // But our display logic uses startOfDay.
          // Let's rely on Time.
          if (!newEventStart) {
            // All-day: usually means inclusive of that date.
            // If we set it to T00:00:00, then startOfDay(end) == that day.
            // Range check day >= start && day <= end works.
            endDateTime = new Date(`${newEventEndDate}T00:00:00`);
          } else {
            // Not all day, but no end time?
            // "Until End of EndDate"
            endDateTime = new Date(`${newEventEndDate}T23:59:59`);
          }
        }
      }

      // Build base event
      const eventData: any = {
        title: newEventTitle,
        description: newEventDesc,
        start: Math.floor(startDateTime.getTime() / 1000),
        end: endDateTime ? Math.floor(endDateTime.getTime() / 1000) : undefined,
        location: newEventLoc,
        is_all_day: !newEventStart,
        identifier: editingEvent
          ? editingEvent.identifier
          : crypto.randomUUID(),
      };

      // Let's pass it in a way that I will add to Rust in a moment.
      (eventData as any).reminder_minutes = parseInt(newEventReminder);

      await invoke('publish_calendar_event', { nsec, relays, eventData });
      setShowCreateModal(false);
      resetForm();
      fetchEvents();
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
    setNewEventStartDate(format(startDate, 'yyyy-MM-dd'));

    if (event.isAllDay) {
      setNewEventStart('');
      setNewEventEnd('');
      // For all day, start date is important. End date?
      // Typically single day or range.
      if (event.end) {
        setNewEventEndDate(format(new Date(event.end * 1000), 'yyyy-MM-dd'));
      } else {
        setNewEventEndDate(format(startDate, 'yyyy-MM-dd'));
      }
    } else {
      setNewEventStart(format(startDate, 'HH:mm'));
      if (event.end) {
        const endDate = new Date(event.end * 1000);
        setNewEventEndDate(format(endDate, 'yyyy-MM-dd'));
        setNewEventEnd(format(endDate, 'HH:mm'));
      } else {
        setNewEventEndDate(format(startDate, 'yyyy-MM-dd'));
        setNewEventEnd('');
      }
    }

    setShowCreateModal(true);
  };

  const handleDeleteEvent = async (id: string) => {
    if (!confirm('Delete this event?') || !nsec) return;
    try {
      await nostrApi.deleteEvent(nsec, relays, id);
      setShowCreateModal(false);
      resetForm();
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

  // Calculate event layout for consistent positioning
  const eventLayout = calculateEventLayout(events, days);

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
      {/* Header - Mobile First */}
      <div className='sticky top-0 z-40 border-b border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-950'>
        {/* Mobile Header */}
        <div className='flex items-center justify-between px-4 py-3 sm:hidden'>
          <div className='flex items-center gap-3'>
            <img
              src='/icon.png'
              alt='Logo'
              className='h-8 w-8 rounded-xl shadow-sm'
            />
            <h1 className='text-lg font-semibold text-zinc-800 dark:text-zinc-100'>
              {format(currentDate, 'MMM yyyy')}
            </h1>
          </div>

          <div className='flex items-center gap-2'>
            <button
              onClick={() => setCurrentDate(subMonths(currentDate, 1))}
              className='touch-manipulation rounded-full p-2 hover:bg-zinc-100 dark:hover:bg-zinc-800'
            >
              <ChevronLeft className='h-5 w-5' />
            </button>
            <button
              onClick={() => setCurrentDate(addMonths(currentDate, 1))}
              className='touch-manipulation rounded-full p-2 hover:bg-zinc-100 dark:hover:bg-zinc-800'
            >
              <ChevronRight className='h-5 w-5' />
            </button>
            <button
              onClick={() => setShowSettingsModal(true)}
              className='touch-manipulation rounded-full p-2 hover:bg-zinc-100 dark:hover:bg-zinc-800'
            >
              <Menu className='h-5 w-5' />
            </button>
          </div>
        </div>

        {/* Mobile Sub-header */}
        <div className='flex items-center justify-between px-4 pb-3 sm:hidden'>
          <button
            onClick={() => setCurrentDate(new Date())}
            className='touch-manipulation text-sm font-medium text-indigo-600 dark:text-indigo-400'
          >
            Today
          </button>
          <button
            onClick={() => handleOpenCreateModal(new Date())}
            className='flex touch-manipulation items-center gap-2 rounded-full bg-indigo-600 px-4 py-2 text-sm font-medium text-white shadow-sm'
          >
            <Plus className='h-4 w-4' />
            <span>New</span>
          </button>
        </div>

        {/* Desktop Header */}
        <div className='hidden items-center justify-between px-6 py-4 sm:flex'>
          <div className='flex items-center gap-4'>
            <div className='flex items-center gap-3'>
              <img
                src='/icon.png'
                alt='Logo'
                className='h-10 w-10 rounded-xl shadow-sm'
              />
              <h1 className='text-2xl font-semibold text-zinc-800 dark:text-zinc-100'>
                {format(currentDate, 'MMMM yyyy')}
              </h1>
            </div>
            <div className='flex items-center rounded-md border border-zinc-200 p-1 dark:border-zinc-700'>
              <button
                onClick={() => setCurrentDate(subMonths(currentDate, 1))}
                className='rounded-md p-2 hover:bg-zinc-100 dark:hover:bg-zinc-800'
              >
                <ChevronLeft className='h-4 w-4' />
              </button>
              <button
                onClick={() => setCurrentDate(new Date())}
                className='rounded-md px-4 py-2 text-sm font-medium hover:bg-zinc-100 dark:hover:bg-zinc-800'
              >
                Today
              </button>
              <button
                onClick={() => setCurrentDate(addMonths(currentDate, 1))}
                className='rounded-md p-2 hover:bg-zinc-100 dark:hover:bg-zinc-800'
              >
                <ChevronRight className='h-4 w-4' />
              </button>
            </div>
          </div>

          <div className='flex items-center gap-3'>
            <button
              onClick={() => setShowSettingsModal(true)}
              className='rounded-md p-2 text-zinc-500 transition-colors hover:bg-zinc-100 hover:text-zinc-900 dark:hover:bg-zinc-800 dark:hover:text-zinc-100'
            >
              <SettingsIcon className='h-5 w-5' />
            </button>
            <button
              onClick={() => handleOpenCreateModal(new Date())}
              className='flex items-center gap-2 rounded-md bg-indigo-600 px-4 py-2 font-medium text-white shadow-sm transition hover:bg-indigo-700'
            >
              <Plus className='h-4 w-4' />
              <span>Create Event</span>
            </button>
          </div>
        </div>
      </div>

      {/* Grid Header */}
      <div className='grid grid-cols-7 border-b border-zinc-200 bg-zinc-50/30 dark:border-zinc-800 dark:bg-zinc-900/30'>
        {weekDays.map((day) => (
          <div
            key={day}
            className='py-3 text-center text-xs font-semibold text-zinc-500 uppercase sm:py-2'
          >
            <span className='hidden sm:inline'>{day}</span>
            <span className='sm:hidden'>{day.slice(0, 1)}</span>
          </div>
        ))}
      </div>

      {/* Grid Body */}
      <div className='grid flex-1 auto-rows-fr grid-cols-7 sm:grid-rows-5 lg:grid-rows-6'>
        {days.map((day, idx) => {
          const dayEvents = events.filter((e) => {
            const eventStart = startOfDay(new Date(e.start * 1000));
            const eventEnd = e.end
              ? startOfDay(new Date(e.end * 1000))
              : eventStart;
            const currentDay = startOfDay(day);

            // Check if current day is within [start, end] range (inclusive)
            return currentDay >= eventStart && currentDay <= eventEnd;
          });
          return (
            <div
              key={day.toString()}
              onClick={() => handleOpenCreateModal(day)}
              className={cn(
                'min-h-[80] cursor-pointer touch-manipulation border-r border-b border-zinc-200 transition-colors hover:bg-zinc-50 active:bg-zinc-100 sm:min-h-[100px] dark:border-zinc-800 dark:hover:bg-zinc-900 dark:active:bg-zinc-800',
                !isSameMonth(day, monthStart) &&
                  'bg-zinc-50/30 text-zinc-400 dark:bg-zinc-900/30',
                idx % 7 === 0 && 'border-l'
              )}
            >
              <div className='mb-1 flex items-start justify-between p-1 sm:p-2'>
                <span
                  className={cn(
                    'flex h-6 w-6 min-w-0 touch-manipulation items-center justify-center rounded-full text-xs font-medium sm:h-7 sm:w-7 sm:text-sm',
                    isToday(day) && 'bg-indigo-600 text-white',
                    !isSameMonth(day, monthStart) &&
                      !isToday(day) &&
                      'text-zinc-400'
                  )}
                >
                  {format(day, 'd')}
                </span>
              </div>

              <div className='relative space-y-0.5 px-1 sm:space-y-1 sm:px-0'>
                {/* Sort events by their assigned level */}
                {dayEvents
                  .map((event) => ({
                    event,
                    layout: eventLayout.get(event.id),
                  }))
                  .sort(
                    (a, b) => (a.layout?.level || 0) - (b.layout?.level || 0)
                  )
                  .slice(0, 3)
                  .map(({ event, layout }) => {
                    const eventStart = startOfDay(new Date(event.start * 1000));
                    const eventEnd = event.end
                      ? startOfDay(new Date(event.end * 1000))
                      : eventStart;
                    const currentDay = startOfDay(day);

                    const isStartDay = isSameDay(currentDay, eventStart);
                    const isEndDay = isSameDay(currentDay, eventEnd);
                    const isMultiDay = !isSameDay(eventStart, eventEnd);

                    const color = layout?.color || getEventColor(event.id);
                    const level = layout?.level || 0;

                    return (
                      <div
                        key={event.id}
                        onClick={(e) => {
                          e.stopPropagation();
                          handleEditEvent(event);
                        }}
                        style={{
                          position: 'absolute',
                          top: `${level * 20}px`, // Stack events vertically based on level
                          left: 0,
                          right: 0,
                          zIndex: 10 - level, // Higher level events appear below
                        }}
                        className={cn(
                          'group relative touch-manipulation border border-transparent',
                          color.bg,
                          color.text,
                          color.darkBg,
                          color.darkText,
                          'p-1 text-xs sm:p-1.5',
                          'hover:opacity-90 active:opacity-80',
                          `hover:${color.border}`,
                          // Single day event - fully rounded
                          !isMultiDay && 'mx-0.5 rounded sm:mx-1',
                          // Multi-day event styling
                          isMultiDay && [
                            // Start day - rounded left, extends to right edge
                            isStartDay && '-mr-px ml-0.5 rounded-l sm:ml-1',
                            // End day - rounded right, extends from left edge
                            isEndDay && 'mr-0.5 -ml-px rounded-r sm:mr-1',
                            // Middle day - no rounding, extends full width
                            !isStartDay && !isEndDay && '-mx-px rounded-none',
                          ]
                        )}
                      >
                        <div className='flex items-center gap-0.5 truncate font-medium sm:gap-1'>
                          {/* Only show icon and title on start day for multi-day events */}
                          {(isStartDay || !isMultiDay) && (
                            <>
                              {event.reminderMinutes &&
                                event.reminderMinutes > 0 && (
                                  <Bell className='h-2.5 w-2.5 flex-shrink-0 opacity-70 sm:h-3 sm:w-3' />
                                )}
                              <span className='truncate text-[10px] font-medium sm:text-xs'>
                                {event.title}
                              </span>
                            </>
                          )}
                          {/* For middle and end days of multi-day events, just show a continuation */}
                          {isMultiDay && !isStartDay && (
                            <span className='truncate text-[10px] font-medium opacity-75 sm:text-xs'>
                              {isEndDay
                                ? `${event.title} (ends)`
                                : `${event.title}`}
                            </span>
                          )}
                        </div>

                        {/* Show time only on start day for timed events */}
                        {event.start && !event.isAllDay && isStartDay && (
                          <div className='hidden text-[9px] font-medium opacity-75 sm:block sm:text-[10px]'>
                            {format(new Date(event.start * 1000), 'HH:mm')}
                          </div>
                        )}
                      </div>
                    );
                  })}
                {dayEvents.length > 3 && (
                  <div
                    className='px-1 text-[10px] font-medium text-zinc-500 sm:px-1.5 sm:text-xs'
                    style={{
                      position: 'absolute',
                      top: `${3 * 20}px`,
                      left: 0,
                      right: 0,
                    }}
                  >
                    +{dayEvents.length - 3} more
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Modal - Mobile First */}
      {showCreateModal && selectedDate && (
        <div className='fixed inset-0 z-50 bg-black/50 backdrop-blur-sm'>
          {/* Mobile Modal (Full Screen) */}
          <div className='flex h-full flex-col bg-white pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] sm:hidden dark:bg-zinc-900'>
            {/* Mobile Header */}
            <div className='flex items-center justify-between border-b border-zinc-200 p-4 dark:border-zinc-800'>
              <button
                onClick={() => {
                  setShowCreateModal(false);
                  resetForm();
                }}
                className='-ml-2 touch-manipulation rounded-full p-2 hover:bg-zinc-100 dark:hover:bg-zinc-800'
              >
                <X className='h-5 w-5' />
              </button>
              <h3 className='flex-1 text-center font-semibold'>
                {editingEvent ? 'Edit Event' : 'New Event'}
              </h3>
              <button
                onClick={handleCreateEvent}
                disabled={!newEventTitle.trim()}
                className='touch-manipulation rounded-full bg-indigo-600 px-4 py-1.5 text-sm font-medium text-white disabled:bg-zinc-300 disabled:text-zinc-500'
              >
                Save
              </button>
            </div>

            {/* Mobile Form */}
            <div className='flex-1 space-y-5 overflow-y-auto p-4'>
              <div className='text-center text-sm text-zinc-500'>
                {format(selectedDate, 'EEEE, MMMM d, yyyy')}
              </div>

              <div>
                <input
                  type='text'
                  placeholder='Event Title'
                  value={newEventTitle}
                  onChange={(e) => setNewEventTitle(e.target.value)}
                  className='w-full border-none bg-transparent text-lg font-medium outline-none placeholder:text-zinc-400'
                  autoFocus
                />
              </div>

              <div>
                <textarea
                  placeholder='Add description'
                  value={newEventDesc}
                  onChange={(e) => setNewEventDesc(e.target.value)}
                  className='w-full resize-none border-none bg-transparent outline-none placeholder:text-zinc-400'
                  rows={3}
                />
              </div>

              <div className='space-y-4'>
                <div>
                  <label className='mb-2 block text-sm font-medium text-zinc-700 dark:text-zinc-300'>
                    Start
                  </label>
                  <div className='space-y-2'>
                    <input
                      type='date'
                      value={newEventStartDate}
                      onChange={(e) => setNewEventStartDate(e.target.value)}
                      className='w-full touch-manipulation rounded-lg border border-zinc-200 p-3 dark:border-zinc-700 dark:bg-zinc-800'
                    />
                    <input
                      type='time'
                      value={newEventStart}
                      onChange={(e) => setNewEventStart(e.target.value)}
                      className='w-full touch-manipulation rounded-lg border border-zinc-200 p-3 dark:border-zinc-700 dark:bg-zinc-800'
                      placeholder='All day'
                    />
                  </div>
                </div>

                <div>
                  <label className='mb-2 block text-sm font-medium text-zinc-700 dark:text-zinc-300'>
                    End
                  </label>
                  <div className='space-y-2'>
                    <input
                      type='date'
                      value={newEventEndDate}
                      onChange={(e) => setNewEventEndDate(e.target.value)}
                      className='w-full touch-manipulation rounded-lg border border-zinc-200 p-3 dark:border-zinc-700 dark:bg-zinc-800'
                    />
                    <input
                      type='time'
                      value={newEventEnd}
                      onChange={(e) => setNewEventEnd(e.target.value)}
                      className='w-full touch-manipulation rounded-lg border border-zinc-200 p-3 dark:border-zinc-700 dark:bg-zinc-800'
                      placeholder='All day'
                    />
                  </div>
                </div>

                <div>
                  <label className='mb-2 block text-sm font-medium text-zinc-700 dark:text-zinc-300'>
                    Location
                  </label>
                  <input
                    type='text'
                    placeholder='Add location'
                    value={newEventLoc}
                    onChange={(e) => setNewEventLoc(e.target.value)}
                    className='w-full touch-manipulation rounded-lg border border-zinc-200 p-3 dark:border-zinc-700 dark:bg-zinc-800'
                  />
                </div>

                <div>
                  <label className='mb-2 block text-sm font-medium text-zinc-700 dark:text-zinc-300'>
                    Reminder
                  </label>
                  <select
                    value={newEventReminder}
                    onChange={(e) => setNewEventReminder(e.target.value)}
                    className='w-full touch-manipulation rounded-lg border border-zinc-200 p-3 dark:border-zinc-700 dark:bg-zinc-800'
                  >
                    <option value='0'>No reminder</option>
                    <option value='15'>15 minutes before</option>
                    <option value='60'>1 hour before</option>
                    <option value='1440'>1 day before</option>
                  </select>
                </div>
                {editingEvent && (
                  <button
                    onClick={() => handleDeleteEvent(editingEvent.id)}
                    className='w-full rounded-lg border border-red-200 bg-red-50 p-3 font-medium text-red-600 dark:border-red-900/30 dark:bg-red-900/20 dark:text-red-400'
                  >
                    Delete Event
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Desktop Modal */}
          <div className='hidden h-full items-center justify-center p-4 sm:flex'>
            <div className='w-full max-w-lg rounded-xl border border-zinc-200 bg-white shadow-xl dark:border-zinc-800 dark:bg-zinc-900'>
              <div className='p-6'>
                <h3 className='mb-4 text-xl font-semibold'>
                  {editingEvent ? 'Edit Event' : 'Create Event'}
                </h3>
                <div className='mb-6 text-sm text-zinc-500'>
                  {format(selectedDate, 'EEEE, MMMM d, yyyy')}
                </div>

                <div className='space-y-4'>
                  <input
                    type='text'
                    placeholder='Event Title'
                    value={newEventTitle}
                    onChange={(e) => setNewEventTitle(e.target.value)}
                    className='w-full rounded-lg border border-zinc-200 p-3 dark:border-zinc-700 dark:bg-zinc-800'
                    autoFocus
                  />

                  <textarea
                    placeholder='Description'
                    value={newEventDesc}
                    onChange={(e) => setNewEventDesc(e.target.value)}
                    className='w-full resize-none rounded-lg border border-zinc-200 p-3 dark:border-zinc-700 dark:bg-zinc-800'
                    rows={3}
                  />

                  <div className='grid grid-cols-2 gap-3'>
                    <div>
                      <label className='mb-1 block text-xs font-medium text-zinc-500'>
                        Start Date
                      </label>
                      <input
                        type='date'
                        value={newEventStartDate}
                        onChange={(e) => setNewEventStartDate(e.target.value)}
                        className='w-full rounded-lg border border-zinc-200 p-2.5 dark:border-zinc-700 dark:bg-zinc-800'
                      />
                    </div>
                    <div>
                      <label className='mb-1 block text-xs font-medium text-zinc-500'>
                        Start Time
                      </label>
                      <input
                        type='time'
                        value={newEventStart}
                        onChange={(e) => setNewEventStart(e.target.value)}
                        className='w-full rounded-lg border border-zinc-200 p-2.5 dark:border-zinc-700 dark:bg-zinc-800'
                      />
                    </div>
                  </div>

                  <div className='grid grid-cols-2 gap-3'>
                    <div>
                      <label className='mb-1 block text-xs font-medium text-zinc-500'>
                        End Date
                      </label>
                      <input
                        type='date'
                        value={newEventEndDate}
                        onChange={(e) => setNewEventEndDate(e.target.value)}
                        className='w-full rounded-lg border border-zinc-200 p-2.5 dark:border-zinc-700 dark:bg-zinc-800'
                      />
                    </div>
                    <div>
                      <label className='mb-1 block text-xs font-medium text-zinc-500'>
                        End Time
                      </label>
                      <input
                        type='time'
                        value={newEventEnd}
                        onChange={(e) => setNewEventEnd(e.target.value)}
                        className='w-full rounded-lg border border-zinc-200 p-2.5 dark:border-zinc-700 dark:bg-zinc-800'
                      />
                    </div>
                  </div>

                  <div className='grid grid-cols-2 gap-3'>
                    <div>
                      <label className='mb-1 block text-xs font-medium text-zinc-500'>
                        Location
                      </label>
                      <input
                        type='text'
                        placeholder='Location'
                        value={newEventLoc}
                        onChange={(e) => setNewEventLoc(e.target.value)}
                        className='w-full rounded-lg border border-zinc-200 p-2.5 dark:border-zinc-700 dark:bg-zinc-800'
                      />
                    </div>
                    <div>
                      <label className='mb-1 block text-xs font-medium text-zinc-500'>
                        Reminder
                      </label>
                      <select
                        value={newEventReminder}
                        onChange={(e) => setNewEventReminder(e.target.value)}
                        className='w-full rounded-lg border border-zinc-200 p-2.5 dark:border-zinc-700 dark:bg-zinc-800'
                      >
                        <option value='0'>None</option>
                        <option value='15'>15 minutes before</option>
                        <option value='60'>1 hour before</option>
                        <option value='1440'>1 day before</option>
                      </select>
                    </div>
                  </div>
                </div>

                <div className='mt-8 flex items-center justify-between'>
                  <div>
                    {editingEvent && (
                      <button
                        onClick={() => handleDeleteEvent(editingEvent.id)}
                        className='flex items-center gap-2 rounded-lg px-4 py-2 font-medium text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-900/20'
                      >
                        <Trash2 className='h-4 w-4' />
                        <span>Delete</span>
                      </button>
                    )}
                  </div>
                  <div className='flex gap-3'>
                    <button
                      onClick={() => {
                        setShowCreateModal(false);
                        resetForm();
                      }}
                      className='rounded-lg px-4 py-2 font-medium text-zinc-600 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-zinc-800'
                    >
                      Cancel
                    </button>
                    <button
                      onClick={handleCreateEvent}
                      disabled={!newEventTitle.trim()}
                      className='rounded-lg bg-indigo-600 px-6 py-2 font-medium text-white hover:bg-indigo-700 disabled:bg-zinc-300 disabled:text-zinc-500'
                    >
                      {editingEvent ? 'Save Changes' : 'Create Event'}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
