// Squirrels' rules (docs/SQUIRRELS.md), on the pure machine in @quad/core: what a tap, a send and
// the clock do, how a match ends, that the same log is always the same match, and that the computer
// plays like the skill it is given.
import { describe, expect, it } from 'vitest';
import { duel, squirrels as sq } from '@quad/core';

const DECKS = [sq.DEFAULT_DECK, sq.DEFAULT_DECK] as const;
const tap = (seat: duel.Seat, at: number, id: number): sq.Cmd => ({ t: 'tap', seat, at, id });
const send = (seat: duel.Seat, at: number, what: sq.Send): sq.Cmd => ({ t: 'send', seat, at, send: what });
const on = (state: sq.State, field: duel.Seat): sq.Squirrel[] => state.squirrels.filter((q) => q.field === field && !q.out);

/** A match with acorns in hand, so a test can send without playing for them first. */
function rich(acorns = 100, decks: readonly [sq.Deck, sq.Deck] = DECKS): sq.State {
  const state = sq.start(1, decks);
  for (const side of state.sides) side.acorns = acorns;
  return state;
}

/** Two computers through the real machine, stepped the way the server steps them. Null: nobody in the seat. */
function play(seed: number, skills: readonly [number | null, number | null], decks: readonly [sq.Deck, sq.Deck] = DECKS): { state: sq.State; log: sq.Cmd[] } {
  const state = sq.start(seed, decks);
  const log: sq.Cmd[] = [];
  for (let t = 0; !state.outcome; t += 100) {
    const cmds = ([0, 1] as const).flatMap((seat) => (skills[seat] === null ? [] : sq.bot(state, seat, skills[seat] as number, t, t + 100))).sort((a, b) => a.at - b.at);
    for (const c of cmds) if (sq.apply(state, c)) log.push(c);
    sq.advance(state, t + 100);
  }
  return { state, log };
}

describe('squirrels: a lawn', () => {
  it('starts with a full tray, no acorns, and the same first squirrel on both lawns', () => {
    const state = sq.start(7, DECKS);
    expect(state.sides.map((s) => [s.fries, s.acorns])).toEqual([[sq.FRIES, 0], [sq.FRIES, 0]]);
    sq.advance(state, sq.FIRST_WAVE_MS + sq.WAVE_JITTER_MS);
    const [mine, theirs] = [on(state, 0), on(state, 1)];
    expect(mine).toHaveLength(1);
    expect(theirs).toHaveLength(1);
    expect([mine[0]?.kind, mine[0]?.spot]).toEqual([theirs[0]?.kind, theirs[0]?.spot]);
    expect(mine[0]?.from).toBeNull();
  });

  it('a tapped squirrel drops its acorns; one left alone takes a fry', () => {
    const state = sq.start(7, DECKS);
    sq.advance(state, sq.FIRST_WAVE_MS + sq.WAVE_JITTER_MS);
    const mine = on(state, 0)[0] as sq.Squirrel;
    const theirs = on(state, 1)[0] as sq.Squirrel;
    expect(sq.apply(state, tap(0, state.at, mine.id))).toBe(true);
    expect(state.sides[0].acorns).toBe(sq.KIND[mine.kind].bounty);
    expect(mine.out).toBe('tapped');
    sq.advance(state, theirs.hitAt);
    expect(theirs.out).toBe('bit');
    expect(state.sides[1].fries).toBe(sq.FRIES - sq.KIND[theirs.kind].bite);
    expect(state.sides[0].fries).toBe(sq.FRIES);
  });

  it('only your own squirrels, only once they are on the lawn, only while they are there', () => {
    const state = rich();
    sq.advance(state, sq.FIRST_WAVE_MS + sq.WAVE_JITTER_MS);
    const theirs = on(state, 1)[0] as sq.Squirrel;
    expect(sq.apply(state, tap(0, state.at, theirs.id))).toBe(false);
    expect(sq.apply(state, tap(0, state.at, 999_999))).toBe(false);
    expect(sq.apply(state, send(0, state.at, 'sprinter'))).toBe(true);
    const sent = state.squirrels.find((q) => q.from === 0) as sq.Squirrel;
    // Still crossing the walk: the other player cannot tap it yet.
    expect(sq.apply(state, tap(1, sent.bornAt - 1, sent.id))).toBe(false);
    expect(sq.apply(state, tap(1, sent.bornAt, sent.id))).toBe(true);
    expect(sq.apply(state, tap(1, sent.bornAt + 1, sent.id))).toBe(false);
  });

  it('a refused command changes nothing but the clock', () => {
    const state = sq.start(3, DECKS);
    const same = sq.start(3, DECKS);
    expect(sq.apply(state, send(0, 5000, 'chonk'))).toBe(false); // no acorns
    expect(sq.apply(state, tap(0, 5000, 424242))).toBe(false);
    expect(sq.apply(state, send(0, 5000, 'nothing' as sq.Send))).toBe(false);
    sq.advance(same, 5000);
    expect(state).toEqual(same);
  });
});

