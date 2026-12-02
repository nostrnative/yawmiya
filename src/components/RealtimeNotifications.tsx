import { useEffect, useState } from 'react';
import { listen } from '@tauri-apps/api/event';
import { Bell, Calendar, Users, X } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { nostrApi } from '@/lib/api';
import {
  isPlaceholderOfDecrypted,
  parseNostrEvent,
  ParsedEvent,
} from '@/lib/nostr-utils';
import { useAppStore } from '@/lib/store';

interface EventData {
  id: string;
  pubkey: string;
  created_at: number;
  kind: number;
  tags: string[][];
  content: string;
}

interface CalendarEventNotification {
  type: 'NewEvent' | 'NewRSVP' | 'UpdatedEvent' | 'DeletedEvent';
  event?: EventData;
  rsvp?: EventData;
  event_id?: string;
  is_invitation?: boolean;
}

interface ToastNotification {
  id: string;
  type: 'invitation' | 'rsvp' | 'update' | 'delete';
  title: string;
  message: string;
  timestamp: number;
}

const EVENT_QUERY_KEYS = ['events-view'] as const;

function invalidateAllEvents(queryClient: ReturnType<typeof useQueryClient>) {
  for (const key of EVENT_QUERY_KEYS) {
    queryClient.invalidateQueries({ queryKey: [key] });
  }
}

/**
 * Injects a parsed event directly into the query caches for instant display.
 * This avoids waiting for the next refetch cycle.
 */
function injectEventIntoCache(
  queryClient: ReturnType<typeof useQueryClient>,
  event: ParsedEvent
) {
  for (const key of EVENT_QUERY_KEYS) {
    queryClient.setQueriesData(
      { queryKey: [key] },
      (old: ParsedEvent[] | undefined) => {
        if (!old) return [event];

        // Keep an already-decrypted copy of this event over our placeholder.
        if (old.some((e) => isPlaceholderOfDecrypted(event, e))) return old;

        // Replace existing event with same identifier, or append
        const filtered = old.filter(
          (e) => e.identifier !== event.identifier || e.pubkey !== event.pubkey
        );
        return [...filtered, event];
      }
    );
  }
}

/**
 * Removes an event from all query caches by ID or coordinate.
 */
function removeEventFromCache(
  queryClient: ReturnType<typeof useQueryClient>,
  eventId: string
) {
  for (const key of EVENT_QUERY_KEYS) {
    queryClient.setQueriesData(
      { queryKey: [key] },
      (old: ParsedEvent[] | undefined) => {
        if (!old) return [];
        return old.filter(
          (e) =>
            e.id !== eventId &&
            `${e.kind}:${e.pubkey}:${e.identifier}` !== eventId
        );
      }
    );
  }
}

/**
 * Converts a subscription EventData into a NostrEvent-like shape
 * that parseNostrEvent can consume.
 */
function toNostrEvent(data: EventData) {
  const isPrivate =
    data.tags?.some((t) => t[0] === 'private' && t[1] === 'true') ?? false;

  // For private events, the subscription doesn't carry decrypted content.
  // Add a placeholder title tag so parseNostrEvent has something to display,
  // and clear the encrypted content so it doesn't leak into the description.
  const tags = isPrivate
    ? [
        ...(data.tags || []).filter((t) => t[0] !== 'title'),
        ['title', 'Private Event'],
      ]
    : data.tags;

  return {
    id: data.id,
    pubkey: data.pubkey,
    created_at: data.created_at,
    kind: data.kind,
    tags,
    content: isPrivate ? '' : data.content,
    is_private: isPrivate,
  };
}

