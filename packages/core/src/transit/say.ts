// @quad/core — transit: the one answer, in words. It is written here once, so the site, the iPhone app, the lock
// screen and the widget all say the same thing. Minutes are never in the words: whoever shows them counts down.
import type { Way } from './plan.js';
import { restingSince, saidNow, type Outlook, type World } from './world.js';

const nameOf = (w: World, line: string): string => w.tracks.get(line)?.line.name ?? '';
const either = (names: readonly string[]): string => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} or ${names[names.length - 1]}`);

/** "Take the F, then the A or H". */
export function sayWay(w: World, way: Way): string {
  if (way.legs.length === 0) return 'Walk it';
  const names = way.legs.map((l) => `the ${either([...new Set(l.or.map((id) => nameOf(w, id)))])}`);
  return `Take ${names.join(', then ')}`;
}

export const minutes = (ms: number): number => Math.max(0, Math.round(ms / 60_000));

/** Why this way and not the other one: "8 min sooner than waiting for the REXB". Nothing when it is close. */
export function sayWhy(o: Outlook, ways: readonly Way[]): string {
  const [best, ...rest] = ways;
  if (!best) return '';
  const w = o.world;
  const first = best.legs[0]?.line;
  const other = rest.find((x) => x.legs.length > 0 && (x.legs[0]!.line !== first || x.legs.length !== best.legs.length));
  if (!other) return '';
  const saves = minutes(other.arrive - best.arrive);
  if (saves < 2) return '';
  const bus = other.legs[0]!.bus ? w.buses.get(other.legs[0]!.bus) : undefined;
  const name = nameOf(w, other.legs[0]!.line);
  if (bus ? restingSince(w, bus, o.now) !== null : saidNow(w, o.now, other.legs[0]!.line).length > 0) return `The ${name} is on break. This is ${saves} min sooner.`;
  const waits = other.legs[0]!.leaves > (best.legs[0]?.leaves ?? o.now) ? `waiting for the ${name}` : other.legs.length > 1 ? 'changing buses' : `the ${name}`;
  return `${saves} min sooner than ${waits}.`;
}

/** How sure the first bus is, for the small line under it. */
export function saySure(way: Way): string {
  const leg = way.legs[0];
  if (!leg || leg.kind === 'live' || leg.kind === 'rider') return '';
  return leg.kind === 'table' ? 'From the timetable' : 'About when one comes';
}
