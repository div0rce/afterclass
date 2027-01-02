// Common Ground's rules (docs/GROUND.md): every number of the game, the clearing walked twice to the same
// haul, the promise that comes before the options, a night that only ever moves goods about, and what a
// page is never sent.
import { describe, expect, it } from 'vitest';
import { ground as g } from '@quad/core';

const NOW = 1_800_000_000_000;
const SECOND = 1000;
const ok = (r: g.Result): g.Camp => {
  if (!r.ok) throw new Error(`refused: ${r.why}`);
  return r.camp;
};
const why = (r: g.Result): string => (r.ok ? 'ok' : r.why);
const fresh = (roll: g.Roll = g.stream(1)): g.Camp => g.meet([g.NEW_PACK, g.NEW_PACK], roll, NOW);
/** A camp with some of one seat changed. */
const put = (camp: g.Camp, seat: g.SeatNo, change: Partial<g.Seat>): g.Camp => ({ ...camp, seats: camp.seats.map((s, i) => (i === seat ? { ...s, ...change } : s)) as unknown as g.Camp['seats'] });
const turn = (camp: g.Camp, seat: g.SeatNo, change: Partial<g.Turn>): g.Camp => put(camp, seat, { turn: { ...camp.seats[seat].turn, ...change } });
const home = { wood: 0, food: 0, back: true };
const REST: g.Option = { do: 'rest' };

/** Both turns done: each seat said and did this, paid for it, and asks for one wood. */
function evening(camp: g.Camp, did: readonly [g.Option, g.Option], said: readonly [g.Answer, g.Answer] = ['no', 'no']): g.Camp {
  let at = camp;
  for (const i of g.SEATS) {
    at = turn(at, i, { haul: home, answer: said[i], options: [did[i], REST], had: true });
    at = ok(g.choose(at, i, 0, NOW));
    if (g.stepOf(at.seats[i].turn) === 'ask') at = ok(g.askFor(at, i, { good: 'wood', n: 1 }, NOW));
  }
  return at;
}
const night = (camp: g.Camp): g.Night => g.nightfall(camp, g.stream(9), NOW);
const goods = (camp: g.Camp): number => camp.seats.reduce((n, s) => n + s.wood + s.food, 0);

describe('the numbers', () => {
  it('are the ones in the document', () => {
    expect(g.START).toEqual({ wood: 6, food: 6, health: 10 });
    expect(g.NEW_PACK).toEqual({ wood: 6, food: 6, health: 10, day: 1, huts: 0, things: [] });
    expect([g.DARK_TICKS * g.TICK_MS, g.SHORT_HURTS, g.GOOD_NIGHT, g.KEPT_HEALS, g.REST_HEALS, g.MOST_HUTS, g.HUT_WOOD, g.SHARED_PERCENT, g.CARRY, g.MOST_ASKED]).toEqual([20_000, 3, 1, 1, 2, 3, 5, 85, 12, 12]);
    expect([g.LEAVE_FROM, g.LEAVE_ONE_IN, g.STORM_EVERY, g.ALONE_PERCENT, g.COMPUTER_AFTER_MS, g.AWAY_MS, g.KEEP_DAYS, g.TELL_EVERY]).toEqual([5, 5, 7, 80, 8_000, 86_400_000, 30, 10]);
  });

  it('a night takes 3 wood and 2 food, one more wood every ten days, one less for each hut, and double in a storm', () => {
    expect([1, 10, 11, 20, 21, 120].map((d) => g.plainNight(d))).toEqual([3, 3, 4, 4, 5, 14].map((wood) => ({ wood, food: 2 })));
    expect(g.nightCost(1, { huts: 0 })).toEqual({ wood: 3, food: 2 });
    expect(g.nightCost(1, { huts: 2 })).toEqual({ wood: 1, food: 2 });
    expect(g.nightCost(1, { huts: 3 })).toEqual({ wood: 0, food: 2 });
    expect(g.nightCost(7, { huts: 1 })).toEqual({ wood: 4, food: 4 });
    expect([1, 6, 7, 8, 14].map(g.stormIn)).toEqual([6, 1, 0, 6, 0]);
  });

  it('one person is meant to bring back about 80% of an ordinary night, 4 less after every ten days, and never under 40', () => {
    for (const [day, share] of [[1, 0.8], [10, 0.8], [11, 0.76], [31, 0.68], [61, 0.56], [101, 0.4], [151, 0.4]] as const) {
      const { wood, food } = g.plainNight(day);
      expect(Math.abs(g.parOf(day) - share * (wood + food)), `day ${day}`).toBeLessThanOrEqual(0.5);
    }
  });
});

