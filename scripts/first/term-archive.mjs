// Synthetic recorded term archives for the FIRST shadow (docs/FIRST.md, ADR-0026, milestone M16).
//
// No real term archive exists yet (Quad has not finished a term; PERFORMANCE.md §21d), so the shadow is
// trained and scored on archives written here: deterministic from a seed, in the same shape as a
// `pixel_events` export (seq, type, x, y, actor, burstOf, at). Into an ordinary term of placements (a
// campus-time daily curve, players painting near a home spot) it plants:
//
//   surges       activity ramps up to 2.5-4x for 30-60 minutes, mostly in one area
//   stagnations  activity falls to 10-40% for 40-90 minutes
//   battles      two sides overwrite each other's cells in one small square for 20-60 minutes;
//                staff note each one 5-20 minutes after it starts (the archive's `staffNotes`)
//   decoys       3-5 minute spikes and short two-player skirmishes that should not be called anything
//
// Every number here is an assumption about how a campus plays, not a measurement. Results on these
// archives say the detectors and the scorer work as written; they say nothing about Quad's players.
import { gameplay } from './core.mjs';

export const FORMAT = 'quad-archive-1';
const MIN = 60_000;
const DAY = 1440 * MIN;

/** mulberry32, as scripts/bench-pulse.mjs: the same seed gives the same archive on every machine. */
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Share of a day's plays in each campus-local hour (0-23): dead at night, peaking in the evening. */
const HOURLY = [3, 1.5, 0.8, 0.5, 0.4, 0.5, 1, 2, 4, 5, 5.5, 6, 6.5, 6, 6, 6.5, 7, 7.5, 8, 8.5, 8.5, 7.5, 6, 4.5];
const HOURLY_SUM = HOURLY.reduce((a, b) => a + b, 0);

/**
 * One term. `days` (default 105, 15 weeks) and `playsPerDay` (default 1500) set the size; everything
 * else follows from `seed`. Returns { format, seed, width, height, timeZone, start, end, events, staffNotes, planted }.
 * `planted` lists what was put in (for reading results), the scorer never sees it.
 */
