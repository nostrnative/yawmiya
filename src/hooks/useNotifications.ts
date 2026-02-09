import { useQuery } from '@tanstack/react-query';
import { useAppStore } from '@/lib/store';
import { nostrApi } from '@/lib/api';
import { parseRSVP, parseNostrEvent, ParsedEvent } from '@/lib/nostr-utils';
import { useMemo } from 'react';

export interface NotificationItem {
  id: string; // RSVP or Event ID
  pubkey: string;
  type: 'rsvp' | 'invitation' | 'deletion';
  status?: 'accepted' | 'declined' | 'tentative';
  eventId: string; // Parent Event ID
  createdAt: number;
  eventTitle?: string;
  eventStart?: number;
  event?: ParsedEvent;
}

export function useNotifications() {
  const {
    activePubkey,
    accounts,
    getAllRelays,
    lastNotificationVisit,
    setLastNotificationVisit,
  } = useAppStore();
  const activeAccount = activePubkey ? accounts[activePubkey] : null;
  const pubkey = activePubkey;
  const nsec = activeAccount?.nsec;
  const clientNsec = activeAccount?.clientNsec;

  // 1. Fetch received RSVPs
  const rsvpsQuery = useQuery({
    queryKey: ['notifications', 'rsvps', pubkey],
    queryFn: () =>
      pubkey ? nostrApi.fetchReceivedRSVPs(pubkey, getAllRelays()) : [],
    enabled: !!pubkey,
    staleTime: 10000,
    refetchInterval: 20000,
  });

  // 2. Fetch Events where I am a participant or mention (Invitations)
  const invitationsQuery = useQuery({
    queryKey: ['notifications', 'invitations', pubkey],
    queryFn: async () => {
      if (!pubkey) return [];
      // Fetch calendar events where current user is invited (p tag)
      return await nostrApi.fetchEvents(
        pubkey,
        getAllRelays(),
        undefined,
        undefined,
        undefined,
        [pubkey] // Fetch events where pubkey is in p-tag
      );
    },
    enabled: !!pubkey,
    staleTime: 30000,
  });

  // 3. Fetch Deletions
  const deletionsQuery = useQuery({
    queryKey: ['notifications', 'deletions', pubkey],
    queryFn: async () => {
      if (!pubkey) return [];
      // Kind 5 deletions - ideally we'd filter for relevant ones but for now fetch recent
      const raw = await nostrApi.fetchEvents(
        pubkey,
        getAllRelays(),
        undefined,
        Math.floor(Date.now() / 1000) - 86400 * 7, // Last 7 days
        undefined,
        undefined,
        undefined
      );
      return raw.filter((ev) => ev.kind === 5);
    },
    enabled: !!pubkey,
    staleTime: 60000,
  });

  // 4. Fetch All My Events (to map RSVPs to titles)
  const eventsQuery = useQuery({
    queryKey: ['events', pubkey, 'all'],
    queryFn: async () => {
      if (!pubkey) return [];
      const rawEvents = await nostrApi.fetchEvents(
        pubkey,
        getAllRelays(),
        nsec || undefined,
        undefined,
        undefined,
        undefined,
        clientNsec || undefined
      );
      return rawEvents.map(parseNostrEvent);
    },
    enabled: !!pubkey,
    staleTime: 30000,
  });

  // 5. Combine Data
  const notifications: NotificationItem[] = useMemo(() => {
    const items: NotificationItem[] = [];
    const eventMap = new Map<string, ParsedEvent>();

    if (eventsQuery.data) {
      eventsQuery.data.forEach((e) => {
        eventMap.set(e.id, e);
        if (e.identifier) {
          const coord = `${e.kind}:${e.pubkey}:${e.identifier}`;
          eventMap.set(coord, e);
        }
      });
    }

    // Process RSVPs
    if (rsvpsQuery.data) {
      rsvpsQuery.data.forEach((ev) => {
        if (ev.pubkey === pubkey) return; // Ignore self
        const parsed = parseRSVP(ev);
        if (!parsed) return;
        const parentEvent = eventMap.get(parsed.eventId);

        items.push({
          id: parsed.id,
          pubkey: parsed.pubkey,
          type: 'rsvp',
          status: parsed.status,
          eventId: parsed.eventId,
          createdAt: parsed.createdAt,
          eventTitle: parentEvent?.title,
          eventStart: parentEvent?.start,
          event: parentEvent,
        });
      });
    }

    // Process Invitations (Events where user is invited)
    if (invitationsQuery.data) {
      invitationsQuery.data.forEach((ev) => {
        if (ev.pubkey === pubkey) return; // Ignore self-invites
        const parsed = parseNostrEvent(ev);

        // Check if we already have an RSVP for this
        // Basic check: only show if no RSVP from us exists yet or it's new
        items.push({
          id: ev.id,
          pubkey: ev.pubkey,
          type: 'invitation',
          eventId: ev.id, // Or coord
          createdAt: ev.created_at,
          eventTitle: parsed.title,
          eventStart: parsed.start,
          event: parsed,
        });
      });
    }

    // Process Deletions
    if (deletionsQuery.data) {
      deletionsQuery.data.forEach((ev) => {
        // Find which event it refers to
        const eTag = ev.tags.find((t) => t[0] === 'e');
        const aTag = ev.tags.find((t) => t[0] === 'a');
        const targetId = eTag?.[1] || aTag?.[1];

        if (!targetId) return;

        // Only care if it's an event we know about or created
        const parentEvent = eventMap.get(targetId);
        if (!parentEvent && ev.pubkey !== pubkey) return;

        items.push({
          id: ev.id,
          pubkey: ev.pubkey,
          type: 'deletion',
          eventId: targetId,
          createdAt: ev.created_at,
          eventTitle: parentEvent?.title || 'Unknown Event',
          event: parentEvent,
        });
      });
    }

    // Sort by created_at desc
    return items.sort((a, b) => b.createdAt - a.createdAt);
  }, [
    rsvpsQuery.data,
    invitationsQuery.data,
    deletionsQuery.data,
    eventsQuery.data,
    pubkey,
  ]);

  const hasUnread = useMemo(() => {
    if (notifications.length === 0) return false;
    return notifications[0].createdAt > lastNotificationVisit;
  }, [notifications, lastNotificationVisit]);

  const unreadCount = useMemo(() => {
    return notifications.filter((n) => n.createdAt > lastNotificationVisit)
      .length;
  }, [notifications, lastNotificationVisit]);

  const markAllAsRead = () => {
    if (notifications.length > 0) {
      const newest = notifications[0].createdAt;
      if (newest > lastNotificationVisit) {
        setLastNotificationVisit(newest);
      }
    }
  };

  return {
    notifications,
    isLoading:
      rsvpsQuery.isLoading ||
      invitationsQuery.isLoading ||
      deletionsQuery.isLoading ||
      eventsQuery.isLoading,
    hasUnread,
    unreadCount,
    markAllAsRead,
    refetch: async () => {
      await Promise.all([
        rsvpsQuery.refetch(),
        invitationsQuery.refetch(),
        deletionsQuery.refetch(),
        eventsQuery.refetch(),
      ]);
    },
  };
}
