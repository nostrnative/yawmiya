import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { nostrApi, CalendarContactListRequest } from '@/lib/api';
import { useAppStore } from '@/lib/store';

export function useCalendarContacts() {
  const {
    activePubkey,
    accounts,
    setPublicContactPubkeys,
    setPrivateContactPubkeys,
  } = useAppStore();
  const activeAccount = activePubkey ? accounts[activePubkey] : null;
  const pubkey = activePubkey;
  const nsec = activeAccount?.nsec;
  const clientNsec = activeAccount?.clientNsec;
  const relays = activeAccount?.relays || [];
  const queryClient = useQueryClient();

  const contactListsQuery = useQuery({
    queryKey: ['calendarContactLists', pubkey],
    queryFn: async () => {
      if (!pubkey) return [];
      const events = await nostrApi.fetchCalendarContactLists(
        pubkey,
        relays,
        nsec || undefined,
        clientNsec || undefined
      );

      const publicList =
        events
          .find((e) =>
            e.tags.some(
              (t) => t[0] === 'd' && t[1] === 'calendar-contacts-public'
            )
          )
          ?.tags.filter((t) => t[0] === 'p')
          .map((t) => t[1]) || [];

      const privateList =
        events
          .find((e) =>
            e.tags.some(
              (t) => t[0] === 'd' && t[1] === 'calendar-contacts-private'
            )
          )
          ?.private_tags?.filter((t: string[]) => t[0] === 'p')
          .map((t: string[]) => t[1]) || [];

      setPublicContactPubkeys(publicList);
      setPrivateContactPubkeys(privateList);

      return events;
    },
    enabled: !!pubkey,
    staleTime: 0,
    gcTime: 0,
    refetchOnMount: 'always',
  });

  const updateContactListMutation = useMutation({
    mutationFn: (request: CalendarContactListRequest) => {
      if (!nsec) throw new Error('No nsec');
      return nostrApi.publishCalendarContactList(
        nsec,
        relays,
        request,
        clientNsec || undefined
      );
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: ['calendarContactLists', pubkey],
        }),
        queryClient.invalidateQueries({ queryKey: ['events'] }),
      ]);
    },
  });

  return {
    contactLists: contactListsQuery.data || [],
    isLoading: contactListsQuery.isLoading,
    updateContactList: updateContactListMutation.mutateAsync,
    isUpdating: updateContactListMutation.isPending,
  };
}