describe('the clearing', () => {
  const spec = (roll: g.Roll): g.ClearingSpec => ({ seed: roll(2 ** 31 - 1), par: 4 + roll(12), woodIn100: 10 + roll(81) });
  /** A thumb going anywhere. */
  const wander = (roll: g.Roll): g.Trail => {
    const end = 1 + roll(g.DARK_TICKS);
    const turns: [number, number][] = [];
    for (let t = roll(5); t < end; t += 1 + roll(30)) turns.push([t, roll(17)]);
    return { turns, end };
  };

  it('gives the same haul from the same headings, a hundred times over, on the page and on the server', () => {
    const roll = g.stream(77);
    for (let i = 0; i < 100; i++) {
      const [where, trail] = [spec(roll), wander(roll)];
      // The page steps it tick by tick as the thumb moves; the server walks what it was sent.
      const page = g.begin();
      const clearing = g.layOut(where);
      for (const turns = new Map(trail.turns); page.tick < trail.end; g.step(clearing, page)) page.heading = turns.get(page.tick) ?? page.heading;
      const server = g.walk(g.layOut(JSON.parse(JSON.stringify(where)) as g.ClearingSpec), JSON.parse(JSON.stringify(trail)) as g.Trail);
      expect(server).toEqual(page);
      expect([server.x, server.y].every(Number.isInteger)).toBe(true);
    }
  });

  it('lays out piles that can all be reached, off the trees and the fire, with both goods in it', () => {
    const roll = g.stream(5);
    let trees = 0;
    for (let i = 0; i < 60; i++) {
      const c = g.layOut(spec(roll));
      expect(new Set(c.piles.map((p) => p.good)).size).toBe(2);
      for (const p of c.piles) {
        expect(p.n).toBeGreaterThan(0);
        expect(p.x >= 0 && p.x <= g.FIELD.w && p.y >= 0 && p.y <= g.FIELD.h).toBe(true);
        for (const t of c.trees) expect(Math.hypot(p.x - t.x, p.y - t.y)).toBeGreaterThan(t.r + g.GRAB);
      }
      for (const t of c.trees) expect(Math.hypot(g.FIRE.x - t.x, g.FIRE.y - t.y)).toBeGreaterThan(t.r + g.FIRE.reach);
      // Nothing lies out of sight behind a tree, which is drawn up from its foot.
      for (const t of c.trees) for (const p of c.piles) expect(p.y > t.y || t.y - p.y > g.TREE_HIDES.up || Math.abs(p.x - t.x) > g.TREE_HIDES.across).toBe(true);
      trees += c.trees.length;
    }
    expect(trees / 60).toBeGreaterThan(3);
  });

  it('slows you down the more you carry, and takes half of what you hold if you are not back', () => {
    expect([g.pace(0, 4), g.pace(2, 4), g.pace(4, 4), g.pace(40, 4)]).toEqual([44, 30, 17, 17]);
    const out = { ...g.begin(), carrying: { wood: 5, food: 2 }, safe: { wood: 1, food: 0 } };
    expect(g.haulOf(out)).toEqual({ wood: 3, food: 1, back: false });
    expect(g.haulOf({ ...out, carrying: { wood: 0, food: 0 } })).toEqual({ wood: 1, food: 0, back: true });
  });

  it('puts down what you hold at the fire, where it is safe', () => {
    const run = { ...g.begin(), carrying: { wood: 2, food: 1 } };
    g.step({ piles: [], trees: [], full: 4 }, run);
    expect([run.carrying, run.safe]).toEqual([{ wood: 0, food: 0 }, { wood: 2, food: 1 }]);
  });

  it('can be walked for about par, and no more than lies there', () => {
    const roll = g.stream(3);
    let [brought, par] = [0, 0];
    for (let i = 0; i < 40; i++) {
      const where = spec(roll);
      const c = g.layOut(where);
      const h = g.haulOf(g.walk(c, g.stroll(c)));
      expect(h.wood + h.food).toBeLessThanOrEqual(c.piles.reduce((n, p) => n + p.n, 0));
      brought += h.wood + h.food;
      par += where.par;
    }
    expect(brought / par).toBeGreaterThan(0.85);
    expect(brought / par).toBeLessThan(1.3);
  });

  it('reads only a trail somebody could have walked', () => {
    expect(g.isTrail({ turns: [[0, 4], [9, 16]], end: 400 })).toBe(true);
    for (const bad of [null, {}, { turns: [], end: 0 }, { turns: [], end: 401 }, { turns: [[5, 1], [5, 2]], end: 20 }, { turns: [[5, 17]], end: 20 }, { turns: [[20, 1]], end: 20 }, { turns: [[1.5, 1]], end: 20 }, { turns: [[1, 1, 1]], end: 20 }, { turns: 'x', end: 20 }]) {
      expect(g.isTrail(bad), JSON.stringify(bad)).toBe(false);
    }
  });
});

describe('a turn', () => {
  it('goes in one order, and nothing in it can be done twice or out of turn', () => {
    const roll = g.stream(4);
    let c = fresh(roll);
    expect(g.stepOf(c.seats[0].turn)).toBe('gather');
    expect([why(g.say(c, 0, 'okay', roll, NOW)), why(g.choose(c, 0, 0, NOW)), why(g.askFor(c, 0, { good: 'wood', n: 1 }, NOW)), why(g.comeBack(c, 0, { turns: [], end: 1 }, NOW))]).toEqual(['turn', 'turn', 'turn', 'turn']);
    c = ok(g.comeBack(ok(g.setOut(c, 0, 0, NOW)), 0, { turns: [], end: 400 }, NOW + 20 * SECOND));
    expect([why(g.setOut(c, 0, 0, NOW)), why(g.comeBack(c, 0, { turns: [], end: 1 }, NOW + 21 * SECOND))]).toEqual(['turn', 'turn']);
    expect([why(g.say(c, 0, "I'll try", roll, NOW)), why(g.choose(c, 0, 0, NOW))]).toEqual(['bad', 'turn']);
    c = ok(g.say(c, 0, 'okay', roll, NOW));
    expect(why(g.say(c, 0, 'no', roll, NOW))).toBe('turn');
    expect([why(g.choose(c, 0, 2, NOW)), why(g.choose(c, 0, '0', NOW))]).toEqual(['bad', 'bad']);
    c = ok(g.choose(c, 0, 1, NOW));
    expect(why(g.choose(c, 0, 0, NOW))).toBe('turn');
    for (const ask of [{ good: 'gold', n: 1 }, { good: 'wood', n: 0 }, { good: 'wood', n: 13 }, { good: 'wood', n: 1.5 }, null]) expect(why(g.askFor(c, 0, ask, NOW))).toBe('bad');
    c = ok(g.askFor(c, 0, { good: 'food', n: 2 }, NOW));
    expect(g.stepOf(c.seats[0].turn)).toBe('done');
    expect(why(g.askFor(c, 0, { good: 'food', n: 2 }, NOW))).toBe('turn');
    // The other seat has not moved, so the night waits.
    expect(g.nightReady(c)).toBe(false);
  });

  it('refuses an evening finished faster than it was long, and one that came back long after dark', () => {
    const c = ok(g.setOut(fresh(), 1, 0, NOW));
    const trail = { turns: [], end: 200 };
    expect(why(g.comeBack(c, 1, trail, NOW + 9_999))).toBe('early');
    expect(why(g.comeBack(c, 1, trail, NOW + 10_000))).toBe('ok');
    expect(why(g.comeBack(c, 1, trail, NOW + 20_000 + g.LATE_MS + 1))).toBe('late');
  });

  it('draws the options only once the answer is locked: two kinds, and never one that cannot be paid for', () => {
    const roll = g.stream(21);
    const seen = new Map<string, number>();
    let exact = 0;
    const times = 3000;
    for (let i = 0; i < times; i++) {
      let c = fresh(roll);
      c = put({ ...c, day: 1 + roll(9), huts: roll(4) }, 0, { wood: roll(10), food: roll(10), turn: { ...c.seats[0].turn, haul: home } });
      c = put(c, 1, { ask: i % 8 === 0 ? g.WATCH : { good: roll(2) ? 'wood' : 'food', n: 1 + roll(6) } });
      c = put(c, 0, { day: 1 + roll(25), owes: i % 5 === 0 ? { good: 'wood', n: 1 + roll(6) } : null });
      expect(c.seats[0].turn.options).toBeNull();
      const after = ok(g.say(c, 0, 'okay', roll, NOW)).seats[0];
      const [a, b] = after.turn.options!;
      expect(g.kindOf(a)).not.toBe(g.kindOf(b));
      for (const o of [a, b]) {
        const price = g.priceOf(o);
        expect(price.wood <= after.wood && price.food <= after.food, JSON.stringify(o)).toBe(true);
        if (o.do === 'hut') expect(c.huts).toBeLessThan(3);
        if (o.do === 'leave') expect([c.day >= 5, c.seats[1].ask.good === 'watch']).toEqual([true, false]);
        if (o.do === 'watch') expect(c.seats[1].ask.good).toBe('watch');
        if (o.do === 'build') expect([c.seats[0].day >= g.BUILDS[o.what].from, c.things.includes(o.what)]).toEqual([true, false]);
        seen.set(o.do, (seen.get(o.do) ?? 0) + 1);
      }
      const ask = c.seats[1].ask;
      if (ask.good === 'watch') continue;
      expect(after.turn.had).toBe(after[ask.good] >= ask.n);
      if (after.turn.had && [a, b].some((o) => o.do === 'send' && o.good === ask.good && o.n === ask.n)) exact += 1;
    }
    expect([...seen.keys()].sort()).toEqual(['build', 'chop', 'hut', 'lean', 'leave', 'rest', 'send', 'settle', 'share', 'watch']);
    // What was promised comes up often, and often does not.
    expect(exact / times).toBeGreaterThan(0.2);
    expect(exact / times).toBeLessThan(0.6);
  });

  it('pays for what was picked there and then, so the same wood cannot be spent twice', () => {
    let c = put(fresh(), 0, { wood: 6, food: 3 });
    c = turn(c, 0, { haul: home, answer: 'okay', options: [{ do: 'send', good: 'wood', n: 6 }, { do: 'hut' }] });
    const sent = ok(g.choose(c, 0, 0, NOW));
    expect(sent.seats[0]).toMatchObject({ wood: 0, food: 3 });
    expect(why(g.choose(sent, 0, 1, NOW))).toBe('turn');
    expect(ok(g.choose(c, 0, 1, NOW)).seats[0]).toMatchObject({ wood: 1, food: 3 });
  });
});

