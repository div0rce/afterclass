// The UCompute sidecar against a real Postgres and the real app, with a fake UCompute on the other
// end of fetch: a refusal stops a save with a fixed reason, a flag files a staff report, a timeout
// leaves the rules to decide alone, and a blurb is handed back unsaved. Catalog embeddings were removed
// by the first Cherry Null review (docs/meta/null/2026-12-13.json): their route is gone.
//
// M17's acceptance test lives here too (docs/UCOMPUTE.md §6): a real stub sidecar process, up, answering
// past the timeout, hung and killed, while players place pixels; and U-01's split and read.
import { spawn, type ChildProcess } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { monitorEventLoopDelay } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { CATALOG } from '../platform/catalog.js';
import { PRESCREEN_EXPERIMENT, prescreenArm } from '../platform/prescreen.js';
import { UCompute } from '../services/ucompute.js';
import { call, give, GAME_HOST, makeWorld, place, platformRepo, prisma, promote, reset, seedWorld, signIn, TENANT_ID, useGameHost, type Player, type World } from './harness.js';

useGameHost();

let world: World;

/** Refuses names with "zzbad", flags "zzflag", never answers for "zzslow", allows the rest. */
const fakeFetch = (async (_url: string, init: RequestInit) => {
  const body = JSON.parse(String(init.body)) as { messages?: Array<{ content: string }> };
  const text = body.messages?.[1]?.content ?? '';
  if (text.includes('zzslow')) return new Promise<Response>((_, reject) => init.signal?.addEventListener('abort', () => reject(init.signal?.reason)));
  const verdict = text.includes('zzbad') ? '{"verdict":"refuse","category":"harassment"}' : text.includes('zzflag') ? '{"verdict":"flag","category":"spam"}' : text.startsWith('handle') || text.startsWith('guild') || text.startsWith('workshop') ? '{"verdict":"allow"}' : 'A sunny hat for sunny days.';
  return new Response(JSON.stringify({ choices: [{ message: { content: verdict } }] }));
}) as unknown as typeof fetch;

// Nobody is held out of U-01 here, so every name is screened; the split has its own tests below.
const sidecar = (holdoutPercent = 0) => new UCompute({ url: 'http://127.0.0.1:8192', chatModel: 'chat-m', fetch: fakeFetch, holdoutPercent });

async function start(withSidecar: boolean): Promise<{ ana: Player; admin: Player }> {
  await world?.app.close();
  await reset();
  await seedWorld();
  world = await makeWorld(withSidecar ? { ucompute: sidecar() } : {});
  const admin = await signIn(world, 'ada');
  await promote(admin, 'admin');
  return { ana: await signIn(world, 'ana'), admin };
}

afterAll(async () => {
  await world?.app.close();
  await prisma.$disconnect();
});

const DRAWING = { type: 'pixels', palette: ['#ffd635', '#0b0e1a'], rows: ['0110', '1001', '1001', '0110'] };
type Err = { error?: { message: string } };

