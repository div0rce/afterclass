#!/usr/bin/env node
// Quad Pulse benchmark (docs/PERFORMANCE.md §21d, M12): the Quiver gate. Builds a deterministic recorded
// term archive in a throwaway database, then times Pulse's feature computation (the changed cells behind
// each player's Pulse) per player three ways and checks every way gives identical outputs:
//
//   postgres   the production read (`@quad/db` decisions.changedCells), what the API runs today
//   js         the same rule over columns held in memory, plain JavaScript (the residency control)
//   quiver     the same rule over the same columns, through Quiver's kernels (scripts/bench/pulse-quiver.cpp)
//
//   DATABASE_URL=postgresql://…/<throwaway> node scripts/bench-pulse.mjs [--players 600] [--placements 250000] [--queries 300] [--quiver <binary>]
//
// Needs the migrations applied to DATABASE_URL and @quad/db + @quad/core built. Refuses a database whose
// name does not look like a throwaway (bench_ or _test). Writes the archive once; reruns reuse it.
// No randomness at run time: the archive comes from a fixed seed, so two runs time the same work.
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { quiverGate } from './bench/pulse-gate.mjs';

const { values: args } = parseArgs({
  options: {
    players: { type: 'string', default: '600' },
    placements: { type: 'string', default: '250000' },
    queries: { type: 'string', default: '300' },
    quiver: { type: 'string' },
  },
});
const url = process.env.DATABASE_URL ?? '';
const dbName = new URL(url).pathname.slice(1);
if (!/^bench_|_test$/.test(dbName)) throw new Error(`refusing ${dbName}: the benchmark writes an archive; point it at a throwaway database (bench_… or …_test)`);

const pg = createRequire(new URL('../packages/db/package.json', import.meta.url))('pg');
const db = await import(new URL('../packages/db/dist/index.js', import.meta.url).href);
const { gameplay } = await import(new URL('../packages/core/dist/index.js', import.meta.url).href);

const TENANT = 'bench-tenant';
const W = 256;
const H = 256;
const TERM_START = Date.parse('2026-09-01T12:00:00Z');
const TERM_MS = 15 * 7 * 86_400_000;
const PLAYERS = Number(args.players);
const PLACEMENTS = Number(args.placements);

/** mulberry32: a fixed seed, so the archive is the same on every machine. */
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The term: players with a home on the board and an activity weight, placements mostly near home, a few rollbacks. */
function archive() {
  const r = rng(20261212);
  const gauss = () => Math.sqrt(-2 * Math.log(r() || 1e-9)) * Math.cos(2 * Math.PI * r());
  const players = Array.from({ length: PLAYERS }, (_, i) => ({
    id: `bench-u${i}`, synthetic: i % 20 === 19, hx: Math.floor(r() * W), hy: Math.floor(r() * H), weight: -Math.log(r() || 1e-9),
  }));
  const total = players.reduce((n, p) => n + p.weight, 0);
  const cumulative = [];
  let acc = 0;
  for (const p of players) cumulative.push((acc += p.weight / total));
  const pick = () => {
    const u = r();
    let lo = 0;
    let hi = cumulative.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (cumulative[mid] < u) lo = mid + 1;
      else hi = mid;
    }
    return players[lo];
  };
  const times = Array.from({ length: PLACEMENTS }, () => TERM_START + Math.floor(r() * TERM_MS)).sort((a, b) => a - b);
  const events = [];
  const clamp = (v, n) => Math.max(0, Math.min(n - 1, v));
  for (const at of times) {
    const p = pick();
    const far = r() < 0.1;
    const x = far ? Math.floor(r() * W) : clamp(Math.round(p.hx + gauss() * 10), W);
    const y = far ? Math.floor(r() * H) : clamp(Math.round(p.hy + gauss() * 10), H);
    events.push({ type: 'PixelPlaced', user: p.id, x, y, color: Math.floor(r() * 16), at });
    // A moderator takes about one placement in 500 off the canvas, a minute later.
    if (r() < 0.002) events.push({ type: 'PixelRolledBack', user: 'bench-mod', x, y, color: null, at: at + 60_000 });
  }
  events.sort((a, b) => a.at - b.at);
  events.forEach((e, i) => (e.seq = i + 1));
  return { players, events };
}

