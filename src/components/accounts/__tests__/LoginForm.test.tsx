import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import LoginForm from '../LoginForm';
import { discoverAccountRelays, useAppStore } from '@/lib/store';
import { nostrApi } from '@/lib/api';
import { secretsApi, StoredAccount } from '@/lib/secrets';

vi.mock('@/lib/api', () => ({
  nostrApi: {
    verifyNsec: vi.fn(),
    generateNsec: vi.fn(),
    bunkerConnect: vi.fn(),
    bunkerTakeAuthUrls: vi.fn(async () => []),
    nostrConnectStart: vi.fn(),
    nostrConnectPoll: vi.fn(),
    nostrConnectCancel: vi.fn(async () => undefined),
  },
}));

vi.mock('@/lib/store', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/store')>();
  return { ...actual, discoverAccountRelays: vi.fn(async () => false) };
});

vi.mock('@/lib/secrets', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/secrets')>();
  return {
    ...actual,
    forgetAccountSecrets: vi.fn(async () => undefined),
    secretsApi: {
      storeAccount: vi.fn(),
      generateAccount: vi.fn(),
      deleteAccount: vi.fn(),
      revealNsec: vi.fn(),
    },
  };
});

const api = vi.mocked(nostrApi);
const secrets = vi.mocked(secretsApi);
const PK = 'a'.repeat(64);
const BUNKER = `bunker://${'b'.repeat(64)}?relay=wss://relay.nsec.app&secret=s3cr3t`;
const CANONICAL = `bunker://${'b'.repeat(64)}?relay=wss://relay.nsec.app`;

/** Mirrors `secrets_store_account`: secrets in, handles out. */
async function fakeStore(
  signer: string,
  clientSecret?: string | null,
  pubkey?: string | null
): Promise<StoredAccount> {
  const pk = pubkey ?? PK;
  const bunker = signer.startsWith('bunker://');
  return {
    pubkey: pk,
    signerRef: `keyref:${pk}`,
    clientRef: clientSecret ? `keyref:${pk}:client` : null,
    signerType: bunker ? 'bunker' : 'local',
    remoteSignerUri: bunker ? CANONICAL : null,
  };
}

function renderForm(
  props: Partial<React.ComponentProps<typeof LoginForm>> = {}
) {
  const qc = new QueryClient();
  return render(
    <QueryClientProvider client={qc}>
      <LoginForm {...props} />
    </QueryClientProvider>
  );
}

function resetStore() {
  secrets.storeAccount.mockImplementation(fakeStore);
  secrets.deleteAccount.mockResolvedValue(undefined);
  const s = useAppStore.getState();
  for (const pk of Object.keys(s.accounts)) s.removeAccount(pk);
}

