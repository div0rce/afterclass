// apps/api — application factory. buildApp wires plugins + routes but does NOT listen, so it is
// reusable for tests (app.inject) and the composition root (index.ts).
import { createServer } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Socket } from 'node:net';
import Fastify from 'fastify';
import websocketPlugin from '@fastify/websocket';
import cookiePlugin from '@fastify/cookie';
import type { FastifyInstance, FastifyServerOptions } from 'fastify';
import { gameplay, platform as contracts, type party } from '@quad/core';
import { SubscriptionRegistry } from '@quad/realtime';
import errorsPlugin from './plugins/errors.js';
import securityHeadersPlugin from './plugins/security-headers.js';
import accessLogPlugin from './plugins/access-log.js';
import { makeMetricsPlugin } from './plugins/metrics.js';
import { MetricsRegistry } from './metrics/registry.js';
import type { UCompute } from './services/ucompute.js';
import type { BusSource } from '@quad/config/transit';
import type { Fetch as BusFetch } from './platform/buses/source.js';
import { fixedWeather, type WeatherSource } from './platform/weather.js';
import tenantPlugin from './plugins/tenant.js';
import tenantCorsPlugin from './plugins/tenant-cors.js';
import { resolveAccount } from './auth/principal.js';
import { makeIdentityPlugin, type IdentityResolver } from './plugins/identity.js';
import { makeHealthRoutes, type ReadinessCheck } from './routes/health.js';
import { makePixelRoutes } from './routes/pixels.js';
import { makeGameAdminRoutes, makeGameRoutes } from './routes/game.js';
import { rulesLoader } from './services/game-facts.js';
import { createGame, type Game } from './services/gameplay.js';
import { makeWsRoutes } from './routes/ws.js';
import { makeArcadeRoutes } from './routes/arcade.js';
import { makeLiveRoutes } from './routes/live.js';
import { makeSessionRoutes } from './routes/session.js';
import { makeModerationRoutes } from './routes/moderation.js';
import { makeAdminRoutes } from './routes/admin.js';
import { makeReportRoutes } from './routes/reports.js';
import { makeArchiveRoutes } from './routes/archives.js';
import { InMemoryRateLimiter, type RateLimiter } from './rate-limit/rate-limiter.js';
import { isRateLimit, makeRateLimit } from './rate-limit/prehandler.js';
import { toRole } from './auth/roles.js';
import type { PlacementDeps } from './services/placement.js';
import type { SessionStore } from './auth/session-store.js';
import type { AuthService } from './auth/auth-service.js';
import { makeAuthRoutes } from './routes/auth.js';
import { clearSessionCookies } from './auth/cookies.js';
import csrfPlugin from './plugins/csrf.js';
import type { PlatformRepository } from '@quad/db';
import { DEV_PLATFORM_HOST } from '@quad/config';
import { NullMailTransport, type MailTransport } from './auth/mail.js';
import type { Payments, Platform } from './platform/platform.js';
import { DEFAULT_REWARDS, type RewardsConfig } from './platform/rewards.js';
import { makeAccountRoutes, sweepDeletedAccounts } from './platform/account.js';
import { makeSocialRoutes } from './platform/social.js';
import { closeGuildWeeks, makeGuildRoutes } from './platform/guilds.js';
import { makePairingRoutes, runPairingSweep } from './platform/pairing.js';
import { makeStaffRoutes } from './platform/staff.js';
import { makeSidecarRoutes } from './platform/sidecar.js';
import { makeGrowthRoutes } from './platform/growth.js';
import { makeBarRoutes } from './platform/bar.js';
import { makeSchoolRoutes } from './platform/schools.js';
import { makeProfileRoutes } from './platform/profile.js';
import { makeAchievementRoutes } from './platform/achievements.js';
import { makeScoreRoutes } from './platform/scores.js';
import { makeEconomyRoutes } from './platform/economy.js';
import { makeStreakRoutes } from './platform/streaks.js';
import { makeEventRoutes, runEvents } from './platform/events.js';
import { createRps, makeRpsRoutes } from './platform/rps.js';
import { createParty, makePartyRoutes } from './platform/party.js';
import { createDaily, makeDailyRoutes } from './platform/daily.js';
import { createClubs, makeClubRoutes } from './platform/clubs.js';
import { createHouses, makeHouseRoutes } from './platform/house.js';
import { createBlackout, makeBlackoutRoutes } from './platform/blackout.js';
import { createDuels, makeDuelRoutes } from './platform/duel.js';
import { makeRunRoutes, sweepRuns } from './platform/runs.js';
import { makeAdultArcadeRoutes } from './platform/adults.js';
import { createCampusBracket, makeCampusBracketRoutes } from './platform/campus-bracket.js';
import { createGround, makeGroundRoutes } from './platform/ground.js';
import { createValentine, makeValentineRoutes } from './platform/valentine.js';
import { makeDropsRoutes } from './platform/drops.js';
import { makeRoomRoutes, sweepRooms } from './platform/room.js';
import { createSittings, makeSittingsRoutes, sittingSignalOf, type Sittings } from './platform/sittings.js';
import { makeBrainRoutes } from './platform/brain.js';
import { createJudgePass, makeJudgeRoutes } from './platform/judge.js';
import { makeBoardRoutes } from './platform/board.js';
import { createMoneyPass, makeMoneyRoutes } from './platform/money.js';
import { makeFeedRoutes } from './platform/feed.js';
import { makeFeedMixRoutes, sweepFeed } from './platform/feed-mix.js';
import { makeFeedNoteRoutes, makeTimelapseRoutes } from './platform/feed-stored.js';
import { makeFeedSponsorRoutes, sweepSponsorShows } from './platform/feed-sponsor.js';
import { makeQuickRoutes, sweepQuick } from './platform/quick.js';
import { createMoments } from './platform/moments-feed.js';
import { MOMENT_GAMES } from './platform/moments-games.js';
import { makeWrappedRoutes } from './platform/wrapped.js';
import { runReleaseAlerts } from './platform/releases.js';
import { createWinbackPass } from './platform/winback.js';
import { makeRivalRoutes, runRivals } from './platform/rivals.js';
import { makeInviteRoutes } from './platform/invites.js';
import { makeAmbassadorRoutes } from './platform/ambassadors.js';
import { makeSponsorRoutes, purgeCoupons } from './platform/sponsors.js';
import { createProofPass, makeProofRoutes } from './platform/proof.js';
import { makeFloorRoutes } from './platform/floor.js';
import { makeSlotRoutes } from './platform/slots.js';
import { makeSponsorPlanRoutes } from './platform/sponsor-plans.js';
import { readRegisters, type Registers } from './platform/registers.js';
import { makeOnboardingRoutes } from './platform/onboarding.js';
import { makeNameFirst } from './platform/name-first.js';
import { makePlusRoutes, makePlusWebhookRoutes, runPlusSweep } from './platform/plus.js';
import { makeStoreRoutes } from './platform/store.js';
import { recordPlay } from './platform/play.js';
import { makeWorkshopRoutes } from './platform/workshop.js';
import { makeMarketRoutes } from './platform/market.js';
import { makeMoneyGateRoutes } from './platform/money-gates.js';
import { makeTurnRoutes } from './platform/turns.js';
import { makeNextRoutes, sweepDecisions } from './platform/next.js';
import { makeWarRoutes } from './platform/war.js';
import { DEFAULT_TEXTS_CONFIG } from './platform/texts/rules.js';
import { makeTextRoutes, makeTextWebhookRoutes } from './platform/texts/routes.js';
import { createTexts, type Texts } from './platform/texts/service.js';
import { createBuses, makeBusRoutes } from './platform/buses/routes.js';
import { createPassingSweep, makePassingRoutes } from './platform/passing.js';
import { createHouseholdSweep, makeHouseholdRoutes } from './platform/household.js';
import { makePushRoutes } from './platform/push/routes.js';
import { createPush } from './platform/push/service.js';
import type { PushTransport } from './platform/push/transport.js';

