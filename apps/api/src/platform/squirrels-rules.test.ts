// Squirrels' rules (docs/SQUIRRELS.md), on the pure machine in @quad/core: what a tap, a send and
// the clock do, how a match ends, that the same log is always the same match, and that the computer
// plays like the skill it is given.
import { describe, expect, it } from 'vitest';
import { duel, squirrels as sq } from '@quad/core';

const DECKS = [sq.DEFAULT_DECK, sq.DEFAULT_DECK] as const;
const tap = (seat: duel.Seat, at: number, id: number): sq.Cmd => ({ t: 'tap', seat, at, id });
const send = (seat: duel.Seat, at: number, what: sq.Send): sq.Cmd => ({ t: 'play', seat, at, card: what, pad: null });
const put = (seat: duel.Seat, at: number, what: sq.GuardKind, pad: number): sq.Cmd => ({ t: 'play', seat, at, card: what, pad });
const bury = (seat: duel.Seat, at: number): sq.Cmd => ({ t: 'bury', seat, at });
/** A seed that plays the plain game. */
const plain = (n: number): number => sq.seedWith(n * 8, null);
const on = (state: sq.State, field: duel.Seat): sq.Squirrel[] => state.squirrels.filter((q) => q.field === field && !q.out);

/** A plain match with acorns in hand and `hand` on top of both decks, so a test can play what it is about. */
function rich(acorns = 100, hand: readonly sq.Card[] = ['sprinter', 'chonk', 'hoodie', 'gang'], seed = plain(1)): sq.State {
  const state = sq.start(seed, DECKS);
  for (const side of state.sides) {
    side.acorns = acorns;
    side.cards.splice(0, side.cards.length, ...hand, ...sq.CARDS.filter((c) => !hand.includes(c)).slice(0, sq.DECK_SIZE - hand.length));
  }
  return state;
}
/** No squirrels of their own: only what a test sends. */
function quiet(state: sq.State): sq.State {
  state.nextWaveAt = Infinity;
  return state;
}
const sent = (state: sq.State, from: duel.Seat = 0): sq.Squirrel[] => state.squirrels.filter((q) => q.from === from);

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
  it('starts with a full tray, a few acorns, and the same first squirrel on both lawns', () => {
    const state = sq.start(plain(7), DECKS);
    expect(state.sides.map((s) => [s.fries, s.acorns])).toEqual([[sq.FRIES, sq.FIRST_ACORNS], [sq.FRIES, sq.FIRST_ACORNS]]);
    sq.advance(state, sq.FIRST_WAVE_MS + sq.WAVE_JITTER_MS);
    const [mine, theirs] = [on(state, 0), on(state, 1)];
    expect(mine).toHaveLength(1);
    expect(theirs).toHaveLength(1);
    expect([mine[0]?.kind, mine[0]?.start]).toEqual([theirs[0]?.kind, theirs[0]?.start]);
    expect(mine[0]?.from).toBeNull();
  });

  it('a tapped squirrel drops its acorns; one left alone takes a fry', () => {
    const state = sq.start(plain(7), DECKS);
    sq.advance(state, sq.FIRST_WAVE_MS + sq.WAVE_JITTER_MS);
    const mine = on(state, 0)[0] as sq.Squirrel;
    const theirs = on(state, 1)[0] as sq.Squirrel;
    expect(sq.apply(state, tap(0, state.at, mine.id))).toBe(true);
    expect(state.sides[0].acorns).toBe(sq.FIRST_ACORNS + sq.KIND[mine.kind].bounty);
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
    const q = sent(state)[0] as sq.Squirrel;
    // Still crossing the walk: the other player cannot tap it yet.
    expect(sq.apply(state, tap(1, q.bornAt - 1, q.id))).toBe(false);
    expect(sq.apply(state, tap(1, q.bornAt, q.id))).toBe(true);
    expect(sq.apply(state, tap(1, q.bornAt + 1, q.id))).toBe(false);
  });

  it('a refused command changes nothing but the clock', () => {
    const state = sq.start(plain(3), DECKS);
    const same = sq.start(plain(3), DECKS);
    expect(sq.apply(state, send(0, 5000, 'chonk'))).toBe(false); // no acorns
    expect(sq.apply(state, tap(0, 5000, 424242))).toBe(false);
    expect(sq.apply(state, send(0, 5000, 'nothing' as sq.Send))).toBe(false);
    sq.advance(same, 5000);
    expect(state).toEqual(same);
  });
});