async function writeArchive(client) {
  const { rows } = await client.query('SELECT count(*)::int AS n FROM pixel_events WHERE tenant_id = $1', [TENANT]);
  if (rows[0].n > 0) return;
  const { players, events } = archive();
  await client.query('BEGIN');
  await client.query(`INSERT INTO "Tenant" (id, slug, "publicTitle", status, "updatedAt") VALUES ($1, 'bench', 'Bench U', 'active', now())`, [TENANT]);
  await client.query(`INSERT INTO "Canvas" (id, "tenantId", "termLabel", status, width, height, "updatedAt") VALUES ('bench-canvas', $1, 'Fall bench', 'archived', ${W}, ${H}, now())`, [TENANT]);
  for (const u of [...players, { id: 'bench-mod', synthetic: false }]) {
    await client.query(`INSERT INTO "User" (id, email, status, "isSynthetic", "updatedAt") VALUES ($1, $2, 'active', $3, now())`, [u.id, `${u.id}@bench.invalid`, u.synthetic]);
  }
  const stacks = new Map();
  for (let i = 0; i < events.length; i += 2000) {
    const chunk = events.slice(i, i + 2000);
    const vals = [];
    const params = [];
    for (const e of chunk) {
      e.id = `bench-e${e.seq}`;
      params.push(e.id, TENANT, e.user, e.type, e.seq, e.x, e.y, e.color, `bench-${e.seq}`, new Date(e.at));
      const b = params.length - 10;
      vals.push(`($${b + 1},$${b + 2},'bench-canvas',$${b + 3},$${b + 4},$${b + 5},$${b + 6},$${b + 7},$${b + 8},$${b + 9},$${b + 10})`);
    }
    await client.query(`INSERT INTO pixel_events (id, tenant_id, canvas_id, user_id, type, seq, x, y, new_color, idempotency_key, created_at) VALUES ${vals.join(',')}`, params);
  }
  // The projection: each cell's newest surviving placement (the canvas's own fold).
  for (const e of events) {
    const key = `${e.x},${e.y}`;
    const stack = stacks.get(key) ?? [];
    if (e.type === 'PixelPlaced') stack.push(e);
    else stack.pop();
    stacks.set(key, stack);
  }
  const tops = [...stacks.values()].map((s) => s.at(-1)).filter(Boolean);
  for (let i = 0; i < tops.length; i += 2000) {
    const chunk = tops.slice(i, i + 2000);
    const vals = [];
    const params = [];
    for (const e of chunk) {
      params.push(TENANT, e.x, e.y, e.color, e.user, e.id, e.seq, new Date(e.at));
      const b = params.length - 8;
      vals.push(`($${b + 1},'bench-canvas',$${b + 2},$${b + 3},$${b + 4},$${b + 5},$${b + 6},$${b + 7},$${b + 8})`);
    }
    await client.query(`INSERT INTO pixels (tenant_id, canvas_id, x, y, color, owner_user_id, last_event_id, seq, placed_at) VALUES ${vals.join(',')}`, params);
  }
  await client.query('COMMIT');
  await client.query('ANALYZE pixel_events; ANALYZE pixels');
}

/**
 * Each sampled player's two questions: changes since their own last placement (as the homepage asks it on
 * the term's last day), and changes since a week before the term ended (a player who last looked then).
 */
