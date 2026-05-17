// Trust model for payment paths:
// | Path              | Custodial? | Where keys live                        | What user signs                         |
// |-------------------|-----------|----------------------------------------|-----------------------------------------|
// | Zap (NIP-57)      | No        | nsec in Zustand (same as today)        | kind:9734 zap request via Rust backend  |
// | Plain LN deeplink | No        | No key material                        | Nothing — bolt11 opened in wallet       |
// | Copy fallback     | No        | N/A                                    | Nothing                                 |
//
// The Rust backend (zap.rs) signs the kind:9734 event. The nsec never leaves the Tauri process.

export interface ZapRequestParams {
  recipient_pubkey: string;
  relays: string[];
  amount_msats: number;
  message?: string;
  event_id?: string;
  // NIP-57 optional lnurl tag — bech32-encoded LNURL of the recipient endpoint (LUD-01)
  lnurl?: string;
}

// Minimal bech32 encoder for LNURL (LUD-01). No external dep: bech32 is a small
// deterministic algorithm and TextEncoder is available in all modern runtimes.
const _BECH32_CHARSET = 'qpzry9x8gf2tvdw0s3jn54khce6mua7l';
const _BECH32_GEN = [
  0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3,
];

function _polymod(values: number[]): number {
  let chk = 1;
  for (const v of values) {
    const top = chk >> 25;
    chk = ((chk & 0x1ffffff) << 5) ^ v;
    for (let i = 0; i < 5; i++) {
      if ((top >> i) & 1) chk ^= _BECH32_GEN[i];
    }
  }
  return chk;
}

function _hrpExpand(hrp: string): number[] {
  const r: number[] = [];
  for (const c of hrp) r.push(c.charCodeAt(0) >> 5);
  r.push(0);
  for (const c of hrp) r.push(c.charCodeAt(0) & 31);
  return r;
}

function _checksum(hrp: string, data: number[]): number[] {
  const pm = _polymod([..._hrpExpand(hrp), ...data, 0, 0, 0, 0, 0, 0]) ^ 1;
  return Array.from({ length: 6 }, (_, i) => (pm >> (5 * (5 - i))) & 31);
}

function _bits8to5(bytes: Uint8Array): number[] {
  let acc = 0,
    bits = 0;
  const out: number[] = [];
  for (const b of bytes) {
    acc = ((acc << 8) | b) >>> 0;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      out.push((acc >> bits) & 31);
    }
  }
  if (bits > 0) out.push((acc << (5 - bits)) & 31);
  return out;
}

export function encodeLnurl(url: string): string {
  const data = _bits8to5(new TextEncoder().encode(url));
  return (
    'lnurl1' +
    [...data, ..._checksum('lnurl', data)]
      .map((v) => _BECH32_CHARSET[v])
      .join('')
  );
}

export interface ZapReceiptEvent {
  id: string;
  pubkey: string;
  created_at: number;
  kind: number;
  tags: string[][];
  content: string;
  sig: string;
}

// buildZapRequest returns the params to pass to the Rust sign_zap_request command.
// The actual kind:9734 event construction and signing happens in zap.rs.
export function buildZapRequestParams(
  recipientPubkey: string,
  relays: string[],
  amountMsats: number,
  message?: string,
  eventId?: string,
  lnurl?: string
): ZapRequestParams {
  return {
    recipient_pubkey: recipientPubkey,
    relays,
    amount_msats: amountMsats,
    message,
    event_id: eventId,
    lnurl,
  };
}

// verifyZapReceipt checks that a kind:9735 receipt is valid for the original zap request.
// Returns true if:
//   - receipt.pubkey matches the LNURL endpoint's nostrPubkey (NIP-57 §Receipt Validation)
//   - the `description` tag contains the original signed zap request JSON
//   - the `bolt11` tag matches the expected invoice
export function verifyZapReceipt(
  receipt: ZapReceiptEvent,
  signedZapRequestJson: string,
  expectedBolt11: string,
  expectedReceiptPubkey: string
): boolean {
  try {
    const descTag = receipt.tags.find(([k]) => k === 'description');
    const bolt11Tag = receipt.tags.find(([k]) => k === 'bolt11');

    if (!descTag || !bolt11Tag) return false;

    // NIP-57: receipt pubkey MUST match the LNURL endpoint's nostrPubkey
    if (receipt.pubkey !== expectedReceiptPubkey) return false;

    if (bolt11Tag[1] !== expectedBolt11) return false;

    if (descTag[1] !== signedZapRequestJson) return false;

    return true;
  } catch {
    return false;
  }
}
