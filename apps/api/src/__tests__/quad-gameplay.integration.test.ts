// Quad's arcade gameplay against a real Postgres: the battery, power-ups, shields, events, the
// director, the admin controls and the texts. The rules themselves are unit-tested in
// services/gameplay-rules.test.ts; this file is about what must hold when requests race, repeat,
// or come from someone who is not allowed.
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { gameplay, platform as contracts } from '@quad/core';
import type { dto } from '@quad/core';
import type { RateCounter } from '../services/rate-counter.js';
import { ZONES, GAME_HOST, TENANT_ID, call, makeWorld, outsider, platformRepo, prisma, promote, quad, reset, seedWorld, signIn, useGameHost, type Player, type World } from './harness.js';
import { InMemoryRateCounter, type RateCounter } from '../services/rate-counter.js';

useGameHost();

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
/** The cooldown these tests run under unless one needs to wait a charge out: long enough that the refill floor (2 minutes) never hides a modifier. */
const COOLDOWN = 10 * MINUTE;
/** Wednesday 2 December 2026, 15:00 in New York: inside the hours a text may go out. */
const TEXT_HOURS = '2026-12-02T20:00:00.000Z';

/**
 * The rules these tests run under: the defaults, with a power-up on every 2nd placement, shields a
 * 20x20 canvas has room for, and nothing that follows the clock on the wall (so a run at 21:00 or
 * at 03:00 behaves like any other).
 */
const BASE = {
  powerups: { every: 2, shield: { maxAreaPct: 40 } },
  events: { powerHour: { enabled: false }, frenzy: { announceSec: 0 }, landRush: { zoneSize: 8 } },
  director: { quietFromHour: 0, quietUntilHour: 0 },
};
const rulesWith = (over: unknown = {}): gameplay.Rules => gameplay.mergePatches(gameplay.mergePatches(gameplay.DEFAULT_RULES, BASE), over) as gameplay.Rules;

let world: World;
let canvasId: string;
/** What the next power-up grant rolls: below 0.5 a Second Wind, below 0.8 a Burst, else a Shield. */
const dice = { value: 0.6 };
const connected = { players: 1 };
let keys = 0;
let spot = 0;
const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

interface Setup {
  cooldownMs?: number;
  rules?: unknown;
  at?: string;
  plain?: boolean;
  /** The load-based cooldown, as production runs it. */
  dynamic?: { minMs: number; maxMs: number; saturationRatePerMin: number };
  /** The Redis fast path for the load, when a test needs one (a broken one, say). */
  rateCounter?: RateCounter;
  /** Placement requests one account may send a minute (the request limiter, which is not a game rule). */
  requestsPerMin?: number;
  /** The load from a rate counter (Redis in production) instead of the database count. */
  rateCounter?: RateCounter;
}

/** A server instance on the database as it stands. */
const boot = (over: Setup = {}): Promise<World> =>
  makeWorld({
    cooldownMs: over.cooldownMs ?? COOLDOWN,
    ...(over.dynamic ? { dynamicCooldown: over.dynamic } : {}),
    ...(over.rateCounter ? { rateCounter: over.rateCounter } : {}),
    ...(over.requestsPerMin ? { placementRateLimit: { limit: over.requestsPerMin, windowSec: 60 } } : {}),
    ...(over.rateCounter ? { rateCounter: over.rateCounter } : {}),
    ...(over.at ? { at: over.at, sessionTtlSeconds: 400 * 24 * 3600 } : {}),
    ...(over.plain ? {} : { gameplay: { defaults: rulesWith(over.rules), random: () => dice.value, players: () => connected.players } }),
  });

async function start(over: Setup = {}): Promise<void> {
  await world?.app.close();
  await reset();
  canvasId = await seedWorld();
  dice.value = 0.6;
  connected.players = 1;
  spot = 0;
  world = await boot(over);
}

beforeEach(() => start());
afterAll(async () => {
  await world?.app.close();
  await prisma.$disconnect();
});

// ---- Helpers -----------------------------------------------------------------------------------

type Failure = { error?: { code: string; message: string; details?: Record<string, unknown> } };
type Placed = dto.PlacePixelResultResponse & Failure;
type Power = gameplay.PowerupResponse & Failure;
type State = gameplay.GameStateResponse & Failure;
type Overview = gameplay.AdminOverview & Failure;
type Done = { status?: string; event?: gameplay.GameEvent } & Failure;

const onGame = (key?: string): Record<string, string> => ({ host: GAME_HOST, ...(key === undefined ? {} : { 'idempotency-key': key }) });
const put = (p: Player | null, x: number, y: number, over: { use?: string; key?: string; color?: number } = {}) =>
  call<Placed>(world, p, 'POST', '/api/v1/canvas/current/pixels', { at: { x, y }, color: over.color ?? 3, ...(over.use ? { use: over.use } : {}) }, onGame(over.key ?? `place-${++keys}`));
const state = async (p: Player | null): Promise<State> => (await call<State>(world, p, 'GET', '/api/v1/canvas/current/game', undefined, onGame())).body;
const secondWind = (p: Player | null, key = `wind-${++keys}`) => call<Power>(world, p, 'POST', '/api/v1/canvas/current/powerups/second-wind', {}, onGame(key));
const shield = (p: Player | null, x: number, y: number, key = `shield-${++keys}`) => call<Power>(world, p, 'POST', '/api/v1/canvas/current/shields', { at: { x, y } }, onGame(key));
const admin = <T = Done>(p: Player | null, method: 'GET' | 'POST' | 'PUT', path: string, payload?: unknown, key = `admin-${++keys}`) =>
  call<T>(world, p, method, `/api/v1/admin/quad${path}`, payload, onGame(method === 'GET' ? undefined : key));
const trigger = (p: Player, kind: string, over: Record<string, unknown> = {}) => admin(p, 'POST', '/events', { kind, ...over });
const tick = (w: World = world): Promise<void> => w.app.quad?.tick() ?? Promise.reject(new Error('no game service'));

const placements = (p: Player): Promise<number> => prisma.pixelEvent.count({ where: { canvasId, actorUserId: p.userId, type: 'PixelPlaced' } });
const audits = (actionType: string): Promise<number> => prisma.moderationAction.count({ where: { tenantId: TENANT_ID, actionType } });
const sent = (type: string): unknown[] => world.published.filter((m) => (m as { type?: string }).type === type);
const statuses = (results: ReadonlyArray<{ status: number }>): number[] => results.map((r) => r.status).sort();
/** How long each charge on its way back takes, in the order they return. */
const lengths = (me: State['me']): number[] => (me?.refills ?? []).map((r) => r.until - r.from);
const cooldownNow = async (p: Player): Promise<dto.CooldownResponse> => (await call<dto.CooldownResponse>(world, p, 'GET', '/api/v1/canvas/current/cooldown', undefined, onGame())).body;

/** One more placement on a cell of the bottom rows, away from everything the tests aim at. */
const filler = (p: Player) => put(p, spot % 20, 18 + Math.floor(spot++ / 20));

/** A signed-in player holding exactly one power-up of a kind, earned the real way: on their 2nd placement. */
async function holding(name: string, kind: gameplay.PowerupKind): Promise<Player> {
  const player = await signIn(world, name);
  dice.value = kind === 'second_wind' ? 0.1 : kind === 'burst' ? 0.6 : 0.9;
  expect((await filler(player)).body.game?.earned).toEqual([]);
  expect((await filler(player)).body.game?.earned).toEqual([kind]);
  return player;
}

async function anAdmin(name = 'boss'): Promise<Player> {
  const player = await signIn(world, name);
  await promote(player, 'admin');
  return player;
}

// ---- The battery -------------------------------------------------------------------------------

