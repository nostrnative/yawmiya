'use client';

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
  addDays,
} from 'date-fns';
import { Mail, Check, Clock } from 'lucide-react';
import { cn } from '@/lib/utils';

const DUMMY_EVENTS = [
  {
    id: '1',
    title: 'Nostr Dev Sync',
    date: addDays(new Date(), 1),
    color: '#3b82f6',
    isInvitation: true,
  },
  {
    id: '2',
    title: 'Product Launch',
    date: addDays(new Date(), -2),
    color: '#a855f7',
  },
  {
    id: '3',
    title: 'Community Call',
    date: addDays(new Date(), 3),
    color: '#10b981',
    isInvitation: true,
  },
  {
    id: '4',
    title: 'Global Sync',
    date: addDays(new Date(), 0),
    color: '#4f46e5',
  },
];

export default function CalendarDemo() {
  const [currentDate] = useState(new Date());
  const monthStart = startOfMonth(currentDate);
  const monthEnd = endOfMonth(monthStart);
  const startDate = startOfWeek(monthStart);
  const endDate = endOfWeek(monthEnd);
  const days = eachDayOfInterval({ start: startDate, end: endDate });

  const weekDays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

  return (
    <div className='animate-in fade-in slide-in-from-bottom-8 mx-auto w-full max-w-4xl overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-2xl duration-1000 dark:border-zinc-800 dark:bg-zinc-950'>
      {/* Demo Header */}
      <div className='flex items-center justify-between border-b border-zinc-200 bg-zinc-50/50 p-4 dark:border-zinc-800 dark:bg-zinc-900/50'>
        <div className='flex items-center gap-2 text-lg font-semibold'>
          <span className='text-foreground'>
            {format(currentDate, 'MMMM yyyy')}
          </span>
        </div>
        <div className='flex gap-1.5'>
          <div className='h-3 w-3 rounded-full border border-[#E0443E] bg-[#FF5F57]' />
          <div className='h-3 w-3 rounded-full border border-[#D89E24] bg-[#FEBC2E]' />
          <div className='h-3 w-3 rounded-full border border-[#1AAB29] bg-[#28C840]' />
        </div>
      </div>

      <div className='flex flex-col'>
        {/* Grid Header */}
        <div className='grid grid-cols-7 border-b border-zinc-200 bg-zinc-50/30 dark:border-zinc-800 dark:bg-zinc-900/30'>
          {weekDays.map((day) => (
            <div
              key={day}
              className='py-2 text-center text-[10px] font-semibold tracking-widest text-zinc-500 uppercase'
            >
              {day}
            </div>
          ))}
        </div>

        {/* Grid Body */}
        <div className='grid grid-cols-7'>
          {days.map((day, idx) => {
            const dayEvents = DUMMY_EVENTS.filter(
              (e) => startOfDay(e.date).getTime() === startOfDay(day).getTime()
            );
            return (
              <div
                key={day.toString()}
                className={cn(
                  'group relative min-h-[80px] border-r border-b border-zinc-100 p-1 transition-colors hover:bg-zinc-50/50 sm:min-h-[100px] dark:border-zinc-800/50 dark:hover:bg-zinc-900/30',
                  !isSameMonth(day, monthStart) &&
                    'bg-zinc-50/30 text-zinc-400 opacity-50 dark:bg-zinc-900/50',
                  idx % 7 === 0 && 'border-l'
                )}
              >
                <div className='mb-1 flex items-start justify-between'>
                  <span
                    className={cn(
                      'flex h-6 w-6 items-center justify-center rounded-full text-xs font-medium',
                      isToday(day) &&
                        'bg-indigo-600 text-white shadow-lg shadow-indigo-500/30'
                    )}
                  >
                    {format(day, 'd')}
                  </span>
                </div>
                <div className='space-y-1'>
                  {dayEvents.map((event) => (
                    <div
                      key={event.id}
                      className={cn(
                        'flex h-4 items-center truncate rounded-sm px-1 text-[9px] font-medium text-white shadow-sm sm:h-5 sm:text-[10px]'
                      )}
                      style={{ backgroundColor: event.color }}
                    >
                      {event.isInvitation && (
                        <Mail className='mr-1 h-2 w-2 text-white/80' />
                      )}
                      <span className='truncate'>{event.title}</span>
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
