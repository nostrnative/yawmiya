import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  applyDecrypted,
  buildDecryptRequest,
  clearDecryptCache,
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
