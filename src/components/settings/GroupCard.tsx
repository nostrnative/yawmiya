import { useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Crown,
  Lock,
  LogOut,
  Send,
  UserMinus,
  Users,
} from 'lucide-react';
import type { GroupSummary, UserProfile } from '@/lib/api';
import { memberLabel, sortMembers } from '@/lib/groups';
import { formatPubkey } from '@/lib/utils';
import ContactSelector from '@/components/ContactSelector';

interface GroupCardProps {
  group: GroupSummary;
  myPubkey: string | null;
  profiles: Record<string, UserProfile | undefined>;
  busy: boolean;
  /** Resolves true when the invites were sent. */
  onInvite: (members: string[]) => Promise<boolean>;
  onRemove: (member: string) => void;
  onLeave: () => void;
}

function roleBadge(group: GroupSummary): string {
  if (group.personal) return 'Only you';
  return group.is_admin ? 'Admin' : 'Member';
}

export function GroupCard({
  group,
  myPubkey,
  profiles,
  busy,
  onInvite,
  onRemove,
  onLeave,
}: GroupCardProps) {
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const memberPks = group.members.map((m) => m.pubkey);
  const canManage = group.is_admin && !group.personal;
  const label = (pk: string) =>
    pk === myPubkey ? 'You' : memberLabel(pk, profiles, formatPubkey);

  const sendInvites = async () => {
    if (selected.length === 0) return;
    if (await onInvite(selected)) setSelected([]);
  };

  return (
    <div className='rounded-2xl border border-zinc-100 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-950'>
      <button
        type='button'
        onClick={() => setOpen((v) => !v)}
        className='flex w-full items-center justify-between gap-3 text-left'
      >
        <div className='flex min-w-0 items-center gap-3'>
          <div className='shrink-0 rounded-xl bg-zinc-100 p-2.5 dark:bg-zinc-800'>
            {group.personal ? (
              <Lock className='h-4 w-4 text-zinc-600 dark:text-zinc-400' />
            ) : (
              <Users className='h-4 w-4 text-zinc-600 dark:text-zinc-400' />
            )}
          </div>
          <div className='min-w-0'>
            <p className='truncate text-sm font-bold'>{group.name}</p>
            <p className='truncate text-xs text-zinc-500'>
              {roleBadge(group)}
              {!group.personal &&
                ` · ${group.members.length} member${group.members.length === 1 ? '' : 's'}`}
            </p>
          </div>
        </div>
        {open ? (
          <ChevronUp size={16} className='shrink-0 text-zinc-400' />
        ) : (
          <ChevronDown size={16} className='shrink-0 text-zinc-400' />
        )}
      </button>

      {open && (
        <div className='mt-4 space-y-4'>
          {group.personal ? (
            <p className='text-xs text-zinc-500'>
              Your own encrypted calendar. Only your devices can read it.
            </p>
          ) : (
            <ul className='space-y-1'>
              {sortMembers(group.members, myPubkey).map((m) => (
                <li
                  key={m.pubkey}
                  className='flex items-center justify-between rounded-xl px-2 py-1.5 hover:bg-zinc-50 dark:hover:bg-zinc-900'
                >
                  <span className='flex min-w-0 items-center gap-2 text-sm'>
                    {m.role === 'admin' && (
                      <Crown size={12} className='shrink-0 text-amber-500' />
                    )}
                    <span className='truncate'>{label(m.pubkey)}</span>
                  </span>
                  {canManage && m.pubkey !== myPubkey && (
                    <button
                      type='button'
                      disabled={busy}
                      onClick={() => onRemove(m.pubkey)}
                      title='Remove member'
                      className='p-1 text-zinc-400 hover:text-red-500 disabled:opacity-50'
                    >
                      <UserMinus size={16} />
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}

          {canManage && (
            <div className='space-y-2'>
              <p className='text-xs font-bold text-zinc-500 uppercase'>
                Invite people
              </p>
              <ContactSelector
                multiple
                selectedPubkeys={selected}
                onSelect={(pks) =>
                  setSelected(pks.filter((pk) => !memberPks.includes(pk)))
                }
                disabled={busy}
              />
              <button
                type='button'
                onClick={sendInvites}
                disabled={busy || selected.length === 0}
                className='flex items-center gap-2 rounded-xl bg-zinc-900 px-4 py-2 text-sm font-bold text-white disabled:opacity-50 dark:bg-zinc-50 dark:text-zinc-900'
              >
                <Send size={14} />
                Send {selected.length > 0 ? selected.length : ''} invite
                {selected.length === 1 ? '' : 's'}
              </button>
            </div>
          )}

          {!group.personal && (
            <button
              type='button'
              onClick={onLeave}
              disabled={busy}
              className='flex items-center gap-2 text-xs font-bold text-red-500 hover:text-red-600 disabled:opacity-50'
            >
              <LogOut size={14} />
              Leave calendar
            </button>
          )}
        </div>
      )}
    </div>
  );
}
