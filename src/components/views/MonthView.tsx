import { useState, useEffect } from 'react';
import {
  format,
  startOfMonth,
  endOfMonth,
  startOfWeek,
  endOfWeek,
  eachDayOfInterval,
  isSameMonth,
  isToday,
  startOfDay,
  isSameDay,
  isBefore,
  isAfter,
} from 'date-fns';
import {
  Bell,
  LucidePersonStanding,
  LucideUsers,
  Lock,
  Repeat,
  Clock,
  Copy,
  Move,
} from 'lucide-react';

import { ParsedEvent } from '@/lib/nostr-utils';
import { cn, getEventColor } from '@/lib/utils';
import { ViewProps } from '../Calendar';
import { useAppStore } from '@/lib/store';
// import { useEvents } from '@/hooks/useEvents';

// Event layout calculation for consistent multi-day positioning
function calculateEventLayout(events: ParsedEvent[], days: Date[]) {
  const eventLayout = new Map<
    string,
    { level: number; color: ReturnType<typeof getEventColor> }
  >();
  const dayEventLevels = new Map<string, Set<number>>();

  // Initialize day tracking
  days.forEach((day) => {
    dayEventLevels.set(day.toDateString(), new Set());
  });

  // Sort events by start date, then by duration (longer events first)
  const sortedEvents = [...events].sort((a, b) => {
    const aStart = new Date(a.start * 1000).getTime();
    const bStart = new Date(b.start * 1000).getTime();
    if (aStart !== bStart) return aStart - bStart;

    const aDuration = (a.end || a.start) - a.start;
    const bDuration = (b.end || b.start) - b.start;
    return bDuration - aDuration;
  });

  // Assign levels to events
  sortedEvents.forEach((event) => {
    const eventStart = startOfDay(new Date(event.start * 1000));
    const eventEnd = event.end
      ? startOfDay(new Date(event.end * 1000))
      : eventStart;
    const color = getEventColor(event.id);

    // Find the lowest available level across all days of this event
    let level = 0;
    let levelFound = false;

    while (!levelFound) {
      let levelAvailable = true;

      // Check if this level is available on all days of the event
      for (
        let d = new Date(eventStart);
        d <= eventEnd;
        d.setDate(d.getDate() + 1)
      ) {
        const dayKey = d.toDateString();
        const dayLevels = dayEventLevels.get(dayKey);
        if (dayLevels && dayLevels.has(level)) {
          levelAvailable = false;
          break;
        }
      }

      if (levelAvailable) {
        // Reserve this level for all days of the event
        for (
          let d = new Date(eventStart);
          d <= eventEnd;
          d.setDate(d.getDate() + 1)
        ) {
          const dayKey = d.toDateString();
          const dayLevels = dayEventLevels.get(dayKey);
          if (dayLevels) {
            dayLevels.add(level);
          }
        }
        levelFound = true;
      } else {
        level++;
      }
    }

    eventLayout.set(event.id, { level, color });
  });

  return eventLayout;
}

