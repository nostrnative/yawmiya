import { useState, useRef, useEffect } from 'react';
import {
  startOfWeek,
  addDays,
  eachDayOfInterval,
  addMinutes,
  startOfDay,
  differenceInMinutes,
  endOfDay,
  isSameDay,
  isBefore,
  isAfter,
} from 'date-fns';
import { formatInTimeZone } from 'date-fns-tz';
import {
  Lock,
  PersonStanding,
  Users,
  ZoomIn,
  ZoomOut,
  Repeat,
  Clock,
  Copy,
  Move,
} from 'lucide-react';
import { cn, getEventColor, formatEventTimeRange } from '@/lib/utils';
import { ViewProps } from '../Calendar';
import { ParsedEvent } from '@/lib/nostr-utils';
import { useAppStore } from '@/lib/store';
import { useEventMutations } from '@/hooks/events/use-event-mutations';
import { CalendarEventRequest } from '@/lib/api';

interface DayEventLayout {
  event: ParsedEvent;
  visualStart: Date;
  visualEnd: Date;
  startMin: number;
  endMin: number;
  col: number;
  width: number;
  left: number;
}

function packEvents(events: DayEventLayout[]) {
  // Sort by start time, then duration
  const sorted = [...events].sort((a, b) => {
    if (a.startMin !== b.startMin) return a.startMin - b.startMin;
    return b.endMin - a.endMin; // Longer events first if start same
  });

  const groups: DayEventLayout[][] = [];
  let currentGroup: DayEventLayout[] = [];
  let groupEnd = -1;

  for (const event of sorted) {
    if (currentGroup.length === 0 || event.startMin < groupEnd) {
      currentGroup.push(event);
      groupEnd = Math.max(groupEnd, event.endMin);
    } else {
      groups.push(currentGroup);
      currentGroup = [event];
      groupEnd = event.endMin;
    }
  }
  if (currentGroup.length > 0) groups.push(currentGroup);

  // Layout each group
  for (const group of groups) {
    const groupColumns: number[] = [];

    for (const event of group) {
      let placed = false;
      for (let i = 0; i < groupColumns.length; i++) {
        if (groupColumns[i] <= event.startMin) {
          event.col = i;
          groupColumns[i] = event.endMin;
          placed = true;
          break;
        }
      }
      if (!placed) {
        event.col = groupColumns.length;
        groupColumns.push(event.endMin);
      }
    }

    const nCols = groupColumns.length;
    for (const event of group) {
      // Find how many columns this event can span
      let span = 1;
      while (event.col + span < nCols) {
        const nextCol = event.col + span;
        const hasOverlap = group.some(
          (other) =>
            other !== event &&
            other.col === nextCol &&
            other.startMin < event.endMin &&
            other.endMin > event.startMin
        );
        if (hasOverlap) break;
        span++;
      }

      event.left = (event.col / nCols) * 100;
      event.width = (span / nCols) * 100;
    }
  }

  return sorted;
}

