// Fire Alarm's rules (docs/FIRE_ALARM.md): the jobs, the throw, the secret fuse, lives and cheap shots.
import { describe, expect, it } from 'vitest';
import { party } from '@quad/core';

const { fire: f } = party;
const g = f.firealarm;
type S = party.fire.FireState;
type V = party.fire.FireView;
const name = (id: string): string => `@${id}`;
const people = (k: number): string[] => Array.from({ length: k }, (_, i) => `p${i}`);
const lit = (k = 4, seed = 's'): S => g.tick(g.start({ players: people(k), seed, at: 0 }), f.READY_MS);
const say = (s: S, who: string, move: unknown, at: number): S => {
  const out = g.move(s, who, move, at);
  if (!out) throw new Error(`refused: ${who} ${JSON.stringify(move)}`);
  return out;
};
/** The job on whoever has the alarm, done as fast as it can be. Returns when it was done. */
function work(s: S, at: number): [S, number] {
  const { on, job, off } = s.alarm!;
  if (job === 'switches') return [off.reduce((x, i) => say(x, on, { t: 'flip', i }, at), s), at];
  const until = at + (job === 'cover' ? f.COVER_MS : f.CORNERS_MS);
  return [say(say(s, on, { t: 'hold' }, at), on, { t: 'held' }, until), until];
}

describe('Fire Alarm', () => {
  it('needs the job done before it can be thrown, whichever job it is', () => {
    const seen = new Set<string>();
    for (let i = 0; seen.size < 3; i += 1) {
      const s = lit(4, `j${i}`);
      const { on, job } = s.alarm!;
      seen.add(job);
      const to = s.players.findIndex((p) => p !== on);
      expect(g.move(s, on, { t: 'throw', to }, f.READY_MS)).toBeNull();
      const [done, at] = work(s, f.READY_MS);
      expect(say(done, on, { t: 'throw', to }, at).alarm).toMatchObject({ on: s.players[to], from: on, done: false, n: 2 });
      if (job === 'switches') continue;
      // Let go too soon, or say it was held without holding it.
      expect(g.move(s, on, { t: 'held' }, f.READY_MS + 9_000)).toBeNull();
      const held = say(s, on, { t: 'hold' }, f.READY_MS);
      expect(g.move(held, on, { t: 'held' }, f.READY_MS + 900)).toBeNull();
      expect(g.move(say(held, on, { t: 'let' }, f.READY_MS + 500), on, { t: 'held' }, f.READY_MS + 9_000)).toBeNull();
    }
  });

  it('cannot go straight back, to yourself, to someone who is out or to a locked phone', () => {
    let [s, at] = work(lit(4), f.READY_MS);
    const a = s.alarm!.on;
    const b = s.players.find((p) => p !== a)!;
    expect(g.move(s, a, { t: 'throw', to: s.players.indexOf(a) }, at)).toBeNull();
    [s, at] = work(say(s, a, { t: 'throw', to: s.players.indexOf(b) }, at), at);
    expect(g.move(s, b, { t: 'throw', to: s.players.indexOf(a) }, at)).toBeNull();
    const [c, d] = s.players.filter((p) => p !== a && p !== b) as [string, string];
    expect(g.move({ ...s, lives: { ...s.lives, [c]: 0 } }, b, { t: 'throw', to: s.players.indexOf(c) }, at)).toBeNull();
    expect(g.move(g.dark!(s, [d], at), b, { t: 'throw', to: s.players.indexOf(d) }, at)).toBeNull();
    // With two left there is nobody else, so back it goes.
    expect(g.move({ ...s, lives: { [a]: 1, [b]: 1, [c]: 0, [d]: 0 } }, b, { t: 'throw', to: s.players.indexOf(a) }, at)).not.toBeNull();
  });

  it('blows between ten and twenty five seconds in, and no phone is told when', () => {
    const fuses = new Set<number>();
    for (let i = 0; i < 200; i += 1) {
      let s = lit(3, `f${i}`);
      const start = f.READY_MS;
      const heats: number[] = [];
      while (s.phase === 'live') {
        // The room sends its deadline to every page. It is always the next second, whatever is about to happen.
        expect(g.deadline(s)).toBe(s.pulse);
        expect(s.pulse - start).toBe(heats.length * 1_000 + 1_000);
        for (const p of [...s.players, null]) {
          const text = JSON.stringify(g.view(s, p, name));
          for (const secret of [s.blows, ...s.heats]) expect(text).not.toContain(String(secret));
        }
        heats.push((g.view(s, 'p0', name) as V).heat);
        s = g.tick(s, s.pulse);
      }
      expect(heats).toEqual([...heats].sort((a, b) => a - b));
      fuses.add(heats.length);
    }
    expect([Math.min(...fuses), Math.max(...fuses)]).toEqual([f.FUSE_MIN_S, f.FUSE_MAX_S]);
  });

  it('takes a life from whoever has it, and goes on until one is left', () => {
    for (const k of [3, 6, 7, 12]) {
      let s = lit(k);
      let booms = 0;
      for (let i = 0; g.results(s) === null; i += 1) {
        const had = s.alarm?.on;
        const next = g.tick(s, g.deadline(s)!);
        if (next.phase === 'boom' && s.phase === 'live') {
          booms += 1;
          expect(next.lives[had!]).toBe(s.lives[had!]! - 1);
        }
        s = next;
      }
      const lives = k >= f.CROWD ? f.CROWD_LIVES : f.LIVES;
      expect(booms).toBeGreaterThanOrEqual((k - 1) * lives);
      const places = g.results(s)!.map((r) => r.place);
      expect(places).toEqual(people(k).map((_, i) => i + 1));
      expect((g.ending!(s, name) as party.fire.FireEnding).order[0]).toBe(name(g.results(s)![0]!.userId));
    }
  });

  it('gives a player who is out one cheap shot a round, and nobody else any', () => {
    const s = { ...lit(4), lives: { p0: 0, p1: 1, p2: 1, p3: 1 }, out: ['p0'] };
    const shot = say(s, 'p0', { t: 'smoke', to: 1 }, 5_000);
    expect((g.view(shot, 'p1', name) as V).you!.smokeUntil).toBe(5_000 + f.SMOKE_MS);
    expect((g.view(shot, 'p2', name) as V).you!.smokeUntil).toBe(0);
    expect(g.move(shot, 'p0', { t: 'smoke', to: 2 }, 5_001)).toBeNull();
    expect(g.move(s, 'p1', { t: 'smoke', to: 2 }, 5_000)).toBeNull();
    expect(g.move(s, 'p0', { t: 'smoke', to: 0 }, 5_000)).toBeNull();
  });

  it('leaves the alarm behind when its holder leaves, and ends with one person', () => {
    const s = lit(4);
    const on = s.alarm!.on;
    const now = g.drop(s, on, 5_000);
    expect(now.alarm!.on).not.toBe(on);
    expect(now.players).toContain(now.alarm!.on);
    const two = now.players.slice(0, 2).reduce((x, p) => g.drop(x, p, 5_000), now);
    expect(g.results(two)).toHaveLength(1);
  });
});
