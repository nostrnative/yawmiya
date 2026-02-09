import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { nostrApi, CalendarRequest } from '@/lib/api';
import { parseCalendar } from '@/lib/nostr-utils';
import { useAppStore } from '@/lib/store';

export function useCalendars() {
  const { activePubkey, accounts, getAllRelays } = useAppStore();
  const activeAccount = activePubkey ? accounts[activePubkey] : null;
  const pubkey = activePubkey;
  const nsec = activeAccount?.nsec;
  const clientNsec = activeAccount?.clientNsec;
  const queryClient = useQueryClient();

  const calendarsQuery = useQuery({
    queryKey: ['calendars', pubkey],
    queryFn: async () => {
      if (!pubkey) return [];
      const events = await nostrApi.fetchCalendars(pubkey, getAllRelays());
      return events.map(parseCalendar);
    },
    enabled: !!pubkey,
  });

  const createCalendarMutation = useMutation({
    mutationFn: (calendar: CalendarRequest) => {
      if (!nsec) throw new Error('No nsec');
      return nostrApi.publishCalendar(
        nsec,
        getAllRelays(),
        calendar,
        clientNsec || undefined
      );
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['calendars', pubkey] });
    },
  });

  const deleteCalendarMutation = useMutation({
    mutationFn: (identifier: string) => {
      if (!nsec) throw new Error('No nsec');
      return nostrApi.deleteCalendar(
        nsec,
        getAllRelays(),
        identifier,
        clientNsec || undefined
      );
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['calendars', pubkey] });
    },
  });

  const updateCalendarMutation = useMutation({
    mutationFn: (calendar: CalendarRequest) => {
      if (!nsec) throw new Error('No nsec');
      return nostrApi.publishCalendar(
        nsec,
        getAllRelays(),
        calendar,
        clientNsec || undefined
      );
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['calendars', pubkey] });
    },
  });

  return {
    calendars: calendarsQuery.data || [],
    isLoading: calendarsQuery.isLoading,
    createCalendar: createCalendarMutation.mutateAsync,
    isCreating: createCalendarMutation.isPending,
    updateCalendar: updateCalendarMutation.mutateAsync,
    isUpdating: updateCalendarMutation.isPending,
    deleteCalendar: deleteCalendarMutation.mutateAsync,
    isDeleting: deleteCalendarMutation.isPending,
  };
}
