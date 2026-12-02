/**
 * NIP-65 outbox delivery for events that p-tag other users (invites, RSVPs):
 * besides the author's relays, send them to the relays the tagged users read,
 * or they never see them.
 */
import { fetchRelayLists } from './nostr';
import { INDEXER_RELAYS, recipientRelays, withRecipientRelays } from './relays';

/** Publishing waits at most this long for recipient relay lookups. */
export const RECIPIENT_LOOKUP_TIMEOUT_MS = 3000;

/** Recipient relays per pubkey for this app run; failed lookups are dropped so they retry. */
const recipientRelayCache = new Map<string, Promise<string[]>>();

function lookupRecipientRelays(pubkey: string): Promise<string[]> {
  let cached = recipientRelayCache.get(pubkey);
  if (!cached) {
    cached = fetchRelayLists(pubkey, [...INDEXER_RELAYS]).then(recipientRelays);
    cached.catch(() => recipientRelayCache.delete(pubkey));
    recipientRelayCache.set(pubkey, cached);
  }
  return cached;
}

/**
 * `relays` plus the relays of every pubkey in `recipients` other than
 * `authorPubkey` (see `withRecipientRelays` for the caps). Never rejects: a
 * recipient whose relays cannot be looked up within
 * `RECIPIENT_LOOKUP_TIMEOUT_MS` contributes none, so publishing goes ahead
 * on the author's relays; a slow lookup still fills the cache for next time.
 */
export async function withRecipientOutboxRelays(
  relays: string[],
  recipients: readonly (string | null | undefined)[],
  authorPubkey?: string | null
): Promise<string[]> {
  const pubkeys = [
    ...new Set(
      recipients.filter((pk): pk is string => !!pk && pk !== authorPubkey)
    ),
  ];
  if (pubkeys.length === 0) return relays;

  let timer: ReturnType<typeof setTimeout> | undefined;
  const timedOut = new Promise<string[]>((resolve) => {
    timer = setTimeout(() => resolve([]), RECIPIENT_LOOKUP_TIMEOUT_MS);
  });
  try {
    const found = await Promise.all(
      pubkeys.map((pubkey) =>
        Promise.race([
          lookupRecipientRelays(pubkey).catch((e) => {
            console.warn(
              `[relays] could not look up relays of ${pubkey.slice(0, 8)}`,
              e
            );
            return [];
          }),
          timedOut,
        ])
      )
    );
    return withRecipientRelays(relays, found);
  } finally {
    clearTimeout(timer);
  }
}