describe('squirrels: what you can send', () => {
  it('costs acorns, needs the send in your deck, and waits a moment between two', () => {
    const state = rich(20, [['sprinter', 'chonk', 'hoodie', 'gang'], sq.DEFAULT_DECK]);
    expect(sq.apply(state, send(0, 1000, 'digger'))).toBe(false);
    expect(sq.apply(state, send(0, 1000, 'chonk'))).toBe(true);
    expect(state.sides[0].acorns).toBe(20 - sq.SEND.chonk.cost);
    expect(sq.apply(state, send(0, 1000 + sq.SEND_GAP_MS - 1, 'sprinter'))).toBe(false);
    expect(sq.apply(state, send(0, 1000 + sq.SEND_GAP_MS, 'chonk'))).toBe(false); // cannot afford it now
    expect(sq.apply(state, send(0, 1000 + sq.SEND_GAP_MS, 'sprinter'))).toBe(state.sides[0].acorns >= sq.SEND.sprinter.cost);
  });

  it('crosses the walk, then shows on the other lawn at the walk', () => {
    const state = rich();
    sq.apply(state, send(0, 1000, 'sprinter'));
    const q = state.squirrels.find((s) => s.from === 0) as sq.Squirrel;
    expect(q).toMatchObject({ field: 1, kind: 'sprinter', sentAt: 1000, bornAt: 1000 + sq.CROSS_MS });
    expect(q.spot).toBeLessThan(3);
    expect(sq.place(q, 1000).stage).toBe('crossing');
    expect(sq.place(q, q.bornAt).stage).toBe('peeking');
    expect(sq.place(q, q.goAt + 1).stage).toBe('running');
    expect(sq.place(q, q.hitAt)).toMatchObject({ x: sq.TRAY.x, y: sq.TRAY.y });
  });

  it('a chonk takes five taps and four fries', () => {
    const state = rich();
    sq.apply(state, send(0, 1000, 'chonk'));
    const q = state.squirrels.find((s) => s.from === 0) as sq.Squirrel;
    for (let i = 0; i < 4; i += 1) {
      expect(sq.apply(state, tap(1, q.bornAt + i, q.id))).toBe(true);
      expect(q.out).toBeNull();
    }
    const before = state.sides[1].acorns;
    expect(sq.apply(state, tap(1, q.bornAt + 4, q.id))).toBe(true);
    expect(q.out).toBe('tapped');
    expect(state.sides[1].acorns).toBe(before + sq.KIND.chonk.bounty);

    const again = rich();
    sq.apply(again, send(0, 1000, 'chonk'));
    const left = again.squirrels.find((s) => s.from === 0) as sq.Squirrel;
    for (const s of again.sides) s.fries = 1000; // keep other squirrels from ending it first
    sq.advance(again, left.hitAt - 1);
    const fries = again.sides[1].fries;
    sq.advance(again, left.hitAt);
    expect(fries - again.sides[1].fries).toBeGreaterThanOrEqual(sq.KIND.chonk.bite);
  });

  it('the one in the hoodie costs fries when tapped and takes nothing when left alone', () => {
    const state = rich();
    sq.apply(state, send(0, 1000, 'hoodie'));
    const q = state.squirrels.find((s) => s.from === 0) as sq.Squirrel;
    state.sides[1].combo = 4;
    expect(sq.apply(state, tap(1, q.bornAt, q.id))).toBe(true);
    expect(state.sides[1].fries).toBe(sq.FRIES - sq.HOODIE_COST);
    expect(state.sides[1].combo).toBe(0);
    expect(state.sides[1].tapped).toBe(0);

    const calm = rich();
    sq.apply(calm, send(0, 100, 'hoodie'));
    const walker = calm.squirrels.find((s) => s.from === 0) as sq.Squirrel;
    for (const s of calm.sides) s.fries = 1000;
    sq.advance(calm, walker.hitAt);
    expect(walker.out).toBe('left');
  });

  it('a gang is four babies, one after another', () => {
    const state = rich(100, [['sprinter', 'chonk', 'hoodie', 'gang'], sq.DEFAULT_DECK]);
    sq.apply(state, send(0, 1000, 'gang'));
    const babies = state.squirrels.filter((s) => s.from === 0);
    expect(babies.map((b) => b.kind)).toEqual(['baby', 'baby', 'baby', 'baby']);
    expect(babies.map((b) => b.bornAt - babies[0]!.bornAt)).toEqual([0, sq.GANG_GAP_MS, 2 * sq.GANG_GAP_MS, 3 * sq.GANG_GAP_MS]);
    expect(new Set(babies.map((b) => b.id)).size).toBe(4);
  });

  it('mustard on the tray smears the screen; a digger comes up beside it', () => {
    const deck: sq.Deck = ['mustard', 'digger', 'sprinter', 'hoodie'];
    const state = rich(100, [deck, deck]);
    for (const s of state.sides) s.fries = 1000;
    sq.apply(state, send(0, 1000, 'mustard'));
    sq.apply(state, send(0, 1000 + sq.SEND_GAP_MS, 'digger'));
    const [mustard, digger] = state.squirrels.filter((s) => s.from === 0) as [sq.Squirrel, sq.Squirrel];
    expect(digger.spot).toBeLessThan(sq.HOLES.length);
    expect(sq.place(digger, digger.bornAt)).toMatchObject({ x: sq.HOLES[digger.spot]!.x, y: sq.HOLES[digger.spot]!.y });
    expect(digger.hitAt - digger.bornAt).toBeLessThan(mustard.hitAt - mustard.bornAt);
    sq.advance(state, mustard.hitAt);
    expect(state.sides[1].smearUntil).toBe(mustard.hitAt + sq.SMEAR_MS);
    expect(state.sides[0].smearUntil).toBe(0);
  });

  it('names a sent squirrel by who sent it and their count, whatever order the commands came in', () => {
    const a = rich();
    sq.apply(a, send(0, 1000, 'sprinter'));
    sq.apply(a, send(1, 1000, 'sprinter'));
    const b = rich();
    sq.apply(b, send(1, 1000, 'sprinter'));
    sq.apply(b, send(0, 1000, 'sprinter'));
    const byId = (s: sq.State): sq.Squirrel[] => [...s.squirrels].sort((x, y) => x.id - y.id);
    expect(byId(a)).toEqual(byId(b));
    expect(a.sides).toEqual(b.sides);
  });
});

