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
  eventId?: string
): ZapRequestParams {
  return {
    recipient_pubkey: recipientPubkey,
    relays,
    amount_msats: amountMsats,
    message,
    event_id: eventId,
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
