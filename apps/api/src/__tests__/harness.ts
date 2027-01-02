// apps/api — shared setup for the platform integration tests: a real Postgres (the local/CI test
// database), the real app, and synthetic accounts. Nothing here ever points at production.
import { currentPolicies, type PolicyName } from '../platform/policies.js';
import type { FastifyInstance } from 'fastify';
import { listTenants } from '@quad/config';
import { createPlacementRepository, createPlatformRepository, createPrismaClient, type PlatformRepository } from '@quad/db';
import { InMemoryRealtimeBus } from '@quad/realtime';
import { buildApp, type BuildAppOptions } from '../app.js';
import { AuthService } from '../auth/auth-service.js';
import { InMemorySessionStore } from '../auth/session-store.js';
import { InMemoryVerificationStore } from '../auth/verification-store.js';
import type { MailMessage } from '../auth/mail.js';
import { inviteSignIn } from '../platform/invites.js';
import { mergeRewards } from '../platform/rewards.js';
import type { Payments } from '../platform/platform.js';
import type { Registers } from '../platform/registers.js';
import { DEFAULT_TEXTS_CONFIG, type TextsConfig } from '../platform/texts/rules.js';
import { createTexts, type Texts } from '../platform/texts/service.js';
import type { TextSendError, TextTransport } from '../platform/texts/transport.js';
import type { CooldownConfig } from '../services/cooldown.js';
import type { PlacementDeps } from '../services/placement.js';
import type { RateCounter } from '../services/rate-counter.js';
import type { UCompute } from '../services/ucompute.js';
import { batched } from './batch-env.js';
import type { PushTransport } from '../platform/push/transport.js';
import { DATABASE_URL } from './test-database.js';

export const prisma = createPrismaClient({ connectionString: DATABASE_URL });
export const quad = createPlacementRepository(prisma);
export const platformRepo: PlatformRepository = createPlatformRepository(prisma);

export const PLATFORM_HOST = 'afterclass.localhost';
/** Quad at Rutgers: a game subdomain of the platform that is also the university's host. */
export const GAME_HOST = 'quad.afterclass.localhost';
export const TENANT_ID = 'ten_rutgers';
/** Each configured campus's clock, as the Quad recount takes it. */
export const ZONES: ReadonlyMap<string, string> = new Map(listTenants().map((t) => [t.id as string, t.timeZone ?? 'UTC']));

/** Point the tenant registry at the game host for the duration of a test file. */
export function useGameHost(): void {
  process.env['QUAD_TENANT_HOSTS'] = `rutgers=${GAME_HOST}`;
}

/**
 * Empty every table. What a test left behind may still be writing as the next one starts (a phone that hung up
 * as its room closed), and Postgres then makes one of the two give up. When it is this one, it goes again.
 */
export async function reset(): Promise<void> {
  for (let tries = 1; ; tries += 1) {
    try {
      return await empty();
    } catch (err) {
      if (tries === 5 || !String(err).includes('40P01')) throw err;
    }
  }
}

async function empty(): Promise<void> {
  await prisma.$executeRawUnsafe('ALTER TABLE "pixel_events" DISABLE TRIGGER USER');
  await prisma.$executeRawUnsafe('ALTER TABLE "moderation_actions" DISABLE TRIGGER USER');
  await prisma.$executeRawUnsafe('ALTER TABLE "moderation_suggestions" DISABLE TRIGGER USER');
  await prisma.$executeRawUnsafe('ALTER TABLE "experiment_reads" DISABLE TRIGGER USER');
  await prisma.$executeRawUnsafe('ALTER TABLE "experiment_runs" DISABLE TRIGGER USER');
  try {
    // Every platform table hangs off User or Tenant, so CASCADE clears them all. Schools, the text stop list, the growth counters, the rival pass markers, sponsors, handled Stripe events and early store reversals stand alone.
    await prisma.$executeRawUnsafe('TRUNCATE TABLE "pixels","pixel_events","Canvas","Membership","User","Tenant","schools","text_stops","text_webhook_events","daily_counters","rival_runs","sponsors","stripe_events","catalogue_reversals" CASCADE');
    // The judge's plans and reads stand alone and refuse every delete but this one. So do the operator's costs.
    await prisma.$executeRawUnsafe('TRUNCATE TABLE "experiment_reads","experiment_runs","shop_costs"');
    // Money gates stand alone too: back to what the M6 migration seeds, so every test starts with the live surfaces open.
    await prisma.$executeRawUnsafe('DELETE FROM "money_gates"');
    await prisma.$executeRawUnsafe(`INSERT INTO "money_gates" ("surface", "state", "evidence_kind", "reason", "approved_at") SELECT s, 'approved', 'pre-gate launch', 'live before M6', now() FROM unnest(ARRAY['plus', 'store', 'market', 'sponsors']) AS s`);
  } finally {
    await prisma.$executeRawUnsafe('ALTER TABLE "pixel_events" ENABLE TRIGGER USER');
    await prisma.$executeRawUnsafe('ALTER TABLE "moderation_actions" ENABLE TRIGGER USER');
    await prisma.$executeRawUnsafe('ALTER TABLE "moderation_suggestions" ENABLE TRIGGER USER');
    await prisma.$executeRawUnsafe('ALTER TABLE "experiment_reads" ENABLE TRIGGER USER');
    await prisma.$executeRawUnsafe('ALTER TABLE "experiment_runs" ENABLE TRIGGER USER');
  }
}

