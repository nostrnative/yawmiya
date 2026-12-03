import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, waitFor, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { invoke } from '@tauri-apps/api/core';
import Calendar from '../Calendar';
import { useAppStore } from '@/lib/store';

const ME = 'a'.repeat(64);
const mockInvoke = vi.mocked(invoke);

function calendarFetches() {
  return mockInvoke.mock.calls.filter(
    ([cmd]) => cmd === 'fetch_calendar_events'
  ).length;
}

/** Fetch count once no new fetch has started for 100 ms. */
async function settledFetchCount() {
  for (;;) {
    const count = calendarFetches();
    await act(() => new Promise((resolve) => setTimeout(resolve, 100)));
    if (calendarFetches() === count) return count;
  }
}

describe('Calendar mobile navigation', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockInvoke.mockImplementation(async (cmd) => {
      if (cmd === 'fetch_group_events') return { events: [], deleted: [] };
      return [];
    });
    const s = useAppStore.getState();
    for (const pk of Object.keys(s.accounts)) s.removeAccount(pk);
    s.addAccount({
      pubkey: ME,
      signerRef: `keyref:${ME}`,
      clientRef: null,
      signerType: 'local',
      remoteSignerUri: null,
    });
    useAppStore.getState().setRelays(['wss://relay.example']);
    useAppStore.getState().setCalendarView('month');
    useAppStore.getState().setCurrentDateISO('2026-06-15T12:00:00.000Z');
  });

  it('fetches once per month switch from the mobile chevrons', async () => {
    const qc = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <Calendar />
        </MemoryRouter>
      </QueryClientProvider>
    );
    const user = userEvent.setup();

    await waitFor(() => expect(calendarFetches()).toBeGreaterThan(0));
    let before = await settledFetchCount();

    for (const label of ['Next', 'Next', 'Previous']) {
      await user.click(screen.getByRole('button', { name: label }));
      const after = await settledFetchCount();
      // 'Previous' returns to a month fetched less than staleTime ago.
      expect(after - before).toBe(label === 'Previous' ? 0 : 1);
      before = after;
    }
  });
});
