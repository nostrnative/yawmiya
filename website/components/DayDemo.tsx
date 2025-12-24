'use client';

import { format } from 'date-fns';
import { Users, Shield } from 'lucide-react';

export default function DayDemo() {
  const today = new Date();

  return (
    <div className='mx-auto w-full max-w-sm overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-lg dark:border-zinc-800 dark:bg-zinc-950'>
      <div className='border-b border-zinc-200 bg-zinc-50/50 p-4 dark:border-zinc-800 dark:bg-zinc-900/50'>
        <h3 className='text-sm font-bold tracking-tight'>
          {format(today, 'EEEE, MMMM d')}
        </h3>
      </div>
      <div className='space-y-4 p-4'>
        <div className='relative rounded-r-md border-l-4 border-indigo-500 bg-indigo-50/50 py-2 pl-4 dark:bg-indigo-900/20'>
          <div className='flex items-start justify-between'>
            <div>
              <p className='text-[10px] font-bold text-indigo-600 uppercase dark:text-indigo-400'>
                10:00 - 11:30
              </p>
              <h4 className='text-sm font-bold'>Team Strategy Session</h4>
            </div>
            <Users className='h-4 w-4 text-indigo-500' />
          </div>
          <div className='mt-2 flex -space-x-2'>
            {[1, 2, 3].map((i) => (
              <div
                key={i}
                className='flex h-6 w-6 items-center justify-center rounded-full border-2 border-white bg-zinc-200 text-[8px] font-bold dark:border-zinc-900 dark:bg-zinc-800'
              >
                P{i}
              </div>
            ))}
          </div>
        </div>

        <div className='relative rounded-r-md border-l-4 border-emerald-500 bg-emerald-50/50 py-2 pl-4 dark:bg-emerald-900/20'>
          <div className='flex items-start justify-between'>
            <div>
              <p className='text-[10px] font-bold text-emerald-600 uppercase dark:text-emerald-400'>
                14:00 - 15:00
              </p>
              <h4 className='text-sm font-bold'>Encrypted Backup</h4>
            </div>
            <Shield className='h-4 w-4 text-emerald-500' />
          </div>
        </div>
      </div>
    </div>
  );
}