describe('the night', () => {
  it('brings what was sent, burns and feeds both, and gives one health back', () => {
    const c = evening(put(put(fresh(), 0, { health: 5 }), 1, { health: 5 }), [{ do: 'send', good: 'wood', n: 2 }, { do: 'chop' }]);
    const n = night(c);
    expect(n.goesOn).toBe(true);
    expect(n.camp.seats.map(({ wood, food, health, day }) => ({ wood, food, health, day }))).toEqual([{ wood: 1, food: 4, health: 6, day: 2 }, { wood: 5, food: 4, health: 6, day: 2 }]);
    expect(n.camp.day).toBe(2);
    expect(n.record.sides[1].got).toEqual({ wood: 2, food: 0 });
    expect(n.camp.seats[1].turn.places.map((p) => p.woodIn100)).toEqual([95]);
  });

  it('a kept promise gives both one health; saying nothing, saying no, or sending less does not', () => {
    const start = put(put(fresh(), 0, { health: 5 }), 1, { health: 5, ask: { good: 'wood', n: 2 } });
    const send = (n: number): g.Option => ({ do: 'send', good: 'wood', n });
    const healths = (said: g.Answer, did: g.Option): number[] => night(evening(start, [did, { do: 'chop' }], [said, 'no'])).camp.seats.map((s) => s.health);
    expect(healths('okay', send(2))).toEqual([7, 7]);
    expect(healths('silent', send(2))).toEqual([6, 6]);
    expect(healths('no', send(2))).toEqual([6, 6]);
    expect(healths('okay', send(1))).toEqual([6, 6]);
  });

  it('takes 3 health for each thing you are short of, and ends the run at none', () => {
    const c = put(put(fresh(), 0, { wood: 0, food: 1, health: 10 }), 1, { wood: 9, food: 0, health: 3 });
    const n = night(evening(c, [{ do: 'chop' }, { do: 'chop' }]));
    expect(n.record.sides.map((s) => [s.short, s.change])).toEqual([[['wood', 'food'], -6], [['food'], -3]]);
    expect(n.fates).toEqual(['stays', 'died']);
    expect(n.goesOn).toBe(false);
    expect([g.endingOf(n.fates, 0), g.endingOf(n.fates, 1)]).toEqual(['widowed', 'died']);
    // The day somebody dies on is not one they lived through.
    expect([g.lasted(n.camp.seats[0]), g.lasted(n.camp.seats[1])]).toEqual([1, 0]);
  });

  it('a hut takes one wood off both, and there are never more than three', () => {
    const c = put(put(fresh(), 0, { wood: 9 }), 1, { wood: 9 });
    const n = night(evening(c, [{ do: 'hut' }, { do: 'chop' }]));
    expect(n.camp.huts).toBe(1);
    expect(n.camp.seats.map((s) => s.wood)).toEqual([9 - 5 - 2, 9 - 2]);
    expect(night(evening({ ...c, huts: 2 }, [{ do: 'hut' }, { do: 'hut' }])).camp.huts).toBe(3);
  });

  it('sleeping at their fire costs them, works only if they have a fire, and fails when both try it', () => {
    const lean: g.Option = { do: 'lean' };
    const guest = night(evening(fresh(), [lean, { do: 'chop' }]));
    expect(guest.camp.seats.map((s) => s.wood)).toEqual([6, 6 - 3 - 2]);
    const poor = night(evening(put(fresh(), 1, { wood: 2 }), [lean, { do: 'chop' }]));
    expect(poor.record.sides.map((s) => s.short)).toEqual([['wood'], ['wood']]);
    const both = night(evening(fresh(), [lean, lean]));
    expect(both.record.sides.map((s) => s.short)).toEqual([['wood'], ['wood']]);
    expect(both.camp.seats.map((s) => s.wood)).toEqual([6, 6]);
  });

  it('one fire for two burns 85% of what two would, and either can cover for the other', () => {
    const c = put(put(fresh(), 0, { wood: 6 }), 1, { wood: 0 });
    const n = night(evening(c, [{ do: 'share' }, { do: 'chop' }]));
    expect(n.camp.seats.map((s) => s.wood)).toEqual([0, 0]);
    expect(n.record.sides.every((s) => s.short.length === 0)).toBe(true);
  });

  it('whoever leaves carries off twelve at most, and the other is left with the rest, the huts and a night to get through', () => {
    const c = { ...put(put(fresh(), 0, { wood: 4, food: 3 }), 1, { wood: 6, food: 6 }), day: 9, huts: 2 };
    const before = evening(c, [{ do: 'leave' }, { do: 'send', good: 'wood', n: 1 }]);
    const n = night(before);
    expect(n.fates).toEqual(['left', 'stays']);
    expect([g.endingOf(n.fates, 0), g.endingOf(n.fates, 1)]).toEqual(['left', 'robbed']);
    const [thief, left] = n.record.sides;
    expect(left.lost.wood + left.lost.food).toBe(12 - (4 + 1 + 3));
    // The thief sleeps with no huts, the other still has two.
    expect([thief.burned.wood, left.burned.wood]).toEqual([3, 1]);
    expect(g.packOf(n.camp, 0, 'left')).toMatchObject({ huts: 0, day: 2 });
    expect(g.packOf(n.camp, 1, 'stays')).toMatchObject({ huts: 2, day: 2 });
  });

  it('what a leaver cannot carry goes to the one who stayed', () => {
    const c = put(put(fresh(), 0, { wood: 14, food: 6 }), 1, { wood: 0, food: 0 });
    const n = night(evening(c, [{ do: 'leave' }, { do: 'chop' }]));
    // Twenty in hand, twelve carried: the biggest pile is left to get smaller first.
    expect(n.camp.seats[0]).toMatchObject({ wood: 6 - 3, food: 6 - 2 });
    expect(n.record.sides[1].short).toEqual(['food']);
    expect(n.camp.seats[1].wood).toBe(8 - 3);
  });

  it('never makes goods: whatever two players do, what there is afterwards is what there was, less what burned and was eaten', () => {
    const roll = g.stream(1234);
    let together = 0;
    for (let i = 0; i < 400; i++) {
      let c = { ...fresh(roll), day: 1 + roll(12), huts: roll(4) };
      for (const s of g.SEATS) c = put(c, s, { wood: roll(20), food: roll(20), day: 1 + roll(40) });
      for (const s of g.SEATS) c = g.computerTurn(c, s, roll, NOW);
      const waiting = goods(c) + c.seats.reduce((n, s) => n + (['send', 'settle'].includes(s.turn.options![s.turn.pick!].do) ? g.priceOf(s.turn.options![s.turn.pick!]).wood + g.priceOf(s.turn.options![s.turn.pick!]).food : 0), 0);
      const n = night(c);
      const used = n.record.sides.reduce((sum, s) => sum + s.burned.wood + s.burned.food + s.took.wood + s.took.food, 0);
      // Two who build the same thing on one night: the second one's wood comes back.
      const [a, b] = c.seats.map((s) => s.turn.options![s.turn.pick!]) as [g.Option, g.Option];
      const back = a.do === 'build' && b.do === 'build' && a.what === b.what ? g.BUILDS[a.what].wood : 0;
      const gone = n.fates.every((f) => f !== 'left') ? 0 : waiting - used - goods(n.camp);
      expect(n.camp.seats.every((s) => s.wood >= 0 && s.food >= 0 && s.health >= 0 && s.health <= 10)).toBe(true);
      // Only when both walk out at once is anything left lying there.
      if (c.seats.some((s) => s.turn.options![s.turn.pick!].do !== 'leave')) expect(goods(n.camp)).toBe(waiting + back - used);
      else expect(gone).toBeGreaterThanOrEqual(0);
      if (n.goesOn) together += 1;
    }
    expect(together).toBeGreaterThan(100);
  });
});

