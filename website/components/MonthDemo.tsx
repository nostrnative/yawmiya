'use client';

import {
  format,
  startOfMonth,
  endOfMonth,
  startOfWeek,
  endOfWeek,
  eachDayOfInterval,
  isSameMonth,
  isToday,
  addDays,
} from 'date-fns';
import { cn } from '@/lib/utils';
import { Users, Lock, Repeat, Bell } from 'lucide-react';

const DUMMY_EVENTS = [
  {
    id: '1',
    title: 'Project Kickoff',
    date: addDays(new Date(), -1),
    color: '#4f46e5', // Indigo
    isOwn: true,
  },
  {
    id: '2',
    title: 'Alice: Design Sync',
    date: addDays(new Date(), 1),
    color: '#ec4899', // Pink
    isOwn: false,
    author: 'Alice',
  },
  {
    id: '3',
    title: 'Bob: Relay Update',
    date: addDays(new Date(), 1),
    color: '#f59e0b', // Amber
    isOwn: false,
    author: 'Bob',
  },
  {
    id: '4',
    title: 'Team Standup',
    date: addDays(new Date(), 3),
    color: '#10b981', // Emerald
    isOwn: true,
    isPrivate: true,
  },
];

export default function MonthDemo() {
  const currentDate = new Date();
  const monthStart = startOfMonth(currentDate);
  const monthEnd = endOfMonth(monthStart);
  const startDate = startOfWeek(currentDate);
  const days = eachDayOfInterval({
    start: startDate,
    end: addDays(startDate, 20),
  }); // 3 weeks

  const weekDays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

  return (
    <div className='w-full overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-xl dark:border-zinc-800 dark:bg-zinc-950'>
      <div className='grid grid-cols-7 border-b border-zinc-200 bg-zinc-50/50 dark:border-zinc-800 dark:bg-zinc-900/50'>
        {weekDays.map((day) => (
          <div
            key={day}
            className='py-2 text-center text-[10px] font-bold tracking-widest text-zinc-400 uppercase'
          >
            {day.slice(0, 3)}
          </div>
        ))}
      </div>
      <div className='grid grid-cols-7'>
        {days.map((day, idx) => {
          const dayEvents = DUMMY_EVENTS.filter(
            (e) => format(e.date, 'yyyy-MM-dd') === format(day, 'yyyy-MM-dd')
          );
          return (
            <div
              key={day.toString()}
              className={cn(
                'relative min-h-[70px] border-r border-b border-zinc-100 p-1 transition-colors dark:border-zinc-800/50',
                !isSameMonth(day, currentDate) &&
                  'bg-zinc-50/30 opacity-50 dark:bg-zinc-900/30'
              )}
            >
              <div className='mb-1 flex items-center justify-between'>
                <span
                  className={cn(
                    'flex h-5 w-5 items-center justify-center rounded-full text-[10px] font-bold',
                    isToday(day) ? 'bg-indigo-600 text-white' : 'text-zinc-500'
                  )}
                >
                  {format(day, 'd')}
                </span>
              </div>
              <div className='space-y-0.5'>
                {dayEvents.map((event) => (
                  <div
                    key={event.id}
                    style={{ backgroundColor: event.color }}
                    className={cn(
                      'relative flex h-[18px] items-center truncate rounded-sm px-1 text-[9px] font-bold text-white',
                      !event.isOwn &&
                        'ring-offset-0.5 ring-1 ring-indigo-500 dark:ring-indigo-400 dark:ring-offset-zinc-950'
                    )}
                  >
                    {!event.isOwn && (
                      <div
                        className='absolute inset-y-0 left-0 w-1 bg-white/40'
                        style={{
                          backgroundImage: `repeating-linear-gradient(0deg, transparent, transparent 2px, rgba(255,255,255,0.4) 2px, rgba(255,255,255,0.4) 4px)`,
                        }}
                      />
                    )}
                    <span className={cn('truncate', !event.isOwn && 'pl-1.5')}>
                      {event.title}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
