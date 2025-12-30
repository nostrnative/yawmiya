'use client';

import { useState } from 'react';
import {
  format,
  startOfWeek,
  addDays,
  eachDayOfInterval,
  isToday,
} from 'date-fns';
import {
  Download,
  UserPlus,
  Search,
  Check,
  Calendar as CalendarIcon,
  CloudOff,
  RefreshCw,
  Server,
  ChevronRight,
} from 'lucide-react';
import MonthDemo from './MonthDemo';
import { cn } from '@/lib/utils';

const OTHER_USER_EVENTS = [
  {
    title: 'Nostr Workshop',
    dayOffset: 1,
    start: 600,
    duration: 90,
    color: '#ec4899', // Pink
    author: 'npub1alice...',
    authorName: 'Alice',
  },
  {
    title: 'Relay Sync Deep Dive',
    dayOffset: 3,
    start: 840,
    duration: 60,
    color: '#f59e0b', // Amber
    author: 'npub1bob...',
    authorName: 'Bob',
  },
];

export default function CalendarImportDemo() {
  const [isFollowing, setIsFollowing] = useState(false);

  return (
    <div className='flex flex-col gap-12'>
      <div className='grid items-center gap-12 lg:grid-cols-2'>
        <div className='space-y-6'>
          <div className='inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-zinc-900 text-white shadow-xl dark:bg-zinc-100 dark:text-zinc-900'>
            <UserPlus className='h-6 w-6' />
          </div>
          <h3 className='text-3xl font-bold tracking-tight sm:text-4xl'>
            Collaborative Sovereignty
          </h3>
          <p className='text-lg text-zinc-500 dark:text-zinc-400'>
            Follow teammates, friends, or public figures. Their events are
            integrated into your calendar while remaining visually distinct.
          </p>
          <div className='flex flex-wrap gap-4'>
            <div className='flex items-center gap-2 rounded-full border border-zinc-200 bg-zinc-50 px-4 py-2 text-xs font-bold dark:border-zinc-800 dark:bg-zinc-900'>
              <div className='h-2 w-2 rounded-full bg-pink-500' />
              <span>Alice&apos;s Design Calendar</span>
            </div>
            <div className='flex items-center gap-2 rounded-full border border-zinc-200 bg-zinc-50 px-4 py-2 text-xs font-bold dark:border-zinc-800 dark:bg-zinc-900'>
              <div className='h-2 w-2 rounded-full bg-amber-500' />
              <span>Bob&apos;s Engineering Sync</span>
            </div>
          </div>
        </div>

        {/* Follow Mockup */}
        <div className='relative mx-auto w-full max-w-sm'>
          <div className='absolute -inset-4 rounded-[40px] bg-gradient-to-tr from-pink-100 to-amber-100 opacity-40 blur-2xl dark:from-pink-900/20 dark:to-amber-900/20' />
          <div className='relative overflow-hidden rounded-3xl border border-zinc-200 bg-white p-6 shadow-2xl dark:border-zinc-800 dark:bg-zinc-950'>
            <div className='mb-6 flex items-center justify-between'>
              <div className='flex items-center gap-3'>
                <div className='h-10 w-10 rounded-full bg-gradient-to-br from-zinc-100 to-zinc-200 dark:from-zinc-800 dark:to-zinc-900' />
                <div>
                  <p className='text-sm font-bold'>Alice</p>
                  <p className='font-mono text-[10px] text-zinc-500'>
                    npub1alice...
                  </p>
                </div>
              </div>
              <button
                onClick={() => setIsFollowing(!isFollowing)}
                className={cn(
                  'rounded-full px-5 py-2 text-xs font-bold transition-all',
                  isFollowing
                    ? 'bg-zinc-100 text-zinc-400 dark:bg-zinc-800'
                    : 'bg-indigo-600 text-white hover:scale-105'
                )}
              >
                {isFollowing ? 'Following' : 'Follow'}
              </button>
            </div>
            <div className='space-y-3 opacity-60 grayscale-[0.5]'>
              <div className='h-12 rounded-xl border border-zinc-100 bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900' />
              <div className='h-12 rounded-xl border border-zinc-100 bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900' />
            </div>
          </div>
        </div>
      </div>

      {/* Visual Differentiation Section */}
      <div className='rounded-[2.5rem] border border-border bg-card p-8 shadow-xl md:p-12'>
        <div className='grid items-center gap-12 lg:grid-cols-5'>
          <div className='space-y-6 lg:col-span-2'>
            <h4 className='text-3xl font-bold tracking-tight'>
              Visual Differentiation
            </h4>
            <p className='text-muted-foreground leading-relaxed'>
              Yawmiya uses a distinct visual language to identify imported
              events. A subtle <strong>ring</strong> and{' '}
              <strong>patterned accent bar</strong> let you know at a glance
              whose schedule you&apos;re looking at.
            </p>
            <div className='space-y-4'>
              <div className='flex items-center gap-4 text-sm'>
                <div className='h-5 w-5 rounded-full bg-indigo-600 ring-2 ring-indigo-500 ring-offset-2 ring-offset-card' />
                <span className='font-semibold'>Imported Contact Event</span>
              </div>
              <div className='flex items-center gap-4 text-sm opacity-60'>
                <div className='h-5 w-5 rounded-full bg-indigo-600' />
                <span className='font-semibold'>Your Event</span>
              </div>
            </div>
          </div>
          <div className='lg:col-span-3'>
            <div className='rounded-2xl border border-border bg-background p-1 shadow-2xl'>
              <MonthDemo />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
