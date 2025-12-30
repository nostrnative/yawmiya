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
    <div className='animate-in fade-in slide-in-from-bottom-8 mx-auto w-full max-w-4xl overflow-hidden rounded-2xl border border-border bg-card shadow-2xl duration-1000'>
      {/* Demo Header */}
      <div className='flex items-center justify-between border-b border-border bg-muted/30 p-4'>
        <div className='flex items-center gap-2 text-lg font-bold tracking-tight'>
          <span className='text-foreground'>
            {format(currentDate, 'MMMM yyyy')}
          </span>
        </div>
        <div className='flex gap-1.5'>
          <div className='h-3 w-3 rounded-full border border-red-500/20 bg-red-500/80' />
          <div className='h-3 w-3 rounded-full border border-amber-500/20 bg-amber-500/80' />
          <div className='h-3 w-3 rounded-full border border-emerald-500/20 bg-emerald-500/80' />
        </div>
      </div>

      <div className='flex flex-col'>
        {/* Grid Header */}
        <div className='grid grid-cols-7 border-b border-border bg-muted/10'>
          {weekDays.map((day) => (
            <div
              key={day}
              className='py-3 text-center text-[10px] font-bold tracking-widest text-muted-foreground uppercase'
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
                  'group relative min-h-[80px] border-r border-b border-border/50 p-1 transition-colors hover:bg-muted/20 sm:min-h-[100px]',
                  !isSameMonth(day, monthStart) &&
                    'bg-muted/10 text-muted-foreground/50 opacity-50',
                  idx % 7 === 0 && 'border-l-0'
                )}
              >
                <div className='mb-1 flex items-start justify-between'>
                  <span
                    className={cn(
                      'flex h-6 w-6 items-center justify-center rounded-full text-xs font-bold',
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
                        'flex h-4 items-center truncate rounded-sm px-1.5 text-[9px] font-bold text-white shadow-sm sm:h-5 sm:text-[10px]'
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
