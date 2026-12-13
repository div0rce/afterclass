#!/usr/bin/env node
// FIRST in shadow on Quad activity (docs/FIRST.md, ADR-0026, milestone M16). Offline only: reads a
// recorded archive, writes detections, scores them. Nothing in apps/ or packages/ imports this file, it
// has no route and it reads no database (scripts/first/shadow.test.mjs holds that).
//
// Detection is ported from FIRST (div0rce/first, crates/first-regime `ThresholdDetector`, at 6be40a1):
// a fixed-precedence threshold ladder over named signals; a signal without enough data is Unknown and
// the detector calls nothing rather than guess (FIRST's Datum rule, master plan §152); thresholds are a
// serde-style config object with provisional E0 defaults. FIRST's regimes become Quad's developments:
// NEWS_SHOCK (a spike against the baseline) → surge, LOW_ACTIVITY → stagnation, and the contention
// signal FIRST reads from bot churn → battle (players overwriting each other in one square).
//
// Ground truth: the real director (`@quad/core` gameplay.directorDecision, DEFAULT_RULES) replayed over
// the archive minute by minute, and staff notes in the archive. A detection counts when it comes at least
// a minute before the trigger it answers (the same minute is not "before"), and precision is read against
// chance: the same detections moved to the same time of day on other days.
//
//   node scripts/first/shadow.mjs --split train|heldout     synthetic archives by seed (term-archive.mjs)
//   node scripts/first/shadow.mjs --archive <file.json>     a recorded archive (pixel_events export)
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import { gameplay } from './core.mjs';
import { termArchive } from './term-archive.mjs';

const MIN = 60_000;
export const KINDS = ['battle', 'surge', 'stagnation'];

/** The split, by seed. Detector thresholds were set on TRAIN only. Nothing in code stops HELDOUT being run more than once: that it is read once per registered gate is a rule kept by commit order (docs/FIRST.md §5). */
export const TRAIN_SEEDS = [16001, 16002, 16003, 16004, 16005];
export const HELDOUT_SEEDS = [16101, 16102, 16103, 16104, 16105];

/**
 * F-01's gate as registered (amended 2026-12-13) in docs/EXPERIMENTS.md, per kind: precision and median
 * lead (minutes) at least these, and precision at least `overChance` above the chance precision.
 */
export const GATE = {
  battle: { precision: 0.7, leadMin: 5, overChance: 0.15 },
  surge: { precision: 0.6, leadMin: 2, overChance: 0.15 },
  stagnation: { precision: 0.6, leadMin: 2, overChance: 0.15 },
};

/** Chance: each detection moved this many days (same time of day, so the campus clock and quiet hours hold). */
export const CHANCE_SHIFT_DAYS = [-3, -2, -1, 1, 2, 3];

/**
 * Detector thresholds. PROVISIONAL E0, as FIRST's `RegimeThresholds`: set by hand on the train split,
 * not learned, not evidence about Quad. Replace them, do not trust them.
 */
export const DEFAULT_THRESHOLDS = Object.freeze({
  /** Baseline: plays per minute over the 60 minutes before the short window. Below this the rate is Unknown. */
  minBasePerMin: 0.5,
  /** Surge: the last 3 minutes' rate at least this many times the baseline, with at least `surgeMinPlays` plays. */
  surgeWindowMin: 3,
  surgeRatio: 2.5,
  surgeMinPlays: 8,
  /** Stagnation: the last 5 minutes' rate at most this share of the baseline. */
  stagnationWindowMin: 5,
  stagnationRatio: 0.35,
  /** Battle: in the last 5 minutes, at least this many contested plays in one 32x32 window, by at least 2 players. */
  battleWindowMin: 5,
  battleMinContested: 6,
  /** A play is contested when it covers another player's cell painted within this many minutes. */
  contestedWithinMin: 10,
  /** One development, one detection: the same kind (and, for a battle, the same place) is not called again until it has been quiet this long. */
  refractoryMin: 30,
});

const plays = (events) => events.filter((e) => e.type === 'PixelPlaced' && (e.burstOf ?? null) === null);