describe('squirrels: acorns', () => {
  it('come on their own, more for every few sends, to a ceiling', () => {
    expect(sq.income({ sends: 0 })).toBe(1);
    expect(sq.income({ sends: sq.SENDS_PER_INCOME - 1 })).toBe(1);
    expect(sq.income({ sends: sq.SENDS_PER_INCOME })).toBe(2);
    expect(sq.income({ sends: 1000 })).toBe(sq.MAX_INCOME);
    const state = sq.start(5, DECKS);
    for (const s of state.sides) s.fries = 10_000;
    state.sides[1].sends = sq.SENDS_PER_INCOME; // as if they had sent that many
    sq.advance(state, sq.INCOME_MS);
    expect(state.sides.map((s) => s.acorns)).toEqual([1, 2]);
  });

  it('double in the rush', () => {
    const state = sq.start(5, DECKS);
    for (const s of state.sides) s.fries = 10_000;
    sq.advance(state, sq.RUSH_MS - 1);
    const before = state.sides[0].acorns;
    sq.advance(state, sq.RUSH_MS + sq.INCOME_MS - 1);
    expect(state.sides[0].acorns - before).toBe(2 * sq.income(state.sides[0]));
  });

  it('pay extra for a streak, more the longer it runs, and a lost fry ends it', () => {
    expect([1, 4, 5, 6, 10, 15, 20, 100].map(sq.comboBonus)).toEqual([0, 0, 1, 0, 2, 3, 3, 3]);
    expect(sq.comboBonus(0)).toBe(0);
    const state = sq.start(7, DECKS);
    sq.advance(state, sq.FIRST_WAVE_MS + sq.WAVE_JITTER_MS);
    state.sides[0].combo = sq.COMBO_EVERY - 1;
    const q = on(state, 0)[0] as sq.Squirrel;
    sq.apply(state, tap(0, state.at, q.id));
    expect(state.sides[0]).toMatchObject({ combo: sq.COMBO_EVERY, bestCombo: sq.COMBO_EVERY, acorns: sq.KIND[q.kind].bounty + 1 });
    const theirs = on(state, 1)[0] as sq.Squirrel;
    state.sides[1].combo = 3;
    sq.advance(state, theirs.hitAt);
    expect(state.sides[1].combo).toBe(0);
  });
});

