import { useState } from 'react';
import {
  format,
  startOfMonth,
  endOfMonth,
  startOfWeek,
  endOfWeek,
  eachDayOfInterval,
  isSameMonth,
  isToday,
  startOfDay,
  isSameDay,
  isBefore,
  isAfter,
} from 'date-fns';
import { Bell } from 'lucide-react';
import { ParsedEvent } from '@/lib/nostr-utils';
import { cn, getEventColor } from '@/lib/utils';
import { ViewProps } from '../Calendar';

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

export default function MonthView({
  currentDate,
  events,
  onDateClick,
  onEventClick,
  onViewSwitch,
}: ViewProps) {
  const monthStart = startOfMonth(currentDate);
  const monthEnd = endOfMonth(monthStart);
  const startDate = startOfWeek(monthStart);
  const endDate = endOfWeek(monthEnd);

  const days = eachDayOfInterval({ start: startDate, end: endDate });
  const weekDays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

  const [selectionStart, setSelectionStart] = useState<Date | null>(null);
  const [selectionEnd, setSelectionEnd] = useState<Date | null>(null);

  const handleMouseDown = (day: Date) => {
    setSelectionStart(day);
    setSelectionEnd(day);
  };

  const handleMouseEnter = (day: Date) => {
    if (selectionStart) {
      setSelectionEnd(day);
    }
  };

  const handleMouseUp = () => {
    if (selectionStart && selectionEnd) {
      const start = isBefore(selectionStart, selectionEnd)
        ? selectionStart
        : selectionEnd;
      const end = isAfter(selectionEnd, selectionStart)
        ? selectionEnd
        : selectionStart;
      onDateClick(start, end);
    }
    setSelectionStart(null);
    setSelectionEnd(null);
  };

  // Calculate event layout for consistent positioning
  const eventLayout = calculateEventLayout(events, days);

  return (
    <div
      className='flex flex-1 flex-col'
      onMouseUp={handleMouseUp}
      onMouseLeave={() => {
        setSelectionStart(null);
        setSelectionEnd(null);
      }}
    >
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
          const isSelected =
            selectionStart &&
            selectionEnd &&
            (isSameDay(day, selectionStart) ||
              isSameDay(day, selectionEnd) ||
              (isAfter(
                day,
                isBefore(selectionStart, selectionEnd)
                  ? selectionStart
                  : selectionEnd
              ) &&
                isBefore(
                  day,
                  isAfter(selectionStart, selectionEnd)
                    ? selectionStart
                    : selectionEnd
                )));

          const dayEvents = events.filter((e) => {
            const eventStart = startOfDay(new Date(e.start * 1000));
            const eventEnd = e.end
              ? startOfDay(new Date(e.end * 1000))
              : eventStart;
            const currentDay = startOfDay(day);

            return currentDay >= eventStart && currentDay <= eventEnd;
          });
          return (
            <div
              key={day.toString()}
              onMouseDown={(e) => {
                e.preventDefault();
                handleMouseDown(day);
              }}
              onMouseEnter={() => handleMouseEnter(day)}
              className={cn(
                'min-h-[80] cursor-pointer touch-manipulation border-r border-b border-zinc-200 transition-colors sm:min-h-[100px] dark:border-zinc-800',
                isSelected
                  ? 'bg-indigo-50 dark:bg-indigo-900/20'
                  : 'hover:bg-zinc-50 dark:hover:bg-zinc-900',
                !isSameMonth(day, monthStart) &&
                  !isSelected &&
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
                {dayEvents.length > 2 && (
                  <button
                    onMouseDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      onViewSwitch?.('day', day);
                    }}
                    className='z-10 rounded-md bg-zinc-100/80 px-1 py-0.5 text-[10px] font-medium text-zinc-600 hover:bg-zinc-200 dark:bg-zinc-800/80 dark:text-zinc-300 dark:hover:bg-zinc-700'
                  >
                    +{dayEvents.length - 2}
                  </button>
                )}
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
                  .slice(0, 2)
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
                          onEventClick(event);
                        }}
                        style={{
                          position: 'absolute',
                          top: `${level * 20}px`,
                          left: 0,
                          right: 0,
                          zIndex: 10 - level,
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
                          !isMultiDay && 'mx-0.5 rounded sm:mx-1',
                          isMultiDay && [
                            isStartDay && '-mr-px ml-0.5 rounded-l sm:ml-1',
                            isEndDay && 'mr-0.5 -ml-px rounded-r sm:mr-1',
                            !isStartDay && !isEndDay && '-mx-px rounded-none',
                          ]
                        )}
                      >
                        <div className='flex items-center gap-0.5 truncate font-medium sm:gap-1'>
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
                          {isMultiDay && !isStartDay && (
                            <span className='truncate text-[10px] font-medium opacity-75 sm:text-xs'>
                              {isEndDay
                                ? `${event.title} (ends)`
                                : `${event.title}`}
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
