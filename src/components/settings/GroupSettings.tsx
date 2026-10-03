import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Check, Mail, RefreshCw, X } from 'lucide-react';
import { nostrApi, type GroupSummary, type UserProfile } from '@/lib/api';
import { inviteCheckLabel, memberLabel } from '@/lib/groups';
import { useAppStore } from '@/lib/store';
import { formatPubkey } from '@/lib/utils';
import { useGroups } from '@/hooks/useGroups';
import ConfirmationModal from '@/components/shared/ConfirmationModal';
import { SettingPage } from './shared';
import { GroupCard } from './GroupCard';

type PendingAction =
  | { kind: 'remove'; group: GroupSummary; member: string }
  | { kind: 'leave'; group: GroupSummary };

function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

export function GroupSettings({ onBack }: { onBack: () => void }) {
  const { activePubkey, getAllRelays } = useAppStore();
  const {
    groups,
    invites,
    isLoading,
    error,
    create,
    invite,
    removeMember,
    leave,
    accept,
    decline,
    check,
  } = useGroups();
  const [newName, setNewName] = useState('');
  const [pending, setPending] = useState<PendingAction | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  // Invite discovery is explicit and batched (a remote signer pays 2
  // requests per gift wrap); run one batch whenever the page opens.
  const checkedOnOpen = useRef(false);
  const { mutate: runCheck } = check;
  useEffect(() => {
    if (checkedOnOpen.current) return;
    checkedOnOpen.current = true;
    runCheck(undefined, {
      onError: (e) => setActionError(errorText(e)),
    });
  }, [runCheck]);

  const pubkeys = useMemo(() => {
    const all = new Set<string>();
    groups.forEach((g) => g.members.forEach((m) => all.add(m.pubkey)));
    invites.forEach((i) => all.add(i.invited_by));
    return [...all].sort();
  }, [groups, invites]);

  const { data: profiles = {} } = useQuery({
    queryKey: ['profiles', 'group-members', pubkeys],
    queryFn: async () => {
      const list = await nostrApi.fetchProfiles(pubkeys, getAllRelays());
      return Object.fromEntries(list.map((p) => [p.pubkey, p])) as Record<
        string,
        UserProfile
      >;
    },
    enabled: pubkeys.length > 0,
    staleTime: 5 * 60_000,
  });

  const busy =
    create.isPending ||
    invite.isPending ||
    removeMember.isPending ||
    leave.isPending ||
    accept.isPending ||
    decline.isPending ||
    check.isPending;

  const run = async (action: () => Promise<unknown>): Promise<boolean> => {
    setActionError(null);
    try {
      await action();
      return true;
    } catch (e) {
      setActionError(errorText(e));
      return false;
    }
  };

  const confirmPending = () => {
    const action = pending;
    setPending(null);
    if (!action) return;
    if (action.kind === 'remove') {
      run(() =>
        removeMember.mutateAsync({
          groupPk: action.group.group_pk,
          member: action.member,
        })
      );
    } else {
      run(() => leave.mutateAsync(action.group.group_pk));
    }
  };

  const createGroup = () =>
    run(async () => {
      await create.mutateAsync(newName.trim());
      setNewName('');
    });

  const shownError = actionError || (error ? errorText(error) : null);

  return (
    <SettingPage
      title='Private Calendars'
      description='End-to-end encrypted calendars you can share.'
      onBack={onBack}
    >
      <ConfirmationModal
        isOpen={!!pending}
        title={
          pending?.kind === 'remove' ? 'Remove member?' : 'Leave calendar?'
        }
        description={
          pending?.kind === 'remove'
            ? `${memberLabel(pending.member, profiles, formatPubkey)} loses access to everything added from now on. The calendar moves to a new key; they keep what they already saw.`
            : 'It disappears from all your devices. You need a new invite to rejoin.'
        }
        confirmLabel={pending?.kind === 'remove' ? 'Remove' : 'Leave'}
        onConfirm={confirmPending}
        onCancel={() => setPending(null)}
      />

      <div className='space-y-3 py-6'>
        {shownError && (
          <p className='rounded-xl bg-red-50 p-3 text-xs text-red-600 dark:bg-red-900/20'>
            {shownError}
          </p>
        )}

        <div className='flex items-center justify-between gap-3 px-1'>
          <p className='text-xs text-zinc-500'>
            {check.isPending
              ? 'Looking for invites...'
              : check.data
                ? `${invites.length} pending invite${invites.length === 1 ? '' : 's'}`
                : 'Invites from others appear here.'}
          </p>
          <button
            type='button'
            disabled={busy}
            onClick={() => run(() => check.mutateAsync())}
            className='flex shrink-0 items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold text-zinc-600 ring-1 ring-zinc-200 disabled:opacity-50 dark:text-zinc-300 dark:ring-zinc-700'
          >
            <RefreshCw
              size={12}
              className={check.isPending ? 'animate-spin' : undefined}
            />
            {inviteCheckLabel(check.data)}
          </button>
        </div>

        {invites.map((inv) => (
          <div
            key={inv.id}
            className='flex items-center justify-between gap-3 rounded-2xl border border-indigo-200 bg-indigo-50 p-4 dark:border-indigo-800 dark:bg-indigo-900/20'
          >
            <div className='flex min-w-0 items-center gap-3'>
              <Mail size={18} className='shrink-0 text-indigo-600' />
              <div className='min-w-0'>
                <p className='truncate text-sm font-bold'>{inv.name}</p>
                <p className='truncate text-xs text-zinc-500'>
                  Invited by{' '}
                  {memberLabel(inv.invited_by, profiles, formatPubkey)}
                </p>
              </div>
            </div>
            <div className='flex shrink-0 gap-2'>
              <button
                type='button'
                disabled={busy}
                onClick={() => run(() => accept.mutateAsync(inv.id))}
                className='flex items-center gap-1 rounded-xl bg-indigo-600 px-3 py-1.5 text-xs font-bold text-white disabled:opacity-50'
              >
                <Check size={14} /> Accept
              </button>
              <button
                type='button'
                disabled={busy}
                onClick={() => run(() => decline.mutateAsync(inv.id))}
                className='flex items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-bold text-zinc-500 ring-1 ring-zinc-200 disabled:opacity-50 dark:ring-zinc-700'
              >
                <X size={14} /> Decline
              </button>
            </div>
          </div>
        ))}

        {isLoading && groups.length === 0 && (
          <p className='p-4 text-center text-xs text-zinc-500'>
            Loading private calendars...
          </p>
        )}

        {!isLoading && groups.length === 0 && (
          <p className='p-4 text-center text-xs text-zinc-500'>
            No private calendars yet. Your personal one is created with your
            first invisible event.
          </p>
        )}

        {groups.map((g) => (
          <GroupCard
            key={g.group_pk}
            group={g}
            myPubkey={activePubkey}
            profiles={profiles}
            busy={busy}
            onInvite={(members) =>
              run(() => invite.mutateAsync({ groupPk: g.group_pk, members }))
            }
            onRemove={(member) =>
              setPending({ kind: 'remove', group: g, member })
            }
            onLeave={() => setPending({ kind: 'leave', group: g })}
          />
        ))}

        <div className='flex gap-2 rounded-2xl border border-zinc-100 bg-zinc-50 p-2 dark:border-zinc-800 dark:bg-zinc-900/30'>
          <input
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && newName.trim() && !busy) createGroup();
            }}
            placeholder='New shared calendar...'
            maxLength={64}
            className='flex-1 rounded-xl border-none bg-white px-4 py-2 text-sm ring-1 ring-zinc-200 dark:bg-zinc-950 dark:ring-zinc-800'
          />
          <button
            type='button'
            onClick={createGroup}
            disabled={!newName.trim() || busy}
            className='rounded-xl bg-zinc-900 px-5 py-2 text-sm font-bold text-white disabled:opacity-50 dark:bg-zinc-50 dark:text-zinc-900'
          >
            Create
          </button>
        </div>
      </div>
    </SettingPage>
  );
}
