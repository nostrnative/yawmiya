import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  applyDecrypted,
  buildDecryptRequest,
  clearDecryptCache,
  DECRYPT_BATCH_SIZE,
  decryptInBatches,
  decryptVisibleFirst,
  decryptWithCache,
  FAILED_RETRY_MS,
  type DecryptRequest,
} from '../decrypt-private';
import type { NostrEvent } from '@/lib/api';

const ME = 'a'.repeat(64);
const OTHER = 'b'.repeat(64);

function req(id: string): DecryptRequest {
  return { id, pubkey: ME, encrypted_title: `enc-${id}` };
}

function okDecrypt() {
  return vi.fn(async (rs: DecryptRequest[]) =>
    rs.map((r) => ({ id: r.id, title: `plain-${r.id}` }))
  );
}

describe('decryptWithCache', () => {
  beforeEach(() => clearDecryptCache());

  it('asks the signer once per event across refetches', async () => {
    const decrypt = okDecrypt();
    const first = await decryptWithCache(ME, [req('1'), req('2')], decrypt);
    const second = await decryptWithCache(ME, [req('1'), req('2')], decrypt);
    expect(first.get('1')?.title).toBe('plain-1');
    expect(second.get('2')?.title).toBe('plain-2');
    expect(decrypt).toHaveBeenCalledTimes(1);
  });

  it('only sends events that are not cached yet', async () => {
    const decrypt = okDecrypt();
    await decryptWithCache(ME, [req('1')], decrypt);
    await decryptWithCache(ME, [req('1'), req('3')], decrypt);
    expect(decrypt).toHaveBeenCalledTimes(2);
    expect(decrypt.mock.calls[1][0].map((r) => r.id)).toEqual(['3']);
  });

  it('dedupes concurrent requests for the same event', async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => (release = r));
    const decrypt = vi.fn(async (rs: DecryptRequest[]) => {
      await gate;
      return rs.map((r) => ({ id: r.id, title: 't' }));
    });
    const a = decryptWithCache(ME, [req('1')], decrypt);
    const b = decryptWithCache(ME, [req('1')], decrypt);
    release();
    const [ra, rb] = await Promise.all([a, b]);
    expect(decrypt).toHaveBeenCalledTimes(1);
    expect(ra.get('1')?.title).toBe('t');
    expect(rb.get('1')?.title).toBe('t');
  });

  it('keeps caches separate per account', async () => {
    const decrypt = okDecrypt();
    await decryptWithCache(ME, [req('1')], decrypt);
    const other = await decryptWithCache(OTHER, [req('1')], decrypt);
    expect(decrypt).toHaveBeenCalledTimes(2);
    expect(other.get('1')?.title).toBe('plain-1');
  });

  it('does not cache when the signer is unavailable, so it retries later', async () => {
    const failing = vi.fn(async () => {
      throw new Error('timeout');
    });
    await expect(decryptWithCache(ME, [req('1')], failing)).rejects.toThrow(
      'timeout'
    );
    const decrypt = okDecrypt();
    const res = await decryptWithCache(ME, [req('1')], decrypt);
    expect(res.get('1')?.title).toBe('plain-1');
  });

  it('backs off on events it cannot decrypt, then retries', async () => {
    const empty = vi.fn(async (rs: DecryptRequest[]) =>
      rs.map((r) => ({ id: r.id }))
    );
    const t0 = 1_000_000;
    expect((await decryptWithCache(ME, [req('x')], empty, t0)).size).toBe(0);
    await decryptWithCache(ME, [req('x')], empty, t0 + 1000);
    expect(empty).toHaveBeenCalledTimes(1);
    await decryptWithCache(ME, [req('x')], empty, t0 + FAILED_RETRY_MS + 1);
    expect(empty).toHaveBeenCalledTimes(2);
  });

  it('warns when the signer returns no plaintext for an event', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const empty = vi.fn(async (rs: DecryptRequest[]) =>
      rs.map((r) => ({ id: r.id }))
    );
    await decryptWithCache(ME, [req('x')], empty);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0][0])).toContain('x');
    warn.mockRestore();
  });

  it('forgets plaintext for a removed account', async () => {
    const decrypt = okDecrypt();
    await decryptWithCache(ME, [req('1')], decrypt);
    await decryptWithCache(OTHER, [req('1')], decrypt);
    clearDecryptCache(ME);
    await decryptWithCache(ME, [req('1')], decrypt);
    await decryptWithCache(OTHER, [req('1')], decrypt);
    expect(decrypt).toHaveBeenCalledTimes(3);
  });
});

