#!/usr/bin/env node
// The replay check against a real database (docs/TESTING.md §5.1, docs/PERFORMANCE.md §21b): reads a
// canvas's stored event log from DATABASE_URL, replays it through the same fold every public read
// uses (@quad/core `gameplay.foldLog`), and compares the result cell by cell with the live
// projection (`pixels`). A divergence is a cell whose replayed top placement and stored projection
// disagree on whether it is painted, its color or its owner. Read-only: two SELECTs per canvas, all in
// one repeatable-read snapshot, so a placement committed mid-check cannot look like a divergence.
//
//   DATABASE_URL=postgresql://… node scripts/replay-db.mjs [--canvas <id>]
//
// Without --canvas it checks every canvas. Prints a JSON report; exits 1 on any divergence.
// Needs @quad/core built (pnpm turbo run build --filter=@quad/core).
import { createRequire } from 'node:module';
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';

const pg = createRequire(new URL('../packages/db/package.json', import.meta.url))('pg');
const { gameplay } = await import(new URL('../packages/core/dist/index.js', import.meta.url).href);

/** One canvas: events in seq order, projection rows → what disagrees. Pure. */
export function checkCanvas(events, pixels) {
  const replayed = new Map([...gameplay.foldLog(events)].flatMap(([key, stack]) => (stack.length ? [[key, stack.at(-1)]] : [])));
  const stored = new Map(pixels.map((p) => [`${p.x},${p.y}`, p]));
  const divergences = [];
  for (const key of new Set([...replayed.keys(), ...stored.keys()])) {
    const r = replayed.get(key);
    const s = stored.get(key);
    if (!r) divergences.push({ cell: key, replay: null, projection: { color: s.color, owner: s.owner } });
    else if (!s) divergences.push({ cell: key, replay: { color: r.newColor, owner: r.actor, seq: r.seq }, projection: null });
    else if (r.newColor !== s.color || r.actor !== s.owner) divergences.push({ cell: key, replay: { color: r.newColor, owner: r.actor, seq: r.seq }, projection: { color: s.color, owner: s.owner } });
  }
  return { events: events.length, cells: replayed.size, divergences };
}

/** Every canvas (or one) in the database at `databaseUrl`. */
export async function replayCheck({ databaseUrl, canvasId }) {
  const client = new pg.Client({ connectionString: databaseUrl });
  await client.connect();
  try {
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    const ids = canvasId ? [canvasId] : (await client.query('SELECT id FROM "Canvas" ORDER BY "createdAt"')).rows.map((r) => r.id);
    const canvases = [];
    for (const id of ids) {
      const events = (await client.query('SELECT seq, type, x, y, new_color AS "newColor", user_id AS actor FROM pixel_events WHERE canvas_id = $1 ORDER BY seq', [id])).rows;
      const pixels = (await client.query('SELECT x, y, color, owner_user_id AS owner FROM pixels WHERE canvas_id = $1', [id])).rows;
      canvases.push({ canvasId: id, ...checkCanvas(events, pixels) });
    }
    await client.query('COMMIT');
    return {
      canvases: canvases.map((c) => ({ ...c, divergences: c.divergences.length, examples: c.divergences.slice(0, 10) })),
      events: canvases.reduce((n, c) => n + c.events, 0),
      divergences: canvases.reduce((n, c) => n + c.divergences.length, 0),
    };
  } finally {
    await client.end();
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { values } = parseArgs({ options: { canvas: { type: 'string' } } });
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    console.error('DATABASE_URL is required.');
    process.exit(2);
  }
  const report = await replayCheck({ databaseUrl, ...(values.canvas ? { canvasId: values.canvas } : {}) });
  console.log(JSON.stringify(report, null, 2));
  if (report.divergences > 0) process.exit(1);
}
