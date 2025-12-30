'use client';

import { format } from 'date-fns';
import { Users, Lock } from 'lucide-react';
import { cn } from '@/lib/utils';

export default function DayDemo() {
  const today = new Date();

  return (
    <div className='mx-auto flex h-full w-full max-w-sm flex-col overflow-hidden bg-card'>
      {/* Header */}
      <div className='flex items-center justify-between border-b border-border bg-muted/30 p-3'>
        <div className='flex flex-col'>
          <span className='text-[10px] font-bold tracking-widest text-indigo-600 uppercase dark:text-indigo-400'>
            {format(today, 'EEEE')}
          </span>
          <span className='text-xl font-bold tracking-tight'>
            {format(today, 'MMMM d')}
          </span>
        </div>
        <div className='flex h-8 w-8 items-center justify-center rounded-full bg-indigo-600 text-white shadow-lg shadow-indigo-500/30'>
          <span className='text-sm font-bold'>{format(today, 'd')}</span>
        </div>
      </div>

      {/* Grid Area */}
      <div className='relative flex flex-1 flex-col overflow-hidden'>
        {/* Time Axis */}
        <div className='flex flex-1'>
          <div className='w-12 flex-shrink-0 border-r border-border bg-muted/20 py-2 text-right text-[10px] font-bold text-muted-foreground'>
            <div className='relative h-12'>09:00</div>
            <div className='relative h-12'>10:00</div>
            <div className='relative h-12'>11:00</div>
            <div className='relative h-12'>12:00</div>
            <div className='relative h-12'>13:00</div>
            <div className='relative h-12'>14:00</div>
          </div>

          <div className='relative flex-1 bg-card'>
            {/* Grid Lines */}
            <div className='absolute inset-0 flex flex-col'>
              {[0, 1, 2, 3, 4, 5].map((i) => (
                <div
                  key={i}
                  className='h-12 border-b border-dashed border-border/30'
                />
              ))}
            </div>

            {/* Current Time Line (Fake) */}
            <div
              className='absolute right-0 left-0 z-10 border-t-2 border-red-500 shadow-[0_0_8px_rgba(239,68,68,0.4)]'
              style={{ top: '130px' }}
            >
              <div className='absolute -top-[5px] -left-1.5 h-2.5 w-2.5 rounded-full bg-red-500' />
            </div>

            {/* Event 1 */}
            <div
              className={cn(
                'absolute right-2 left-2 z-20 overflow-hidden rounded border border-indigo-500/20 bg-indigo-500/10 p-2 text-xs shadow-md transition-transform hover:scale-[1.02]'
              )}
              style={{ top: '50px', height: '80px' }}
            >
              <div className='absolute top-0 bottom-0 left-0 w-1 bg-indigo-600' />
              <div className='pl-2.5'>
                <div className='flex items-start justify-between'>
                  <span className='font-bold text-foreground'>
                    Global Sync
                  </span>
                  <Users className='h-3.5 w-3.5 text-indigo-500' />
                </div>
                <div className='mt-0.5 text-[10px] font-bold text-indigo-600/80 dark:text-indigo-400'>
                  10:00 - 11:30
                </div>
                <div className='mt-2 flex -space-x-1.5'>
                  {[1, 2, 3].map((i) => (
                    <div
                      key={i}
                      className='h-5 w-5 rounded-full border-2 border-card bg-indigo-200 shadow-sm dark:bg-indigo-900'
                    />
                  ))}
                </div>
              </div>
            </div>

            {/* Event 2 */}
            <div
              className={cn(
                'absolute right-2 left-2 z-20 overflow-hidden rounded border border-emerald-500/20 bg-emerald-500/10 p-2 text-xs shadow-md transition-transform hover:scale-[1.02]'
              )}
              style={{ top: '180px', height: '50px' }}
            >
              <div className='absolute top-0 bottom-0 left-0 w-1 bg-emerald-500' />
              <div className='pl-2.5'>
                <div className='flex items-start justify-between'>
                  <span className='font-bold text-foreground'>
                    Backup
                  </span>
                  <Lock className='h-3.5 w-3.5 text-emerald-500' />
                </div>
                <div className='mt-0.5 text-[10px] font-bold text-emerald-600/80 dark:text-emerald-400'>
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
