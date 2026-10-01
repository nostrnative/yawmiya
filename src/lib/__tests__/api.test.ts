import { describe, it, expect, vi, beforeEach } from 'vitest';
import { invoke } from '@tauri-apps/api/core';
import { nostrApi } from '../api';

const invokeMock = vi.mocked(invoke);

describe('nostrApi wrappers', () => {
  beforeEach(() => {
    invokeMock.mockReset();
    invokeMock.mockResolvedValue(undefined as never);
  });

  it('trims credentials before verifying', async () => {
    invokeMock.mockResolvedValueOnce('pk' as never);
    await expect(nostrApi.verifyNsec('  nsec1abc \n', 'nsec1c')).resolves.toBe(
      'pk'
    );
    expect(invokeMock).toHaveBeenCalledWith('verify_nsec', {
      nsec: 'nsec1abc',
      clientNsec: 'nsec1c',
    });
  });

  it('maps bunker connect / disconnect to their commands', async () => {
    const conn = {
      user_pubkey: 'pk',
      bunker_uri: 'bunker://x',
      client_nsec: 'c',
    };
    invokeMock.mockResolvedValueOnce(conn as never);
    await expect(
      nostrApi.bunkerConnect(' bunker://x?relay=r ', 'c')
    ).resolves.toEqual(conn);
    expect(invokeMock).toHaveBeenCalledWith('bunker_connect', {
      uri: 'bunker://x?relay=r',
      clientNsec: 'c',
    });

    invokeMock.mockResolvedValueOnce(true as never);
    await expect(nostrApi.bunkerDisconnect('bunker://x', 'c')).resolves.toBe(
      true
    );
    expect(invokeMock).toHaveBeenCalledWith('bunker_disconnect', {
      uri: 'bunker://x',
      clientNsec: 'c',
    });
  });

  it('drives the nostrconnect pairing commands', async () => {
    invokeMock.mockResolvedValueOnce({
      token: 't',
      uri: 'nostrconnect://x',
      client_nsec: 'c',
    } as never);
    const pairing = await nostrApi.nostrConnectStart(['wss://r'], 'App');
    expect(pairing.token).toBe('t');
    expect(invokeMock).toHaveBeenCalledWith('nostrconnect_start', {
      relays: ['wss://r'],
      appName: 'App',
    });

    invokeMock.mockResolvedValueOnce({ status: 'pending' } as never);
    await expect(nostrApi.nostrConnectPoll('t')).resolves.toEqual({
      status: 'pending',
    });
    expect(invokeMock).toHaveBeenCalledWith('nostrconnect_poll', {
      token: 't',
    });

    await nostrApi.nostrConnectCancel('t');
    expect(invokeMock).toHaveBeenCalledWith('nostrconnect_cancel', {
      token: 't',
    });

    invokeMock.mockResolvedValueOnce(['https://auth'] as never);
    await expect(nostrApi.bunkerTakeAuthUrls({ token: 't' })).resolves.toEqual([
      'https://auth',
    ]);
    expect(invokeMock).toHaveBeenCalledWith('bunker_take_auth_urls', {
      token: 't',
    });
  });

  it('passes the client key through when signing zap requests', async () => {
    invokeMock.mockResolvedValueOnce('{"kind":9734}' as never);
    const params = {
      recipient_pubkey: 'p',
      relays: ['wss://r'],
      amount_msats: 21000,
    };
    await nostrApi.signZapRequest('bunker://x?relay=r', params, 'nsec1c');
    expect(invokeMock).toHaveBeenCalledWith('sign_zap_request', {
      nsec: 'bunker://x?relay=r',
      params,
      clientNsec: 'nsec1c',
    });
  });

  it('surfaces backend errors to callers', async () => {
    invokeMock.mockRejectedValueOnce('Remote signer error: timeout');
    await expect(nostrApi.bunkerConnect('bunker://x')).rejects.toBe(
      'Remote signer error: timeout'
    );
  });
});
