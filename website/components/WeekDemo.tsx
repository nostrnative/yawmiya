'use client';

import {
  format,
  startOfWeek,
  addDays,
  eachDayOfInterval,
  isToday,
} from 'date-fns';
import { cn } from '@/lib/utils';

const DUMMY_WEEK_EVENTS = [
  {
    title: 'Weekly Planning',
    dayOffset: 1,
    start: 540,
    duration: 60,
    color: 'bg-blue-500',
  },
  {
    title: 'Client Update',
    dayOffset: 3,
    start: 660,
    duration: 45,
    color: 'bg-purple-500',
  },
  {
    title: 'Gym Session',
    dayOffset: 1,
    start: 1020,
    duration: 90,
    color: 'bg-green-500',
  },
  {
    title: 'Lunch with Team',
    dayOffset: 4,
    start: 720,
    duration: 60,
    color: 'bg-indigo-600',
  },
];

export default function WeekDemo() {
  const startDate = startOfWeek(new Date());
  const days = eachDayOfInterval({
    start: startDate,
    end: addDays(startDate, 6),
  });

  return (
    <div className='w-full overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-lg dark:border-zinc-800 dark:bg-zinc-950'>
      <div className='flex border-b border-zinc-200 bg-zinc-50/50 dark:border-zinc-800 dark:bg-zinc-900/50'>
        <div className='w-12 border-r border-zinc-200 dark:border-zinc-800' />
        <div className='grid flex-1 grid-cols-7'>
          {days.map((day) => (
            <div key={day.toString()} className='py-2 text-center'>
              <div
                className={cn(
                  'text-[10px] font-semibold uppercase',
                  isToday(day) ? 'text-indigo-600' : 'text-zinc-500'
                )}
              >
                {format(day, 'EEE')}
              </div>
              <div
                className={cn(
                  'mx-auto mt-0.5 text-xs font-bold',
                  isToday(day)
                    ? 'text-indigo-600'
                    : 'text-zinc-900 dark:text-zinc-100'
                )}
              >
                {format(day, 'd')}
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className='flex h-[200px] overflow-hidden'>
        <div className='w-12 border-r border-zinc-200 bg-zinc-50/30 pt-2 pr-1 text-right text-[9px] text-zinc-400 dark:border-zinc-800 dark:bg-zinc-900/30'>
          <div>09:00</div>
          <div className='mt-8'>10:00</div>
          <div className='mt-8'>11:00</div>
        </div>
        <div className='relative grid flex-1 grid-cols-7 divide-x divide-zinc-100 dark:divide-zinc-800/50'>
          {days.map((_, idx) => (
            <div key={idx} className='relative h-full'>
              {DUMMY_WEEK_EVENTS.filter((e) => e.dayOffset === idx).map(
                (event, eIdx) => (
                  <div
                    key={eIdx}
                    className={cn(
                      'absolute right-0.5 left-0.5 truncate rounded-sm p-1 text-[8px] font-medium text-white',
                      event.color
                    )}
                    style={{
                      top: `${(event.start - 540) / 2}px`,
                      height: `${event.duration / 2}px`,
                    }}
                  >
                    {event.title}
                  </div>
                )
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