describe('applyDecrypted / buildDecryptRequest', () => {
  const ev: NostrEvent = {
    id: 'e1',
    pubkey: ME,
    created_at: 1,
    kind: 31923,
    tags: [
      ['d', 'x'],
      ['title', 'ENC_T'],
      ['location', 'ENC_L'],
    ],
    content: 'ENC_C',
    is_private: true,
  };

  it('builds requests from the encrypted fields', () => {
    expect(buildDecryptRequest(ev)).toEqual({
      id: 'e1',
      pubkey: ME,
      encrypted_title: 'ENC_T',
      encrypted_content: 'ENC_C',
      encrypted_location: 'ENC_L',
    });
  });

  it('returns new objects with plaintext and leaves the input untouched', () => {
    const map = new Map([
      [
        'e1',
        {
          id: 'e1',
          title: 'Dentist',
          description: 'Bring card',
          location: 'Main St',
        },
      ],
    ]);
    const [out] = applyDecrypted([ev], map);
    expect(out).not.toBe(ev);
    expect(out.tags).toContainEqual(['title', 'Dentist']);
    expect(out.tags).toContainEqual(['location', 'Main St']);
    expect(out.tags.filter((t) => t[0] === 'title')).toHaveLength(1);
    expect(out.content).toBe('Bring card');
    expect(ev.tags).toContainEqual(['title', 'ENC_T']);
    expect(ev.content).toBe('ENC_C');
  });

  it('ignores public events', () => {
    const pub = { ...ev, id: 'p', is_private: false };
    const map = new Map([['p', { id: 'p', title: 'nope' }]]);
    expect(applyDecrypted([pub], map)[0]).toBe(pub);
  });

  it('strips ciphertext from private events it could not decrypt', () => {
    const [out] = applyDecrypted([ev], new Map());
    expect(out.tags.find((t) => t[0] === 'title')).toBeUndefined();
    expect(out.tags.find((t) => t[0] === 'location')).toBeUndefined();
    expect(out.tags).toContainEqual(['d', 'x']);
    expect(out.content).toBe('');
    expect(ev.tags).toContainEqual(['title', 'ENC_T']);
  });
});