/** The university and an open canvas. Returns the canvas id. */
export async function seedWorld(): Promise<string> {
  await prisma.tenant.create({ data: { id: TENANT_ID, slug: 'rutgers', publicTitle: 'Rutgers', status: 'active' } });
  const canvas = await prisma.canvas.create({ data: { tenantId: TENANT_ID, termLabel: 'F26', status: 'active', width: 20, height: 20 } });
  return canvas.id;
}

export class CaptureMail {
  readonly sent: Array<{ email: string; token: string; code?: string }> = [];
  /** Everything that is not a sign-in link. */
  readonly messages: MailMessage[] = [];
  /** Set to make general sends fail, as a mail provider outage would. */
  failing = false;
  sendVerificationLink(email: string, token: string, code?: string): Promise<void> {
    this.sent.push({ email, token, ...(code ? { code } : {}) });
    return Promise.resolve();
  }
  send(message: MailMessage): Promise<void> {
    if (this.failing) return Promise.reject(new Error(`provider refused ${message.to}`));
    this.messages.push(message);
    return Promise.resolve();
  }
}

/** Stands in for the text provider: keeps what would have been sent, and fails on demand. Nothing leaves the process. */
export class CaptureTexts implements TextTransport {
  readonly sent: Array<{ to: string; body: string; providerId: string }> = [];
  /** The next sends throw these, in order. */
  readonly failures: TextSendError[] = [];
  /** Every send waits this long first (to hold a row lock open in a concurrency test). */
  delayMs = 0;
  #count = 0;
  async send(message: { readonly to: string; readonly body: string }): Promise<{ readonly providerId: string }> {
    if (this.delayMs > 0) await new Promise((resolve) => setTimeout(resolve, this.delayMs));
    const failure = this.failures.shift();
    if (failure) throw failure;
    const providerId = `msg_${++this.#count}`;
    this.sent.push({ ...message, providerId });
    return { providerId };
  }
}

export interface World {
  readonly app: FastifyInstance;
  readonly mail: CaptureMail;
  readonly sessions: InMemorySessionStore;
  /** Move the clock the app and the session store read. */
  readonly clock: { now: number };
  readonly sms: CaptureTexts;
  readonly texts: Texts;
  /** Every warning the text service raised, as it would be logged (message and error together). */
  readonly warnings: string[];
  /** Everything the app published for WebSocket subscribers, in order. */
  readonly published: unknown[];
}

export const SITE_URL = `http://${PLATFORM_HOST}`;

/** The id of one of this server's policy versions, stored first (docs/SENTINEL.md §2), for rows a test writes itself. */
export async function policyId(name: PolicyName): Promise<string> {
  const rows = currentPolicies();
  await platformRepo.sentinel.ensure(rows, new Date());
  return rows.find((r) => r.name === name)?.id as string;
}

/** The key a test world signs its mailed links with. Not a secret: it exists only here. */
export const HASH_SECRET = 'test-only-key-for-hashing-school-request-addresses';

/** `logs`, when given, receives every line the app logs. `hashSecret: null` runs the app without one. */
/**
 * `cooldownMs`, `dynamicCooldown` and `gameplay` are Quad's: left out, the canvas has no cooldown and no arcade rules.
 * `batch` picks the placement path (group commit or not); left out, `QUAD_PLACE_BATCH` does.
 * With `dynamicCooldown` the load is the count of placements in the minute before `clock.now`, so moving the clock on empties it.
 */
