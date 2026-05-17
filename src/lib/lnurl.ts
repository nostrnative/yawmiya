export interface LnurlPayParams {
  callback: string;
  minSendable: number;
  maxSendable: number;
  metadata: string;
  commentAllowed?: number;
  allowsNostr?: boolean;
  nostrPubkey?: string;
}

export interface LnurlInvoice {
  pr: string;
  verify?: string;
}

export interface LnurlVerifyResponse {
  status: 'OK' | 'ERROR';
  settled: boolean;
  preimage?: string | null;
  pr?: string;
  reason?: string;
}

export async function resolveLightningAddress(
  address: string
): Promise<LnurlPayParams> {
  const [username, domain] = address.split('@');
  if (!username || !domain) {
    throw new Error('Invalid lightning address format');
  }

  const url = `https://${domain}/.well-known/lnurlp/${username}`;
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`LNURL-pay endpoint returned ${res.status}`);
  }

  const data = await res.json();
  if (data.tag !== 'payRequest') {
    throw new Error('Not a LNURL-pay endpoint');
  }

  return {
    callback: data.callback,
    minSendable: data.minSendable,
    maxSendable: data.maxSendable,
    metadata: data.metadata,
    commentAllowed: data.commentAllowed,
    allowsNostr: data.allowsNostr === true,
    nostrPubkey: data.nostrPubkey,
  };
}

export async function fetchInvoice(
  callbackUrl: string,
  amountMsats: number,
  zapRequestJson?: string,
  comment?: string
): Promise<LnurlInvoice> {
  const url = new URL(callbackUrl);
  url.searchParams.set('amount', String(amountMsats));

  if (zapRequestJson) {
    url.searchParams.set('nostr', zapRequestJson);
  }

  if (comment) {
    url.searchParams.set('comment', comment);
  }

  const res = await fetch(url.toString());
  if (!res.ok) {
    throw new Error(`Invoice callback returned ${res.status}`);
  }

  const data = await res.json();
  if (!data.pr) {
    throw new Error(data.reason || 'No bolt11 invoice in response');
  }

  return {
    pr: data.pr as string,
    verify: typeof data.verify === 'string' ? data.verify : undefined,
  };
}

// LUD-21: poll the invoice's verify URL to learn whether it has been settled.
// Returns true once the LNURL provider reports settled=true.
export async function checkInvoicePaid(verifyUrl: string): Promise<boolean> {
  const res = await fetch(verifyUrl);
  if (!res.ok) {
    throw new Error(`Verify endpoint returned ${res.status}`);
  }
  const data = (await res.json()) as LnurlVerifyResponse;
  return data.status === 'OK' && data.settled === true;
}
