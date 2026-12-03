#!/usr/bin/env node
// Build an unsigned kind 31922/31923 template exactly as the calendar app's
// publish_batch_calendar_events_core does (same tags, order and formats).
// Reads one JSON object of app fields on stdin, prints {kind, content, tags}.
// Sign it with any NIP-01 signer, e.g.:
//
//   echo "$FIELDS" | node build-event.mjs | nak event --sec "$SEC" "$RELAY"
//
// Fields (camelCase, as in parse-events.mjs output):
//   title*, description, location, isAllDay,
//   start* (unix s, timed) | startDate* (YYYY-MM-DD, all-day),
//   end (unix s) | endDate (YYYY-MM-DD, INCLUSIVE last day; defaults to startDate),
//   startTzid (default "UTC" for timed), endTzid (default startTzid),
//   identifier (keep it to update; new random UUID otherwise),
//   reminderMinutes, color, invitees[] (hex), calendarId + pubkey (author hex),
//   parent, freq, until, isPrivate.
// For isPrivate, title/description/location must ALREADY be NIP-44
// ciphertext to the author's own pubkey; invitees are dropped (the app never
// p-tags private events). Empty plaintext is encrypted as " "; an empty
// location stays "".

import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
const FREQS = new Set(['daily', 'weekly', 'monthly', 'yearly']);

function fail(message) {
  process.stderr.write(`build-event: ${message}\n`);
  process.exit(1);
}

const f = JSON.parse(readFileSync(0, 'utf8'));
if (typeof f.title !== 'string' || f.title === '') fail('title is required');

const isAllDay = !!f.isAllDay;
const tags = [['d', f.identifier || randomUUID()]];

if (isAllDay) {
  if (!DATE_ONLY.test(f.startDate ?? ''))
    fail('all-day needs startDate YYYY-MM-DD');
  const endDate = f.endDate ?? f.startDate;
  if (!DATE_ONLY.test(endDate)) fail('endDate must be YYYY-MM-DD');
  if (endDate < f.startDate) fail('endDate is before startDate');
  tags.push(['start', f.startDate]);
  pushTitle();
  tags.push(['end', endDate]);
} else {
  if (!Number.isInteger(f.start))
    fail('timed event needs integer start (unix seconds)');
  if (f.end !== undefined && (!Number.isInteger(f.end) || f.end < f.start)) {
    fail('end must be an integer >= start');
  }
  const startDay = Math.floor(f.start / 86400);
  tags.push(['start', String(f.start)], ['D', String(startDay)]);
  if (f.end !== undefined) {
    const endDay = Math.floor(f.end / 86400);
    if (endDay !== startDay) tags.push(['D', String(endDay)]);
  }
  pushTitle();
  if (f.end !== undefined) tags.push(['end', String(f.end)]);
}

tags.push(['location', f.location ?? '']);
if (Number.isInteger(f.reminderMinutes) && f.reminderMinutes > 0) {
  tags.push(['reminder', String(f.reminderMinutes)]);
}
if (f.color) tags.push(['color', f.color]);
if (!f.isPrivate) {
  for (const pk of f.invitees ?? []) {
    if (!/^[0-9a-f]{64}$/.test(pk)) fail(`invitee must be 64-char hex: ${pk}`);
    tags.push(['p', pk]);
  }
}
if (f.parent) tags.push(['parent', f.parent]);
if (f.freq) {
  if (!FREQS.has(f.freq)) fail(`freq must be one of ${[...FREQS].join(', ')}`);
  tags.push(['freq', f.freq]);
}
if (f.until !== undefined) tags.push(['until', String(f.until)]);
if (!isAllDay) {
  const startTzid = f.startTzid || 'UTC';
  tags.push(['start_tzid', startTzid], ['end_tzid', f.endTzid || startTzid]);
}
if (f.calendarId) {
  if (!/^[0-9a-f]{64}$/.test(f.pubkey ?? ''))
    fail('calendarId needs pubkey (author hex)');
  tags.push(['a', `31924:${f.pubkey}:${f.calendarId}`]);
}

process.stdout.write(
  JSON.stringify({
    kind: isAllDay ? 31922 : 31923,
    content: f.description ?? '',
    tags,
  }) + '\n'
);

function pushTitle() {
  if (f.isPrivate) tags.push(['private', 'true']);
  tags.push(['title', f.title]);
}
