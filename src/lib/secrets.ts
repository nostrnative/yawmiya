/**
 * Account secrets live in Rust (OS keychain on desktop, app-private files on
 * mobile). The webview keeps only opaque handles such as `keyref:<pubkey>`
 * and passes them wherever a key used to go; Rust resolves them right before
 * it parses a key. Raw secrets pass through JS only while logging in.
 */
import { invoke } from '@tauri-apps/api/core';
import { bunkerDisconnect } from './nostr';
import type { SignerKind } from './signer';

export const SECRET_HANDLE_PREFIX = 'keyref:';

/** What Rust returns after taking custody of an account's secrets. */
export interface StoredAccount {
  pubkey: string;
  /** Handle for the signer credential (private key or bunker URI). */
  signerRef: string;
  /** Handle for the NIP-46 client key, if the account has one. */
  clientRef: string | null;
  signerType: SignerKind;
  /** Remote signer URI without its one-time secret, for display. */
  remoteSignerUri: string | null;
}

export function isSecretHandle(value: string | null | undefined): boolean {
  return !!value && value.trim().startsWith(SECRET_HANDLE_PREFIX);
}

/** True when a stored value is a raw secret rather than a handle. */
export function isRawSecret(value: string | null | undefined): boolean {
  return !!value && !isSecretHandle(value);
}

/**
 * Secret deletions still in flight, per pubkey. A re-login for the same
 * account waits for them so a late delete cannot wipe the new secret.
 */
const pendingForgets = new Map<string, Promise<void>>();

export const secretsApi = {
  /** Move a login credential into secure storage; returns handles to keep. */
  storeAccount: async (
    signer: string,
    clientSecret?: string | null,
    pubkey?: string | null
  ): Promise<StoredAccount> => {
    if (pubkey) await pendingForgets.get(pubkey);
    return invoke<StoredAccount>('secrets_store_account', {
      signer,
      clientSecret: clientSecret ?? null,
      pubkey: pubkey ?? null,
    });
  },

  /** New local-key identity; the private key never reaches the webview. */
  generateAccount: (): Promise<StoredAccount> =>
    invoke<StoredAccount>('secrets_generate_account'),

  deleteAccount: (pubkey: string): Promise<void> =>
    invoke<void>('secrets_delete_account', { pubkey }),

  /**
   * Returns the nsec after the user confirms in a native dialog, which names
   * the account by npub and by `displayName` when given.
   */
  revealNsec: (pubkey: string, displayName?: string | null): Promise<string> =>
    invoke<string>('secrets_reveal_nsec', {
      pubkey,
      displayName: displayName ?? null,
    }),
};

/**
 * On account removal: close a remote signer session (which needs the handles
 * to still resolve), then delete the stored secrets.
 */
export function forgetAccountSecrets(
  pubkey: string,
  account: {
    nsec: string | null;
    clientNsec: string | null;
    signerType: SignerKind;
  }
): Promise<void> {
  const previous = pendingForgets.get(pubkey) ?? Promise.resolve();
  const run = previous.then(async () => {
    if (account.signerType === 'bunker' && account.nsec) {
      await bunkerDisconnect(
        account.nsec,
        account.clientNsec ?? undefined
      ).catch(() => undefined);
    }
    await secretsApi.deleteAccount(pubkey);
  });
  // Waiters only need ordering; the caller still sees the error.
  const settled = run.catch(() => undefined);
  pendingForgets.set(pubkey, settled);
  void settled.then(() => {
    if (pendingForgets.get(pubkey) === settled) pendingForgets.delete(pubkey);
  });
  return run;
}
