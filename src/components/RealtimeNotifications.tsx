import { useEffect, useState } from 'react';
import { listen } from '@tauri-apps/api/event';
import { Bell, Calendar, Users, X } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { nostrApi } from '@/lib/api';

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

export default function RealtimeNotifications() {
  const [notifications, setNotifications] = useState<ToastNotification[]>([]);
  const [processedNotifications, setProcessedNotifications] = useState<
    Set<string>
  >(new Set());
  const queryClient = useQueryClient();

  useEffect(() => {
    const setupListener = async () => {
      const unlisten = await listen<CalendarEventNotification>(
        'calendar-event-notification',
        (event) => {
          const notification = event.payload;
          console.log(
            '📱 Frontend received calendar notification:',
            notification.type,
            notification
          );

          // Create a unique ID for this notification to prevent duplicates
          const notificationId = `${notification.type}-${
            notification.event?.id ||
            notification.rsvp?.id ||
            notification.event_id ||
            'unknown'
          }-${notification.rsvp?.created_at || notification.event?.created_at || Date.now()}`;

          // Check if we've already processed this notification
          if (processedNotifications.has(notificationId)) {
            console.log(
              '🔄 Toast notification already shown, skipping:',
              notificationId
            );
            return;
          }

          // Add to processed notifications
          setProcessedNotifications((prev) => {
            const newSet = new Set(prev);
            newSet.add(notificationId);

            // Limit memory usage by keeping only recent notifications
            if (newSet.size > 100) {
              const recentItems = Array.from(newSet).slice(-50);
              return new Set(recentItems);
            }

            return newSet;
          });

          let toast: ToastNotification | null = null;

          switch (notification.type) {
            case 'NewEvent':
              if (notification.is_invitation) {
                // Extract event title from tags
                const title =
                  notification.event?.tags?.find(
                    (tag) => tag[0] === 'title'
                  )?.[1] || 'Untitled Event';
                toast = {
                  id: crypto.randomUUID(),
                  type: 'invitation',
                  title: 'New Event Invitation',
                  message: `You've been invited to "${title}"`,
                  timestamp: Date.now(),
                };
              }
              break;

            case 'NewRSVP': {
              // Find the status from the RSVP tags
              const status =
                notification.rsvp?.tags?.find(
                  (tag) => tag[0] === 'status'
                )?.[1] || 'responded';
              toast = {
                id: crypto.randomUUID(),
                type: 'rsvp',
                title: 'New RSVP',
                message: `Someone ${status} to your event`,
                timestamp: Date.now(),
              };
              break;
            }

            case 'UpdatedEvent': {
              const eventTitle =
                notification.event?.tags?.find(
                  (tag) => tag[0] === 'title'
                )?.[1] || 'Event';
              toast = {
                id: crypto.randomUUID(),
                type: 'update',
                title: 'Event Updated',
                message: `"${eventTitle}" has been updated`,
                timestamp: Date.now(),
              };
              break;
            }

            case 'DeletedEvent':
              toast = {
                id: crypto.randomUUID(),
                type: 'delete',
                title: 'Event Deleted',
                message: 'An event has been deleted',
                timestamp: Date.now(),
              };
              break;
          }

          // Handle different notification types
          switch (notification.type) {
            case 'NewEvent':
              if (notification.is_invitation) {
                console.log(
                  '📅 New event invitation received - triggering sync and invalidating events query'
                );
                nostrApi.triggerSync().catch(console.error);
                queryClient.invalidateQueries({ queryKey: ['events'] });
              }
              break;

            case 'NewRSVP':
              console.log(
                '🎯 New RSVP received - invalidating notifications and RSVP queries'
              );
              queryClient.invalidateQueries({ queryKey: ['notifications'] });
              queryClient.invalidateQueries({ queryKey: ['rsvps'] });
              break;

            case 'UpdatedEvent':
              console.log('📝 Event updated - invalidating events query');
              queryClient.invalidateQueries({ queryKey: ['events'] });
              break;

            case 'DeletedEvent':
              console.log('🗑️ Event deleted - invalidating events query');
              queryClient.invalidateQueries({ queryKey: ['events'] });
              break;
          }

          if (toast) {
            console.log('🎉 Showing new toast notification:', toast.title);
            setNotifications((prev) => [...prev, toast]);

            // Auto-dismiss after 5 seconds
            setTimeout(() => {
              setNotifications((prev) => prev.filter((n) => n.id !== toast.id));
            }, 5000);
          }
        }
      );

      return unlisten;
    };

    setupListener();
  }, [queryClient, processedNotifications]);

  const dismissNotification = (id: string) => {
    setNotifications((prev) => prev.filter((n) => n.id !== id));
  };

  const getIcon = (type: ToastNotification['type']) => {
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
  };

  const getBackgroundColor = (type: ToastNotification['type']) => {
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
  };

  if (notifications.length === 0) {
    return null;
  }

  return (
    <div className='fixed top-4 right-4 z-50 max-w-sm space-y-2'>
      {notifications.map((notification) => (
        <div
          key={notification.id}
          className={`rounded-lg border p-4 shadow-lg ${getBackgroundColor(notification.type)} animate-in slide-in-from-right-2 duration-300`}
        >
          <div className='flex items-start gap-3'>
            {getIcon(notification.type)}
            <div className='min-w-0 flex-1'>
              <h3 className='text-sm font-medium text-gray-900 dark:text-gray-100'>
                {notification.title}
              </h3>
              <p className='mt-1 text-sm text-gray-600 dark:text-gray-400'>
                {notification.message}
              </p>
            </div>
            <button
              onClick={() => dismissNotification(notification.id)}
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
