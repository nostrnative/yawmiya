import { describe, it, expect } from 'vitest';
import {
  isPlaceholderOfDecrypted,
  parseCalendar,
  parseNostrEvent,
  parseRSVP,
  redactPrivateEvent,
} from '../nostr-utils';
import type { NostrEvent } from '../api';

const PK = 'f'.repeat(64);

function event(partial: Partial<NostrEvent>): NostrEvent {
  return {
    id: '1'.repeat(64),
    pubkey: PK,
    created_at: 1_700_000_000,
    kind: 31923,
    tags: [],
    content: '',
    is_private: false,
    ...partial,
  };
}

describe('isPlaceholderOfDecrypted', () => {
  const decrypted = parseNostrEvent(
    event({ is_private: true, tags: [['title', 'Test']] })
  );
  const placeholder = parseNostrEvent(event({ is_private: true, tags: [] }));

  it('flags a placeholder of the same, already decrypted event', () => {
    expect(placeholder.needsDecryption).toBe(true);
    expect(decrypted.needsDecryption).toBe(false);
    expect(isPlaceholderOfDecrypted(placeholder, decrypted)).toBe(true);
  });

  it('lets other versions and decrypted copies through', () => {
    const newer = parseNostrEvent(
      event({ id: '2'.repeat(64), is_private: true, tags: [] })
    );
    expect(isPlaceholderOfDecrypted(newer, decrypted)).toBe(false);
    expect(isPlaceholderOfDecrypted(decrypted, placeholder)).toBe(false);
    expect(isPlaceholderOfDecrypted(placeholder, placeholder)).toBe(false);
    expect(isPlaceholderOfDecrypted(placeholder, undefined)).toBe(false);
  });
});

describe('parseNostrEvent', () => {
  it('parses a timed public event with its tags', () => {
    const parsed = parseNostrEvent(
      event({
        content: 'Bring snacks',
        tags: [
          ['d', 'team-sync'],
          ['title', 'Team sync'],
          ['start', '1900000000'],
          ['end', '1900003600'],
          ['location', 'Room 4'],
          ['color', '#ff0000'],
          ['p', 'b'.repeat(64)],
          ['a', `31924:${PK}:work`],
          ['reminder', '15'],
        ],
      })
    );
    expect(parsed.title).toBe('Team sync');
    expect(parsed.identifier).toBe('team-sync');
    expect(parsed.start).toBe(1_900_000_000);
    expect(parsed.end).toBe(1_900_003_600);
    expect(parsed.location).toBe('Room 4');
    expect(parsed.description).toBe('Bring snacks');
    expect(parsed.color).toBe('#ff0000');
    expect(parsed.invitees).toContain('b'.repeat(64));
    expect(parsed.calendarIds).toContain('work');
    expect(parsed.isAllDay).toBe(false);
    expect(parsed.isPrivate).toBe(false);
    expect(parsed.needsDecryption).toBe(false);
    expect(parsed.pubkey).toBe(PK);
  });

  it('treats kind 31922 date strings as all-day events', () => {
    const parsed = parseNostrEvent(
      event({
        kind: 31922,
        tags: [
          ['d', 'holiday'],
          ['title', 'Holiday'],
          ['start', '2026-03-10'],
          ['end', '2026-03-11'],
        ],
      })
    );
    expect(parsed.isAllDay).toBe(true);
    expect(parsed.title).toBe('Holiday');
    const startDate = new Date(parsed.start * 1000);
    expect(startDate.getFullYear()).toBe(2026);
    expect(startDate.getMonth()).toBe(2);
    expect(startDate.getDate()).toBe(10);
  });

  it('clamps an end before the start to the start (inverted times)', () => {
    // Real event published by Yawmiya: start 2026-11-19T23:00Z,
    // end 2026-11-19T12:00Z, both tagged UTC.
    const parsed = parseNostrEvent(
      event({
        tags: [
          ['d', 'inverted'],
          ['title', 'Inverted'],
          ['start', '1795129200'],
          ['end', '1795089600'],
          ['start_tzid', 'UTC'],
          ['end_tzid', 'UTC'],
        ],
      })
    );
    expect(parsed.start).toBe(1795129200);
    expect(parsed.end).toBe(1795129200);
    expect(parsed.isAllDay).toBe(false);
  });

  it('clamps an all-day end date before the start date', () => {
    const parsed = parseNostrEvent(
      event({
        kind: 31922,
        tags: [
          ['d', 'inverted-day'],
          ['start', '2026-03-10'],
          ['end', '2026-03-08'],
        ],
      })
    );
    expect(parsed.end).toBe(parsed.start);
  });

  it('keeps a missing end undefined and a valid end unchanged', () => {
    const noEnd = parseNostrEvent(event({ tags: [['start', '1795129200']] }));
    expect(noEnd.end).toBeUndefined();

    const valid = parseNostrEvent(
      event({
        tags: [
          ['start', '1795129200'],
          ['end', '1795132800'],
        ],
      })
    );
    expect(valid.end).toBe(1795132800);
  });

  it('uses placeholders for private events that have no readable title', () => {
    const parsed = parseNostrEvent(
      event({
        is_private: true,
        content: 'ciphertext',
        tags: [
          ['d', 'secret'],
          ['private', 'true'],
          ['start', '1900000000'],
        ],
      })
    );
    expect(parsed.title).toBe('Private Event');
    expect(parsed.description).toBe('');
    expect(parsed.needsDecryption).toBe(true);
    expect(parsed.isPrivate).toBe(true);
  });

  it('keeps encrypted content out of the description until decrypted', () => {
    const parsed = parseNostrEvent(
      event({
        is_private: true,
        content: 'ciphertext',
        tags: [
          ['d', 'secret'],
          ['title', 'AmVuY3J5cHRlZA=='],
          ['start', '1900000000'],
        ],
      })
    );
    expect(parsed.isPrivate).toBe(true);
    expect(parsed.description).not.toBe('ciphertext');
  });

  it('prefers decrypted private tags over encrypted public ones', () => {
    const parsed = parseNostrEvent(
      event({
        is_private: true,
        tags: [
          ['d', 'secret'],
          ['title', 'AmVuY3J5cHRlZA=='],
          ['start', '1900000000'],
        ],
        private_tags: [
          ['title', 'Dentist'],
          ['location', 'Downtown'],
        ],
      })
    );
    expect(parsed.title).toBe('Dentist');
    expect(parsed.location).toBe('Downtown');
    expect(parsed.needsDecryption).toBe(false);
  });
});