/** Persisted + in-memory store state must only ever hold handles. */
function expectNoSecretsInStore() {
  const persisted = window.localStorage.getItem('calendar-storage') ?? '';
  const memory = JSON.stringify(useAppStore.getState().accounts);
  for (const text of [persisted, memory]) {
    expect(text).not.toMatch(/nsec1|s3cr3t|bunker:\/\//);
  }
}

describe('LoginForm', () => {
  beforeEach(() => {
    resetStore();
    api.bunkerTakeAuthUrls.mockResolvedValue([]);
  });

  it('logs in with a private key', async () => {
    api.verifyNsec.mockResolvedValue(PK);
    const onSuccess = vi.fn();
    renderForm({ onSuccess });

    await userEvent.type(screen.getByLabelText(/private key/i), ' nsec1abc ');
    await userEvent.click(
      screen.getByRole('button', { name: /connect identity/i })
    );

    await waitFor(() => expect(onSuccess).toHaveBeenCalled());
    expect(api.verifyNsec).toHaveBeenCalledWith('nsec1abc');
    expect(secrets.storeAccount).toHaveBeenCalledWith(
      'nsec1abc',
      undefined,
      PK
    );
    const acct = useAppStore.getState().accounts[PK];
    expect(acct.nsec).toBe(`keyref:${PK}`);
    expect(acct.clientNsec).toBeNull();
    expect(acct.signerType).toBe('local');
    expectNoSecretsInStore();
  });

  it('a re-login to the active account keeps its relays and rediscovers them', async () => {
    useAppStore.getState().addAccount(await fakeStore('nsec1abc', null, PK));
    useAppStore.getState().setRelays(['wss://nostr.oxtr.dev']);
    vi.mocked(discoverAccountRelays).mockClear();
    api.verifyNsec.mockResolvedValue(PK);
    const onSuccess = vi.fn();
    renderForm({ onSuccess });

    await userEvent.type(screen.getByLabelText(/private key/i), 'nsec1abc');
    await userEvent.click(
      screen.getByRole('button', { name: /connect identity/i })
    );

    await waitFor(() => expect(onSuccess).toHaveBeenCalled());
    expect(useAppStore.getState().accounts[PK].relays).toEqual([
      'wss://nostr.oxtr.dev',
    ]);
    expect(discoverAccountRelays).toHaveBeenCalledWith(PK);
  });

  it('does not log in when secure storage refuses the key', async () => {
    api.verifyNsec.mockResolvedValue(PK);
    secrets.storeAccount.mockRejectedValue('keychain write: denied');
    const onSuccess = vi.fn();
    renderForm({ onSuccess });
    await userEvent.type(screen.getByLabelText(/private key/i), 'nsec1abc');
    await userEvent.click(
      screen.getByRole('button', { name: /connect identity/i })
    );
    expect(await screen.findByRole('alert')).toHaveTextContent('denied');
    expect(onSuccess).not.toHaveBeenCalled();
    expect(useAppStore.getState().activePubkey).toBeNull();
  });

  it('shows backend errors for a bad key', async () => {
    api.verifyNsec.mockRejectedValue(
      new Error('Invalid private key: checksum')
    );
    renderForm();
    await userEvent.type(screen.getByLabelText(/private key/i), 'nsec1bad');
    await userEvent.click(
      screen.getByRole('button', { name: /connect identity/i })
    );
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Invalid private key'
    );
    expect(useAppStore.getState().activePubkey).toBeNull();
  });

  it('generates a fresh identity without the key reaching the UI', async () => {
    secrets.generateAccount.mockResolvedValue(await fakeStore('nsec1x'));
    renderForm();
    await userEvent.click(
      screen.getByRole('button', { name: /generate new identity/i })
    );
    await waitFor(() => expect(useAppStore.getState().activePubkey).toBe(PK));
    expect(useAppStore.getState().accounts[PK].nsec).toBe(`keyref:${PK}`);
    expect(api.generateNsec).not.toHaveBeenCalled();
    expect(api.verifyNsec).not.toHaveBeenCalled();
    expect(screen.getByLabelText(/private key/i)).toHaveValue('');
    expectNoSecretsInStore();
  });

  it('redirects a bunker URL pasted into the key field to the bunker tab', async () => {
    renderForm();
    await userEvent.type(screen.getByLabelText(/private key/i), BUNKER);
    await userEvent.click(
      screen.getByRole('button', { name: /connect identity/i })
    );
    expect(screen.getByRole('tab', { name: /bunker url/i })).toHaveAttribute(
      'aria-selected',
      'true'
    );
    expect(screen.getByLabelText(/bunker url/i)).toHaveValue(BUNKER);
    expect(api.verifyNsec).not.toHaveBeenCalled();
  });

  it('connects to a bunker and persists the canonical URI + client key', async () => {
    api.generateNsec.mockResolvedValue('nsec1client');
    api.bunkerConnect.mockResolvedValue({
      user_pubkey: PK,
      bunker_uri: CANONICAL,
      client_nsec: 'nsec1client',
    });
    const onSuccess = vi.fn();
    renderForm({ onSuccess, initialMode: 'bunker' });

    await userEvent.type(screen.getByLabelText(/bunker url/i), BUNKER);
    await userEvent.click(
      screen.getByRole('button', { name: /connect to signer/i })
    );

    await waitFor(() => expect(onSuccess).toHaveBeenCalled());
    expect(api.bunkerConnect).toHaveBeenCalledWith(BUNKER, 'nsec1client');
    expect(secrets.storeAccount).toHaveBeenCalledWith(
      CANONICAL,
      'nsec1client',
      PK
    );
    const acct = useAppStore.getState().accounts[PK];
    expect(acct.nsec).toBe(`keyref:${PK}`);
    expect(acct.clientNsec).toBe(`keyref:${PK}:client`);
    expect(acct.signerType).toBe('bunker');
    expect(acct.remoteSignerUri).toBe(CANONICAL);
  });

  it('rejects non-bunker input on the bunker tab without calling the backend', async () => {
    renderForm({ initialMode: 'bunker' });
    await userEvent.type(
      screen.getByLabelText(/bunker url/i),
      'nsec1notabunker'
    );
    await userEvent.click(
      screen.getByRole('button', { name: /connect to signer/i })
    );
    expect(await screen.findByRole('alert')).toHaveTextContent('bunker://');
    expect(api.bunkerConnect).not.toHaveBeenCalled();
  });

  it('shows the signer error when the handshake fails', async () => {
    api.generateNsec.mockResolvedValue('nsec1client');
    api.bunkerConnect.mockRejectedValue(
      'Timed out waiting for the remote signer to approve the connection.'
    );
    renderForm({ initialMode: 'bunker' });
    await userEvent.type(screen.getByLabelText(/bunker url/i), BUNKER);
    await userEvent.click(
      screen.getByRole('button', { name: /connect to signer/i })
    );
    expect(await screen.findByRole('alert')).toHaveTextContent('Timed out');
    expect(useAppStore.getState().activePubkey).toBeNull();
  });

  it('pairs via QR code and polls until the signer connects', async () => {
    api.nostrConnectStart.mockResolvedValue({
      token: 'tok',
      uri: 'nostrconnect://client?relay=wss://relay.nsec.app',
      client_nsec: 'nsec1client',
    });
    api.nostrConnectPoll
      .mockResolvedValueOnce({ status: 'pending' })
      .mockResolvedValue({
        status: 'connected',
        user_pubkey: PK,
        bunker_uri: CANONICAL,
        client_nsec: 'nsec1client',
      });
    const onSuccess = vi.fn();
    renderForm({ onSuccess, initialMode: 'qr' });

    expect(await screen.findByTestId('nostrconnect-qr')).toBeInTheDocument();
    await waitFor(() => expect(onSuccess).toHaveBeenCalled(), {
      timeout: 5000,
    });
    expect(secrets.storeAccount).toHaveBeenCalledWith(
      CANONICAL,
      'nsec1client',
      PK
    );
    const acct = useAppStore.getState().accounts[PK];
    expect(acct.nsec).toBe(`keyref:${PK}`);
    expect(acct.clientNsec).toBe(`keyref:${PK}:client`);
  });

  it('offers a retry when pairing fails', async () => {
    api.nostrConnectStart.mockResolvedValue({
      token: 'tok',
      uri: 'nostrconnect://client?relay=wss://relay.nsec.app',
      client_nsec: 'nsec1client',
    });
    api.nostrConnectPoll.mockResolvedValue({
      status: 'failed',
      error: 'No signer connected',
    });
    renderForm({ initialMode: 'qr' });
    expect(
      await screen.findByRole('alert', {}, { timeout: 5000 })
    ).toHaveTextContent('No signer connected');
    expect(
      screen.getByRole('button', { name: /generate a new code/i })
    ).toBeInTheDocument();
  });
});

