/**
 * Decryption of private (NIP-44 self-encrypted) calendar events with a
 * per-account memo cache.
 *
 * Nostr event ids are hashes of the event content, so the plaintext for a
 * given (viewer, event id) pair can never change. Caching it means a remote
 * signer (Amber, nsec.app, …) is asked to decrypt each event once per app
 * session instead of on every background refetch.
 */
import type { NostrEvent } from '@/lib/api';
import { parseNostrEvent } from '@/lib/nostr-utils';

export interface DecryptRequest {
  id: string;
  pubkey: string;
  encrypted_title?: string;
  encrypted_content?: string;
  encrypted_location?: string;
}

export interface DecryptedFields {
  id: string;
  title?: string;
  description?: string;
  location?: string;
}

export type DecryptFn = (
  requests: DecryptRequest[]
) => Promise<DecryptedFields[]>;

const MAX_ENTRIES = 5000;
/** Events we could not decrypt (e.g. a contact's private event) are retried after this. */
export const FAILED_RETRY_MS = 10 * 60_000;

const hits = new Map<string, DecryptedFields>();
const misses = new Map<string, number>();
const inflight = new Map<string, Promise<DecryptedFields | null>>();

const keyOf = (viewer: string, id: string) => `${viewer}:${id}`;

function remember(key: string, value: DecryptedFields): void {
  if (hits.size >= MAX_ENTRIES) {
    const oldest = hits.keys().next().value;
    if (oldest !== undefined) hits.delete(oldest);
  }
  hits.set(key, value);
}

function rememberMiss(key: string, at: number): void {
  if (misses.size >= MAX_ENTRIES) {
    const oldest = misses.keys().next().value;
    if (oldest !== undefined) misses.delete(oldest);
  }
  misses.set(key, at);
}

function hasPlaintext(f: DecryptedFields | undefined): f is DecryptedFields {
  return !!f && (!!f.title || !!f.description || !!f.location);
}

/** Plaintext already decrypted this session for `viewer`, without asking the signer. */
export function memoisedPlaintext(
  viewer: string,
  events: NostrEvent[]
): Map<string, DecryptedFields> {
  const out = new Map<string, DecryptedFields>();
  for (const e of events) {
    const hit = hits.get(keyOf(viewer, e.id));
    if (hit) out.set(e.id, hit);
  }
  return out;
}

export function buildDecryptRequest(e: NostrEvent): DecryptRequest {
  return {
    id: e.id,
    pubkey: e.pubkey,
    encrypted_title: e.tags.find((t) => t[0] === 'title')?.[1],
    encrypted_content: e.content || undefined,
    encrypted_location: e.tags.find((t) => t[0] === 'location' && t[1])?.[1],
  };
}

/**
 * Decrypt `requests` for `viewer`, asking `decrypt` only for events that are
 * neither cached nor already being decrypted. Errors from `decrypt` propagate
 * (nothing is cached), so a temporarily offline signer is retried later.
 */
export async function decryptWithCache(
  viewer: string,
  requests: DecryptRequest[],
  decrypt: DecryptFn,
  now: number = Date.now()
): Promise<Map<string, DecryptedFields>> {
  const out = new Map<string, DecryptedFields>();
  const waiting: Promise<void>[] = [];
  const missing: DecryptRequest[] = [];

  for (const req of requests) {
    const key = keyOf(viewer, req.id);
    const hit = hits.get(key);
    if (hit) {
      out.set(req.id, hit);
      continue;
    }
    const failedAt = misses.get(key);
    if (failedAt !== undefined && now - failedAt < FAILED_RETRY_MS) continue;
    const pending = inflight.get(key);
    if (pending) {
      waiting.push(
        pending.then((v) => {
          if (v) out.set(req.id, v);
        })
      );
      continue;
    }
    missing.push(req);
  }

  if (missing.length > 0) {
    const batch = decrypt(missing).then((results) => {
      const byId = new Map(results.map((r) => [r.id, r]));
      return byId;
    });
    for (const req of missing) {
      const key = keyOf(viewer, req.id);
      const single = batch.then(
        (byId) => {
          const r = byId.get(req.id);
          if (hasPlaintext(r)) {
            remember(key, r);
            misses.delete(key);
            return r;
          }
          console.warn(
            `[decryptWithCache] No plaintext for private event ${req.id}; retrying after ${FAILED_RETRY_MS / 60_000} min`
          );
          rememberMiss(key, now);
          return null;
        },
        () => null
      );
      inflight.set(key, single);
      single.finally(() => inflight.delete(key));
      waiting.push(
        single.then((v) => {
          if (v) out.set(req.id, v);
        })
      );
    }
    // Surface a failed batch to the caller (after bookkeeping above).
    await batch;
  }

  await Promise.all(waiting);
  return out;
}

/**
 * Events per decrypt call; the backend decrypts a call's fields concurrently.
 * Kept small because a request sent to a remote signer cannot be recalled:
 * once the user leaves a view, at most one small batch is still in flight
 * in front of the next view's events.
 */
