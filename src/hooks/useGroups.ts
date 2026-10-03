import { useMemo } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { nostrApi, type GroupInvite } from '@/lib/api';
import { rekeyPendingKey, sortGroups } from '@/lib/groups';
import { useAppStore } from '@/lib/store';

function useAccountSigner() {
  const { activePubkey, accounts, getAllRelays } = useAppStore();
  const account = activePubkey ? accounts[activePubkey] : null;
  return {
    activePubkey,
    nsec: account?.nsec,
    clientNsec: account?.clientNsec || undefined,
    getAllRelays,
  };
}

/**
 * Pending private-calendar invites. They are discovered by every group sync
 * (the calendar fetch or `useGroups`); this only reads the backend's pending
 * list, so polling it costs no relay or signer traffic.
 */
export function useGroupInvites(enabled = true) {
  const { activePubkey, nsec, clientNsec, getAllRelays } = useAccountSigner();
  const query = useQuery({
    queryKey: ['groupInvites', activePubkey],
    queryFn: () =>
      nostrApi.listGroupInvites(nsec ?? '', getAllRelays(), clientNsec),
    enabled: enabled && !!nsec,
    refetchInterval: 60_000,
  });
  return query.data ?? NO_INVITES;
}

const NO_INVITES: GroupInvite[] = [];
const NO_GROUPS: string[] = [];

/**
 * Re-keyed calendars still waiting for their new key, as reported by the
 * last calendar fetch (written by `useEventQueries`; never fetched here).
 */
export function useRekeyPending(): string[] {
  const { activePubkey } = useAppStore();
  const query = useQuery({
    queryKey: rekeyPendingKey(activePubkey),
    queryFn: () => NO_GROUPS,
    enabled: false,
    staleTime: Infinity,
  });
  return query.data ?? NO_GROUPS;
}

/**
 * Private (group-key) calendars of the active account: the groups, pending
 * invites, and the sharing actions. Secrets never reach the webview; every
 * call goes through the Rust `GroupsManager`.
 */
export function useGroups(options: { enabled?: boolean } = {}) {
  const { activePubkey, nsec, clientNsec, getAllRelays } = useAccountSigner();
  const queryClient = useQueryClient();
  const enabled = (options.enabled ?? true) && !!nsec;

  const groupsQuery = useQuery({
    queryKey: ['groups', activePubkey],
    queryFn: () => nostrApi.listGroups(nsec ?? '', getAllRelays(), clientNsec),
    enabled,
    staleTime: 60_000,
  });

  const invites = useGroupInvites(enabled);

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: ['groups', activePubkey] });
    await queryClient.invalidateQueries({
      queryKey: ['groupInvites', activePubkey],
    });
    queryClient.invalidateQueries({ queryKey: ['events'] });
    queryClient.invalidateQueries({ queryKey: ['events-view'] });
  };

  const requireNsec = () => {
    if (!nsec) throw new Error('No signer for the active account');
    return nsec;
  };

  const create = useMutation({
    mutationFn: (name: string) =>
      nostrApi.createGroup(requireNsec(), getAllRelays(), name, clientNsec),
    onSuccess: refresh,
  });

  const invite = useMutation({
    mutationFn: (v: { groupPk: string; members: string[] }) =>
      nostrApi.inviteGroupMembers(
        requireNsec(),
        getAllRelays(),
        v.groupPk,
        v.members,
        clientNsec
      ),
    onSuccess: refresh,
  });

  const removeMember = useMutation({
    mutationFn: (v: { groupPk: string; member: string }) =>
      nostrApi.removeGroupMember(
        requireNsec(),
        getAllRelays(),
        v.groupPk,
        v.member,
        clientNsec
      ),
    onSuccess: refresh,
  });

  const leave = useMutation({
    mutationFn: (groupPk: string) =>
      nostrApi.leaveGroup(requireNsec(), getAllRelays(), groupPk, clientNsec),
    onSuccess: refresh,
  });

  const accept = useMutation({
    mutationFn: (inviteId: string) =>
      nostrApi.acceptGroupInvite(
        requireNsec(),
        getAllRelays(),
        inviteId,
        clientNsec
      ),
    onSuccess: refresh,
  });

  const decline = useMutation({
    mutationFn: (inviteId: string) =>
      nostrApi.declineGroupInvite(
        requireNsec(),
        getAllRelays(),
        inviteId,
        clientNsec
      ),
    onSuccess: refresh,
  });

  // Explicit, batched invite discovery (bounded signer cost); the result's
  // pending list replaces the cached one right away.
  const check = useMutation({
    mutationFn: () =>
      nostrApi.checkGroupInvites(requireNsec(), getAllRelays(), clientNsec),
    onSuccess: (result) => {
      queryClient.setQueryData(['groupInvites', activePubkey], result.invites);
      // Own key backups or rotations may have been merged: refresh the
      // groups and the calendar (which also clears a re-key banner).
      if (result.scanned > 0) {
        queryClient.invalidateQueries({ queryKey: ['groups', activePubkey] });
        queryClient.invalidateQueries({ queryKey: ['events'] });
        queryClient.invalidateQueries({ queryKey: ['events-view'] });
      }
    },
  });

  const groups = useMemo(
    () => sortGroups(groupsQuery.data ?? []),
    [groupsQuery.data]
  );

  return {
    groups,
    invites,
    isLoading: groupsQuery.isLoading,
    error: groupsQuery.error,
    refetch: refresh,
    create,
    invite,
    removeMember,
    leave,
    accept,
    decline,
    check,
  };
}