/** Plays per minute from `start`, as a typed array of length `minutes`. */
function perMinute(events, start, minutes) {
  const counts = new Int32Array(minutes);
  for (const e of plays(events)) {
    const m = Math.floor((e.at - start) / MIN);
    if (m >= 0 && m < minutes) counts[m] += 1;
  }
  return counts;
}

/**
 * A campus-local hour per minute. Looked up at the first minute and at every UTC quarter hour after it:
 * every zone offset is a whole number of quarter hours, so local hours (and offset changes) only turn
 * there, wherever in the hour the archive starts.
 */
function hours(start, minutes, timeZone) {
  const out = new Uint8Array(minutes);
  let hour = 0;
  for (let m = 0; m < minutes; m += 1) {
    const t = start + m * MIN;
    if (m === 0 || t % (15 * MIN) === 0) hour = gameplay.localParts(t, timeZone).hour;
    out[m] = hour;
  }
  return out;
}

function inQuiet(hour, rules) {
  const d = rules.director;
  return d.quietFromHour <= d.quietUntilHour ? hour >= d.quietFromHour && hour < d.quietUntilHour : hour >= d.quietFromHour || hour < d.quietUntilHour;
}

const overlaps = (a, b, margin = 0) => a.x - margin < b.x + b.w && b.x - margin < a.x + a.w && a.y - margin < b.y + b.h && b.y - margin < a.y + a.h;

/**
 * Detections over one archive: [{ kind, region: {x,y,w,h}, start (ms), confidence }]. Causal: the call
 * at minute m reads only plays before m, as the director does, so cutting the archive later changes
 * nothing earlier. Nothing is called in the campus's quiet hours (the director's, from `rules`).
 */
export function detect(archive, thresholds = DEFAULT_THRESHOLDS, rules = gameplay.DEFAULT_RULES) {
  const t = thresholds;
  const { start, end, width, height } = archive;
  const minutes = Math.ceil((end - start) / MIN);
  const counts = perMinute(archive.events, start, minutes);
  const hour = hours(start, minutes, archive.timeZone);
  const sum = (from, to) => {
    let n = 0;
    for (let m = Math.max(0, from); m < to; m += 1) n += counts[m];
    return n;
  };
  const whole = { x: 0, y: 0, w: width, h: height };
  const out = [];
  const last = { surge: -Infinity, stagnation: -Infinity };

  // Contested plays, in order: a play over another player's cell painted within contestedWithinMin. Who
  // holds a cell follows every PixelPlaced, Burst cells included (as the board does); only plays count as contested.
  const top = new Map();
  const contested = [];
  for (const e of archive.events) {
    if (e.type !== 'PixelPlaced') continue;
    const key = e.y * width + e.x;
    const prev = top.get(key);
    if ((e.burstOf ?? null) === null && prev && prev.actor !== e.actor && e.at - prev.at <= t.contestedWithinMin * MIN) contested.push(e);
    top.set(key, e);
  }
  let ci = 0;
  let cj = 0;
  const battles = []; // { region, last }

  for (let m = 60 + t.stagnationWindowMin; m < minutes; m += 1) {
    while (cj < contested.length && contested[cj].at < start + m * MIN) cj += 1;
    while (ci < cj && contested[ci].at < start + (m - t.battleWindowMin) * MIN) ci += 1;
    if (inQuiet(hour[m], rules)) continue;

    // Battle (first in precedence, regional): 32x32 windows at stride 16, so any square up to 16 fits one.
    const windows = new Map();
    for (let k = ci; k < cj; k += 1) {
      const e = contested[k];
      for (const wx of [Math.floor(e.x / 16), Math.floor(e.x / 16) - 1]) {
        for (const wy of [Math.floor(e.y / 16), Math.floor(e.y / 16) - 1]) {
          if (wx < 0 || wy < 0) continue;
          const id = `${wx},${wy}`;
          if (!windows.has(id)) windows.set(id, []);
          windows.get(id).push(e);
        }
      }
    }
    for (const list of windows.values()) {
      if (list.length < t.battleMinContested || new Set(list.map((e) => e.actor)).size < 2) continue;
      const xs = list.map((e) => e.x);
      const ys = list.map((e) => e.y);
      const region = { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs) + 1, h: Math.max(...ys) - Math.min(...ys) + 1 };
      const same = battles.find((b) => m - b.last <= t.refractoryMin && overlaps(b.region, region, 4));
      if (same) same.last = m;
      else {
        battles.push({ region, last: m });
        out.push({ kind: 'battle', region, start: start + m * MIN, confidence: Math.min(1, list.length / (2 * t.battleMinContested)) });
      }
    }

    // Canvas rate against its own last hour. Too little history or too thin a baseline: Unknown, call nothing.
    const basePerMin = sum(m - 60 - t.surgeWindowMin, m - t.surgeWindowMin) / 60;
    if (basePerMin < t.minBasePerMin) continue;
    const short = sum(m - t.surgeWindowMin, m);
    const surgeRatio = short / t.surgeWindowMin / basePerMin;
    const lowRatio = sum(m - t.stagnationWindowMin, m) / t.stagnationWindowMin / (sum(m - 60 - t.stagnationWindowMin, m - t.stagnationWindowMin) / 60 || Infinity);
    let kind = null;
    let confidence = 0;
    if (surgeRatio >= t.surgeRatio && short >= t.surgeMinPlays) {
      kind = 'surge';
      confidence = Math.min(1, surgeRatio / (2 * t.surgeRatio));
    } else if (lowRatio <= t.stagnationRatio) {
      kind = 'stagnation';
      confidence = Math.min(1, t.stagnationRatio / Math.max(lowRatio, 1e-9) / 2);
    }
    if (!kind) continue;
    if (m - last[kind] > t.refractoryMin) {
      let region = whole;
      if (kind === 'surge') region = busiestTile(archive.events, start + (m - t.surgeWindowMin) * MIN, start + m * MIN, width, height);
      out.push({ kind, region, start: start + m * MIN, confidence: Number(confidence.toFixed(3)) });
    }
    last[kind] = m;
  }
  return out.sort((a, b) => a.start - b.start || KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind));
}

