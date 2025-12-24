'use client';

import { format } from 'date-fns';
import { Users, Lock } from 'lucide-react';
import { cn } from '@/lib/utils';

export default function DayDemo() {
  const today = new Date();

  return (
    <div className='mx-auto flex h-full w-full max-w-sm flex-col overflow-hidden bg-white dark:bg-zinc-950'>
      {/* Header */}
      <div className='flex items-center justify-between border-b border-zinc-200 bg-zinc-50/50 p-3 dark:border-zinc-800 dark:bg-zinc-900/50'>
        <div className='flex flex-col'>
          <span className='text-[10px] font-bold tracking-wider text-indigo-600 uppercase dark:text-indigo-400'>
            {format(today, 'EEEE')}
          </span>
          <span className='text-xl font-bold tracking-tight'>
            {format(today, 'MMMM d')}
          </span>
        </div>
        <div className='flex h-8 w-8 items-center justify-center rounded-full bg-indigo-100 text-indigo-600 dark:bg-indigo-900/30 dark:text-indigo-400'>
          <span className='text-sm font-bold'>{format(today, 'd')}</span>
        </div>
      </div>

      {/* Grid Area */}
      <div className='relative flex flex-1 flex-col overflow-hidden'>
        {/* Time Axis */}
        <div className='flex flex-1'>
          <div className='w-12 flex-shrink-0 border-r border-zinc-200 bg-zinc-50/30 py-2 text-right text-[10px] text-zinc-400 dark:border-zinc-800 dark:bg-zinc-900/30'>
            <div className='relative h-12'>09:00</div>
            <div className='relative h-12'>10:00</div>
            <div className='relative h-12'>11:00</div>
            <div className='relative h-12'>12:00</div>
            <div className='relative h-12'>13:00</div>
            <div className='relative h-12'>14:00</div>
          </div>

          <div className='relative flex-1 bg-white dark:bg-zinc-950'>
            {/* Grid Lines */}
            <div className='absolute inset-0 flex flex-col'>
              {[0, 1, 2, 3, 4, 5].map((i) => (
                <div
                  key={i}
                  className='h-12 border-b border-dashed border-zinc-100 dark:border-zinc-800/50'
                />
              ))}
            </div>

            {/* Current Time Line (Fake) */}
            <div
              className='absolute right-0 left-0 z-10 border-t-2 border-red-500'
              style={{ top: '130px' }}
            >
              <div className='absolute -top-[5px] -left-1.5 h-2.5 w-2.5 rounded-full bg-red-500' />
            </div>

            {/* Event 1 */}
            <div
              className={cn(
                'absolute right-2 left-2 z-20 overflow-hidden rounded border border-indigo-200 bg-indigo-50 p-2 text-xs shadow-sm dark:border-indigo-900 dark:bg-indigo-900/20'
              )}
              style={{ top: '50px', height: '80px' }}
            >
              <div className='absolute top-0 bottom-0 left-0 w-1 bg-indigo-500' />
              <div className='pl-2'>
                <div className='flex items-start justify-between'>
                  <span className='font-bold text-indigo-900 dark:text-indigo-100'>
                    Team Strategy
                  </span>
                  <Users className='h-3 w-3 text-indigo-500' />
                </div>
                <div className='mt-0.5 text-[10px] text-indigo-700 dark:text-indigo-300'>
                  10:00 - 11:30
                </div>
                <div className='mt-2 flex -space-x-1.5'>
                  {[1, 2, 3].map((i) => (
                    <div
                      key={i}
                      className='h-4 w-4 rounded-full border border-white bg-indigo-200 dark:border-zinc-900 dark:bg-indigo-800'
                    />
                  ))}
                </div>
              </div>
            </div>

            {/* Event 2 */}
            <div
              className={cn(
                'absolute right-2 left-2 z-20 overflow-hidden rounded border border-emerald-200 bg-emerald-50 p-2 text-xs shadow-sm dark:border-emerald-900 dark:bg-emerald-900/20'
              )}
              style={{ top: '180px', height: '50px' }}
            >
              <div className='absolute top-0 bottom-0 left-0 w-1 bg-emerald-500' />
              <div className='pl-2'>
                <div className='flex items-start justify-between'>
                  <span className='font-bold text-emerald-900 dark:text-emerald-100'>
                    Backup
                  </span>
                  <Lock className='h-3 w-3 text-emerald-500' />
                </div>
                <div className='mt-0.5 text-[10px] text-emerald-700 dark:text-emerald-300'>
                  12:45 - 13:35
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
