import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { IdentitySettings } from '../IdentitySettings';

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

const NPUB = 'npub1example';
const BUNKER = `bunker://${'b'.repeat(64)}?relay=wss://relay.nsec.app&secret=topsecret`;

describe('IdentitySettings', () => {
  it('shows and reveals the private key for local accounts', async () => {
    render(
      <IdentitySettings userNpub={NPUB} nsec='nsec1local' onBack={() => {}} />
    );
    const field = screen.getByLabelText('Private key') as HTMLInputElement;
    expect(field.type).toBe('password');
    expect(field.value).toBe('nsec1local');
    await userEvent.click(
      screen.getByRole('button', { name: /show private key/i })
    );
    expect(field.type).toBe('text');
    expect(screen.queryByText(/remote signer/i)).not.toBeInTheDocument();
  });

  it('never renders the bunker secret and hides the nsec field for remote signers', () => {
    render(
      <IdentitySettings userNpub={NPUB} nsec={BUNKER} onBack={() => {}} />
    );
    expect(screen.getByText('Remote signer (NIP-46)')).toBeInTheDocument();
    expect(screen.getByText(/relay.nsec.app/)).toBeInTheDocument();
    const field = screen.getByLabelText('Bunker URL') as HTMLInputElement;
    expect(field.value.startsWith('bunker://')).toBe(true);
    expect(field.value).not.toContain('topsecret');
    expect(screen.queryByLabelText('Private key')).not.toBeInTheDocument();
    expect(document.body.textContent).not.toContain('topsecret');
  });

  it('copies the npub', async () => {
    const write = vi.spyOn(navigator.clipboard, 'writeText');
    render(
      <IdentitySettings userNpub={NPUB} nsec='nsec1local' onBack={() => {}} />
    );
    await userEvent.click(
      screen.getByRole('button', { name: /copy public key/i })
    );
    expect(write).toHaveBeenCalledWith(NPUB);
  });
});