export interface BuildAppOptions {
  readonly logger?: FastifyServerOptions['logger'];
  /** Placement dependencies (repository + cooldown policy). When provided, the pixel routes are
   *  registered. Wired from the DB driver adapter at the composition root, or injected in tests. */
  readonly placement?: PlacementDeps;
  /**
   * Quad's arcade rules: the battery, power-ups, events and the director (docs/GAMEPLAY.md). Left
   * out, placement is the plain cooldown and nothing else, exactly as with the emergency switch off.
   */
  readonly gameplay?: {
    /** The rules before any tenant override. Default: `gameplay.DEFAULT_RULES`. */
    readonly defaults?: gameplay.Rules;
    /** Signed-in players connected to a canvas. Default: this node's WebSocket subscriptions. */
    readonly players?: (canvasId: string) => number;
    /** The dice for power-up grants and the director, uniform in [0, 1). Default: the server's. */
    readonly random?: () => number;
  };
  /** Auth wiring. When provided (with placement), the session cookie resolves `request.principal`;
   *  otherwise `principal` stays null (pre-auth posture). The verification front-door (magic link)
   *  that issues sessions is a follow-on; this is the validation + placement-gating half. */
  readonly auth?: {
    readonly sessionStore: SessionStore;
    /** The verification front-door service. When present, the /auth endpoints are registered. */
    readonly service?: AuthService;
    readonly sessionTtlSeconds?: number;
    readonly cookieSecure?: boolean;
    /** Enables load-test sign-in off production (docs/TESTING.md "Synthetic accounts"). At least 32 characters. */
    readonly syntheticSecret?: string;
  };
  /** The Afterclass platform layer (accounts, tickets, social). Needs `placement` and `auth`. */
  readonly platform?: {
    readonly repo: PlatformRepository;
    readonly rewards?: RewardsConfig;
    readonly now?: () => Date;
    /** Mail for flows other than sign-in (school requests). Default: nothing is delivered. */
    readonly mail?: MailTransport;
    /** Origin of the platform site, for links in that mail. */
    readonly siteUrl?: string;
    /** Keys the hashes of school-request addresses. Without it those requests are refused. */
    readonly hashSecret?: string;
    /** This is a private test site (platform/test-site.ts). Left out everywhere else. */
    readonly testSite?: true;
    /** Text messages. Left out, texts are "not configured": nothing is sent and nothing is queued. */
    readonly texts?: Texts;
    /** Push to an installed app. Left out, push is "not available": nothing is asked, stored or sent. */
    readonly pushTransport?: PushTransport;
    /** Afterclass+ through Stripe. Left out, subscriptions are "not open": every money route answers 503. */
    readonly payments?: Payments;
    /** Shops' own registers. Left out, none can be connected; totals can still be typed in. */
    readonly registers?: Registers;
    /** The local UCompute sidecar. Left out, names are checked by the rules alone (docs/UCOMPUTE.md). */
    readonly ucompute?: UCompute;
    /** Absent: always clear. */
    readonly weather?: WeatherSource;
    /** Where the buses come from and how they are asked. Left out, CAMPUS_BUSES and the real feed. */
    readonly buses?: { readonly source: (tenantId: string) => BusSource | null; readonly fetch?: BusFetch };
    /** The games party rooms can play. Left out, the shipped ones (@quad/core `party.GAMES`); a test passes its own. */
    readonly partyGames?: party.GameTable;
  };
  /** Abuse-protection limiter (default in-memory; inject a Redis-backed one in production). */
  readonly rateLimiter?: RateLimiter;
  /** Placement request budget (abuse protection — well above the cooldown-allowed human rate). */
  readonly placementRateLimit?: { readonly limit: number; readonly windowSec: number };
  /** Verify-endpoint budget per IP (anti-spam on magic-link request / anti-brute-force on confirm). */
  readonly authRateLimit?: { readonly limit: number; readonly windowSec: number };
  /** Budget of every write that names none of its own (default `DEFAULT_WRITE_BUDGET`). */
  readonly writeRateLimit?: { readonly limit: number; readonly windowSec: number };
  /** Report-filing budget per member (anti-spam). */
  readonly reportRateLimit?: { readonly limit: number; readonly windowSec: number };
  /**
   * Trust `X-Forwarded-*` so `request.ip` resolves the real client behind a proxy/load balancer
   * (production topology, DEPLOYMENT.md). Required for correct per-IP rate limiting of anonymous
   * traffic — otherwise every client shares the proxy socket IP. Default false (direct connections).
   * Set to a trusted proxy IP/CIDR rather than `true` when not solely behind the LB.
   */
  readonly trustProxy?: boolean | string;
  /** Max request body size in bytes (defense-in-depth — every endpoint takes tiny JSON). Default 16 KiB. */
  readonly bodyLimitBytes?: number;
  /** Request-metrics registry (default a fresh one). Inject to read counters in tests. */
  readonly metrics?: MetricsRegistry;
  /** Dependency checks for `/readyz` (DB, Redis, …) — built at the composition root. */
  readonly readinessChecks?: readonly ReadinessCheck[];
}