export function termArchive(seed, { days = 105, playsPerDay = 1500, players: playerCount = 600, width = 256, height = 256, timeZone = 'America/New_York', start = Date.parse('2026-09-01T04:00:00Z') } = {}) {
  const r = rng(seed);
  const gauss = () => Math.sqrt(-2 * Math.log(r() || 1e-9)) * Math.cos(2 * Math.PI * r());
  const uni = (lo, hi) => lo + r() * (hi - lo);
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(v)));
  const end = start + days * DAY;
  const minutes = days * 1440;
  const players = Array.from({ length: playerCount }, (_, i) => ({ id: `u${i}`, hx: Math.floor(r() * width), hy: Math.floor(r() * height) }));

  // Base rate per minute from the campus-local hour (looked up once per hour of the term).
  const rate = new Float64Array(minutes);
  for (let h = 0; h < days * 24; h += 1) {
    const local = gameplay.localParts(start + h * 60 * MIN, timeZone).hour;
    const perMin = (playsPerDay * HOURLY[local]) / HOURLY_SUM / 60;
    for (let m = 0; m < 60; m += 1) rate[h * 60 + m] = perMin;
  }
  const factor = new Float64Array(minutes).fill(1);
  /** Extra plays aimed at an area for minute m: [{ x, y, spread, share }]. */
  const focus = new Map();
  const planted = [];
  const staffNotes = [];
  const scripted = []; // battle and skirmish plays, placed by hand: { at, x, y, actor }

  // Planted episodes start in the campus day (09:00-22:00 local), on a random day, never overlapping.
  const busy = new Uint8Array(minutes);
  const dayStart = (d) => gameplay.zonedInstant(...ymd(start + d * DAY + 12 * 60 * MIN, timeZone), 0, timeZone);
  const slot = (len) => {
    for (let tries = 0; tries < 50; tries += 1) {
      const d = Math.floor(r() * days);
      const at = dayStart(d) + Math.floor(uni(9 * 60, 22 * 60 - len)) * MIN;
      const m0 = Math.round((at - start) / MIN);
      if (m0 < 120 || m0 + len + 60 >= minutes) continue;
      let free = true;
      for (let m = m0 - 60; m < m0 + len + 60 && free; m += 1) free = busy[m] === 0;
      if (!free) continue;
      busy.fill(1, m0 - 60, m0 + len + 60);
      return m0;
    }
    return null;
  };
  const weeks = days / 7;
  const count = (perWeek) => Math.round(perWeek * weeks);

  for (let i = 0; i < count(3); i += 1) {
    const ramp = Math.floor(uni(0, 15));
    const hold = Math.floor(uni(30, 60));
    const peak = uni(2.5, 4);
    const m0 = slot(ramp + hold + 10);
    if (m0 === null) continue;
    const area = { x: Math.floor(r() * width), y: Math.floor(r() * height), spread: 10 };
    for (let m = 0; m < ramp + hold + 10; m += 1) {
      const f = m < ramp ? 1 + ((peak - 1) * (m + 1)) / (ramp + 1) : m < ramp + hold ? peak : 1 + ((peak - 1) * (ramp + hold + 10 - m)) / 11;
      factor[m0 + m] = f;
      focus.set(m0 + m, { ...area, share: (f - 1) / f });
    }
    planted.push({ kind: 'surge', at: start + m0 * MIN, minutes: ramp + hold + 10, peak: Number(peak.toFixed(2)) });
  }
  for (let i = 0; i < count(3); i += 1) {
    const ramp = Math.floor(uni(0, 10));
    const hold = Math.floor(uni(40, 90));
    const low = uni(0.1, 0.4);
    const m0 = slot(ramp + hold);
    if (m0 === null) continue;
    for (let m = 0; m < ramp + hold; m += 1) factor[m0 + m] = m < ramp ? 1 - ((1 - low) * (m + 1)) / (ramp + 1) : low;
    planted.push({ kind: 'stagnation', at: start + m0 * MIN, minutes: ramp + hold, low: Number(low.toFixed(2)) });
  }
  // Two sides trading one square: each side paints cells the other holds, a few a minute.
  const fight = (m0, len, side, perMin, sides) => {
    const x = Math.floor(uni(0, width - side));
    const y = Math.floor(uni(0, height - side));
    const teams = sides.map((n) => Array.from({ length: n }, () => players[Math.floor(r() * players.length)].id));
    const held = teams.map(() => []); // cells each side holds, so the other can aim at them
    for (let m = 0; m < len; m += 1) {
      teams.forEach((team, s) => {
        const k = Math.floor(perMin * (0.5 + r()));
        const theirs = held[1 - s];
        for (let j = 0; j < k; j += 1) {
          const cell = theirs.length && r() < 0.7 ? theirs.splice(Math.floor(r() * theirs.length), 1)[0] : { x: x + Math.floor(r() * side), y: y + Math.floor(r() * side) };
          held[s].push(cell);
          scripted.push({ at: start + (m0 + m) * MIN + Math.floor(r() * MIN), ...cell, actor: team[Math.floor(r() * team.length)] });
        }
      });
    }
    return { x, y, w: side, h: side };
  };
  for (let i = 0; i < count(4); i += 1) {
    const len = Math.floor(uni(20, 60));
    const m0 = slot(len);
    if (m0 === null) continue;
    const side = Math.floor(uni(8, 16));
    const region = fight(m0, len, side, uni(1, 3), [1 + Math.floor(r() * 3), 1 + Math.floor(r() * 3)]);
    const noted = start + (m0 + Math.floor(uni(5, 20))) * MIN;
    planted.push({ kind: 'battle', at: start + m0 * MIN, minutes: len, region });
    staffNotes.push({ kind: 'battle', at: noted, region, note: 'synthetic: a staff member noticed two sides trading this square' });
  }
  for (let i = 0; i < count(4); i += 1) {
    const len = Math.floor(uni(3, 6));
    const m0 = slot(len);
    if (m0 === null) continue;
    const spike = uni(2, 3.5);
    for (let m = 0; m < len; m += 1) factor[m0 + m] = spike;
    planted.push({ kind: 'decoy-spike', at: start + m0 * MIN, minutes: len });
  }
  for (let i = 0; i < count(4); i += 1) {
    const len = Math.floor(uni(2, 5));
    const m0 = slot(len);
    if (m0 === null) continue;
    const region = fight(m0, len, 6, 1, [1, 1]);
    planted.push({ kind: 'decoy-skirmish', at: start + m0 * MIN, minutes: len, region });
  }

  // Background plays: Poisson per minute, each near the player's home (or the surge's area).
  const poisson = (lambda) => {
    if (lambda > 30) return Math.max(0, Math.round(lambda + Math.sqrt(lambda) * gauss()));
    const L = Math.exp(-lambda);
    let k = 0;
    let p = r();
    while (p > L) {
      k += 1;
      p *= r();
    }
    return k;
  };
  const raw = [...scripted];
  for (let m = 0; m < minutes; m += 1) {
    const n = poisson(rate[m] * factor[m]);
    const f = focus.get(m);
    for (let j = 0; j < n; j += 1) {
      const p = players[Math.floor(r() * players.length)];
      const c = f && r() < f.share ? f : { x: p.hx, y: p.hy, spread: 6 };
      raw.push({ at: start + m * MIN + Math.floor(r() * MIN), x: clamp(c.x + gauss() * c.spread, 0, width - 1), y: clamp(c.y + gauss() * c.spread, 0, height - 1), actor: p.id });
    }
  }
  raw.sort((a, b) => a.at - b.at || a.x - b.x || a.y - b.y);
  const events = raw.map((e, i) => ({ seq: i + 1, type: 'PixelPlaced', x: e.x, y: e.y, actor: e.actor, burstOf: null, at: e.at }));
  planted.sort((a, b) => a.at - b.at);
  staffNotes.sort((a, b) => a.at - b.at);
  return { format: FORMAT, seed, width, height, timeZone, start, end, events, staffNotes, planted };
}

function ymd(ms, timeZone) {
  const p = gameplay.localParts(ms, timeZone);
  return [p.year, p.month, p.day];
}