describe('a partner who stops playing', () => {
  it('can be left after a day without a turn, and not before, and nothing moves until then', () => {
    const c = turn(fresh(), 0, { haul: home, answer: 'no', options: [REST, { do: 'chop' }], pick: 0, ask: { good: 'wood', n: 1 } });
    expect(g.mayMoveOn(c, 0, NOW + g.AWAY_MS - 1)).toBe(false);
    expect(g.mayMoveOn(c, 0, NOW + g.AWAY_MS)).toBe(true);
    // The one everybody waits for cannot use it on the one who is done.
    expect(g.mayMoveOn(c, 1, NOW + 30 * g.AWAY_MS)).toBe(false);
    expect(g.nightReady(c)).toBe(false);
  });

  it('whoever goes takes back what today cost them and keeps the huts, and the computer takes the seat', () => {
    const c = turn({ ...fresh(), day: 9, huts: 2 }, 0, { haul: home, answer: 'okay', options: [{ do: 'send', good: 'wood', n: 4 }, REST] });
    const spent = ok(g.choose(c, 0, 0, NOW));
    const { pack, camp } = g.moveOn(spent, 0, g.stream(2), NOW);
    expect(pack).toEqual({ wood: 6, food: 6, day: 1, health: 10, huts: 2, things: [] });
    expect(camp.seats[0]).toMatchObject({ wood: 6, food: 6, health: 10 });
    expect(g.stepOf(camp.seats[0].turn)).toBe('gather');
    expect([camp.seats[1], camp.huts, camp.tookOver]).toEqual([spent.seats[1], 2, 9]);
  });
});

describe('the computer', () => {
  it('takes a whole turn by the rules, and two of them always get a run to its end', () => {
    const roll = g.stream(8);
    for (let i = 0; i < 12; i++) {
      let c = fresh(roll);
      for (let day = 0; ; day++) {
        expect(day).toBeLessThan(1000);
        for (const s of g.SEATS) c = g.computerTurn(c, s, roll, NOW);
        expect(g.nightReady(c)).toBe(true);
        const n = g.nightfall(c, roll, NOW);
        c = n.camp;
        if (!n.goesOn) break;
      }
    }
  });
});

