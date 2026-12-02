import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { nostrApi } from '@/lib/api';
import { useAppStore } from '@/lib/store';
import { withRecipientOutboxRelays } from '@/lib/outbox';
import { ParsedRSVP, parseRSVP } from '@/lib/nostr-utils';

export function useRSVPs(eventCoordinate?: string, eventAuthor?: string) {
  const { activePubkey, accounts, getAllRelays } = useAppStore();
  const activeAccount = activePubkey ? accounts[activePubkey] : null;
  const pubkey = activePubkey;
  const nsec = activeAccount?.nsec;
  const clientNsec = activeAccount?.clientNsec;
  const queryClient = useQueryClient();

  const rsvpsQuery = useQuery({
    queryKey: ['rsvps', eventCoordinate],
    queryFn: async () => {
      if (!eventCoordinate || !pubkey) return [];
      const rawEvents = await nostrApi.fetchRSVPs(
        eventCoordinate,
        getAllRelays()
      );
      return rawEvents
        .map(parseRSVP)
        .filter((r): r is ParsedRSVP => r !== null)
        .sort((a, b) => b.createdAt - a.createdAt); // Latest first
    },
    enabled: !!eventCoordinate && !!pubkey,
    staleTime: 60000,
  });

  const publishRSVPMutation = useMutation({
    mutationFn: async (params: {
      status: 'accepted' | 'declined' | 'tentative';
      fb?: 'free' | 'busy';
      content?: string;
    }) => {
      if (!nsec || !eventCoordinate) throw new Error('Missing nsec or event');
      return nostrApi.publishRSVP(
        nsec,
        await withRecipientOutboxRelays(getAllRelays(), [eventAuthor], pubkey),
        eventCoordinate,
        params.status,
        eventAuthor,
        clientNsec || undefined,
        params.status === 'declined' ? undefined : params.fb,
        params.content
      );
    },
    onMutate: async (params: {
      status: 'accepted' | 'declined' | 'tentative';
      fb?: 'free' | 'busy';
      content?: string;
    }) => {
      // Optimistic update: immediately reflect the new status in the UI
      await queryClient.cancelQueries({ queryKey: ['rsvps', eventCoordinate] });
      const previous = queryClient.getQueryData<ParsedRSVP[]>([
        'rsvps',
        eventCoordinate,
      ]);

      if (pubkey) {
        queryClient.setQueryData<ParsedRSVP[]>(
          ['rsvps', eventCoordinate],
          (old) => {
            const existing = (old || []).filter((r) => r.pubkey !== pubkey);
            const updated: ParsedRSVP = {
              id: myRSVP?.id || 'optimistic',
              pubkey,
              status: params.status,
              eventId: eventCoordinate || '',
              createdAt: Math.floor(Date.now() / 1000),
              fb: params.status === 'declined' ? undefined : params.fb,
              content: params.content,
            };
            return [...existing, updated];
          }
        );
      }

      return { previous };
    },
    onError: (_err, _status, context) => {
      // Roll back on error
      if (context?.previous) {
        queryClient.setQueryData(['rsvps', eventCoordinate], context.previous);
      }
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ['rsvps', eventCoordinate] });
    },
  });

  // Unique RSVPs (one per pubkey, latest counts)
  const uniqueRSVPs = (rsvpsQuery.data || []).reduce(
    (acc, rsvp) => {
      if (!acc[rsvp.pubkey] || acc[rsvp.pubkey].createdAt < rsvp.createdAt) {
        acc[rsvp.pubkey] = rsvp;
      }
      return acc;
    },
    {} as Record<string, ParsedRSVP>
  );

  const rsvpList = Object.values(uniqueRSVPs);
  const myRSVP = pubkey ? uniqueRSVPs[pubkey] : undefined;

  return {
    rsvps: rsvpList,
    isLoading: rsvpsQuery.isLoading,
    publishRSVP: publishRSVPMutation.mutateAsync,
    isPublishing: publishRSVPMutation.isPending,
    myRSVP,
  };
}