export const DECRYPT_BATCH_SIZE = 4;

/**
 * Decrypt `requests` via {@link decryptWithCache} in calls of at most
 * {@link DECRYPT_BATCH_SIZE} events, in order, passing each call's results to
 * `onBatch`. A failing call stops the run; it rethrows only when nothing was
 * decrypted, so earlier batches are not hidden by a later signer error.
 * When `isCancelled` returns true, no further calls are made.
 */
export async function decryptInBatches(
  viewer: string,
  requests: DecryptRequest[],
  decrypt: DecryptFn,
  onBatch?: (decrypted: Map<string, DecryptedFields>) => void,
  isCancelled?: () => boolean
): Promise<Map<string, DecryptedFields>> {
  const out = new Map<string, DecryptedFields>();
  for (let i = 0; i < requests.length; i += DECRYPT_BATCH_SIZE) {
    if (isCancelled?.()) break;
    let batch: Map<string, DecryptedFields>;
    try {
      batch = await decryptWithCache(
        viewer,
        requests.slice(i, i + DECRYPT_BATCH_SIZE),
        decrypt
      );
    } catch (error) {
      if (out.size === 0) throw error;
      console.error(
        '[decryptInBatches] Stopped after a failed batch:',
        error instanceof Error ? error.message : String(error)
      );
      break;
    }
    for (const [id, fields] of batch) out.set(id, fields);
    onBatch?.(batch);
  }
  return out;
}

function overlapsRange(e: NostrEvent, rangeStart: number, rangeEnd: number) {
  const { start, end } = parseNostrEvent(e);
  return start <= rangeEnd && (end ?? start) >= rangeStart;
}

/**
 * Decrypt private `events` so the ones on screen come first.
 *
 * `visible` resolves with the plaintext of the events overlapping
 * [rangeStart, rangeEnd] (unix seconds) plus any already memoised plaintext.
 * Only then are the remaining events decrypted, batch by batch, each batch
 * reported to `onRestBatch`; `rest` settles when that run ends and never
 * rejects (errors are logged). If `visible` rejects, the rest is skipped.
 * With `decryptRest: false` the off-screen events are not decrypted at all
 * (only already memoised plaintext is returned for them).
 */
export function decryptVisibleFirst(
  viewer: string,
  events: NostrEvent[],
  rangeStart: number,
  rangeEnd: number,
  decrypt: DecryptFn,
  onRestBatch: (decrypted: Map<string, DecryptedFields>) => void,
  { decryptRest = true }: { decryptRest?: boolean } = {}
): { visible: Promise<Map<string, DecryptedFields>>; rest: Promise<void> } {
  const visibleRequests: DecryptRequest[] = [];
  const restRequests: DecryptRequest[] = [];
  const memoised = new Map<string, DecryptedFields>();
  for (const e of events) {
    const hit = hits.get(keyOf(viewer, e.id));
    if (hit) memoised.set(e.id, hit);
    else if (overlapsRange(e, rangeStart, rangeEnd))
      visibleRequests.push(buildDecryptRequest(e));
    else if (decryptRest) restRequests.push(buildDecryptRequest(e));
  }

  const visible = decryptInBatches(viewer, visibleRequests, decrypt).then(
    (decrypted) => new Map([...memoised, ...decrypted])
  );
  const rest = visible.then(
    async () => {
      try {
        await decryptInBatches(viewer, restRequests, decrypt, onRestBatch);
      } catch (error) {
        console.error(
          '[decryptVisibleFirst] Decrypting off-screen events failed:',
          error instanceof Error ? error.message : String(error)
        );
      }
    },
    () => undefined
  );
  return { visible, rest };
}

/** Return copies of `events` with decrypted title / description / location applied. */
export function applyDecrypted(
  events: NostrEvent[],
  decrypted: Map<string, DecryptedFields>
): NostrEvent[] {
  return events.map((e) => {
    if (!e.is_private) return e;
    const d = decrypted.get(e.id);
    if (!d) {
      // Could not decrypt: drop the ciphertext so the UI shows the
      // "Private Event" placeholder instead of base64.
      return {
        ...e,
        tags: e.tags.filter((t) => t[0] !== 'title' && t[0] !== 'location'),
        content: '',
      };
    }
    let tags = e.tags;
    if (d.title)
      tags = [...tags.filter((t) => t[0] !== 'title'), ['title', d.title]];
    if (d.location)
      tags = [
        ...tags.filter((t) => t[0] !== 'location'),
        ['location', d.location],
      ];
    return { ...e, tags, content: d.description ?? e.content };
  });
}

/** Forget cached plaintext, for one account or everything (logout). */
export function clearDecryptCache(viewer?: string): void {
  for (const map of [hits, misses] as Map<string, unknown>[]) {
    for (const key of [...map.keys()]) {
      if (!viewer || key.startsWith(`${viewer}:`)) map.delete(key);
    }
  }
}
