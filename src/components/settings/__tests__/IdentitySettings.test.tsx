import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { IdentitySettings, IdentityAccount } from '../IdentitySettings';
import { secretsApi } from '@/lib/secrets';

vi.mock('../shared', () => ({
  SettingPage: ({
    title,
    children,
  }: {
    title: string;
    children: React.ReactNode;
  }) => (
    <section>
      <h1>{title}</h1>
      {children}
    </section>
  ),
}));

vi.mock('@/lib/secrets', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/secrets')>();
  return {
    ...actual,
    secretsApi: { ...actual.secretsApi, revealNsec: vi.fn() },
  };
});

const reveal = vi.mocked(secretsApi.revealNsec);
const NPUB = 'npub1example';
const PK = 'a'.repeat(64);
const CANONICAL = `bunker://${'b'.repeat(64)}?relay=wss://relay.nsec.app`;

const local: IdentityAccount = {
  pubkey: PK,
  nsec: `keyref:${PK}`,
  signerType: 'local',
  remoteSignerUri: null,
};

const bunker: IdentityAccount = {
  pubkey: PK,
  nsec: `keyref:${PK}`,
  signerType: 'bunker',
  remoteSignerUri: CANONICAL,
};

function renderPage(
  account: IdentityAccount | null,
  displayName?: string | null
) {
  return render(
    <IdentitySettings
      userNpub={NPUB}
      account={account}
      displayName={displayName}
      onBack={() => {}}
    />
  );
}

describe('IdentitySettings', () => {
  beforeEach(() => {
    reveal.mockReset();
  });

  it('fetches the private key from secure storage only when asked', async () => {
    reveal.mockResolvedValue('nsec1revealed');
    renderPage(local);
    const field = screen.getByLabelText('Private key') as HTMLInputElement;
    expect(field.type).toBe('password');
    expect(field.value).not.toContain('nsec1');
    expect(field.value).not.toContain('keyref:');
    expect(reveal).not.toHaveBeenCalled();

    await userEvent.click(
      screen.getByRole('button', { name: /show private key/i })
    );
    await waitFor(() => expect(field.type).toBe('text'));
    expect(field.value).toBe('nsec1revealed');
    expect(reveal).toHaveBeenCalledWith(PK, undefined);
    expect(screen.queryByText(/remote signer/i)).not.toBeInTheDocument();
  });

  it('names the account in the native reveal dialog', async () => {
    reveal.mockResolvedValue('nsec1revealed');
    renderPage(local, 'Alice');
    await userEvent.click(
      screen.getByRole('button', { name: /show private key/i })
    );
    await waitFor(() => expect(reveal).toHaveBeenCalledWith(PK, 'Alice'));
  });

  it('copies the revealed key, asking secure storage once', async () => {
    reveal.mockResolvedValue('nsec1revealed');
    const write = vi.spyOn(navigator.clipboard, 'writeText');
    renderPage(local);
    const copy = screen.getByRole('button', { name: /copy private key/i });
    await userEvent.click(copy);
    await waitFor(() => expect(write).toHaveBeenCalledWith('nsec1revealed'));
    await userEvent.click(copy);
    expect(reveal).toHaveBeenCalledTimes(1);
  });

  it('stays hidden when the user cancels the native confirmation', async () => {
    reveal.mockRejectedValue('Cancelled');
    renderPage(local);
    await userEvent.click(
      screen.getByRole('button', { name: /show private key/i })
    );
    await waitFor(() => expect(reveal).toHaveBeenCalled());
    const field = screen.getByLabelText('Private key') as HTMLInputElement;
    expect(field.type).toBe('password');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('shows storage errors', async () => {
    reveal.mockRejectedValue('No private key is stored for this account');
    renderPage(local);
    await userEvent.click(
      screen.getByRole('button', { name: /show private key/i })
    );
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'No private key is stored'
    );
  });

  it('uses a not-yet-migrated raw key without calling Rust', async () => {
    renderPage({ ...local, nsec: 'nsec1legacy' });
    await userEvent.click(
      screen.getByRole('button', { name: /show private key/i })
    );
    const field = screen.getByLabelText('Private key') as HTMLInputElement;
    await waitFor(() => expect(field.value).toBe('nsec1legacy'));
    expect(reveal).not.toHaveBeenCalled();
  });

  it('shows the redacted remote signer and no key field for bunkers', () => {
    renderPage(bunker);
    expect(screen.getByText('Remote signer (NIP-46)')).toBeInTheDocument();
    expect(screen.getByText(/relay.nsec.app/)).toBeInTheDocument();
    const field = screen.getByLabelText('Bunker URL') as HTMLInputElement;
    expect(field.value).toBe(CANONICAL);
    expect(screen.queryByLabelText('Private key')).not.toBeInTheDocument();
    expect(document.body.innerHTML).not.toContain('keyref:');
  });

  it('copies the npub', async () => {
    const write = vi.spyOn(navigator.clipboard, 'writeText');
    renderPage(local);
    await userEvent.click(
      screen.getByRole('button', { name: /copy public key/i })
    );
    expect(write).toHaveBeenCalledWith(NPUB);
  });
});