describe('pre-screen with UCompute on', () => {
  let ana: Player;
  beforeEach(async () => ({ ana } = await start(true)));

  it('refuses a username with a plain reason and keeps the old one', async () => {
    const res = await call<Err>(world, ana, 'PATCH', '/api/v1/account', { handle: 'zzbad_name' });
    expect(res.status).toBe(422);
    expect(res.body.error?.message).toBe('That name targets someone.');
    expect((await prisma.user.findUniqueOrThrow({ where: { id: ana.userId } })).publicHandle).toBe('ana');
  });

  it('saves a flagged guild name and files it for staff, without the name in the note', async () => {
    await give(ana, 500);
    const res = await call<{ slug: string }>(world, ana, 'POST', '/api/v1/guilds', { name: 'zzflag Crew', tag: 'ZZF' });
    expect(res.status).toBe(201);
    const guild = await prisma.guild.findFirstOrThrow({ where: { slug: res.body.slug } });
    expect(guild.name).toBe('zzflag Crew'); // never renamed
    const reports = await prisma.contentReport.findMany({ where: { targetType: 'guild', targetId: guild.id } });
    expect(reports).toHaveLength(1);
    expect(reports[0]?.note).toContain('spam');
    expect(reports[0]?.note).not.toContain('zzflag');
  });

  it('files a new automatic report for a new flagged name, keeping the decision on the last one', async () => {
    expect((await call(world, ana, 'PATCH', '/api/v1/account', { handle: 'zzflag_one' })).status).toBe(200);
    const where = { targetType: 'player', targetId: ana.userId };
    const decidedAt = new Date('2026-12-20T10:00:00Z');
    await prisma.contentReport.updateMany({ where, data: { status: 'dismissed', resolvedAt: decidedAt } });
    const first = await prisma.contentReport.findFirstOrThrow({ where });
    expect((await call(world, ana, 'PATCH', '/api/v1/account', { handle: 'zzflag_two' })).status).toBe(200);
    const reports = await prisma.contentReport.findMany({ where, orderBy: { round: 'asc' } });
    expect(reports.map((r) => [r.round, r.status])).toEqual([[0, 'dismissed'], [1, 'open']]);
    // The decided report is exactly as staff left it: its name's time and decision survive the rename.
    expect(reports[0]).toEqual(first);
    expect(reports[0]?.resolvedAt).toEqual(decidedAt);
    // Still open: a third flagged name moves the open report, and files no other.
    expect((await call(world, ana, 'PATCH', '/api/v1/account', { handle: 'zzflag_three' })).status).toBe(200);
    expect(await prisma.contentReport.count({ where })).toBe(2);
  });

  it('lets a player report a name again once staff decided their last report, never twice while it is open', async () => {
    const bo = await signIn(world, 'bob');
    const send = () => call(world, bo, 'POST', '/api/v1/reports/content', { targetType: 'player', target: 'ana', reason: 'name' });
    expect((await send()).status).toBe(202);
    expect((await send()).status).toBe(202);
    const where = { reporterUserId: bo.userId, targetId: ana.userId };
    expect(await prisma.contentReport.count({ where })).toBe(1);
    await prisma.contentReport.updateMany({ where, data: { status: 'resolved', resolvedAt: new Date() } });
    expect((await send()).status).toBe(202);
    expect((await prisma.contentReport.findMany({ where, orderBy: { round: 'asc' } })).map((r) => [r.round, r.status, r.reason])).toEqual([[0, 'resolved', 'name'], [1, 'open', 'name']]);
  });

  it('does not screen a guild name again when it is saved unchanged', async () => {
    await give(ana, 500);
    const { body } = await call<{ slug: string }>(world, ana, 'POST', '/api/v1/guilds', { name: 'zzflag Crew', tag: 'ZZF' });
    const report = await prisma.contentReport.findFirstOrThrow({ where: { targetType: 'guild' } });
    await prisma.contentReport.update({ where: { id: report.id }, data: { status: 'dismissed' } });
    expect((await call(world, ana, 'PATCH', `/api/v1/guilds/${body.slug}`, { name: 'zzflag Crew', description: 'Hello' })).status).toBe(200);
    expect((await prisma.contentReport.findUniqueOrThrow({ where: { id: report.id } })).status).toBe('dismissed');
  });

  it('lets the rules decide alone when UCompute does not answer within 300 ms', async () => {
    const started = Date.now();
    const res = await call<{ status: string }>(world, ana, 'POST', '/api/v1/workshop', { kind: 'banner', name: 'zzslow Hat', price: 120, art: DRAWING });
    expect(res.status).toBe(201);
    expect(res.body.status).toBe('pending');
    expect(Date.now() - started).toBeLessThan(2000);
    expect(await prisma.contentReport.count()).toBe(0);
    const metrics = await world.app.inject({ method: 'GET', url: '/metrics' });
    expect(metrics.body).toContain('ucompute_events_total{event="timeouts",op="screen"} 1');
    expect(metrics.body).not.toContain('zzslow');
  });
});

