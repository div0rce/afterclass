// Due at 11:59's rules (docs/DUE.md): where the pieces land, the battery and the one charger, pressing
// together, the grades, and groups of every size who can pass.
import { describe, expect, it } from 'vitest';
import { party } from '@quad/core';

const { project: d } = party;
const g = d.due1159;
type S = party.project.DueState;
const name = (id: string): string => `@${id}`;
const people = (n: number): string[] => Array.from({ length: n }, (_, i) => `p${i}`);
const begin = (n = 4, seed = 's'): S => g.start({ players: people(n), seed, at: 0 });
const working = (n = 4, seed = 's'): S => g.tick(begin(n, seed), d.READY_MS);
const T0 = d.READY_MS;
const say = (s: S, who: string, move: unknown, at: number): S => {
  const out = g.move(s, who, move, at);
  if (!out) throw new Error(`refused: ${who} ${JSON.stringify(move)}`);
  return out;
};
const seat = (s: S, who: string): number => s.players.indexOf(who);
/** Every piece sent straight to whoever needs it. */
const sendAll = (from: S, at: number): S => from.pieces.reduce((s, p) => (p.on === null ? s : say(s, p.on, { t: 'throw', id: p.id, to: seat(s, p.of) }, at)), from);

describe('Due at 11:59', () => {
  it('starts every phone with three pieces and never one of its own, at every size', () => {
    for (let n = d.MIN_GROUP; n <= d.MAX_GROUP; n += 1)
      for (let seed = 0; seed < 20; seed += 1) {
        const s = begin(n, `s${seed}`);
        expect(s.pieces.length).toBe(n * d.PIECES);
        for (const p of s.players) {
          expect(s.pieces.filter((x) => x.on === p).length).toBe(d.PIECES);
          expect(s.pieces.filter((x) => x.of === p).length).toBe(d.PIECES);
        }
        expect(s.pieces.some((x) => x.on === x.of)).toBe(false);
        expect(new Set(Object.values(s.parts)).size).toBe(n);
      }
  });

  it('puts a piece in the part when it reaches its owner, and bounces off a full or a dark phone', () => {
    let s = working();
    const p = s.pieces[0]!;
    const from = p.on!;
    expect(say(s, from, { t: 'throw', id: p.id, to: seat(s, p.of) }, T0).pieces[0]).toMatchObject({ on: null });
    const other = s.players.find((x) => x !== from && x !== p.of)!;
    s = say(s, from, { t: 'throw', id: p.id, to: seat(s, other) }, T0);
    expect(s.pieces.filter((x) => x.on === other).length).toBe(d.SCREEN);
    const q = s.pieces.find((x) => x.on === from && x.of !== other)!;
    const full = say(s, from, { t: 'throw', id: q.id, to: seat(s, other) }, T0);
    expect(full.pieces[q.id]).toMatchObject({ on: from, flew: { back: 'full' } });
    const asleep = g.dark!(s, [other], T0);
    expect(say(asleep, from, { t: 'throw', id: q.id, to: seat(s, other) }, T0).pieces[q.id]).toMatchObject({ on: from, flew: { back: 'dark' } });
  });

  it('refuses what is not yours, nobody, yourself, and anything before the clock starts', () => {
    const s = working();
    const p = s.pieces[0]!;
    const other = s.players.find((x) => x !== p.on)!;
    expect(g.move(s, other, { t: 'throw', id: p.id, to: 0 }, T0)).toBeNull();
    for (const to of [seat(s, p.on!), 9, -1, 1.5, 'x']) expect(g.move(s, p.on!, { t: 'throw', id: p.id, to }, T0)).toBeNull();
    expect(g.move(begin(), p.on!, { t: 'throw', id: p.id, to: seat(s, p.of) }, 1)).toBeNull();
    expect(g.move(s, other, { t: 'submit' }, T0)).toBeNull();
    for (const junk of [null, 1, {}, { t: 'throw' }]) expect(g.move(s, p.on!, junk, T0)).toBeNull();
  });

  it('always has one battery going, never the one with the charger, and a dead phone is dark for ten seconds', () => {
    let s = g.tick(working(), T0 + d.REST_MS);
    const low = s.low!;
    expect(low.who).not.toBe(s.charger);
    const saved = say(s, s.charger, { t: 'charger', to: seat(s, low.who) }, T0 + 6_000);
    expect([saved.low, saved.charger]).toEqual([null, low.who]);
    expect(g.tick(saved, T0 + 6_000 + d.REST_MS).low!.who).not.toBe(low.who);
    s = g.tick(s, low.dies);
    expect(s.dead).toEqual({ who: low.who, until: low.dies + d.DARK_MS });
    const stuck = s.pieces.find((p) => p.on === low.who)!;
    expect(g.move(s, low.who, { t: 'throw', id: stuck.id, to: seat(s, stuck.of) }, low.dies + 1)).toBeNull();
    s = g.tick(s, low.dies + d.DARK_MS);
    expect(s.dead).toBeNull();
    expect(g.move(s, low.who, { t: 'throw', id: stuck.id, to: seat(s, stuck.of) }, low.dies + d.DARK_MS)).not.toBeNull();
  });

  it('hands in when everybody presses together, and loses a piece when they do not', () => {
    const s = sendAll(working(), T0);
    expect(s.phase).toBe('submit');
    let all = s;
    s.players.forEach((p, i) => (all = say(all, p, { t: 'submit' }, T0 + 10_000 + i * 300)));
    expect([all.phase, all.grades]).toEqual(['grade', ['A']]);
    let late = say(s, 'p0', { t: 'submit' }, T0 + 10_000);
    expect(g.move(late, 'p0', { t: 'submit' }, T0 + 10_001)).toBeNull();
    late = g.tick(late, T0 + 10_000 + d.TOGETHER_MS);
    expect([late.phase, late.misses, late.press]).toEqual(['work', 1, null]);
    const lost = late.pieces.filter((p) => p.on !== null);
    expect(lost.length).toBe(1);
    expect(lost[0]!.on).not.toBe(lost[0]!.of);
    expect(sendAll(late, T0 + 12_000).phase).toBe('submit');
  });

  it('does not wait for a phone that is locked to press', () => {
    const s = g.dark!(sendAll(working(), T0), ['p3'], T0);
    let now = s;
    for (const p of ['p0', 'p1', 'p2']) now = say(now, p, { t: 'submit' }, T0 + 1_000);
    expect(now.phase).toBe('grade');
  });

  it('takes no paper that missed its moment, whoever goes dark or leaves before the room catches up', () => {
    const at = T0 + 1_000;
    let pressing = sendAll(working(5), T0);
    for (const p of ['p0', 'p1', 'p2', 'p3']) pressing = say(pressing, p, { t: 'submit' }, at);
    const members = people(5).map((userId) => ({ userId, joinedAt: 0 }));
    const room: party.RoomState = { hostId: 'p0', members, barred: [], last: null, played: 0, game: { id: 'due', n: 1, players: people(5), state: pressing } };
    const after = (cmd: party.RoomCmd): S => party.apply(room, cmd, party.GAMES).state.game!.state as S;
    for (const gone of [(t: number): party.RoomCmd => ({ t: 'here', here: ['p0', 'p1', 'p2', 'p3'], at: t }), (t: number): party.RoomCmd => ({ t: 'leave', userId: 'p4', at: t })]) {
      const late = after(gone(at + d.TOGETHER_MS));
      expect([late.grades, late.misses]).toEqual([[], 1]);
      // In time the same thing hands it in: everybody left has pressed.
      expect(after(gone(at + d.TOGETHER_MS - 1)).phase).toBe('grade');
    }
  });

  it('grades by the clock that is left, and an F is not the end of the semester', () => {
    expect([60, 50, 49, 35, 20, 10, 1, 0].map((left) => d.gradeFor(left, 100))).toEqual(['A', 'A', 'B+', 'B+', 'B', 'C', 'D', 'F']);
    expect(d.gpa(['A', 'B+', 'F'])).toBe(2.5);
    let s = begin();
    let at = 0;
    for (let i = 0; g.results(s) === null; i += 1) {
      expect(i).toBeLessThan(500);
      at = g.deadline(s)!;
      s = g.tick(s, at);
    }
    expect(s.grades).toEqual(['F', 'F', 'F', 'F', 'F']);
    expect(at).toBe(d.TIME_MS.reduce((a, t) => a + t + d.READY_MS + d.GRADE_MS, 0));
    expect(g.ending!(s, name)).toEqual({ grades: s.grades, gpa: 0 });
  });

  it('can be passed by every size of group that throws once every 1.5 seconds each', () => {
    for (let n = d.MIN_GROUP; n <= d.MAX_GROUP; n += 1) {
      let s = begin(n);
      for (let at = 0; g.results(s) === null; at += 1_500) {
        s = g.tick(s, at);
        for (const p of s.players) {
          const mine = s.pieces.find((x) => x.on === p);
          const move = s.phase === 'submit' ? { t: 'submit' } : s.low && s.charger === p ? { t: 'charger', to: seat(s, s.low.who) } : mine ? { t: 'throw', id: mine.id, to: seat(s, mine.of) } : null;
          s = (move && g.move(s, p, move, at)) ?? s;
        }
      }
      expect(s.grades, `${n}`).toEqual(['A', 'A', 'A', 'A', 'A']);
      expect(g.results(s)!.every((r) => r.score === 400 && r.place === 1)).toBe(true);
    }
  });

  it('tells each phone what is on it and nothing about what is on the others', () => {
    const s = working();
    for (const p of s.players) {
      const v = g.view(s, p, name) as party.project.DueView;
      expect(v.you!.pieces.map((x) => x.id)).toEqual(s.pieces.filter((x) => x.on === p).map((x) => x.id));
      // Who owns which part, and whose battery is going, has to be said out loud: no other phone is told.
      expect(Object.keys(v.group[0]!).sort()).toEqual(['dark', 'handle', 'have', 'pressed']);
      for (const x of v.you!.pieces) expect(Object.keys(x).sort()).toEqual(['id', 'part']);
      expect(v.you!.charger).toBe(s.charger === p);
    }
    expect((g.view(s, null, name) as party.project.DueView).you).toBeNull();
  });

  it('closes up when somebody leaves: their part goes, their pieces stay in play, and no piece is lost or doubled', () => {
    for (let seed = 0; seed < 30; seed += 1) {
      const s = working(5, `d${seed}`);
      const now = g.drop(s, 'p2', T0 + 1);
      expect(now.pieces.length).toBe(4 * d.PIECES);
      expect(now.pieces.every((p) => p.of !== 'p2' && p.on !== 'p2' && p.on !== p.of)).toBe(true);
      expect(now.players).toContain(now.charger);
      expect(sendAll(now, T0 + 2).phase).toBe('submit');
    }
  });
});
