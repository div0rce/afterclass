// Wrong Stop's rules (docs/WRONG_STOP.md): nobody has a job and its answer, each job is sent only what it
// sees, and a crew that talks gets further than one that does not.
import { describe, expect, it } from 'vitest';
import { party } from '@quad/core';

const { stops: w } = party;
const g = w.wrongstop;
type S = party.stops.WrongStopState;
type V = party.stops.WrongStopView;
const name = (id: string): string => `@${id}`;
const people = (k: number): string[] => Array.from({ length: k }, (_, i) => `p${i}`);
const begin = (k = 5, seed = 's'): S => g.start({ players: people(k), seed, at: 0 });
const driving = (k = 5, seed = 's'): S => g.tick(begin(k, seed), w.FIRST_MS);
const who = (s: S, duty: party.stops.Duty): string => s.players.find((p) => w.dutiesOf(s, p).includes(duty))!;

/** A crew that says everything out loud, using only what each phone was sent. */
function ride(start: S, { stops = 6, skip = '' } = {}): S {
  let s = start;
  const see = (duty: party.stops.Duty): V => g.view(s, who(s, duty), name) as V;
  const say = (duty: party.stops.Duty, move: unknown, at: number): void => void (s = (duty === skip ? null : g.move(s, who(s, duty), move, at)) ?? s);
  for (let at = 0; g.results(s) === null && s.made < stops; at += 250) {
    s = g.tick(s, at);
    if (s.phase === 'drive') {
      const ahead = [...see('near').road!, ...see('far').road!].filter((h) => h.at > at).sort((a, b) => a.at - b.at)[0];
      const lane = see('wheel').lane!;
      if (ahead && ahead.open !== null && ahead.open !== lane) say('wheel', { t: 'steer', lane: lane + Math.sign(ahead.open - lane) }, at);
      if (ahead?.open === null && ahead.at - at < 2_000) say('horn', { t: 'honk' }, at);
      const next = see('doors').signs!.find((x) => x.at > at);
      if (next?.stop === see('where').stop && !see('cord').pulled) say('cord', { t: 'pull' }, at);
    } else if (s.phase === 'doors') say('doors', { t: 'open', door: see('cord').aboard!.findIndex((side) => side.includes(see('who').rider!)) }, at);
  }
  return s;
}