describe('the battery', () => {
  it('starts full, places three back to back, and refuses the fourth with the time to wait', async () => {
    const ana = await signIn(world, 'ana');
    expect((await state(ana)).me).toMatchObject({ charges: 3, cap: 3, refills: [], nextChargeAt: null, powerups: [], progress: 0, rally: false });

    for (let i = 0; i < 3; i++) expect((await put(ana, i, 0)).status).toBe(201);
    const fourth = await put(ana, 3, 0);
    expect(fourth.status).toBe(429);
    expect(fourth.body.error?.code).toBe('COOLDOWN_ACTIVE');
    const wait = fourth.body.error?.details?.['retryAfterMs'] as number;
    expect(wait).toBeGreaterThan(COOLDOWN - 5000);
    expect(wait).toBeLessThanOrEqual(COOLDOWN);

    const after = await state(ana);
    expect(after.me).toMatchObject({ charges: 0, cap: 3 });
    // Each spent charge has its own deadline, one cooldown after it was spent. Every instant is the server's.
    const refills = after.me?.refills ?? [];
    expect(lengths(after.me)).toEqual([COOLDOWN, COOLDOWN, COOLDOWN]);
    expect([after.me?.nextChargeAt, after.me?.fullAt]).toEqual([refills[0]?.until, refills[2]?.until]);
    expect((after.me?.fullAt ?? 0) - after.now).toBeLessThanOrEqual(COOLDOWN); // side by side: full again one cooldown after the last
    expect(await placements(ana)).toBe(3);
  });

  it('tells the player their battery in the placement result itself', async () => {
    const ana = await signIn(world, 'ana');
    const placed = (await put(ana, 0, 0)).body;
    expect(placed.game).toMatchObject({ free: false, earned: [], lost: [], me: { charges: 2, cap: 3, progress: 1 } });
    expect(lengths(placed.game?.me)).toEqual([COOLDOWN]);
    expect(placed.cells).toEqual([{ at: { x: 0, y: 0 }, seq: placed.seq }]);
  });

  it('never lets concurrent placements spend more than was banked', async () => {
    const ana = await signIn(world, 'ana');
    const results = await Promise.all(Array.from({ length: 12 }, (_, i) => put(ana, i, 1)));
    expect(results.filter((r) => r.status === 201)).toHaveLength(3);
    expect(results.filter((r) => r.status === 429)).toHaveLength(9);
    expect(await placements(ana)).toBe(3);
    expect((await state(ana)).me).toMatchObject({ charges: 0 });
    expect(lengths((await state(ana)).me)).toHaveLength(3);
  });

  it('gives one player no part of another player\'s battery', async () => {
    const [ana, ben] = [await signIn(world, 'ana'), await signIn(world, 'ben')];
    for (let i = 0; i < 3; i++) await put(ana, i, 0);
    expect((await put(ana, 3, 0)).status).toBe(429);
    expect((await put(ben, 3, 0)).status).toBe(201);
    expect((await state(ben)).me?.charges).toBe(2);
  });

  it('brings every spent charge back one cooldown after it was spent, all of them side by side', async () => {
    // Long enough that three requests on a slow machine finish well inside one cooldown.
    await start({ cooldownMs: 3000 });
    const ana = await signIn(world, 'ana');
    for (let i = 0; i < 3; i++) await put(ana, i, 0);
    expect((await put(ana, 3, 0)).status).toBe(429);
    await sleep(3100);
    // One cooldown later all three are back, not the first of three.
    expect((await state(ana)).me).toMatchObject({ charges: 3, refills: [], nextChargeAt: null });
    for (let i = 3; i < 6; i++) expect((await put(ana, i, 0)).status).toBe(201);
    expect((await put(ana, 6, 0)).status).toBe(429);
  });

  it('counts each charge down from its own spend, not from the charge before it', async () => {
    // Wide enough margins that slow requests on a busy runner stay on the right side of each deadline.
    await start({ cooldownMs: 3000 });
    const ana = await signIn(world, 'ana');
    await put(ana, 0, 0);
    await sleep(1500);
    await put(ana, 1, 0);
    await put(ana, 2, 0);
    await sleep(1700); // 3.2 s after the first, 1.7 s after the other two
    expect((await state(ana)).me?.charges).toBe(1);
    await sleep(2000); // the other two are back 3 s after their spend
    expect((await state(ana)).me?.charges).toBe(3);
  });

  it('is kept in the database: another server instance and a new session find the same charges and deadlines', async () => {
    const ana = await signIn(world, 'ana');
    await put(ana, 0, 0);
    await put(ana, 1, 0);
    const before = (await state(ana)).me;
    expect(before).toMatchObject({ charges: 1 });

    await world.app.close(); // the connection, the session and the process memory are gone
    world = await boot();
    const back = await signIn(world, 'ana', { email: ana.email });
    expect(back.userId).toBe(ana.userId);
    const after = (await state(back)).me;
    expect(after).toMatchObject({ charges: 1, refills: before?.refills, fullAt: before?.fullAt });
    expect((await put(back, 2, 0)).status).toBe(201);
    expect((await put(back, 3, 0)).status).toBe(429);
  });

  it('answers a repeated placement with the result it already gave, and spends nothing again', async () => {
    const ana = await signIn(world, 'ana');
    const first = await put(ana, 2, 2, { key: 'same-move' });
    const again = await put(ana, 2, 2, { key: 'same-move' });
    expect([first.status, again.status]).toEqual([201, 201]);
    expect(again.body).toMatchObject({ seq: first.body.seq, at: { x: 2, y: 2 }, cells: first.body.cells, game: { free: false, earned: [], lost: [] } });
    expect(again.body.game?.me).toBeUndefined(); // the standing after a replay is read from GET /game, not from an old answer
    expect((await put(ana, 9, 9, { key: 'same-move' })).status).toBe(409);
    expect(await placements(ana)).toBe(1);
    expect((await state(ana)).me).toMatchObject({ charges: 2, refills: first.body.game?.me?.refills });
  });

  it('is the plain cooldown when no arcade rules are wired: one placement, then wait', async () => {
    await start({ plain: true });
    const ana = await signIn(world, 'ana');
    expect((await put(ana, 0, 0)).status).toBe(201);
    expect((await put(ana, 1, 0)).status).toBe(429);
    const now = await state(ana);
    expect(now.rules.enabled).toBe(false);
    expect(now.me).toMatchObject({ charges: 0, cap: 1, powerups: [] });
    expect((await admin(await anAdmin(), 'GET', '')).status).toBe(404); // no admin screen for rules that do not exist
  });

  it('shows a signed-out visitor the rules and the events, and no battery', async () => {
    const seen = await state(null);
    expect(seen.canvasId).toBe(canvasId);
    expect(seen.rules.battery.cap).toBe(3);
    expect(seen.me).toBeUndefined();
    expect((await put(null, 0, 0)).status).toBe(401);
    expect((await secondWind(null)).status).toBe(401);
    expect((await shield(null, 5, 5)).status).toBe(401);
  });
});

// ---- The battery under the load-based cooldown ---------------------------------------------------

describe('the battery under the load-based cooldown', () => {
  /** Ten minutes on a quiet canvas, forty at ten placements a minute: each placement in the last minute adds three. */
  const DYNAMIC = { minMs: 10 * MINUTE, maxMs: 40 * MINUTE, saturationRatePerMin: 10 };
  const at = (rate: number): number => (10 + 3 * rate) * MINUTE;
  /** A minute passes on the clock the load is counted by: the canvas is quiet again. */
  const quiet = (): void => {
    world.clock.now += 10 * MINUTE;
  };

  beforeEach(() => start({ dynamic: DYNAMIC }));

  it('places every banked charge at once, each one taking the cooldown in force when it was spent', async () => {
    const ana = await signIn(world, 'ana');
    for (let i = 0; i < 3; i++) expect((await put(ana, i, 0)).status, `placement ${i + 1}`).toBe(201);
    // Her own placements are activity: the second charge was spent on a busier canvas than the first.
    expect(lengths((await state(ana)).me)).toEqual([at(0), at(1), at(2)]);
    const fourth = await put(ana, 3, 0);
    expect(fourth.status).toBe(429);
    expect(fourth.body.error?.details?.['retryAfterMs']).toBeLessThanOrEqual(at(0)); // the soonest deadline, not the cooldown in force now
    expect((await cooldownNow(ana)).cooldownMs).toBe(at(3));
  });

  it('keeps placing, reading and using power-ups on the database count when Redis cannot be read', async () => {
    const down = (): Promise<never> => Promise.reject(new Error('redis down'));
    await start({ dynamic: DYNAMIC, rateCounter: { recent: down, record: down } });
    const ana = await signIn(world, 'ana');
    dice.value = 0.1;
    expect((await put(ana, 0, 0)).status).toBe(201);
    expect((await put(ana, 1, 0)).body.game?.earned).toEqual(['second_wind']);
    // The second charge was spent on the load the database counted: her first placement.
    expect(lengths((await state(ana)).me)).toEqual([at(0), at(1)]);
    expect((await call<State>(world, ana, 'GET', '/api/v1/canvas/current/game', undefined, onGame())).status).toBe(200);
    expect((await secondWind(ana)).status).toBe(200);
  });

  it('a quieter canvas creates no charge and shortens no deadline; only the next spend is quicker', async () => {
    const ana = await signIn(world, 'ana');
    await put(ana, 0, 0);
    await put(ana, 1, 0);
    const before = (await state(ana)).me;
    expect(lengths(before)).toEqual([at(0), at(1)]);
    expect((await cooldownNow(ana)).cooldownMs).toBe(at(2));

    quiet();
    expect((await cooldownNow(ana)).cooldownMs).toBe(at(0));
    expect((await state(ana)).me).toMatchObject({ charges: 1, refills: before?.refills, nextChargeAt: before?.nextChargeAt, fullAt: before?.fullAt });
    await put(ana, 2, 0);
    const after = (await state(ana)).me;
    expect(after?.charges).toBe(0);
    expect(after?.refills).toEqual(expect.arrayContaining([...(before?.refills ?? [])]));
    expect(lengths(after).sort((x, y) => x - y)).toEqual([at(0), at(0), at(1)]);
  });

  it('a busier canvas takes no banked charge and moves no deadline; only the next spend is slower', async () => {
    const [ana, ben, cat] = [await signIn(world, 'ana'), await signIn(world, 'ben'), await signIn(world, 'cat')];
    await put(ana, 0, 0);
    const before = (await state(ana)).me;
    expect(before).toMatchObject({ charges: 2 });
    expect(lengths(before)).toEqual([at(0)]);

    for (const [i, other] of [ben, cat].entries()) for (let n = 0; n < 3; n++) await put(other, n, 1 + i);
    expect((await cooldownNow(ana)).cooldownMs).toBe(at(7));
    expect((await state(ana)).me).toMatchObject({ charges: 2, refills: before?.refills, nextChargeAt: before?.nextChargeAt });

    // Both banked charges go at once, with no wait between them, however long the cooldown has become.
    expect((await put(ana, 1, 0)).status).toBe(201);
    expect((await put(ana, 2, 0)).status).toBe(201);
    const after = (await state(ana)).me;
    expect(after?.refills[0]).toEqual(before?.refills[0]);
    expect(lengths(after)).toEqual([at(0), at(7), at(8)]);
  });

  it('never lets concurrent placements overdraw the battery', async () => {
    const ana = await signIn(world, 'ana');
    const results = await Promise.all(Array.from({ length: 12 }, (_, i) => put(ana, i, 1)));
    expect(statuses(results).filter((status) => status === 201)).toHaveLength(3);
    expect(statuses(results).filter((status) => status === 429)).toHaveLength(9);
    expect(await placements(ana)).toBe(3);
    const me = (await state(ana)).me;
    expect(me?.charges).toBe(0);
    expect(lengths(me)).toHaveLength(3);
    for (const length of lengths(me)) expect(length).toBeGreaterThanOrEqual(at(0));
  });

  it('leaves a Second Wind, a free placement and a Burst to their own accounting', async () => {
    await start({ dynamic: DYNAMIC, rules: { events: { frenzy: { freeEverySec: 1 } } } });
    const root = await anAdmin();
    const ana = await holding('ana', 'second_wind'); // two placements: two charges on their way back
    const ben = await holding('ben', 'burst'); // two more
    const two = (await state(ana)).me;
    expect(lengths(two)).toEqual([at(0), at(1)]);
    expect(lengths((await state(ben)).me)).toEqual([at(2), at(3)]);

    // A Second Wind takes away the deadline furthest off and touches no other.
    expect((await secondWind(ana)).body.me).toMatchObject({ charges: 2, refills: [two?.refills[0]] });

    // A free placement spends nothing and schedules nothing, though it is activity like any other.
    expect((await trigger(root, 'frenzy')).status).toBe(201);
    expect((await put(ana, 0, 0)).body.game).toMatchObject({ free: true, me: { charges: 2, refills: [two?.refills[0]] } });
    expect((await cooldownNow(ana)).cooldownMs).toBe(at(5));

    // A Burst is one command and one charge, event or not: one more deadline, at the cooldown in force for that command.
    expect((await put(ben, 10, 10, { use: 'burst' })).body.game).toMatchObject({ free: false, me: { charges: 0, powerups: [] } });
    expect(lengths((await state(ben)).me)).toEqual([at(2), at(3), at(5)]);
  });

  it('counts a Burst as one play everywhere: profile, guild, progress, director, load and archive', async () => {
    const ana = await holding('ana', 'burst'); // two placements
    expect((await quad.createGuild({ tenantId: TENANT_ID, userId: ana.userId, name: 'Night Owls', description: null })).kind).toBe('created');
    expect((await put(ana, 10, 10, { use: 'burst' })).body.cells).toHaveLength(9);
    expect(await placements(ana)).toBe(2 + 9); // eleven events in the log, three plays in every count

    expect((await cooldownNow(ana)).cooldownMs).toBe(at(3)); // not at(11), which the cap would show as at(10)
    expect(await quad.getProfileByUserId(TENANT_ID, ana.userId)).toMatchObject({ pixelsPlaced: 3, currentTermPixelsPlaced: 3, lifetimeStats: { pixelsPlaced: 3 } });
    expect((await quad.listGuilds(TENANT_ID, ana.userId)).map((g) => g.pixels)).toEqual([3]);
    expect((await platformRepo.progress.stats(TENANT_ID, ana.userId)).placements).toBe(3);
    const nextMinute = new Date((await quad.game.now()).getTime() + MINUTE);
    expect(await quad.game.activity(canvasId, nextMinute)).toEqual({ last10: 3, last60: 3 });
    expect(await quad.game.participation(canvasId, new Date(0), nextMinute)).toEqual({ placements: 3, players: 1 });
    expect(await platformRepo.scores.recountQuad(ZONES)).toEqual({ days: 0, seasons: 0 });

    await prisma.canvas.update({ where: { id: canvasId }, data: { status: 'archived' } });
    expect((await quad.getArchiveStats(TENANT_ID, 'F26'))?.totalPlacements).toBe(3);
  });

  it('counts a Burst as one play on the rate counter too', async () => {
    const counter = new InMemoryRateCounter(60, () => 0); // one window that never rolls
    await start({ dynamic: DYNAMIC, rateCounter: counter });
    const ana = await holding('ana', 'burst');
    expect((await put(ana, 10, 10, { use: 'burst' })).body.cells).toHaveLength(9);
    expect(await counter.recent(canvasId)).toBe(3);
    expect((await cooldownNow(ana)).cooldownMs).toBe(at(3));
  });

  it('with arcade rules off it is the plain cooldown: one placement, then the wait in force now', async () => {
    await start({ dynamic: DYNAMIC, plain: true });
    const [ana, ben] = [await signIn(world, 'ana'), await signIn(world, 'ben')];
    expect((await put(ana, 0, 0)).status).toBe(201);
    const wait = async (): Promise<number> => (await put(ana, 1, 0)).body.error?.details?.['retryAfterMs'] as number;
    const near = (ms: number, target: number): void => {
      expect(ms).toBeLessThanOrEqual(target);
      expect(ms).toBeGreaterThan(target - 5000);
    };
    near(await wait(), at(1));
    expect((await state(ana)).me).toMatchObject({ charges: 0, cap: 1, powerups: [] });
    // The wait follows the canvas, as it did before there was a battery: longer when busier, shorter when quiet.
    await put(ben, 5, 5);
    near(await wait(), at(2));
    quiet();
    near(await wait(), at(0));
    expect(await placements(ana)).toBe(1);
  });
});

