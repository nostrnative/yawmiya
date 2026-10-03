import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useIsFetching } from '@tanstack/react-query';
import {
  format,
  addMonths,
  subMonths,
  addWeeks,
  subWeeks,
  addDays,
  subDays,
  addYears,
  subYears,
} from 'date-fns';
import {
  ChevronLeft,
  ChevronRight,
  Plus,
  Settings as SettingsIcon,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  RefreshCw,
  FilterIcon,
  Bell,
  CalendarDays,
} from 'lucide-react';
import { useAppStore } from '@/lib/store';
import { ParsedEvent } from '@/lib/nostr-utils';
import { useEvents } from '@/hooks/events';
import { CalendarEventRequest } from '@/lib/api';
import { classifySignerError } from '@/lib/signer';
import { useCalendars } from '@/hooks/useCalendars';
import { useNotifications } from '@/hooks/useNotifications';
import { cn } from '@/lib/utils';
import CalendarSwitcher from './CalendarSwitcher';
import EditEventModal from './EditEventModal';
import ViewEventModal from './ViewEventModal';
import MonthView from './views/MonthView';
import WeekView from './views/WeekView';
import DayView from './views/DayView';
import YearView from './views/YearView';
import { canEditEvent } from '@/lib/groups';
import { RekeyBanner } from './RekeyBanner';

import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

export interface ViewProps {
  currentDate: Date;
  events: ParsedEvent[];
  isLoading?: boolean;
  onDateClick: (date: Date, endDate?: Date) => void;
  onEventClick: (event: ParsedEvent) => void;
  onViewSwitch: (view: 'year' | 'month' | 'week' | 'day', date?: Date) => void;
  onSelectionChange?: (selection: { start: Date; end: Date } | null) => void;
}

