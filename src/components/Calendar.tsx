import { useState, useEffect } from 'react';
import {
  format,
  addMonths,
  subMonths,
  addWeeks,
  subWeeks,
  addDays,
  subDays,
  isSameDay,
  isAfter,
  getHours,
  getMinutes,
  differenceInCalendarDays,
} from 'date-fns';
import {
  ChevronLeft,
  ChevronRight,
  Plus,
  Trash2,
  Settings as SettingsIcon,
  Menu,
  X,
  Send,
} from 'lucide-react';
import { useAppStore } from '@/lib/store';
import { ParsedEvent } from '@/lib/nostr-utils';
import { useEvents } from '@/hooks/useEvents';
import { useCalendars } from '@/hooks/useCalendars';
import { cn } from '@/lib/utils';
import Settings from './Settings';
import CalendarSwitcher from './CalendarSwitcher';
import SendReminderModal from './SendReminderModal';
import MonthView from './views/MonthView';
import WeekView from './views/WeekView';
import DayView from './views/DayView';

export interface ViewProps {
  currentDate: Date;
  events: ParsedEvent[];
  onDateClick: (date: Date, endDate?: Date) => void;
  onEventClick: (event: ParsedEvent) => void;
  onViewSwitch?: (view: 'month' | 'week' | 'day', date?: Date) => void;
  onSelectionChange?: (selection: { start: Date; end: Date } | null) => void;
}