describe('squirrels: how a match ends', () => {
  it('an empty tray loses, at the moment it empties', () => {
    const { state } = play(7, [null, 0.5]);
    expect(state.outcome).toMatchObject({ winner: 1, reason: 'empty' });
    expect(state.sides[0].fries).toBe(0);
    expect(state.outcome?.at).toBeLessThan(sq.REGULATION_MS);
  });

  it('at time, the fuller tray wins', () => {
    const state = sq.start(9, DECKS);
    for (const s of state.sides) s.fries = 10_000;
    state.sides[1].fries = 10_001;
    sq.advance(state, sq.REGULATION_MS + 5000);
    expect(state.outcome).toEqual({ winner: 1, reason: 'time', at: sq.REGULATION_MS });
    expect(state.at).toBe(sq.REGULATION_MS);
  });

  it('level at time, it goes on until one tray is ahead, and is a draw at the cap', () => {
    // Nobody home on either lawn: the same squirrels bite both trays, a moment apart.
    const level = sq.start(9, DECKS);
    for (const s of level.sides) s.fries = 10_000;
    sq.advance(level, sq.CAP_MS);
    expect(level.outcome?.reason).toBe('overtime');
    expect(level.outcome?.at).toBeGreaterThan(sq.REGULATION_MS);
    expect(level.outcome?.at).toBeLessThanOrEqual(sq.CAP_MS);

    const capped = sq.start(9, DECKS);
    capped.nextWaveAt = Infinity; // no squirrels at all: nothing can separate them
    sq.advance(capped, sq.CAP_MS + 9000);
    expect(capped.outcome).toEqual({ winner: null, reason: 'draw', at: sq.CAP_MS });
  });

  it('giving up gives the other player the match, and nothing happens after', () => {
    const state = sq.start(9, DECKS);
    expect(sq.apply(state, { t: 'forfeit', seat: 0, at: 4000 })).toBe(true);
    expect(state.outcome).toEqual({ winner: 1, reason: 'forfeit', at: 4000 });
    expect(sq.apply(state, { t: 'forfeit', seat: 1, at: 4001 })).toBe(false);
    sq.advance(state, 50_000);
    expect(state.at).toBe(4000);
    expect(sq.RULES.forfeit(1, 12)).toEqual({ t: 'forfeit', seat: 1, at: 12 });
  });

  it('never has a negative tray or purse, and always ends by the cap', () => {
    for (let i = 0; i < 12; i += 1) {
      const skills = [0.05 + (i % 4) * 0.3, 0.95 - (i % 3) * 0.4] as const;
      const state = sq.start(1000 + i * 7919, DECKS);
      for (let t = 0; !state.outcome; t += 100) {
        const cmds = ([0, 1] as const).flatMap((seat) => sq.bot(state, seat, skills[seat], t, t + 100)).sort((a, b) => a.at - b.at);
        for (const c of cmds) sq.apply(state, c);
        sq.advance(state, t + 100);
        for (const s of state.sides) {
          expect(s.fries).toBeGreaterThanOrEqual(0);
          expect(s.fries).toBeLessThanOrEqual(sq.FRIES);
          expect(s.acorns).toBeGreaterThanOrEqual(0);
        }
        expect(t).toBeLessThanOrEqual(sq.CAP_MS);
      }
      expect(state.outcome.at).toBeLessThanOrEqual(sq.CAP_MS);
    }
  });
});

