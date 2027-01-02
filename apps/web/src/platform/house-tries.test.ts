// Not on the List: the tries a page knows of (docs/HOUSE.md §5). A visitor who walks away from a try is
// off it for good on this page, whatever is said of that try afterwards: an answer to a pick that was still
// on its way, or to the look the page takes when a clock runs out.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { NO_TRIES, heard, onScreen, walkedAway, walkedUp, type Tries } from './house-play';

interface Try {
  readonly id: string;
  readonly spot: number;
}
const a0: Try = { id: 'a', spot: 0 };
const a1: Try = { id: 'a', spot: 1 };
const b0: Try = { id: 'b', spot: 0 };
const none: Tries<Try> = NO_TRIES;

describe('the tries on a page', () => {
  it('shows the try the visitor walked up to, and each answer about it', () => {
    const on = walkedUp(none, a0);
    expect(onScreen(on, null)).toBe(a0);
    expect(onScreen(heard(on, a1), null)).toBe(a1);
  });

  it('an answer that lands after the visitor walked away does not bring the try back', () => {
    const gone = walkedAway(walkedUp(none, a0), 'a');
    expect(onScreen(gone, null)).toBeNull();
    // The pick was still on its way when Quit was pressed.
    const late = heard(gone, a1);
    expect(late).toBe(gone);
    expect(onScreen(late, null)).toBeNull();
    // Nor does the server's own word that it is still on its clock.
    expect(onScreen(late, a1)).toBeNull();
  });

  it('the same for a try that was picked up where it stood, and never walked up to on this page', () => {
    expect(onScreen(none, a0)).toBe(a0);
    const taken = heard(none, a1);
    expect(onScreen(taken, a0)).toBe(a1);
    const gone = walkedAway(taken, 'a');
    expect(onScreen(heard(gone, a1), a1)).toBeNull();
  });

  it('an answer about an old try changes nothing once another is on', () => {
    const next = walkedUp(walkedAway(walkedUp(none, a0), 'a'), b0);
    expect(heard(next, a1)).toBe(next);
    expect(onScreen(next, null)).toBe(b0);
    // Also when the old one was not walked away from: Again, on its result.
    const again = walkedUp(walkedUp(none, a0), b0);
    expect(onScreen(heard(again, a1), null)).toBe(b0);
  });

  it('a try the server gives back is on again, and heard again', () => {
    const back = walkedUp(walkedAway(walkedUp(none, a0), 'a'), a0);
    expect(back.left).toEqual([]);
    expect(onScreen(heard(back, a1), null)).toBe(a1);
  });

  it('walking away from one try leaves another alone, and every try left stays left', () => {
    const on = walkedUp(none, b0);
    expect(onScreen(walkedAway(on, 'a'), null)).toBe(b0);
    const both = walkedAway(walkedAway(walkedAway(none, 'a'), 'b'), 'a');
    expect(both.left).toEqual(['a', 'b']);
    expect([onScreen(both, a0), onScreen(both, b0)]).toEqual([null, null]);
  });
});

describe('the page', () => {
  const page = readFileSync(new URL('./house.tsx', import.meta.url), 'utf8');
  const has = (what: RegExp, why: string): void => expect(what.test(page), why).toBe(true);

  it('keeps its tries with these rules, and nowhere else', () => {
    has(/const at = onScreen\(tries, carried\);/, 'the try drawn is onScreen(tries, carried)');
    has(/setTries\(\(t\) => walkedUp\(t, \w+\)\)/, 'the answer to walking up goes through walkedUp');
    has(/setTries\(\(t\) => walkedAway\(t, id\)\)/, 'leaving goes through walkedAway');
    has(/const hear = useCallback\(\(\w+: rules\.ListRun\): void => setTries\(\(t\) => heard\(t, \w+\)\), \[\]\);/, 'a visit is heard through heard');
    has(/<Visit key=\{at\.id\} run=\{at\} setRun=\{hear\}/, 'a visit is given hear, not a setter of its own');
    expect(page).not.toMatch(/useState<rules\.ListRun \| null>/);
    expect(page.match(/setTries\(/g)).toHaveLength(3);
  });

  it('keeps a door that was left off the screen by the same list', () => {
    has(/const guarding = door\?\.run && !tries\.left\.includes\(door\.run\.id\) \? door\.run : null;/, 'the door is off for every try left, not only the last');
  });

  it('a visit that is over takes no answer', () => {
    const visit = page.slice(page.indexOf('function Visit('), page.indexOf('function watchedLine('));
    const guarded = [
      /\.then\(\(res\) => \{\s*if \(!here\.current\) return;\s*if \(res\.ok && res\.data\) setRun\(res\.data\);/,
      /\/pick`, \{ spot: run\.spot, choice \}\);\s*if \(!here\.current\) return;\s*if \(res\.ok && res\.data\) setRun\(res\.data\);/,
      /await api<rules\.ListRun>\('GET', url\);\s*if \(!here\.current\) return;\s*if \(now\.ok && now\.data\) setRun\(now\.data\);/,
    ];
    for (const g of guarded) expect(g.test(visit), String(g)).toBe(true);
    expect(visit.match(/setRun\(/g), 'every answer a visit takes is one of those three').toHaveLength(guarded.length);
  });
});