async function questions(client) {
  const { rows } = await client.query(
    `SELECT e.user_id AS "userId", max(e.created_at) AS since FROM pixel_events e JOIN "User" u ON u.id = e.user_id
     WHERE e.tenant_id = $1 AND e.type = 'PixelPlaced' AND NOT u."isSynthetic" GROUP BY e.user_id ORDER BY e.user_id`, [TENANT]);
  // Every k-th player, so the sample spans light and heavy players alike.
  const half = Math.ceil(Number(args.queries) / 2);
  const k = Math.max(1, Math.floor(rows.length / half));
  const weekBack = new Date(TERM_START + TERM_MS - 7 * 86_400_000);
  return rows.filter((_, i) => i % k === 0).slice(0, half).flatMap((r) => [r, { userId: r.userId, since: weekBack }]);
}

const p95 = (ms) => [...ms].sort((a, b) => a - b)[Math.min(ms.length - 1, Math.ceil(ms.length * 0.95) - 1)];
const p50 = (ms) => [...ms].sort((a, b) => a - b)[Math.floor(ms.length / 2)];

/** Columns of the archive, as a resident copy would hold them: one load, then every question reads memory. */
async function columns(client) {
  const users = new Map();
  const uid = (id) => {
    if (!users.has(id)) users.set(id, users.size);
    return users.get(id);
  };
  const ev = (await client.query(`SELECT id, user_id, type, x, y, new_color AS "newColor", (extract(epoch from created_at) * 1000)::float8 AS at FROM pixel_events WHERE tenant_id = $1 AND x IS NOT NULL ORDER BY canvas_id, seq`, [TENANT])).rows;
  // Rolled back: a placement that is not among its cell's survivors (the canvas's own fold, as the read uses).
  const kept = new Set([...gameplay.foldLog(ev).values()].flat().map((e) => e.id));
  const px = (await client.query(`SELECT p.x, p.y, p.owner_user_id, (extract(epoch from p.placed_at) * 1000)::float8 AS at, u."isSynthetic" AS syn FROM pixels p JOIN "User" u ON u.id = p.owner_user_id WHERE p.tenant_id = $1`, [TENANT])).rows;
  const n = ev.length;
  const e = { cell: new Int32Array(n), actor: new Int32Array(n), at: new BigInt64Array(n), held: new Uint8Array(n) };
  ev.forEach((r, i) => {
    e.cell[i] = r.y * W + r.x;
    e.actor[i] = uid(r.user_id);
    e.at[i] = BigInt(Math.round(r.at));
    e.held[i] = r.type === 'PixelPlaced' && kept.has(r.id) ? 1 : 0;
  });
  const m = px.length;
  const p = { cell: new Int32Array(m), owner: new Int32Array(m), at: new BigInt64Array(m), real: new Uint8Array(m) };
  px.forEach((r, i) => {
    p.cell[i] = r.y * W + r.x;
    p.owner[i] = uid(r.owner_user_id);
    p.at[i] = BigInt(Math.round(r.at));
    p.real[i] = r.syn ? 0 : 1;
  });
  return { e, p, users };
}

/** The rule in plain JavaScript over resident columns: who held each cell at `since`, then who holds it now. */
function jsChanged(cols, player, since) {
  const held = new Int32Array(W * H).fill(-1);
  const { e, p } = cols;
  for (let i = 0; i < e.cell.length; i++) if (e.held[i] && e.at[i] <= since) held[e.cell[i]] = e.actor[i];
  const out = [];
  for (let i = 0; i < p.cell.length; i++) if (p.real[i] && p.at[i] > since && p.owner[i] !== player && held[p.cell[i]] === player) out.push(p.cell[i]);
  return out.sort((a, b) => a - b);
}

const client = new pg.Client({ connectionString: url });
await client.connect();
await writeArchive(client);
const qs = await questions(client);
const { rows: [size] } = await client.query(`SELECT (SELECT count(*) FROM pixel_events WHERE tenant_id = $1)::int AS events, (SELECT count(*) FROM pixels WHERE tenant_id = $1)::int AS cells`, [TENANT]);