// ---- Power-ups ---------------------------------------------------------------------------------

describe('power-ups', () => {
  it('are granted on every N-th placement, by the server\'s dice, and held two at most', async () => {
    await start({ cooldownMs: 0 });
    const ana = await signIn(world, 'ana');
    dice.value = 0.6;
    expect((await filler(ana)).body.game).toMatchObject({ earned: [], me: { progress: 1 } });
    expect((await filler(ana)).body.game).toMatchObject({ earned: ['burst'], me: { progress: 0, powerups: ['burst'] } });
    dice.value = 0.95;
    await filler(ana);
    expect((await filler(ana)).body.game?.earned).toEqual(['shield']);
    dice.value = 0.1;
    await filler(ana);
    const fifth = (await filler(ana)).body.game;
    expect(fifth).toMatchObject({ earned: [], lost: ['second_wind'] });
    expect((await state(ana)).me?.powerups).toEqual(['burst', 'shield']);
  });

  it('a client cannot name the power-up it wants or claim one it does not hold', async () => {
    const ana = await signIn(world, 'ana');
    expect((await put(ana, 5, 5, { use: 'burst' })).body.error?.details).toEqual({ reason: 'no_powerup' });
    expect((await put(ana, 5, 5, { use: 'shield' })).status).toBe(422);
    expect((await secondWind(ana)).body.error?.details).toEqual({ reason: 'no_powerup' });
    expect((await shield(ana, 5, 5)).body.error?.details).toEqual({ reason: 'no_powerup' });
    expect(await placements(ana)).toBe(0);
  });

  describe('Burst', () => {
    it('paints the 3x3 block in one command: nine events in order, one charge, one play', async () => {
      const ana = await holding('ana', 'burst');
      const before = world.published.length;
      const burst = await put(ana, 5, 5, { use: 'burst', color: 7 });
      expect(burst.status).toBe(201);
      const cells = burst.body.cells ?? [];
      expect(cells.map((c) => `${c.at.x},${c.at.y}`)).toEqual(['4,4', '5,4', '6,4', '4,5', '5,5', '6,5', '4,6', '5,6', '6,6']);
      expect(cells.map((c) => c.seq)).toEqual(Array.from({ length: 9 }, (_, i) => burst.body.seq + i));
      expect(burst.body.game?.me).toMatchObject({ charges: 0, powerups: [] });

      const painted = await prisma.pixel.findMany({ where: { canvasId, color: 7 }, select: { x: true, y: true } });
      expect(painted).toHaveLength(9);
      // Every cell is its own PixelPlaced event and its own broadcast, exactly like nine placements.
      expect(await placements(ana)).toBe(2 + 9);
      expect(world.published.slice(before).filter((m) => (m as { type?: string }).type === 'PixelPlaced')).toHaveLength(9);
      // Tickets: three commands were three plays, whatever the Burst painted.
      expect(await prisma.ledgerEntry.count({ where: { userId: ana.userId, kind: 'quad.place' } })).toBe(3);
      // Scores too: three plays, and a recount from the event log (eleven events) finds nothing to correct.
      expect(await prisma.gameDay.findMany({ where: { userId: ana.userId }, select: { score: true } })).toEqual([{ score: 3 }]);
      expect(await platformRepo.scores.recountQuad(ZONES)).toEqual({ days: 0, seasons: 0 });
    });

    it('replays from the event log to exactly what was broadcast live and what the canvas shows', async () => {
      const ana = await holding('ana', 'burst');
      const before = world.published.length;
      const burst = await put(ana, 5, 5, { use: 'burst', color: 7 });
      expect(burst.status).toBe(201);
      const cell = (c: { at: { x: number; y: number }; color: number; seq: number }) => `${c.at.x},${c.at.y}:${c.color}@${c.seq}`;
      const live = (world.published.slice(before) as Array<{ type?: string; at: { x: number; y: number }; color: number; seq: number }>)
        .filter((m) => m.type === 'PixelPlaced')
        .map(cell);
      expect(live).toEqual((burst.body.cells ?? []).map((c) => cell({ ...c, color: 7 })));

      // Replay: the archive's point-in-time read rebuilds the canvas from the event log alone.
      await prisma.canvas.update({ where: { id: canvasId }, data: { status: 'archived' } });
      const lastSeq = burst.body.seq + 8;
      const replay = await call<{ cells: Array<{ x: number; y: number; color: number }> }>(world, null, 'GET', `/api/v1/archives/F26/at/${lastSeq}`, undefined, onGame());
      expect(replay.status).toBe(200);
      const sorted = (cells: Array<{ x: number; y: number; color: number }>) => cells.map((c) => `${c.x},${c.y}:${c.color}`).sort();
      const projection = await prisma.pixel.findMany({ where: { canvasId }, select: { x: true, y: true, color: true } });
      expect(sorted(replay.body.cells)).toEqual(sorted(projection));
      expect(replay.body.cells.filter((c) => c.color === 7)).toHaveLength(9);
    });

    it('is clipped at the edge of the canvas', async () => {
      const ana = await holding('ana', 'burst');
      const burst = await put(ana, 0, 0, { use: 'burst', color: 7 });
      expect((burst.body.cells ?? []).map((c) => `${c.at.x},${c.at.y}`)).toEqual(['0,0', '1,0', '0,1', '1,1']);
    });

    it('cannot be spent twice by requests that race with different keys', async () => {
      await start({ cooldownMs: 0 }); // never short of a charge: only the power-up can run out
      const ana = await holding('ana', 'burst');
      const results = await Promise.all(Array.from({ length: 6 }, (_, i) => put(ana, 5, 5 + (i % 2), { use: 'burst', color: 7 })));
      expect(statuses(results)).toEqual([201, 409, 409, 409, 409, 409]);
      expect(results.filter((r) => r.status === 409).every((r) => r.body.error?.details?.['reason'] === 'no_powerup')).toBe(true);
      expect(await prisma.pixel.count({ where: { canvasId, color: 7 } })).toBe(9);
      expect((await state(ana)).me?.powerups).toEqual([]);
    });

    it('is applied once when the same request arrives many times at once', async () => {
      const ana = await holding('ana', 'burst');
      const results = await Promise.all(Array.from({ length: 6 }, () => put(ana, 5, 5, { use: 'burst', color: 7, key: 'one-burst' })));
      expect(statuses(results)).toEqual([201, 201, 201, 201, 201, 201]);
      expect(new Set(results.map((r) => r.body.seq)).size).toBe(1);
      expect(results.every((r) => r.body.cells?.length === 9)).toBe(true);
      expect(await placements(ana)).toBe(2 + 9);
      // The same key for an ordinary placement on that cell is a different command.
      expect((await put(ana, 5, 5, { color: 7, key: 'one-burst' })).status).toBe(409);
    });

    it('never paints a shielded cell', async () => {
      const ben = await holding('ben', 'shield');
      expect((await shield(ben, 4, 4)).body.shield).toMatchObject({ x: 0, y: 0, w: 8, h: 8 });
      const ana = await holding('ana', 'burst');
      const burst = await put(ana, 8, 4, { use: 'burst', color: 7 });
      expect((burst.body.cells ?? []).map((c) => `${c.at.x},${c.at.y}`)).toEqual(['8,3', '9,3', '8,4', '9,4', '8,5', '9,5']);
      expect(await prisma.pixel.count({ where: { canvasId, color: 7, x: { lt: 8 }, y: { lt: 8 } } })).toBe(0);

      // Entirely inside the shield: refused, and the Burst is still in the hand.
      const cat = await holding('cat', 'burst');
      expect((await put(cat, 3, 3, { use: 'burst', color: 7 })).body.error?.details).toEqual({ reason: 'nothing_to_paint' });
      expect((await state(cat)).me?.powerups).toEqual(['burst']);
    });
  });

  describe('Second Wind', () => {
    it('gives one charge back at once', async () => {
      const ana = await holding('ana', 'second_wind');
      expect((await state(ana)).me).toMatchObject({ charges: 1, powerups: ['second_wind'] });
      const used = await secondWind(ana);
      expect(used.status).toBe(200);
      expect(used.body).toMatchObject({ used: 'second_wind', me: { charges: 2, powerups: [] } });
    });

    it('cannot be spent twice, with different keys or the same one', async () => {
      const ana = await holding('ana', 'second_wind');
      const racing = await Promise.all(Array.from({ length: 5 }, () => secondWind(ana)));
      expect(statuses(racing)).toEqual([200, 409, 409, 409, 409]);
      expect((await state(ana)).me).toMatchObject({ charges: 2, powerups: [] });

      const ben = await holding('ben', 'second_wind');
      const same = await Promise.all(Array.from({ length: 5 }, () => secondWind(ben, 'one-wind')));
      expect(statuses(same)).toEqual([200, 200, 200, 200, 200]);
      expect((await state(ben)).me).toMatchObject({ charges: 2, powerups: [] });
      expect(await prisma.quadPowerupUse.count({ where: { userId: ben.userId } })).toBe(1);
      // Somebody else presenting that key gets nothing from it.
      expect((await secondWind(ana, 'one-wind')).status).toBe(409);
    });
  });

  describe('Shield', () => {
    it('closes the 8x8 block to everyone, the owner included, and says so to every client', async () => {
      const [ana, ben] = [await holding('ana', 'shield'), await signIn(world, 'ben')];
      const raised = await shield(ana, 10, 10);
      expect(raised.status).toBe(200);
      expect(raised.body.shield).toMatchObject({ x: 6, y: 6, w: 8, h: 8 });
      expect((raised.body.shield?.endsAt ?? 0) - raised.body.now).toBe(600_000);
      expect(sent('ShieldRaised')).toEqual([{ type: 'ShieldRaised', shield: raised.body.shield, now: raised.body.now }]);

      for (const player of [ana, ben]) {
        const blocked = await put(player, 6, 13);
        expect(blocked.status).toBe(409);
        expect(blocked.body.error?.details).toEqual({ reason: 'shielded', until: raised.body.shield?.endsAt });
      }
      expect((await put(ben, 14, 6)).status).toBe(201);
      // A client that opens now reads the shield, with the time it ends.
      expect((await state(null)).shields).toEqual([raised.body.shield]);
      expect(await prisma.pixel.count({ where: { canvasId, x: { gte: 6, lt: 14 }, y: { gte: 6, lt: 14 } } })).toBe(0);
    });

    it('cannot be spent twice, and a repeat of the same request returns the same shield', async () => {
      const ana = await holding('ana', 'shield');
      const same = await Promise.all(Array.from({ length: 4 }, () => shield(ana, 4, 4, 'one-shield')));
      expect(statuses(same)).toEqual([200, 200, 200, 200]);
      expect(new Set(same.map((r) => r.body.shield?.id)).size).toBe(1);
      expect(await prisma.quadShield.count({ where: { canvasId } })).toBe(1);
      expect(sent('ShieldRaised')).toHaveLength(1);
      expect((await shield(ana, 12, 12, 'one-shield')).status).toBe(409); // the key, for a different block

      const ben = await holding('ben', 'shield');
      const racing = await Promise.all([shield(ben, 12, 4), shield(ben, 4, 12), shield(ben, 12, 12)]);
      expect(statuses(racing)).toEqual([200, 409, 409]);
      expect(await prisma.quadShield.count({ where: { canvasId } })).toBe(2);
    });

    it('cannot overlap another, and stops at the share of the canvas the rules allow', async () => {
      const [ana, ben, cat] = [await holding('ana', 'shield'), await holding('ben', 'shield'), await holding('cat', 'shield')];
      expect((await shield(ana, 4, 4)).status).toBe(200); // (0,0) to (7,7)
      expect((await shield(ben, 7, 7)).body.error?.details).toEqual({ reason: 'overlap' });
      expect((await state(ben)).me?.powerups).toEqual(['shield']); // refused: still held
      expect((await shield(ben, 12, 4)).status).toBe(200); // (8,0) to (15,7)
      // Two blocks are 128 of 400 cells; a third would pass the 40% these tests allow.
      expect((await shield(cat, 4, 12)).body.error?.details).toEqual({ reason: 'area' });
      expect((await shield(cat, 40, 4)).status).toBe(422);
    });

    it('ends on its own, and its block cannot be shielded again for the relock time', async () => {
      await start({ rules: { powerups: { shield: { durationSec: 1 } } } });
      const [ana, ben] = [await holding('ana', 'shield'), await holding('ben', 'shield')];
      expect((await shield(ana, 4, 4)).status).toBe(200);
      expect((await put(ben, 2, 2)).status).toBe(409);
      await sleep(1100);
      expect((await state(null)).shields).toEqual([]);
      expect((await put(ben, 2, 2)).status).toBe(201);
      // One shared cell is enough to be refused; a block that shares none is fine.
      expect((await shield(ben, 11, 11)).body.error?.details).toEqual({ reason: 'relock' });
      expect((await shield(ben, 12, 12)).status).toBe(200);
    });
  });
});

