import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { passing } from '@quad/core';

const at = (iso: string) => new Date(iso);
const now = at('2027-02-01T15:07:00Z');
const code = (n: number) => n.toString(16).padStart(32, '0');
const player = (id: string, over: Partial<passing.Passer> = {}): passing.Passer => ({ id, tenantId: 't1', on: true, minor: false, ...over });

describe('beacon codes', () => {
  it('are 32 hex characters made from 16 bytes', () => {
    const made = passing.codeFrom(Uint8Array.from({ length: 16 }, (_, i) => i * 17));
    expect(made).toBe('00112233445566778899aabbccddeeff');
    expect(passing.isCode(made)).toBe(true);
  });
  it('refuse too few bytes, and anything that is not a code', () => {
    expect(() => passing.codeFrom(new Uint8Array(15))).toThrow(RangeError);
    for (const bad of ['', 'xyz', code(1).toUpperCase().replace('0', 'G'), code(1) + '0', 7, null]) expect(passing.isCode(bad)).toBe(false);
  });
  it('are issued for this slot and the rest of a day after it', () => {
    const slots = passing.issueSlots(now);
    expect(slots).toHaveLength(passing.CODES_PER_ISSUE);
    expect(slots[0]?.toISOString()).toBe('2027-02-01T15:00:00.000Z');
    expect(slots[1]?.toISOString()).toBe('2027-02-01T15:15:00.000Z');
    expect(slots.at(-1)?.toISOString()).toBe('2027-02-02T14:45:00.000Z');
  });
  it('count while their slot lasts and two minutes either side, and no longer', () => {
    const slot = at('2027-02-01T15:00:00Z');
    expect(passing.codeGoodAt(slot, at('2027-02-01T14:58:00Z'))).toBe(true);
    expect(passing.codeGoodAt(slot, at('2027-02-01T14:57:59Z'))).toBe(false);
    expect(passing.codeGoodAt(slot, at('2027-02-01T15:16:59Z'))).toBe(true);
    expect(passing.codeGoodAt(slot, at('2027-02-01T15:17:00Z'))).toBe(false);
  });
});

describe('how long a code is kept', () => {
  it('outlives every report that could name it', () => {
    expect(passing.CODE_KEEP_MS).toBeGreaterThan(passing.HEARD_MAX_AGE_MS + passing.ROTATE_MS + passing.GRACE_MS);
  });
});

describe('what a phone may report', () => {
  it('is null unless it is a list', () => {
    expect(passing.cleanHeard({ code: code(1) }, now)).toBeNull();
    expect(passing.cleanHeard('x', now)).toBeNull();
  });
  it('keeps good entries and drops malformed, future and stale ones', () => {
    const kept = passing.cleanHeard(
      [
        { code: code(1), at: '2027-02-01T15:00:00Z' },
        { code: 'nope', at: '2027-02-01T15:00:00Z' },
        { code: code(2), at: 'yesterday-ish' },
        { code: code(3), at: '2027-02-01T15:10:00Z' }, // three minutes ahead of the server
        { code: code(4), at: '2027-01-31T15:06:59Z' }, // a day and a second old
        { code: code(5) },
        null,
        7,
      ],
      now,
    );
    expect(kept?.map((h) => h.code)).toEqual([code(1)]);
  });
  it('keeps one entry per code, the earliest', () => {
    const kept = passing.cleanHeard(
      [
        { code: code(1), at: '2027-02-01T15:05:00Z' },
        { code: code(1), at: '2027-02-01T15:01:00Z' },
      ],
      now,
    );
    expect(kept).toEqual([{ code: code(1), at: at('2027-02-01T15:01:00Z') }]);
  });
  it('stops at the cap', () => {
    const many = Array.from({ length: 500 }, (_, i) => ({ code: code(i + 1), at: now.toISOString() }));
    expect(passing.cleanHeard(many, now)).toHaveLength(passing.MAX_HEARD);
  });
  it('still takes an earlier time for a kept code once the cap is reached', () => {
    const full = Array.from({ length: passing.MAX_HEARD }, (_, i) => ({ code: code(i + 1), at: now.toISOString() }));
    const kept = passing.cleanHeard([...full, { code: code(1), at: '2027-02-01T15:01:00Z' }, { code: code(9999), at: now.toISOString() }], now);
    expect(kept).toHaveLength(passing.MAX_HEARD);
    expect(kept?.[0]).toEqual({ code: code(1), at: at('2027-02-01T15:01:00Z') });
  });
  it('allows a phone clock two minutes ahead, and not a millisecond more', () => {
    const ahead = (ms: number) => [{ code: code(1), at: now.getTime() + ms }];
    expect(passing.cleanHeard(ahead(passing.GRACE_MS), now)).toHaveLength(1);
    expect(passing.cleanHeard(ahead(passing.GRACE_MS + 1), now)).toHaveLength(0);
  });
});

