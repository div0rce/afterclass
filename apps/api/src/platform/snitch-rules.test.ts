// Snitch's rules (docs/SNITCH.md). The two secrets come first: nobody is ever told whose mission they are
// watching for, or who is watching theirs, in any picture of any night.
import { describe, expect, it } from 'vitest';
import { party } from '@quad/core';

const { secret: n } = party;
const g = n.snitch;
type S = party.secret.SnitchState;
type V = party.secret.SnitchView;
const name = (id: string): string => `@${id}`;
const people = (k: number): string[] => Array.from({ length: k }, (_, i) => `p${i}`);
const night = (k = 5, minutes = 60, seed = 's'): S => g.move(g.start({ players: people(k), seed, at: 0 }), 'p0', { t: 'night', minutes }, 0)!;
const seat = (s: S, who: string): number => s.players.indexOf(who);

describe('Snitch', () => {
  it('waits for whoever has been there longest to say how long the night is', () => {
    const s = g.start({ players: people(4), seed: 's', at: 0 });
    expect(g.deadline(s)).toBeNull();
    expect(g.move(s, 'p1', { t: 'night', minutes: 60 }, 0)).toBeNull();
    expect(g.move(s, 'p0', { t: 'night', minutes: 61 }, 0)).toBeNull();
    expect(g.move(s, 'p0', { t: 'night', minutes: 60 }, 0)).toMatchObject({ phase: 'night', endsAt: 3_600_000 });
    expect((g.view(g.drop(s, 'p0', 0), 'p1', name) as V).you!.picking).toBe(true);
  });

  it('gives everybody one mission and one other person to catch, all at the same moments', () => {
    for (let seed = 0; seed < 30; seed += 1) {
      let s = night(4 + (seed % 9), 240, `n${seed}`);
      const had: Record<string, number[]> = {};
      for (;;) {
        expect(s.missions.map((m) => m.doer).sort()).toEqual([...s.players].sort());
        expect(s.missions.map((m) => m.watcher).sort()).toEqual([...s.players].sort());
        expect(s.missions.every((m) => m.watcher !== m.doer)).toBe(true);
        expect(new Set(s.missions.map((m) => m.what)).size).toBe(s.players.length);
        for (const m of s.missions) (had[m.doer] ??= []).push(m.what);
        const next = g.deadline(s)!;
        if (next === s.endsAt) break;
        expect(next - s.waves[s.wave]!).toBeGreaterThanOrEqual(n.GAP_MIN_MS);
        expect(next - s.waves[s.wave]!).toBeLessThanOrEqual(n.GAP_MAX_MS);
        s = g.tick(s, next);
      }
      for (const all of Object.values(had)) expect(new Set(all).size).toBe(all.length);
    }
  });

  it('scores both when the right name is tapped, and finds a new watcher when it is the wrong one', () => {
    const s = night();
    const m = s.missions[0]!;
    const right = g.move(s, m.watcher!, { t: 'saw', id: m.id, who: seat(s, m.doer) }, 1)!;
    expect([right.did[m.doer], right.saw[m.watcher!]]).toEqual([1, 1]);
    expect((g.view(right, m.doer, name) as V).you).toMatchObject({ seen: true });
    expect(g.move(right, m.watcher!, { t: 'saw', id: m.id, who: seat(s, m.doer) }, 2)).toBeNull();
    const innocent = s.players.find((p) => p !== m.doer && p !== m.watcher)!;
    let wrong = g.move(s, m.watcher!, { t: 'saw', id: m.id, who: seat(s, innocent) }, 1)!;
    expect([wrong.did, wrong.saw]).toEqual([{}, {}]);
    const seen = new Set([m.watcher!]);
    // It goes round everybody but the one doing it, once each, and then nobody is left to see it.
    for (;;) {
      const at = wrong.missions[0]!.watcher;
      if (at === null) break;
      expect(seen.has(at) || at === m.doer).toBe(false);
      seen.add(at);
      wrong = g.move(wrong, at, { t: 'saw', id: m.id, who: seat(s, s.players.find((p) => p !== m.doer && p !== at)!) }, 2)!;
    }
    expect(seen.size).toBe(s.players.length - 1);
  });

  it('refuses a tap on yourself, on a mission you are not watching, and a wave that has gone', () => {
    const s = night();
    const m = s.missions[0]!;
    expect(g.move(s, m.watcher!, { t: 'saw', id: m.id, who: seat(s, m.watcher!) }, 1)).toBeNull();
    expect(g.move(s, m.doer, { t: 'saw', id: m.id, who: 0 }, 1)).toBeNull();
    for (const who of [-1, 99, 'p0', null]) expect(g.move(s, m.watcher!, { t: 'saw', id: m.id, who }, 1)).toBeNull();
    const later = g.tick(s, g.deadline(s)!);
    expect(g.move(later, m.watcher!, { t: 'saw', id: m.id, who: seat(s, m.doer) }, g.deadline(s)!)).toBeNull();
  });

  it('never tells anybody whose mission it is, or who is watching, all night and at the end', () => {
    let s = night(6, 60, 'secrets');
    const check = (): void => {
      for (const p of [...s.players, null]) {
        const v = g.view(s, p, name) as V;
        // Names are in the list of everybody and the line that says who picks, and nowhere else.
        expect(JSON.stringify({ ...v, people: [], picks: '' })).not.toMatch(/p\d/);
        expect(Object.keys(v.you ?? {}).filter((k) => /doer|watcher|tried|owner|by/.test(k))).toEqual([]);
        for (const w of v.you?.watching ?? []) expect(Object.keys(w).sort()).toEqual(['id', 'what']);
      }
    };
    for (let i = 0; g.results(s) === null; i += 1) {
      check();
      const m = s.missions[i % s.missions.length]!;
      if (m.watcher) s = g.move(s, m.watcher, { t: 'saw', id: m.id, who: seat(s, i % 2 ? m.doer : s.players.find((p) => p !== m.watcher)!) }, 1)!;
      check();
      s = g.tick(s, g.deadline(s)!);
    }
    const end = g.ending!(s, name) as party.secret.SnitchEnding;
    expect(Object.keys(end)).toEqual(['scores']);
    expect(Object.keys(end.scores[0]!).sort()).toEqual(['did', 'handle', 'saw']);
    expect(s.missions).toEqual([]);
  });

  it('keeps everybody in with their phones locked for hours, and lets a real leaver go', () => {
    const games = { snitch: g as party.PartyGame };
    let room = people(4).slice(1).reduce((r, p) => party.apply(r, { t: 'join', userId: p, at: 0 }, games).state, party.open('p0', 0));
    room = party.apply(room, { t: 'start', by: 'p0', gameId: 'snitch', seed: 's', at: 0 }, games).state;
    room = party.apply(room, { t: 'move', userId: 'p0', move: { t: 'night', minutes: 120 }, at: 0 }, games).state;
    expect(party.apply(room, { t: 'here', here: [], at: 1 }, games).verdict).toBe('idle');
    expect(party.deadlineOf(room, games)).toBe((room.game!.state as S).waves[1]);
    for (let at = 0; at < 7_000_000; at += 300_000) room = party.apply(party.apply(room, { t: 'here', here: [], at }, games).state, { t: 'tick', at }, games).state;
    expect(room.game!.players).toEqual(people(4));
    const left = g.drop(night(5), 'p3', 1);
    expect(left.missions.every((m) => m.doer !== 'p3' && m.watcher !== 'p3' && m.watcher !== m.doer)).toBe(true);
    expect(left.missions.every((m) => m.watcher !== null)).toBe(true);
  });

  it('asks for nothing with a drink, a touch or a lie that hurts in it, in few enough words', () => {
    expect(new Set(n.MISSIONS).size).toBe(n.MISSIONS.length);
    for (const m of n.MISSIONS) expect(m.length, m).toBeLessThanOrEqual(60);
    expect(n.MISSIONS.filter((m) => /drink|drunk|beer|shot|kiss|touch|hit|steal|high.?five|fist.?bump|hug|handshake|shake hands|hold hands|poke|tickle|pinch|lean on|piggyback/i.test(m))).toEqual([]);
  });
});