describe('squirrels: one log, one match', () => {
  it('folds the same log to the same match, stepped or all at once', () => {
    const { state, log } = play(4242, [0.4, 0.7]);
    const at = state.outcome?.at ?? 0;
    expect(duel.replay(sq.RULES, 4242, DECKS, log, at)).toEqual(state);
    expect(duel.replay(sq.RULES, 4242, DECKS, log, at)).toEqual(duel.replay(sq.RULES, 4242, DECKS, log, at));
    // Halfway is halfway, however it was reached.
    const half = duel.replay(sq.RULES, 4242, DECKS, log, 30_000);
    const stepped = sq.start(4242, DECKS);
    for (const c of log) if (c.at <= 30_000) sq.apply(stepped, c);
    sq.advance(stepped, 30_000);
    expect(half).toEqual(stepped);
  });

  it('a different seed is a different match', () => {
    const a = sq.start(1, DECKS);
    const b = sq.start(2, DECKS);
    sq.advance(a, 40_000);
    sq.advance(b, 40_000);
    expect(a.squirrels.map((q) => [q.kind, q.spot])).not.toEqual(b.squirrels.map((q) => [q.kind, q.spot]));
  });

  it("the two seats' commands at one instant can be filed in either order", () => {
    const { log } = play(77, [0.6, 0.6]);
    const swapped = [...log];
    let swaps = 0;
    for (let i = 0; i + 1 < swapped.length; i += 1) {
      const [a, b] = [swapped[i] as sq.Cmd, swapped[i + 1] as sq.Cmd];
      if (a.at === b.at && a.seat !== b.seat) {
        [swapped[i], swapped[i + 1]] = [b, a];
        swaps += 1;
        i += 1;
      }
    }
    expect(swaps).toBeGreaterThan(0);
    const end = log[log.length - 1]?.at ?? 0;
    // The same match: every squirrel and both sides. Only the order two sends made at one instant sit in differs.
    const settled = (cmds: readonly sq.Cmd[]): sq.State => {
      const state = duel.replay(sq.RULES, 77, DECKS, cmds, end);
      state.squirrels.sort((x, y) => x.id - y.id);
      return state;
    };
    expect(settled(swapped)).toEqual(settled(log));
  });
});

