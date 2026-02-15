import {
  startOfMonth,
  endOfMonth,
  startOfYear,
  endOfYear,
  startOfWeek,
  endOfWeek,
  startOfDay,
  endOfDay,
  format,
  eachDayOfInterval,
} from 'date-fns';

export interface FetchParams {
  rangeStart: number;
  rangeEnd: number;
  keyRange: string;
  viewGroup: string;
  isoDates: string[];
  dTags: string[];
}

function buildTagsForInterval(start: Date, end: Date) {
  const days = eachDayOfInterval({ start, end });
  return {
    isoDates: days.map((d) => format(d, 'yyyy-MM-dd')),
    dTags: days.map((d) =>
      Math.floor(
        Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), 10, 0, 0) /
          86400000
      ).toString()
    ),
  };
}

/**
 * Generates params for a full-year base fetch.
 * This is run once on load and cached for a long time.
 */
export function getYearBaseFetchParams(currentDate: Date): FetchParams {
  const startInterval = startOfYear(currentDate);
  const endInterval = endOfYear(currentDate);
  const year = currentDate.getFullYear();

  const { isoDates, dTags } = buildTagsForInterval(startInterval, endInterval);

  return {
    rangeStart: Math.floor(startInterval.getTime() / 1000),
    rangeEnd: Math.floor(endInterval.getTime() / 1000),
    keyRange: `year-${year}`,
    viewGroup: 'year-base',
    isoDates,
    dTags,
  };
}

/**
 * Generates params for a single month fetch.
 * Used when navigating to a specific month for fresh data.
 */
export function getMonthFetchParams(currentDate: Date): FetchParams {
  const monthStart = startOfMonth(currentDate);
  const monthEnd = endOfMonth(currentDate);
  const year = monthStart.getFullYear();
  const month = monthStart.getMonth() + 1;

  const { isoDates, dTags } = buildTagsForInterval(monthStart, monthEnd);

  return {
    rangeStart: Math.floor(monthStart.getTime() / 1000),
    rangeEnd: Math.floor(monthEnd.getTime() / 1000),
    keyRange: `month-${year}-${month}`,
    viewGroup: 'month',
    isoDates,
    dTags,
  };
}

/**
 * Generates params for a single week fetch.
 * Used when in week view to fetch events for the visible week.
 */
export function getWeekFetchParams(
  currentDate: Date,
  weekStartsOn: 0 | 1 | 5 | 6 = 0
): FetchParams {
  const weekStart = startOfWeek(currentDate, { weekStartsOn });
  const weekEnd = endOfWeek(currentDate, { weekStartsOn });
  const { isoDates, dTags } = buildTagsForInterval(weekStart, weekEnd);

  return {
    rangeStart: Math.floor(weekStart.getTime() / 1000),
    rangeEnd: Math.floor(weekEnd.getTime() / 1000),
    keyRange: `week-${format(weekStart, 'yyyy-MM-dd')}`,
    viewGroup: 'week',
    isoDates,
    dTags,
  };
}

/**
 * Generates params for a single day fetch.
 * Used when in day view to fetch events for the visible day.
 */
export function getDayFetchParams(currentDate: Date): FetchParams {
  const dayStart = startOfDay(currentDate);
  const dayEnd = endOfDay(currentDate);
  const { isoDates, dTags } = buildTagsForInterval(dayStart, dayEnd);

  return {
    rangeStart: Math.floor(dayStart.getTime() / 1000),
    rangeEnd: Math.floor(dayEnd.getTime() / 1000),
    keyRange: `day-${format(dayStart, 'yyyy-MM-dd')}`,
    viewGroup: 'day',
    isoDates,
    dTags,
  };
}

/**
 * Returns the appropriate fetch params based on the current view.
 */
export function getViewFetchParams(
  currentDate: Date,
  view: 'year' | 'month' | 'week' | 'day',
  weekStartsOn: 0 | 1 | 5 | 6 = 0
): FetchParams {
  switch (view) {
    case 'year':
      return getYearBaseFetchParams(currentDate);
    case 'month':
      return getMonthFetchParams(currentDate);
    case 'week':
      return getWeekFetchParams(currentDate, weekStartsOn);
    case 'day':
      return getDayFetchParams(currentDate);
  }
}