describe('how long a run lasts', () => {
  /** Plays until somebody is gone, gathering what is meant to be gathered, give or take one. */
  const run = (seed: number, mind: (o: g.Option, c: g.Camp, s: g.SeatNo) => number, answer: g.Answer): number => {
    const roll = g.stream(seed);
    for (let c = fresh(roll); ; ) {
      if (c.day > 400) return 400;
      for (const s of g.SEATS) {
        // Either place, and no better at the harder ones than in the woods.
        const went = roll(c.seats[s].turn.places.length);
        const { par, woodIn100, place = 'woods' } = c.seats[s].turn.places[went]!;
        const n = Math.round((par * 100) / g.PLACE_PERCENT[place]) + [-1, 0, 0, 0, 1][roll(5)]!;
        const wood = Math.round((n * woodIn100) / 100);
        c = put(c, s, { wood: c.seats[s].wood + wood, food: c.seats[s].food + n - wood });
        c = ok(g.say(turn(c, s, { went, haul: { wood, food: n - wood, back: true } }), s, answer, roll, NOW));
        const [a, b] = c.seats[s].turn.options!.map((o) => mind(o, c, s)) as [number, number];
        c = ok(g.choose(c, s, a >= b ? 0 : 1, NOW));
        if (g.stepOf(c.seats[s].turn) === 'ask') c = ok(g.askFor(c, s, g.wishOf(c, s), NOW));
      }
      const n = g.nightfall(c, roll, NOW);
      if (!n.goesOn) return n.camp.day - 1;
      c = n.camp;
    }
  };
  const helpful = (o: g.Option, c: g.Camp, s: g.SeatNo): number => {
    const me = c.seats[s];
    if (o.do === 'send') return me[o.good] - o.n >= g.nightCost(me.day, c)[o.good] ? 80 : 25;
    return { watch: 90, settle: 70, build: 95, hut: 100, share: 60, rest: me.health < 7 ? 70 : 35, chop: 40, lean: 45, leave: -1 }[o.do];
  };
  const selfish = (o: g.Option): number => ({ rest: 5, lean: 6, chop: 4, share: 2, hut: 1, build: 1, settle: 0, watch: 0, send: 0, leave: -1 })[o.do];

  it('two who help each other outlast two who do not, some get past seventy days, and nobody goes on for ever', () => {
    const many = (mind: typeof helpful, answer: g.Answer): number[] => Array.from({ length: 120 }, (_, i) => run(i + 1, mind, answer)).sort((a, b) => a - b);
    const [good, bad] = [many(helpful, 'okay'), many(selfish, 'silent')];
    expect(good[60]!).toBeGreaterThan(bad[60]! * 1.3);
    expect(bad[60]!).toBeGreaterThanOrEqual(7);
    expect(good.filter((n) => n >= 70).length).toBeGreaterThan(10);
    expect(Math.max(good[119]!, bad[119]!)).toBeLessThan(200);
  });
});

