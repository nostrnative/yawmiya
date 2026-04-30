import { describe, it, expect, vi, beforeEach } from 'vitest';
import { resolveLightningAddress, fetchInvoice } from '../lnurl';

const LNURL_PAY_FIXTURE = {
  tag: 'payRequest',
  callback: 'https://example.com/lnurlp/callback',
  minSendable: 1000,
  maxSendable: 100_000_000,
  metadata: '[["text/plain","Pay creator"]]',
  commentAllowed: 255,
  allowsNostr: true,
  nostrPubkey:
    'aabbcc1122334455aabbcc1122334455aabbcc1122334455aabbcc1122334455',
};

beforeEach(() => {
  vi.restoreAllMocks();
});

describe('resolveLightningAddress', () => {
  it('resolves a valid lightning address to LNURL-pay params', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => LNURL_PAY_FIXTURE,
      })
    );

    const params = await resolveLightningAddress('creator@example.com');

    expect(params.callback).toBe(LNURL_PAY_FIXTURE.callback);
    expect(params.minSendable).toBe(LNURL_PAY_FIXTURE.minSendable);
    expect(params.maxSendable).toBe(LNURL_PAY_FIXTURE.maxSendable);
    expect(params.allowsNostr).toBe(true);
    expect(params.nostrPubkey).toBe(LNURL_PAY_FIXTURE.nostrPubkey);
    expect(params.commentAllowed).toBe(255);

    // Verify the correct well-known URL was fetched
    const fetchMock = vi.mocked(fetch);
    expect(fetchMock).toHaveBeenCalledWith(
      'https://example.com/.well-known/lnurlp/creator'
    );
  });

  it('throws on invalid lightning address format', async () => {
    await expect(resolveLightningAddress('notavalidaddress')).rejects.toThrow(
      'Invalid lightning address format'
    );
  });

  it('throws when endpoint returns non-ok status', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({ ok: false, status: 404 })
    );

    await expect(
      resolveLightningAddress('creator@example.com')
    ).rejects.toThrow('404');
  });

  it('throws when response is not a payRequest', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ tag: 'withdrawRequest' }),
      })
    );

    await expect(
      resolveLightningAddress('creator@example.com')
    ).rejects.toThrow('Not a LNURL-pay endpoint');
  });
});

describe('fetchInvoice', () => {
  const BOLT11 = 'lnbc210n1p...';

  it('fetches a bolt11 invoice without zap request', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ pr: BOLT11 }),
      })
    );

    const result = await fetchInvoice(
      'https://example.com/lnurlp/callback',
      21_000
    );
    expect(result).toBe(BOLT11);

    const fetchMock = vi.mocked(fetch);
    const calledUrl = new URL(fetchMock.mock.calls[0][0] as string);
    expect(calledUrl.searchParams.get('amount')).toBe('21000');
    expect(calledUrl.searchParams.has('nostr')).toBe(false);
  });

  it('attaches nostr param when zapRequestJson is provided', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ pr: BOLT11 }),
      })
    );

    const zapJson = '{"id":"abc","kind":9734}';
    await fetchInvoice('https://example.com/lnurlp/callback', 21_000, zapJson);

    const fetchMock = vi.mocked(fetch);
    const calledUrl = new URL(fetchMock.mock.calls[0][0] as string);
    expect(calledUrl.searchParams.get('nostr')).toBe(zapJson);
  });

  it('throws when response has no pr field', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ reason: 'amount too low' }),
      })
    );

    await expect(
      fetchInvoice('https://example.com/lnurlp/callback', 1)
    ).rejects.toThrow('amount too low');
  });
});
