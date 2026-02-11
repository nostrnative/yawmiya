import {
  startOfMonth,
  endOfMonth,
  startOfYear,
  endOfYear,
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
    dTags: days.map((d) => Math.floor(d.getTime() / 86400000).toString()),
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