describe('the other places', () => {
  const at = (place: g.Place, seed = 7, more: Partial<g.ClearingSpec> = {}): g.Clearing => g.layOut({ seed, par: 12, woodIn100: 50, place, ...more });
  const go = (c: g.Clearing, run: g.Run, heading: number, ticks: number): g.Run => {
    run.heading = heading;
    for (let i = 0; i < ticks; i++) g.step(c, run);
    return run;
  };

  it('open one by one as a run goes on, two to pick from once there are two, and the new one on the day it opens', () => {
    expect(g.OPENINGS.map((o) => [o.day, o.place])).toEqual([[3, 'river'], [5, 'den'], [10, 'deep'], [20, null]]);
    expect([g.opensOn(3)?.place, g.opensOn(4), g.nextOpening(5)?.day, g.nextOpening(20)]).toEqual(['river', null, 10, null]);
    const roll = g.stream(31);
    for (const day of [1, 2, 3, 4, 5, 9, 10, 30]) {
      for (let i = 0; i < 20; i++) {
        const places = g.meet([{ ...g.NEW_PACK, day }, g.NEW_PACK], roll, NOW).seats[0].turn.places.map((p) => p.place ?? 'woods');
        expect(new Set(places).size).toBe(day < 3 ? 1 : 2);
        for (const p of places) expect(g.PLACE_FROM[p]).toBeLessThanOrEqual(day);
        const opens = g.opensOn(day)?.place;
        if (opens) expect(places).toContain(opens);
      }
    }
  });

  it('give back about what they promise, walked the same on both sides, and nothing lies where it cannot be reached', () => {
    const roll = g.stream(12);
    for (const place of g.PLACES) {
      let [brought, par] = [0, 0];
      for (let i = 0; i < 40; i++) {
        const spec: g.ClearingSpec = { seed: roll(2 ** 31 - 1), par: 4 + roll(12), woodIn100: 20 + roll(60), place, wind: [0, g.WIND, -g.WIND][i % 3]!, sled: i % 2 === 0, dark: i % 4 === 0 ? 480 : 400 };
        const c = g.layOut(spec);
        const trail = g.stroll(c);
        expect(g.isTrail(trail, g.darkOf(c))).toBe(true);
        const run = g.walk(c, trail);
        expect(g.walk(g.layOut(JSON.parse(JSON.stringify(spec)) as g.ClearingSpec), trail)).toEqual(run);
        expect([run.x, run.y, run.bear.x, run.bear.y].every(Number.isInteger)).toBe(true);
        brought += g.haulOf(run).wood + g.haulOf(run).food;
        par += spec.par;
        for (const p of c.piles) for (const t of c.trees) for (const tick of [0, 90, 260]) expect(Math.hypot(g.pileAt(p, tick).x - t.x, g.pileAt(p, tick).y - t.y), place).toBeGreaterThan(t.r);
      }
      expect(brought / par, place).toBeGreaterThan(0.75);
      expect(brought / par, place).toBeLessThan(1.4);
    }
  });

  it('the river slows you and carries you along, and its fish swim', () => {
    const c = at('river');
    const still = go(c, { ...g.begin(), x: 1000, y: 1200 }, g.STILL, 20);
    expect([still.x, still.y]).toEqual([1000 + 20 * g.RIVER.pushes, 1200]);
    const bank = go(c, { ...g.begin(), x: 1000, y: 1800 }, g.STILL, 20);
    expect(bank.x).toBe(1000);
    const empty = { ...c, piles: [], trees: [] };
    const up = (y: number): number => y - go(empty, { ...g.begin(), x: 1000, y }, 12, 5).y;
    expect(up(1400)).toBeLessThan(up(2000) * 0.7);
    const fish = c.piles.filter((p) => p.swims);
    expect(fish.length).toBeGreaterThan(0);
    for (const f of fish) {
      const seen = Array.from({ length: 480 }, (_, t) => g.pileAt(f, t));
      expect(seen.every((s) => s.y > g.RIVER.top && s.y < g.RIVER.bottom && s.x >= 0 && s.x <= g.FIELD.w)).toBe(true);
      expect(new Set(seen.map((s) => s.x)).size).toBeGreaterThan(100);
    }
  });

  it('the bear sleeps until something near it is taken, runs down full arms and not empty ones, and never comes to the fire', () => {
    const bare = { ...at('den'), trees: [] };
    const c = { ...bare, piles: [{ x: 1600, y: 800, good: 'food' as const, n: 12 }] };
    expect(go({ ...bare, piles: [] }, { ...g.begin(), x: 1600, y: 1000 }, g.STILL, 100).bear).toEqual({ x: g.BEAR.x, y: g.BEAR.y, up: false });
    const greedy = go(c, { ...g.begin(), x: 1600, y: 1000 }, g.STILL, 1);
    expect([greedy.carrying.food, greedy.bear.up]).toEqual([12, true]);
    go(c, greedy, 4, 60);
    expect([greedy.dropped, greedy.carrying.food, greedy.safe.food, greedy.bear.up]).toEqual([12, 0, 0, false]);
    const light = go({ ...c, piles: [{ ...c.piles[0]!, n: 2 }] }, { ...g.begin(), x: 1600, y: 1000 }, g.STILL, 1);
    go({ ...c, piles: [] }, light, 4, 60);
    expect([light.dropped, light.safe.food, light.bear.up]).toEqual([0, 2, false]);
  });

  it('wind pushes until you are at the fire, and a sled makes light of a load', () => {
    const c = { ...at('woods', 3, { wind: g.WIND }), piles: [], trees: [] };
    expect(go(c, { ...g.begin(), x: 500, y: 600 }, g.STILL, 10).x).toBe(500 + 10 * g.WIND);
    expect(go(c, g.begin(), g.STILL, 10).x).toBe(g.FIRE.x);
    expect([g.pace(12, 12), g.pace(12, 12, true)]).toEqual([17, 30]);
  });

  it('is picked once: the other place is gone, and a place that is not there is refused', () => {
    const c = g.meet([{ ...g.NEW_PACK, day: 6 }, g.NEW_PACK], g.stream(1), NOW);
    for (const bad of [2, -1, '0', 0.5, null]) expect(why(g.setOut(c, 0, bad, NOW)), String(bad)).toBe('bad');
    const out = ok(g.setOut(c, 0, 1, NOW));
    expect(ok(g.setOut(out, 0, 0, NOW + 5)).seats[0].turn).toMatchObject({ went: 1, gatherAt: NOW + 5 });
    expect(g.placeOf(out.seats[0].turn)).toEqual(out.seats[0].turn.places[1]);
  });

  it('a lit path gives four more seconds, and only that', () => {
    const lit = { ...g.NEW_PACK, things: ['path'] as const };
    const c = ok(g.setOut(g.meet([lit, g.NEW_PACK], g.stream(1), NOW), 0, 0, NOW));
    const trail = { turns: [], end: 480 };
    expect(why(g.comeBack(c, 0, trail, NOW + 24 * SECOND))).toBe('ok');
    expect(why(g.comeBack(ok(g.setOut(fresh(), 0, 0, NOW)), 0, trail, NOW + 24 * SECOND))).toBe('bad');
    expect(why(g.comeBack(c, 0, trail, NOW + 24 * SECOND + g.LATE_MS + 1))).toBe('late');
  });
});

describe('days that differ', () => {
  const pass = (c: g.Camp, roll: g.Roll): g.Night => {
    let at = c;
    for (const s of g.SEATS) at = g.computerTurn(put(at, s, { wood: 12, food: 12, health: 10 }), s, roll, NOW);
    return g.nightfall(at, roll, NOW);
  };

  it('bring one thing at a time: wolves, a storm, a sky or a visitor, and never the same sky twice running', () => {
    const roll = g.stream(88);
    const seen = new Set<string>();
    let plain = 0;
    let days = 0;
    for (let run = 0; run < 30; run++) {
      let c = fresh(roll);
      for (let n = 0; n < 25; n++) {
        const night = pass(c, roll);
        if (!night.goesOn) break;
        const next = night.camp;
        const hard = next.day % 4 === 0 || next.seats.some((s) => s.day % 7 === 0);
        expect([next.sky !== 'clear', next.visitor !== null, hard].filter(Boolean).length).toBeLessThanOrEqual(1);
        if (next.sky !== 'clear') expect(next.sky).not.toBe(c.sky);
        // Wolves are asked about the evening before, and nothing else is.
        expect(next.seats.map((s) => s.ask.good === 'watch')).toEqual([next.day % 4 === 0, next.day % 4 === 0]);
        seen.add(next.sky).add(next.visitor?.who ?? 'nobody');
        days += 1;
        if (!hard && next.sky === 'clear' && !next.visitor) plain += 1;
        c = next;
      }
    }
    expect([...seen].sort()).toEqual(['clear', 'dog', 'fog', 'frost', 'nobody', 'plenty', 'trader', 'wind']);
    expect(plain / days).toBeLessThan(0.3);
  });

  it('a cold night burns two more, a storm with nothing in the sky does not, and a smokehouse saves one food', () => {
    expect(g.nightCost(1, { huts: 0, sky: 'frost' })).toEqual({ wood: 5, food: 2 });
    expect(g.nightCost(1, { huts: 3, sky: 'frost' })).toEqual({ wood: 2, food: 2 });
    expect(g.nightCost(1, { huts: 0, things: ['smokehouse'] })).toEqual({ wood: 3, food: 1 });
    expect(g.nightCost(1, { huts: 0, sky: 'wind' })).toEqual(g.nightCost(1, { huts: 0 }));
  });

  it('a trader swaps once with each, and a dog is fed once and stays', () => {
    const shop: g.Camp = { ...fresh(), visitor: { who: 'trader', wants: { good: 'wood', n: 3 }, gives: { good: 'food', n: 5 } } };
    const swapped = ok(g.deal(shop, 0, NOW));
    expect(swapped.seats[0]).toMatchObject({ wood: 3, food: 11 });
    expect([why(g.deal(swapped, 0, NOW)), why(g.deal(swapped, 1, NOW)), why(g.deal(put(shop, 0, { wood: 2 }), 0, NOW)), why(g.deal(fresh(), 0, NOW))]).toEqual(['turn', 'ok', 'short', 'turn']);
    // Once the evening's two things are drawn, a swap may not eat what one of them costs: it would be paid for with nothing.
    const turn = swapped.seats[0].turn;
    const choosing = put(shop, 0, { wood: g.HUT_WOOD, turn: { ...turn, dealt: false, haul: { wood: 0, food: 0 }, answer: g.ANSWERS[0], options: [{ do: 'hut' }, REST] } });
    expect(why(g.deal(choosing, 0, NOW))).toBe('short');
    expect(why(g.deal(put(choosing, 0, { wood: g.HUT_WOOD + 3 }), 0, NOW))).toBe('ok');
    const stray: g.Camp = { ...fresh(), visitor: { who: 'dog', wants: g.DOG_EATS } };
    const fed = ok(g.deal(stray, 1, NOW));
    expect([fed.things, fed.seats[1].food, why(g.deal(fed, 0, NOW))]).toEqual([['dog'], 4, 'turn']);
    expect(night(evening(fed, [REST, REST])).camp.things).toEqual(['dog']);
  });
});