// ---- Events ------------------------------------------------------------------------------------

describe('events', () => {
  it('a Frenzy gives every player a free placement on their own clock, and the battery is left alone', async () => {
    await start({ rules: { events: { frenzy: { freeEverySec: 1 } } } });
    const [root, ana, ben] = [await anAdmin(), await signIn(world, 'ana'), await signIn(world, 'ben')];
    const started = await trigger(root, 'frenzy');
    expect(started.status).toBe(201);
    expect(started.body.event).toMatchObject({ kind: 'frenzy', source: 'admin', freeEverySec: 1 });
    expect(sent('GameEventAnnounced')).toMatchObject([{ event: { id: started.body.event?.id } }]);

    const first = (await put(ana, 0, 0)).body.game;
    expect(first).toMatchObject({ free: true, me: { charges: 3 } });
    // Within the second: no free one yet, so banked charges are spent, and then there is nothing.
    const next = await Promise.all([put(ana, 1, 0), put(ana, 2, 0), put(ana, 3, 0), put(ana, 4, 0)]);
    expect(statuses(next)).toEqual([201, 201, 201, 429]);
    expect(next.filter((r) => r.status === 201).every((r) => r.body.game?.free === false)).toBe(true);
    const refused = next.find((r) => r.status === 429);
    expect(refused?.body.error?.details?.['retryAfterMs']).toBeLessThanOrEqual(1000); // the next free one, not the next charge

    // Ben's clock is his own.
    expect((await put(ben, 0, 1)).body.game?.free).toBe(true);
    await sleep(1100);
    expect((await put(ana, 5, 0)).body.game).toMatchObject({ free: true, me: { charges: 0 } });
    // Free placements are plays like any other: they are paid, under the same daily cap.
    expect(await prisma.ledgerEntry.count({ where: { userId: ana.userId, kind: 'quad.place' } })).toBe(5);
    expect((await state(ana)).events).toMatchObject([{ id: started.body.event?.id, kind: 'frenzy' }]);
  });

  it('a Land Rush opens in the emptiest zone and is free only there', async () => {
    const [root, ana, ben] = [await anAdmin(), await signIn(world, 'ana'), await signIn(world, 'ben')];
    // 20x20 in zones of 8: four whole zones. One pixel in three of them leaves (8,8) the emptiest.
    await put(ben, 1, 1);
    await put(ben, 9, 1);
    await put(ben, 1, 9);
    const rush = (await trigger(root, 'land_rush')).body.event;
    expect(rush?.zone).toEqual({ x: 8, y: 8, w: 8, h: 8 });
    expect(rush?.freeEverySec).toBeUndefined(); // no pace: it is not one free pixel every so often

    expect((await put(ana, 10, 10)).body.game).toMatchObject({ free: true, me: { charges: 3, refills: [] } });
    expect((await put(ana, 2, 2)).body.game).toMatchObject({ free: false, me: { charges: 2 } });
    expect((await state(ana)).events[0]?.zone).toEqual({ x: 8, y: 8, w: 8, h: 8 });
  });

  it('a Supply Drop gives each player who places during it one power-up, once', async () => {
    await start({ rules: { powerups: { every: 50 } } });
    const [root, ana] = [await anAdmin(), await signIn(world, 'ana')];
    dice.value = 0.9;
    expect((await put(ana, 0, 0)).body.game?.earned).toEqual([]);
    expect((await trigger(root, 'supply_drop')).status).toBe(201);
    expect((await put(ana, 1, 0)).body.game?.earned).toEqual(['shield']);
    expect((await put(ana, 2, 0)).body.game?.earned).toEqual([]);
    expect((await state(ana)).me?.powerups).toEqual(['shield']);
  });

  it('a Power Hour halves the refill of every charge spent while it runs', async () => {
    // Switched on for this test, with the daily one twelve hours from now on the campus clock.
    await start({ rules: { events: { powerHour: { enabled: true, startHour: (gameplay.localParts(Date.now(), 'America/New_York').hour + 12) % 24 } } } });
    const [root, ana] = [await anAdmin(), await signIn(world, 'ana')];
    await put(ana, 0, 0);
    const before = (await state(ana)).me;
    expect(lengths(before)).toEqual([COOLDOWN]);
    expect((await trigger(root, 'power_hour')).body.event).toMatchObject({ kind: 'power_hour', refillFactor: 0.5 });
    // The charge already on its way back keeps its deadline; one spent during the hour takes half as long.
    expect((await state(ana)).me?.refills).toEqual(before?.refills);
    await put(ana, 1, 0);
    const during = (await state(ana)).me;
    expect(lengths(during)).toEqual([COOLDOWN / 2, COOLDOWN]);
    expect(during?.refills[1]).toEqual(before?.refills[0]);
  });

  it('can be scheduled ahead, shows as upcoming, and gives nothing before it starts', async () => {
    const [root, ana] = [await anAdmin(), await signIn(world, 'ana')];
    const startsAt = new Date(Date.now() + 2 * HOUR).toISOString();
    const made = await trigger(root, 'frenzy', { startsAt });
    expect(made.status).toBe(201);
    expect(made.body.event?.startsAt).toBe(Date.parse(startsAt));
    expect((await put(ana, 0, 0)).body.game?.free).toBe(false);
    expect((await state(ana)).events).toMatchObject([{ kind: 'frenzy', startsAt: Date.parse(startsAt) }]);
    const seen = (await admin<Overview>(root, 'GET', '')).body;
    expect([seen.running.length, seen.upcoming.length]).toEqual([0, 1]);

    expect((await trigger(root, 'frenzy', { startsAt: new Date(Date.now() - HOUR).toISOString() })).status).toBe(422);
    expect((await trigger(root, 'frenzy', { startsAt: new Date(Date.now() + 60 * 24 * HOUR).toISOString() })).status).toBe(422);
    expect((await trigger(root, 'frenzy', { startsAt: 'tomorrow' })).status).toBe(422);
  });

  it('never run two at once, and a cancelled one stops at once', async () => {
    await start({ rules: { events: { frenzy: { freeEverySec: 1 } } } });
    const [root, ana] = [await anAdmin(), await signIn(world, 'ana')];
    const frenzy = (await trigger(root, 'frenzy')).body.event;
    const second = await trigger(root, 'supply_drop');
    expect(second.status).toBe(409);
    expect(second.body.error?.details).toEqual({ reason: 'overlap' });
    expect(await audits('quad_event')).toBe(1); // the refused one left no audit entry and no event
    expect(await prisma.quadEvent.count()).toBe(1);

    expect((await admin(root, 'POST', `/events/${frenzy?.id}/cancel`, {})).status).toBe(200);
    expect(sent('GameEventCancelled')).toEqual([{ type: 'GameEventCancelled', id: frenzy?.id }]);
    expect((await put(ana, 0, 0)).body.game?.free).toBe(false);
    expect((await state(ana)).events).toEqual([]);
    expect((await admin(root, 'POST', `/events/${frenzy?.id}/cancel`, {})).status).toBe(404);
    expect((await admin(root, 'POST', '/events/nothing/cancel', {})).status).toBe(404);
    expect((await trigger(root, 'supply_drop')).status).toBe(201);
  });

  it('the Finale is the last hour before the season ends, with faster refills and a closing Frenzy', async () => {
    const [root, ana] = [await anAdmin(), await signIn(world, 'ana')];
    expect((await state(ana)).events).toEqual([]);
    const endsAt = Date.now() + 30 * MINUTE;
    expect((await admin(root, 'PUT', '/season-end', { endsAt: new Date(endsAt).toISOString() })).status).toBe(200);
    expect(sent('GameRulesChanged')).toHaveLength(1);
    expect((await state(ana)).events).toMatchObject([
      { id: `finale:${endsAt}`, kind: 'finale', source: 'schedule', refillFactor: 0.5, endsAt, major: true },
      { id: `finale_frenzy:${endsAt}`, kind: 'frenzy', startsAt: endsAt - 10 * MINUTE, endsAt },
    ]);
    await put(ana, 0, 0);
    expect(lengths((await state(ana)).me)).toEqual([COOLDOWN / 2]);
    expect((await admin<Overview>(root, 'GET', '')).body.endsAt).toBe(endsAt);

    expect((await admin(root, 'PUT', '/season-end', { endsAt: new Date(Date.now() - 1000).toISOString() })).status).toBe(422);
    expect((await admin(root, 'PUT', '/season-end', { endsAt: 12 })).status).toBe(422);
    expect((await admin(root, 'PUT', '/season-end', { endsAt: null })).status).toBe(200);
    expect((await state(ana)).events).toEqual([]);
    expect(await audits('quad_season_end')).toBe(2);
  });
});

