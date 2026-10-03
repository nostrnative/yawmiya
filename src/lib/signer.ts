/**
 * Helpers for signer credentials: a private key, or a NIP-46 `bunker://` URI
 * in which case signing happens on a remote signer (Amber, nsec.app, …) and a
 * client key identifies this app.
 *
 * Accounts store only opaque handles for these (see `secrets.ts`), so use
 * `UserAccount.signerType` rather than these helpers on stored accounts; the
 * helpers apply to raw input during login and to legacy state in migrations.
 */

export type SignerKind = 'local' | 'bunker';

export const BUNKER_SCHEME = 'bunker://';
export const NOSTRCONNECT_SCHEME = 'nostrconnect://';

/** Relays used to broker a client-initiated (QR) NIP-46 pairing. */
export const NOSTRCONNECT_RELAYS = ['wss://relay.nsec.app', 'wss://nos.lol'];

/** App name shown in the signer's approval prompt. */
export const NOSTRCONNECT_APP_NAME = 'Yawmiya';

export function isBunkerUri(value: string | null | undefined): boolean {
  return !!value && value.trim().startsWith(BUNKER_SCHEME);
}

export function isNostrConnectUri(value: string | null | undefined): boolean {
  return !!value && value.trim().startsWith(NOSTRCONNECT_SCHEME);
}

/** True when the credential is any NIP-46 URI rather than a raw private key. */
export function isRemoteSigner(value: string | null | undefined): boolean {
  return isBunkerUri(value) || isNostrConnectUri(value);
}

export function signerKind(value: string | null | undefined): SignerKind {
  return isRemoteSigner(value) ? 'bunker' : 'local';
}

/** Looks like an nsec / hex private key (cheap client-side check only). */
export function looksLikePrivateKey(value: string): boolean {
  const v = value.trim();
  return /^nsec1[02-9ac-hj-np-z]{58}$/.test(v) || /^[0-9a-fA-F]{64}$/.test(v);
}

/** Strip the one-time `secret` from a bunker URI for display. */
export function redactBunkerUri(uri: string): string {
  try {
    const url = new URL(uri.trim());
    url.searchParams.delete('secret');
    return url.toString();
  } catch {
    return uri.replace(/([?&])secret=[^&]*&?/, '$1').replace(/[?&]$/, '');
  }
}

/**
 * NIP-46 `auth_url` challenges must be https. Anything else (custom schemes,
 * file://) from a signer is refused before it reaches the OS opener.
 */
export function isSafeAuthUrl(value: string): boolean {
  try {
    return new URL(value).protocol === 'https:';
  } catch {
    return false;
  }
}

export type SignerFailure = 'rejected' | 'unavailable';

/**
 * Classify a publish / signing error.
 * - `rejected`: the user (or signer policy) said no, or this app was revoked.
 *   Retrying would just ask again, so the change should be dropped.
 * - `unavailable`: timeouts, offline relays, anything transient. Keep the
 *   change queued and retry.
 */
export function classifySignerError(error: unknown): SignerFailure {
  const msg = (
    error instanceof Error ? error.message : String(error)
  ).toLowerCase();
  // Only errors the Rust layer tagged as coming from the signer can be a
  // rejection. Relay messages ("blocked: not allowed", NIP-42 "restricted:
  // unauthorized", rate limits) are transient and must keep the event queued.
  const fromSigner =
    msg.includes('signer refused:') || msg.includes('remote signer error:');
  return fromSigner &&
    /reject|denied|unauthori[sz]ed|not allowed|permission/.test(msg)
    ? 'rejected'
    : 'unavailable';
}

/** Short human label for the signer backing an account. */
export function describeSigner(value: string | null | undefined): string {
  if (!value) return 'No signer';
  if (isRemoteSigner(value)) {
    try {
      const host = new URL(value.trim()).searchParams.get('relay');
      return host ? `Remote signer via ${new URL(host).host}` : 'Remote signer';
    } catch {
      return 'Remote signer';
    }
  }
  return 'Local key on this device';
}
