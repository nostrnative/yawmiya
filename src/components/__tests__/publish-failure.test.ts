import { describe, it, expect } from 'vitest';
import { classifySignerError } from '@/lib/signer';

// The calendar's publish-failure banner branches on this classification.
// These are the exact messages the Rust NIP-46 layer produces.
describe('publish failure classification used by the calendar', () => {
  it.each([
    ['Remote signer error: user rejected the request', 'rejected'],
    [
      'Failed to publish event: Signer refused: user rejected the request',
      'rejected',
    ],
    ['Failed to publish event: blocked: not allowed', 'unavailable'],
    [
      'Remote signer error: unauthorized: invalid or already used secret',
      'rejected',
    ],
    [
      'The remote signer did not respond in time. Make sure your signer app is open and online, then try again.',
      'unavailable',
    ],
    [
      'Timed out waiting for the remote signer to approve the connection.',
      'unavailable',
    ],
  ])('%s -> %s', (msg, kind) => {
    expect(classifySignerError(msg)).toBe(kind);
  });
});