describe('the wolves', () => {
  const WATCHING: g.Option = { do: 'watch' };
  const den = (change: Partial<g.Camp> = {}): g.Camp => {
    const c = put(put(fresh(), 0, { wood: 9, food: 9, health: 6, ask: g.WATCH }), 1, { wood: 9, food: 9, health: 6, ask: g.WATCH });
    return { ...c, day: 4, ...change };
  };
  const after = (c: g.Camp, did: readonly [g.Option, g.Option], said?: readonly [g.Answer, g.Answer]): readonly [number, number][] => night(evening(c, did, said)).record.sides.map((s) => [s.change, s.took.wood + s.took.food]);

  it('take four from each when nobody is up, hurt one who watches alone, and do nothing to two', () => {
    expect(after(den(), [REST, { do: 'chop' }])).toEqual([[3, 4], [1, 4]]);
    expect(after(den(), [WATCHING, { do: 'chop' }])).toEqual([[1 - g.WATCH_ALONE, 0], [1, 0]]);
    expect(after(den(), [WATCHING, WATCHING])).toEqual([[1 + g.WATCH_BOTH, 0], [1 + g.WATCH_BOTH, 0]]);
    expect(after(den({ day: 3 }), [REST, { do: 'chop' }])).toEqual([[3, 0], [1, 0]]);
  });

  it('a dog halves what they get, and a tower keeps a lone watch safe', () => {
    expect(after(den({ things: ['dog'] }), [{ do: 'chop' }, { do: 'chop' }])).toEqual([[1, 2], [1, 2]]);
    expect(after(den({ things: ['tower'] }), [WATCHING, { do: 'chop' }])).toEqual([[1, 0], [1, 0]]);
  });

  it('an okay to keep watch is a promise like any other, and leaves no debt of goods', () => {
    const n = night(evening(den(), [WATCHING, { do: 'chop' }], ['okay', 'okay']));
    expect(n.record.sides.map((s) => s.kept)).toEqual([true, false]);
    expect(n.camp.seats.map((s) => [s.word, s.owes])).toEqual([[['kept'], null], [['broken'], null]]);
  });

  it('are asked about by themselves the evening before, so that day has one step less', () => {
    const c = turn({ ...fresh(), day: 3 }, 0, { haul: home, answer: 'no', options: [REST, { do: 'chop' }] });
    const chosen = ok(g.choose(c, 0, 0, NOW)).seats[0].turn;
    expect([chosen.ask, g.stepOf(chosen)]).toEqual([g.WATCH, 'done']);
    // Nobody can ask for a watch on any other day.
    const other = ok(g.choose({ ...c, day: 2 }, 0, 0, NOW));
    expect([g.stepOf(other.seats[0].turn), why(g.askFor(other, 0, g.WATCH, NOW))]).toEqual(['ask', 'bad']);
  });
});

describe('what lasts', () => {
  it('is built once, belongs to the camp, and stays with whoever stays', () => {
    const rich = put(put(fresh(), 0, { wood: 9 }), 1, { wood: 9 });
    const both = night(evening(rich, [{ do: 'build', what: 'sled' }, { do: 'build', what: 'sled' }]));
    expect(both.camp.things).toEqual(['sled']);
    expect(both.camp.seats.map((s) => s.wood)).toEqual([9 - 4 - 3, 9 - 3]);
    expect(both.camp.seats.every((s) => s.turn.places.every((p) => p.sled))).toBe(true);
    const gone = night(evening({ ...rich, things: ['sled', 'dog'] }, [{ do: 'leave' }, REST]));
    expect([g.packOf(gone.camp, 0, 'left').things, g.packOf(gone.camp, 1, 'stays').things]).toEqual([[], ['sled', 'dog']]);
    // Two who each bring something have both.
    expect(g.meet([{ ...g.NEW_PACK, things: ['dog'] }, { ...g.NEW_PACK, things: ['sled'] }], g.stream(1), NOW).things).toEqual(['sled', 'dog']);
  });
});

