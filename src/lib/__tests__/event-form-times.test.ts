import { describe, it, expect } from 'vitest';
import {
  buildCreateFormTimes,
  computeEventFormRange,
  EventFormTimeInput,
  isEventFormEndBeforeStart,
  moveEventFormStart,
  resolveCreateTimeZone,
} from '../event-form-times';

// Tapping Nov 20 in the month view in Europe/Berlin selects local midnight.
const BERLIN_NOV_20_MIDNIGHT = new Date('2026-11-19T23:00:00Z');

function timedInput(
  partial: Partial<EventFormTimeInput> = {}
): EventFormTimeInput {
  return {
    eventType: 'time',
    startDateStr: '2026-11-20',
    startTimeStr: '09:00',
    endDateStr: '2026-11-20',
    endTimeStr: '10:00',
    startTzid: 'Europe/Berlin',
    endTzid: '',
    useSeparateEndTzid: false,
    ...partial,
  };
}

const unix = (d: Date | undefined) => (d ? d.getTime() / 1000 : undefined);

describe('resolveCreateTimeZone', () => {
  it('prefers the configured user timezone', () => {
    expect(resolveCreateTimeZone('Asia/Tokyo')).toBe('Asia/Tokyo');
  });

  it('falls back to the device timezone', () => {
    expect(resolveCreateTimeZone(null)).toBe(
      Intl.DateTimeFormat().resolvedOptions().timeZone
    );
  });
});

describe('buildCreateFormTimes', () => {
  it('shows a Berlin month-view tap on the tapped day, not the UTC day before', () => {
    const times = buildCreateFormTimes(
      BERLIN_NOV_20_MIDNIGHT,
      BERLIN_NOV_20_MIDNIGHT,
      'Europe/Berlin'
    );
    expect(times).toEqual({
      eventType: 'time',
      startDateStr: '2026-11-20',
      startTimeStr: '00:00',
      endDateStr: '2026-11-20',
      endTimeStr: '00:00',
    });
  });

  it('uses the clicked time slot and a one hour default duration', () => {
    const times = buildCreateFormTimes(
      new Date('2026-11-20T13:30:00Z'),
      undefined,
      'Europe/Berlin'
    );
    expect(times).toMatchObject({
      eventType: 'time',
      startDateStr: '2026-11-20',
      startTimeStr: '14:30',
      endDateStr: '2026-11-20',
      endTimeStr: '15:30',
    });
  });

  it('turns a multi-day selection into an all-day event', () => {
    const times = buildCreateFormTimes(
      BERLIN_NOV_20_MIDNIGHT,
      new Date('2026-11-21T23:00:00Z'),
      'Europe/Berlin'
    );
    expect(times).toMatchObject({
      eventType: 'date',
      startDateStr: '2026-11-20',
      endDateStr: '2026-11-22',
    });
  });

  it('defaults to 09:00-10:00 on the selected day without a range', () => {
    const times = buildCreateFormTimes(
      BERLIN_NOV_20_MIDNIGHT,
      undefined,
      'Europe/Berlin'
    );
    expect(times).toEqual({
      eventType: 'time',
      startDateStr: '2026-11-20',
      startTimeStr: '09:00',
      endDateStr: '2026-11-20',
      endTimeStr: '10:00',
    });
  });
});

describe('inverted times regression (Berlin tap, end time set to 12:00)', () => {
  it('reproduces the published end < start when the form was shown in UTC', () => {
    const utcTimes = buildCreateFormTimes(
      BERLIN_NOV_20_MIDNIGHT,
      BERLIN_NOV_20_MIDNIGHT,
      'UTC'
    );
    const input = timedInput({
      ...utcTimes,
      endTimeStr: '12:00',
      startTzid: 'UTC',
    });
    const range = computeEventFormRange(input);
    expect(unix(range.start)).toBe(1795129200);
    expect(unix(range.end)).toBe(1795089600);
    // Validation now blocks publishing this.
    expect(isEventFormEndBeforeStart(input)).toBe(true);
  });

  it('produces a valid range with the user timezone default', () => {
    const times = buildCreateFormTimes(
      BERLIN_NOV_20_MIDNIGHT,
      BERLIN_NOV_20_MIDNIGHT,
      resolveCreateTimeZone('Europe/Berlin')
    );
    const input = timedInput({ ...times, endTimeStr: '12:00' });
    const range = computeEventFormRange(input);
    expect(unix(range.start)).toBe(1795129200);
    expect(unix(range.end)).toBe(1795129200 + 12 * 3600);
    expect(isEventFormEndBeforeStart(input)).toBe(false);
  });
});