/** The 32x32 tile with the most plays in [from, to): where a surge is happening. */
function busiestTile(events, from, to, width, height) {
  const n = new Map();
  for (const e of plays(events)) if (e.at >= from && e.at < to) n.set(`${e.x >> 5},${e.y >> 5}`, (n.get(`${e.x >> 5},${e.y >> 5}`) ?? 0) + 1);
  const [best] = [...n.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
  if (!best) return { x: 0, y: 0, w: width, h: height };
  const [tx, ty] = best[0].split(',').map(Number);
  return { x: tx * 32, y: ty * 32, w: Math.min(32, width - tx * 32), h: Math.min(32, height - ty * 32) };
}

/**
 * The director's own triggers: `gameplay.directorDecision` with `rules`, every minute, on the archive's
 * plays (last 10 and last 60 full minutes, as `game.activity` counts them). The budget guards that are
 * about pacing, not about the canvas (players connected, events running, the daily cap, the gap) are
 * held open, so every minute the director would call busy or quiet is seen; night stays, it is the
 * campus clock. Runs of the same call with gaps up to 10 minutes are one trigger:
 * [{ kind: 'surge' | 'stagnation', start, end }].
 */
export function directorTriggers(archive, rules = gameplay.DEFAULT_RULES) {
  const { start, end } = archive;
  const minutes = Math.ceil((end - start) / MIN);
  const counts = perMinute(archive.events, start, minutes);
  const out = [];
  const open = {};
  let last10 = 0;
  let last60 = 0;
  for (let m = 0; m < minutes; m += 1) {
    if (m >= 60) {
      const d = gameplay.directorDecision(rules, { now: start + m * MIN, timeZone: archive.timeZone, last10, last60, players: 1, events: [], firedToday: 0, notBefore: null, pick: 0 });
      const kind = d.reason === 'busy' ? 'surge' : d.reason === 'quiet' ? 'stagnation' : null;
      if (kind) {
        const o = open[kind];
        if (o && m - o.lastM <= 10) {
          o.lastM = m;
          o.end = start + m * MIN;
        } else {
          open[kind] = { kind, start: start + m * MIN, end: start + m * MIN, lastM: m };
          out.push(open[kind]);
        }
      }
    }
    last10 += counts[m] - (m >= 10 ? counts[m - 10] : 0);
    last60 += counts[m] - (m >= 60 ? counts[m - 60] : 0);
  }
  return out.map(({ kind, start: s, end: e }) => ({ kind, start: s, end: e }));
}

/** Ground truth for one archive: director triggers plus staff notes (each note is a trigger at its time). */
export function truth(archive, rules = gameplay.DEFAULT_RULES) {
  const notes = (archive.staffNotes ?? []).map((n) => ({ kind: n.kind, start: n.at, end: n.at, region: n.region }));
  return [...directorTriggers(archive, rules), ...notes].sort((a, b) => a.start - b.start);
}

/**
 * Score detections against truth, per kind. A detection is a hit when an unmatched trigger of its kind
 * starts 1 to `horizonMin` minutes after it (a battle's region must also overlap the note's, within 4
 * cells); each trigger answers one detection. Lead = trigger start - detection start, so at least 1: a
 * trigger in the same minute was not preceded. A detection in or after its trigger's first minute is
 * `late`: counted, and not a hit.
 */
export function score(detections, triggers, { horizonMin = 30 } = {}) {
  const per = {};
  for (const kind of KINDS) {
    const ds = detections.filter((d) => d.kind === kind);
    const ts = triggers.filter((t) => t.kind === kind);
    const used = new Set();
    const leads = [];
    let late = 0;
    const near = (d, t) => kind !== 'battle' || !t.region || overlaps(d.region, t.region, 4);
    for (const d of ds) {
      const i = ts.findIndex((t, k) => !used.has(k) && near(d, t) && t.start > d.start && t.start - d.start <= horizonMin * MIN);
      if (i >= 0) {
        used.add(i);
        leads.push((ts[i].start - d.start) / MIN);
      } else if (ts.some((t) => near(d, t) && t.start <= d.start && d.start <= Math.max(t.end, t.start + horizonMin * MIN))) late += 1;
    }
    per[kind] = { detections: ds.length, triggers: ts.length, hits: leads.length, late, leads };
  }
  return per;
}

/**
 * The chance score: the same detections moved to the same time of day `CHANCE_SHIFT_DAYS` away (those that
 * fall outside the archive dropped), each shift scored on its own against the same triggers, then pooled.
 * With dense triggers a detection at a random time often finds one within the horizon; this is that rate.
 */
export function chanceScore(detections, triggers, { start, end }, opts) {
  const per = {};
  for (const k of KINDS) per[k] = { detections: 0, hits: 0 };
  for (const days of CHANCE_SHIFT_DAYS) {
    const moved = detections.map((d) => ({ ...d, start: d.start + days * 1440 * MIN })).filter((d) => d.start >= start && d.start < end);
    const s = score(moved, triggers, opts);
    for (const k of KINDS) {
      per[k].detections += s[k].detections;
      per[k].hits += s[k].hits;
    }
  }
  return per;
}

const median = (xs) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};

