// A crew for tests of Order Up (docs/KITCHEN.md §7): cooks that play through the game's own moves, each
// acting once every `beat` ms, and learning of an order `shout` ms after it lands, which is how long it
// takes to yell it across a table. It is how the numbers in the game were set, and what holds them there.
import { party } from '@quad/core';

const k = party.orderUp;
type State = party.orderUp.KitchenState;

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

function choose(s: State, me: string, at: number, shout: number): party.orderUp.KitchenMove | null {
  const mine = s.food.filter((f) => f.on === me);
  const stands = (u: string, station: party.orderUp.Station): boolean => s.stations[u]?.includes(station) ?? false;
  const heard = s.orders.filter((o) => at - o.at >= shout).sort((a, b) => a.until - b.until);
  if (s.fire?.on === me) return { t: 'douse' };
  const burnt = mine.find((f) => f.place === 'counter' && f.state === 'burnt');
  if (burnt) return { t: 'bin', id: burnt.id };
  for (const f of mine.filter((x) => x.place === 'tool')) {
    const work = k.WORK[k.MADE_AT[f.part] as 'grill'];
    if (at - (f.since ?? at) >= (work.kind === 'taps' ? work.min + 600 : work.from)) return { t: 'take', id: f.id };
  }
  if (stands(me, 'window')) {
    const plate = mine.filter((f) => f.place === 'plate');
    const parts = plate.map((f) => f.part);
    for (const o of heard) {
      const need = [...k.MENU[o.dish]] as party.orderUp.Part[];
      if (!parts.every((p) => need.includes(p))) continue;
      const left = need.filter((p) => !parts.includes(p));
      if (!left.length) return { t: 'ring' };
      const next = mine.find((f) => f.place === 'counter' && f.state === 'ready' && left.includes(f.part));
      if (next && (plate.length || left.every((p) => mine.some((f) => f.part === p && f.state === 'ready')))) return { t: 'plate', id: next.id };
    }
    if (plate[0] && !heard.some((o) => parts.every((p) => (k.MENU[o.dish] as readonly string[]).includes(p)))) return { t: 'unplate', id: plate[0].id };
  }
  for (const f of mine.filter((x) => x.place === 'counter')) {
    const station = f.state === 'raw' ? k.MADE_AT[f.part] : 'window';
    if (stands(me, station)) {
      if (f.state === 'raw' && mine.filter((x) => x.place === 'tool' && k.MADE_AT[x.part] === station).length < k.SLOTS[station] && !s.fire) return { t: 'put', id: f.id };
      continue;
    }
    const way = toward(s, me, (u) => stands(u, station));
    if (way) return { t: 'throw', id: f.id, way };
  }
  const wanted = heard.flatMap((o) => [...k.MENU[o.dish]]) as party.orderUp.Part[];
  for (const p of new Set(wanted)) {
    const have = s.food.filter((f) => f.part === p && f.state !== 'burnt').length;
    if (s.crates[p] === me && have < wanted.filter((x) => x === p).length) return { t: 'grab', part: p };
  }
  return null;
}

export interface Night {
  readonly state: State;
  /** Walkouts by the end of each round that was reached. */
  readonly walkouts: readonly number[];
  readonly moves: number;
}

/** Play a whole night. `watch` sees the state after every move and every pass. */
export function playNight(cooks: number, seed: string, { beat = 1_000, shout = 3_000, watch }: { readonly beat?: number; readonly shout?: number; readonly watch?: (s: State) => void } = {}): Night {
  const players = Array.from({ length: cooks }, (_, i) => `p${i}`);
  let s = k.kitchen.start({ players, seed, at: 0 });
  const walkouts: number[] = [];
  let moves = 0;
  for (let at = 0; s.phase !== 'over' && at < 1_000_000; at += 100) {
    s = k.kitchen.tick(s, at);
    players.forEach((me, i) => {
      if (at % beat !== Math.floor((i * beat) / cooks / 100) * 100) return;
      const move = choose(s, me, at, shout);
      const next = move && k.kitchen.move(s, me, move, at);
      if (next) {
        s = next;
        moves += 1;
      }
    });
    walkouts[s.round - 1] = s.walked.length;
    watch?.(s);
  }
  return { state: s, walkouts, moves };
}
