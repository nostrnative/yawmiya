import { useState, useRef } from 'react';
import {
  format,
  startOfWeek,
  addDays,
  eachDayOfInterval,
  isToday,
  isSameDay,
  getHours,
  getMinutes,
  addMinutes,
  setHours,
  startOfDay,
  differenceInMinutes,
} from 'date-fns';
import { cn, getEventColor } from '@/lib/utils';
import { ViewProps } from '../Calendar';

export default function WeekView({
  currentDate,
  events,
  onEventClick,
  onDateClick,
}: ViewProps) {
  const startDate = startOfWeek(currentDate);
  const days = eachDayOfInterval({
    start: startDate,
    end: addDays(startDate, 6),
  });

  const hours = Array.from({ length: 24 }, (_, i) => i);
  const PIXELS_PER_MINUTE = 1;
  const containerRef = useRef<HTMLDivElement>(null);

  const [dragStart, setDragStart] = useState<{
    day: Date;
    minute: number;
  } | null>(null);
  const [currentDrag, setCurrentDrag] = useState<{
    day: Date;
    minute: number;
  } | null>(null);

  const getMinuteFromY = (y: number) => {
    const raw = y / PIXELS_PER_MINUTE;
    return Math.round(raw / 15) * 15;
  };

  const handleMouseDown = (e: React.MouseEvent, day: Date) => {
    if (e.button !== 0) return;

    const minute = getMinuteFromY(e.nativeEvent.offsetY);
    setDragStart({ day, minute });
    setCurrentDrag({ day, minute });
  };

  const handleMouseMove = (e: React.MouseEvent, day: Date) => {
    if (dragStart) {
      const minute = getMinuteFromY(e.nativeEvent.offsetY);
      setCurrentDrag({ day, minute });
    }
  };

  const handleMouseUp = () => {
    if (dragStart && currentDrag) {
      const startBase = startOfDay(dragStart.day);
      const endBase = startOfDay(currentDrag.day);

      let startDate = addMinutes(startBase, dragStart.minute);
      let endDate = addMinutes(endBase, currentDrag.minute);

      if (startDate > endDate) {
        const temp = startDate;
        startDate = endDate;
        endDate = temp;
      }

      // Ensure minimal duration of 30 mins
      if (differenceInMinutes(endDate, startDate) < 30) {
        endDate = addMinutes(startDate, 30);
      }

      onDateClick(startDate, endDate);
    }
    setDragStart(null);
    setCurrentDrag(null);
  };

  return (
    <div
      className='flex flex-1 flex-col overflow-hidden bg-white dark:bg-zinc-950'
      onMouseUp={handleMouseUp}
      onMouseLeave={() => setDragStart(null)}
    >
      {/* Header */}
      <div className='flex border-b border-zinc-200 bg-zinc-50/30 dark:border-zinc-800 dark:bg-zinc-900/30'>
        {/* Time label spacer */}
        <div className='w-16 flex-shrink-0 border-r border-zinc-200 dark:border-zinc-800' />

        <div className='grid flex-1 grid-cols-7'>
          {days.map((day) => (
            <div key={day.toString()} className='py-3 text-center sm:py-2'>
              <div
                className={cn(
                  'text-xs font-semibold uppercase',
                  isToday(day)
                    ? 'text-indigo-600 dark:text-indigo-400'
                    : 'text-zinc-500'
                )}
              >
                {format(day, 'EEE')}
              </div>
              <div
                className={cn(
                  'mx-auto mt-1 flex h-7 w-7 items-center justify-center rounded-full text-sm font-medium',
                  isToday(day)
                    ? 'bg-indigo-600 text-white'
                    : 'text-zinc-900 dark:text-zinc-100'
                )}
              >
                {format(day, 'd')}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Scrollable Time Grid */}
      <div className='flex flex-1 overflow-y-auto' ref={containerRef}>
        <div className='relative flex min-h-[1440px] w-full'>
          {/* Time Labels */}
          <div className='w-16 flex-shrink-0 border-r border-zinc-200 bg-zinc-50/30 text-xs text-zinc-500 dark:border-zinc-800 dark:bg-zinc-900/30'>
            {hours.map((hour) => (
              <div
                key={hour}
                className='relative h-[60px] border-b border-transparent pr-2 text-right'
              >
                <span className='absolute -top-2 right-2 hidden sm:block'>
                  {format(setHours(new Date(), hour), 'HH:mm')}
                </span>
                <span className='absolute -top-2 right-2 sm:hidden'>
                  {hour}
                </span>
              </div>
            ))}
          </div>

          {/* Grid Content */}
          <div className='grid flex-1 grid-cols-7 divide-x divide-zinc-200 dark:divide-zinc-800'>
            {days.map((day) => {
              const dayEvents = events.filter((e) => {
                const eventDate = new Date(e.start * 1000);
                return isSameDay(day, eventDate) && !e.isAllDay;
              });

              // Drag selection visual
              let isDragDay = false;
              let selectionStyle: React.CSSProperties = {};

              if (dragStart && currentDrag) {
                const startBase = startOfDay(dragStart.day);
                const endBase = startOfDay(currentDrag.day);
                let sDate = addMinutes(startBase, dragStart.minute);
                let eDate = addMinutes(endBase, currentDrag.minute);

                if (sDate > eDate) {
                  const temp = sDate;
                  sDate = eDate;
                  eDate = temp;
                }

                const currentDayStart = startOfDay(day);
                const nextDayStart = addDays(currentDayStart, 1);

                if (sDate < nextDayStart && eDate > currentDayStart) {
                  isDragDay = true;
                  const startMin =
                    sDate < currentDayStart
                      ? 0
                      : differenceInMinutes(sDate, currentDayStart);
                  const endMin =
                    eDate > nextDayStart
                      ? 1440
                      : differenceInMinutes(eDate, currentDayStart);

                  selectionStyle = {
                    top: `${startMin * PIXELS_PER_MINUTE}px`,
                    height: `${(endMin - startMin) * PIXELS_PER_MINUTE}px`,
                    display: 'block',
                  };
                }
              }

              return (
                <div
                  key={day.toString()}
                  className='relative cursor-crosshair bg-white dark:bg-zinc-950/50'
                  onMouseDown={(e) => handleMouseDown(e, day)}
                  onMouseMove={(e) => handleMouseMove(e, day)}
                >
                  {/* Hour lines */}
                  {hours.map((hour) => (
                    <div
                      key={hour}
                      className='pointer-events-none relative h-[60px] border-b border-zinc-100 dark:border-zinc-800/50'
                    >
                      <div className='absolute top-[15px] right-0 left-0 border-t border-dotted border-zinc-100/30 dark:border-zinc-800/20' />
                      <div className='absolute top-[30px] right-0 left-0 border-t border-dashed border-zinc-100/60 dark:border-zinc-800/30' />
                      <div className='absolute top-[45px] right-0 left-0 border-t border-dotted border-zinc-100/30 dark:border-zinc-800/20' />
                    </div>
                  ))}

                  {/* Selection Overlay */}
                  {isDragDay && (
                    <div
                      className='pointer-events-none absolute right-0 left-0 z-10 border-2 border-indigo-600 bg-indigo-500/20 dark:border-indigo-400'
                      style={selectionStyle}
                    />
                  )}

                  {/* Events */}
                  {dayEvents.map((event) => {
                    const start = new Date(event.start * 1000);
                    const startMin = getHours(start) * 60 + getMinutes(start);
                    let duration = event.end
                      ? (event.end - event.start) / 60
                      : 60;
                    if (duration < 30) duration = 30;

                    const color = getEventColor(event.id);

                    return (
                      <div
                        key={event.id}
                        onClick={(e) => {
                          e.stopPropagation();
                          onEventClick(event);
                        }}
                        className={cn(
                          'absolute z-20 mx-1 cursor-pointer overflow-hidden rounded border border-white/20 p-1 text-xs shadow-sm hover:opacity-90',
                          color.bg,
                          color.text,
                          color.darkBg,
                          color.darkText
                        )}
                        style={{
                          top: `${startMin * PIXELS_PER_MINUTE}px`,
                          height: `${duration * PIXELS_PER_MINUTE}px`,
                          left: 0,
                          right: 0,
                        }}
                      >
                        <div className='font-semibold'>{event.title}</div>
                        <div>{format(start, 'HH:mm')}</div>
                      </div>
                    );
                  })}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