/**
 * Pool per-archive scores (and their chance scores) into one row per kind: precision, chance precision,
 * recall, median lead, and whether it passes `gate`. A gate with `overChance` cannot pass without chance scores.
 */
export function summarize(scores, gate = GATE, chances = []) {
  const out = {};
  for (const kind of KINDS) {
    const rows = scores.map((s) => s[kind]);
    const detections = rows.reduce((n, r) => n + r.detections, 0);
    const triggers = rows.reduce((n, r) => n + r.triggers, 0);
    const hits = rows.reduce((n, r) => n + r.hits, 0);
    const leads = rows.flatMap((r) => r.leads);
    const precision = detections ? hits / detections : null;
    const leadMedianMin = median(leads);
    const cd = chances.reduce((n, c) => n + c[kind].detections, 0);
    const chancePrecision = cd ? chances.reduce((n, c) => n + c[kind].hits, 0) / cd : null;
    const g = gate?.[kind] ?? null;
    const overChance = g?.overChance === undefined || (chancePrecision !== null && precision !== null && precision >= chancePrecision + g.overChance);
    const met = g === null ? null : precision !== null && leadMedianMin !== null && precision >= g.precision && leadMedianMin >= g.leadMin && overChance;
    out[kind] = {
      detections,
      triggers,
      hits,
      late: rows.reduce((n, r) => n + r.late, 0),
      precision: precision === null ? null : Number(precision.toFixed(3)),
      chancePrecision: chancePrecision === null ? null : Number(chancePrecision.toFixed(3)),
      recall: triggers ? Number((hits / triggers).toFixed(3)) : null,
      leadMedianMin,
      gate: g,
      met,
    };
  }
  return { kinds: out, met: gate ? KINDS.every((k) => out[k].met) : null };
}

