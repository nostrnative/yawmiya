import { useState } from 'react';
import { Loader2, Send } from 'lucide-react';
import { nostrApi, type BroadcastSummary } from '@/lib/api';
import { useAppStore } from '@/lib/store';
import { remoteSignerRelays, uniqueRelays } from '@/lib/relays';
import ConfirmationModal from '../shared/ConfirmationModal';

function plural(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? '' : 's'}`;
}

/**
 * "9 relays already up to date · sent 37 events to 3 relays · 2 relays
 * failed": each relay is sent only the events it was missing.
 */
function describeBroadcast(summary: BroadcastSummary): string {
  if (summary.eventsFound === 0) {
    return 'No calendar events found on your relays.';
  }
  const ok = summary.relays.filter((r) => r.failed === 0);
  const upToDate = ok.filter((r) => r.sent === 0).length;
  const updated = ok.filter((r) => r.sent > 0);
  const failed = summary.relays.length - ok.length;
  const sentEvents = updated.reduce((total, r) => total + r.sent, 0);
  const parts: string[] = [];
  if (upToDate > 0) {
    parts.push(`${plural(upToDate, 'relay')} already up to date`);
  }
  if (updated.length > 0) {
    parts.push(
      `sent ${plural(sentEvents, 'event')} to ${plural(updated.length, 'relay')}`
    );
  }
  if (failed > 0) {
    parts.push(`${plural(failed, 'relay')} failed`);
  }
  const line = parts.join(' · ');
  return line.charAt(0).toUpperCase() + line.slice(1);
}

/**
 * Copies the active account's own signed calendar events from every relay it
 * knows (plus its remote signer's relays) to the relays in its list missing
 * them. Runs only on an explicit, confirmed click: it publishes to external
 * relays.
 */
export function BroadcastEventsSection() {
  const activePubkey = useAppStore((s) => s.activePubkey);
  const account = useAppStore((s) =>
    s.activePubkey ? s.accounts[s.activePubkey] : undefined
  );
  const getAllRelays = useAppStore((s) => s.getAllRelays);
  const [confirming, setConfirming] = useState(false);
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<string | null>(null);
  const [incomplete, setIncomplete] = useState<string[]>([]);

  const targets = account?.relays ?? [];

  const broadcast = async () => {
    setConfirming(false);
    if (!activePubkey || !account) return;
    setRunning(true);
    setResult(null);
    setIncomplete([]);
    try {
      const sources = uniqueRelays([
        ...getAllRelays(),
        ...remoteSignerRelays(account.remoteSignerUri),
      ]);
      const summary = await nostrApi.broadcastAccountEvents(
        activePubkey,
        sources,
        targets
      );
      setResult(describeBroadcast(summary));
      if (summary.eventsFound > 0) {
        setIncomplete(
          summary.relays
            .filter((r) => r.failed > 0)
            .map((r) => `${r.relay}: ${r.accepted}/${r.sent}`)
        );
      }
    } catch (e) {
      setResult(`Broadcast failed: ${e instanceof Error ? e.message : e}`);
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className='space-y-2 py-2'>
      <ConfirmationModal
        isOpen={confirming}
        title='Broadcast events?'
        description={`This checks the ${targets.length} relays in your list and publishes copies of your signed calendar events, RSVPs, deletions and relay lists only to the relays missing them. Nothing is re-signed.`}
        confirmLabel='Broadcast'
        variant='warning'
        onConfirm={broadcast}
        onCancel={() => setConfirming(false)}
      />
      <button
        onClick={() => setConfirming(true)}
        disabled={running || !activePubkey || targets.length === 0}
        className='flex w-full items-center justify-center gap-2 rounded-2xl bg-zinc-100 py-3 font-bold text-zinc-900 transition-colors hover:bg-zinc-200 disabled:opacity-50 dark:bg-zinc-800 dark:text-zinc-100 dark:hover:bg-zinc-700'
      >
        {running ? (
          <Loader2 size={16} className='animate-spin' />
        ) : (
          <Send size={16} />
        )}{' '}
        {running ? 'Broadcasting…' : 'Broadcast events'}
      </button>
      <p className='text-center text-xs text-zinc-500'>
        Copy your calendar events to relays missing them
      </p>
      {result && (
        <p role='status' className='text-center text-xs font-medium'>
          {result}
        </p>
      )}
      {incomplete.length > 0 && (
        <ul className='space-y-0.5 text-center text-[11px] text-zinc-400'>
          {incomplete.map((line) => (
            <li key={line} className='truncate'>
              {line}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
