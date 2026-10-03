import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { GroupInvite, GroupSummary } from '@/lib/api';
import { GroupSettings } from '../GroupSettings';

const ME = 'a'.repeat(64);
const ALICE = 'b'.repeat(64);
const BOB = 'c'.repeat(64);

const api = vi.hoisted(() => ({
  listGroups: vi.fn(),
  listGroupInvites: vi.fn(),
  checkGroupInvites: vi.fn(),
  acceptGroupInvite: vi.fn(),
  declineGroupInvite: vi.fn(),
  removeGroupMember: vi.fn(),
  leaveGroup: vi.fn(),
  createGroup: vi.fn(),
  inviteGroupMembers: vi.fn(),
  fetchProfiles: vi.fn(),
}));

vi.mock('@/lib/api', () => ({ nostrApi: api }));

vi.mock('@/lib/store', () => {
  const state = {
    activePubkey: 'a'.repeat(64),
    accounts: { ['a'.repeat(64)]: { nsec: 'nsec1me' } },
    getAllRelays: () => ['wss://relay.example'],
  };
  return { useAppStore: () => state };
});

vi.mock('@/components/ContactSelector', () => ({
  default: () => <div data-testid='contact-selector' />,
}));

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

const team: GroupSummary = {
  group_pk: 'd'.repeat(64),
  name: 'Team',
  personal: false,
  epoch: 0,
  members: [
    { pubkey: ME, role: 'admin' },
    { pubkey: BOB, role: 'member' },
  ],
  is_admin: true,
  created_at_ms: 2,
};

const personal: GroupSummary = {
  ...team,
  group_pk: 'e'.repeat(64),
  name: 'Personal',
  personal: true,
  members: [{ pubkey: ME, role: 'admin' }],
  created_at_ms: 1,
};

const invite: GroupInvite = {
  id: 'wrap-1',
  group_pk: 'f'.repeat(64),
  name: 'Book club',
  invited_by: ALICE,
  epoch: 0,
  received_at: 1,
};

function renderPage() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <GroupSettings onBack={() => {}} />
    </QueryClientProvider>
  );
}

describe('GroupSettings', () => {
  beforeEach(() => {
    api.listGroups.mockResolvedValue([team, personal]);
    api.listGroupInvites.mockResolvedValue([invite]);
    api.checkGroupInvites.mockResolvedValue({
      invites: [invite],
      scanned: 1,
      remaining: 0,
    });
    api.fetchProfiles.mockResolvedValue([
      { pubkey: ALICE, display_name: 'Alice' },
      { pubkey: BOB, name: 'bob' },
    ]);
    api.acceptGroupInvite.mockResolvedValue(team);
    api.removeGroupMember.mockResolvedValue(team);
  });

  it('lists calendars personal-first and shows pending invites by name', async () => {
    renderPage();
    expect(await screen.findByText('Book club')).toBeInTheDocument();
    expect(await screen.findByText('Invited by Alice')).toBeInTheDocument();
    const names = screen
      .getAllByText(/^(Personal|Team)$/)
      .map((n) => n.textContent);
    expect(names).toEqual(['Personal', 'Team']);
    expect(screen.getByText('Admin · 2 members')).toBeInTheDocument();
  });

  it('checks for invites once on open and offers to continue a backlog', async () => {
    api.listGroupInvites.mockResolvedValue([]);
    api.checkGroupInvites
      .mockResolvedValueOnce({ invites: [], scanned: 20, remaining: 11 })
      .mockResolvedValueOnce({ invites: [invite], scanned: 11, remaining: 0 });
    renderPage();
    const more = await screen.findByRole('button', {
      name: 'Check more (11 left)',
    });
    expect(api.checkGroupInvites).toHaveBeenCalledTimes(1);
    await userEvent.click(more);
    expect(await screen.findByText('Book club')).toBeInTheDocument();
    expect(api.checkGroupInvites).toHaveBeenCalledTimes(2);
    expect(
      screen.getByRole('button', { name: 'Check invites' })
    ).toBeInTheDocument();
  });

  it('accepts an invite through the backend', async () => {
    renderPage();
    await userEvent.click(
      await screen.findByRole('button', { name: /accept/i })
    );
    await waitFor(() =>
      expect(api.acceptGroupInvite).toHaveBeenCalledWith(
        'nsec1me',
        ['wss://relay.example'],
        'wrap-1',
        undefined
      )
    );
  });

  it('asks for confirmation before removing a member (key rotation)', async () => {
    renderPage();
    await userEvent.click(await screen.findByText('Team'));
    await userEvent.click(
      await screen.findByRole('button', { name: /remove member/i })
    );
    expect(screen.getByText('Remove member?')).toBeInTheDocument();
    expect(api.removeGroupMember).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Remove' }));
    await waitFor(() =>
      expect(api.removeGroupMember).toHaveBeenCalledWith(
        'nsec1me',
        ['wss://relay.example'],
        team.group_pk,
        BOB,
        undefined
      )
    );
  });

  it('shows backend errors instead of failing silently', async () => {
    api.acceptGroupInvite.mockRejectedValue(new Error('No relay accepted'));
    renderPage();
    await userEvent.click(
      await screen.findByRole('button', { name: /accept/i })
    );
    expect(await screen.findByText('No relay accepted')).toBeInTheDocument();
  });
});
