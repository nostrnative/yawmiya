import { addDays, format } from 'date-fns';
import { formatInTimeZone, fromZonedTime } from 'date-fns-tz';

export type EventFormType = 'time' | 'date';

/** Date/time strings as shown in the create/edit event form inputs. */
export interface EventFormTimes {
  eventType: EventFormType;
  startDateStr: string; // yyyy-MM-dd
  startTimeStr: string; // HH:mm
  endDateStr: string; // yyyy-MM-dd
  endTimeStr: string; // HH:mm
}

export interface EventFormTimeInput extends EventFormTimes {
  startTzid: string;
  endTzid: string;
  useSeparateEndTzid: boolean;
}

export interface EventFormRange {
  start: Date;
  end?: Date;
}

const DEFAULT_START_TIME = '09:00';
const DEFAULT_END_TIME = '10:00';

/** Timezone a newly created event is shown and published in. */
export function resolveCreateTimeZone(userTimezone: string | null): string {
  return (
    userTimezone || Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
  );
}

/**
 * Initial form strings for a new event from the tapped/selected range,
 * rendered in `timeZone` so the form shows the day the user picked.
 */
export function buildCreateFormTimes(
  selectedDate: Date,
  initialEndDate: Date | undefined,
  timeZone: string
): EventFormTimes {
  const dateIn = (d: Date) => formatInTimeZone(d, timeZone, 'yyyy-MM-dd');
  const timeIn = (d: Date) => formatInTimeZone(d, timeZone, 'HH:mm');
  const startDateStr = dateIn(selectedDate);

  if (timeIn(selectedDate) !== '00:00') {
    // Clicked a specific time slot — use that time
    const endDate =
      initialEndDate || new Date(selectedDate.getTime() + 60 * 60 * 1000);
    return {
      eventType: 'time',
      startDateStr,
      startTimeStr: timeIn(selectedDate),
      endDateStr: dateIn(endDate),
      endTimeStr: timeIn(endDate),
    };
  }

  if (initialEndDate && dateIn(initialEndDate) !== startDateStr) {
    // Multi-day drag selection — all day event
    return {
      eventType: 'date',
      startDateStr,
      startTimeStr: DEFAULT_START_TIME,
      endDateStr: dateIn(initialEndDate),
      endTimeStr: DEFAULT_END_TIME,
    };
  }

  if (initialEndDate) {
    // Single-day selection starting at 00:00
    return {
      eventType: 'time',
      startDateStr,
      startTimeStr: timeIn(selectedDate),
      endDateStr: dateIn(initialEndDate),
      endTimeStr: timeIn(initialEndDate),
    };
  }

  return {
    eventType: 'time',
    startDateStr,
    startTimeStr: DEFAULT_START_TIME,
    endDateStr: startDateStr,
    endTimeStr: DEFAULT_END_TIME,
  };
}

function endTimeZone(input: EventFormTimeInput): string {
  return (
    (input.useSeparateEndTzid ? input.endTzid : input.startTzid) ||
    input.startTzid ||
    'UTC'
  );
}

/**
 * Instants the form strings describe. All-day dates use UTC midnight;
 * timed values are read in the start/end timezone (UTC when unset).
 */
export function computeEventFormRange(
  input: EventFormTimeInput
): EventFormRange {
  let start: Date;
  if (input.eventType === 'date') {
    start = new Date(`${input.startDateStr}T00:00:00Z`);
  } else {
    start = fromZonedTime(
      `${input.startDateStr}T${input.startTimeStr || DEFAULT_START_TIME}`,
      input.startTzid || 'UTC'
    );
  }

  let end: Date | undefined;
  if (input.endDateStr) {
    if (input.eventType === 'date') {
      end = new Date(`${input.endDateStr}T00:00:00Z`);
    } else {
      end = fromZonedTime(
        `${input.endDateStr}T${input.endTimeStr || DEFAULT_END_TIME}`,
        endTimeZone(input)
      );
    }
  }

  return { start, end };
}

/** True when the form's end lies before its start (cannot be published). */
export function isEventFormEndBeforeStart(input: EventFormTimeInput): boolean {
  const { start, end } = computeEventFormRange(input);
  if (!end || isNaN(start.getTime()) || isNaN(end.getTime())) return false;
  return end.getTime() < start.getTime();
}

/**
 * Applies a new start date/time. When the new start passes the current end,
 * the end is moved along so the previous duration is kept.
 */
export function moveEventFormStart(
  input: EventFormTimeInput,
  nextStart: Partial<Pick<EventFormTimes, 'startDateStr' | 'startTimeStr'>>
): Pick<
  EventFormTimes,
  'startDateStr' | 'startTimeStr' | 'endDateStr' | 'endTimeStr'
> {
  const next = { ...input, ...nextStart };
  const unchangedEnd = {
    startDateStr: next.startDateStr,
    startTimeStr: next.startTimeStr,
    endDateStr: next.endDateStr,
    endTimeStr: next.endTimeStr,
  };

  const prevRange = computeEventFormRange(input);
  const nextRange = computeEventFormRange(next);
  const { end } = nextRange;
  if (
    !end ||
    isNaN(end.getTime()) ||
    isNaN(nextRange.start.getTime()) ||
    nextRange.start.getTime() <= end.getTime()
  ) {
    return unchangedEnd;
  }

  const prevDurationMs =
    prevRange.end &&
    !isNaN(prevRange.start.getTime()) &&
    !isNaN(prevRange.end.getTime())
      ? Math.max(prevRange.end.getTime() - prevRange.start.getTime(), 0)
      : 0;

  if (next.eventType === 'date') {
    const days = Math.round(prevDurationMs / 86_400_000);
    const newEnd = addDays(new Date(`${next.startDateStr}T00:00:00`), days);
    return { ...unchangedEnd, endDateStr: format(newEnd, 'yyyy-MM-dd') };
  }

  const newEnd = new Date(nextRange.start.getTime() + prevDurationMs);
  const tz = endTimeZone(next);
  return {
    ...unchangedEnd,
    endDateStr: formatInTimeZone(newEnd, tz, 'yyyy-MM-dd'),
    endTimeStr: formatInTimeZone(newEnd, tz, 'HH:mm'),
  };
}
