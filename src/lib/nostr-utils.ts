import { NostrEvent } from './api';

export interface ParsedEvent {
  id: string;
  title: string;
  description: string;
  start: number;
  end?: number;
  location?: string;
  isAllDay: boolean;
  identifier: string;
  reminderMinutes?: number;
  createdAt: number;
  kind: number;
}

export function parseNostrEvent(event: NostrEvent): ParsedEvent {
  let title = '';
  let start = 0;
  let end: number | undefined;
  let location = '';
  let identifier = '';
  let reminderMinutes: number | undefined;

  for (const tag of event.tags) {
    const [tagName, value] = tag;
    if (tagName === 'title') title = value;
    if (tagName === 'start') start = parseInt(value);
    if (tagName === 'end') end = parseInt(value);
    if (tagName === 'location') location = value;
    if (tagName === 'd') identifier = value;
    if (tagName === 'reminder') reminderMinutes = parseInt(value);
  }

  return {
    id: event.id,
    title,
    description: event.content,
    start,
    end,
    location,
    isAllDay:
      event.kind === 31922 ||
      (!!end && end - start >= 86400 && isMidnight(start)),
    identifier,
    reminderMinutes,
    createdAt: event.created_at,
    kind: event.kind,
  };
}

function isMidnight(timestamp: number): boolean {
  const date = new Date(timestamp * 1000);
  return date.getHours() === 0 && date.getMinutes() === 0;
}
