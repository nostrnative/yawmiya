import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import LoginForm from '../LoginForm';
import { useAppStore } from '@/lib/store';
import { nostrApi } from '@/lib/api';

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

const api = vi.mocked(nostrApi);
const PK = 'a'.repeat(64);
const BUNKER = `bunker://${'b'.repeat(64)}?relay=wss://relay.nsec.app&secret=s3cr3t`;
const CANONICAL = `bunker://${'b'.repeat(64)}?relay=wss://relay.nsec.app`;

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
  const s = useAppStore.getState();
  for (const pk of Object.keys(s.accounts)) s.removeAccount(pk);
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
    const acct = useAppStore.getState().accounts[PK];
    expect(acct.nsec).toBe('nsec1abc');
    expect(acct.clientNsec).toBeNull();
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

  it('generates a fresh identity', async () => {
    api.generateNsec.mockResolvedValue('nsec1fresh');
    api.verifyNsec.mockResolvedValue(PK);
    renderForm();
    await userEvent.click(
      screen.getByRole('button', { name: /generate new identity/i })
    );
    await waitFor(() => expect(useAppStore.getState().activePubkey).toBe(PK));
    expect(useAppStore.getState().accounts[PK].nsec).toBe('nsec1fresh');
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
    const acct = useAppStore.getState().accounts[PK];
    expect(acct.nsec).toBe(CANONICAL);
    expect(acct.clientNsec).toBe('nsec1client');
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
    const acct = useAppStore.getState().accounts[PK];
    expect(acct.nsec).toBe(CANONICAL);
    expect(acct.clientNsec).toBe('nsec1client');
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