// ---- Land Rush ---------------------------------------------------------------------------------

describe('Land Rush', () => {
  type Zone = NonNullable<gameplay.GameEvent['zone']>;
  /** The n-th cell of a zone, row by row, going round again past the last. */
  const cellOf = (zone: Zone, n: number): { x: number; y: number } => ({ x: zone.x + (n % zone.w), y: zone.y + (Math.floor(n / zone.w) % zone.h) });
  const rushIn = (p: Player, zone: Zone, n: number, over: { key?: string } = {}) => put(p, cellOf(zone, n).x, cellOf(zone, n).y, { color: 7, ...over });

  /** Cover the first `count` cells of the 20x20 canvas, row by row, with paint two hours old: nobody's recent activity. */
  async function paint(count: number): Promise<void> {
    if (count === 0) return;
    const painter = await signIn(world, 'painter');
    await prisma.$executeRaw`
      WITH placed AS (
        INSERT INTO pixel_events (id, tenant_id, canvas_id, user_id, type, seq, x, y, new_color, idempotency_key, created_at)
        SELECT 'paint-' || n, ${TENANT_ID}, ${canvasId}, ${painter.userId}, 'PixelPlaced', n + 1, n % 20, n / 20, 1, 'paint-' || n, now() - interval '2 hours'
        FROM generate_series(0, ${count - 1}::int) AS n
        RETURNING id, seq, x, y, created_at
      )
      INSERT INTO pixels (tenant_id, canvas_id, x, y, color, owner_user_id, last_event_id, seq, placed_at)
      SELECT ${TENANT_ID}, ${canvasId}, x, y, 1, ${painter.userId}, id, seq, created_at FROM placed`;
  }

  async function started(root: Player): Promise<Zone> {
    const res = await trigger(root, 'land_rush');
    expect(res.status).toBe(201);
    const zone = res.body.event?.zone;
    if (!zone) throw new Error('a Land Rush that has started has a zone');
    return zone;
  }

  it.each([
    ['an empty canvas', 0],
    ['a partially occupied canvas', 150],
    ['a nearly full canvas', 396],
    ['a completely full canvas', 400],
  ])('starts on %s, and every placement in the zone lands for free over whatever is there', async (_name, count) => {
    await paint(count);
    const [root, ana] = [await anAdmin(), await signIn(world, 'ana')];
    expect(await prisma.pixel.count({ where: { canvasId } })).toBe(count);
    const zone = await started(root);
    expect(zone).toMatchObject({ w: 8, h: 8 });
    const before = (await state(ana)).me;

    // Twelve in a row where the battery holds three: each lands, and the battery never moves.
    for (let n = 0; n < 12; n++) {
      const res = await rushIn(ana, zone, n);
      expect(res.status, `placement ${n + 1}`).toBe(201);
      expect(res.body.game).toMatchObject({ free: true, earned: [], me: { charges: 3, refills: [] } });
    }
    expect(await prisma.pixel.count({ where: { canvasId, color: 7, ownerUserId: ana.userId } })).toBe(12);
    // Cells that had paint were painted over; cells that had none are new. Nothing was skipped for being occupied.
    const over = Array.from({ length: 12 }, (_, n) => cellOf(zone, n)).filter((c) => c.y * 20 + c.x < count).length;
    expect(await prisma.pixel.count({ where: { canvasId } })).toBe(count + 12 - over);
    expect((await state(ana)).me).toEqual(before);
  });

  it('has no placement limit: over 180 in one event, and the ordinary rules are back the moment it ends', async () => {
    const [root, ana] = [await anAdmin(), await signIn(world, 'ana')];
    await put(ana, 0, 19); // one charge on its way back before the event starts
    const before = (await state(ana)).me;
    expect(before).toMatchObject({ charges: 2 });
    const zone = await started(root);

    for (let n = 0; n < 200; n++) {
      const res = await rushIn(ana, zone, n);
      if (res.status !== 201 || res.body.game?.free !== true) throw new Error(`placement ${n + 1} was refused or charged: ${res.raw}`);
    }
    expect(await placements(ana)).toBe(201);
    // Two hundred placements later: the same charges, the same deadline, no step toward a power-up.
    expect((await state(ana)).me).toEqual(before);

    // The event ends by the server's clock. Nobody is told to stop and nothing has to tick.
    await prisma.$executeRaw`UPDATE quad_events SET ends_at = clock_timestamp() + interval '600 milliseconds' WHERE canvas_id = ${canvasId}`;
    expect((await rushIn(ana, zone, 200)).body.game?.free).toBe(true);
    await sleep(700);
    expect((await rushIn(ana, zone, 201)).body.game).toMatchObject({ free: false, me: { charges: 1 } });
    expect((await rushIn(ana, zone, 202)).body.game).toMatchObject({ free: false, me: { charges: 0 } });
    const refused = await rushIn(ana, zone, 203);
    expect(refused.status).toBe(429);
    expect(refused.body.error?.code).toBe('COOLDOWN_ACTIVE');
    expect((await state(ana)).events).toEqual([]);
  });

  it('gives every player the same event, and takes racing placements one at a time', async () => {
    const [root, ana, ben] = [await anAdmin(), await signIn(world, 'ana'), await signIn(world, 'ben')];
    const zone = await started(root);
    const results = await Promise.all(Array.from({ length: 40 }, (_, n) => rushIn(n % 2 === 0 ? ana : ben, zone, n)));
    expect(results.every((r) => r.status === 201 && r.body.game?.free === true)).toBe(true);
    expect(new Set(results.map((r) => r.body.seq)).size).toBe(40);
    expect([await placements(ana), await placements(ben)]).toEqual([20, 20]);
    // The same request sent five times is one placement.
    const same = await Promise.all(Array.from({ length: 5 }, () => rushIn(ana, zone, 50, { key: 'one-rush-move' })));
    expect(new Set(same.map((r) => r.body.seq)).size).toBe(1);
    expect(await placements(ana)).toBe(21);
    expect([(await state(ana)).me?.charges, (await state(ben)).me?.charges]).toEqual([3, 3]);
  });

  it('leaves Bursts and Shields to their own rules inside the zone', async () => {
    const root = await anAdmin();
    const ben = await holding('ben', 'shield');
    const ana = await holding('ana', 'burst'); // two placements made: one charge left
    const zone = await started(root);
    // A Burst is never a free placement: it costs its charge and its power-up, event or not.
    const burst = await put(ana, zone.x + 1, zone.y + 1, { use: 'burst', color: 7 });
    expect(burst.body.cells).toHaveLength(9);
    expect(burst.body.game).toMatchObject({ free: false, me: { charges: 0, powerups: [] } });
    // A shield raised over the zone closes its cells to the rush like to any other placement.
    expect((await shield(ben, zone.x + 4, zone.y + 4)).body.shield).toMatchObject({ x: zone.x, y: zone.y, w: 8, h: 8 });
    const blocked = await rushIn(ana, zone, 0);
    expect(blocked.status).toBe(409);
    expect(blocked.body.error?.details?.['reason']).toBe('shielded');
  });

  it('stays behind the request limiter, which is not a cooldown and never a quota of pixels', async () => {
    await start({ requestsPerMin: 20 });
    const [root, ana, ben] = [await anAdmin(), await signIn(world, 'ana'), await signIn(world, 'ben')];
    const zone = await started(root);
    for (let n = 0; n < 20; n++) expect((await rushIn(ana, zone, n)).status).toBe(201);
    const over = await rushIn(ana, zone, 20);
    expect(over.status).toBe(429);
    expect(over.body.error?.code).toBe('RATE_LIMITED');
    expect(await placements(ana)).toBe(20);
    // The budget is each account's own: it is about requests, not about how much of the event is left.
    expect((await rushIn(ben, zone, 20)).body.game?.free).toBe(true);
  });

  it('is one canvas\'s event: nothing of it reaches another university', async () => {
    const root = await anAdmin();
    await started(root);
    const stranger = await outsider('stranger');
    const elsewhere = await prisma.canvas.create({ data: { tenantId: 'ten_other', termLabel: 'F26', status: 'active', width: 20, height: 20 } });
    const there = await quad.game.facts(elsewhere.id, stranger, { shieldMs: 0 });
    expect(there?.events).toEqual([]);
    expect(await prisma.quadEvent.findMany({ select: { tenantId: true, canvasId: true } })).toEqual([{ tenantId: TENANT_ID, canvasId }]);
    // A rush pixel is written under its own university and canvas, like any other.
    expect(await prisma.pixelEvent.count({ where: { tenantId: 'ten_other' } })).toBe(0);
  });
});