describe('pre-screen with UCompute off', () => {
  it('saves the same names on the rules alone', async () => {
    const { ana } = await start(false);
    expect((await call(world, ana, 'PATCH', '/api/v1/account', { handle: 'zzbad_name' })).status).toBe(200);
    await give(ana, 500);
    expect((await call(world, ana, 'POST', '/api/v1/guilds', { name: 'zzflag Crew', tag: 'ZZF' })).status).toBe(201);
    expect(await prisma.contentReport.count()).toBe(0);
  });

  it('answers 503 on the staff tools', async () => {
    const { admin } = await start(false);
    expect((await call(world, admin, 'POST', '/api/v1/staff/ucompute/blurb', { itemId: CATALOG[0]!.id })).status).toBe(503);
  });
});

describe('staff tools', () => {
  it('no longer has a catalog embeddings route', async () => {
    const { admin } = await start(true);
    expect((await call(world, admin, 'POST', '/api/v1/staff/ucompute/embeddings', {})).status).toBe(404);
  });

  it('hands back a draft blurb without saving it', async () => {
    const { admin } = await start(true);
    await platformRepo.economy.syncCatalog(CATALOG);
    const item = CATALOG[0]!;
    const res = await call<{ draft: string; saved: boolean }>(world, admin, 'POST', '/api/v1/staff/ucompute/blurb', { itemId: item.id });
    expect(res.body).toEqual({ draft: 'A sunny hat for sunny days.', saved: false });
    expect((await prisma.item.findUniqueOrThrow({ where: { id: item.id } })).description).toBe(item.description ?? null);
  });
});

// ---- M17: killing the sidecar leaves gameplay unchanged ----

/**
 * A stand-in UCompute in its own process, on a loopback port. Modes: `up` answers at once, `slow`
 * answers after a second (past the 300 ms budget), `hung` accepts and never answers. POST /__mode
 * switches it and answers how many other requests reached it since the last switch, from anyone: a
 * gameplay path calling the sidecar without the client would show here too. The test kills the
 * process for "killed".
 */
const STUB = `
const http = require('node:http');
let mode = 'up';
let seen = 0;
const server = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => (body += c));
  req.on('end', () => {
    if (req.url === '/__mode') { mode = body; res.end(String(seen)); seen = 0; return; }
    seen++;
    if (mode === 'hung') return;
    const answer = () => res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ choices: [{ message: { content: '{"verdict":"allow"}' } }] }));
    if (mode === 'slow') setTimeout(answer, 1000); else answer();
  });
});
server.listen(Number(process.argv[1] ?? 0), '127.0.0.1', () => process.stdout.write(server.address().port + '\\n'));
`;

/** Start the stub, on `port` when given (a restart after a kill), else on a free one. */
async function startStub(port = 0): Promise<{ child: ChildProcess; url: string }> {
  const child = spawn(process.execPath, ['-e', STUB, String(port)], { stdio: ['ignore', 'pipe', 'inherit'] });
  const bound = await new Promise<string>((resolve, reject) => {
    child.stdout?.once('data', (d: Buffer) => resolve(d.toString().trim()));
    child.once('exit', (code) => reject(new Error(`stub sidecar exited (${code})`)));
  });
  return { child, url: `http://127.0.0.1:${bound}` };
}

const p95 = (ms: number[]): number => [...ms].sort((a, b) => a - b)[Math.ceil(ms.length * 0.95) - 1] ?? 0;
/** Switch the stub's mode; answers how many requests reached it in the mode it leaves. */
const switchStub = async (url: string, mode: string): Promise<number> => Number(await (await fetch(`${url}/__mode`, { method: 'POST', body: mode, signal: AbortSignal.timeout(2000) })).text());
const screenCalls = (u: UCompute): number => Number(/ucompute_events_total\{event="calls",op="screen"\} (\d+)/.exec(u.metrics())?.[1] ?? 0);