describe('who passes whom', () => {
  it('two players of one campus who both have it on', () => {
    expect(passing.passProblem(player('a'), player('b'), false)).toBeNull();
  });
  it('never yourself, another campus, a minor, someone with it off, or a block', () => {
    expect(passing.passProblem(player('a'), player('a'), false)).toBe('self');
    expect(passing.passProblem(player('a'), player('b', { tenantId: 't2' }), false)).toBe('campus');
    expect(passing.passProblem(player('a'), player('b', { minor: true }), false)).toBe('minor');
    expect(passing.passProblem(player('a', { on: false }), player('b'), false)).toBe('off');
    expect(passing.passProblem(player('a'), player('b'), true)).toBe('blocked');
  });
  it('gives the same answer whoever heard whom', () => {
    const cases: [passing.Passer, passing.Passer, boolean][] = [
      [player('a'), player('b', { on: false }), false],
      [player('a', { minor: true }), player('b'), true],
      [player('a'), player('b'), true],
    ];
    for (const [a, b, blocked] of cases) expect(passing.passProblem(a, b, blocked)).toBe(passing.passProblem(b, a, blocked));
  });
  it('is stored once for the pair', () => {
    expect(passing.pair('b', 'a')).toEqual(['a', 'b']);
    expect(passing.pair('a', 'b')).toEqual(['a', 'b']);
  });
});

describe('when a pass is shown', () => {
  it('is the first bell at least an hour later, never the moment itself', () => {
    expect(passing.shownAt(at('2027-02-01T15:07:00Z')).toISOString()).toBe('2027-02-01T18:00:00.000Z');
    expect(passing.shownAt(at('2027-02-01T17:00:00Z')).toISOString()).toBe('2027-02-01T18:00:00.000Z');
    expect(passing.shownAt(at('2027-02-01T17:00:01Z')).toISOString()).toBe('2027-02-01T21:00:00.000Z');
  });
  it('always leaves the quiet hour', () => {
    for (let m = 0; m < 24 * 60; m += 7) {
      const heard = new Date(now.getTime() + m * 60_000);
      const gap = passing.shownAt(heard).getTime() - heard.getTime();
      expect(gap).toBeGreaterThanOrEqual(passing.QUIET_MS);
      expect(gap).toBeLessThanOrEqual(passing.QUIET_MS + passing.BELL_MS);
    }
  });
});

describe('the iPhone', () => {
  const ios = (file: string) => readFileSync(new URL(`../../../ios/${file}`, import.meta.url), 'utf8');
  it('offers and reads the same two ids as the server hands out', () => {
    const swift = ios('Afterclass/Passing.swift');
    expect(swift).toContain(`static let service = CBUUID(string: "${passing.SERVICE_UUID}")`);
    expect(swift).toContain(`static let characteristic = CBUUID(string: "${passing.CODE_UUID}")`);
    expect(ios('Afterclass/Rules/PassingRules.swift')).toContain(`static let most = ${passing.MAX_HEARD}`);
  });
  it('may use Bluetooth in the background, says why, and asks for no location', () => {
    const plist = ios('Info.plist');
    for (const key of ['bluetooth-central', 'bluetooth-peripheral', 'NSBluetoothAlwaysUsageDescription']) expect(plist).toContain(key);
    expect(plist).not.toContain('NSLocation');
  });
});