// ---- Another university ----------------------------------------------------------------------

describe('another university', () => {
  it('cannot be played by a student of another university: no placement, power-up or shield lands here', async () => {
    const ana = await holding('ana', 'shield');
    const events = await prisma.pixelEvent.count({ where: { canvasId } });
    // Ana moves to another university: her session no longer belongs to this one.
    await outsider('stranger'); // makes sure the other university exists
    await prisma.membership.updateMany({ where: { tenantId: TENANT_ID, userId: ana.userId }, data: { tenantId: 'ten_other' } });
    for (const res of [await put(ana, 1, 1), await shield(ana, 4, 4), await secondWind(ana)]) {
      expect(res.status, res.raw).toBeGreaterThanOrEqual(400);
      expect(res.status, res.raw).toBeLessThan(500);
    }
    expect(await prisma.pixelEvent.count({ where: { canvasId } })).toBe(events);
    expect(await prisma.quadShield.count()).toBe(0);
  });
});

// ---- Admin controls ----------------------------------------------------------------------------

describe('admin controls', () => {
  const COMMANDS: ReadonlyArray<readonly ['POST' | 'PUT', string, unknown]> = [
    ['PUT', '/rules', { battery: { cap: 5 } }],
    ['POST', '/emergency', { on: true }],
    ['POST', '/events', { kind: 'frenzy' }],
    ['POST', '/events/anything/cancel', {}],
    ['PUT', '/season-end', { endsAt: new Date(Date.now() + HOUR).toISOString() }],
    ['POST', '/rally', { handle: 'ana', hours: 24 }],
  ];

  it('are closed to everyone but an admin, and a refused request changes nothing', async () => {
    const [ana, mod] = [await signIn(world, 'ana'), await signIn(world, 'marshal')];
    await promote(mod, 'moderator');
    for (const [who, status] of [[null, 401], [ana, 403], [mod, 403]] as const) {
      expect((await admin(who, 'GET', '')).status).toBe(status);
      for (const [method, path, payload] of COMMANDS) expect((await admin(who, method, path, payload)).status, `${method} ${path}`).toBe(status);
    }
    expect(await prisma.quadRules.count()).toBe(0);
    expect(await prisma.quadEvent.count()).toBe(0);
    expect(await prisma.gameBuff.count()).toBe(0);
    expect(await prisma.moderationAction.count()).toBe(0);
    expect((await state(ana)).rules).toEqual(rulesWith());
  });

  it('need an Idempotency-Key on every change', async () => {
    const root = await anAdmin();
    for (const [method, path, payload] of COMMANDS) {
      const res = await call<Failure>(world, root, method, `/api/v1/admin/quad${path}`, payload, { host: GAME_HOST });
      expect(res.status, `${method} ${path}`).toBe(422);
    }
    expect(await prisma.moderationAction.count()).toBe(0);
  });

  it('change rules within their bounds, at once, with an audit entry for each change', async () => {
    const [root, ana] = [await anAdmin(), await signIn(world, 'ana')];
    const changed = await admin(root, 'PUT', '/rules', { battery: { cap: 4 }, powerups: { burst: { enabled: false } } }, 'change-1');
    expect(changed.status).toBe(200);
    expect(changed.body.status).toBe('applied');
    expect(sent('GameRulesChanged')).toHaveLength(1);
    const now = await state(ana);
    expect(now.rules.battery.cap).toBe(4);
    expect(now.rules.powerups.burst.enabled).toBe(false);
    expect(now.me?.cap).toBe(4);

    // A second change is laid over the first, not in place of it.
    expect((await admin(root, 'PUT', '/rules', { rally: { refillFactor: 0.8 }, events: { supplyDrop: { durationSec: 120 } } })).status).toBe(200);
    const seen = (await admin<Overview>(root, 'GET', '')).body;
    expect(seen.rules).toMatchObject({ battery: { cap: 4 }, rally: { refillFactor: 0.8 }, events: { supplyDrop: { durationSec: 120 } } });
    expect(seen.defaults.battery.cap).toBe(3);
    expect(seen.bounds['battery.cap']).toEqual([1, 5]);

    const audit = await prisma.moderationAction.findMany({ where: { actionType: 'quad_rules' }, orderBy: { createdAt: 'asc' }, select: { actorUserId: true, reason: true, targetRef: true } });
    expect(audit).toHaveLength(2);
    expect(audit[0]).toEqual({ actorUserId: root.userId, reason: '{"battery":{"cap":4},"powerups":{"burst":{"enabled":false}}}', targetRef: `tenant:${TENANT_ID}` });

    // The same change again is a replay; the same key for another change is refused.
    expect((await admin(root, 'PUT', '/rules', { battery: { cap: 4 }, powerups: { burst: { enabled: false } } }, 'change-1')).body.status).toBe('replayed');
    expect((await admin(root, 'PUT', '/rules', { battery: { cap: 5 } }, 'change-1')).status).toBe(409);
    expect(await audits('quad_rules')).toBe(2);
  });

  it.each([
    ['more than five charges', { battery: { cap: 6 } }],
    ['a permanent shield', { powerups: { shield: { durationSec: 999_999 } } }],
    ['a shield over half the canvas', { powerups: { shield: { maxAreaPct: 50 } } }],
    ['a relock shorter than the shield', { powerups: { shield: { durationSec: 1800, relockSec: 600 } } }],
    ['a refill four times faster than allowed', { events: { powerHour: { refillFactor: 0.05 } } }],
    ['a Rally worth two charges', { rally: { capBonus: 2 } }],
    ['twenty director events a day', { director: { maxPerDay: 20 } }],
    ['a rule that does not exist', { tickets: { buyCharge: 5 } }],
    ['a body that is not an object', [1, 2]],
  ])('refuse %s and store nothing', async (_name, patch) => {
    const root = await anAdmin();
    const res = await admin(root, 'PUT', '/rules', patch);
    expect(res.status).toBe(422);
    expect(await prisma.quadRules.count()).toBe(0);
    expect(await audits('quad_rules')).toBe(0);
    expect((await state(null)).rules).toEqual(rulesWith());
  });

  it('refuse a change that only breaks a rule together with what is already stored', async () => {
    const root = await anAdmin();
    expect((await admin(root, 'PUT', '/rules', { powerups: { shield: { durationSec: 1700 } } })).status).toBe(200);
    // 1,200 s alone is fine against the default 600 s shield, but not against the stored 1,700 s one.
    const res = await admin(root, 'PUT', '/rules', { powerups: { shield: { relockSec: 1200 } } });
    expect(res.status).toBe(422);
    expect(await audits('quad_rules')).toBe(1);
    expect((await state(null)).rules.powerups.shield).toMatchObject({ durationSec: 1700, relockSec: 1800 });
  });

  it('switch each ability and each event type on and off', async () => {
    const root = await anAdmin();
    const ana = await holding('ana', 'second_wind');
    expect((await admin(root, 'PUT', '/rules', { powerups: { secondWind: { enabled: false } }, events: { frenzy: { enabled: false } } })).status).toBe(200);
    expect((await secondWind(ana)).body.error?.details).toEqual({ reason: 'no_powerup' });
    expect((await trigger(root, 'frenzy')).body.error?.details).toEqual({ reason: 'disabled' });
    expect((await trigger(root, 'supply_drop')).status).toBe(201);
    expect((await trigger(root, 'finale')).status).toBe(422); // the Finale follows the season's end; it is not started by hand
    expect((await trigger(root, 'meteor')).status).toBe(422);

    expect((await admin(root, 'PUT', '/rules', { powerups: { secondWind: { enabled: true } } })).status).toBe(200);
    expect((await secondWind(ana)).status).toBe(200); // it was never taken away, only unusable
  });

  it('the emergency switch turns every modifier off at once and falls back to the plain cooldown', async () => {
    await start({ rules: { events: { frenzy: { freeEverySec: 1 } } } });
    const [root, ben] = [await anAdmin(), await signIn(world, 'ben')];
    const ana = await holding('ana', 'burst'); // one charge left, a Burst in hand
    const cat = await holding('cat', 'shield');
    expect((await shield(cat, 10, 10)).status).toBe(200);
    expect((await trigger(root, 'frenzy')).status).toBe(201);
    expect((await put(ben, 10, 10)).status).toBe(409);

    const flipped = await admin(root, 'POST', '/emergency', { on: true });
    expect(flipped.status).toBe(200);
    expect(await audits('quad_emergency')).toBe(1);
    expect(sent('GameRulesChanged')).toHaveLength(1);

    const off = await state(ben);
    expect(off.rules.enabled).toBe(false);
    expect(off.rules.battery.cap).toBe(1);
    expect([off.events, off.shields]).toEqual([[], []]);
    expect(off.me).toMatchObject({ charges: 1, cap: 1 });
    // Ben had three banked: he gets one placement (on the cell the shield no longer closes), then waits.
    expect((await put(ben, 10, 10)).body.game).toMatchObject({ free: false, earned: [] });
    expect((await put(ben, 11, 10)).status).toBe(429);
    // Nothing held can be used, nothing is granted, and no event can be started.
    expect((await put(ana, 5, 5, { use: 'burst' })).body.error?.details).toEqual({ reason: 'no_powerup' });
    expect((await trigger(root, 'supply_drop')).body.error?.details).toEqual({ reason: 'disabled' });
    await tick();
    expect(await prisma.quadEvent.count({ where: { source: 'director' } })).toBe(0);
    expect(await prisma.quadDirectorDecision.count()).toBe(0);

    // Off again: the rules are back as they were stored, and what players held is still theirs.
    expect((await admin(root, 'POST', '/emergency', { on: false })).status).toBe(200);
    const back = await state(ana);
    expect(back.rules).toEqual(rulesWith({ events: { frenzy: { freeEverySec: 1 } } }));
    expect(back.me?.powerups).toEqual(['burst']);
    expect(back.shields).toHaveLength(1);
    expect((await admin(root, 'POST', '/emergency', { on: 'yes' })).status).toBe(422);
  });

  it('show what is running, the history with who took part, and the director\'s record', async () => {
    const [root, ana, ben] = [await anAdmin(), await signIn(world, 'ana'), await signIn(world, 'ben')];
    connected.players = 2;
    await put(ana, 0, 0);
    expect((await trigger(root, 'supply_drop')).status).toBe(201);
    await put(ana, 1, 0);
    await put(ana, 2, 0);
    await put(ben, 3, 0);
    await tick();

    const seen = (await admin<Overview>(root, 'GET', '')).body;
    expect(seen.canvasId).toBe(canvasId);
    expect(seen.connected).toBe(2);
    expect(seen.running).toMatchObject([{ kind: 'supply_drop', source: 'admin' }]);
    expect(seen.history).toMatchObject([{ event: { kind: 'supply_drop' }, cancelled: false, placements: 3, players: 2 }]);
    // The director looked, found an event running, and wrote down that it did nothing and why.
    expect(seen.decisions).toMatchObject([{ fired: null, reason: 'event_running', inputs: { players: 2, firedToday: 0 } }]);
  });

  it('the Rally helper gives a named player the extra charge, and is audited', async () => {
    const [root, ana] = [await anAdmin(), await signIn(world, 'ana')];
    expect((await admin(root, 'POST', '/rally', { handle: 'nobody', hours: 24 })).status).toBe(404);
    expect((await admin(root, 'POST', '/rally', { handle: 'ana', hours: 0 })).status).toBe(422);
    expect((await admin(root, 'POST', '/rally', { handle: 'ana', hours: 24 })).status).toBe(200);
    expect((await state(ana)).me).toMatchObject({ cap: 4, rally: true });
    expect(await audits('quad_rally')).toBe(1);

    // A key is one command for one target: the same key for another player is refused, not replayed.
    const ben = await signIn(world, 'ben');
    expect((await admin(root, 'POST', '/rally', { handle: 'ana', hours: 12 }, 'rally-once')).body.status).toBe('applied');
    expect((await admin(root, 'POST', '/rally', { handle: 'ana', hours: 12 }, 'rally-once')).body.status).toBe('replayed');
    expect((await admin(root, 'POST', '/rally', { handle: 'ben', hours: 12 }, 'rally-once')).status).toBe(409);
    expect((await state(ben)).me).toMatchObject({ rally: false });
  });
});

