import { describe, it, expect } from 'vitest';
import {
  canEditEvent,
  inviteCheckLabel,
  looksLikePubkey,
  memberLabel,
  resolveTargetGroup,
  sortGroups,
  sortMembers,
  toInvisibleEvents,
} from '../groups';
import { parseNostrEvent } from '../nostr-utils';
import type { GroupSummary, NostrEvent } from '../api';

const ME = 'a'.repeat(64);
const OTHER = 'b'.repeat(64);

function group(partial: Partial<GroupSummary>): GroupSummary {
  return {
    group_pk: 'g'.repeat(64),
    name: 'Team',
    personal: false,
    epoch: 0,
    members: [],
    is_admin: false,
    created_at_ms: 1,
    ...partial,
  };
}

function inner(identifier: string, pubkey = ME): NostrEvent {
  return {
    id: identifier.padEnd(64, '0'),
    pubkey,
    created_at: 1_700_000_000,
    kind: 31923,
    tags: [
      ['d', identifier],
      ['title', identifier],
      ['start', '1900000000'],
    ],
    content: '',
    is_private: false,
  };
}

describe('toInvisibleEvents', () => {
  it('flags events invisible and attaches their group', () => {
    const out = toInvisibleEvents({
      events: [inner('shared', OTHER), inner('mine')],
      deleted: [],
      event_groups: { shared: 'team-pk' },
    });
    expect(out[0]).toMatchObject({
      is_invisible: true,
      is_private: false,
      group_pk: 'team-pk',
      pubkey: OTHER,
    });
    expect(out[1].group_pk).toBeUndefined();
    expect(parseNostrEvent(out[0]).groupPk).toBe('team-pk');
    expect(parseNostrEvent(out[1])).not.toHaveProperty('groupPk');
  });

  it('accepts syncs from backends without event_groups', () => {
    const out = toInvisibleEvents({ events: [inner('x')], deleted: [] });
    expect(out[0].is_invisible).toBe(true);
  });
});

describe('sortGroups', () => {
  it('puts the personal calendar first, then by name', () => {
    const sorted = sortGroups([
      group({ group_pk: 'z', name: 'Zoo' }),
      group({ group_pk: 'p', name: 'Personal', personal: true }),
      group({ group_pk: 'a', name: 'Art' }),
    ]);
    expect(sorted.map((g) => g.group_pk)).toEqual(['p', 'a', 'z']);
  });

  it('does not mutate its input', () => {
    const input = [group({ name: 'B' }), group({ name: 'A' })];
    sortGroups(input);
    expect(input[0].name).toBe('B');
  });
});

describe('resolveTargetGroup', () => {
  const groups = [
    group({ group_pk: 'personal', personal: true }),
    group({ group_pk: 'team' }),
  ];

  it('keeps an existing entry in its group', () => {
    expect(resolveTargetGroup(groups, 'old-group', 'team')).toBe('old-group');
  });

  it('uses the chosen group when it still exists', () => {
    expect(resolveTargetGroup(groups, undefined, 'team')).toBe('team');
  });

  it('falls back to personal for unknown or no choice', () => {
    expect(resolveTargetGroup(groups, undefined, 'left-group')).toBe(
      'personal'
    );
    expect(resolveTargetGroup(groups)).toBe('personal');
    expect(resolveTargetGroup([])).toBeUndefined();
  });
});

describe('canEditEvent', () => {
  it('lets members edit any invisible event', () => {
    expect(
      canEditEvent({ id: '1', pubkey: OTHER, is_invisible: true }, ME)
    ).toBe(true);
  });

  it('keeps public events editable by their author only', () => {
    expect(canEditEvent({ id: '1', pubkey: OTHER }, ME)).toBe(false);
    expect(canEditEvent({ id: '1', pubkey: ME }, ME)).toBe(true);
  });

  it('treats unsaved events as editable and anonymous users as not', () => {
    expect(canEditEvent({ pubkey: OTHER }, null)).toBe(true);
    expect(
      canEditEvent({ id: '1', pubkey: ME, is_invisible: true }, null)
    ).toBe(false);
  });
});

describe('members', () => {
  it('orders admins, then me, then others', () => {
    const sorted = sortMembers(
      [
        { pubkey: 'c'.repeat(64), role: 'member' },
        { pubkey: ME, role: 'member' },
        { pubkey: OTHER, role: 'admin' },
      ],
      ME
    );
    expect(sorted.map((m) => m.pubkey)).toEqual([OTHER, ME, 'c'.repeat(64)]);
  });

  it('labels members by profile name with a fallback', () => {
    const profiles = { [OTHER]: { pubkey: OTHER, display_name: 'Bob' } };
    expect(memberLabel(OTHER, profiles, () => 'x')).toBe('Bob');
    expect(memberLabel(ME, profiles, (pk) => pk.slice(0, 4))).toBe('aaaa');
  });
});

describe('inviteCheckLabel', () => {
  it('offers to continue while wraps remain unscanned', () => {
    expect(inviteCheckLabel(null)).toBe('Check invites');
    expect(inviteCheckLabel({ remaining: 0 })).toBe('Check invites');
    expect(inviteCheckLabel({ remaining: 11 })).toBe('Check more (11 left)');
  });
});

describe('looksLikePubkey', () => {
  it('accepts hex and npub, rejects junk', () => {
    expect(looksLikePubkey(` ${ME} `)).toBe(true);
    expect(
      looksLikePubkey(
        'npub1sg6plzptd64u62a878hep2kev88swjh3tw00gjsfl8f237lmu63q0uf63m'
      )
    ).toBe(true);
    expect(looksLikePubkey('npub1short')).toBe(false);
    expect(looksLikePubkey('hello')).toBe(false);
  });
});