export default function RealtimeNotifications() {
  const [notifications, setNotifications] = useState<ToastNotification[]>([]);
  const [processedIds, setProcessedIds] = useState<Set<string>>(new Set());
  const queryClient = useQueryClient();
  const { setCachedEvents, removeCachedEvents } = useAppStore();

  useEffect(() => {
    const setupListener = async () => {
      const unlisten = await listen<CalendarEventNotification>(
        'calendar-event-notification',
        (event) => {
          const notification = event.payload;

          // Deduplicate
          const notificationId = `${notification.type}-${
            notification.event?.id ||
            notification.rsvp?.id ||
            notification.event_id ||
            'unknown'
          }-${notification.rsvp?.created_at || notification.event?.created_at || Date.now()}`;

          if (processedIds.has(notificationId)) return;

          setProcessedIds((prev) => {
            const next = new Set(prev);
            next.add(notificationId);
            if (next.size > 100) {
              return new Set(Array.from(next).slice(-50));
            }
            return next;
          });

          // --- Inject event directly into cache for instant display ---
          handleCacheUpdate(notification);

          // --- Show toast ---
          const toast = buildToast(notification);
          if (toast) {
            setNotifications((prev) => [...prev, toast]);
            setTimeout(() => {
              setNotifications((prev) => prev.filter((n) => n.id !== toast.id));
            }, 5000);
          }
        }
      );

      return unlisten;
    };

    setupListener();
  }, [queryClient, processedIds]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleCacheUpdate = (notification: CalendarEventNotification) => {
    switch (notification.type) {
      case 'NewEvent':
      case 'UpdatedEvent':
        if (notification.event) {
          const parsed = parseNostrEvent(toNostrEvent(notification.event));
          // Inject into React Query cache (instant display)
          injectEventIntoCache(queryClient, parsed);
          // Also add to Zustand's additive cache (survives year switches)
          setCachedEvents([parsed]);
        }
        if (notification.is_invitation) {
          nostrApi.triggerSync().catch(() => {});
        }
        invalidateAllEvents(queryClient);
        break;

      case 'NewRSVP':
        queryClient.invalidateQueries({ queryKey: ['notifications'] });
        queryClient.invalidateQueries({ queryKey: ['rsvps'] });
        queryClient.invalidateQueries({ queryKey: ['userRSVPs'] });
        break;

      case 'DeletedEvent':
        if (notification.event_id) {
          removeEventFromCache(queryClient, notification.event_id);
          // Also remove from Zustand's additive cache
          removeCachedEvents([notification.event_id]);
        }
        invalidateAllEvents(queryClient);
        break;
    }
  };

  const dismissNotification = (id: string) => {
    setNotifications((prev) => prev.filter((n) => n.id !== id));
  };

  if (notifications.length === 0) return null;

  return (
    <div className='fixed top-4 right-4 z-50 max-w-sm space-y-2'>
      {notifications.map((n) => (
        <div
          key={n.id}
          className={`rounded-lg border p-4 shadow-lg ${getBackgroundColor(n.type)} animate-in slide-in-from-right-2 duration-300`}
        >
          <div className='flex items-start gap-3'>
            {getIcon(n.type)}
            <div className='min-w-0 flex-1'>
              <h3 className='text-sm font-medium text-gray-900 dark:text-gray-100'>
                {n.title}
              </h3>
              <p className='mt-1 text-sm text-gray-600 dark:text-gray-400'>
                {n.message}
              </p>
            </div>
            <button
              onClick={() => dismissNotification(n.id)}
              className='text-gray-400 transition-colors hover:text-gray-600 dark:hover:text-gray-200'
            >
              <X className='h-4 w-4' />
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}

function buildToast(
  notification: CalendarEventNotification
): ToastNotification | null {
  switch (notification.type) {
    case 'NewEvent':
      if (!notification.is_invitation) return null;
      return {
        id: crypto.randomUUID(),
        type: 'invitation',
        title: 'New Event Invitation',
        message: `You've been invited to "${
          notification.event?.tags?.find((t) => t[0] === 'title')?.[1] ||
          'Untitled Event'
        }"`,
        timestamp: Date.now(),
      };

    case 'NewRSVP':
      return {
        id: crypto.randomUUID(),
        type: 'rsvp',
        title: 'New RSVP',
        message: `Someone ${
          notification.rsvp?.tags?.find((t) => t[0] === 'status')?.[1] ||
          'responded'
        } to your event`,
        timestamp: Date.now(),
      };

    case 'UpdatedEvent':
      return {
        id: crypto.randomUUID(),
        type: 'update',
        title: 'Event Updated',
        message: `"${
          notification.event?.tags?.find((t) => t[0] === 'title')?.[1] ||
          'Event'
        }" has been updated`,
        timestamp: Date.now(),
      };

    case 'DeletedEvent':
      return {
        id: crypto.randomUUID(),
        type: 'delete',
        title: 'Event Deleted',
        message: 'An event has been deleted',
        timestamp: Date.now(),
      };

    default:
      return null;
  }
}

function getIcon(type: ToastNotification['type']) {
  switch (type) {
    case 'invitation':
      return <Calendar className='h-5 w-5 text-blue-500' />;
    case 'rsvp':
      return <Users className='h-5 w-5 text-green-500' />;
    case 'update':
      return <Bell className='h-5 w-5 text-orange-500' />;
    case 'delete':
      return <X className='h-5 w-5 text-red-500' />;
  }
}

function getBackgroundColor(type: ToastNotification['type']) {
  switch (type) {
    case 'invitation':
      return 'bg-blue-50 dark:bg-blue-950 border-blue-200 dark:border-blue-800';
    case 'rsvp':
      return 'bg-green-50 dark:bg-green-950 border-green-200 dark:border-green-800';
    case 'update':
      return 'bg-orange-50 dark:bg-orange-950 border-orange-200 dark:border-orange-800';
    case 'delete':
      return 'bg-red-50 dark:bg-red-950 border-red-200 dark:border-red-800';
  }
}