export async function makeWorld(over: { rewards?: unknown; sessionTtlSeconds?: number; texts?: Partial<TextsConfig> | 'not_configured'; at?: string; logs?: string[]; hashSecret?: null; testSite?: true; cooldownMs?: number; dynamicCooldown?: CooldownConfig; rateCounter?: RateCounter; placementRateLimit?: { limit: number; windowSec: number }; gameplay?: NonNullable<BuildAppOptions['gameplay']>; syntheticSecret?: string; payments?: Payments; registers?: Registers; ucompute?: UCompute; pushTransport?: PushTransport; partyGames?: NonNullable<NonNullable<BuildAppOptions['platform']>['partyGames']>; buses?: NonNullable<NonNullable<BuildAppOptions['platform']>['buses']>; batch?: (deps: PlacementDeps) => PlacementDeps } = {}): Promise<World> {
  const clock = { now: over.at ? Date.parse(over.at) : Date.now() };
  const sms = new CaptureTexts();
  const warnings: string[] = [];
  const texts = createTexts({
    repo: platformRepo,
    // Nobody is held out unless a test asks, so what a test sends is what it sees.
    config: { ...DEFAULT_TEXTS_CONFIG, holdoutPercent: 0, ...(over.texts === 'not_configured' ? {} : over.texts) },
    ...(over.texts === 'not_configured' ? {} : { transport: sms }),
    now: () => new Date(clock.now),
    warn: (message, err) => void warnings.push(`${message} ${err instanceof Error ? `${err.name}: ${err.message}` : ''}`),
  });
  const sessions = new InMemorySessionStore(() => clock.now);
  const mail = new CaptureMail();
  const service = new AuthService({
    verifications: new InMemoryVerificationStore(() => clock.now),
    mail,
    repo: quad,
    sessions,
    verificationTtlSeconds: 900,
    sessionTtlSeconds: over.sessionTtlSeconds ?? 3600,
    onSignIn: inviteSignIn({ repo: platformRepo, quad, now: () => new Date(clock.now) }),
  });
  const logs = over.logs;
  const bus = new InMemoryRealtimeBus();
  const published: unknown[] = [];
  bus.subscribe((m) => void published.push(m.message));
  const app = await buildApp({
    // A test that reads the log gets every line the app would write.
    ...(logs ? { logger: { level: 'debug', stream: { write: (line: string) => void logs.push(line) } } } : {}),
    placement: (over.batch ?? batched)({ repo: quad, cooldownMs: over.cooldownMs ?? 0, now: () => new Date(clock.now), bus, ...(over.dynamicCooldown ? { dynamicCooldown: over.dynamicCooldown } : {}), ...(over.rateCounter ? { rateCounter: over.rateCounter } : {}) }),
    ...(over.placementRateLimit ? { placementRateLimit: over.placementRateLimit } : {}),
    ...(over.gameplay ? { gameplay: over.gameplay } : {}),
    auth: { sessionStore: sessions, service, cookieSecure: false, sessionTtlSeconds: over.sessionTtlSeconds ?? 3600, ...(over.syntheticSecret ? { syntheticSecret: over.syntheticSecret } : {}) },
    platform: {
      repo: platformRepo,
      rewards: mergeRewards(over.rewards ?? {}),
      now: () => new Date(clock.now),
      texts,
      mail,
      siteUrl: SITE_URL,
      ...(over.hashSecret === null ? {} : { hashSecret: HASH_SECRET }),
      ...(over.testSite ? { testSite: over.testSite } : {}),
      ...(over.payments ? { payments: over.payments } : {}),
      ...(over.registers ? { registers: over.registers } : {}),
      ...(over.ucompute ? { ucompute: over.ucompute } : {}),
      ...(over.pushTransport ? { pushTransport: over.pushTransport } : {}),
      ...(over.buses ? { buses: over.buses } : {}),
      ...(over.partyGames ? { partyGames: over.partyGames } : {}),
    },
    authRateLimit: { limit: 10_000, windowSec: 60 },
  });
  return { app, mail, sessions, clock, sms, texts, warnings, published };
}

export interface Player {
  readonly cookie: string;
  readonly userId: string;
  readonly handle: string;
  readonly email: string;
  /** What the confirm call returned. */
  readonly confirm: { created: boolean; onboarded: boolean; next: string | null };
}

let counter = 0;

/**
 * Sign a synthetic student in through the real magic-link flow and give them a username. With
 * `unnamed`, they keep the name the account was created with, as someone who quit first run does.
 */