export default function Calendar() {
  const { activePubkey: pubkey, accounts } = useAppStore();
  const activeAccount = pubkey ? accounts[pubkey] : null;
  const selectedCalendarId = activeAccount?.selectedCalendarId;
  const selectedContactPubkeys = activeAccount?.selectedContactPubkeys || [];

  const hasSelectedContacts = selectedContactPubkeys.length > 0;
  const {
    currentDateISO,
    setCurrentDateISO,
    calendarView: view,
    setCalendarView: setView,
  } = useAppStore();
  const currentDate = new Date(currentDateISO);
  const setCurrentDate = (d: Date) => setCurrentDateISO(d.toISOString());
  const { events, isLoading, publishEvents, deleteEvent, refetch } = useEvents(
    currentDate,
    view
  );
  const isFetchingEvents = useIsFetching({ queryKey: ['events-view'] });
  const [isRefreshing, setIsRefreshing] = useState(false);
  const { calendars } = useCalendars();
  const { hasUnread } = useNotifications();
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);

  const [currentSelection, setCurrentSelection] = useState<{
    start: Date;
    end: Date;
  } | null>(null);

  const handleViewSwitch = (
    newView: 'year' | 'month' | 'week' | 'day',
    date?: Date
  ) => {
    setView(newView);
    if (date) {
      setCurrentDate(date);
    }
    setCurrentSelection(null);
  };
  const [selectedDate, setSelectedDate] = useState<Date | null>(null);
  const [selectedEndDate, setSelectedEndDate] = useState<Date | undefined>(
    undefined
  );
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showCalendarSwitcher, setShowCalendarSwitcher] = useState(false);
  const [editingEvent, setEditingEvent] = useState<ParsedEvent | null>(null);
  const [viewingEvent, setViewingEvent] = useState<ParsedEvent | null>(null);
  const navigate = useNavigate();

  // Handle back button for modals
  useEffect(() => {
    if (!showCreateModal && !showCalendarSwitcher && !viewingEvent) return;

    let unlisten: (() => void) | undefined;
    import('@tauri-apps/api/event').then(({ listen }) => {
      listen('tauri://back-button', () => {
        if (showCreateModal) setShowCreateModal(false);
        else if (showCalendarSwitcher) setShowCalendarSwitcher(false);
        else if (viewingEvent) setViewingEvent(null);
      }).then((u) => {
        unlisten = u;
      });
    });

    return () => {
      if (unlisten) unlisten();
    };
  }, [showCreateModal, showCalendarSwitcher, viewingEvent]);

  const handleOpenCreateModal = (date: Date, endDate?: Date) => {
    setSelectedDate(date);
    setSelectedEndDate(endDate);
    setEditingEvent(null);
    setShowCreateModal(true);
  };

  const [publishNotice, setPublishNotice] = useState<{
    text: string;
    sticky: boolean;
  } | null>(null);
  const removePendingEvent = useAppStore((s) => s.removePendingEvent);

  useEffect(() => {
    // Errors the user must act on stay until dismissed.
    if (!publishNotice || publishNotice.sticky) return;
    const t = setTimeout(() => setPublishNotice(null), 20_000);
    return () => clearTimeout(t);
  }, [publishNotice]);

  const handleEventPublished = async (
    eventsToPublish: CalendarEventRequest[]
  ) => {
    // Close modal immediately for optimistic UI, publish in the background.
    setShowCreateModal(false);
    publishEvents(eventsToPublish).catch((e: unknown) => {
      const label =
        eventsToPublish.length === 1
          ? `"${eventsToPublish[0].title}"`
          : `${eventsToPublish.length} events`;
      if (classifySignerError(e) === 'rejected') {
        // The signer said no: retrying would only ask again.
        for (const ev of eventsToPublish) {
          if (ev.identifier) removePendingEvent(ev.identifier);
        }
        setPublishNotice({
          text: `${label} was not saved: your signer rejected the request.`,
          sticky: true,
        });
      } else {
        setPublishNotice({
          text: `${label} is saved on this device and will be published when your signer is reachable.`,
          sticky: false,
        });
      }
    });
  };

  const handleEventDeleted = async (id: string | string[]) => {
    try {
      await deleteEvent(id);
      setShowCreateModal(false);
    } catch (err) {
      console.error(err);
    }
  };

  const handleEditEvent = (event: ParsedEvent) => {
    // Members of a private calendar may edit each other's entries.
    if (canEditEvent(event, pubkey)) {
      setEditingEvent(event);
      setSelectedDate(new Date(event.start * 1000));
      setSelectedEndDate(undefined);
      setShowCreateModal(true);
    } else {
      setViewingEvent(event);
    }
  };

  const handleNavigate = (direction: 'prev' | 'next') => {
    if (view === 'year') {
      setCurrentDate(
        direction === 'next'
          ? addYears(currentDate, 1)
          : subYears(currentDate, 1)
      );
    } else if (view === 'month') {
      setCurrentDate(
        direction === 'next'
          ? addMonths(currentDate, 1)
          : subMonths(currentDate, 1)
      );
    } else if (view === 'week') {
      setCurrentDate(
        direction === 'next'
          ? addWeeks(currentDate, 1)
          : subWeeks(currentDate, 1)
      );
    } else {
      setCurrentDate(
        direction === 'next' ? addDays(currentDate, 1) : subDays(currentDate, 1)
      );
    }
  };

  return (
    <div className='flex h-full w-full bg-white text-zinc-900 dark:bg-zinc-950 dark:text-zinc-50'>
      {publishNotice && (
        <div
          role='alert'
          className='fixed inset-x-4 bottom-6 z-[60] mx-auto flex max-w-md items-start gap-3 rounded-2xl bg-zinc-900 px-4 py-3 text-sm text-white shadow-2xl dark:bg-zinc-100 dark:text-zinc-900'
        >
          <span className='flex-1'>{publishNotice.text}</span>
          <button
            type='button'
            aria-label='Dismiss'
            onClick={() => setPublishNotice(null)}
            className='font-bold opacity-70 hover:opacity-100'
          >
            ✕
          </button>
        </div>
      )}
      {/* Desktop Sidebar */}
      {!isSidebarCollapsed && (
        <div className='hidden w-64 flex-col border-r border-zinc-200 lg:flex dark:border-zinc-800'>
          <div className='flex items-center gap-3 p-6 pb-2'>
            <img
              src='/icon.png'
              alt='Logo'
              className='h-8 w-8 rounded-xl shadow-sm'
            />
            <h1 className='text-lg font-bold tracking-tight'>Yawmiya</h1>
          </div>
          <div className='flex-1 overflow-y-auto'>
            <CalendarSwitcher />
          </div>
        </div>
      )}

      <div className='flex flex-1 flex-col overflow-hidden'>
        {/* Unified Responsive Header */}
        <header className='sticky top-0 z-40 border-b border-zinc-200 bg-white px-4 py-3 lg:px-6 lg:py-4 dark:border-zinc-800 dark:bg-zinc-950'>
          <div className='flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between'>
            {/* Top Row: Brand & Primary Actions */}
            <div className='flex items-center justify-between xl:justify-start xl:gap-6'>
              <div className='flex items-center gap-3'>
                <button
                  onClick={() => setIsSidebarCollapsed(!isSidebarCollapsed)}
                  className='hidden rounded-md p-1.5 text-zinc-500 transition-colors hover:bg-zinc-100 hover:text-zinc-900 lg:block dark:hover:bg-zinc-800 dark:hover:text-zinc-100'
                  title={isSidebarCollapsed ? 'Show sidebar' : 'Hide sidebar'}
                >
                  {isSidebarCollapsed ? (
                    <PanelLeftOpen className='h-5 w-5' />
                  ) : (
                    <PanelLeftClose className='h-5 w-5' />
                  )}
                </button>
                <img
                  src='/icon.png'
                  alt='Logo'
                  className='h-8 w-8 rounded-xl shadow-sm lg:h-10 lg:w-10'
                />
                <h1 className='text-lg font-semibold text-zinc-800 lg:text-2xl dark:text-zinc-100'>
                  {view === 'year'
                    ? format(currentDate, 'yyyy')
                    : format(currentDate, 'MMM yyyy')}
                </h1>
              </div>

              {/* Mobile primary actions (refresh, notifications, navigation, menu) */}
              <div className='flex items-center gap-1 xl:hidden'>
                <button
                  onClick={async () => {
                    setIsRefreshing(true);
                    await refetch();
                    setIsRefreshing(false);
                  }}
                  className='touch-manipulation rounded-full p-2 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                  disabled={isLoading || isRefreshing}
                >
                  <RefreshCw
                    className={cn(
                      'h-5 w-5',
                      (isLoading || isRefreshing || isFetchingEvents > 0) &&
                        'animate-spin'
                    )}
                  />
                </button>
                <button
                  onClick={async () => {
                    handleNavigate('prev');
                    setIsRefreshing(true);
                    await refetch();
                    setIsRefreshing(false);
                  }}
                  className='touch-manipulation rounded-full p-2 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                >
                  <ChevronLeft className='h-5 w-5' />
                </button>
                <button
                  onClick={async () => {
                    handleNavigate('next');
                    setIsRefreshing(true);
                    await refetch();
                    setIsRefreshing(false);
                  }}
                  className='touch-manipulation rounded-full p-2 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                >
                  <ChevronRight className='h-5 w-5' />
                </button>
                <button
                  onClick={() => navigate('/notifications')}
                  className='relative touch-manipulation rounded-full p-2 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                >
                  <Bell className='h-5 w-5' />
                  {hasUnread && (
                    <span className='absolute top-2 right-2 h-2 w-2 rounded-full bg-red-500' />
                  )}
                </button>
                <button
                  onClick={() => navigate('/settings')}
                  className='touch-manipulation rounded-full p-2 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                >
                  <Menu className='h-5 w-5' />
                </button>
              </div>

              {/* Desktop Navigation Controls */}
              <div className='hidden items-center gap-4 xl:flex'>
                <button
                  onClick={async () => {
                    setIsRefreshing(true);
                    await refetch();
                    setIsRefreshing(false);
                  }}
                  className='rounded-md p-2 text-zinc-500 transition-colors hover:bg-zinc-100 hover:text-zinc-900 dark:hover:bg-zinc-800 dark:hover:text-zinc-100'
                  title='Refresh events'
                  disabled={isLoading || isRefreshing}
                >
                  <RefreshCw
                    className={cn(
                      'h-4 w-4',
                      (isLoading || isRefreshing) && 'animate-spin'
                    )}
                  />
                </button>

                <div className='flex items-center rounded-md border border-zinc-200 p-1 dark:border-zinc-700'>
                  <button
                    onClick={() => handleNavigate('prev')}
                    className='rounded-md p-2 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                  >
                    <ChevronLeft className='h-4 w-4' />
                  </button>
                  <button
                    onClick={() => setCurrentDate(new Date())}
                    className='rounded-md px-4 py-2 text-sm font-medium hover:bg-zinc-100 dark:hover:bg-zinc-800'
                  >
                    Today
                  </button>
                  <button
                    onClick={() => handleNavigate('next')}
                    className='rounded-md p-2 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                  >
                    <ChevronRight className='h-4 w-4' />
                  </button>
                </div>
              </div>
            </div>

            {/* Bottom Row: View Switcher & Context Controls */}
            <div className='flex items-center justify-between gap-2 xl:justify-end xl:gap-4'>
              {/* Context Selector (Mobile/Desktop consistent) */}
              <button
                onClick={() => setShowCalendarSwitcher(true)}
                className='relative flex touch-manipulation items-center gap-1.5 rounded-full bg-zinc-100 px-3 py-1.5 text-sm font-medium text-zinc-700 transition-colors outline-none hover:bg-zinc-200 xl:rounded-md xl:bg-transparent xl:text-indigo-600 xl:hover:bg-indigo-50 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800 xl:dark:text-indigo-400 xl:dark:hover:bg-indigo-950/30'
              >
                <FilterIcon className='h-3.5 w-3.5' />
                <span className='max-w-[100px] truncate xl:max-w-[150px]'>
                  {selectedCalendarId
                    ? calendars.find((c) => c.identifier === selectedCalendarId)
                        ?.name
                    : 'All Events'}
                </span>
                {hasSelectedContacts && (
                  <span className='absolute -top-0.5 -right-0.5 h-2 w-2 rounded-full bg-indigo-500' />
                )}
              </button>

              {/* Unified View Switcher */}
              <div className='flex items-center rounded-lg bg-zinc-100 p-1 dark:bg-zinc-900'>
                {(['year', 'month', 'week', 'day'] as const).map((v) => (
                  <button
                    key={v}
                    onClick={() => setView(v)}
                    className={cn(
                      'rounded-md px-2.5 py-1 text-xs font-medium capitalize transition-all lg:px-4 lg:py-1.5 lg:text-sm',
                      view === v
                        ? 'bg-white text-black shadow-sm dark:bg-zinc-800 dark:text-white'
                        : 'text-zinc-500 hover:text-zinc-700 dark:hover:text-zinc-300'
                    )}
                  >
                    {v}
                  </button>
                ))}
              </div>

              {/* Desktop Only: Notifications & Settings */}
              <div className='hidden items-center gap-2 xl:flex'>
                <button
                  onClick={() => navigate('/notifications')}
                  className='relative rounded-md p-2 text-zinc-500 transition-colors hover:bg-zinc-100 hover:text-zinc-900 dark:hover:bg-zinc-800 dark:hover:text-zinc-100'
                >
                  <Bell className='h-5 w-5' />
                  {hasUnread && (
                    <span className='absolute top-2 right-2 h-2 w-2 rounded-full bg-red-500' />
                  )}
                </button>
                <button
                  onClick={() => navigate('/settings')}
                  className='rounded-md p-2 text-zinc-500 transition-colors hover:bg-zinc-100 hover:text-zinc-900 dark:hover:bg-zinc-800 dark:hover:text-zinc-100'
                >
                  <SettingsIcon className='h-5 w-5' />
                </button>
              </div>

              {/* Action Buttons (Mobile: Today + Create | Desktop: Full Create) */}
              <div className='flex items-center gap-1 lg:gap-2'>
                <button
                  onClick={() => setCurrentDate(new Date())}
                  className='touch-manipulation rounded-full p-2 text-zinc-500 hover:bg-zinc-100 xl:hidden dark:hover:bg-zinc-800'
                  title='Go to today'
                >
                  <CalendarDays className='h-5 w-5' />
                </button>
                <button
                  onClick={() =>
                    currentSelection
                      ? handleOpenCreateModal(
                          currentSelection.start,
                          currentSelection.end
                        )
                      : handleOpenCreateModal(new Date())
                  }
                  className='flex items-center justify-center rounded-full bg-indigo-600 p-2 text-white shadow-sm transition hover:bg-indigo-700 lg:h-auto lg:w-auto xl:rounded-md xl:px-4 xl:py-2 xl:font-medium'
                >
                  <Plus className='h-3 w-3 xl:mr-2 xl:h-4 xl:w-4' />
                  <span className='hidden xl:inline'>Create</span>
                </button>
              </div>
            </div>
          </div>
        </header>
        <RekeyBanner />

        {view === 'year' && (
          <YearView
            currentDate={currentDate}
            events={events}
            isLoading={isLoading || isRefreshing}
            onDateClick={handleOpenCreateModal}
            onEventClick={handleEditEvent}
            onViewSwitch={handleViewSwitch}
            onSelectionChange={setCurrentSelection}
          />
        )}
        {view === 'month' && (
          <MonthView
            currentDate={currentDate}
            events={events}
            isLoading={isLoading || isRefreshing}
            onDateClick={handleOpenCreateModal}
            onEventClick={handleEditEvent}
            onViewSwitch={handleViewSwitch}
            onSelectionChange={setCurrentSelection}
          />
        )}
        {view === 'week' && (
          <WeekView
            currentDate={currentDate}
            events={events}
            isLoading={isLoading || isRefreshing}
            onDateClick={handleOpenCreateModal}
            onEventClick={handleEditEvent}
            onViewSwitch={handleViewSwitch}
            onSelectionChange={setCurrentSelection}
          />
        )}
        {view === 'day' && (
          <DayView
            currentDate={currentDate}
            events={events}
            isLoading={isLoading || isRefreshing}
            onDateClick={handleOpenCreateModal}
            onEventClick={handleEditEvent}
            onViewSwitch={handleViewSwitch}
            onSelectionChange={setCurrentSelection}
          />
        )}

        <Dialog
          open={showCalendarSwitcher}
          onOpenChange={(open) => !open && setShowCalendarSwitcher(false)}
        >
          <DialogContent className='flex max-h-[85vh] w-[95vw] flex-col gap-0 overflow-hidden rounded-2xl p-0 sm:max-w-md sm:rounded-2xl'>
            <DialogHeader className='shrink-0 px-6 pt-6 pb-2'>
              <DialogTitle className='text-lg font-semibold'>
                Context
              </DialogTitle>
            </DialogHeader>
            <div className='flex-1 overflow-y-auto px-2 pb-6'>
              <CalendarSwitcher
                onSelect={() => setShowCalendarSwitcher(false)}
              />
            </div>
          </DialogContent>
        </Dialog>

        <EditEventModal
          isOpen={showCreateModal}
          onClose={() => setShowCreateModal(false)}
          selectedDate={selectedDate}
          initialEndDate={selectedEndDate}
          initialEvent={editingEvent}
          calendars={calendars}
          defaultCalendarId={selectedCalendarId ?? null}
          onEventPublished={handleEventPublished}
          onEventDeleted={handleEventDeleted}
          events={events}
        />

        {viewingEvent && (
          <ViewEventModal
            isOpen={!!viewingEvent}
            onClose={() => setViewingEvent(null)}
            event={viewingEvent}
          />
        )}
      </div>
    </div>
  );
}