describe('a word', () => {
  const asking = (n: number, more: Partial<g.Seat> = {}): g.Camp => put(put(fresh(), 0, { wood: 9, food: 9, health: 4, ...more }), 1, { wood: 9, food: 9, health: 4, ask: { good: 'wood', n } });
  const send = (n: number): g.Option => ({ do: 'send', good: 'wood', n });
  const mine = (n: g.Night): g.Seat => n.camp.seats[0];

  it('is kept, kept in part or broken, and what is left of it is owed', () => {
    const night_ = (did: g.Option, said: g.Answer = 'okay'): g.Seat => mine(night(evening(asking(4), [did, REST], [said, 'no'])));
    expect([night_(send(4)).word, night_(send(4)).owes]).toEqual([['kept'], null]);
    expect([night_(send(2)).word, night_(send(2)).owes]).toEqual([['part'], { good: 'wood', n: 2 }]);
    expect([night_(REST).word, night_(REST).owes]).toEqual([['broken'], { good: 'wood', n: 4 }]);
    for (const said of ['no', 'silent'] as const) expect([night_(REST, said).word, night_(REST, said).owes]).toEqual([[], null]);
  });

  it('can be made good: paid in full it counts as kept late and heals both, paid in part it is still owed', () => {
    const owing = asking(3, { owes: { good: 'food', n: 4 }, word: ['kept', 'broken'] });
    const paid = night(evening(owing, [{ do: 'settle', good: 'food', n: 4 }, { do: 'chop' }]));
    expect([mine(paid).word, mine(paid).owes, paid.record.sides.map((s) => s.change), paid.record.sides[1].got.food]).toEqual([['kept', 'late'], null, [2, 2], 4]);
    const some = night(evening(owing, [{ do: 'settle', good: 'food', n: 3 }, { do: 'chop' }]));
    expect([mine(some).word, mine(some).owes, mine(some).health]).toEqual([['kept', 'broken'], { good: 'food', n: 1 }, 5]);
  });

  it('is offered to be made good to whoever can, and heals more once three in a row were kept', () => {
    const roll = g.stream(6);
    let offered = 0;
    for (let i = 0; i < 300; i++) {
      const c = turn(asking(3, { owes: { good: 'food', n: 4 } }), 0, { haul: home });
      if (ok(g.say(c, 0, 'okay', roll, NOW)).seats[0].turn.options!.some((o) => o.do === 'settle')) offered += 1;
      const poor = ok(g.say(put(c, 0, { food: 1 }), 0, 'okay', roll, NOW)).seats[0].turn.options!;
      expect(poor.some((o) => o.do === 'settle')).toBe(false);
    }
    expect(offered).toBeGreaterThan(80);
    const third = night(evening(asking(2, { word: ['kept', 'kept'] }), [send(2), { do: 'chop' }], ['okay', 'no']));
    expect(third.record.sides.map((s) => s.change)).toEqual([3, 3]);
  });

  it('remembers twelve, and starts clean with somebody new', () => {
    const long = Array.from({ length: 12 }, (): g.Mark => 'kept');
    expect(g.marked(long, 'broken')).toEqual([...long.slice(1), 'broken']);
    const moved = g.moveOn(asking(2, { word: ['broken'], owes: { good: 'wood', n: 2 } }), 0, g.stream(1), NOW);
    expect(moved.camp.seats[0]).toMatchObject({ word: [], owes: null });
  });
});

it('a camp kept since before any of this opens with a clear sky, one place to gather and nothing owed', () => {
  const old = JSON.parse(JSON.stringify(fresh())) as Record<string, unknown> & { seats: { turn: Record<string, unknown> & { places: unknown[] } }[] };
  for (const key of ['sky', 'things', 'visitor']) delete old[key];
  for (const seat of old.seats as (Record<string, unknown> & { turn: Record<string, unknown> & { places: unknown[] } })[]) {
    Object.assign(seat.turn, { clearing: seat.turn.places[0], gatherAt: NOW });
    for (const key of ['places', 'went', 'dealt']) delete seat.turn[key];
    for (const key of ['owes', 'word']) delete seat[key];
  }
  const camp = g.thaw(old as unknown as g.Camp);
  expect(camp).toMatchObject({ sky: 'clear', things: [], visitor: null });
  const back = ok(g.comeBack(camp, 0, { turns: [], end: 400 }, NOW + 20 * SECOND));
  expect(g.campView(back, 0, 'c', { card: null, computer: true }, NOW)).toMatchObject({ step: 'answer', places: [{ place: 'woods' }], went: 0, owed: { byMe: null } });
  expect(g.thaw(camp)).toEqual(camp);
  expect(g.thawPack({ wood: 1, food: 1, day: 3, health: 9, huts: 1 } as g.Pack).things).toEqual([]);
});

describe('what a page is sent', () => {
  const partner: g.Partner = { card: null, computer: true };

  it('never holds an option before the promise, or anything of the other player before the morning', () => {
    const roll = g.stream(55);
    for (let i = 0; i < 40; i++) {
      let c: g.Camp = put(fresh(roll), 1, { wood: 7717, food: 8818, health: 9 });
      c = g.computerTurn(c, 1, roll, NOW);
      const theirs = c.seats[1].turn;
      const check = (): g.CampView => {
        const view = g.campView(c, 0, 'camp', partner, NOW);
        const text = JSON.stringify(view);
        // What they have, what they were offered, what they picked and what they will ask for.
        for (const secret of ['"wood":', '"had"', '"clearing"', '"seed"', '"par"', '"woodIn100"', '7717', '8818']) expect(text.replace(/"(got|lost|took|burned|haul)":\{[^}]*\}/g, ''), secret).not.toContain(secret);
        expect(view.theirAnswer).toBe(theirs.answer);
        expect(view.morning).toBeNull();
        expect(view.theirAsk).toEqual(g.OPENING_ASKS[1]);
        return view;
      };
      c = ok(g.setOut(c, 0, 0, NOW));
      expect(check()).toMatchObject({ step: 'gather', options: null });
      c = turn(c, 0, { haul: home });
      expect(check()).toMatchObject({ step: 'answer', options: null });
      c = ok(g.say(c, 0, 'silent', roll, NOW));
      expect(check()).toMatchObject({ step: 'choose', options: c.seats[0].turn.options });
    }
    // Options that were somehow stored early are still not sent.
    const early = turn(fresh(), 0, { haul: home, options: [REST, { do: 'hut' }] });
    expect(g.campView(early, 0, 'camp', partner, NOW).options).toBeNull();
  });

  it('tells in the morning what they did, and only when the run is over what they could have done', () => {
    const c = evening(put(fresh(), 0, { ask: { good: 'food', n: 2 } }), [REST, { do: 'hut' }], ['silent', 'okay']);
    const n = night(c);
    const view = g.campView(n.camp, 0, 'camp', partner, NOW);
    expect(view.morning).toMatchObject({ answer: 'okay', did: { do: 'hut' }, kept: false, asked: { good: 'food', n: 2 }, myDeed: REST, wolves: false });
    expect(JSON.stringify(view.morning)).not.toContain('options');
    expect(g.storyOf([n.record], 0)).toEqual([{ day: 1, them: expect.objectContaining({ answer: 'okay', options: [{ do: 'hut' }, REST], pick: 0, had: true }) as unknown, you: expect.objectContaining({ answer: 'silent' }) as unknown }]);
  });
});
