import { describe, it, expect } from 'vitest';
import {
  classifySignerError,
  describeSigner,
  isBunkerUri,
  isNostrConnectUri,
  isRemoteSigner,
  isSafeAuthUrl,
  looksLikePrivateKey,
  redactBunkerUri,
  signerKind,
} from '../signer';

const PK = 'a'.repeat(64);
const BUNKER = `bunker://${PK}?relay=wss%3A%2F%2Frelay.nsec.app&secret=abc`;

describe('signer helpers', () => {
  it('classifies credentials', () => {
    expect(isBunkerUri(BUNKER)).toBe(true);
    expect(isBunkerUri(`  ${BUNKER}`)).toBe(true);
    expect(isBunkerUri('nsec1abc')).toBe(false);
    expect(isBunkerUri(null)).toBe(false);
    expect(isNostrConnectUri(`nostrconnect://${PK}?relay=wss://r`)).toBe(true);
    expect(isRemoteSigner(BUNKER)).toBe(true);
    expect(isRemoteSigner(`nostrconnect://${PK}`)).toBe(true);
    expect(isRemoteSigner('nsec1abc')).toBe(false);
    expect(signerKind(BUNKER)).toBe('bunker');
    expect(signerKind('nsec1abc')).toBe('local');
    expect(signerKind(undefined)).toBe('local');
  });

  it('recognises private key shapes without validating checksums', () => {
    expect(looksLikePrivateKey(PK)).toBe(true);
    expect(looksLikePrivateKey(`nsec1${'q'.repeat(58)}`)).toBe(true);
    expect(looksLikePrivateKey('nsec1short')).toBe(false);
    expect(looksLikePrivateKey(BUNKER)).toBe(false);
  });

  it('redacts the one-time secret from bunker URIs', () => {
    const redacted = redactBunkerUri(BUNKER);
    expect(redacted).not.toContain('secret=');
    expect(redacted).toContain('relay=');
    expect(redacted.startsWith('bunker://')).toBe(true);
    expect(redactBunkerUri(`bunker://${PK}?relay=wss://r`)).toContain('relay=');
  });

  it('only accepts https auth urls', () => {
    expect(isSafeAuthUrl('https://nsec.app/confirm?x=1')).toBe(true);
    expect(isSafeAuthUrl('http://nsec.app')).toBe(false);
    expect(isSafeAuthUrl('file:///etc/passwd')).toBe(false);
    expect(isSafeAuthUrl('javascript:alert(1)')).toBe(false);
    expect(isSafeAuthUrl('not a url')).toBe(false);
  });

  it('tells rejections apart from transient signer failures', () => {
    expect(
      classifySignerError('Remote signer error: user rejected the request')
    ).toBe('rejected');
    expect(
      classifySignerError(new Error('Remote signer error: unauthorized client'))
    ).toBe('rejected');
    expect(
      classifySignerError(
        'Failed to publish event: Signer refused: user rejected the request'
      )
    ).toBe('rejected');
    // Relay-side refusals are transient: never drop the queued event for them.
    expect(classifySignerError('permission denied')).toBe('unavailable');
    expect(
      classifySignerError('Failed to publish event: blocked: not allowed now')
    ).toBe('unavailable');
    expect(
      classifySignerError('restricted: unauthorized (NIP-42 auth required)')
    ).toBe('unavailable');
    expect(
      classifySignerError(
        'The remote signer did not respond in time. Make sure your signer app is open'
      )
    ).toBe('unavailable');
    expect(classifySignerError(new Error('relay connection failed'))).toBe(
      'unavailable'
    );
  });

  it('describes signers for the UI', () => {
    expect(describeSigner(null)).toBe('No signer');
    expect(describeSigner('nsec1abc')).toBe('Local key on this device');
    expect(describeSigner(BUNKER)).toBe('Remote signer via relay.nsec.app');
    expect(describeSigner(`bunker://${PK}`)).toBe('Remote signer');
  });
});