const READ_METHODS: ReadonlySet<string> = new Set(['GET', 'HEAD', 'OPTIONS']);

/** The budget of a write that names none of its own: per account, or per address when signed out. */
export const DEFAULT_WRITE_BUDGET = { limit: 120, windowSec: 60 } as const;

/**
 * Writes that run with no budget at all. Load-test sign-in: one runner signs in hundreds of accounts
 * from one address, it is refused on every production host, and its 32+ character secret keeps
 * everyone else out (routes/auth.ts).
 */
export const UNBUDGETED_WRITES: ReadonlySet<string> = new Set(['/api/v1/auth/synthetic']);

/** How long a sign-in lasts unless configured otherwise. Absolute: it is not extended by use. */
export const DEFAULT_SESSION_TTL_SECONDS = 30 * 24 * 60 * 60;

/** Build a configured (but not-yet-listening) Fastify instance. */
export async function buildApp(opts: BuildAppOptions = {}): Promise<FastifyInstance> {
  const app = Fastify({
    logger: opts.logger ?? false,
    // Our access-log hook is the single, DC-safe access log (route template, no raw URL/query). Turn
    // off Fastify's built-in req/res logging so it doesn't duplicate or log the raw URL+query string.
    disableRequestLogging: true,
    // Behind the production LB, resolve the real client IP from X-Forwarded-For so per-IP rate
    // limiting of anonymous traffic doesn't lump every client under the proxy socket IP.
    trustProxy: opts.trustProxy ?? false,
    // Every endpoint takes a tiny JSON body; cap it well below Fastify's 1 MiB default so an
    // oversized payload is rejected (413) before it's buffered (memory-exhaustion defense).
    bodyLimit: opts.bodyLimitBytes ?? 16 * 1024,
  });

  // Resolve principals from sessions only when both a session store and the repository (for the
  // membership check) are present.
  let resolver: IdentityResolver | undefined;
  if (opts.auth && opts.placement) {
    const repo = opts.placement.repo;
    resolver = {
      store: opts.auth.sessionStore,
      memberships: {
        findActiveMembership: async (tenantId, userId) => {
          const membership = await repo.findActiveMembership(tenantId, userId);
          if (!membership) return null;
          const role = toRole(membership.role);
          return role ? { role } : null; // unknown/corrupt role → fail-closed
        },
      },
    };
  }

  // One abuse-protection limiter shared across endpoints (distinct buckets keep their budgets
  // independent). Default in-memory single-node; a Redis-backed one is injected in production.
  const limiter = opts.rateLimiter ?? new InMemoryRateLimiter();
  const authBudget = opts.authRateLimit ?? { limit: 10, windowSec: 60 };
  const reportBudget = opts.reportRateLimit ?? { limit: 20, windowSec: 60 };
  const authRateLimit = makeRateLimit(limiter, { ...authBudget, bucket: 'auth' });
  const reportRateLimit = makeRateLimit(limiter, { ...reportBudget, bucket: 'report' });

  const metrics = opts.metrics ?? new MetricsRegistry();

  // No write goes without a budget. A route that changes something and names no budget of its own gets
  // the shared one here, when it is registered, so a new route cannot forget (docs/SECURITY.md §15a).
  const writeBudget = opts.writeRateLimit ?? DEFAULT_WRITE_BUDGET;
  const writeRateLimit = makeRateLimit(limiter, { ...writeBudget, bucket: 'write' });
  app.addHook('onRoute', (route) => {
    const methods = Array.isArray(route.method) ? route.method : [route.method];
    if (methods.every((method) => READ_METHODS.has(method))) return;
    const own = route.preHandler === undefined ? [] : Array.isArray(route.preHandler) ? route.preHandler : [route.preHandler];
    if (own.some(isRateLimit) || UNBUDGETED_WRITES.has(route.url)) return;
    route.preHandler = [writeRateLimit, ...own];
  });

  // @fastify/websocket installs a preClose hook. Register it before any child plugins so Fastify
  // does not propagate that same hook into every existing child context and close one WSS repeatedly.
  if (opts.placement) {
    await app.register(websocketPlugin, { options: { maxPayload: 1_048_576 } });
  }

  await app.register(securityHeadersPlugin);
  await app.register(accessLogPlugin);
  await app.register(makeMetricsPlugin(metrics));
  await app.register(errorsPlugin);
  await app.register(cookiePlugin);
  await app.register(tenantPlugin);
  await app.register(tenantCorsPlugin);
  await app.register(csrfPlugin);
  const sessionTtlSeconds = opts.auth?.sessionTtlSeconds ?? DEFAULT_SESSION_TTL_SECONDS;
  const cookieSecure = opts.auth?.cookieSecure ?? true;
  await app.register(makeIdentityPlugin(resolver, { secure: cookieSecure, maxAgeSeconds: sessionTtlSeconds }));
  await app.register(makeHealthRoutes(opts.readinessChecks ?? []));
  await app.register(makeArcadeRoutes());

  let platform: Platform | undefined;
  let sittings: Sittings | undefined;
  // Quad's game service is built after the platform routes; the platform reads charges through it once it exists.
  let quadGame: Game | undefined;
  if (opts.platform && opts.placement && opts.auth) {
    const now = opts.platform.now ?? (() => new Date());
    const warn = (message: string, err?: unknown): void => app.log.warn({ err }, message);
    const texts = opts.platform.texts ?? createTexts({ repo: opts.platform.repo, config: DEFAULT_TEXTS_CONFIG, now, warn });
    platform = {
      repo: opts.platform.repo,
      quad: opts.placement.repo,
      rewards: opts.platform.rewards ?? DEFAULT_REWARDS,
      now,
      warn,
      limit: (bucket, limit, windowSec, by) => makeRateLimit(limiter, { bucket, limit, windowSec, ...(by ? { by } : {}) }),
      texts,
      push: createPush({ repo: opts.platform.repo, now, warn, ...(opts.platform.pushTransport ? { transport: opts.platform.pushTransport } : {}) }),
      mail: opts.platform.mail ?? new NullMailTransport(),
      siteUrl: opts.platform.siteUrl ?? `http://${DEV_PLATFORM_HOST}`,
      ...(opts.platform.hashSecret ? { hashSecret: opts.platform.hashSecret } : {}),
      ...(opts.platform.testSite ? { testSite: opts.platform.testSite } : {}),
      ...(opts.platform.payments ? { payments: opts.platform.payments } : {}),
      ...(opts.platform.registers ? { registers: opts.platform.registers } : {}),
      ...(opts.platform.ucompute ? { ucompute: opts.platform.ucompute } : {}),
      weather: opts.platform.weather ?? fixedWeather('clear'),
      quadCharges: async (tenantId, userId) => (quadGame ? ((await quadGame.state(tenantId, userId))?.me?.charges ?? null) : null),
    };
    const ucompute = opts.platform.ucompute;
    if (ucompute) metrics.addSection(() => ucompute.metrics());
    // "Is this player here right now" is what keeps a reminder from reaching someone mid-game.
    app.addHook('onRequest', async (request) => {
      if (request.account) texts.seen(request.account.userId);
    });
    // An account plays under a name its player picked, or not at all (platform/name-first.ts).
    app.addHook('preHandler', makeNameFirst(opts.platform.repo.accounts));
    // Sittings (ADR-0032): read off each finished request, after the answer has gone, held in memory.
    const held = createSittings({ repo: opts.platform.repo, now, warn });
    sittings = held;
    app.addHook('onResponse', async (request, reply) => {
      if (!request.account) return;
      const signal = sittingSignalOf(request, reply);
      if (signal) held.signal(request.account, signal);
    });
    app.addHook('onClose', () => held.drain());
  }

  if (opts.auth?.service) {
    const accounts = platform?.repo.accounts;
    await app.register(
      makeAuthRoutes(opts.auth.service, opts.auth.sessionStore, {
        sessionTtlSeconds,
        cookieSecure,
        rateLimit: authRateLimit,
        // A short secret is no secret: the endpoint stays off rather than guessable.
        ...(opts.auth.syntheticSecret && opts.auth.syntheticSecret.length >= 32 ? { syntheticSecret: opts.auth.syntheticSecret } : {}),
        // No session anywhere means no push anywhere: a phone left signed out shows nobody's score.
        ...(platform ? { onSignOutEverywhere: (userId: string) => platform.push.signedOut(userId) } : {}),
        ...(accounts ? { isOnboarded: async (userId: string) => (await accounts.get(userId))?.onboarded ?? false } : {}),
      }),
    );
  }

  if (platform) {
    // First: its hook reads the invite cookie ahead of every route registered after it, games included.
    await app.register(makeInviteRoutes(platform));
    await app.register(makeAmbassadorRoutes(platform));
    await app.register(makeSponsorRoutes(platform));
    await app.register(makeSponsorPlanRoutes(platform, { cookieSecure }));
    await app.register(makeOnboardingRoutes(platform));
    const sessionStore = opts.auth?.sessionStore;
    await app.register(makeAccountRoutes(platform, sessionStore ? { endAll: (userId) => sessionStore.revokeAllForUser(userId), clearCookies: clearSessionCookies } : undefined));
    await app.register(makeSocialRoutes(platform));
    const clubs = createClubs(platform);
    await app.register(makeGuildRoutes(platform, clubs));
    await app.register(makePairingRoutes(platform));
    await app.register(makeStaffRoutes(platform));
    await app.register(makeMoneyGateRoutes(platform));
    await app.register(makeSidecarRoutes(platform));
    await app.register(makeGrowthRoutes(platform, { cookieSecure }));
    await app.register(makeBarRoutes(platform));
    await app.register(makeSchoolRoutes(platform));
    await app.register(makeProfileRoutes(platform));
    await app.register(makeAchievementRoutes(platform));
    await app.register(makeScoreRoutes(platform));
    await app.register(makeEconomyRoutes(platform));
    await app.register(makeStreakRoutes(platform));
    await app.register(makeEventRoutes(platform));
    // RPS (docs/RPS.md): behind its game registry entry; the listener sweeps its deadlines each second.
    const rpsGame = createRps(platform);
    app.decorate('runRps', rpsGame.sweep);
    await app.register(makeRpsRoutes(platform, rpsGame));
    // Party rooms (docs/PARTY.md): behind their registry entry; the listener settles game deadlines each second and closes idle rooms each minute.
    const partyRooms = createParty(platform, opts.platform?.partyGames);
    app.decorate('runParty', partyRooms.sweep);
    app.decorate('runPartyTidy', partyRooms.tidy);
    await app.register(makePartyRoutes(platform, partyRooms));
    // The daily game (docs/DAILY.md): behind its game registry entry; the listener settles ended days each minute.
    const dailyGame = createDaily(platform);
    app.decorate('runDaily', dailyGame.sweep);
    await app.register(makeDailyRoutes(platform, dailyGame));
    // Head-to-head games (docs/DUELS.md): each behind its game registry entry. Live matches tick inside the
    // route plugin; the listener deletes old finished matches each hour.
    await app.register(makeAdultArcadeRoutes(platform));
    await app.register(makeRunRoutes(platform, (who, game) => {
      if (contracts.isViewSurface(game)) sittings?.signal(who, { kind: 'did', surface: game, did: 'run.play' });
    }));
    const duels = createDuels(platform, (who, game) => {
      if (contracts.isViewSurface(game)) sittings?.signal(who, { kind: 'did', surface: game, did: 'duel.play' });
    });
    app.decorate('runDuels', duels.sweep);
    await app.register(makeDuelRoutes(platform, duels, async (sessionId) => (resolver ? resolveAccount(resolver.store, resolver.memberships, sessionId) : null)));
    // Common Ground (docs/GROUND.md): behind its game registry entry; the listener deletes old finished runs each hour.
    const groundGame = createGround(platform);
    app.decorate('runGround', groundGame.sweep);
    await app.register(makeGroundRoutes(platform, groundGame));
    // The campus bracket (docs/BRACKET.md): behind its game registry entry; the listener closes ended rounds each minute.
    const campusBracket = createCampusBracket(platform);
    app.decorate('runBracket', campusBracket.sweep);
    await app.register(makeCampusBracketRoutes(platform, campusBracket));
    // Valentine (docs/VALENTINE.md): behind its game registry entry; the listener pairs a campus once its matches are due and deletes an ended season, each minute.
    const valentineGame = createValentine(platform);
    app.decorate('runValentine', valentineGame.sweep);
    await app.register(makeValentineRoutes(platform, valentineGame));
    // Blackout (docs/BLACKOUT.md), the launch week's event: off until an operator enables it.
    await app.register(makeBlackoutRoutes(platform, createBlackout(platform)));
    // Not on the List (docs/HOUSE.md), clubs, what's on, the hall race and the top played row (docs/CLUBS.md): each off until an operator enables it.
    const houses = createHouses(platform);
    await app.register(makeHouseRoutes(platform, houses));
    await app.register(makeClubRoutes(platform, clubs));
    await app.register(makeDropsRoutes(platform));
    await app.register(makeRoomRoutes(platform));
    if (sittings) await app.register(makeSittingsRoutes(platform, sittings));
    await app.register(makeMoneyRoutes(platform));
    await app.register(makeBoardRoutes(platform));
    await app.register(makeJudgeRoutes(platform));
    const moments = createMoments(platform, MOMENT_GAMES);
    await app.register(makeBrainRoutes(platform));
    await app.register(makeFeedRoutes(platform, dailyGame, moments));
    await app.register(makeFeedMixRoutes(platform, moments));
    await app.register(moments.routes);
    await app.register(makeFeedNoteRoutes(platform));
    await app.register(makeTimelapseRoutes(platform));
    await app.register(makeFeedSponsorRoutes(platform));
    await app.register(makeProofRoutes(platform));
    await app.register(makeFloorRoutes(platform));
    await app.register(makeSlotRoutes(platform));
    await app.register(makeQuickRoutes(platform));
    await app.register(makePassingRoutes(platform));
    const sweepPassing = createPassingSweep(platform);
    // The Rides tab's buses (docs/BUSES.md): off unless CAMPUS_BUSES says where they come from. The listener looks at them every ten seconds.
    const buses = createBuses(platform, opts.platform?.buses?.source, opts.platform?.buses?.fetch);
    app.decorate('runBuses', buses.tick);
    app.addHook('onClose', () => buses.store());
    await app.register(makeBusRoutes(platform, buses));
    // The household (docs/HOUSEHOLD.md): off until an operator enables it; photos are deleted after a week either way.
    await app.register(makeHouseholdRoutes(platform));
    const sweepHousehold = createHouseholdSweep(platform);
    await app.register(makeWrappedRoutes(platform));
    await app.register(makeNextRoutes(platform));
    await app.register(makeTurnRoutes(platform));
    await app.register(makeWarRoutes(platform));
    // The listener's timer takes the timed steps through this: event steps (bracket draws, start
    // notices), then closing ended guild weeks, then deleting expired shop deals, then closing
    // homepage-card decisions past their 24-hour window (ADR-0021).
    const events = platform;
    const postMoney = createMoneyPass(events);
    const writeProof = createProofPass(events);
    const readExperiments = createJudgePass(events);
    app.decorate('runEvents', async () => {
      await runEvents(events);
      await closeGuildWeeks(events);
      await purgeCoupons(events);
      await sweepDecisions(events);
      await sweepFeed(events);
      await sweepSponsorShows(events);
      await sweepQuick(events);
      await sweepRuns(events);
      await moments.sweep();
      await sweepRooms(events);
      await sweepDeletedAccounts(events);
      await sweepPassing();
      await buses.sweep();
      await sweepHousehold();
      await houses.sweep();
      await clubs.sweep();
      await sittings?.sweep();
      await postMoney();
      await writeProof();
      // Last: it reads what the steps above closed and posted.
      await readExperiments();
    });
    // Rival pushes and the weekly campus email: their own timer, so a long mail pass never holds up events.
    app.decorate('runRivals', () => runRivals(events));
    // A ban cancels the banned player's Afterclass+ with Stripe, retried until Stripe confirms; and
    // store purchases whose checkout hold ended are settled with Stripe.
    app.decorate('runPlusSweep', () => runPlusSweep(events));
    // What shops' registers sold with their Afterclass discount (docs/SPONSORS.md §19).
    app.decorate('runRegisters', () => readRegisters(events));
    // Places in the duo queue that lapsed and pairs past their keep, for players who never come back.
    app.decorate('runPairingSweep', () => runPairingSweep(events));
    // One alert per player per new game, to those who asked (docs/NOTIFICATIONS.md §13).
    app.decorate('runReleaseAlerts', () => runReleaseAlerts(events));
    // One message when a membership is ending or a checkout was left (docs/NOTIFICATIONS.md §15).
    app.decorate('runWinback', createWinbackPass(events));
    await app.register(makeRivalRoutes(platform));
    await app.register(makeWorkshopRoutes(platform));
    await app.register(makeMarketRoutes(platform));
    await app.register(makeTextRoutes(platform));
    await app.register(makePushRoutes(platform));
    await app.register(makeTextWebhookRoutes(platform));
    await app.register(makePlusRoutes(platform));
    await app.register(makePlusWebhookRoutes(platform));
    await app.register(makeStoreRoutes(platform));
  }

  if (opts.auth && opts.placement) {
    await app.register(makeModerationRoutes(opts.placement.repo, opts.auth.sessionStore, opts.placement.bus));
    await app.register(makeAdminRoutes(opts.placement.repo, opts.auth.sessionStore, opts.placement.bus));
    await app.register(makeReportRoutes(opts.placement.repo, reportRateLimit));
  }

  if (opts.placement) {
    // Abuse protection on writes (RATE_LIMITED) — distinct from the in-transaction placement cooldown.
    const placeBudget = opts.placementRateLimit ?? { limit: 240, windowSec: 60 };
    const placementRateLimit = makeRateLimit(limiter, { ...placeBudget, bucket: 'place' });
    // Quad reports each accepted placement to the platform: one point for the player's day.
    const live = platform;
    const registry = new SubscriptionRegistry();
    const defaults = opts.gameplay?.defaults ?? gameplay.DEFAULT_RULES;
    const rules = opts.gameplay ? rulesLoader(opts.placement.repo.game, defaults, (message) => app.log.warn(message)) : undefined;
    const judged: PlacementDeps = { warn: (message, err) => app.log.warn({ err }, message), ...opts.placement, ...(rules ? { rules } : {}), ...(opts.gameplay?.random ? { random: opts.gameplay.random } : {}) };
    const placement: PlacementDeps = live
      ? { ...judged, onPlaced: (p) => recordPlay(live, { tenantId: p.tenantId, userId: p.userId, gameId: 'quad', instanceId: p.canvasId, key: `quad:${p.canvasId}:${p.seq}`, score: 1, at: p.at }) }
      : judged;
    const batch = opts.placement.batch;
    if (batch) {
      metrics.addSection(() => batch.metrics());
      // Placements already queued are written and answered before the process lets go of the database.
      app.addHook('onClose', () => batch.close());
    }
    await app.register(makePixelRoutes(placement, placementRateLimit));
    const game = createGame({
      placement,
      rules: rules ?? (() => Promise.resolve(gameplay.PLAIN_RULES)),
      defaults,
      players: opts.gameplay?.players ?? ((canvasId) => registry.playerCount(canvasId)),
      ...(live ? { texts: live.texts } : {}),
      warn: (message, err) => app.log.warn({ err }, message),
    });
    quadGame = game;
    // The listener runs `quad.tick()` on a timer; tests call it directly.
    app.decorate('quad', game);
    await app.register(makeGameRoutes(game, placementRateLimit));
    if (opts.gameplay && opts.auth) await app.register(makeGameAdminRoutes(game));
    const players = platform?.repo.accounts;
    const setupOf = async (userId: string) => {
      const row = await players?.get(userId);
      return { onboarded: row?.onboarded ?? false, ageLine: row?.ageLine ?? false };
    };
    await app.register(makeSessionRoutes(opts.placement.repo, players ? setupOf : undefined));
    await app.register(makeArchiveRoutes(opts.placement.repo));
    const unsubscribeBus = opts.placement.bus.subscribe((m) => registry.broadcast(m.tenantId, m.canvasId, m.message));
    app.addHook('onClose', async () => {
      unsubscribeBus();
    });
    await app.register(makeWsRoutes(registry, opts.placement.repo));
    if (live) {
      const accounts = live.repo.accounts;
      await app.register(makeLiveRoutes({ quadUsers: (tenantId) => registry.signedInUsers(tenantId), countReal: (ids) => accounts.countReal(ids), now: () => live.now().getTime() }));
    }
  }

  return app;
}