describe('squirrels: a page’s command', () => {
  it('is read strictly, and takes its seat and time from the server', () => {
    expect(sq.RULES.command({ t: 'tap', id: 4, seat: 1, at: 9 }, 0, 500)).toEqual({ t: 'tap', seat: 0, at: 500, id: 4 });
    expect(sq.RULES.command({ t: 'send', send: 'gang' }, 1, 7)).toEqual({ t: 'send', seat: 1, at: 7, send: 'gang' });
    expect(sq.RULES.command({ t: 'forfeit' }, 1, 7)).toEqual({ t: 'forfeit', seat: 1, at: 7 });
    for (const bad of [null, 4, 'tap', [], {}, { t: 'tap' }, { t: 'tap', id: 1.5 }, { t: 'tap', id: '3' }, { t: 'send', send: 'baby' }, { t: 'send' }, { t: 'win' }]) {
      expect(sq.RULES.command(bad, 0, 1), JSON.stringify(bad)).toBeNull();
    }
  });

  it('a deck is four different sends', () => {
    expect(sq.isDeck(sq.DEFAULT_DECK)).toBe(true);
    expect(sq.isDeck(['digger', 'mustard', 'gang', 'chonk'])).toBe(true);
    for (const bad of [null, 'sprinter', [], ['sprinter', 'chonk', 'hoodie'], ['sprinter', 'sprinter', 'chonk', 'gang'], ['sprinter', 'chonk', 'hoodie', 'baby'], [...sq.SENDS]]) {
      expect(sq.isDeck(bad), JSON.stringify(bad)).toBe(false);
      expect(sq.RULES.loadout(bad)).toBeNull();
    }
    expect(sq.SENDS.every((s) => sq.SEND[s].cost > 0 && sq.SEND[s].count > 0)).toBe(true);
  });
});

describe('squirrels: the computer', () => {
  const tally = (a: number, b: number, n: number, from: number): { wins: [number, number, number]; length: number } => {
    const wins: [number, number, number] = [0, 0, 0];
    let length = 0;
    for (let i = 0; i < n; i += 1) {
      const { state } = play(from + i * 7919, [a, b]);
      wins[state.outcome?.winner ?? 2] += 1;
      length += state.outcome?.at ?? 0;
    }
    return { wins, length: length / n };
  };

  it('plays the same match twice', () => {
    expect(play(31, [0.5, 0.5]).log).toEqual(play(31, [0.5, 0.5]).log);
  });

  it('uses one thumb: never two taps closer than its beat', () => {
    const { log } = play(31, [1, 1]);
    for (const seat of [0, 1] as const) {
      const taps = log.filter((c) => c.seat === seat && c.t === 'tap').map((c) => c.at);
      for (let i = 1; i < taps.length; i += 1) expect((taps[i] as number) - (taps[i - 1] as number)).toBeGreaterThanOrEqual(200);
    }
  });

  it('brings a different four to each match, the same four for the same match', () => {
    const hands = new Set<string>();
    for (let seed = 1; seed <= 60; seed += 1) {
      const deck = sq.computerDeck(seed);
      expect(sq.isDeck(deck), `seed ${seed}`).toBe(true);
      expect(sq.computerDeck(seed)).toEqual(deck);
      hands.add(deck.join());
    }
    // Fifteen hands of four can be made from six.
    expect(hands.size).toBeGreaterThan(8);
  });

  it('is beaten by a stronger one, and gives neither seat an edge', () => {
    const uneven = tally(0.3, 0.6, 40, 500);
    expect(uneven.wins[1]).toBeGreaterThanOrEqual(32);
    const first = tally(duel.FIRST_MATCH_SKILL, 0.4, 40, 900);
    expect(first.wins[1]).toBeGreaterThanOrEqual(32);
    const even = tally(0.5, 0.5, 120, 90_001);
    expect(even.wins[0]).toBeGreaterThan(42);
    expect(even.wins[1]).toBeGreaterThan(42);
    expect(even.wins[2]).toBeLessThan(8);
  });

  it('keeps a level match near a minute and a half', () => {
    for (const skill of [0.15, 0.5, 0.85]) {
      const { length } = tally(skill, skill, 30, 2000);
      expect(length, `skill ${skill}`).toBeGreaterThan(55_000);
      expect(length, `skill ${skill}`).toBeLessThan(100_000);
    }
  });
});
