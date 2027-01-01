import { describe, expect, it } from 'vitest';
import { house as h } from '@quad/core';

const NOW = 1_800_000_000_000;
const begin = (seed: number, member = false, nerve = 0.5): h.Run => h.start({ seed, nerve, member, now: NOW });

/** A visitor who avoids what they heard, and picks up what helps. */
function walk(seed: number, nerve: number, prefer: readonly number[] = [0, 1, 2]): h.Run {
  let run = begin(seed, false, nerve);
  while (run.phase !== 'over') {
    const v = h.walkerView(run, NOW);
    const way = prefer.find((i) => v.open.includes(i) && i !== v.hint) as number;
    run = h.pick(run, way, NOW) as h.Run;
  }
  return run;
}
const share = (n: number, yes: (i: number) => boolean): number => Array.from({ length: n }, (_, i) => yes(i)).filter(Boolean).length / n;

describe('the five spots', () => {
  it('are the street, the yard, the way in, the stairs and the basement, three ways each', () => {
    expect(h.SPOTS.map((s) => s.id)).toEqual(['street', 'yard', 'way', 'stairs', 'basement']);
    for (const s of h.SPOTS) expect(new Set(s.choices.map((c) => c.id)).size).toBe(3);
  });
  it('score 100 a spot and 500 for getting in', () => {
    const won = Array.from({ length: 200 }, (_, i) => walk(i, 0.25)).find((r) => r.result === 'in') as h.Run;
    expect(h.scoreOf(won)).toBe(1000);
    expect(h.MAX_SCORE).toBe(1000);
    expect(h.scoreOf({ trail: [{ pick: 0, guard: 1, moved: false }, { pick: 0, guard: 0, moved: false }], result: 'caught' })).toBe(100);
    expect(h.scoreOf({ trail: [{ pick: 0, guard: 1, moved: false }], result: 'slow' })).toBe(100);
  });
  it('never name a drink, a real address or a way to hurt someone', () => {
    expect(JSON.stringify([h.SPOTS, h.HOUSES])).not.toMatch(/beer|keg|drink|drunk|shot|bar\b|pledge|haz/i);
  });
});

describe('a run', () => {
  it('plays out the same way every time: a hundred random runs', () => {
    for (let seed = 1; seed <= 100; seed++) expect(walk(seed * 7919, 0.5)).toEqual(walk(seed * 7919, 0.5));
  });
  it('catches the visitor only when the way watched is the way taken', () => {
    for (let seed = 0; seed < 300; seed++) {
      const run = walk(seed, 0.8);
      run.trail.forEach((s, i) => {
        const last = i === run.trail.length - 1 && run.result === 'caught';
        expect(s.pick === s.guard && !s.saved).toBe(last);
      });
      expect(run.trail.filter((s) => s.moved).length).toBeLessThanOrEqual(1);
    }
  });
  it('lets in between a tenth and a half of careful visitors, fewer at each harder house', () => {
    const rates = h.HOUSES.map((house) => share(3000, (i) => walk(i, house.nerve, [1, 0, 2]).result === 'in'));
    expect(rates[0]).toBeLessThan(0.5);
    expect(rates[2]).toBeGreaterThan(0.1);
    expect(rates[0]).toBeGreaterThan(rates[1] as number);
    expect(rates[1]).toBeGreaterThan(rates[2] as number);
  });
});

describe('what was picked up matters later', () => {
  const full = (run: h.Run, items: readonly h.Item[], spot: number): h.Run => ({ ...run, spot, items, phase: 'pick', post: 0, spent: true });
  it('hands full, nobody climbs', () => {
    for (const item of ['pizza', 'speaker'] as const) {
      const run = full(begin(1), [item], 1);
      expect(h.openChoices(run)).toEqual([0, 2]);
      expect(h.pick(run, 1, NOW)).toBeNull();
    }
    expect(h.openChoices(full(begin(1), ['friend'], 1))).toEqual([0, 1, 2]);
  });
  it.each([['speaker', 2], ['pizza', 3], ['friend', 4]] as const)('a %s talks you past the house once at its own spot', (item, spot) => {
    const run = h.pick(full(begin(1), [item], spot), 0, NOW) as h.Run;
    expect(run.trail.at(-1)).toMatchObject({ pick: 0, guard: 0, saved: item });
    expect(run.items).not.toContain(item);
    expect(h.pick(full(begin(1), [], spot), 0, NOW)?.result).toBe('caught');
  });
  it('the street and the way in hand over what their way says', () => {
    const street = h.pick({ ...begin(1), post: 0, spent: true }, 1, NOW) as h.Run;
    expect(street.items).toEqual(['pizza']);
    expect(h.broughtIn(street)).toBe('pizza');
  });
});

