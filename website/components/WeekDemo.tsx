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
    <div className='w-full overflow-hidden rounded-2xl border border-border bg-card shadow-lg'>
      <div className='flex border-b border-border bg-muted/30'>
        <div className='w-16 border-r border-border' />
        <div className='grid flex-1 grid-cols-7'>
          {days.map((day) => (
            <div key={day.toString()} className='py-3 text-center'>
              <div
                className={cn(
                  'text-[10px] font-bold tracking-widest uppercase',
                  isToday(day)
                    ? 'text-indigo-600 dark:text-indigo-400'
                    : 'text-muted-foreground'
                )}
              >
                {format(day, 'EEE')}
              </div>
              <div
                className={cn(
                  'mx-auto mt-1 flex h-7 w-7 items-center justify-center rounded-full text-sm font-bold',
                  isToday(day)
                    ? 'bg-indigo-600 text-white shadow-lg shadow-indigo-500/30'
                    : 'text-foreground'
                )}
              >
                {format(day, 'd')}
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className='flex h-[300px] overflow-hidden'>
        <div className='w-16 border-r border-border bg-muted/20 pt-2 pr-2 text-right text-[10px] font-bold text-muted-foreground'>
          <div className='relative h-[60px]'>
            <span className='relative -top-2'>09:00</span>
          </div>
          <div className='relative h-[60px]'>
            <span className='relative -top-2'>10:00</span>
          </div>
          <div className='relative h-[60px]'>
            <span className='relative -top-2'>11:00</span>
          </div>
          <div className='relative h-[60px]'>
            <span className='relative -top-2'>12:00</span>
          </div>
          <div className='relative h-[60px]'>
            <span className='relative -top-2'>13:00</span>
          </div>
        </div>
        <div className='relative grid flex-1 grid-cols-7 divide-x divide-border/50'>
          {days.map((_, idx) => (
            <div key={idx} className='relative h-full transition-colors hover:bg-muted/5'>
              {/* Hour Guides */}
              <div className='pointer-events-none absolute inset-0 flex flex-col'>
                {[0, 1, 2, 3, 4].map((i) => (
                  <div
                    key={i}
                    className='h-[60px] border-b border-dashed border-border/30'
                  />
                ))}
              </div>

              {DUMMY_WEEK_EVENTS.filter((e) => e.dayOffset === idx).map(
                (event, eIdx) => (
                  <div
                    key={eIdx}
                    className={cn(
                      'absolute right-1 left-1 overflow-hidden rounded border border-white/10 p-1.5 text-[10px] font-bold text-white shadow-md transition-transform hover:scale-[1.02] hover:shadow-lg',
                      event.color
                    )}
                    style={{
                      top: `${event.start - 540}px`,
                      height: `${event.duration}px`,
                    }}
                  >
                    <div className='absolute top-0 bottom-0 left-0 w-1 bg-black/10' />
                    <div className='flex flex-col gap-0.5 pl-1.5'>
                      <span className='leading-tight'>
                        {event.title}
                      </span>
                      <span className='text-[9px] opacity-80'>
                        {Math.floor(event.start / 60)}:00 -{' '}
                        {Math.floor((event.start + event.duration) / 60)}:
                        {event.duration % 60 || '00'}
                      </span>
                    </div>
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
