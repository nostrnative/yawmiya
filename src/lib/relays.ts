/**
 * Relay list helpers for the NIP-65 outbox model: which relays an account
 * reads and writes, and where to look for other users' metadata.
 */

/**
 * Public relays that index replaceable metadata (kind 0, 10002, 10050) for
 * everyone, so a profile or relay list is found even when the account's own
 * relays do not hold it.
 */
export const INDEXER_RELAYS = [
  'wss://purplepag.es',
  'wss://user.kindpag.es',
  'wss://relay.damus.io',
];

/** Relay discovery stops adding relays once an account has this many. */
export const MAX_ACCOUNT_RELAYS = 10;

/**
 * Canonical form of a relay URL (lowercase scheme and host, no trailing
 * slash), or `null` when it is not a ws:// or wss:// URL.
 */
export function normalizeRelayUrl(url: string): string | null {
  try {
    const parsed = new URL(url.trim());
    if (parsed.protocol !== 'wss:' && parsed.protocol !== 'ws:') return null;
    if (!parsed.hostname) return null;
    return parsed.toString().replace(/\/+$/, '');
  } catch {
    return null;
  }
}

/** Normalised, de-duplicated relay URLs in first-seen order; invalid ones dropped. */
export function uniqueRelays(urls: readonly string[]): string[] {
  const seen = new Set<string>();
  for (const url of urls) {
    const normalized = normalizeRelayUrl(url);
    if (normalized) seen.add(normalized);
  }
  return [...seen];
}

/** The account relays followed by the indexer relays, de-duplicated. */
export function withIndexerRelays(relays: readonly string[]): string[] {
  return uniqueRelays([...relays, ...INDEXER_RELAYS]);
}

/** The `relay` parameters of a `bunker://` or `nostrconnect://` URI. */
export function remoteSignerRelays(uri: string | null | undefined): string[] {
  if (!uri) return [];
  try {
    return uniqueRelays(new URL(uri.trim()).searchParams.getAll('relay'));
  } catch {
    return [];
  }
}

/**
 * Add `discovered` relays to an account's `current` relays without dropping
 * any relay the account already has. Current entries are only normalised and
 * de-duplicated (entries that are not relay URLs are kept verbatim);
 * discovered relays are appended in order until the list holds `max` relays.
 */
export function mergeAccountRelays(
  current: readonly string[],
  discovered: readonly string[],
  max: number = MAX_ACCOUNT_RELAYS
): string[] {
  const merged: string[] = [];
  for (const relay of current) {
    const kept = normalizeRelayUrl(relay) ?? relay;
    if (!merged.includes(kept)) merged.push(kept);
  }
  for (const relay of uniqueRelays(discovered)) {
    if (merged.length >= max) break;
    if (!merged.includes(relay)) merged.push(relay);
  }
  return merged;
}