describe('parseCalendar', () => {
  it('falls back to identifier and content', () => {
    const cal = parseCalendar(
      event({
        kind: 31924,
        content: 'from content',
        tags: [
          ['d', 'work'],
          ['a', `31923:${PK}:x`],
        ],
      })
    );
    expect(cal.name).toBe('work');
    expect(cal.description).toBe('from content');
    expect(cal.eventCoordinates).toEqual([`31923:${PK}:x`]);
  });
});

describe('parseRSVP', () => {
  it('parses a valid RSVP', () => {
    const rsvp = parseRSVP(
      event({
        kind: 31925,
        content: 'see you there',
        tags: [
          ['a', `31923:${PK}:team-sync`],
          ['status', 'accepted'],
          ['fb', 'busy'],
        ],
      })
    );
    expect(rsvp).not.toBeNull();
    expect(rsvp!.status).toBe('accepted');
    expect(rsvp!.eventId).toBe(`31923:${PK}:team-sync`);
    expect(rsvp!.fb).toBe('busy');
    expect(rsvp!.content).toBe('see you there');
  });

  it('rejects wrong kinds, unknown statuses and missing targets', () => {
    expect(parseRSVP(event({ kind: 1 }))).toBeNull();
    expect(
      parseRSVP(
        event({
          kind: 31925,
          tags: [
            ['a', 'x'],
            ['status', 'maybe'],
          ],
        })
      )
    ).toBeNull();
    expect(
      parseRSVP(event({ kind: 31925, tags: [['status', 'accepted']] }))
    ).toBeNull();
  });
});

describe('redactPrivateEvent', () => {
  it('removes decrypted plaintext from private events', () => {
    const parsed = parseNostrEvent(
      event({
        is_private: true,
        content: 'Bring card',
        tags: [
          ['d', 'secret'],
          ['private', 'true'],
          ['start', '1900000000'],
          ['title', 'Dentist'],
          ['location', 'Main St'],
        ],
        private_tags: [['title', 'Dentist']],
      })
    );
    const redacted = redactPrivateEvent(parsed);
    expect(redacted.title).toBe('Private Event');
    expect(redacted.description).toBe('');
    expect(redacted.location).toBe('');
    expect(redacted.needsDecryption).toBe(true);
    expect(JSON.stringify(redacted)).not.toMatch(/Dentist|Main St|Bring card/);
    expect(redacted.start).toBe(parsed.start);
    expect(redacted.identifier).toBe('secret');
  });

  it('leaves public events untouched', () => {
    const parsed = parseNostrEvent(
      event({
        tags: [
          ['d', 'p'],
          ['title', 'Open'],
        ],
      })
    );
    expect(redactPrivateEvent(parsed)).toBe(parsed);
  });
});
