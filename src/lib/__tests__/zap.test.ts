import { describe, it, expect } from 'vitest';
import { verifyZapReceipt, encodeLnurl, type ZapReceiptEvent } from '../zap';

// Known-good fixtures — values are self-consistent but not from a live network.
const RECEIPT_PUBKEY =
  'aabbcc1122334455aabbcc1122334455aabbcc1122334455aabbcc1122334455';
const BOLT11 = 'lnbc210n1p3pq3qdsp5test';
const SIGNED_ZAP_REQUEST_JSON = JSON.stringify({
  id: 'deadbeef',
  kind: 9734,
  pubkey: 'sender',
});

function makeReceipt(
  overrides: Partial<ZapReceiptEvent> = {}
): ZapReceiptEvent {
  return {
    id: 'receipt01',
    pubkey: RECEIPT_PUBKEY,
    created_at: 1_700_000_000,
    kind: 9735,
    tags: [
      ['description', SIGNED_ZAP_REQUEST_JSON],
      ['bolt11', BOLT11],
    ],
    content: '',
    sig: 'sig',
    ...overrides,
  };
}

describe('verifyZapReceipt', () => {
  it('returns true for a valid receipt', () => {
    expect(
      verifyZapReceipt(
        makeReceipt(),
        SIGNED_ZAP_REQUEST_JSON,
        BOLT11,
        RECEIPT_PUBKEY
      )
    ).toBe(true);
  });

  it('returns false when receipt pubkey does not match nostrPubkey (forgery guard)', () => {
    const forged = makeReceipt({
      pubkey:
        'ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff',
    });
    expect(
      verifyZapReceipt(forged, SIGNED_ZAP_REQUEST_JSON, BOLT11, RECEIPT_PUBKEY)
    ).toBe(false);
  });

  it('returns false when bolt11 does not match', () => {
    expect(
      verifyZapReceipt(
        makeReceipt(),
        SIGNED_ZAP_REQUEST_JSON,
        'lnbc_different',
        RECEIPT_PUBKEY
      )
    ).toBe(false);
  });

  it('returns false when description does not match signed zap request', () => {
    const tampered = makeReceipt({
      tags: [
        ['description', '{"id":"evil","kind":9734}'],
        ['bolt11', BOLT11],
      ],
    });
    expect(
      verifyZapReceipt(
        tampered,
        SIGNED_ZAP_REQUEST_JSON,
        BOLT11,
        RECEIPT_PUBKEY
      )
    ).toBe(false);
  });

  it('returns false when description tag is missing', () => {
    const noDesc = makeReceipt({ tags: [['bolt11', BOLT11]] });
    expect(
      verifyZapReceipt(noDesc, SIGNED_ZAP_REQUEST_JSON, BOLT11, RECEIPT_PUBKEY)
    ).toBe(false);
  });

  it('returns false when bolt11 tag is missing', () => {
    const noBolt = makeReceipt({
      tags: [['description', SIGNED_ZAP_REQUEST_JSON]],
    });
    expect(
      verifyZapReceipt(noBolt, SIGNED_ZAP_REQUEST_JSON, BOLT11, RECEIPT_PUBKEY)
    ).toBe(false);
  });

  it('returns false when expectedReceiptPubkey is empty (null-pubkey bypass guard)', () => {
    // Simulates the case where nostrPubkey was absent from the LNURL endpoint — an empty
    // string must never match a real receipt pubkey, preventing silent success.
    expect(
      verifyZapReceipt(makeReceipt(), SIGNED_ZAP_REQUEST_JSON, BOLT11, '')
    ).toBe(false);
  });
});

describe('encodeLnurl', () => {
  it('produces a bech32 string with lnurl1 prefix', () => {
    const encoded = encodeLnurl('https://service.com/.well-known/lnurlp/alice');
    expect(encoded).toMatch(/^lnurl1[qpzry9x8gf2tvdw0s3jn54khce6mua7l]+$/i);
  });

  it('is deterministic for the same URL', () => {
    const url = 'https://example.com/.well-known/lnurlp/bob';
    expect(encodeLnurl(url)).toBe(encodeLnurl(url));
  });

  it('produces distinct output for different URLs', () => {
    expect(encodeLnurl('https://a.com/.well-known/lnurlp/alice')).not.toBe(
      encodeLnurl('https://b.com/.well-known/lnurlp/bob')
    );
  });
});