// Postgres: the production read, through Prisma, as the API calls it.
const prisma = db.createPrismaClient({ connectionString: url });
const repo = db.createPlatformRepository(prisma);
const pgOut = [];
const pgMs = [];
for (const q of qs) await repo.decisions.changedCells({ tenantId: TENANT, userId: q.userId, since: q.since }); // warm
for (const q of qs) {
  const t = performance.now();
  const cells = await repo.decisions.changedCells({ tenantId: TENANT, userId: q.userId, since: q.since });
  pgMs.push(performance.now() - t);
  pgOut.push(cells.map((c) => c.y * W + c.x).sort((a, b) => a - b));
}

// Resident columns: what filling a copy costs, timed COLD_LOADS times (a request without a kept copy pays
// this every time), then each question against the copy.
const COLD_LOADS = 20;
const loads = [];
let cols;
for (let i = 0; i < COLD_LOADS; i++) {
  const t0 = performance.now();
  cols = await columns(client);
  loads.push(performance.now() - t0);
}
const jsMs = [];
const jsOut = [];
for (const q of qs) {
  const since = BigInt(q.since.getTime());
  const player = cols.users.get(q.userId);
  const t = performance.now();
  jsOut.push(jsChanged(cols, player, since));
  jsMs.push(performance.now() - t);
}

const report = {
  archive: { players: PLAYERS, events: size.events, cells: size.cells, canvas: `${W}x${H}`, seed: 20261212 },
  questions: qs.length,
  changedCells: { total: pgOut.reduce((n, c) => n + c.length, 0), max: Math.max(...pgOut.map((c) => c.length)) },
  postgres: { p50: p50(pgMs), p95: p95(pgMs) },
  load: { runs: COLD_LOADS, p50: p50(loads), p95: p95(loads) },
  js: { p50: p50(jsMs), p95: p95(jsMs), identical: pgOut.every((c, i) => c.join() === jsOut[i].join()) },
};

if (args.quiver) {
  // The same columns to the Quiver program, which answers every question and prints its timings.
  const dir = mkdtempSync(join(tmpdir(), 'pulse-bench-'));
  const i32 = (a) => Buffer.from(a.buffer, a.byteOffset, a.byteLength);
  const hdr = Buffer.from(new BigInt64Array([BigInt(cols.e.cell.length), BigInt(cols.p.cell.length), BigInt(qs.length), BigInt(W * H)]).buffer);
  const qa = new BigInt64Array(qs.length * 2);
  qs.forEach((q, i) => {
    qa[2 * i] = BigInt(cols.users.get(q.userId));
    qa[2 * i + 1] = BigInt(q.since.getTime());
  });
  writeFileSync(join(dir, 'in.bin'), Buffer.concat([hdr, i32(cols.e.cell), i32(cols.e.actor), i32(cols.e.at), i32(cols.e.held), i32(cols.p.cell), i32(cols.p.owner), i32(cols.p.at), i32(cols.p.real), i32(qa)]));
  const out = JSON.parse(execFileSync(args.quiver, [join(dir, 'in.bin'), join(dir, 'out.txt')], { encoding: 'utf8' }));
  const lines = readFileSync(join(dir, 'out.txt'), 'utf8').trimEnd().split('\n');
  report.quiver = { p50: out.p50, p95: out.p95, backend: out.backend, identical: pgOut.every((c, i) => c.join() === (lines[i] ?? '')) };
}
report.ratio = {
  postgresOverJs: report.postgres.p95 / report.js.p95,
  ...(report.quiver
    ? {
        postgresOverQuiver: report.postgres.p95 / report.quiver.p95,
        jsOverQuiver: report.js.p95 / report.quiver.p95,
      }
    : {}),
};
if (report.quiver) {
  // The gate judges the computation (pulse-gate.mjs). One load of the columns answers every question, so
  // its cost is reported spread over them, and as the price of adopting a resident copy, not per question.
  report.gate = quiverGate({ postgresP95: report.postgres.p95, quiverP95: report.quiver.p95, identical: report.quiver.identical });
  report.loadPerQuestion = report.load.p95 / qs.length;
}
console.log(JSON.stringify(report, null, 2));
await prisma.$disconnect();
await client.end();
