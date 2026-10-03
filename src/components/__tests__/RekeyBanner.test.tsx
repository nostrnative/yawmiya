import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { rekeyPendingKey } from '@/lib/groups';
import { RekeyBanner } from '../RekeyBanner';

const ME = 'a'.repeat(64);

vi.mock('@/lib/store', () => {
  const state = { activePubkey: 'a'.repeat(64), accounts: {} };
  return { useAppStore: () => state };
});

function renderWith(pending: string[] | undefined) {
  const client = new QueryClient();
  if (pending) client.setQueryData(rekeyPendingKey(ME), pending);
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/']}>
        <Routes>
          <Route path='/' element={<RekeyBanner />} />
          <Route
            path='/settings/private-calendars'
            element={<p>Private Calendars page</p>}
          />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  );
}

describe('RekeyBanner', () => {
  it('stays hidden until a sync reports a re-keyed calendar', () => {
    renderWith(undefined);
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    renderWith([]);
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('links to Private Calendars, which checks invites on open', async () => {
    renderWith(['g'.repeat(64)]);
    expect(
      screen.getByText('A shared calendar was re-keyed.')
    ).toBeInTheDocument();
    await userEvent.click(
      screen.getByRole('button', { name: 'Check invites' })
    );
    expect(screen.getByText('Private Calendars page')).toBeInTheDocument();
  });
});