/**
 * Synthetic archives only, read beside the gate and deciding nothing: of the planted surges and
 * stagnations, how many the detector and the director each call while the episode lasts, and the median
 * lead when both do. Most director triggers on a synthetic term are noise, not planted episodes; this says
 * whether the lead holds on the developments that were actually put in.
 */
export function plantedRead(archives, results) {
  const out = {};
  archives.forEach((a, i) => {
    const triggers = directorTriggers(a);
    for (const p of (a.planted ?? []).filter((x) => x.kind === 'surge' || x.kind === 'stagnation')) {
      const row = (out[p.kind] ??= { planted: 0, detected: 0, directorCalled: 0, both: 0, leads: [] });
      const during = (x) => x.kind === p.kind && x.start >= p.at && x.start <= p.at + p.minutes * MIN;
      const d = results[i].detections.find(during);
      const t = triggers.find(during);
      row.planted += 1;
      if (d) row.detected += 1;
      if (t) row.directorCalled += 1;
      if (d && t) {
        row.both += 1;
        row.leads.push((t.start - d.start) / MIN);
      }
    }
  });
  return Object.fromEntries(Object.entries(out).map(([k, { leads, ...r }]) => [k, { ...r, leadMedianMin: median(leads) }]));
}

/** One archive end to end. */
export function run(archive, thresholds = DEFAULT_THRESHOLDS) {
  const detections = detect(archive, thresholds);
  const triggers = truth(archive);
  return { detections, score: score(detections, triggers), chance: chanceScore(detections, triggers, archive) };
}

/** A recorded archive from disk: { timeZone, width, height, events: [{ seq, type, x, y, actor, burstOf, at | createdAt }], staffNotes? }. */
export function loadArchive(file) {
  const a = JSON.parse(readFileSync(file, 'utf8'));
  const events = a.events.map((e) => ({ ...e, at: typeof e.at === 'number' ? e.at : Date.parse(e.createdAt) })).sort((x, y) => x.at - y.at || x.seq - y.seq);
  return { ...a, events, start: a.start ?? events[0]?.at ?? 0, end: a.end ?? (events.at(-1)?.at ?? 0) + MIN };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { values } = parseArgs({ options: { split: { type: 'string' }, archive: { type: 'string' } } });
  const seeds = values.split === 'train' ? TRAIN_SEEDS : values.split === 'heldout' ? HELDOUT_SEEDS : null;
  if (!seeds && !values.archive) {
    console.error('usage: shadow.mjs --split train|heldout | --archive <file.json>');
    process.exit(2);
  }
  const archives = seeds ? seeds.map((s) => termArchive(s)) : [loadArchive(values.archive)];
  const results = archives.map((a) => ({ seed: a.seed ?? null, events: a.events.length, ...run(a) }));
  const summary = summarize(results.map((r) => r.score), GATE, results.map((r) => r.chance));
  const planted = seeds ? { planted: plantedRead(archives, results) } : {};
  // A recorded archive prints its detections in full; a synthetic split (thousands) prints counts only.
  const archivesOut = results.map((r) => ({ seed: r.seed, events: r.events, detections: seeds ? r.detections.length : r.detections }));
  console.log(JSON.stringify({ split: values.split ?? values.archive, synthetic: Boolean(seeds), archives: archivesOut, ...summary, ...planted }, null, 2));
}
