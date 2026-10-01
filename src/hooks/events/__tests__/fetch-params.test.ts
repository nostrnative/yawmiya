import { describe, it, expect } from 'vitest';
import {
  getDayFetchParams,
  getMonthFetchParams,
  getViewFetchParams,
  getWeekFetchParams,
  getYearBaseFetchParams,
} from '../fetch-params';

const MARCH_15 = new Date(2026, 2, 15, 12, 30);

describe('fetch params', () => {
  it('covers the whole month with one iso date and d-tag per day', () => {
    const p = getMonthFetchParams(MARCH_15);
    expect(p.keyRange).toBe('month-2026-3');
    expect(p.viewGroup).toBe('month');
    expect(p.isoDates).toHaveLength(31);
    expect(p.isoDates[0]).toBe('2026-03-01');
    expect(p.isoDates[30]).toBe('2026-03-31');
    expect(p.dTags).toHaveLength(31);
    expect(new Set(p.dTags).size).toBe(31);
    expect(p.rangeStart).toBe(
      Math.floor(new Date(2026, 2, 1).getTime() / 1000)
    );
    expect(p.rangeEnd).toBeGreaterThan(p.rangeStart);
  });

  it('respects the configured first day of the week', () => {
    const monday = getWeekFetchParams(MARCH_15, 1);
    expect(monday.isoDates[0]).toBe('2026-03-09');
    expect(monday.isoDates).toHaveLength(7);
    expect(monday.keyRange).toBe('week-2026-03-09');
    const sunday = getWeekFetchParams(MARCH_15, 0);
    expect(sunday.isoDates[0]).toBe('2026-03-15');
  });

  it('builds single-day and full-year params', () => {
    const day = getDayFetchParams(MARCH_15);
    expect(day.isoDates).toEqual(['2026-03-15']);
    expect(day.dTags).toHaveLength(1);
    const year = getYearBaseFetchParams(MARCH_15);
    expect(year.keyRange).toBe('year-2026');
    expect(year.isoDates).toHaveLength(365);
  });

  it('dispatches on the view type', () => {
    expect(getViewFetchParams(MARCH_15, 'month', 1).viewGroup).toBe('month');
    expect(getViewFetchParams(MARCH_15, 'week', 1).viewGroup).toBe('week');
    expect(getViewFetchParams(MARCH_15, 'day', 1).viewGroup).toBe('day');
    expect(getViewFetchParams(MARCH_15, 'year', 1).viewGroup).toBe('year-base');
  });

  it('d-tags are stable day numbers independent of local time', () => {
    const a = getDayFetchParams(new Date(2026, 2, 15, 0, 1));
    const b = getDayFetchParams(new Date(2026, 2, 15, 23, 59));
    expect(a.dTags).toEqual(b.dTags);
  });
});