// ---- Rally -------------------------------------------------------------------------------------

describe('Rally', () => {
  const codeOf = async (p: Player): Promise<string> => (await prisma.user.findUniqueOrThrow({ where: { id: p.userId }, select: { referralCode: true } })).referralCode ?? '';
  const follow = (p: Player, ref: string) => call(world, p, 'GET', '/api/v1/account', undefined, { cookie: `${p.cookie}; ac_ref=${ref}` });

  it('three invited friends who play give the inviter a fourth charge and a faster refill', async () => {
    const ana = await signIn(world, 'ana');
    const code = await codeOf(ana);
    await put(ana, 0, 0);
    const before = await state(ana);
    expect(before.me).toMatchObject({ cap: 3, rally: false, charges: 2 });
    expect(lengths(before.me)).toEqual([COOLDOWN]);

    const friends = [await signIn(world, 'ben'), await signIn(world, 'cat'), await signIn(world, 'dan')];
    for (const [i, friend] of friends.entries()) {
      await follow(friend, `${code}.quad`);
      expect((await state(ana)).me?.cap, `before friend ${i + 1} plays`).toBe(3);
      expect((await put(friend, 5 + i, 5)).status).toBe(201);
    }
    // The row the invite path wrote is the one the battery reads: nothing here granted it by hand.
    expect(await prisma.gameBuff.findMany({ where: { userId: ana.userId }, select: { gameId: true, instanceId: true, kind: true, value: true } })).toEqual([{ gameId: 'quad', instanceId: canvasId, kind: 'rally', value: 1 }]);
    const after = await state(ana);
    // The fourth charge is there at once; the one already on its way back keeps its deadline.
    expect(after.me).toMatchObject({ cap: 4, rally: true, charges: 3, refills: before.me?.refills });
    // A charge spent from now on comes back a tenth sooner.
    await put(ana, 1, 0);
    expect(lengths((await state(ana)).me)).toEqual([COOLDOWN * 0.9, COOLDOWN]);
    expect((await state(friends[0] ?? null)).me).toMatchObject({ cap: 3, rally: false });
    // Tickets bought none of it: the inviter's goal reward is the platform's, and no ledger entry is a charge.
    expect(await prisma.ledgerEntry.count({ where: { userId: ana.userId, delta: { lt: 0 } } })).toBe(0);
  });

  it('is worth exactly what the rules say, and nothing when switched off', async () => {
    const [root, ana] = [await anAdmin(), await signIn(world, 'ana')];
    await admin(root, 'POST', '/rally', { handle: 'ana', hours: 24 });
    expect((await state(ana)).me?.cap).toBe(4);
    expect((await admin(root, 'PUT', '/rules', { rally: { enabled: false } })).status).toBe(200);
    expect((await state(ana)).me).toMatchObject({ cap: 3, rally: false });
  });

  it('ends when the buff expires', async () => {
    const ana = await signIn(world, 'ana');
    await prisma.gameBuff.create({ data: { userId: ana.userId, gameId: 'quad', instanceId: canvasId, kind: 'rally', value: 1, sourceKey: 'test:expired', startsAt: new Date(Date.now() - 2 * HOUR), expiresAt: new Date(Date.now() - HOUR) } });
    await prisma.gameBuff.create({ data: { userId: ana.userId, gameId: 'quad', instanceId: 'another-canvas', kind: 'rally', value: 1, sourceKey: 'test:elsewhere', expiresAt: new Date(Date.now() + HOUR) } });
    expect((await state(ana)).me).toMatchObject({ cap: 3, rally: false });
  });
});

