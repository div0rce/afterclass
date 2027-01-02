// @quad/core — transit: what one sighting proved goes into what is known (docs/BUSES.md §4).
import { fair, felt, keysOf, learn, skyKey, skyPace, usual, type Stat } from './pace.js';
import { slotAt, type Seen, type World } from './world.js';

/** A stop shorter than this was a long light, and one longer was the end of a shift. */
const REST_MIN_S = 180;
const REST_MAX_S = 45 * 60;

/** Teach the world what was just seen, and say which averages changed, to be stored. */
export function absorb(w: World, seen: readonly Seen[]): ReadonlyMap<string, Stat> {
  const changed = new Map<string, Stat>();
  const feed = (key: string, x: number): void => {
    const stat = learn(w.paces.get(key), x);
    w.paces.set(key, stat);
    changed.set(key, stat);
  };
  for (const e of seen) {
    if (e.kind === 'rested' && e.secs >= REST_MIN_S && e.secs <= REST_MAX_S) feed('rest', e.secs);
    if (e.kind !== 'timed') continue;
    const ratio = e.secs / e.base;
    if (!fair(ratio)) continue;
    const slot = slotAt(w, e.at);
    // Against what is usual there, before this one is counted in it.
    const against = ratio / usual(w.paces, e.what, slot).mean;
    const sky = skyPace(w.paces, w.sky);
    w.live.set(e.what, felt(w.live.get(e.what), against / sky, e.at));
    // Snow is not held against the road: what it cost goes to the snow and the rest to the stretch.
    if (w.sky) feed(skyKey(w.sky), against);
    for (const key of keysOf(e.what, slot)) feed(key, ratio / sky);
  }
  return changed;
}
