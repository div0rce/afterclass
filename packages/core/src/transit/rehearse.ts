// @quad/core — transit: made-up buses on the real routes (docs/BUSES.md §10), so the tab can be tried, tested and
// photographed before any feed is allowed. It is arithmetic on the clock: the same minute always has the same buses.
// Every screen that shows one says so.
import { everyAt } from './clock.js';
import { headingAt, pointAt } from './geo.js';
import type { World } from './world.js';
import type { Sighting } from './types.js';

/** A made-up bus rests this long at its first stop, every other lap. */
const REST_S = 12 * 60;
/** And this long at every stop. */
const DWELL = 0.15;

export function rehearse(w: World, now: number): Sighting[] {
  const out: Sighting[] = [];
  for (const { line, stops, length } of w.tracks.values()) {
    const every = everyAt(line.service, now, w.zone);
    if (every === null || !line.loop) continue;
    const lap = line.secs.reduce((a, b) => a + b, 0);
    const cycle = lap * 2 + REST_S;
    const n = Math.max(1, Math.min(12, Math.round(cycle / (every * 60))));
    for (let b = 0; b < n; b++) {
      let t = (now / 1000 + (b * cycle) / n) % cycle;
      t = t < REST_S ? 0 : (t - REST_S) % lap;
      let i = 0;
      while (i + 1 < line.secs.length && t >= line.secs[i]!) t -= line.secs[i++]!;
      const part = Math.max(0, (t / line.secs[i]! - DWELL) / (1 - DWELL));
      const from = stops[i]!;
      const to = stops[i + 1] ?? length;
      const along = from + (to - from) * Math.min(1, part);
      out.push({ id: `${line.id}-${b + 1}`, lines: [line.id], at: pointAt(w.tracks.get(line.id)!, along), heading: headingAt(w.tracks.get(line.id)!, along), seen: now, source: 'feed', full: 0.25 + 0.6 * Math.abs(Math.sin(b * 2.1 + Math.floor(now / 600_000))) });
    }
  }
  return out;
}
