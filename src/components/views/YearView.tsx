import { useRef, useEffect, useState } from 'react';
import {
  format,
  startOfYear,
  endOfYear,
  eachMonthOfInterval,
  startOfMonth,
  endOfMonth,
  startOfWeek,
  endOfWeek,
  eachDayOfInterval,
  isSameMonth,
  isToday,
  addYears,
  isSameYear,
} from 'date-fns';
import { ExternalLink, LayoutGrid, List } from 'lucide-react';
import { cn } from '@/lib/utils';
import { ViewProps } from '../Calendar';
import { ParsedEvent } from '@/lib/nostr-utils';

export default function YearView({
  currentDate,
  onViewSwitch,
  events,
}: ViewProps) {
  const [displayMode, setDisplayMode] = useState<'grid' | 'list'>('grid');
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const currentMonthRef = useRef<HTMLDivElement>(null);

  // We'll show 5 years for scrolling down
  const years = Array.from({ length: 5 }, (_, i) =>
    addYears(startOfYear(currentDate), i)
  );

  useEffect(() => {
    // Scroll to current month on mount or when mode changes
    if (currentMonthRef.current) {
      currentMonthRef.current.scrollIntoView({
        behavior: 'smooth',
        block: 'start',
      });
    }
  }, [displayMode]);

  return (
    <div className='flex flex-1 flex-col overflow-hidden bg-white dark:bg-zinc-950'>
      {/* View Toggle */}
      <div className='sticky top-0 z-20 flex items-center justify-end border-b border-zinc-100 bg-white/50 px-4 py-2 backdrop-blur-sm dark:border-zinc-800 dark:bg-zinc-950/50'>
        <div className='flex items-center gap-1 rounded-lg bg-zinc-100 p-1 dark:bg-zinc-900'>
          <button
            onClick={() => setDisplayMode('grid')}
            className={cn(
              'flex items-center gap-1.5 rounded-md p-1.5 text-xs font-medium transition-all',
              displayMode === 'grid'
                ? 'bg-white text-zinc-900 shadow-sm dark:bg-zinc-800 dark:text-zinc-100'
                : 'text-zinc-500 hover:text-zinc-700 dark:text-zinc-400 dark:hover:text-zinc-300'
            )}
          >
            <LayoutGrid className='h-3.5 w-3.5' />
            Grid
          </button>
          <button
            onClick={() => setDisplayMode('list')}
            className={cn(
              'flex items-center gap-1.5 rounded-md p-1.5 text-xs font-medium transition-all',
              displayMode === 'list'
                ? 'bg-white text-zinc-900 shadow-sm dark:bg-zinc-800 dark:text-zinc-100'
                : 'text-zinc-500 hover:text-zinc-700 dark:text-zinc-400 dark:hover:text-zinc-300'
            )}
          >
            <List className='h-3.5 w-3.5' />
            List
          </button>
        </div>
      </div>

      <div
        className='custom-scrollbar flex-1 overflow-y-auto px-4 py-6'
        ref={scrollContainerRef}
      >
        <div className='mx-auto max-w-7xl'>
          {years.map((yearDate) => (
            <div key={yearDate.getFullYear()} className='mb-16 last:mb-0'>
              <div className='sticky top-[52px] z-10 mb-8 flex items-center gap-4 border-b border-zinc-100 bg-white/80 py-2 backdrop-blur-sm dark:border-zinc-800 dark:bg-zinc-950/80'>
                <h2 className='text-3xl font-bold tracking-tight text-zinc-900 dark:text-zinc-100'>
                  {yearDate.getFullYear()}
                </h2>
              </div>
              <div
                className={cn(
                  displayMode === 'grid'
                    ? 'grid grid-cols-1 gap-x-8 gap-y-12 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-4'
                    : 'space-y-12'
                )}
              >
                {eachMonthOfInterval({
                  start: startOfYear(yearDate),
                  end: endOfYear(yearDate),
                }).map((monthDate) => {
                  const isCurrentMonth =
                    isSameMonth(monthDate, new Date()) &&
                    isSameYear(monthDate, new Date());
                  return (
                    <div
                      key={monthDate.toString()}
                      ref={isCurrentMonth ? currentMonthRef : null}
                    >
                      {displayMode === 'grid' ? (
                        <MonthSmallGrid
                          monthDate={monthDate}
                          onViewSwitch={onViewSwitch}
                        />
                      ) : (
                        <MonthListView
                          monthDate={monthDate}
                          onViewSwitch={onViewSwitch}
                          events={events}
                        />
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

interface MonthSmallGridProps {
  monthDate: Date;
  onViewSwitch: any;
}

function MonthSmallGrid({ monthDate, onViewSwitch }: MonthSmallGridProps) {
  const startDate = startOfWeek(startOfMonth(monthDate));
  const endDate = endOfWeek(endOfMonth(monthDate));
  const days = eachDayOfInterval({ start: startDate, end: endDate });
  const weekDays = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

  return (
    <div className='group flex flex-col'>
      <div className='mb-4 flex items-center justify-between'>
        <h3 className='text-lg font-bold text-zinc-800 dark:text-zinc-200'>
          {format(monthDate, 'MMMM')}
        </h3>
        <button
          onClick={() => onViewSwitch?.('month', monthDate)}
          className='rounded-md p-1.5 text-indigo-600 opacity-0 transition-all group-hover:opacity-100 hover:bg-zinc-100 dark:hover:bg-zinc-800'
          title={`Go to ${format(monthDate, 'MMMM yyyy')}`}
        >
          <ExternalLink className='h-4 w-4' />
        </button>
      </div>
      <div className='mb-2 grid grid-cols-7'>
        {weekDays.map((d, i) => (
          <div
            key={i}
            className='text-center text-[10px] font-bold text-zinc-400 dark:text-zinc-500'
          >
            {d}
          </div>
        ))}
      </div>
      <div className='grid grid-cols-7 gap-y-1'>
        {days.map((day, idx) => (
          <div
            key={idx}
            className={cn(
              'relative flex aspect-square items-center justify-center rounded-full text-[10px] transition-colors sm:text-[11px]',
              !isSameMonth(day, monthDate) && 'invisible',
              isToday(day)
                ? 'bg-indigo-600 font-bold text-white shadow-sm'
                : 'text-zinc-600 dark:text-zinc-400'
            )}
          >
            {day.getDate()}
          </div>
        ))}
      </div>
    </div>
  );
}

interface MonthListViewProps {
  monthDate: Date;
  onViewSwitch: any;
  events: ParsedEvent[];
}

function MonthListView({
  monthDate,
  onViewSwitch,
  events,
}: MonthListViewProps) {
  const monthEvents = events
    .filter((e) => {
      const start = new Date(e.start * 1000);
      return isSameMonth(start, monthDate) && isSameYear(start, monthDate);
    })
    .sort((a, b) => a.start - b.start);

  return (
    <div className='group flex flex-col'>
      <div className='mb-6 flex items-center justify-between border-b border-zinc-100 pb-2 dark:border-zinc-800'>
        <h3 className='text-3xl font-extrabold text-zinc-900 dark:text-zinc-100'>
          {format(monthDate, 'MMMM')}
        </h3>
        <button
          onClick={() => onViewSwitch?.('month', monthDate)}
          className='rounded-md p-2 text-indigo-600 transition-all hover:bg-indigo-50 dark:hover:bg-zinc-800'
          title={`Go to ${format(monthDate, 'MMMM yyyy')}`}
        >
          <ExternalLink className='h-5 w-5' />
        </button>
      </div>

      <div className='grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3'>
        {monthEvents.length > 0 ? (
          monthEvents.map((event) => (
            <div
              key={event.id}
              className='flex flex-col overflow-hidden rounded-xl border border-zinc-100 bg-zinc-50/50 p-4 dark:border-zinc-800 dark:bg-zinc-900/50'
            >
              <div className='mb-2 flex items-center gap-3'>
                <div
                  className='h-6 w-1 rounded-full'
                  style={{ backgroundColor: event.color || '#3b82f6' }}
                />
                <span className='text-xs font-bold text-zinc-400 dark:text-zinc-500'>
                  {format(new Date(event.start * 1000), 'EEE, MMM d')}
                </span>
                {!event.isAllDay && (
                  <span className='text-xs font-medium text-zinc-400'>
                    {format(new Date(event.start * 1000), 'HH:mm')}
                  </span>
                )}
              </div>
              <h4 className='truncate font-bold text-zinc-800 dark:text-zinc-200'>
                {event.title}
              </h4>
              {event.location && (
                <p className='mt-1 truncate text-xs text-zinc-500'>
                  {event.location}
                </p>
              )}
            </div>
          ))
        ) : (
          <div className='col-span-full rounded-xl border-2 border-dashed border-zinc-100 bg-zinc-50/30 py-8 text-center dark:border-zinc-800 dark:bg-zinc-900/30'>
            <p className='text-sm font-medium text-zinc-400'>
              No events this month
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