describe('computeEventFormRange', () => {
  it('reads the end in the separate end timezone when enabled', () => {
    const range = computeEventFormRange(
      timedInput({
        endTimeStr: '10:00',
        endTzid: 'UTC',
        useSeparateEndTzid: true,
      })
    );
    expect(range.start.toISOString()).toBe('2026-11-20T08:00:00.000Z');
    expect(range.end?.toISOString()).toBe('2026-11-20T10:00:00.000Z');
  });

  it('uses UTC midnight for all-day dates', () => {
    const range = computeEventFormRange(
      timedInput({
        eventType: 'date',
        startDateStr: '2026-11-20',
        endDateStr: '2026-11-22',
      })
    );
    expect(range.start.toISOString()).toBe('2026-11-20T00:00:00.000Z');
    expect(range.end?.toISOString()).toBe('2026-11-22T00:00:00.000Z');
  });
});

describe('isEventFormEndBeforeStart', () => {
  it('flags an end time before the start time', () => {
    expect(
      isEventFormEndBeforeStart(
        timedInput({ startTimeStr: '15:00', endTimeStr: '14:00' })
      )
    ).toBe(true);
  });

  it('allows a zero-length event and a missing end', () => {
    expect(
      isEventFormEndBeforeStart(
        timedInput({ startTimeStr: '15:00', endTimeStr: '15:00' })
      )
    ).toBe(false);
    expect(isEventFormEndBeforeStart(timedInput({ endDateStr: '' }))).toBe(
      false
    );
  });

  it('flags an all-day end date before the start date', () => {
    expect(
      isEventFormEndBeforeStart(
        timedInput({
          eventType: 'date',
          startDateStr: '2026-11-20',
          endDateStr: '2026-11-19',
        })
      )
    ).toBe(true);
  });

  it('ignores incomplete input while typing', () => {
    expect(isEventFormEndBeforeStart(timedInput({ startDateStr: '' }))).toBe(
      false
    );
  });
});

describe('moveEventFormStart', () => {
  it('moves the end along, keeping the duration, when start passes it', () => {
    const next = moveEventFormStart(timedInput(), { startTimeStr: '11:30' });
    expect(next).toEqual({
      startDateStr: '2026-11-20',
      startTimeStr: '11:30',
      endDateStr: '2026-11-20',
      endTimeStr: '12:30',
    });
  });

  it('rolls the end into the next day when needed', () => {
    const next = moveEventFormStart(timedInput(), { startTimeStr: '23:30' });
    expect(next).toMatchObject({
      endDateStr: '2026-11-21',
      endTimeStr: '00:30',
    });
  });

  it('moves the end when the start date moves past it', () => {
    const next = moveEventFormStart(timedInput(), {
      startDateStr: '2026-11-25',
    });
    expect(next).toMatchObject({
      startDateStr: '2026-11-25',
      endDateStr: '2026-11-25',
      endTimeStr: '10:00',
    });
  });

  it('leaves the end alone when start stays before it', () => {
    const next = moveEventFormStart(timedInput(), { startTimeStr: '08:00' });
    expect(next).toMatchObject({
      endDateStr: '2026-11-20',
      endTimeStr: '10:00',
    });
  });

  it('keeps the multi-day length of all-day events', () => {
    const next = moveEventFormStart(
      timedInput({
        eventType: 'date',
        startDateStr: '2026-11-20',
        endDateStr: '2026-11-22',
      }),
      { startDateStr: '2026-11-28' }
    );
    expect(next).toMatchObject({
      startDateStr: '2026-11-28',
      endDateStr: '2026-11-30',
    });
  });

  it('does not touch the end for incomplete start input', () => {
    const next = moveEventFormStart(timedInput(), { startTimeStr: '' });
    expect(next).toMatchObject({
      endDateStr: '2026-11-20',
      endTimeStr: '10:00',
    });
  });
});