export async function signIn(world: World, name: string, opts: { host?: string; next?: string; ref?: string; email?: string; unnamed?: boolean } = {}): Promise<Player> {
  const host = opts.host ?? PLATFORM_HOST;
  const email = opts.email ?? `${name.toLowerCase()}${++counter}@rutgers.edu`;
  const requested = await world.app.inject({
    method: 'POST',
    url: '/api/v1/auth/verify/request',
    headers: { host, 'content-type': 'application/json' },
    payload: { email, ...(opts.next ? { next: opts.next } : {}), ...(opts.ref ? { ref: opts.ref } : {}) },
  });
  if (requested.statusCode !== 202) throw new Error(`verify/request failed: ${requested.statusCode} ${requested.body}`);
  const token = world.mail.sent.at(-1)?.token ?? '';
  const confirmed = await world.app.inject({
    method: 'POST',
    url: '/api/v1/auth/verify/confirm',
    headers: { host, 'content-type': 'application/json' },
    payload: { token },
  });
  if (confirmed.statusCode !== 200) throw new Error(`verify/confirm failed: ${confirmed.statusCode} ${confirmed.body}`);
  const value = confirmed.cookies.find((c) => c.name === 'ac_session')?.value ?? '';
  const cookie = `ac_session=${value}`;
  const user = await prisma.user.findUniqueOrThrow({ where: { email }, select: { id: true, publicHandle: true } });
  if (opts.unnamed) return { cookie, userId: user.id, handle: user.publicHandle ?? '', email, confirm: confirmed.json() };
  const renamed = await world.app.inject({
    method: 'PATCH',
    url: '/api/v1/account',
    headers: { host, 'content-type': 'application/json', cookie },
    payload: { handle: name },
  });
  if (renamed.statusCode !== 200) throw new Error(`rename failed: ${renamed.statusCode} ${renamed.body}`);
  return { cookie, userId: user.id, handle: name, email, confirm: confirmed.json() };
}

type Method = 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';

/** One request as a player. Returns the status and the parsed JSON body. */
export async function call<T = Record<string, unknown>>(
  world: World,
  player: Player | null,
  method: Method,
  url: string,
  payload?: unknown,
  headers: Record<string, string> = {},
): Promise<{ status: number; body: T; raw: string; setCookie: readonly string[] }> {
  const res = await world.app.inject({
    method,
    url,
    headers: {
      host: PLATFORM_HOST,
      ...(payload !== undefined ? { 'content-type': 'application/json' } : {}),
      ...(player ? { cookie: player.cookie } : {}),
      ...headers,
    },
    ...(payload !== undefined ? { payload: payload as object } : {}),
  });
  let parsed: unknown = {};
  try {
    parsed = res.body ? JSON.parse(res.body) : {};
  } catch {
    parsed = {};
  }
  const raw = res.headers['set-cookie'];
  return { status: res.statusCode, body: parsed as T, raw: res.body, setCookie: raw === undefined ? [] : Array.isArray(raw) ? raw : [raw] };
}

/** Place one pixel as a player on the game host; returns the HTTP status. */
export async function place(world: World, player: Player, x: number, y: number, color = 3): Promise<number> {
  const res = await call(world, player, 'POST', '/api/v1/canvas/current/pixels', { at: { x, y }, color }, {
    host: GAME_HOST,
    'idempotency-key': `p-${player.userId}-${x}-${y}-${color}-${++counter}`,
  });
  return res.status;
}

let grants = 0;

/** Hand a player tickets through the real ledger. */
export async function give(player: Player, tickets: number): Promise<void> {
  await platformRepo.economy.apply({ userId: player.userId, delta: tickets, kind: 'test.grant', idempotencyKey: `test:${++grants}` });
}

/** Make two players friends through the real request and accept calls. */
export async function befriend(world: World, a: Player, b: Player): Promise<void> {
  const asked = await call(world, a, 'POST', '/api/v1/friends/requests', { handle: b.handle });
  if (asked.status !== 201) throw new Error(`friend request failed: ${asked.status} ${asked.raw}`);
  const accepted = await call(world, b, 'POST', `/api/v1/friends/requests/${a.handle}/accept`);
  if (accepted.status !== 200) throw new Error(`friend accept failed: ${accepted.status} ${accepted.raw}`);
}

/** Give a player a staff role at their university. */
export async function promote(player: Player, role: 'moderator' | 'admin' | 'operator'): Promise<void> {
  await prisma.membership.updateMany({ where: { tenantId: TENANT_ID, userId: player.userId }, data: { role } });
}

/** A student of some other university, written straight to the database, for isolation tests. */
export async function outsider(handle: string): Promise<string> {
  await prisma.tenant.upsert({ where: { id: 'ten_other' }, create: { id: 'ten_other', slug: 'other', publicTitle: 'Other U', status: 'active' }, update: {} });
  const user = await prisma.user.create({ data: { email: `${handle}@other.example`, status: 'active', publicHandle: handle, handleKey: handle.toLowerCase() } });
  await prisma.membership.create({ data: { tenantId: 'ten_other', userId: user.id, role: 'participant', status: 'active' } });
  return user.id;
}