describe('squirrels: what you can send', () => {
  it('costs acorns, needs the card in your hand, and waits a moment between two', () => {
    const state = quiet(rich(sq.SEND.chonk.cost + sq.SEND.sprinter.cost, ['sprinter', 'chonk', 'hoodie', 'gang', 'digger', 'mustard']));
    expect(sq.apply(state, send(0, 1000, 'digger'))).toBe(false); // in the deck, not in the hand yet
    expect(sq.apply(state, send(0, 1000, 'goose'))).toBe(false); // not in the deck
    expect(sq.apply(state, send(0, 1000, 'chonk'))).toBe(true);
    expect(state.sides[0].acorns).toBe(sq.SEND.sprinter.cost);
    expect(sq.apply(state, send(0, 1000 + sq.PLAY_GAP_MS - 1, 'sprinter'))).toBe(false);
    expect(sq.apply(state, send(0, 1000 + sq.PLAY_GAP_MS, 'digger'))).toBe(false); // cannot afford it now
    expect(sq.apply(state, send(0, 1000 + sq.PLAY_GAP_MS, 'sprinter'))).toBe(true);
  });

  it('a played card goes to the back, and the next one comes up in its place', () => {
    const state = quiet(rich(100, ['sprinter', 'chonk', 'hoodie', 'gang', 'digger', 'mustard']));
    sq.apply(state, send(0, 1000, 'chonk'));
    expect(state.sides[0].cards).toEqual(['sprinter', 'digger', 'hoodie', 'gang', 'mustard', 'chonk']);
    expect(sq.handOf(state.sides[0])).toEqual(['sprinter', 'digger', 'hoodie', 'gang']);
    sq.apply(state, send(0, 2000, 'sprinter'));
    sq.apply(state, send(0, 3000, 'hoodie'));
    expect(sq.handOf(state.sides[0])).toEqual(['mustard', 'digger', 'chonk', 'gang']);
    expect(state.sides[0]).toMatchObject({ plays: 3, sends: 3 });
  });

  it('crosses the walk, then shows on the other lawn at the walk', () => {
    const state = rich();
    sq.apply(state, send(0, 1000, 'sprinter'));
    const q = state.squirrels.find((s) => s.from === 0) as sq.Squirrel;
    expect(q).toMatchObject({ field: 1, kind: 'sprinter', sentAt: 1000, bornAt: 1000 + sq.CROSS_MS });
    expect(q.start.y).toBe(0);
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
    const state = rich();
    sq.apply(state, send(0, 1000, 'gang'));
    const babies = state.squirrels.filter((s) => s.from === 0);
    expect(babies.map((b) => b.kind)).toEqual(['baby', 'baby', 'baby', 'baby']);
    expect(babies.map((b) => b.bornAt - babies[0]!.bornAt)).toEqual([0, sq.GANG_GAP_MS, 2 * sq.GANG_GAP_MS, 3 * sq.GANG_GAP_MS]);
    expect(new Set(babies.map((b) => b.id)).size).toBe(4);
  });

  it('mustard on the tray smears the screen', () => {
    const state = quiet(rich(100, ['mustard']));
    sq.apply(state, send(0, 1000, 'mustard'));
    const q = sent(state)[0] as sq.Squirrel;
    sq.advance(state, q.hitAt);
    expect(state.sides[1].smearUntil).toBe(q.hitAt + sq.SMEAR_MS);
    expect(state.sides[0].smearUntil).toBe(0);
  });

  it('a digger comes up beside the tray and goes for buried acorns first, and its sender gets them', () => {
    const state = quiet(rich(100, ['digger']));
    state.nextIncomeAt = Infinity;
    sq.apply(state, bury(1, 500));
    sq.apply(state, send(0, 1000, 'digger'));
    const q = sent(state)[0] as sq.Squirrel;
    expect(sq.HOLES).toContainEqual(q.start);
    expect(sq.place(q, q.bornAt)).toMatchObject(q.start);
    const purse = state.sides[0].acorns;
    sq.advance(state, q.hitAt);
    expect(state.sides[1]).toMatchObject({ stash: 0, robbedAt: q.hitAt, fries: sq.FRIES });
    expect(state.sides[0].acorns).toBe(purse + sq.LOOT_STASH);
    // With nothing buried, it takes fries like anyone.
    state.sides[0].cards.splice(0, 1, 'digger');
    sq.apply(state, send(0, 9000, 'digger'));
    sq.advance(state, 14_000);
    expect(state.sides[1].fries).toBe(sq.FRIES - sq.KIND.digger.bite);
    expect(state.sides[0].acorns).toBe(purse - sq.SEND.digger.cost + sq.LOOT_STASH + sq.KIND.digger.bite * sq.LOOT_FRY);
  });

  it('a coat falls open into three babies where it stood, and they still want the fries', () => {
    const state = quiet(rich(100, ['coat']));
    sq.apply(state, send(0, 1000, 'coat'));
    const coat = sent(state)[0] as sq.Squirrel;
    const at = Math.round((coat.goAt + coat.hitAt) / 2);
    const where = sq.place(coat, at);
    sq.apply(state, tap(1, at, coat.id));
    const babies = on(state, 1);
    expect(babies.map((b) => [b.kind, b.from, b.id])).toEqual([1, 2, 3].map((i) => ['baby', 0, coat.id + i]));
    for (const b of babies) expect(sq.apart(b.start, where)).toBeLessThan(80);
    // Left whole, it takes three at once.
    sq.advance(state, at + 9000);
    expect(state.sides[1].fries).toBe(sq.FRIES - 3 * sq.KIND.baby.bite);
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

describe('squirrels: guards', () => {
  const FLANK = 1; // the left pad by the walk

  it('stand on a free pad for a while, and only when the card is in hand', () => {
    const state = quiet(rich(100, ['beagle', 'bagel', 'sprinkler', 'chonk']));
    expect(sq.apply(state, put(0, 1000, 'beagle', sq.PADS.length))).toBe(false);
    expect(sq.apply(state, { t: 'play', seat: 0, at: 1000, card: 'beagle', pad: null })).toBe(false);
    expect(sq.apply(state, { t: 'play', seat: 0, at: 1000, card: 'chonk', pad: 1 })).toBe(false);
    expect(sq.apply(state, put(0, 1000, 'beagle', FLANK))).toBe(true);
    expect(sq.apply(state, put(0, 2000, 'bagel', FLANK))).toBe(false); // somebody is there
    expect(state.sides[0].guards).toMatchObject([{ kind: 'beagle', pad: FLANK, goneAt: 1000 + sq.GUARD.beagle.stayMs }]);
    expect(state.sides[0]).toMatchObject({ plays: 1, sends: 0 });
    sq.advance(state, 1000 + sq.GUARD.beagle.stayMs);
    expect(state.sides[0].guards).toEqual([]);
  });

  it('a beagle chases one off at a time, and a chased squirrel keeps its acorns', () => {
    const state = quiet(rich(100, ['beagle', 'sprinter']));
    for (const pad of [0, 1, 2]) {
      state.sides[1].cards.splice(0, 1, 'beagle');
      sq.apply(state, put(1, 500 + pad * 400, 'beagle', pad));
    }
    state.nextIncomeAt = Infinity;
    sq.apply(state, send(0, 2000, 'sprinter'));
    const q = sent(state)[0] as sq.Squirrel;
    const purse = state.sides[1].acorns;
    sq.advance(state, q.hitAt + 10);
    expect(q.out).toBe('chased');
    expect(state.sides[1]).toMatchObject({ fries: sq.FRIES, acorns: purse, tapped: 0, combo: 0 });
  });

  it('a sprinkler stops a squirrel once, and it gets there that much later', () => {
    const state = quiet(rich(100, ['sprinkler', 'chonk']));
    for (const pad of [0, 1, 2]) {
      state.sides[1].cards.splice(0, 1, 'sprinkler');
      sq.apply(state, put(1, 500 + pad * 400, 'sprinkler', pad));
    }
    sq.apply(state, send(0, 2000, 'chonk'));
    const q = sent(state)[0] as sq.Squirrel;
    const due = q.hitAt;
    sq.advance(state, due);
    expect(q).toMatchObject({ out: null, hitAt: due + sq.WET_MS });
    const wet = q.wetAt as number;
    expect(sq.place(q, wet + 10).stage).toBe('wet');
    expect(sq.place(q, wet + sq.WET_MS)).toMatchObject({ x: sq.place(q, wet).x, y: sq.place(q, wet).y });
    sq.advance(state, q.hitAt);
    expect(q.out).toBe('bit');
    expect(sq.place(q, q.hitAt)).toMatchObject(sq.TRAY);
  });

  it('a bagel is eaten in place of the fries, until it is gone', () => {
    const state = quiet(rich(200, ['bagel', 'sprinter']));
    for (const pad of [0, 1, 2]) {
      state.sides[1].cards.splice(0, 1, 'bagel');
      sq.apply(state, put(1, 500 + pad * 400, 'bagel', pad));
    }
    sq.apply(state, send(0, 2000, 'sprinter'));
    const q = sent(state)[0] as sq.Squirrel;
    sq.advance(state, q.hitAt + 10);
    expect(q.out).toBe('fed');
    expect(state.sides[1].fries).toBe(sq.FRIES);
    expect(state.sides[1].guards.map((g) => g.left).sort()).toEqual([sq.BAGEL_BITES - 1, sq.BAGEL_BITES, sq.BAGEL_BITES]);
    const eaten = state.sides[1].guards.find((g) => g.left < sq.BAGEL_BITES) as sq.Guard;
    eaten.left = 1;
    const more = sq.place(q, q.outAt);
    state.squirrels.push({ ...q, id: 7, out: null, start: more, goAt: state.at, hitAt: state.at + 90_000 });
    sq.advance(state, state.at + 200);
    expect(state.sides[1].guards.some((g) => g.pad === eaten.pad)).toBe(false);
  });

  it('a balloon goes over all of them; a goose left alone sends the nearest one off, and one tapped out in time does not', () => {
    const state = quiet(rich(200, ['beagle', 'balloon', 'goose', 'sprinter']));
    sq.apply(state, put(1, 500, 'beagle', 0));
    sq.apply(state, send(0, 1000, 'balloon'));
    const balloon = sent(state)[0] as sq.Squirrel;
    sq.advance(state, balloon.hitAt);
    expect(balloon.out).toBe('bit');

    sq.apply(state, send(0, 8000, 'goose'));
    const goose = sent(state).find((q) => q.kind === 'goose') as sq.Squirrel;
    sq.advance(state, goose.goAt - 1);
    expect(state.sides[1].guards).toHaveLength(1);
    sq.advance(state, goose.goAt);
    expect(state.sides[1].guards).toHaveLength(0);

    const saved = quiet(rich(200, ['beagle', 'goose']));
    sq.apply(saved, put(1, 500, 'beagle', 0));
    sq.apply(saved, send(0, 1000, 'goose'));
    const shooed = sent(saved)[0] as sq.Squirrel;
    for (let i = 0; i < sq.KIND.goose.hp; i += 1) sq.apply(saved, tap(1, shooed.bornAt + i * 100, shooed.id));
    sq.advance(saved, shooed.goAt + 500);
    expect(saved.sides[1].guards).toHaveLength(1);
  });

  it('leaves the student in the hoodie alone', () => {
    const state = quiet(rich(200, ['hoodie', 'beagle']));
    sq.apply(state, put(1, 500, 'beagle', 0));
    sq.apply(state, send(0, 1000, 'hoodie'));
    const q = sent(state)[0] as sq.Squirrel;
    sq.advance(state, q.hitAt);
    expect(q.out).toBe('left');
  });
});

describe('squirrels: acorns', () => {
  it('a buried stash costs more each time and pays for the rest of the match, to a ceiling', () => {
    const state = quiet(rich(1000));
    state.nextIncomeAt = Infinity;
    let purse = 1000;
    for (const [i, cost] of sq.BURY_COSTS.entries()) {
      expect(sq.apply(state, bury(0, 100 + i))).toBe(true);
      purse -= cost;
      expect(state.sides[0]).toMatchObject({ acorns: purse, stash: i + 1 });
    }
    expect([...sq.BURY_COSTS].sort((a, b) => a - b)).toEqual(sq.BURY_COSTS);
    expect(sq.apply(state, bury(0, 2000))).toBe(false);
    expect(sq.income(state.sides[0])).toBe(1 + sq.MAX_STASH);
    const poor = rich(sq.BURY_COSTS[0]! - 1);
    expect(sq.apply(poor, bury(0, 100))).toBe(false);
  });

  it('come on their own, more for a stash and for every few sends', () => {
    expect(sq.income({ stash: 0, sends: 0 })).toBe(1);
    expect(sq.income({ stash: 2, sends: 0 })).toBe(3);
    expect(sq.income({ stash: 0, sends: sq.SENDS_PER_RAISE - 1 })).toBe(1);
    expect(sq.income({ stash: 0, sends: sq.SENDS_PER_RAISE })).toBe(2);
    expect(sq.income({ stash: 0, sends: 1000 })).toBe(1 + sq.MAX_RAISE);
    const state = quiet(rich(0));
    state.sides[1].stash = 1;
    sq.advance(state, sq.INCOME_MS);
    expect(state.sides.map((s) => s.acorns)).toEqual([1, 2]);
  });

  it('a fry a sent squirrel takes pays whoever sent it; one that came on its own pays nobody', () => {
    const state = quiet(rich(100));
    state.nextIncomeAt = Infinity;
    sq.apply(state, send(0, 1000, 'chonk'));
    const q = sent(state)[0] as sq.Squirrel;
    sq.advance(state, q.hitAt);
    expect(state.sides[0].acorns).toBe(100 - sq.SEND.chonk.cost + sq.KIND.chonk.bite * sq.LOOT_FRY);
    const alone = sq.start(plain(5), DECKS);
    alone.nextIncomeAt = Infinity;
    sq.advance(alone, 12_000);
    expect(alone.sides[0].fries).toBeLessThan(sq.FRIES);
    expect(alone.sides.map((s) => s.acorns)).toEqual([sq.FIRST_ACORNS, sq.FIRST_ACORNS]);
  });

  it('a tapped squirrel drops double in the rush, and one more comes by itself', () => {
    const state = quiet(rich(100));
    state.nextIncomeAt = sq.RUSH_MS + 3000;
    sq.apply(state, send(0, sq.RUSH_MS, 'sprinter'));
    const q = sent(state)[0] as sq.Squirrel;
    sq.apply(state, tap(1, q.bornAt, q.id));
    expect(state.sides[1].acorns).toBe(100 + 2 * sq.KIND.sprinter.bounty);
    sq.advance(state, sq.RUSH_MS + 3000);
    expect(state.sides[1].acorns).toBe(100 + 2 * sq.KIND.sprinter.bounty + 2);
    expect(sq.waveGap(sq.RUSH_MS)).toBeLessThan(sq.waveGap(sq.RUSH_MS - 1) * 0.9);
  });

  it('pay extra for a streak, more the longer it runs, and a lost fry ends it', () => {
    expect([1, 4, 5, 6, 10, 15, 20, 100].map((n) => sq.comboBonus(n))).toEqual([0, 0, 1, 0, 2, 3, 3, 3]);
    expect(sq.comboBonus(0)).toBe(0);
    const state = sq.start(plain(7), DECKS);
    sq.advance(state, sq.FIRST_WAVE_MS + sq.WAVE_JITTER_MS);
    state.sides[0].combo = sq.COMBO_EVERY - 1;
    const q = on(state, 0)[0] as sq.Squirrel;
    sq.apply(state, tap(0, state.at, q.id));
    expect(state.sides[0]).toMatchObject({ combo: sq.COMBO_EVERY, bestCombo: sq.COMBO_EVERY, acorns: sq.FIRST_ACORNS + sq.KIND[q.kind].bounty + 1 });
    const theirs = on(state, 1)[0] as sq.Squirrel;
    state.sides[1].combo = 3;
    sq.advance(state, theirs.hitAt);
    expect(state.sides[1].combo).toBe(0);
  });
});

describe('squirrels: the day’s twist', () => {
  it('rides in the seed: one a day, in turn, and a first match is the plain game', () => {
    const seed = sq.RULES.seed!;
    const week = Array.from({ length: 7 }, (_, d) => sq.twistOf(seed(123_456_789, 20_850 + d, 5)));
    expect(new Set(week)).toEqual(new Set(sq.TWISTS));
    for (let d = 0; d < 7; d += 1) expect(week[d]).toBe(sq.RULES.today!(20_850 + d));
    expect(sq.twistOf(seed(123_456_789, 20_850, 0))).toBeNull();
    for (const random of [0, 7, 8, 2 ** 31 - 17]) for (const t of [null, ...sq.TWISTS]) {
      const s = sq.seedWith(random, t);
      expect(sq.twistOf(s)).toBe(t);
      expect(s).toBeLessThan(2 ** 31);
    }
  });

  it('each one changes what it says', () => {
    const under = (t: sq.Twist): number => sq.seedWith(80, t);
    expect(sq.start(under('early'), DECKS).sides[0].acorns).toBe(sq.EARLY_ACORNS);
    const gang = quiet(rich(100, ['gang'], under('gangs')));
    sq.apply(gang, send(0, 1000, 'gang'));
    expect(new Set(sent(gang).map((q) => q.id)).size).toBe(sq.GANG_DAY);
    const dog = quiet(rich(100, ['beagle'], under('dogs')));
    sq.apply(dog, put(0, 1000, 'beagle', 1));
    expect(dog.sides[0].guards[0]?.goneAt).toBe(1000 + 2 * sq.GUARD.beagle.stayMs);
    expect(sq.buryCost(0, 'soft')).toBe(sq.BURY_COSTS[0]! / 2);
    expect(sq.BURY_COSTS.every((c) => c % 2 === 0)).toBe(true); // half of it is still whole
    expect(sq.comboBonus(3, sq.comboEvery('hot'))).toBe(1);
    expect(sq.waveGap(sq.EARLY_RUSH_MS, 'rush')).toBeLessThan(sq.waveGap(sq.EARLY_RUSH_MS));
    const fat = sq.start(under('chonks'), DECKS);
    for (const s of fat.sides) s.fries = 10_000;
    let chonks = 0;
    for (let t = 0; t < 50_000; t += 1000) {
      sq.advance(fat, t);
      chonks += fat.squirrels.filter((q) => q.kind === 'chonk' && q.field === 0 && q.bornAt > t - 1000 && q.bornAt <= t).length;
    }
    expect(chonks).toBeGreaterThan(0);
  });
});

describe('squirrels: taunts', () => {
  it('are four lines, a moment apart, and change nothing else', () => {
    const state = quiet(rich());
    const say = (at: number): boolean => sq.apply(state, { t: 'taunt', seat: 0, at, say: 'nom' });
    expect(say(1000)).toBe(true);
    expect(state.sides[0].taunt).toEqual({ say: 'nom', at: 1000 });
    expect(say(1000 + sq.TAUNT_GAP_MS - 1)).toBe(false);
    expect(say(1000 + sq.TAUNT_GAP_MS)).toBe(true);
    expect(state.sides[0].acorns).toBe(state.sides[1].acorns);
    expect(sq.RULES.command({ t: 'taunt', say: 'anything I like' }, 0, 1)).toBeNull();
  });
});

describe('squirrels: how a match ends', () => {
  it('an empty tray loses, at the moment it empties', () => {
    const { state } = play(plain(7), [null, 0.5]);
    expect(state.outcome).toMatchObject({ winner: 1, reason: 'empty' });
    expect(state.sides[0].fries).toBe(0);
    expect(state.outcome?.at).toBeLessThan(sq.REGULATION_MS);
  });

  it('at time, the fuller tray wins', () => {
    const state = sq.start(plain(9), DECKS);
    for (const s of state.sides) s.fries = 10_000;
    state.sides[1].fries = 10_001;
    sq.advance(state, sq.REGULATION_MS + 5000);
    expect(state.outcome).toEqual({ winner: 1, reason: 'time', at: sq.REGULATION_MS });
    expect(state.at).toBe(sq.REGULATION_MS);
  });

  it('level at time, it goes on until one tray is ahead, and is a draw at the cap', () => {
    // Nobody home on either lawn: the same squirrels bite both trays, a moment apart.
    const level = sq.start(plain(9), DECKS);
    for (const s of level.sides) s.fries = 10_000;
    sq.advance(level, sq.CAP_MS);
    expect(level.outcome?.reason).toBe('overtime');
    expect(level.outcome?.at).toBeGreaterThan(sq.REGULATION_MS);
    expect(level.outcome?.at).toBeLessThanOrEqual(sq.CAP_MS);

    const capped = sq.start(plain(9), DECKS);
    capped.nextWaveAt = Infinity; // no squirrels at all: nothing can separate them
    sq.advance(capped, sq.CAP_MS + 9000);
    expect(capped.outcome).toEqual({ winner: null, reason: 'draw', at: sq.CAP_MS });
  });

  it('giving up gives the other player the match, and nothing happens after', () => {
    const state = sq.start(plain(9), DECKS);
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
    const { state, log } = play(plain(4242), [0.4, 0.7]);
    const at = state.outcome?.at ?? 0;
    expect(duel.replay(sq.RULES, plain(4242), DECKS, log, at)).toEqual(state);
    expect(duel.replay(sq.RULES, plain(4242), DECKS, log, at)).toEqual(duel.replay(sq.RULES, plain(4242), DECKS, log, at));
    // Halfway is halfway, however it was reached.
    const half = duel.replay(sq.RULES, plain(4242), DECKS, log, 30_000);
    const stepped = sq.start(plain(4242), DECKS);
    for (const c of log) if (c.at <= 30_000) sq.apply(stepped, c);
    sq.advance(stepped, 30_000);
    expect(half).toEqual(stepped);
  });

  it('a different seed is a different match', () => {
    const a = sq.start(plain(1), DECKS);
    const b = sq.start(plain(2), DECKS);
    sq.advance(a, 40_000);
    sq.advance(b, 40_000);
    expect(a.squirrels.map((q) => [q.kind, q.start])).not.toEqual(b.squirrels.map((q) => [q.kind, q.start]));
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
    expect(sq.RULES.command({ t: 'play', card: 'gang' }, 1, 7)).toEqual({ t: 'play', seat: 1, at: 7, card: 'gang', pad: null });
    expect(sq.RULES.command({ t: 'play', card: 'beagle', pad: 2, at: 1 }, 1, 7)).toEqual({ t: 'play', seat: 1, at: 7, card: 'beagle', pad: 2 });
    expect(sq.RULES.command({ t: 'bury', acorns: 99 }, 1, 7)).toEqual({ t: 'bury', seat: 1, at: 7 });
    expect(sq.RULES.command({ t: 'forfeit' }, 1, 7)).toEqual({ t: 'forfeit', seat: 1, at: 7 });
    for (const bad of [null, 4, 'tap', [], {}, { t: 'tap' }, { t: 'tap', id: 1.5 }, { t: 'tap', id: '3' }, { t: 'play', card: 'baby' }, { t: 'play' }, { t: 'play', card: 'beagle', pad: 1.5 }, { t: 'play', card: 'beagle', pad: 'left' }, { t: 'win' }]) {
      expect(sq.RULES.command(bad, 0, 1), JSON.stringify(bad)).toBeNull();
    }
  });

  it('a deck is six different cards the player has', () => {
    expect(sq.isDeck(sq.DEFAULT_DECK, 0)).toBe(true);
    const late: sq.Deck = ['digger', 'mustard', 'gang', 'chonk', 'beagle', 'goose'];
    expect(sq.RULES.loadout(late, sq.UNLOCK.goose!)).toEqual(late);
    expect(sq.RULES.loadout(late, sq.UNLOCK.goose! - 1)).toBeNull();
    for (const bad of [null, 'sprinter', [], sq.DEFAULT_DECK.slice(1), ['sprinter', 'sprinter', 'chonk', 'gang', 'beagle', 'bagel'], ['sprinter', 'chonk', 'hoodie', 'baby', 'beagle', 'bagel'], [...sq.CARDS]]) {
      expect(sq.isDeck(bad), JSON.stringify(bad)).toBe(false);
      expect(sq.RULES.loadout(bad, 999)).toBeNull();
    }
  });

  it('cards come one at a time with matches played, in the order they are listed, and a deck can always be made', () => {
    const at = (played: number): number => sq.CARDS.filter((c) => sq.unlocked(c, played)).length;
    expect(at(0)).toBeGreaterThanOrEqual(sq.DECK_SIZE);
    expect(sq.nextCard(0)).toEqual({ card: 'sprinkler', away: sq.UNLOCK.sprinkler });
    for (let played = 0; played < 20; played += 1) expect(at(played + 1) - at(played)).toBeLessThanOrEqual(1);
    expect(at(20)).toBe(sq.CARDS.length);
    expect(sq.nextCard(20)).toBeNull();
    expect([...sq.CARDS].sort()).toEqual([...sq.SENDS, ...sq.GUARDS].sort());
    expect(sq.CARDS.every((c) => sq.costOf(c) > 0)).toBe(true);
  });
});

describe('squirrels: no one plan wins', () => {
  /** A player who buries `stashes` first, then plays the first card they can pay for. Taps are the computer's. */
  const plan = (state: sq.State, seat: duel.Seat, stashes: number, at: number): sq.Cmd[] => {
    const me = state.sides[seat];
    if (me.stash < stashes && at < 50_000) return me.acorns >= (sq.buryCost(me.stash, null) ?? Infinity) ? [bury(seat, at)] : [];
    for (const card of sq.handOf(me)) {
      if (me.acorns < sq.costOf(card) || (card === 'goose' && !state.sides[duel.other(seat)].guards.length)) continue;
      if (!sq.isGuard(card)) return [send(seat, at, card)];
      const pad = sq.PADS.findIndex((_, i) => !me.guards.some((g) => g.pad === i));
      if (me.guards.length < 2) return [put(seat, at, card, pad)];
    }
    return [];
  };
  const share = (mine: number, theirs: number): number => {
    let won = 0;
    const n = 50;
    for (let i = 0; i < n * 2; i += 1) {
      const me: duel.Seat = i % 2 === 0 ? 0 : 1; // each deal is played from both seats
      const deal = Math.floor(i / 2);
      const state = sq.start(plain(600 + deal * 977), [sq.computerDeck(deal * 13 + 1), sq.computerDeck(deal * 17 + 2)]);
      for (let t = 0; !state.outcome; t += 100) {
        const cmds = ([0, 1] as const).flatMap((seat) => [...sq.bot(state, seat, 0.5, t, t + 100).filter((c) => c.t === 'tap'), ...plan(state, seat, seat === me ? mine : theirs, t + 100)]).sort((a, b) => a.at - b.at);
        for (const c of cmds) sq.apply(state, c);
        sq.advance(state, t + 100);
      }
      won += state.outcome.winner === me ? 1 : state.outcome.winner === null ? 0.5 : 0;
    }
    return won / (n * 2);
  };

  it('burying everything first is no better than about even against attacking at once', () => {
    const greedy = share(sq.MAX_STASH, 0);
    expect(greedy).toBeGreaterThan(0.35);
    expect(greedy).toBeLessThan(0.65);
  }, 30_000);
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

  it('brings a different six to each match, the same six for the same match, and only what its player has met', () => {
    const hands = new Set<string>();
    for (let seed = 1; seed <= 60; seed += 1) {
      const deck = sq.computerDeck(seed);
      expect(sq.isDeck(deck), `seed ${seed}`).toBe(true);
      expect(sq.computerDeck(seed)).toEqual(deck);
      hands.add(deck.join());
    }
    expect(hands.size).toBeGreaterThan(20);
    for (let seed = 1; seed <= 60; seed += 1) {
      expect(sq.isDeck(sq.computerDeck(seed, 0), 0)).toBe(true);
      expect(sq.computerDeck(seed, 0).some(sq.isGuard)).toBe(true);
    }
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