describe('decryptVisibleFirst', () => {
  beforeEach(() => clearDecryptCache());

  const DAY = 86_400;
  const RANGE_START = 100 * DAY;
  const RANGE_END = 130 * DAY;

  function timedEvent(id: string, start: number, end?: number): NostrEvent {
    const tags = [
      ['d', id],
      ['title', `enc-${id}`],
      ['start', String(start)],
    ];
    if (end !== undefined) tags.push(['end', String(end)]);
    return {
      id,
      pubkey: ME,
      created_at: 1,
      kind: 31923,
      tags,
      content: '',
      is_private: true,
    };
  }

  function recordingDecrypt() {
    const calls: string[][] = [];
    const decrypt = vi.fn(async (rs: DecryptRequest[]) => {
      calls.push(rs.map((r) => r.id));
      return rs.map((r) => ({ id: r.id, title: `plain-${r.id}` }));
    });
    return { calls, decrypt };
  }

  it('decryptInBatches stops calling the signer once cancelled', async () => {
    const events = Array.from({ length: 3 * DECRYPT_BATCH_SIZE }, (_, i) =>
      timedEvent(`e-${i}`, RANGE_START + i * 3600)
    );
    const { calls, decrypt } = recordingDecrypt();
    let cancelled = false;
    const shown = await decryptInBatches(
      ME,
      events.map(buildDecryptRequest),
      decrypt,
      () => {
        cancelled = true; // the user left the view after the first batch
      },
      () => cancelled
    );
    expect(calls).toHaveLength(1);
    expect(shown.size).toBe(DECRYPT_BATCH_SIZE);
  });

  it('with decryptRest: false never asks the signer for off-screen events', async () => {
    const events = [
      timedEvent('in', RANGE_START + 3600),
      timedEvent('out', RANGE_END + 5 * DAY),
    ];
    const { calls, decrypt } = recordingDecrypt();
    const restBatches: string[][] = [];

    const { visible, rest } = decryptVisibleFirst(
      ME,
      events,
      RANGE_START,
      RANGE_END,
      decrypt,
      (batch) => restBatches.push([...batch.keys()]),
      { decryptRest: false }
    );
    expect([...(await visible).keys()]).toEqual(['in']);
    await rest;
    expect(calls).toEqual([['in']]);
    expect(restBatches).toEqual([]);
  });

  it('decrypts the viewed range before the rest, in bounded batches', async () => {
    const count = 2 * DECRYPT_BATCH_SIZE + 4;
    // Interleave so input order alone would mix visible and off-screen events.
    const events = Array.from({ length: count }, (_, i) =>
      i % 2 === 0
        ? timedEvent(`in-${i}`, RANGE_START + i * 3600)
        : timedEvent(`out-${i}`, RANGE_END + i * DAY)
    );
    // Starts before the range but ends inside it: on screen.
    events.push(timedEvent('spanning', RANGE_START - DAY, RANGE_START + DAY));
    const { calls, decrypt } = recordingDecrypt();
    const restBatches: string[][] = [];

    const { visible, rest } = decryptVisibleFirst(
      ME,
      events,
      RANGE_START,
      RANGE_END,
      decrypt,
      (batch) => restBatches.push([...batch.keys()])
    );
    const shown = await visible;
    const visibleIds = events
      .map((e) => e.id)
      .filter((id) => !id.startsWith('out-'));
    expect([...shown.keys()].sort()).toEqual([...visibleIds].sort());
    // Every visible event was sent before any off-screen one.
    expect(calls.flat().slice(0, visibleIds.length).sort()).toEqual(
      [...visibleIds].sort()
    );

    await rest;
    const offscreenIds = events
      .map((e) => e.id)
      .filter((id) => id.startsWith('out-'));
    expect(calls.flat().slice(visibleIds.length)).toEqual(offscreenIds);
    expect(restBatches.flat()).toEqual(offscreenIds);
    for (const call of calls) {
      expect(call.length).toBeLessThanOrEqual(DECRYPT_BATCH_SIZE);
    }
    expect(calls).toHaveLength(4);
  });

  it('returns memoised plaintext right away without asking the signer', async () => {
    const offscreen = timedEvent('out', RANGE_END + DAY);
    const first = recordingDecrypt();
    await decryptVisibleFirst(
      ME,
      [offscreen],
      RANGE_START,
      RANGE_END,
      first.decrypt,
      () => {}
    ).rest;
    expect(first.calls).toEqual([['out']]);

    const again = recordingDecrypt();
    const { visible, rest } = decryptVisibleFirst(
      ME,
      [offscreen],
      RANGE_START,
      RANGE_END,
      again.decrypt,
      () => {}
    );
    expect((await visible).get('out')?.title).toBe('plain-out');
    await rest;
    expect(again.decrypt).not.toHaveBeenCalled();
  });

  it('skips the off-screen events when the signer fails on the visible ones', async () => {
    const failing = vi.fn(async () => {
      throw new Error('Remote signer error: offline');
    });
    const { visible, rest } = decryptVisibleFirst(
      ME,
      [timedEvent('in', RANGE_START + DAY), timedEvent('out', RANGE_END + DAY)],
      RANGE_START,
      RANGE_END,
      failing,
      () => {}
    );
    await expect(visible).rejects.toThrow('offline');
    await rest;
    expect(failing).toHaveBeenCalledTimes(1);
  });

  it('keeps earlier batches when a later batch fails', async () => {
    const events = Array.from({ length: DECRYPT_BATCH_SIZE + 1 }, (_, i) =>
      timedEvent(`in-${i}`, RANGE_START + DAY)
    );
    let call = 0;
    const flaky = vi.fn(async (rs: DecryptRequest[]) => {
      if (call++ > 0) throw new Error('Remote signer error: offline');
      return rs.map((r) => ({ id: r.id, title: `plain-${r.id}` }));
    });
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const shown = await decryptVisibleFirst(
      ME,
      events,
      RANGE_START,
      RANGE_END,
      flaky,
      () => {}
    ).visible;
    expect(shown.size).toBe(DECRYPT_BATCH_SIZE);
    expect(errorSpy).toHaveBeenCalled();
    errorSpy.mockRestore();
  });
});