export default function Calendar() {
  const {
    nsec,
    notificationsEnabled,
    selectedCalendarId,
    setSelectedCalendarId,
  } = useAppStore();
  const [currentDate, setCurrentDate] = useState(new Date());
  const [view, setView] = useState<'month' | 'week' | 'day'>('month');
  const { events, publishEvents, deleteEvent } = useEvents(currentDate, view);
  const { calendars } = useCalendars();

  const [currentSelection, setCurrentSelection] = useState<{
    start: Date;
    end: Date;
  } | null>(null);

  const handleViewSwitch = (newView: 'month' | 'week' | 'day', date?: Date) => {
    setView(newView);
    if (date) {
      setCurrentDate(date);
    }
    setCurrentSelection(null);
  };
  const [selectedDate, setSelectedDate] = useState<Date | null>(null);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [showReminderModal, setShowReminderModal] = useState(false);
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
  const [selectedCal, setSelectedCal] = useState<string>('');
  const [repeatFreq, setRepeatFreq] = useState('none');
  const [repeatUntil, setRepeatUntil] = useState('');
  const [eventType, setEventType] = useState<'time' | 'date'>('time');

  // Calculate event duration in days based on Date fields only
  const getEventDateDiff = () => {
    if (!newEventStartDate) return 0;
    const start = new Date(newEventStartDate);
    let end = start;
    if (newEventEndDate) {
      end = new Date(newEventEndDate);
    }

    // Validate end >= start
    if (end < start) return -1;

    return differenceInCalendarDays(end, start);
  };

  const dateDiff = getEventDateDiff();
  const isDailyAllowed = dateDiff >= 0 && dateDiff < 1;
  const isWeeklyAllowed = dateDiff >= 0 && dateDiff < 7;
  const isMonthlyAllowed = dateDiff >= 0 && dateDiff < 28;

  // Reset repeat if invalid
  useEffect(() => {
    if (repeatFreq === 'daily' && !isDailyAllowed) setRepeatFreq('none');
    if (repeatFreq === 'weekly' && !isWeeklyAllowed) setRepeatFreq('none');
    if (repeatFreq === 'monthly' && !isMonthlyAllowed) setRepeatFreq('none');
  }, [dateDiff, repeatFreq, isDailyAllowed, isWeeklyAllowed, isMonthlyAllowed]);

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

  const resetForm = () => {
    setNewEventTitle('');
    setNewEventDesc('');
    setNewEventStartDate('');
    setNewEventStart('');
    setNewEventEndDate('');
    setNewEventEnd('');
    setNewEventLoc('');
    setNewEventReminder('0');
    setSelectedCal(selectedCalendarId || '');
    setRepeatFreq('none');
    setRepeatUntil('');
    setEditingEvent(null);
    setEventType('time');
  };

  const handleOpenCreateModal = (date: Date, endDate?: Date) => {
    resetForm();
    setSelectedDate(date);
    setNewEventStartDate(format(date, 'yyyy-MM-dd'));

    if (endDate) {
      // Determine if we are setting just time on same day, or date range
      if (isSameDay(date, endDate)) {
        // Same day -> probably time range (Week/Day view)
        setNewEventStart(format(date, 'HH:mm'));
        setNewEventEnd(format(endDate, 'HH:mm'));
        setNewEventEndDate(format(date, 'yyyy-MM-dd'));
        setEventType('time');
      } else {
        // Different days -> date range (Month view) or crossing midnight
        setNewEventEndDate(format(endDate, 'yyyy-MM-dd'));

        // If times are not 00:00 (midnight), presume specific time range
        // or check if it's strictly a "date only" selection from Month view
        // In MonthView, we typically pass startOfDay(date) and startOfDay(endDate)
        // so hours/minutes are 0.
        if (
          getHours(date) !== 0 ||
          getMinutes(date) !== 0 ||
          getHours(endDate) !== 0 ||
          getMinutes(endDate) !== 0
        ) {
          setNewEventStart(format(date, 'HH:mm'));
          setNewEventEnd(format(endDate, 'HH:mm'));
          setEventType('time');
        } else {
          // All day date range
          setNewEventStart('');
          setNewEventEnd('');
          setEventType('date');
        }
      }
    } else {
      setNewEventEndDate(format(date, 'yyyy-MM-dd'));
      setNewEventStart('');
      setNewEventEnd('');
      setEventType('date');
    }

    setShowCreateModal(true);
  };

  const handleCreateEvent = async () => {
    if (!nsec || !newEventTitle || !newEventStartDate) return;

    try {
      const isAllDay = eventType === 'date';
      let currentStart: Date;

      if (isAllDay) {
        currentStart = new Date(`${newEventStartDate}T00:00:00`);
      } else {
        currentStart = new Date(
          newEventStart
            ? `${newEventStartDate}T${newEventStart}`
            : `${newEventStartDate}T00:00:00`
        );
      }

      let currentEnd: Date | undefined;
      // If end date is provided
      if (newEventEndDate) {
        if (isAllDay) {
          currentEnd = new Date(`${newEventEndDate}T00:00:00`);
        } else {
          if (newEventEnd) {
            currentEnd = new Date(`${newEventEndDate}T${newEventEnd}`);
          } else {
            // Date provided but no time.
            if (!newEventStart) {
              currentEnd = new Date(`${newEventEndDate}T00:00:00`);
            } else {
              currentEnd = new Date(`${newEventEndDate}T23:59:59`);
            }
          }
        }
      }

      let durationMs = 0;
      if (currentEnd) {
        durationMs = currentEnd.getTime() - currentStart.getTime();
      }

      // Determine Loop Limits
      let endDateLimit = currentStart;
      if (repeatFreq !== 'none') {
        if (repeatUntil) {
          endDateLimit = new Date(`${repeatUntil}T23:59:59`);
        } else {
          // Default 1 year if not specified
          endDateLimit = addMonths(currentStart, 12);
        }
      }

      // 5 Year Hard Limit check (approx)
      const maxLimit = addMonths(new Date(), 12 * 5);
      if (isAfter(endDateLimit, maxLimit)) {
        endDateLimit = maxLimit;
      }

      const eventsToPublish: any[] = [];
      let iterations = 0;
      const MAX_ITERATIONS = 366 * 5; // Safety cap

      while (iterations < MAX_ITERATIONS) {
        // Build base event
        const eventData: any = {
          title: newEventTitle,
          description: newEventDesc,
          start: Math.floor(currentStart.getTime() / 1000),
          end: currentEnd ? Math.floor(currentEnd.getTime() / 1000) : undefined,
          location: newEventLoc,
          is_all_day: isAllDay,
          identifier:
            editingEvent && iterations === 0
              ? editingEvent.identifier
              : crypto.randomUUID(),
          old_event_id:
            editingEvent && iterations === 0 ? editingEvent.id : undefined,
          calendar_id: selectedCal,
        };

        (eventData as any).reminder_minutes = parseInt(newEventReminder);
        eventsToPublish.push(eventData);

        // Break if no repeat
        if (repeatFreq === 'none') break;

        // Increment
        if (repeatFreq === 'daily') {
          currentStart = addDays(currentStart, 1);
        } else if (repeatFreq === 'weekly') {
          currentStart = addWeeks(currentStart, 1);
        } else if (repeatFreq === 'monthly') {
          currentStart = addMonths(currentStart, 1);
        }

        if (currentEnd) {
          currentEnd = new Date(currentStart.getTime() + durationMs);
        }

        if (isAfter(currentStart, endDateLimit)) break;
        iterations++;
      }

      // Publish all events
      await publishEvents(eventsToPublish);

      setShowCreateModal(false);
      resetForm();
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
    setSelectedCal(event.calendarIds[0] || '');
    setRepeatFreq('none');
    setRepeatUntil('');

    const startDate = new Date(event.start * 1000);
    setSelectedDate(startDate);
    setNewEventStartDate(format(startDate, 'yyyy-MM-dd'));

    if (event.isAllDay) {
      setEventType('date');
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
      setEventType('time');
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

  const handleNavigate = (direction: 'prev' | 'next') => {
    if (view === 'month') {
      setCurrentDate(
        direction === 'next'
          ? addMonths(currentDate, 1)
          : subMonths(currentDate, 1)
      );
    } else if (view === 'week') {
      setCurrentDate(
        direction === 'next'
          ? addWeeks(currentDate, 1)
          : subWeeks(currentDate, 1)
      );
    } else {
      setCurrentDate(
        direction === 'next' ? addDays(currentDate, 1) : subDays(currentDate, 1)
      );
    }
  };

  const handleDeleteEvent = async (id: string) => {
    if (!confirm('Delete this event?') || !nsec) return;
    try {
      await deleteEvent(id);
      setShowCreateModal(false);
      resetForm();
    } catch (err) {
      console.error(err);
    }
  };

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
    <div className='flex h-full w-full bg-white text-zinc-900 dark:bg-zinc-950 dark:text-zinc-50'>
      {/* Desktop Sidebar */}
      <div className='hidden w-64 flex-col border-r border-zinc-200 sm:flex dark:border-zinc-800'>
        <div className='flex items-center gap-3 p-6 pb-2'>
          <img
            src='/icon.png'
            alt='Logo'
            className='h-8 w-8 rounded-xl shadow-sm'
          />
          <h1 className='text-lg font-bold tracking-tight'>Yawmiya</h1>
        </div>
        <div className='flex-1 overflow-y-auto'>
          <CalendarSwitcher />
        </div>
      </div>

      <div className='flex flex-1 flex-col overflow-hidden'>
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
                onClick={() => handleNavigate('prev')}
                className='touch-manipulation rounded-full p-2 hover:bg-zinc-100 dark:hover:bg-zinc-800'
              >
                <ChevronLeft className='h-5 w-5' />
              </button>
              <button
                onClick={() => handleNavigate('next')}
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
            <select
              value={selectedCalendarId || ''}
              onChange={(e) => setSelectedCalendarId(e.target.value || null)}
              className='touch-manipulation bg-transparent text-sm font-medium text-indigo-600 outline-none dark:text-indigo-400'
            >
              <option value='' className='dark:bg-zinc-900'>
                All Events
              </option>
              {calendars.map((cal) => (
                <option
                  key={cal.identifier}
                  value={cal.identifier}
                  className='dark:bg-zinc-900'
                >
                  {cal.name}
                </option>
              ))}
            </select>
            {/* Mobile View Switcher */}
            <div className='flex items-center gap-1 rounded-lg bg-zinc-100 p-0.5 dark:bg-zinc-900'>
              {(['month', 'week', 'day'] as const).map((v) => (
                <button
                  key={v}
                  onClick={() => setView(v)}
                  className={cn(
                    'rounded-md px-2 py-1 text-xs font-medium capitalize',
                    view === v
                      ? 'bg-white text-black shadow-sm dark:bg-zinc-800 dark:text-white'
                      : 'text-zinc-500'
                  )}
                >
                  {v}
                </button>
              ))}
            </div>
            <button
              onClick={() =>
                currentSelection
                  ? handleOpenCreateModal(
                      currentSelection.start,
                      currentSelection.end
                    )
                  : handleOpenCreateModal(new Date())
              }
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
                  onClick={() => handleNavigate('prev')}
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
                  onClick={() => handleNavigate('next')}
                  className='rounded-md p-2 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                >
                  <ChevronRight className='h-4 w-4' />
                </button>
              </div>

              <div className='flex items-center rounded-md border border-zinc-200 p-1 dark:border-zinc-700'>
                <button
                  onClick={() => setView('month')}
                  className={cn(
                    'rounded-md px-3 py-1.5 text-sm font-medium transition-colors',
                    view === 'month'
                      ? 'bg-zinc-100 text-zinc-900 dark:bg-zinc-800 dark:text-zinc-100'
                      : 'text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100'
                  )}
                >
                  Month
                </button>
                <button
                  onClick={() => setView('week')}
                  className={cn(
                    'rounded-md px-3 py-1.5 text-sm font-medium transition-colors',
                    view === 'week'
                      ? 'bg-zinc-100 text-zinc-900 dark:bg-zinc-800 dark:text-zinc-100'
                      : 'text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100'
                  )}
                >
                  Week
                </button>
                <button
                  onClick={() => setView('day')}
                  className={cn(
                    'rounded-md px-3 py-1.5 text-sm font-medium transition-colors',
                    view === 'day'
                      ? 'bg-zinc-100 text-zinc-900 dark:bg-zinc-800 dark:text-zinc-100'
                      : 'text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100'
                  )}
                >
                  Day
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
                onClick={() =>
                  currentSelection
                    ? handleOpenCreateModal(
                        currentSelection.start,
                        currentSelection.end
                      )
                    : handleOpenCreateModal(new Date())
                }
                className='flex items-center gap-2 rounded-md bg-indigo-600 px-4 py-2 font-medium text-white shadow-sm transition hover:bg-indigo-700'
              >
                <Plus className='h-4 w-4' />
                <span>Create Event</span>
              </button>
            </div>
          </div>
        </div>

        {view === 'month' && (
          <MonthView
            currentDate={currentDate}
            events={events}
            onDateClick={handleOpenCreateModal}
            onEventClick={handleEditEvent}
            onViewSwitch={handleViewSwitch}
            onSelectionChange={setCurrentSelection}
          />
        )}
        {view === 'week' && (
          <WeekView
            currentDate={currentDate}
            events={events}
            onDateClick={handleOpenCreateModal}
            onEventClick={handleEditEvent}
            onViewSwitch={handleViewSwitch}
            onSelectionChange={setCurrentSelection}
          />
        )}
        {view === 'day' && (
          <DayView
            currentDate={currentDate}
            events={events}
            onDateClick={handleOpenCreateModal}
            onEventClick={handleEditEvent}
            onViewSwitch={handleViewSwitch}
            onSelectionChange={setCurrentSelection}
          />
        )}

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
                      Type
                    </label>
                    <div className='flex rounded-lg bg-zinc-100 p-1 dark:bg-zinc-800'>
                      <button
                        onClick={() => setEventType('time')}
                        className={cn(
                          'flex-1 rounded-md py-1.5 text-sm font-medium transition-all',
                          eventType === 'time'
                            ? 'bg-white shadow dark:bg-zinc-700'
                            : 'text-zinc-500 hover:text-zinc-700 dark:hover:text-zinc-300'
                        )}
                      >
                        Time
                      </button>
                      <button
                        onClick={() => setEventType('date')}
                        className={cn(
                          'flex-1 rounded-md py-1.5 text-sm font-medium transition-all',
                          eventType === 'date'
                            ? 'bg-white shadow dark:bg-zinc-700'
                            : 'text-zinc-500 hover:text-zinc-700 dark:hover:text-zinc-300'
                        )}
                      >
                        Date
                      </button>
                    </div>
                  </div>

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
                      {eventType === 'time' && (
                        <input
                          type='time'
                          value={newEventStart}
                          onChange={(e) => setNewEventStart(e.target.value)}
                          className='w-full touch-manipulation rounded-lg border border-zinc-200 p-3 dark:border-zinc-700 dark:bg-zinc-800'
                          placeholder='All day'
                        />
                      )}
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
                      {eventType === 'time' && (
                        <input
                          type='time'
                          value={newEventEnd}
                          onChange={(e) => setNewEventEnd(e.target.value)}
                          className='w-full touch-manipulation rounded-lg border border-zinc-200 p-3 dark:border-zinc-700 dark:bg-zinc-800'
                          placeholder='All day'
                        />
                      )}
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

                  <div>
                    <label className='mb-2 block text-sm font-medium text-zinc-700 dark:text-zinc-300'>
                      Calendar
                    </label>
                    <select
                      value={selectedCal}
                      onChange={(e) => setSelectedCal(e.target.value)}
                      className='w-full touch-manipulation rounded-lg border border-zinc-200 p-3 dark:border-zinc-700 dark:bg-zinc-800'
                    >
                      <option value=''>None (Personal)</option>
                      {calendars.map((cal) => (
                        <option key={cal.identifier} value={cal.identifier}>
                          {cal.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className='mb-2 block text-sm font-medium text-zinc-700 dark:text-zinc-300'>
                      Repeat
                    </label>

                    <select
                      value={repeatFreq}
                      onChange={(e) => setRepeatFreq(e.target.value)}
                      className='w-full touch-manipulation rounded-lg border border-zinc-200 p-3 dark:border-zinc-700 dark:bg-zinc-800'
                    >
                      <option value='none'>Does not repeat</option>
                      <option value='daily' disabled={!isDailyAllowed}>
                        Every day {isDailyAllowed ? '' : '(Event too long)'}
                      </option>
                      <option value='weekly' disabled={!isWeeklyAllowed}>
                        Every week {isWeeklyAllowed ? '' : '(Event too long)'}
                      </option>
                      <option value='monthly' disabled={!isMonthlyAllowed}>
                        Every month {isMonthlyAllowed ? '' : '(Event too long)'}
                      </option>
                    </select>
                  </div>

                  {repeatFreq !== 'none' && (
                    <div>
                      <label className='mb-2 block text-sm font-medium text-zinc-700 dark:text-zinc-300'>
                        Repeat Until
                      </label>
                      <input
                        type='date'
                        value={repeatUntil}
                        onChange={(e) => setRepeatUntil(e.target.value)}
                        placeholder='Forever (1 year)'
                        className='w-full touch-manipulation rounded-lg border border-zinc-200 p-3 dark:border-zinc-700 dark:bg-zinc-800'
                      />
                    </div>
                  )}

                  {editingEvent && (
                    <div className='flex gap-2'>
                      <button
                        onClick={() => handleDeleteEvent(editingEvent.id)}
                        className='flex-1 rounded-lg border border-red-200 bg-red-50 p-3 font-medium text-red-600 dark:border-red-900/30 dark:bg-red-900/20 dark:text-red-400'
                      >
                        Delete
                      </button>
                      <button
                        onClick={() => setShowReminderModal(true)}
                        className='flex flex-1 items-center justify-center gap-2 rounded-lg border border-indigo-200 bg-indigo-50 p-3 font-medium text-indigo-600 dark:border-indigo-900/30 dark:bg-indigo-900/20 dark:text-indigo-400'
                      >
                        <Send className='h-4 w-4' />
                        Reminder
                      </button>
                    </div>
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

                    <div>
                      <label className='mb-2 block text-xs font-medium text-zinc-500'>
                        Event Type
                      </label>
                      <div className='flex w-full rounded-lg bg-zinc-100 p-1 dark:bg-zinc-800'>
                        <button
                          onClick={() => setEventType('time')}
                          className={cn(
                            'flex-1 rounded-md py-1.5 text-sm font-medium transition-all',
                            eventType === 'time'
                              ? 'bg-white shadow dark:bg-zinc-700'
                              : 'text-zinc-500 hover:text-zinc-700 dark:hover:text-zinc-300'
                          )}
                        >
                          Time
                        </button>
                        <button
                          onClick={() => setEventType('date')}
                          className={cn(
                            'flex-1 rounded-md py-1.5 text-sm font-medium transition-all',
                            eventType === 'date'
                              ? 'bg-white shadow dark:bg-zinc-700'
                              : 'text-zinc-500 hover:text-zinc-700 dark:hover:text-zinc-300'
                          )}
                        >
                          Date
                        </button>
                      </div>
                    </div>

                    <div
                      className={cn(
                        'grid gap-3',
                        eventType === 'time' ? 'grid-cols-2' : 'grid-cols-1'
                      )}
                    >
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
                      {eventType === 'time' && (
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
                      )}
                    </div>

                    <div
                      className={cn(
                        'grid gap-3',
                        eventType === 'time' ? 'grid-cols-2' : 'grid-cols-1'
                      )}
                    >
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
                      {eventType === 'time' && (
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
                      )}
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

                    <div>
                      <label className='mb-1 block text-xs font-medium text-zinc-500'>
                        Calendar
                      </label>
                      <select
                        value={selectedCal}
                        onChange={(e) => setSelectedCal(e.target.value)}
                        className='w-full rounded-lg border border-zinc-200 p-2.5 dark:border-zinc-700 dark:bg-zinc-800'
                      >
                        <option value=''>None (Personal)</option>
                        {calendars.map((cal) => (
                          <option key={cal.identifier} value={cal.identifier}>
                            {cal.name}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className='grid grid-cols-2 gap-3'>
                      <div>
                        <label className='mb-1 block text-xs font-medium text-zinc-500'>
                          Repeat
                        </label>
                        <select
                          value={repeatFreq}
                          onChange={(e) => setRepeatFreq(e.target.value)}
                          className='w-full rounded-lg border border-zinc-200 p-2.5 dark:border-zinc-700 dark:bg-zinc-800'
                        >
                          <option value='none'>Does not repeat</option>
                          <option value='daily' disabled={!isDailyAllowed}>
                            Every day {isDailyAllowed ? '' : '(Event too long)'}
                          </option>
                          <option value='weekly' disabled={!isWeeklyAllowed}>
                            Every week{' '}
                            {isWeeklyAllowed ? '' : '(Event too long)'}
                          </option>
                          <option value='monthly' disabled={!isMonthlyAllowed}>
                            Every month{' '}
                            {isMonthlyAllowed ? '' : '(Event too long)'}
                          </option>
                        </select>
                      </div>
                      {repeatFreq !== 'none' && (
                        <div>
                          <label className='mb-1 block text-xs font-medium text-zinc-500'>
                            Repeat Until
                          </label>
                          <input
                            type='date'
                            value={repeatUntil}
                            onChange={(e) => setRepeatUntil(e.target.value)}
                            className='w-full rounded-lg border border-zinc-200 p-2.5 dark:border-zinc-700 dark:bg-zinc-800'
                          />
                        </div>
                      )}
                    </div>
                  </div>

                  <div className='mt-8 flex items-center justify-between'>
                    <div>
                      {editingEvent && (
                        <div className='flex items-center gap-2'>
                          <button
                            onClick={() => handleDeleteEvent(editingEvent.id)}
                            className='flex items-center gap-2 rounded-lg px-4 py-2 font-medium text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-900/20'
                          >
                            <Trash2 className='h-4 w-4' />
                            <span>Delete</span>
                          </button>
                          <button
                            onClick={() => setShowReminderModal(true)}
                            className='flex items-center gap-2 rounded-lg px-4 py-2 font-medium text-indigo-600 hover:bg-indigo-50 dark:text-indigo-400 dark:hover:bg-indigo-900/20'
                          >
                            <Send className='h-4 w-4' />
                            <span>Send Reminder</span>
                          </button>
                        </div>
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

        {showReminderModal && editingEvent && (
          <SendReminderModal
            event={editingEvent}
            onClose={() => setShowReminderModal(false)}
          />
        )}
      </div>
    </div>
  );
}