describe('LoginForm auth_url handling', () => {
  beforeEach(resetStore);

  it('opens https auth urls during a bunker handshake and ignores unsafe ones', async () => {
    const { open } = await import('@tauri-apps/plugin-shell');
    api.generateNsec.mockResolvedValue('nsec1client');
    api.bunkerTakeAuthUrls.mockResolvedValue([
      'https://nsec.app/confirm',
      'file:///etc/passwd',
    ]);
    let resolveConnect: (c: {
      user_pubkey: string;
      bunker_uri: string;
      client_nsec: string;
    }) => void = () => {};
    api.bunkerConnect.mockImplementation(
      () => new Promise((resolve) => (resolveConnect = resolve))
    );
    renderForm({ initialMode: 'bunker' });
    await userEvent.type(screen.getByLabelText(/bunker url/i), BUNKER);
    await userEvent.click(
      screen.getByRole('button', { name: /connect to signer/i })
    );
    await waitFor(
      () =>
        expect(api.bunkerTakeAuthUrls).toHaveBeenCalledWith({
          clientNsec: 'nsec1client',
        }),
      { timeout: 3000 }
    );
    await waitFor(() =>
      expect(open).toHaveBeenCalledWith('https://nsec.app/confirm')
    );
    expect(open).not.toHaveBeenCalledWith('file:///etc/passwd');
    resolveConnect({
      user_pubkey: PK,
      bunker_uri: CANONICAL,
      client_nsec: 'nsec1client',
    });
    await waitFor(() => expect(useAppStore.getState().activePubkey).toBe(PK));
  });
});
