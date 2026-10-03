import { KeyRound } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useRekeyPending } from '@/hooks/useGroups';

/**
 * Shown while a shared private calendar was re-keyed (a member was removed)
 * and this device hasn't picked up the new key yet. Its events stay visible
 * read-only; Private Calendars runs an invite check when it opens.
 */
export function RekeyBanner() {
  const pending = useRekeyPending();
  const navigate = useNavigate();
  if (pending.length === 0) return null;
  return (
    <div
      role='status'
      className='flex items-center justify-between gap-3 border-b border-amber-200 bg-amber-50 px-4 py-2 text-xs text-amber-800 dark:border-amber-900/50 dark:bg-amber-900/20 dark:text-amber-200'
    >
      <span className='flex min-w-0 items-center gap-2'>
        <KeyRound size={14} className='shrink-0' />
        <span className='truncate'>
          {pending.length === 1
            ? 'A shared calendar was re-keyed.'
            : `${pending.length} shared calendars were re-keyed.`}
        </span>
      </span>
      <button
        type='button'
        onClick={() => navigate('/settings/private-calendars')}
        className='shrink-0 rounded-lg bg-amber-600 px-3 py-1 font-bold text-white hover:bg-amber-700'
      >
        Check invites
      </button>
    </div>
  );
}