let runtimeAppPromise: Promise<FastifyInstance> | undefined;

function describeError(err: unknown): string {
  if (err instanceof Error) return err.stack ?? err.message;
  return String(err);
}

function logRuntimeAdapterError(err: unknown): void {
  process.stderr.write(`[api] Vercel runtime adapter failed: ${describeError(err)}\n`);
}

async function getRuntimeApp(): Promise<FastifyInstance> {
  runtimeAppPromise ??= import('./runtime.js').then(async ({ createRuntimeApp }) => {
    const { app } = await createRuntimeApp({ logger: true });
    await app.ready();
    return app;
  });
  return runtimeAppPromise;
}

function failHttpRequest(response: ServerResponse): void {
  if (response.writableEnded) return;
  if (!response.headersSent) {
    response.statusCode = 500;
    response.setHeader('content-type', 'text/plain; charset=utf-8');
  }
  response.end('Internal Server Error');
}

const vercelServer = createServer((request: IncomingMessage, response: ServerResponse) => {
  void getRuntimeApp()
    .then((app) => {
      app.server.emit('request', request, response);
    })
    .catch((err: unknown) => {
      logRuntimeAdapterError(err);
      failHttpRequest(response);
    });
});

vercelServer.on('upgrade', (request: IncomingMessage, socket: Socket, head: Buffer) => {
  void getRuntimeApp()
    .then((app) => {
      app.server.emit('upgrade', request, socket, head);
    })
    .catch((err: unknown) => {
      logRuntimeAdapterError(err);
      socket.destroy();
    });
});

// Vercel's Fastify detector selects src/app.ts and requires a default export that is a request
// handler or Node server. Keep this server lazy so importing buildApp in tests has no DB/Redis side
// effects; the normal container/CLI entrypoint remains src/index.ts.
export default vercelServer;