// ---- The director ------------------------------------------------------------------------------

describe('the game director', () => {
  it('fires at most once when two nodes tick in the same minute', async () => {
    const ana = await signIn(world, 'ana');
    const other = await makeWorld({ cooldownMs: COOLDOWN, gameplay: { defaults: rulesWith(), random: () => 0.2, players: () => 1 } });
    try {
      dice.value = 0.2;
      // Nobody has placed in the last hour and a player is connected: the canvas is as quiet as it gets.
      await Promise.all([tick(), tick(other), tick(), tick(other)]);
      const events = await prisma.quadEvent.findMany({ where: { source: 'director' }, select: { kind: true, notBefore: true, startsAt: true } });
      expect(events).toHaveLength(1);
      expect(events[0]?.kind).toBe('frenzy');
      // The next one may not start before the gap (90 min) plus this event's own share of the jitter.
      const gap = (events[0]?.notBefore?.getTime() ?? 0) - (events[0]?.startsAt.getTime() ?? 0);
      expect(gap).toBe((90 + 0.2 * 30) * MINUTE);
      expect(await prisma.quadDirectorDecision.count({ where: { fired: 'frenzy' } })).toBe(1);
      expect([...sent('GameEventAnnounced'), ...other.published.filter((m) => (m as { type?: string }).type === 'GameEventAnnounced')]).toHaveLength(1);

      // Later ticks, from either node, start nothing more: an event is running, and then the gap holds.
      await Promise.all([tick(), tick(other)]);
      expect(await prisma.quadEvent.count()).toBe(1);
      expect((await state(ana)).events).toMatchObject([{ kind: 'frenzy', source: 'director' }]);
      // Every stored minute is one row: the same minute is never decided twice.
      const minutes = await prisma.quadDirectorDecision.findMany({ select: { minute: true } });
      expect(new Set(minutes.map((m) => m.minute.getTime())).size).toBe(minutes.length);
    } finally {
      await other.app.close();
    }
  });

  it('starts nothing when no player is connected', async () => {
    connected.players = 0;
    await tick();
    await tick();
    expect(await prisma.quadEvent.count()).toBe(0);
    const stored = await prisma.quadDirectorDecision.findMany({ select: { fired: true, reason: true } });
    // In the first half of a minute a node with nobody connected holds back and stores nothing.
    expect(stored.every((d) => d.fired === null && d.reason === 'no_player')).toBe(true);
  });

  it('starts nothing when switched off, and cannot be triggered by a player', async () => {
    const root = await anAdmin();
    expect((await admin(root, 'PUT', '/rules', { director: { enabled: false } })).status).toBe(200);
    await tick();
    expect(await prisma.quadEvent.count()).toBe(0);
    expect(await prisma.quadDirectorDecision.count()).toBe(0);
    // There is no route by which anyone but an admin starts an event.
    const ana = await signIn(world, 'ana');
    expect((await call(world, ana, 'POST', '/api/v1/canvas/current/events', { kind: 'frenzy' }, onGame('k'))).status).toBe(404);
  });

  it('answers a busy canvas with a Land Rush in the emptiest zone', async () => {
    await start({ cooldownMs: 0 });
    const ana = await signIn(world, 'ana');
    // Sixty minutes with nothing, then a burst of placements in the last ten: far above the hour's average.
    // The director counts whole minutes that are over, so the placements are written as a few minutes old.
    for (let i = 0; i < 6; i++) await put(ana, i, 0);
    await prisma.$executeRawUnsafe('ALTER TABLE "pixel_events" DISABLE TRIGGER USER');
    try {
      await prisma.$executeRawUnsafe(`UPDATE pixel_events SET created_at = now() - interval '3 minutes' WHERE type = 'PixelPlaced'`);
    } finally {
      await prisma.$executeRawUnsafe('ALTER TABLE "pixel_events" ENABLE TRIGGER USER');
    }
    await tick();
    const [event] = await prisma.quadEvent.findMany({ where: { source: 'director' } });
    expect(event).toMatchObject({ kind: 'land_rush', zoneW: 8, zoneH: 8 });
    expect([event?.zoneX, event?.zoneY]).not.toEqual([0, 0]); // the one zone with paint in it is never the emptiest
    expect(await prisma.quadDirectorDecision.findFirst({ where: { fired: 'land_rush' }, select: { reason: true } })).toEqual({ reason: 'busy' });
  });
});

// ---- Texts -------------------------------------------------------------------------------------

describe('texts', () => {
  const VERSION = contracts.TEXT_DISCLOSURE.version;
  let phones = 0;
  /** A player with a verified number (from the reserved 555-01xx range) who turned game and event texts on. */
  async function reachable(name: string): Promise<Player> {
    const player = await signIn(world, name);
    const phone = `+1201555${String(100 + ++phones).padStart(4, '0')}`;
    expect((await call(world, player, 'POST', '/api/v1/account/phone', { phone })).status).toBe(200);
    const code = /code: (\d{6})/.exec(world.sms.sent.at(-1)?.body ?? '')?.[1] ?? '';
    expect((await call(world, player, 'POST', '/api/v1/account/phone/verify', { code })).status).toBe(200);
    expect((await call(world, player, 'PUT', '/api/v1/notifications/preferences', { texts: { game: true, event: true, social: false, release: false }, consent: true, disclosure: VERSION })).status).toBe(200);
    return player;
  }
  const texts = (kind: string) => prisma.textMessage.findMany({ where: { kind }, select: { userId: true, status: true, reason: true, body: true, category: true }, orderBy: { createdAt: 'asc' } });
  /** The player leaves: an hour passes on the clock the text service reads, and the confirmations so far are forgotten. */
  const away = (): void => {
    world.clock.now += HOUR;
    world.sms.sent.length = 0;
  };

  it('tells a player who is away that their battery is full, once per fill', async () => {
    await start({ cooldownMs: 500, at: TEXT_HOURS });
    const ana = await reachable('ana');
    await put(ana, 0, 0);
    await tick();
    expect(await texts('battery_full')).toEqual([]); // still refilling
    away();
    await sleep(600);
    await tick();
    await tick();
    expect(await texts('battery_full')).toEqual([{ userId: ana.userId, status: 'queued', reason: null, body: 'Your Quad battery is full. 3 pixels are waiting.', category: 'game' }]);
    expect(await world.texts.tick()).toMatchObject({ sent: 1 });
    expect(world.sms.sent[0]?.body).toContain('Your Quad battery is full. 3 pixels are waiting.');

    // A second node asking about the same fill is refused by the dedupe key, not by anyone's memory.
    const other = await makeWorld({ cooldownMs: 500, at: TEXT_HOURS, gameplay: { defaults: rulesWith(), players: () => 1 } });
    try {
      await tick(other);
    } finally {
      await other.app.close();
    }
    expect((await texts('battery_full')).filter((t) => t.status === 'queued')).toEqual([]);
    expect(await world.texts.tick()).toMatchObject({ sent: 0 });
    expect(world.sms.sent).toHaveLength(1);
  });

  it('does not text a player who is in the game, or one who never asked for game texts', async () => {
    await start({ cooldownMs: 500, at: TEXT_HOURS });
    const [ana, ben] = [await reachable('ana'), await signIn(world, 'ben')];
    await put(ana, 0, 0);
    await put(ben, 1, 0);
    await sleep(600);
    await tick();
    const asked = await texts('battery_full');
    expect(asked.filter((t) => t.status === 'queued')).toEqual([]);
    expect(await world.texts.tick()).toMatchObject({ sent: 0 });
  });

  it('announces the Finale to players of this canvas who asked for event texts', async () => {
    await start({ at: TEXT_HOURS });
    const [root, ana, ben] = [await anAdmin(), await reachable('ana'), await reachable('ben')];
    await put(ana, 0, 0); // ben never placed here: this canvas is not his game yet
    away();
    // The season ends in 65 minutes, so the Finale starts in five.
    expect((await admin(root, 'PUT', '/season-end', { endsAt: new Date(Date.now() + 65 * MINUTE).toISOString() })).status).toBe(200);
    await tick();
    await tick();
    expect(await texts('event_starting')).toEqual([{ userId: ana.userId, status: 'queued', reason: null, body: 'Finale hits Quad in 5 min. Last hour. Charges refill faster.', category: 'event' }]);
    expect(ben.userId).not.toBe(ana.userId);
  });

  it('texts about an admin event marked major, and about no other', async () => {
    await start({ at: TEXT_HOURS });
    const [root, ana] = [await anAdmin(), await reachable('ana')];
    await put(ana, 0, 0);
    away();
    expect((await trigger(root, 'supply_drop')).status).toBe(201);
    await tick();
    expect(await texts('event_starting')).toEqual([]);
    const supply = await prisma.quadEvent.findFirstOrThrow();
    await admin(root, 'POST', `/events/${supply.id}/cancel`, {});

    expect((await trigger(root, 'frenzy', { major: true })).body.event?.major).toBe(true);
    await tick();
    expect(await texts('event_starting')).toMatchObject([{ userId: ana.userId, status: 'queued', body: 'Frenzy hits Quad in 1 min. Free pixels for everyone.' }]);
    // Its link opens the board the event runs on.
    expect((await prisma.textMessage.findFirstOrThrow({ where: { kind: 'event_starting' }, select: { path: true } })).path).toBe('/canvas');
  });

  it('never texts about an event the director started', async () => {
    await start({ at: TEXT_HOURS });
    const ana = await reachable('ana');
    await put(ana, 0, 0);
    await prisma.$executeRawUnsafe('ALTER TABLE "pixel_events" DISABLE TRIGGER USER');
    try {
      await prisma.$executeRawUnsafe(`UPDATE pixel_events SET created_at = now() - interval '2 hours'`);
    } finally {
      await prisma.$executeRawUnsafe('ALTER TABLE "pixel_events" ENABLE TRIGGER USER');
    }
    away();
    await tick();
    await tick();
    expect(await prisma.quadEvent.count({ where: { source: 'director' } })).toBe(1);
    expect(await texts('event_starting')).toEqual([]);
  });
});