export default function WeekView({
  currentDate,
  events,
  onEventClick,
  onDateClick,
  onViewSwitch,
  onSelectionChange,
}: ViewProps) {
  const { activePubkey, accounts, weekStartsOn, userTimezone } = useAppStore();
  const { publishEventMutation } = useEventMutations();
  const activeAccount = activePubkey ? accounts[activePubkey] : null;
  const pubkey = activePubkey;
  const selectedContactPubkeys = activeAccount?.selectedContactPubkeys || [];
  const tz = userTimezone || Intl.DateTimeFormat().resolvedOptions().timeZone;

  const startDate = startOfWeek(currentDate, { weekStartsOn });
  const days = eachDayOfInterval({
    start: startDate,
    end: addDays(startDate, 6),
  });

  const hours = Array.from({ length: 24 }, (_, i) => i);
  const [isCompact, setIsCompact] = useState(true);
  const containerRef = useRef<HTMLDivElement>(null);

  const [selection, setSelection] = useState<{
    start: Date;
    end: Date;
  } | null>(null);
  const [dragState, setDragState] = useState<
    'creating' | 'resizing-start' | 'resizing-end' | null
  >(null);

  const [resizingEvent, setResizingEvent] = useState<{
    event: ParsedEvent;
    startMin: number;
    endMin: number;
    day: Date;
    handle: 'start' | 'end' | null;
  } | null>(null);
  const longPressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const longPressOrigin = useRef<{ x: number; y: number } | null>(null);
  const resizeDismissedRef = useRef(false);
  const longPressEventRef = useRef<{
    event: ParsedEvent;
    day: Date;
    startMin: number;
    endMin: number;
  } | null>(null);

  const [draggedEvent, setDraggedEvent] = useState<{
    event: ParsedEvent;
    originalDate: Date;
    pointerCoords: { x: number; y: number };
  } | null>(null);
  const [dropTarget, setDropTarget] = useState<{
    day: Date;
    minute: number;
  } | null>(null);
  const [dragAction, setDragAction] = useState<{
    event: ParsedEvent;
    newDate: Date;
    newMinute: number;
    showOptions: boolean;
  } | null>(null);

  const now = new Date();

  // Sync selection to parent
  useEffect(() => {
    if (onSelectionChange) {
      if (selection) {
        const start = isBefore(selection.start, selection.end)
          ? selection.start
          : selection.end;
        const end = isAfter(selection.start, selection.end)
          ? selection.start
          : selection.end;
        onSelectionChange({ start, end });
      } else {
        onSelectionChange(null);
      }
    }
  }, [selection, onSelectionChange]);

  // Cleanup long press timer
  useEffect(() => {
    return () => {
      if (longPressTimer.current) clearTimeout(longPressTimer.current);
    };
  }, []);

  // Escape to dismiss resize mode
  useEffect(() => {
    if (!resizingEvent) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setResizingEvent(null);
    };
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, [resizingEvent]);

  const getMinuteFromY = (y: number) => {
    const containerHeight =
      containerRef.current?.scrollHeight || (isCompact ? 403 : 1440);
    const pixelsPerMinute = containerHeight / 1440;
    const raw = y / pixelsPerMinute;
    return Math.round(raw / 15) * 15;
  };

  const getDateFromEvent = (e: React.PointerEvent | React.MouseEvent) => {
    const containerRec = containerRef.current?.getBoundingClientRect();
    if (!containerRec) return null;

    const x = e.clientX - containerRec.left - 40;
    const colWidth = (containerRec.width - 40) / 7;
    const dayIndex = Math.max(0, Math.min(6, Math.floor(x / colWidth)));
    const day = days[dayIndex];

    const y =
      e.clientY - containerRec.top + (containerRef.current?.scrollTop || 0);
    const minute = Math.min(Math.max(getMinuteFromY(y), 0), 1439);

    return addMinutes(startOfDay(day), minute);
  };

  const handleGridPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    if (resizingEvent) {
      setResizingEvent(null);
      return;
    }
    if (dragAction) {
      setDragAction(null);
      return;
    }
    const date = getDateFromEvent(e);
    if (!date) return;

    const end = addMinutes(date, 60);
    setSelection({ start: date, end });
    setDragState('creating');
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handleResizePointerDown = (
    e: React.PointerEvent,
    type: 'resizing-start' | 'resizing-end'
  ) => {
    e.stopPropagation();
    setDragState(type);
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    // Handle event drag tracking at grid level
    if (draggedEvent) {
      setDraggedEvent((prev) =>
        prev ? { ...prev, pointerCoords: { x: e.clientX, y: e.clientY } } : null
      );
      const elements = document.elementsFromPoint(e.clientX, e.clientY);
      const dayEl = elements.find((el) => el.hasAttribute('data-date'));
      const dateStr = dayEl?.getAttribute('data-date');
      if (dateStr) {
        const containerRec = containerRef.current?.getBoundingClientRect();
        const y = containerRec
          ? e.clientY -
            containerRec.top +
            (containerRef.current?.scrollTop || 0)
          : 0;
        const minute = Math.min(Math.max(getMinuteFromY(y), 0), 1439);
        setDropTarget({ day: new Date(dateStr), minute });
      } else {
        setDropTarget(null);
      }
      return;
    }

    if (!dragState || !selection) return;

    const newDate = getDateFromEvent(e);
    if (!newDate) return;

    setSelection((prev) => {
      if (!prev) return null;
      if (dragState === 'creating' || dragState === 'resizing-end') {
        return { ...prev, end: newDate };
      } else {
        return { ...prev, start: newDate };
      }
    });
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    // Handle event drag drop at grid level
    if (draggedEvent) {
      if (dropTarget) {
        const origStart = new Date(draggedEvent.event.start * 1000);
        const origMinute = origStart.getHours() * 60 + origStart.getMinutes();
        const sameDayAndTime =
          isSameDay(dropTarget.day, draggedEvent.originalDate) &&
          dropTarget.minute === origMinute;
        if (!sameDayAndTime) {
          setDragAction({
            event: draggedEvent.event,
            newDate: dropTarget.day,
            newMinute: dropTarget.minute,
            showOptions: true,
          });
        }
      }
      setDraggedEvent(null);
      setDropTarget(null);
      return;
    }

    if (!dragState) return;
    setDragState(null);
    e.currentTarget.releasePointerCapture(e.pointerId);

    if (!selection) return;

    // Normalize selection and call onDateClick if it was a simple click or finished drag
    let { start, end } = selection;
    if (isBefore(end, start)) {
      [start, end] = [end, start];
    }
    if (differenceInMinutes(end, start) < 15) {
      end = addMinutes(start, 15);
    }

    setSelection({ start, end });
    onDateClick(start, end);
  };

  const handleSelectionClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (selection) {
      const start = isBefore(selection.start, selection.end)
        ? selection.start
        : selection.end;
      const end = isAfter(selection.start, selection.end)
        ? selection.start
        : selection.end;
      onDateClick(start, end);
      setSelection(null);
    }
  };

  const renderSelection = selection
    ? {
        start: isBefore(selection.start, selection.end)
          ? selection.start
          : selection.end,
        end: isBefore(selection.start, selection.end)
          ? selection.end
          : selection.start,
      }
    : null;

  const getMinuteFromPointer = (e: React.PointerEvent) => {
    const containerRec = containerRef.current?.getBoundingClientRect();
    if (!containerRec) return 0;
    const y =
      e.clientY - containerRec.top + (containerRef.current?.scrollTop || 0);
    return Math.min(Math.max(getMinuteFromY(y), 0), 1440);
  };

  const handleResizeHandleDown = (
    e: React.PointerEvent,
    handle: 'start' | 'end'
  ) => {
    e.stopPropagation();
    e.preventDefault();
    setResizingEvent((prev) => (prev ? { ...prev, handle } : null));
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handleResizeHandleMove = (e: React.PointerEvent) => {
    if (!resizingEvent?.handle) return;
    const minute = getMinuteFromPointer(e);
    setResizingEvent((prev) => {
      if (!prev || !prev.handle) return prev;
      if (prev.handle === 'start') {
        return { ...prev, startMin: minute };
      } else {
        return { ...prev, endMin: minute };
      }
    });
  };

  const handleResizeHandleUp = (e: React.PointerEvent) => {
    if (!resizingEvent?.handle) return;
    e.currentTarget.releasePointerCapture(e.pointerId);

    const { event, startMin: sMin, endMin: eMin, day } = resizingEvent;
    const actualStartMin = Math.min(sMin, eMin);
    const actualEndMin = Math.max(sMin, eMin);

    if (actualEndMin - actualStartMin < 15) {
      setResizingEvent(null);
      return;
    }

    const dayStartDate = startOfDay(day);
    const newStart = Math.floor(
      addMinutes(dayStartDate, actualStartMin).getTime() / 1000
    );
    const newEnd = Math.floor(
      addMinutes(dayStartDate, actualEndMin).getTime() / 1000
    );

    const req: CalendarEventRequest = {
      title: event.title,
      description: event.description,
      start: newStart,
      end: newEnd,
      location: event.location,
      identifier: event.identifier,
      reminder_minutes: event.reminderMinutes,
      is_all_day: false,
      old_event_id: event.id,
      calendar_id: event.calendarIds[0] || '',
      color: event.color,
      p_tags: event.invitees,
      is_private: event.isPrivate,
      parent: event.parent,
      freq: event.freq,
      until: event.until,
      start_tzid: event.startTzid,
      end_tzid: event.endTzid,
      email_notifications: event.emailNotifications,
      email_method: event.emailMethod,
      email_service_payment: event.emailServicePayment,
    };

    publishEventMutation.mutate([req]);
    setResizingEvent(null);
  };

  const getDragActionTimes = () => {
    if (!dragAction) return { newStart: 0, newEnd: 0, duration: 0 };
    const { event, newDate, newMinute } = dragAction;
    const dropStart = addMinutes(startOfDay(newDate), newMinute);
    const newStart = Math.floor(dropStart.getTime() / 1000);
    const duration = (event.end || event.start) - event.start;
    const newEnd = newStart + duration;
    return { newStart, newEnd, duration };
  };

  const handleDragConfirm = (action: 'move' | 'copy') => {
    if (!dragAction) return;
    const { event } = dragAction;
    const { newStart, newEnd } = getDragActionTimes();

    const isOwnEvent = event.pubkey === pubkey;

    if (action === 'copy') {
      const newEvent = {
        ...event,
        id: '',
        identifier: crypto.randomUUID(),
        start: newStart,
        end: newEnd,
        pubkey: pubkey || '',
        oldEventId: undefined,
      };
      onEventClick(newEvent);
    } else {
      const req: CalendarEventRequest = {
        title: event.title,
        description: event.description,
        start: newStart,
        end: newEnd,
        location: event.location,
        identifier: event.identifier,
        reminder_minutes: event.reminderMinutes,
        is_all_day: false,
        old_event_id: isOwnEvent ? event.id : undefined,
        calendar_id: event.calendarIds[0] || '',
        color: event.color,
        p_tags: event.invitees,
        is_private: event.isPrivate,
        parent: event.parent,
        freq: event.freq,
        until: event.until,
        start_tzid: event.startTzid,
        end_tzid: event.endTzid,
        email_notifications: event.emailNotifications,
        email_method: event.emailMethod,
        email_service_payment: event.emailServicePayment,
      };
      publishEventMutation.mutate([req]);
    }
    setDragAction(null);
  };

  return (
    <div
      className='flex flex-1 flex-col overflow-hidden bg-white dark:bg-zinc-950'
      onMouseLeave={() => {}}
    >
      {/* Header */}
      <div className='flex border-b border-zinc-200 bg-zinc-50/30 dark:border-zinc-800 dark:bg-zinc-900/30'>
        <div className='flex w-10 flex-shrink-0 items-center justify-center border-r border-zinc-200 dark:border-zinc-800'>
          <button
            onClick={() => setIsCompact(!isCompact)}
            className='p-1 text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100'
          >
            {isCompact ? (
              <ZoomIn className='h-4 w-4' />
            ) : (
              <ZoomOut className='h-4 w-4' />
            )}
          </button>
        </div>
        <div className='grid flex-1 grid-cols-7'>
          {days.map((day) => {
            const isTzToday =
              formatInTimeZone(day, tz, 'yyyy-MM-dd') ===
              formatInTimeZone(new Date(), tz, 'yyyy-MM-dd');
            return (
              <div
                key={day.toString()}
                className='group cursor-pointer touch-manipulation py-3 text-center transition-colors hover:bg-zinc-100/30 active:bg-zinc-100/50 sm:py-2 dark:hover:bg-zinc-800/30 dark:active:bg-zinc-800/50'
                onClick={() => onViewSwitch?.('day', day)}
              >
                <div
                  className={cn(
                    'text-xs font-semibold uppercase transition-colors',
                    isTzToday
                      ? 'text-indigo-600 dark:text-indigo-400'
                      : 'text-zinc-500 group-hover:text-zinc-900 dark:group-hover:text-zinc-300'
                  )}
                >
                  {formatInTimeZone(day, tz, 'EEE')}
                </div>
                <div
                  className={cn(
                    'mx-auto mt-1 flex h-7 w-7 items-center justify-center rounded-full text-sm font-medium transition-all group-hover:scale-110 group-active:scale-90',
                    isTzToday
                      ? 'bg-indigo-600 text-white shadow-sm'
                      : 'bg-zinc-100/50 text-zinc-900 ring-1 ring-zinc-200/50 group-hover:bg-zinc-200 dark:bg-zinc-800/50 dark:text-zinc-100 dark:ring-zinc-700/50 dark:group-hover:bg-zinc-800'
                  )}
                >
                  {formatInTimeZone(day, tz, 'd')}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Scrollable Time Grid */}
      <div
        className='flex flex-1 overflow-y-auto select-none'
        ref={containerRef}
      >
        <div
          className='relative flex w-full'
          style={{
            height: isCompact ? '100%' : '1440px',
            minHeight: '100%',
          }}
        >
          <div className='flex w-10 flex-shrink-0 flex-col border-r border-zinc-200 bg-zinc-50/50 text-[10px] text-zinc-400 dark:border-zinc-700/60 dark:bg-zinc-900/50 dark:text-zinc-500'>
            {hours.map((hour) => (
              <div key={hour} className='relative flex-1 pr-1.5 text-right'>
                <span className='absolute -top-[7px] right-1.5 leading-none whitespace-nowrap'>
                  {hour === 0
                    ? ''
                    : `${hour % 12 || 12} ${hour < 12 ? 'AM' : 'PM'}`}
                </span>
              </div>
            ))}
          </div>

          {/* Floating drag ghost */}
          {draggedEvent && (
            <div
              className='pointer-events-none fixed z-[100] flex -translate-x-1/2 flex-col rounded bg-indigo-600/90 px-2.5 py-1.5 text-xs text-white shadow-lg backdrop-blur-sm'
              style={{
                left: draggedEvent.pointerCoords.x,
                top: draggedEvent.pointerCoords.y - 70,
                backgroundColor: draggedEvent.event.color || undefined,
                minWidth: '120px',
              }}
            >
              <span className='font-semibold'>{draggedEvent.event.title}</span>
              {dropTarget && (
                <span className='text-[10px] opacity-80'>
                  {formatInTimeZone(
                    addMinutes(startOfDay(dropTarget.day), dropTarget.minute),
                    tz,
                    'h:mm a'
                  )}
                  {' – '}
                  {formatInTimeZone(
                    addMinutes(
                      startOfDay(dropTarget.day),
                      dropTarget.minute +
                        ((draggedEvent.event.end || draggedEvent.event.start) -
                          draggedEvent.event.start) /
                          60
                    ),
                    tz,
                    'h:mm a'
                  )}
                </span>
              )}
            </div>
          )}

          {/* Move/Copy dialog */}
          {dragAction && (
            <div className='fixed inset-0 z-[100] flex items-center justify-center bg-black/20 backdrop-blur-sm'>
              <div className='w-full max-w-xs overflow-hidden rounded-2xl bg-white p-6 shadow-2xl ring-1 ring-black/5 dark:bg-zinc-900'>
                <h3 className='mb-2 text-lg font-semibold text-zinc-900 dark:text-zinc-100'>
                  {dragAction.event.pubkey === pubkey
                    ? 'Move or Copy Event?'
                    : 'Copy Event?'}
                </h3>
                <p className='mb-6 text-sm text-zinc-500 dark:text-zinc-400'>
                  {(() => {
                    const { newStart, newEnd } = getDragActionTimes();
                    const newStartDate = new Date(newStart * 1000);
                    const newEndDate = new Date(newEnd * 1000);
                    const dateStr = formatInTimeZone(
                      newStartDate,
                      tz,
                      'MMMM d'
                    );
                    const startStr = formatInTimeZone(
                      newStartDate,
                      tz,
                      'h:mm a'
                    );
                    const endStr = formatInTimeZone(newEndDate, tz, 'h:mm a');
                    const timeRange = `${startStr} – ${endStr}`;
                    return dragAction.event.pubkey === pubkey
                      ? `Do you want to move "${dragAction.event.title}" to ${dateStr}, ${timeRange} or create a copy?`
                      : `Do you want to copy "${dragAction.event.title}" to ${dateStr}, ${timeRange}?`;
                  })()}
                </p>
                <div className='flex flex-col gap-2'>
                  {dragAction.event.pubkey === pubkey && (
                    <button
                      onClick={() => handleDragConfirm('move')}
                      className='flex items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white transition-all hover:bg-indigo-500 active:scale-[0.98]'
                    >
                      <Move className='h-4 w-4' />
                      Move Event
                    </button>
                  )}
                  <button
                    onClick={() => handleDragConfirm('copy')}
                    className='flex items-center justify-center gap-2 rounded-xl bg-white px-4 py-2.5 text-sm font-semibold text-zinc-900 ring-1 ring-zinc-300 transition-all ring-inset hover:bg-zinc-50 active:scale-[0.98] dark:bg-zinc-800 dark:text-zinc-100 dark:ring-zinc-700 dark:hover:bg-zinc-700'
                  >
                    <Copy className='h-4 w-4' />
                    Copy Event
                  </button>
                  <button
                    onClick={() => setDragAction(null)}
                    className='mt-2 text-sm font-medium text-zinc-500 hover:text-zinc-700 dark:text-zinc-400 dark:hover:text-zinc-200'
                  >
                    Cancel
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Grid Content */}
          <div
            className={cn(
              'grid flex-1 grid-cols-7 divide-x divide-zinc-200 dark:divide-zinc-800',
              (dragState || draggedEvent) && 'touch-none'
            )}
            onPointerDown={handleGridPointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
          >
            {days.map((day) => {
              const dayStart = startOfDay(day);
              const dayEnd = endOfDay(day);

              const dayEventsRaw = events.filter((e) => {
                const start = new Date(e.start * 1000);
                let end = e.end
                  ? new Date(e.end * 1000)
                  : addMinutes(start, 60);

                if (start.getTime() === end.getTime()) {
                  end = addMinutes(start, 15);
                }

                return start < dayEnd && end > dayStart;
              });

              const layoutEvents: DayEventLayout[] = dayEventsRaw.map((e) => {
                let visualStart: Date;
                let visualEnd: Date;

                const actualStart = new Date(e.start * 1000);
                let actualEnd = e.end
                  ? new Date(e.end * 1000)
                  : addMinutes(actualStart, 60);

                if (e.isAllDay) {
                  visualStart = dayStart;
                  visualEnd = dayEnd;
                } else {
                  if (actualEnd.getTime() <= actualStart.getTime()) {
                    actualEnd = addMinutes(actualStart, 15);
                  }

                  visualStart = actualStart < dayStart ? dayStart : actualStart;
                  visualEnd = actualEnd > dayEnd ? dayEnd : actualEnd;
                }

                const startMin = differenceInMinutes(visualStart, dayStart);
                let duration = differenceInMinutes(visualEnd, visualStart);
                if (e.isAllDay) duration = 1440;

                return {
                  event: e,
                  visualStart,
                  visualEnd,
                  startMin,
                  endMin: startMin + duration,
                  col: 0,
                  width: 100,
                  left: 0,
                };
              });

              const positionedEvents = packEvents(layoutEvents);

              const isOverlapping =
                renderSelection &&
                renderSelection.start < dayEnd &&
                renderSelection.end > dayStart;

              let visualStartMin = 0;
              let visualEndMin = 0;
              if (isOverlapping && renderSelection) {
                const visualStart =
                  renderSelection.start < dayStart
                    ? dayStart
                    : renderSelection.start;
                const visualEnd =
                  renderSelection.end > dayEnd ? dayEnd : renderSelection.end;
                visualStartMin = differenceInMinutes(visualStart, dayStart);
                visualEndMin = differenceInMinutes(visualEnd, dayStart);
              }

              const isDropTarget = dropTarget && isSameDay(day, dropTarget.day);
              const dropDuration = draggedEvent
                ? ((draggedEvent.event.end || draggedEvent.event.start) -
                    draggedEvent.event.start) /
                  60
                : 0;

              return (
                <div
                  key={day.toString()}
                  data-date={day.toISOString()}
                  className={cn(
                    'group/day relative flex flex-1 flex-col bg-white transition-colors duration-200 hover:bg-zinc-50/50 dark:bg-zinc-950/20 dark:hover:bg-zinc-900/30',
                    isDropTarget && 'z-10 bg-indigo-50/30 dark:bg-indigo-900/10'
                  )}
                >
                  {/* Current time indicator */}
                  {formatInTimeZone(day, tz, 'yyyy-MM-dd') ===
                    formatInTimeZone(now, tz, 'yyyy-MM-dd') && (
                    <div
                      className='pointer-events-none absolute right-0 left-0 z-40 border-t-2 border-red-500 before:absolute before:-top-[5px] before:-left-1 before:h-2 before:w-2 before:rounded-full before:bg-red-500'
                      style={{
                        top: `${
                          ((parseInt(formatInTimeZone(now, tz, 'H')) * 60 +
                            parseInt(formatInTimeZone(now, tz, 'm'))) /
                            1440) *
                          100
                        }%`,
                      }}
                    />
                  )}

                  {/* Hour lines */}
                  {hours.map((hour) => (
                    <div
                      key={hour}
                      className='pointer-events-none relative flex-1 border-b border-zinc-200 dark:border-zinc-700/60'
                    >
                      <div
                        className='absolute right-0 left-0 border-t border-dashed border-zinc-200/50 dark:border-zinc-700/25'
                        style={{ top: '50%' }}
                      />
                    </div>
                  ))}

                  {/* Drop indicator */}
                  {isDropTarget && dropTarget && (
                    <>
                      {/* Time label */}
                      <div
                        className='pointer-events-none absolute -left-0 z-50 flex items-center'
                        style={{
                          top: `${(dropTarget.minute / 1440) * 100}%`,
                          transform: 'translateY(-50%)',
                        }}
                      >
                        <span className='rounded bg-indigo-600 px-1 py-0.5 text-[9px] font-bold text-white shadow-sm'>
                          {formatInTimeZone(
                            addMinutes(
                              startOfDay(dropTarget.day),
                              dropTarget.minute
                            ),
                            tz,
                            'h:mm a'
                          )}
                        </span>
                      </div>
                      {/* Horizontal line */}
                      <div
                        className='pointer-events-none absolute right-0 left-0 z-40 border-t-2 border-indigo-500 dark:border-indigo-400'
                        style={{
                          top: `${(dropTarget.minute / 1440) * 100}%`,
                        }}
                      />
                      {/* Ghost preview of event duration */}
                      <div
                        className='pointer-events-none absolute right-1 left-1 z-30 rounded-md border border-dashed border-indigo-400 bg-indigo-500/10 dark:border-indigo-500 dark:bg-indigo-400/10'
                        style={{
                          top: `${(dropTarget.minute / 1440) * 100}%`,
                          height: `${(dropDuration / 1440) * 100}%`,
                        }}
                      />
                    </>
                  )}

                  {/* Selection Overlay */}
                  {isOverlapping && renderSelection && (
                    <div
                      className='absolute right-1 left-1 z-30 rounded-lg border-2 border-indigo-500 bg-indigo-500/10 shadow-lg ring-1 ring-white/20 select-none dark:border-indigo-400 dark:bg-indigo-400/10'
                      style={{
                        top: `${(visualStartMin / 1440) * 100}%`,
                        height: `${Math.max(
                          ((visualEndMin - visualStartMin) / 1440) * 100,
                          0.1
                        )}%`,
                        display: 'block',
                      }}
                    >
                      {/* Overlay Click Handler */}
                      <div
                        className='absolute inset-0 z-30 cursor-pointer'
                        onPointerDown={(e) => e.stopPropagation()}
                        onClick={handleSelectionClick}
                      />

                      {/* Top Handle */}
                      {isSameDay(renderSelection.start, day) && (
                        <div
                          className='absolute -top-3 right-0 left-0 z-40 flex h-6 cursor-ns-resize touch-none items-center justify-center'
                          onPointerDown={(e) =>
                            handleResizePointerDown(e, 'resizing-start')
                          }
                          onPointerMove={handlePointerMove}
                          onPointerUp={handlePointerUp}
                          onPointerCancel={handlePointerUp}
                          onClick={(e) => e.stopPropagation()}
                        >
                          <div className='h-2 w-10 rounded-full border-2 border-white bg-indigo-500 shadow-md transition-transform hover:scale-110 active:scale-95 dark:border-zinc-900' />
                        </div>
                      )}

                      {/* Bottom Handle */}
                      {isSameDay(renderSelection.end, day) && (
                        <div
                          className='absolute right-0 -bottom-3 left-0 z-40 flex h-6 cursor-ns-resize touch-none items-center justify-center'
                          onPointerDown={(e) =>
                            handleResizePointerDown(e, 'resizing-end')
                          }
                          onPointerMove={handlePointerMove}
                          onPointerUp={handlePointerUp}
                          onPointerCancel={handlePointerUp}
                          onClick={(e) => e.stopPropagation()}
                        >
                          <div className='h-2 w-10 rounded-full border-2 border-white bg-indigo-500 shadow-md transition-transform hover:scale-110 active:scale-95 dark:border-zinc-900' />
                        </div>
                      )}
                    </div>
                  )}

                  {/* Events */}
                  {positionedEvents.map(
                    ({ event, startMin, endMin, left, width }) => {
                      const isBeingResized =
                        resizingEvent?.event.id === event.id &&
                        isSameDay(resizingEvent.day, day);
                      const displayStartMin = isBeingResized
                        ? Math.min(resizingEvent.startMin, resizingEvent.endMin)
                        : startMin;
                      const displayEndMin = isBeingResized
                        ? Math.max(resizingEvent.startMin, resizingEvent.endMin)
                        : endMin;
                      const displayDuration = displayEndMin - displayStartMin;

                      const color = getEventColor(event.id);
                      const formattedTime = formatEventTimeRange(
                        event.start,
                        event.end
                      );

                      const isViewedContact =
                        selectedContactPubkeys.includes(event.pubkey) &&
                        event.pubkey !== pubkey;

                      return (
                        <div
                          key={event.id + day.toString()}
                          onPointerDown={(e) => {
                            e.stopPropagation();
                            if (resizingEvent) {
                              setResizingEvent(null);
                              resizeDismissedRef.current = true;
                              setTimeout(() => {
                                resizeDismissedRef.current = false;
                              }, 0);
                              return;
                            }
                            e.preventDefault();
                            (e.currentTarget as HTMLElement).setPointerCapture(
                              e.pointerId
                            );
                            longPressOrigin.current = {
                              x: e.clientX,
                              y: e.clientY,
                            };
                            longPressEventRef.current = {
                              event,
                              day,
                              startMin,
                              endMin,
                            };
                            if (event.pubkey === pubkey && !event.isAllDay) {
                              longPressTimer.current = setTimeout(() => {
                                setResizingEvent({
                                  event,
                                  startMin,
                                  endMin,
                                  day,
                                  handle: null,
                                });
                                setSelection(null);
                                longPressTimer.current = null;
                                longPressEventRef.current = null;
                              }, 800);
                            }
                          }}
                          onPointerMove={(e) => {
                            if (draggedEvent) return;
                            if (
                              !longPressOrigin.current ||
                              !longPressEventRef.current
                            )
                              return;
                            const dx = e.clientX - longPressOrigin.current.x;
                            const dy = e.clientY - longPressOrigin.current.y;
                            if (Math.abs(dx) > 10 || Math.abs(dy) > 10) {
                              if (longPressTimer.current) {
                                clearTimeout(longPressTimer.current);
                                longPressTimer.current = null;
                              }
                              const ref = longPressEventRef.current;
                              longPressEventRef.current = null;
                              try {
                                (
                                  e.currentTarget as HTMLElement
                                ).releasePointerCapture(e.pointerId);
                              } catch {
                                // Ignore if pointer capture was already released
                              }
                              setDraggedEvent({
                                event: ref.event,
                                originalDate: ref.day,
                                pointerCoords: {
                                  x: e.clientX,
                                  y: e.clientY,
                                },
                              });
                            }
                          }}
                          onPointerUp={(e) => {
                            if (longPressTimer.current) {
                              clearTimeout(longPressTimer.current);
                              longPressTimer.current = null;
                            }
                            longPressEventRef.current = null;
                            try {
                              (
                                e.currentTarget as HTMLElement
                              ).releasePointerCapture(e.pointerId);
                            } catch {
                              // Ignore if pointer capture was already released
                            }
                          }}
                          onPointerCancel={(e) => {
                            if (longPressTimer.current) {
                              clearTimeout(longPressTimer.current);
                              longPressTimer.current = null;
                            }
                            longPressEventRef.current = null;
                            try {
                              (
                                e.currentTarget as HTMLElement
                              ).releasePointerCapture(e.pointerId);
                            } catch {
                              // Ignore if pointer capture was already released
                            }
                            setDraggedEvent(null);
                            setDropTarget(null);
                          }}
                          onClick={(e) => {
                            e.stopPropagation();
                            if (resizeDismissedRef.current) {
                              resizeDismissedRef.current = false;
                              return;
                            }
                            if (resizingEvent || dragAction) return;
                            onEventClick(event);
                          }}
                          className={cn(
                            'group/event absolute z-20 cursor-pointer touch-none rounded-md border text-[10px] shadow-sm transition-all duration-200 sm:text-xs',
                            isBeingResized
                              ? 'overflow-visible'
                              : 'overflow-hidden',
                            !event.color && [
                              color.bg,
                              color.border,
                              color.text,
                              color.darkBg,
                              color.darkText,
                              'dark:border-white/10',
                            ],
                            event.color && 'text-white',
                            isViewedContact &&
                              'ring-2 ring-indigo-500 ring-offset-1 dark:ring-indigo-400 dark:ring-offset-zinc-900',
                            isBeingResized &&
                              'z-50 shadow-lg ring-2 ring-indigo-500'
                          )}
                          style={{
                            top: `${(displayStartMin / 1440) * 100}%`,
                            height: `${(displayDuration / 1440) * 100}%`,
                            left: `calc(${left}% + 1px)`,
                            width: `calc(${width}% - 2px)`,
                            backgroundColor: event.color,
                            borderColor: event.color,
                          }}
                        >
                          {/* Left accent bar */}
                          <div
                            className={cn(
                              'absolute top-0 bottom-0 left-0 w-1 opacity-60 transition-opacity group-hover/event:opacity-100',
                              !event.color &&
                                color.text.replace('text-', 'bg-'),
                              event.color && 'bg-white/40'
                            )}
                            style={
                              isViewedContact
                                ? {
                                    backgroundImage: `repeating-linear-gradient(
                                      0deg,
                                      transparent,
                                      transparent 2px,
                                      rgba(255, 255, 255, 0.4) 2px,
                                      rgba(255, 255, 255, 0.4) 4px
                                    )`,
                                  }
                                : undefined
                            }
                          />

                          <div className='flex h-full min-h-0 flex-col items-start overflow-hidden pl-1'>
                            <div
                              className={cn(
                                'flex max-w-full min-w-0 flex-row items-center gap-1 overflow-hidden',
                                width < 25 && 'h-full w-full'
                              )}
                            >
                              <span
                                className={cn(
                                  'min-w-0 leading-tight font-bold',
                                  width < 25
                                    ? 'overflow-hidden py-1 [writing-mode:vertical-lr]'
                                    : 'truncate'
                                )}
                              >
                                {event.title}
                              </span>
                              {event.isPrivate && (
                                <Lock className='h-3 w-3 flex-shrink-0' />
                              )}
                              {event.parent && (
                                <Repeat className='h-3 w-3 flex-shrink-0' />
                              )}
                              {event.isPending && (
                                <Clock className='h-3 w-3 flex-shrink-0 animate-pulse' />
                              )}
                              {event.invitees.length > 0 &&
                                width >= 15 &&
                                (event.pubkey === pubkey ? (
                                  <PersonStanding className='h-3 w-3 flex-shrink-0' />
                                ) : (
                                  <Users className='h-3 w-3 flex-shrink-0' />
                                ))}
                            </div>
                            {width >= 25 && (
                              <span className='max-w-full truncate opacity-80'>
                                {formattedTime}
                              </span>
                            )}
                          </div>

                          {/* Resize handles (long-press activated) */}
                          {isBeingResized && (
                            <>
                              <div
                                className='absolute -top-3 right-0 left-0 z-50 flex h-6 cursor-ns-resize touch-none items-center justify-center'
                                onPointerDown={(e) =>
                                  handleResizeHandleDown(e, 'start')
                                }
                                onPointerMove={handleResizeHandleMove}
                                onPointerUp={handleResizeHandleUp}
                                onPointerCancel={handleResizeHandleUp}
                                onClick={(e) => e.stopPropagation()}
                              >
                                <div className='h-2 w-10 rounded-full border-2 border-white bg-indigo-500 shadow-md transition-transform hover:scale-110 active:scale-95 dark:border-zinc-900' />
                              </div>
                              <div
                                className='absolute right-0 -bottom-3 left-0 z-50 flex h-6 cursor-ns-resize touch-none items-center justify-center'
                                onPointerDown={(e) =>
                                  handleResizeHandleDown(e, 'end')
                                }
                                onPointerMove={handleResizeHandleMove}
                                onPointerUp={handleResizeHandleUp}
                                onPointerCancel={handleResizeHandleUp}
                                onClick={(e) => e.stopPropagation()}
                              >
                                <div className='h-2 w-10 rounded-full border-2 border-white bg-indigo-500 shadow-md transition-transform hover:scale-110 active:scale-95 dark:border-zinc-900' />
                              </div>
                            </>
                          )}
                        </div>
                      );
                    }
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
