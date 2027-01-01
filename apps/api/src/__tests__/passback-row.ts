// A row of sitters for tests of Pass It Back (docs/PASSBACK.md): each acts through the game's own moves, once
// every `beat` ms, on what their own phone and the people beside them would tell them. It is how the numbers
// in the game were set, and what holds them there.
import { party } from '@quad/core';

const x = party.exam;
type State = party.exam.PassbackState;
type Slip = party.exam.Slip;

/** The edge to throw over to get a thing from `from` closer to a phone that `wants` it. */
function toward(s: State, from: string, wants: (userId: string) => boolean): party.Way | null {
  const first = new Map<string, party.Way | null>([[from, null]]);
  for (const queue = [from]; queue.length; ) {
    const at = queue.shift() as string;
    if (at !== from && wants(at)) return first.get(at) ?? null;
    for (const way of party.WAYS) {
      const to = party.past(s.table, at, way);
      if (!to || first.has(to) || s.dark.includes(to)) continue;
      first.set(to, first.get(at) ?? way);
      queue.push(to);
    }
  }
  return null;
}

const out = (s: State, u: string): boolean => s.sitters[u]!.strikes >= x.STRIKES;
const needs = (s: State, u: string, q: number): boolean => !out(s, u) && s.sitters[u]!.paper[q] === null && s.sitters[u]!.brain < s.questions[q]!.hard;
const short = (s: State, u: string): boolean => !out(s, u) && s.sitters[u]!.paper.filter(Boolean).length < x.PASS_MARK;

/** `careful`: hides in time. `rats`: the snitch and the saboteur play their own side. */
function choose(s: State, me: string, at: number, careful: boolean, rats: boolean): party.exam.PassbackMove | null {
  const you = s.sitters[me]!;
  const mine = s.things.filter((t) => t.on === me);
  const shown = mine.filter((t) => !t.under);
  const watched = s.tas.some((t) => t.on === me || (t.next === me && t.until - at < 1_500));
  if (out(s, me)) {
    const t = shown[0];
    const way = t && toward(s, me, (u) => short(s, u));
    return t && way ? { t: 'throw', id: t.id, way } : mine.some((m) => m.under) ? { t: 'show' } : null;
  }
  if (careful && watched && shown.length) return { t: 'hide' };
  if (rats && you.role === 'snitch' && you.left > 0 && at - s.phaseAt > 20_000 * (4 - you.left)) {
    const busy = s.table.seats.find((u) => u !== me && !out(s, u) && s.things.some((t) => t.on === u && !t.under));
    if (busy) return { t: 'point', seat: s.table.seats.indexOf(busy) };
  }
  if (you.role === 'friend' && you.left > 0 && you.paper.filter(Boolean).length >= x.PASS_MARK) {
    const poor = s.table.seats.filter((u) => u !== me && !out(s, u)).sort((a, b) => s.sitters[a]!.paper.filter(Boolean).length - s.sitters[b]!.paper.filter(Boolean).length)[0];
    if (poor) return { t: 'point', seat: s.table.seats.indexOf(poor) };
  }
  if (you.work) return at - you.work.at >= x.WORK_MS[you.work.by] ? { t: 'done' } : null;
  const blank = you.paper.flatMap((a, q) => (a === null ? [q] : []));
  const own = blank.find((q) => you.brain >= s.questions[q]!.hard);
  if (watched) return own === undefined ? null : { t: 'work', q: own, by: 'head' };
  if (mine.some((t) => t.under)) return { t: 'show' };
  const fresh = shown.find((t) => t.kind === 'note' && you.paper[t.q!] === null);
  if (fresh) return { t: 'copy', id: fresh.id };
  // A note nobody here wants goes to whoever does; one nobody wants at all is used up.
  for (const t of shown.filter((n): n is Slip => n.kind === 'note')) {
    const way = toward(s, me, (u) => needs(s, u, t.q!));
    return way ? { t: 'throw', id: t.id, way } : { t: 'copy', id: t.id };
  }
  const tool = (['sheet', 'phone'] as const).find((by) => shown.some((t) => t.kind === by));
  if (tool && short(s, me)) {
    const q = blank.find((b) => you.brain < s.questions[b]!.hard && (tool === 'phone' || s.sheet.includes(b)));
    if (q !== undefined) return { t: 'work', q, by: tool };
  }
  const spare = shown.find((t) => t.kind !== 'note' && !(short(s, me) && blank.some((b) => t.kind === 'phone' || s.sheet.includes(b))));
  if (spare) {
    const way = toward(s, me, (u) => short(s, u));
    if (way) return { t: 'throw', id: spare.id, way };
  }
  if (own !== undefined) return { t: 'work', q: own, by: 'head' };
  // Write down what somebody beside you is missing.
  const beside = party.WAYS.flatMap((way) => party.past(s.table, me, way) ?? []);
  const give = you.paper.findIndex((a, q) => a !== null && !s.things.some((t) => t.q === q) && beside.some((u) => needs(s, u, q)));
  return give >= 0 && mine.length < x.DESK ? { t: 'note', q: give } : null;
}

export interface Sat {
  readonly state: State;
  readonly passed: boolean;
  readonly took: number;
  readonly caught: number;
}

export function sitExam(n: number, seed: string, { beat = 1_200, careful = true, rats = true, watch }: { readonly beat?: number; readonly careful?: boolean; readonly rats?: boolean; readonly watch?: (s: State) => void } = {}): Sat {
  const players = Array.from({ length: n }, (_, i) => `p${i}`);
  let s = x.passback.start({ players, seed, at: 0 });
  let took = 0;
  for (let at = 0; s.phase === 'ready' || s.phase === 'exam'; at += 100) {
    s = x.passback.tick(s, at);
    if (s.phase === 'exam')
      players.forEach((me, i) => {
        if (at % beat !== Math.floor((i * beat) / n / 100) * 100) return;
        const move = choose(s, me, at, careful, rats);
        s = (move && x.passback.move(s, me, move, at)) || s;
      });
    watch?.(s);
    took = at - x.READY_MS;
  }
  return { state: s, passed: s.passed === true, took, caught: players.filter((u) => out(s, u)).length };
}