export default function MonthView({
  currentDate,
  events,
  onDateClick,
  onEventClick,
  onViewSwitch,
  onSelectionChange,
}: ViewProps) {
  const { activePubkey, accounts, weekStartsOn } = useAppStore();
  const activeAccount = activePubkey ? accounts[activePubkey] : null;
  const pubkey = activePubkey;
  const selectedContactPubkeys = activeAccount?.selectedContactPubkeys || [];
  const monthStart = startOfMonth(currentDate);
  const monthEnd = endOfMonth(monthStart);
  const startDate = startOfWeek(monthStart, { weekStartsOn });
  const endDate = endOfWeek(monthEnd, { weekStartsOn });

  const days = eachDayOfInterval({ start: startDate, end: endDate });
  const allWeekDays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const weekDays = Array.from(
    { length: 7 },
    (_, i) => allWeekDays[(weekStartsOn + i) % 7]
  );

  const [selection, setSelection] = useState<{ start: Date; end: Date } | null>(
    null
  );
  const [resizeState, setResizeState] = useState<
    'start' | 'end' | 'creating' | null
  >(null);

  const [draggedEvent, setDraggedEvent] = useState<{
    event: ParsedEvent;
    originalDate: Date;
    currentDate: Date;
    pointerCoords: { x: number; y: number };
  } | null>(null);
  const [dropTarget, setDropTarget] = useState<Date | null>(null);
  const [dragAction, setDragAction] = useState<{
    event: ParsedEvent;
    newDate: Date;
    showOptions: boolean;
  } | null>(null);

  // const { publishEvents } = useEvents(currentDate, 'month');
  // publishEvents is used in sub-components or future refactors, but for now we rely on onEventClick
  // to open the edit view and handle the actual publishing.

  const [mousePos, setMousePos] = useState({ x: 0, y: 0 });

  const handleDragConfirm = async (action: 'move' | 'copy') => {
    if (!dragAction) return;
    const { event, newDate } = dragAction;

    const diffMs =
      startOfDay(newDate).getTime() -
      startOfDay(dragAction.event.start * 1000).getTime();
    const newStart = event.start + diffMs / 1000;
    const newEnd = event.end ? event.end + diffMs / 1000 : undefined;

    const isOwnEvent = event.pubkey === pubkey;

    if (action === 'copy') {
      // For copying, we open the "create" mode by clearing the ID and generating a new identifier
      const newEvent = {
        ...event,
        id: '',
        identifier: crypto.randomUUID(),
        start: newStart,
        end: newEnd,
        pubkey: pubkey || '',
        oldEventId: undefined, // Copy doesn't replace anything
      };
      onEventClick(newEvent);
    } else {
      // For moving, we open the "edit" mode with the old ID tracked for replacement
      const movedEvent = {
        ...event,
        start: newStart,
        end: newEnd,
        oldEventId: isOwnEvent ? event.id : undefined,
      };
      onEventClick(movedEvent);
    }
    setDragAction(null);
  };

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

  const handleCellPointerDown = (e: React.PointerEvent, day: Date) => {
    if (e.button !== 0) return;
    // If we are clicking on an existing selection overlay, the overlay click handler will take precedence
    // because it is higher z-index.
    // However, if we are here, we are clicking a cell.
    e.preventDefault();
    e.stopPropagation();

    setSelection({ start: day, end: day });
    setResizeState('creating');
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handleResizeStart = (e: React.PointerEvent, type: 'start' | 'end') => {
    e.preventDefault();
    e.stopPropagation();
    setResizeState(type);
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    setMousePos({ x: e.clientX, y: e.clientY });
    if (draggedEvent) {
      setDraggedEvent((prev) =>
        prev ? { ...prev, pointerCoords: { x: e.clientX, y: e.clientY } } : null
      );
      const elements = document.elementsFromPoint(e.clientX, e.clientY);
      const dayElement = elements.find((el) => el.hasAttribute('data-date'));
      const dateStr = dayElement?.getAttribute('data-date');
      if (dateStr) {
        setDropTarget(new Date(dateStr));
      } else {
        setDropTarget(null);
      }
      return;
    }

    if (!resizeState || !selection) return;

    const elements = document.elementsFromPoint(e.clientX, e.clientY);
    const dayElement = elements.find((el) => el.hasAttribute('data-date'));
    const dateStr = dayElement?.getAttribute('data-date');

    if (dateStr) {
      const newDate = new Date(dateStr);
      setSelection((prev) => {
        if (!prev) return null;
        const { start, end } = prev;

        if (resizeState === 'creating') {
          return { start, end: newDate };
        }

        if (resizeState === 'start') {
          // If moving start past end, flip is handled but better to keep anchor if possible
          // Current logic: simple update
          return { start: newDate, end };
        }

        // resizeState === 'end'
        return { start, end: newDate };
      });
    }
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    if (draggedEvent) {
      if (dropTarget && !isSameDay(dropTarget, draggedEvent.originalDate)) {
        setDragAction({
          event: draggedEvent.event,
          newDate: dropTarget,
          showOptions: true,
        });
      }
      setDraggedEvent(null);
      setDropTarget(null);
      e.currentTarget.releasePointerCapture(e.pointerId);
      return;
    }

    e.preventDefault();
    e.stopPropagation();
    setResizeState(null);
    e.currentTarget.releasePointerCapture(e.pointerId);

    // Normalize selection direction on finish
    setSelection((prev) => {
      if (!prev) return null;
      if (isAfter(prev.start, prev.end)) {
        return { start: prev.end, end: prev.start };
      }
      return prev;
    });
  };

  const handleSelectionClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (selection) {
      // Ensure normalized order before callback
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

  // Helper to normalize selection for rendering (swapping if needed)
  // Actually selection state should always be start <= end if we manage it right.
  // But let's be safe relative to rendering.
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

  // Calculate event layout for consistent positioning
  const eventLayout = calculateEventLayout(events, days);

  return (
    <div
      className='flex h-full flex-1 flex-col overflow-hidden select-none'
      onMouseLeave={() => {
        // Optional cleanup
      }}
    >
      {/* Grid Header */}
      <div className='sticky top-0 z-20 grid grid-cols-7 border-b border-zinc-200 bg-zinc-50/30 backdrop-blur-md dark:border-zinc-800 dark:bg-zinc-900/30'>
        {weekDays.map((day) => (
          <div
            key={day}
            className='py-1.5 text-center text-[10px] font-semibold text-zinc-500 uppercase sm:py-2 sm:text-xs'
          >
            <span className='hidden sm:inline'>{day}</span>
            <span className='sm:hidden'>{day.slice(0, 1)}</span>
          </div>
        ))}
      </div>

      {/* Grid Body */}
      <div
        className='relative grid min-h-0 flex-1 grid-cols-7'
        style={{
          gridTemplateRows: `repeat(${days.length / 7}, 1fr)`,
        }}
      >
        {draggedEvent && (
          <div
            className='pointer-events-none fixed z-[100] flex h-[18px] min-w-[100px] -translate-x-1/2 -translate-y-1/2 items-center rounded bg-indigo-600/90 px-1.5 text-[10px] font-medium text-white shadow-lg backdrop-blur-sm'
            style={{
              left: mousePos.x,
              top: mousePos.y,
              backgroundColor: draggedEvent.event.color || undefined,
            }}
          >
            {draggedEvent.event.title}
          </div>
        )}
        {dragAction && (
          <div className='fixed inset-0 z-[100] flex items-center justify-center bg-black/20 backdrop-blur-sm'>
            <div className='w-full max-w-xs overflow-hidden rounded-2xl bg-white p-6 shadow-2xl ring-1 ring-black/5 dark:bg-zinc-900'>
              <h3 className='mb-2 text-lg font-semibold text-zinc-900 dark:text-zinc-100'>
                {dragAction.event.pubkey === pubkey
                  ? 'Move or Copy Event?'
                  : 'Copy Event?'}
              </h3>
              <p className='mb-6 text-sm text-zinc-500 dark:text-zinc-400'>
                {dragAction.event.pubkey === pubkey
                  ? `Do you want to move "${dragAction.event.title}" to ${format(dragAction.newDate, 'MMMM d')} or create a copy?`
                  : `Do you want to copy "${dragAction.event.title}" to ${format(dragAction.newDate, 'MMMM d')}?`}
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
        {days.map((day, idx) => {
          const normalizeSel = renderSelection;
          const isSelected =
            normalizeSel &&
            (isSameDay(day, normalizeSel.start) ||
              isSameDay(day, normalizeSel.end) ||
              (isAfter(day, normalizeSel.start) &&
                isBefore(day, normalizeSel.end)));

          const isStart = normalizeSel && isSameDay(day, normalizeSel.start);
          const isEnd = normalizeSel && isSameDay(day, normalizeSel.end);

          const isDropTarget = dropTarget && isSameDay(day, dropTarget);

          const dayEvents = events.filter((e) => {
            const eventStart = startOfDay(new Date(e.start * 1000));
            const eventEnd = e.end
              ? startOfDay(new Date(e.end * 1000))
              : eventStart;
            const currentDay = startOfDay(day);

            return currentDay >= eventStart && currentDay <= eventEnd;
          });
          return (
            <div
              key={day.toString()}
              data-date={day.toISOString()}
              onPointerDown={(e) => handleCellPointerDown(e, day)}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerCancel={handlePointerUp}
              className={cn(
                'relative min-h-0 cursor-pointer touch-none overflow-hidden border-r border-b border-zinc-200 transition-colors dark:border-zinc-800',
                isSelected
                  ? 'bg-indigo-50 dark:bg-indigo-900/20'
                  : 'hover:bg-zinc-50 dark:hover:bg-zinc-900',
                !isSameMonth(day, monthStart) &&
                  !isSelected &&
                  'bg-zinc-50/30 text-zinc-400 dark:bg-zinc-900/30',
                idx % 7 === 0 && 'border-l',
                isDropTarget && 'z-10 ring-2 ring-indigo-500 ring-inset'
              )}
            >
              <div className='flex items-start justify-between p-0.5 sm:p-1'>
                <span
                  className={cn(
                    'flex h-5 w-5 min-w-0 touch-manipulation items-center justify-center rounded-full text-[10px] font-medium sm:h-6 sm:w-6 sm:text-xs',
                    isToday(day) && 'bg-indigo-600 text-white',
                    !isSameMonth(day, monthStart) &&
                      !isToday(day) &&
                      'text-zinc-400'
                  )}
                >
                  {format(day, 'd')}
                </span>
                {dayEvents.length > 2 && (
                  <button
                    onPointerDown={(e) => e.stopPropagation()}
                    onMouseDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      onViewSwitch?.('day', day);
                    }}
                    className='z-10 rounded-md bg-zinc-100/80 px-1 py-0.5 text-[10px] font-medium text-zinc-600 hover:bg-zinc-200 dark:bg-zinc-800/80 dark:text-zinc-300 dark:hover:bg-zinc-700'
                  >
                    +{dayEvents.length - 2}
                  </button>
                )}
              </div>

              {/* Selection Handles */}
              {isStart && (
                <div
                  className='absolute top-0 bottom-0 left-0 z-40 flex w-6 cursor-ew-resize touch-none items-center justify-center'
                  onPointerDown={(e) => handleResizeStart(e, 'start')}
                  onPointerMove={handlePointerMove}
                  onPointerUp={handlePointerUp}
                  onPointerCancel={handlePointerUp}
                  onClick={(e) => e.stopPropagation()}
                >
                  <div className='h-8 w-1.5 rounded-full border border-white bg-indigo-600 shadow-sm dark:border-zinc-900 dark:bg-indigo-400' />
                </div>
              )}
              {isEnd && (
                <div
                  className='absolute top-0 right-0 bottom-0 z-40 flex w-6 cursor-ew-resize touch-none items-center justify-center'
                  onPointerDown={(e) => handleResizeStart(e, 'end')}
                  onPointerMove={handlePointerMove}
                  onPointerUp={handlePointerUp}
                  onPointerCancel={handlePointerUp}
                  onClick={(e) => e.stopPropagation()}
                >
                  <div className='h-8 w-1.5 rounded-full border border-white bg-indigo-600 shadow-sm dark:border-zinc-900 dark:bg-indigo-400' />
                </div>
              )}

              {/* Selection Overlay Click Handler */}
              {isSelected && !resizeState && (
                <div
                  className='absolute inset-0 z-30'
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={handleSelectionClick}
                />
              )}

              <div className='relative px-0.5 sm:px-1'>
                {/* Sort events by their assigned level */}
                {dayEvents
                  .map((event) => ({
                    event,
                    layout: eventLayout.get(event.id),
                  }))
                  .sort(
                    (a, b) => (a.layout?.level || 0) - (b.layout?.level || 0)
                  )
                  .slice(0, 2)
                  .map(({ event, layout }) => {
                    const eventStart = startOfDay(new Date(event.start * 1000));
                    const eventEnd = event.end
                      ? startOfDay(new Date(event.end * 1000))
                      : eventStart;
                    const currentDay = startOfDay(day);

                    const isStartDay = isSameDay(currentDay, eventStart);
                    const isEndDay = isSameDay(currentDay, eventEnd);
                    const isMultiDay = !isSameDay(eventStart, eventEnd);

                    const color = layout?.color || getEventColor(event.id);
                    const level = layout?.level || 0;
                    const isViewedContact =
                      selectedContactPubkeys.includes(event.pubkey) &&
                      event.pubkey !== pubkey;

                    const isDragged =
                      draggedEvent?.event.id === event.id &&
                      isSameDay(day, draggedEvent.originalDate);

                    return (
                      <div
                        key={event.id}
                        onPointerDown={(e) => {
                          if (e.button !== 0) return;
                          e.stopPropagation();
                          // Crucial for mobile: prevents scrolling while dragging
                          (
                            e.currentTarget as HTMLElement
                          ).releasePointerCapture(e.pointerId);
                          setDraggedEvent({
                            event,
                            originalDate: day,
                            currentDate: day,
                            pointerCoords: { x: e.clientX, y: e.clientY },
                          });
                          (e.currentTarget as HTMLElement).setPointerCapture(
                            e.pointerId
                          );
                        }}
                        onClick={(e) => {
                          e.stopPropagation();
                          onEventClick(event);
                        }}
                        style={{
                          position: 'absolute',
                          top: `${level * 20}px`,
                          left: 0,
                          right: 0,
                          zIndex: isDragged ? 50 : 10 - level,
                          backgroundColor: event.color,
                          borderColor: event.color,
                          opacity: isDragged ? 0.5 : 1,
                        }}
                        className={cn(
                          'group relative h-[18px] touch-manipulation border border-transparent',
                          !event.color && [
                            color.bg,
                            color.text,
                            color.darkBg,
                            color.darkText,
                            `hover:${color.border}`,
                          ],
                          event.color && 'text-white',
                          isViewedContact &&
                            'ring-2 ring-indigo-500 ring-offset-1 dark:ring-indigo-400 dark:ring-offset-zinc-900',
                          'flex items-center px-1 text-[10px] leading-tight sm:px-1.5 sm:text-[11px]',
                          'hover:opacity-90 active:opacity-80',
                          !isMultiDay && 'mx-0.5 rounded sm:mx-1',
                          isMultiDay && [
                            isStartDay && '-mr-px ml-0.5 rounded-l sm:ml-1',
                            isEndDay && 'mr-0.5 -ml-px rounded-r sm:mr-1',
                            !isStartDay && !isEndDay && '-mx-px rounded-none',
                          ]
                        )}
                      >
                        {/* Left accent bar */}
                        <div
                          className={cn(
                            'absolute top-0 bottom-0 left-0 w-1 opacity-60',
                            !event.color && color.text.replace('text-', 'bg-'),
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
                        <div className='flex min-w-0 flex-1 items-center gap-0.5 truncate font-medium sm:gap-1'>
                          {(isStartDay || !isMultiDay) && (
                            <>
                              {event.reminderMinutes &&
                                event.reminderMinutes > 0 && (
                                  <Bell className='h-2.5 w-2.5 flex-shrink-0 opacity-70' />
                                )}
                              <span className='truncate'>{event.title}</span>
                              {event.parent && (
                                <Repeat className='h-2.5 w-2.5 flex-shrink-0 opacity-70' />
                              )}
                              {event.isPrivate && (
                                <Lock className='h-2.5 w-2.5 flex-shrink-0 opacity-70' />
                              )}
                              {event.isPending && (
                                <Clock className='h-2.5 w-2.5 flex-shrink-0 animate-pulse opacity-70' />
                              )}
                              {event.invitees.length > 0 && (
                                <>
                                  {event.pubkey === pubkey ? (
                                    <LucidePersonStanding className='h-2.5 w-2.5 flex-shrink-0 opacity-70' />
                                  ) : (
                                    <LucideUsers className='h-2.5 w-2.5 flex-shrink-0 opacity-70' />
                                  )}
                                </>
                              )}
                            </>
                          )}
                          {isMultiDay && !isStartDay && (
                            <span className='truncate opacity-75'>
                              {isEndDay ? `${event.title} (ends)` : event.title}
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