describe('Wrong Stop', () => {
  it('never puts a job and the answer to it on one phone, and every job is on exactly one', () => {
    const all: party.stops.Duty[] = ['wheel', 'horn', 'cord', 'doors', 'near', 'far', 'who', 'where'];
    const needs: Partial<Record<party.stops.Duty, party.stops.Duty[]>> = { wheel: ['near', 'far'], horn: ['near', 'far'], cord: ['where', 'doors'], doors: ['who', 'cord'] };
    for (let k = w.MIN_CREW; k <= w.MAX_CREW; k += 1) {
      const crew = w.CREWS[k]!;
      expect(crew.length).toBe(k);
      expect(crew.flat().sort()).toEqual([...all].sort());
      for (const duties of crew) for (const d of duties) expect(duties.filter((x) => needs[d]?.includes(x)), `${k}: ${duties.join()}`).toEqual([]);
    }
  });

  it('sends each phone what its job sees and nothing of the others', () => {
    const fields = { wheel: ['lane'], near: ['road'], far: ['road'], doors: ['signs'], cord: ['aboard', 'pulled'], who: ['rider'], where: ['stop'], horn: [] } as const;
    const secret = ['lane', 'road', 'signs', 'aboard', 'pulled', 'rider', 'stop'];
    for (let k = w.MIN_CREW; k <= w.MAX_CREW; k += 1) {
      const s = driving(k);
      for (const p of s.players) {
        const v = g.view(s, p, name) as V;
        expect(secret.filter((f) => f in v).sort()).toEqual([...new Set(v.duties.flatMap((d) => fields[d]))].sort());
      }
      expect(secret.filter((f) => f in (g.view(s, null, name) as V))).toEqual([]);
    }
  });

  it('gets a crew of any size that talks to every stop, and one that goes quiet to none', () => {
    for (let k = w.MIN_CREW; k <= w.MAX_CREW; k += 1)
      for (let seed = 0; seed < 5; seed += 1) {
        const s = ride(begin(k, `r${seed}`), { stops: 15 });
        expect([s.made, s.strikes, s.dents], `${k} r${seed}`).toEqual([15, 0, 0]);
      }
    expect(ride(begin(5), { skip: 'cord' })).toMatchObject({ made: 0, phase: 'over', strikes: w.STRIKES });
    expect(ride(begin(5), { skip: 'doors' }).made).toBe(0);
    expect(ride(begin(5), { skip: 'wheel', stops: 30 }).phase).toBe('over');
  });

  it('misses a stop pulled for too early, too late or not at all, and the wrong door', () => {
    const find = (target: number): S => {
      for (let i = 0; ; i += 1) {
        const s = driving(5, `t${i}`);
        if (s.road.target === target) return s;
      }
    };
    const s = { ...find(1), road: { ...find(1).road, hazards: [] } };
    const [first, second] = s.road.signs as [{ at: number }, { at: number }];
    const pull = (at: number): S => g.move(g.tick(s, at), who(s, 'cord'), { t: 'pull' }, at)!;
    expect(g.tick(pull(first.at - 1), first.at)).toMatchObject({ last: 'early', strikes: 1, phase: 'swap' });
    expect(g.tick(pull(first.at + 1), second.at)).toMatchObject({ phase: 'doors', strikes: 0 });
    expect(g.tick(s, second.at)).toMatchObject({ last: 'missed', strikes: 1 });
    const open = g.tick(pull(first.at + 1), second.at);
    expect(g.move(open, who(open, 'doors'), { t: 'open', door: s.road.door }, second.at + 1)).toMatchObject({ made: 1, last: 'made' });
    expect(g.move(open, who(open, 'doors'), { t: 'open', door: 1 - s.road.door }, second.at + 1)).toMatchObject({ made: 0, last: 'door', strikes: 1 });
    expect(g.tick(open, open.endsAt)).toMatchObject({ last: 'door', strikes: 1 });
  });

  it('dents the bus in a closed lane or a goose nobody honked at, and two dents are a strike', () => {
    const s = driving();
    const [h] = s.road.hazards as [party.stops.Hazard];
    expect(s.road.hazards[0]!.open).not.toBe(s.lane);
    const one = g.tick(s, h.at);
    expect([one.dents, one.strikes, one.crashedAt]).toEqual([1, 0, h.at]);
    expect(g.tick({ ...s, dents: 1 }, h.at)).toMatchObject({ dents: 0, strikes: 1 });
    const goose = { ...s, road: { ...s.road, hazards: [{ at: h.at, open: null }] } };
    const honk = (at: number): S => g.tick(g.move(goose, who(s, 'horn'), { t: 'honk' }, at)!, h.at);
    expect(honk(h.at - w.HONK_MS).dents).toBe(0);
    expect(honk(h.at - w.HONK_MS - 1).dents).toBe(1);
  });

  it('refuses another phone’s job, two lanes at once, and anything between stops', () => {
    const s = driving();
    for (const [duty, move] of [['wheel', { t: 'steer', lane: 0 }], ['cord', { t: 'pull' }], ['horn', { t: 'honk' }]] as const) {
      expect(g.move(s, who(s, duty), move, w.FIRST_MS)).not.toBeNull();
      for (const p of s.players.filter((x) => x !== who(s, duty))) expect(g.move(s, p, move, w.FIRST_MS)).toBeNull();
      expect(g.move(begin(), who(begin(), duty), move, 1)).toBeNull();
    }
    for (const lane of [1, 3, -1, 'x']) expect(g.move(s, who(s, 'wheel'), { t: 'steer', lane }, w.FIRST_MS)).toBeNull();
    expect(g.move({ ...s, lane: 0 }, who(s, 'wheel'), { t: 'steer', lane: 2 }, w.FIRST_MS)).toBeNull();
    expect(g.move(s, who(s, 'doors'), { t: 'open', door: 0 }, w.FIRST_MS)).toBeNull();
  });

  it('passes the jobs round after every stop, and deals them again when somebody leaves', () => {
    const s = driving(5);
    const had = new Set(Array.from({ length: 5 }, (_, leg) => w.dutiesOf({ ...s, leg }, 'p0').join()));
    expect(had.size).toBe(5);
    const now = g.drop(s, 'p0', w.FIRST_MS + 1);
    expect(now).toMatchObject({ phase: 'swap', strikes: 0 });
    expect(now.players.flatMap((p) => w.dutiesOf(now, p)).length).toBe(8);
    expect(ride(now, { stops: 3 }).made).toBe(3);
  });

  it('leaves time to answer even at the end of the line', () => {
    expect(w.doorsMs(99)).toBeGreaterThanOrEqual(3_500);
    expect(w.legMs(99) * (w.SIGNS[1]! - w.SIGNS[0]!)).toBeGreaterThanOrEqual(3_000);
  });
});
