// What must never be tracked in this repository. A local Redis started from the repo root writes
// dump.rdb there; one was committed once, with session keys from a test stack in it (regression).
import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';

const tracked = (...patterns: string[]): string[] =>
  execFileSync('git', ['ls-files', '--', ...patterns], { encoding: 'utf8' }).split('\n').filter(Boolean);

describe('the repository tree', () => {
  it('tracks no Redis dump or append-only file', () => {
    expect(tracked(':(top,glob)**/*.rdb', ':(top,glob)**/*.aof', ':(top,glob)**/appendonlydir/**')).toEqual([]);
  });
});
