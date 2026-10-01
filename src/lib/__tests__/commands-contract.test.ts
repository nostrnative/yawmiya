/**
 * Contract test: every Tauri command the frontend invokes must be registered
 * in the Rust invoke handler, and vice versa. Catches typos and forgotten
 * registrations at unit-test time instead of at runtime on a device.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

const ROOT = resolve(__dirname, '../../..');

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      if (entry === '__tests__' || entry === 'test') continue;
      walk(full, out);
    } else if (/\.(ts|tsx)$/.test(entry) && !/\.test\./.test(entry)) {
      out.push(full);
    }
  }
  return out;
}

function frontendCommands(): Set<string> {
  const names = new Set<string>();
  for (const file of walk(join(ROOT, 'src'))) {
    const src = readFileSync(file, 'utf8');
    for (const m of src.matchAll(
      /invoke(?:<[^>]*>)?\(\s*['"]([a-z0-9_]+)['"]/g
    )) {
      names.add(m[1]);
    }
  }
  return names;
}

function rustCommands(): Set<string> {
  const lib = readFileSync(join(ROOT, 'src-tauri/src/lib.rs'), 'utf8');
  const block = lib.match(/generate_handler!\[([\s\S]*?)\]\)/);
  if (!block) throw new Error('generate_handler! block not found in lib.rs');
  const names = new Set<string>();
  for (const line of block[1].split('\n')) {
    const m = line.trim().match(/^(?:[a-z_]+::)*([a-z0-9_]+),?$/);
    if (m) names.add(m[1]);
  }
  return names;
}

describe('frontend ↔ Rust command contract', () => {
  const fe = frontendCommands();
  const rs = rustCommands();

  it('finds commands on both sides', () => {
    expect(fe.size).toBeGreaterThan(20);
    expect(rs.size).toBeGreaterThan(20);
  });

  it('every invoked command is registered in Rust', () => {
    const missing = [...fe].filter((c) => !rs.has(c)).sort();
    expect(missing).toEqual([]);
  });

  it('every registered Rust command is used by the frontend', () => {
    const unused = [...rs].filter((c) => !fe.has(c)).sort();
    expect(unused).toEqual([]);
  });

  it('includes the NIP-46 remote signer commands', () => {
    for (const cmd of [
      'bunker_connect',
      'bunker_disconnect',
      'bunker_take_auth_urls',
      'nostrconnect_start',
      'nostrconnect_poll',
      'nostrconnect_cancel',
    ]) {
      expect(fe.has(cmd), cmd).toBe(true);
      expect(rs.has(cmd), cmd).toBe(true);
    }
  });
});