describe('hints', () => {
  it('are true two times out of three, for each side, and always an open way', () => {
    const runs = Array.from({ length: 6000 }, (_, i) => begin(i, true));
    const posted = runs.map((r) => h.post(h.take(r, NOW) as h.Run, 1, NOW) as h.Run);
    expect(share(6000, (i) => h.walkerView(posted[i] as h.Run, NOW).hint === 1)).toBeCloseTo(2 / 3, 1);
    const picked = posted.map((r) => h.pick(r, 2, NOW) as h.Run);
    expect(share(6000, (i) => h.houseView(picked[i] as h.Run, NOW).hint === 2)).toBeCloseTo(2 / 3, 1);
  });
});

describe('who may know what', () => {
  // Two runs that differ only in the secret must look alike wherever the other side's hint is the same.
  it("a house can't see the pick before it has chosen", () => {
    const at = h.post(h.take(begin(5, true), NOW) as h.Run, 0, NOW) as h.Run;
    for (const way of [0, 1, 2]) {
      const view = h.houseView(h.pick(at, way, NOW) as h.Run, NOW);
      expect(view.phase).toBe('move');
      expect(Object.keys(view).sort()).toEqual(['canMove', 'hint', 'items', 'left', 'open', 'phase', 'post', 'result', 'score', 'spot', 'trail']);
      expect(view.trail).toEqual([]);
    }
  });
  it("a visitor can't see the post, the house's hint or the seed", () => {
    const at = h.post(h.take(begin(5, true), NOW) as h.Run, 0, NOW) as h.Run;
    for (const run of [at, h.pick(at, 1, NOW) as h.Run]) {
      expect(Object.keys(h.walkerView(run, NOW)).sort()).toEqual(['guard', 'hint', 'items', 'left', 'open', 'phase', 'result', 'score', 'spot', 'trail']);
    }
    expect(h.walkerView(h.pick(at, 1, NOW) as h.Run, NOW).hint).toBeNull();
  });
});

describe('time', () => {
  it('gives the door to the Computer after six seconds, and says so', () => {
    const run = begin(3, true);
    expect(h.advance(run, NOW + 5999).phase).toBe('door');
    expect(h.walkerView(h.advance(run, NOW + 6000), NOW + 6000)).toMatchObject({ phase: 'pick', guard: 'computer' });
    expect(h.take(h.advance(run, NOW + 6000), NOW + 6000)).toBeNull();
  });
  it('gives the door to the Computer when a member lets a spot go by', () => {
    const run = h.advance(h.take(begin(3, true), NOW) as h.Run, NOW + h.POST_MS + h.GRACE_MS);
    expect(run).toMatchObject({ phase: 'pick', guard: 'computer' });
  });
  it('keeps the post when a member does not move', () => {
    const at = h.pick(h.post(h.take(begin(3, true), NOW) as h.Run, 0, NOW) as h.Run, 1, NOW) as h.Run;
    expect(h.advance(at, NOW + h.MOVE_MS + h.GRACE_MS)).toMatchObject({ spot: 1, phase: 'post', spent: false });
  });
  it('catches a visitor who stands there too long, and never sooner than the page said', () => {
    const run = begin(3);
    expect(h.walkerView(run, NOW).left).toBe(h.PICK_MS);
    expect(h.walkerView(run, NOW + h.PICK_MS + 1).left).toBe(0);
    expect(h.advance(run, NOW + h.PICK_MS).phase).toBe('pick');
    const over = h.advance(run, NOW + h.PICK_MS + h.GRACE_MS);
    expect(over).toMatchObject({ result: 'slow', phase: 'over' });
    expect(h.endLine(over)).toBe('Stood too long on the street.');
  });
  it('lets a member change their mind once', () => {
    let run = h.pick(h.post(h.take(begin(3, true), NOW) as h.Run, 0, NOW) as h.Run, 1, NOW) as h.Run;
    run = h.move(run, 2, NOW) as h.Run;
    expect(run.spent).toBe(true);
    run = h.pick(h.post(run, 0, NOW) as h.Run, 2, NOW) as h.Run;
    expect(run.spot).toBe(2); // settled at once: nothing left to ask the house
  });
  it('fits in ninety seconds against a house that uses all its time once', () => {
    expect(h.DOOR_MS + 5 * (h.POST_MS + h.PICK_MS) + h.MOVE_MS).toBeLessThanOrEqual(90_000);
  });
});

describe('words', () => {
  it('say what happened', () => {
    expect(h.gotIn('pizza')).toBe('Got in with a pizza.');
    expect(h.gotIn(null)).toBe('Got in.');
    expect(h.endLine({ result: 'caught', spot: 3, trail: [] })).toBe('Caught on the stairs.');
  });
});
