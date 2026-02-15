import { useEffect, useMemo, useState } from 'react';
import { formatDistanceToNow } from 'date-fns';
import { useNavigate } from 'react-router-dom';
import {
  CheckCircle2,
  XCircle,
  HelpCircle,
  Calendar as CalendarIcon,
  User,
  UserPlus,
  Trash2,
  ChevronLeft,
} from 'lucide-react';
import { useNotifications, NotificationItem } from '@/hooks/useNotifications';
import { useAppStore } from '@/lib/store';
import { nostrApi, UserProfile } from '@/lib/api';
import { formatPubkey } from '@/lib/utils';
import { useQuery } from '@tanstack/react-query';
import ViewEventModal from '../ViewEventModal';

export default function NotificationsView() {
  const navigate = useNavigate();
  const { notifications, isLoading, markAllAsRead, refetch } =
    useNotifications();
  const { activePubkey } = useAppStore();
  const [selectedNotification, setSelectedNotification] =
    useState<NotificationItem | null>(null);

  // Refresh notifications when view opens and mark as read
  useEffect(() => {
    refetch(); // Refresh to get latest data
    markAllAsRead();
  }, [refetch, markAllAsRead]);

  // Fetch profiles for responders
  const uniquePubkeys = useMemo(() => {
    const keys = Array.from(new Set(notifications.map((n) => n.pubkey)));
    keys.sort();
    return keys;
  }, [notifications]);

  const profilesQuery = useQuery({
    queryKey: ['profiles', 'notifications', uniquePubkeys.join(',')],
    queryFn: async () => {
      if (uniquePubkeys.length === 0) return {};
      const fetched = await nostrApi.fetchProfiles(
        uniquePubkeys,
        useAppStore.getState().getAllRelays()
      );
      const map: Record<string, UserProfile> = {};
      fetched.forEach((p) => (map[p.pubkey] = p));
      return map;
    },
    enabled: uniquePubkeys.length > 0,
  });

  const profiles = profilesQuery.data || {};

  const getStatusIcon = (item: NotificationItem) => {
    if (item.type === 'invitation')
      return <UserPlus className='h-5 w-5 text-blue-500' />;
    if (item.type === 'deletion')
      return <Trash2 className='h-5 w-5 text-red-500' />;

    switch (item.status) {
      case 'accepted':
        return <CheckCircle2 className='h-5 w-5 text-green-500' />;
      case 'declined':
        return <XCircle className='h-5 w-5 text-red-500' />;
      case 'tentative':
        return <HelpCircle className='h-5 w-5 text-orange-500' />;
      default:
        return <CalendarIcon className='h-5 w-5 text-gray-500' />;
    }
  };

  const getStatusText = (item: NotificationItem) => {
    if (item.type === 'invitation') return 'invited you to';
    if (item.type === 'deletion') return 'deleted';

    switch (item.status) {
      case 'accepted':
        return 'accepted';
      case 'declined':
        return 'declined';
      case 'tentative':
        return 'maybe attending';
      default:
        return 'responded to';
    }
  };

  if (isLoading && notifications.length === 0) {
    return (
      <div className='flex h-full items-center justify-center text-zinc-500'>
        Loading notifications...
      </div>
    );
  }

  return (
    <div className='h-full overflow-y-auto bg-white dark:bg-zinc-950'>
      <div className='sticky top-0 z-20 bg-zinc-50 dark:bg-zinc-900'>
        <div className='mx-auto max-w-3xl px-4'>
          <div className='flex items-center gap-4 py-4'>
            <button
              onClick={() => navigate(-1)}
              className='rounded-full p-2 transition-colors hover:bg-zinc-100 dark:hover:bg-zinc-800'
            >
              <ChevronLeft className='h-6 w-6' />
            </button>
            <h2 className='text-2xl font-bold text-zinc-900 dark:text-zinc-50'>
              Notifications
            </h2>
          </div>
        </div>
      </div>

      <div className='mx-auto max-w-3xl p-4 md:p-6 lg:p-8'>
        {notifications.length === 0 ? (
          <div className='flex flex-col items-center justify-center gap-4 py-20 text-zinc-500'>
            <div className='flex h-16 w-16 items-center justify-center rounded-full bg-zinc-100 dark:bg-zinc-900'>
              <CalendarIcon className='h-8 w-8 opacity-50' />
            </div>
            <p>No notifications yet</p>
          </div>
        ) : (
          <div className='space-y-4'>
            {notifications.map((item) => {
              const profile = profiles[item.pubkey];
              const name =
                profile?.display_name ||
                profile?.name ||
                formatPubkey(profile?.npub || item.pubkey);
              const eventTitle =
                item.event?.title ||
                item.eventTitle ||
                item.event?.description?.slice(0, 50) ||
                'Unknown Event';

              return (
                <div
                  key={item.id}
                  onClick={() => item.event && setSelectedNotification(item)}
                  className={`flex cursor-pointer items-start gap-4 rounded-xl border p-4 transition-colors ${
                    item.event
                      ? 'border-zinc-200 bg-white hover:bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-950 dark:hover:bg-zinc-900'
                      : 'cursor-default border-zinc-100 bg-zinc-50 opacity-70 dark:border-zinc-900 dark:bg-zinc-900/50'
                  } `}
                >
                  <div className='flex-shrink-0'>
                    {profile?.picture ? (
                      <img
                        src={profile.picture}
                        alt={name}
                        className='h-10 w-10 rounded-full border border-zinc-200 object-cover dark:border-zinc-700'
                        onError={(e) => {
                          (e.target as HTMLImageElement).style.display = 'none';
                          (
                            e.target as HTMLImageElement
                          ).nextElementSibling?.classList.remove('hidden');
                        }}
                      />
                    ) : null}
                    <div
                      className={`flex h-10 w-10 items-center justify-center rounded-full bg-zinc-200 dark:bg-zinc-800 ${profile?.picture ? 'hidden' : ''}`}
                    >
                      <User className='h-5 w-5 text-zinc-400' />
                    </div>
                  </div>

                  <div className='min-w-0 flex-1'>
                    <div className='mb-1 flex items-center gap-2'>
                      <span className='truncate font-semibold text-zinc-900 dark:text-zinc-100'>
                        {name}
                      </span>
                      <span className='text-sm text-zinc-500'>
                        {getStatusText(item)}
                      </span>
                    </div>

                    <div className='flex items-center gap-2 text-zinc-700 dark:text-zinc-300'>
                      {getStatusIcon(item)}
                      <span className='truncate font-medium'>{eventTitle}</span>
                    </div>

                    <div className='mt-2 text-xs text-zinc-400'>
                      {formatDistanceToNow(item.createdAt * 1000, {
                        addSuffix: true,
                      })}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {selectedNotification?.event && (
        <ViewEventModal
          isOpen={!!selectedNotification}
          onClose={() => setSelectedNotification(null)}
          event={selectedNotification.event}
          isCreator={selectedNotification.event.pubkey === activePubkey}
        />
      )}
    </div>
  );
}