/** Gameplay modules: the routes Quad is played through and the placement service. */
const GAMEPLAY = ['routes/pixels.ts', 'routes/ws.ts', 'routes/session.ts', 'routes/game.ts', 'routes/live.ts', 'services/placement.ts'];
const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Every source file a module reaches through relative imports: `from '…'`, `import '…'` and `import('…')`. */
function reach(file: string, seen = new Set<string>()): Set<string> {
  if (seen.has(file)) return seen;
  seen.add(file);
  for (const m of readFileSync(path.join(SRC, file), 'utf8').matchAll(/(?:\bfrom|\bimport)\s*\(?\s*['"](\.{1,2}\/[^'"]+)\.js['"]/g)) {
    reach(path.relative(SRC, path.resolve(SRC, path.dirname(file), `${m[1]}.ts`)), seen);
  }
  return seen;
}

describe('the sidecar up, slow, hung and killed while Quad is played (M17)', () => {
  // M17's budget, written as the number the milestone states, so changing the client's constant fails here.
  const BUDGET = 300;
  // Gameplay p95 may move by this much and no more: twice the sidecar-up p95 plus 50 ms. That is the
  // measured noise between phases on a loaded machine (2.2x once, with the stub's own count proving no
  // gameplay call), not "identical". It is the secondary check: a gameplay path waiting on the slow or
  // hung sidecar adds the 300 ms budget to its requests and fails it; the call counts are the proof.
  const tolerated = (up: number) => up * 2 + 50;
  // What a sidecar call may take past its budget: timer and socket teardown, plus however long this
  // process itself was stalled in that phase (event loop delay, which also catches the host pausing it).
  const SLACK = 150;
  const BLOCKS = 8;
  const ROUNDS = 15;
  let stub: { child: ChildProcess; url: string };
  afterAll(() => void stub?.child.kill('SIGKILL'));

  it('no gameplay module imports the UCompute client or the pre-screen', () => {
    for (const entry of GAMEPLAY) {
      const reached = [...reach(entry)];
      expect(reached.filter((f) => /ucompute|prescreen|sidecar/.test(f)), entry).toEqual([]);
    }
  });

  it('keeps gameplay p95 unchanged, and bounds every sidecar call by the 300 ms fallback', async () => {
    stub = await startStub();
    const port = new URL(stub.url).port;
    // Each sidecar call, timed from the request leaving to the answer or the give-up: the client's real fetch.
    let waits: number[] = [];
    const timed = (async (url: string, init: RequestInit) => {
      const started = performance.now();
      try {
        return await fetch(url, init);
      } finally {
        waits.push(performance.now() - started);
      }
    }) as unknown as typeof fetch;
    const ucompute = new UCompute({ url: stub.url, chatModel: 'stub', holdoutPercent: 0, fetch: timed });
    await world?.app.close();
    await reset();
    await seedWorld();
    world = await makeWorld({ ucompute, placementRateLimit: { limit: 100_000, windowSec: 60 } });
    const painter = await signIn(world, 'painter');
    // Two sets of three, a set a block, so no one passes the 30 renames an hour limit.
    const sets: Player[][] = [];
    for (const set of ['a', 'b']) sets.push([await signIn(world, `namer${set}1`), await signIn(world, `namer${set}2`), await signIn(world, `namer${set}3`)]);
    const NAMES = 3;
    for (let i = 0; i < 30; i++) await place(world, painter, i % 20, 0); // warm the path before timing

    // The phases take turns in blocks, in a different order each block, so drift over the run (the event
    // log grows) and the machine's own noise fall on all of them alike.
    const PHASES = ['up', 'slow', 'hung', 'killed'] as const;
    const results = Object.fromEntries(PHASES.map((p) => [p, { ms: [] as number[], waits: [] as Array<{ ms: number; stall: number }> }]));
    let n = 0;
    for (let block = 0; block < BLOCKS; block++) {
      for (const phase of [...PHASES.slice(block % 4), ...PHASES.slice(0, block % 4)]) {
        if (phase === 'killed') {
          stub.child.kill('SIGKILL');
          await new Promise((resolve) => stub.child.once('exit', resolve));
        } else {
          if (stub.child.exitCode !== null || stub.child.signalCode !== null) stub = await startStub(Number(port));
          await switchStub(stub.url, phase);
        }
        const r = results[phase]!;
        const before = screenCalls(ucompute);
        waits = [];
        const stall = monitorEventLoopDelay({ resolution: 10 });
        stall.enable();
        // Name changes go to the sidecar while the painter plays: in flight during the slow and hung phases.
        const naming = sets[block % 2]!.map(async (p, i) => {
          // Only a check stuck far past any pause fails here, so a hang fails fast and not as a test timeout.
          const late = new Promise<never>((_, reject) => setTimeout(() => reject(new Error(`${phase}: a name check waited 30 s (sidecar calls ended so far in the phase: ${waits.length} of ${NAMES})`)), 10_000).unref());
          const res = await Promise.race([call(world, p, 'PATCH', '/api/v1/account', { handle: `${phase}_${block}_${i}` }), late]);
          expect(res.status, `${phase} rename`).toBe(200);
        });
        for (let i = 0; i < ROUNDS; i++, n++) {
          let started = performance.now();
          expect(await place(world, painter, n % 20, 1 + (n % 19), 1 + (n % 7))).toBe(201);
          r.ms.push(performance.now() - started);
          started = performance.now();
          const read = await world.app.inject({ method: 'GET', url: '/api/v1/canvas/current/snapshot', headers: { host: GAME_HOST } });
          expect(read.statusCode).toBe(200);
          r.ms.push(performance.now() - started);
        }
        await Promise.all(naming);
        stall.disable();
        r.waits.push(...waits.map((ms) => ({ ms, stall: stall.max / 1e6 })));
        // Gameplay never called the sidecar: the only calls in the phase are its name checks, counted by
        // the client and, while the stub lives, by the stub itself (any caller at all).
        expect(screenCalls(ucompute) - before, `${phase}: sidecar calls`).toBe(NAMES);
        expect(waits, `${phase}: timed sidecar calls`).toHaveLength(NAMES);
        if (phase !== 'killed') expect(await switchStub(stub.url, phase), `${phase}: requests that reached the stub`).toBe(NAMES);
      }
    }

    const up = p95(results['up']!.ms);
    const worst = (p: string) => results[p]!.waits.reduce((m, w) => (w.ms > m.ms ? w : m), { ms: 0, stall: 0 });
    console.log(`M17 gameplay p95 (ms), ${BLOCKS * ROUNDS * 2} requests a phase: ${PHASES.map((p) => `${p} ${p95(results[p]!.ms).toFixed(1)}`).join(', ')}; slowest sidecar call (ms, with the stall in its phase): ${PHASES.map((p) => `${p} ${worst(p).ms.toFixed(0)} (${worst(p).stall.toFixed(0)})`).join(', ')}`);
    for (const phase of PHASES) {
      const r = results[phase]!;
      if (phase === 'up') continue;
      expect(p95(r.ms), `${phase}: gameplay p95 against ${up.toFixed(1)} ms with the sidecar up`).toBeLessThanOrEqual(tolerated(up));
      for (const w of r.waits) {
        if (phase === 'killed') {
          // Nothing listening: refused at once, long before any budget.
          expect(w.ms, `${phase}: sidecar call`).toBeLessThan(SLACK + w.stall);
        } else {
          // A slow or hung sidecar is waited on for the budget exactly: not less, and not past it.
          expect(w.ms, `${phase}: sidecar call gave up early`).toBeGreaterThanOrEqual(BUDGET - 5);
          expect(w.ms, `${phase}: sidecar call (this process stalled ${w.stall.toFixed(0)} ms in the phase)`).toBeLessThan(BUDGET + SLACK + w.stall);
        }
      }
    }
    const metrics = ucompute.metrics();
    expect(metrics).toContain(`ucompute_events_total{event="timeouts",op="screen"} ${2 * BLOCKS * NAMES}`); // slow and hung
    expect(metrics).toContain(`ucompute_events_total{event="fallbacks",op="screen"} ${3 * BLOCKS * NAMES}`); // and killed
    // U-01 sees every fallback: each renamed name in the three down phases is stored as fallen back.
    expect(await prisma.experimentExposure.count({ where: { experiment: PRESCREEN_EXPERIMENT, fellBack: true } })).toBe(3 * BLOCKS * NAMES);
    expect(await prisma.experimentExposure.count({ where: { experiment: PRESCREEN_EXPERIMENT, fellBack: false } })).toBe(BLOCKS * NAMES + 7); // up, and the 7 sign-in names
  }, 300_000);
});

// ---- U-01: the pre-screen against the human-only queue ----

describe('U-01 split and read', () => {
  it('splits players by a fixed hash, about half each', () => {
    const ids = Array.from({ length: 2000 }, (_, i) => `user_${i}`);
    const human = ids.filter((id) => prescreenArm(id) === 'human').length;
    expect(human).toBeGreaterThan(900);
    expect(human).toBeLessThan(1100);
    expect(ids.map((id) => prescreenArm(id))).toEqual(ids.map((id) => prescreenArm(id)));
    expect(ids.every((id) => prescreenArm(id, 0) === 'prescreen' && prescreenArm(id, 100) === 'human')).toBe(true);
  });

  it('stores an exposure per new name, skips the sidecar for the human-only arm, and records refusals', async () => {
    await world?.app.close();
    await reset();
    await seedWorld();
    let calls = 0;
    const counting = (async (url: string, init: RequestInit) => {
      calls++;
      return fakeFetch(url, init);
    }) as unknown as typeof fetch;
    // Everyone in the human-only arm: no name reaches the sidecar.
    world = await makeWorld({ ucompute: new UCompute({ url: 'http://127.0.0.1:8192', chatModel: 'chat-m', fetch: counting, holdoutPercent: 100 }) });
    const ana = await signIn(world, 'ana');
    expect((await call(world, ana, 'PATCH', '/api/v1/account', { handle: 'zzbad_name' })).status).toBe(200); // rules alone
    expect(calls).toBe(0);
    expect(await prisma.contentReport.count()).toBe(0);
    const human = await prisma.experimentExposure.findMany({ where: { experiment: PRESCREEN_EXPERIMENT, userId: ana.userId } });
    expect(human.map((x) => [x.arm, x.targetType, x.targetId, x.fellBack])).toEqual([['human', 'player', ana.userId, null], ['human', 'player', ana.userId, null]]); // sign-in name, then the rename

    // Everyone screened: a refusal is stored with no target id, a flag with its guild.
    await world.app.close();
    world = await makeWorld({ ucompute: sidecar(0) });
    const bo = await signIn(world, 'bob');
    expect((await call(world, bo, 'PATCH', '/api/v1/account', { handle: 'zzbad_two' })).status).toBe(422);
    await give(bo, 500);
    const { body } = await call<{ slug: string }>(world, bo, 'POST', '/api/v1/guilds', { name: 'zzflag Crew', tag: 'ZZF' });
    const guild = await prisma.guild.findFirstOrThrow({ where: { slug: body.slug } });
    const screened = await prisma.experimentExposure.findMany({ where: { experiment: PRESCREEN_EXPERIMENT, userId: bo.userId }, orderBy: { createdAt: 'asc' } });
    expect(screened.map((x) => [x.arm, x.targetType, x.targetId, x.fellBack])).toEqual([['prescreen', 'player', bo.userId, false], ['prescreen', 'player', null, false], ['prescreen', 'guild', guild.id, false]]);
    // Workshop titles are outside U-01.
    expect((await call(world, bo, 'POST', '/api/v1/workshop', { kind: 'banner', name: 'Plain Hat', price: 120, art: DRAWING })).status).toBe(201);
    expect(await prisma.experimentExposure.count({ where: { experiment: PRESCREEN_EXPERIMENT, targetType: 'item' } })).toBe(0);
  });

  it('reads time-to-decision and wrong approvals per arm', async () => {
    await world?.app.close();
    await reset();
    await seedWorld();
    world = await makeWorld({ ucompute: sidecar(0) });
    const names = ['pam', 'pat', 'peg', 'pia', 'pod', 'pru', 'hal', 'hep', 'hob', 'reporter', 'staffer'];
    const players = await Promise.all(names.map((n) => signIn(world, n)));
    const [pam, pat, peg, pia, pod, pru, hal, hep, hob, reporter, staffer] = players as [Player, Player, Player, Player, Player, Player, Player, Player, Player, Player, Player];
    await prisma.experimentExposure.deleteMany({});
    await prisma.contentReport.deleteMany({});
    const t0 = new Date('2027-01-01T00:00:00Z');
    const h = (n: number) => new Date(t0.getTime() + n * 3_600_000);
    const expose = (p: Player, arm: string, at: Date, opts: { id?: string | null; fellBack?: boolean | null } = {}) =>
      platformRepo.experiments.expose({ experiment: PRESCREEN_EXPERIMENT, tenantId: TENANT_ID, userId: p.userId, arm, zeroCharges: false, target: { type: 'player', id: opts.id === undefined ? p.userId : opts.id }, fellBack: opts.fellBack ?? (arm === 'human' ? null : false), now: at });
    let round = 0;
    const report = (by: Player, about: Player, at: Date, status: 'open' | 'resolved' | 'dismissed', decidedAt: Date | null, kind: 'auto' | 'name' | 'abuse' = 'name') =>
      prisma.contentReport.create({ data: {
        tenantId: TENANT_ID, reporterUserId: by.userId, targetType: 'player', targetId: about.userId, createdAt: at, round: round++,
        reason: kind === 'abuse' ? 'abuse' : 'name', note: kind === 'auto' ? 'Automatic pre-screen (UCompute) flagged this name: spam. No player reported it.' : null,
        status, resolvedAt: decidedAt, ...(decidedAt ? { resolvedByUserId: staffer.userId } : {}),
      } });

    // Pre-screen arm.
    await expose(pam, 'prescreen', h(0)); // flagged, upheld 2 h later: a catch
    await report(pam, pam, h(0), 'resolved', h(2), 'auto');
    await expose(pat, 'prescreen', h(0), { fellBack: true }); // fell back, never reported
    await expose(pat, 'prescreen', h(1), { id: null }); // a refusal
    await expose(peg, 'prescreen', h(0)); // flagged and dismissed in 1 h: not in the median, a dismissed flag
    await report(peg, peg, h(0), 'dismissed', h(1), 'auto');
    await expose(pia, 'prescreen', h(0)); // flagged; a player reported it before staff upheld the flag: a wrong approval
    await report(pia, pia, h(0), 'open', null, 'auto');
    await report(reporter, pia, h(5), 'open', null);
    await prisma.contentReport.updateMany({ where: { targetId: pia.userId }, data: { status: 'resolved', resolvedAt: h(10), resolvedByUserId: staffer.userId } }); // resolved together, after
    await expose(pod, 'prescreen', h(0)); // flag upheld, then a player reported it: not a wrong approval
    await report(pod, pod, h(0), 'resolved', h(3), 'auto');
    await report(reporter, pod, h(6), 'dismissed', h(7));
    // pru: two names. The first was flagged and upheld; the rename filed a new round and left that decision alone.
    await expose(pru, 'prescreen', h(0));
    await report(pru, pru, h(0), 'resolved', h(4), 'auto');
    await expose(pru, 'prescreen', h(48));
    await report(pru, pru, h(48), 'open', null, 'auto');

    // Human-only arm.
    await expose(hal, 'human', h(0)); // name reported 24 h later, upheld at 48 h: a wrong approval, median 48
    await report(reporter, hal, h(24), 'resolved', h(48));
    await expose(hep, 'human', h(0)); // reported 40 days later, outside its window
    await report(reporter, hep, h(40 * 24), 'resolved', h(40 * 24 + 1));
    await expose(hob, 'human', h(0)); // reported for what he did, not his name: not about the name
    await report(reporter, hob, h(2), 'resolved', h(3), 'abuse');

    const rows = await platformRepo.experiments.prescreenRead({ experiment: PRESCREEN_EXPERIMENT, since: h(-1), now: h(60 * 24), tenantId: TENANT_ID });
    expect(rows).toEqual([
      { arm: 'human', saved: 3, refused: 0, fellBack: 0, queued: 1, upheld: 1, medianHours: 48, flagged: 0, dismissedFlags: 0, wrongApprovals: 1, wrongUpheld: 1 },
      // Upheld: pam 2 h, pia 10 h, pod 3 h, pru's first name 4 h -> median 3.5 h. peg's dismissal is not in it.
      { arm: 'prescreen', saved: 7, refused: 1, fellBack: 1, queued: 6, upheld: 4, medianHours: 3.5, flagged: 6, dismissedFlags: 1, wrongApprovals: 1, wrongUpheld: 1 },
    ]);
    // Names saved less than 30 days before the read are not counted yet.
    expect(await platformRepo.experiments.prescreenRead({ experiment: PRESCREEN_EXPERIMENT, since: h(-1), now: h(10 * 24), tenantId: TENANT_ID })).toEqual([]);
  });
});
