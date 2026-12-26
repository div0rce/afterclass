// apps/api — runtime composition shared by the normal listener (src/index.ts) and the Vercel
// server export (src/app.ts). This is the only place production dependencies are assembled.
import { createECDH } from 'node:crypto';
import type { FastifyInstance, FastifyServerOptions } from 'fastify';
import { Redis } from 'ioredis';
import { cooldown } from '@quad/core';
import { placementBatchConfig } from '@quad/config';
import { createPlacementRepository, createPlatformRepository, createPrismaClient, type PlatformRepository } from '@quad/db';
import { InMemoryRealtimeBus, RedisRealtimeBus, type RealtimeBus } from '@quad/realtime';
import { AuthService } from './auth/auth-service.js';
import { LogMailTransport, NullMailTransport, OnlyToMailTransport, onlyToSetting, ResendMailTransport, type MailTransport } from './auth/mail.js';
import { InMemorySessionStore, RedisSessionStore, type SessionStore } from './auth/session-store.js';
import { InMemoryVerificationStore, RedisVerificationStore } from './auth/verification-store.js';
import { buildApp, DEFAULT_SESSION_TTL_SECONDS } from './app.js';
import { isTestSite } from './platform/test-site.js';
import { CATALOG } from './platform/catalog.js';
import { inviteSignIn } from './platform/invites.js';
import { loadRewards } from './platform/rewards.js';
import { DEFAULT_TEXTS_CONFIG, loadTextsConfig } from './platform/texts/rules.js';
import { createTexts, type Texts } from './platform/texts/service.js';
import { LogTextTransport, TelnyxTransport, type TextTransport } from './platform/texts/transport.js';
import { createLogPushTransport, createVapidTransport, type PushTransport } from './platform/push/transport.js';
import { StripeRest } from './platform/stripe.js';
import type { Payments } from './platform/platform.js';
import { RedisRateLimiter } from './rate-limit/rate-limiter.js';
import type { ReadinessCheck } from './routes/health.js';
import { clampCooldownMs } from './services/cooldown.js';
import { placementBatcher, type PlacementDeps } from './services/placement.js';
import { RedisRateCounter, type RateCounter } from './services/rate-counter.js';
import { weatherFromEnv } from './platform/weather.js';
import { ucomputeFromEnv } from './services/ucompute.js';
import { redactingLogger } from './security/redact.js';
import { keyringFromEnv, type Keyring } from './security/secrets.js';
import { isSquareEnvironment, SquareRest } from './platform/square.js';
import type { Registers } from './platform/registers.js';

const VERIFICATION_TTL_SECONDS = 15 * 60;
// How long a sign-in lasts (absolute, not extended by use). One session covers every game.
const rawSessionTtl = Number(process.env['AFTERCLASS_SESSION_TTL_SECONDS']);
const SESSION_TTL_SECONDS =
  Number.isInteger(rawSessionTtl) && rawSessionTtl >= 300 && rawSessionTtl <= 366 * 24 * 60 * 60 ? rawSessionTtl : DEFAULT_SESSION_TTL_SECONDS;
// Sign-in links open on the platform root, which sets the cookie for every game subdomain.
// WEB_BASE_URL stays the fallback for a deployment with no platform host.
const platformHostEnv = process.env['AFTERCLASS_PLATFORM_HOST']?.trim();
const SIGN_IN_BASE_URL = process.env['AFTERCLASS_SIGNIN_BASE_URL'] ?? (platformHostEnv ? `https://${platformHostEnv}` : process.env['WEB_BASE_URL']);
// Keys the hashes that let one university address be counted once for a school request. Set it
// once and keep it: under a new key, addresses that were already counted could be counted again.
// Outside production a fixed value stands in; in production a missing key turns those requests off.
const rawHashSecret = process.env['AFTERCLASS_HASH_SECRET']?.trim();
const HASH_SECRET =
  rawHashSecret && rawHashSecret.length >= 32 ? rawHashSecret : process.env['NODE_ENV'] === 'production' ? undefined : 'afterclass-local-development-only';
// Local HTTP dev must not emit a Secure cookie or the browser will ignore the sign-in session.
// Production stays Secure-by-default; QUAD_COOKIE_INSECURE remains an explicit escape hatch.
const COOKIE_SECURE = process.env['QUAD_COOKIE_INSECURE'] === '1' ? false : process.env['NODE_ENV'] === 'production';
const DATABASE_URL = process.env['DATABASE_URL'];
const REDIS_URL = process.env['REDIS_URL'];
// Behind the LB, trust forwarded headers so per-IP rate limiting sees the real client. Pass the edge's
// IP/CIDR list (preferred). A literal `true` trusts the ENTIRE X-Forwarded-For chain (spoofable unless
// the api is reachable only through the edge). Fastify no longer accepts a bare hop COUNT (unsafe when
// the origin is reachable directly), so a number, like unset/empty, fails closed → trust nothing.
const rawTrustProxy = process.env['TRUST_PROXY']?.trim();
const TRUST_PROXY: boolean | string =
  rawTrustProxy === 'true' ? true : rawTrustProxy && !/^\d+$/.test(rawTrustProxy) ? rawTrustProxy : false;
// Fail-closed: an unset/empty/non-numeric/negative override falls back to the default cooldown
// (never to 0 by accident). An explicit non-negative number is honoured.
const MIN_COOLDOWN_MS = cooldown.COOLDOWN_MIN_MINUTES * 60_000;
const MAX_COOLDOWN_MS = cooldown.COOLDOWN_MAX_MINUTES * 60_000;
const rawCooldown = process.env['QUAD_COOLDOWN_MS'];
const parsedCooldown = rawCooldown !== undefined && rawCooldown.trim() !== '' ? Number(rawCooldown) : Number.NaN;
const requestedCooldown = Number.isFinite(parsedCooldown) && parsedCooldown >= 0 ? parsedCooldown : MIN_COOLDOWN_MS;
// P-AC-3: the enforced cooldown must ALWAYS be within 5–20 min — clamp any configured value into range.
const COOLDOWN_MS = clampCooldownMs(requestedCooldown, MIN_COOLDOWN_MS, MAX_COOLDOWN_MS);
// Load-based cooldown (opt-in): the value grows with the recent canvas-wide placement rate, bounded
// by COOLDOWN.md's 5–20 min. Saturation rate (placements/min at which it hits the ceiling) is tunable.
const DYNAMIC_COOLDOWN = process.env['QUAD_DYNAMIC_COOLDOWN'] === '1';
// The arcade rules (battery, power-ups, events, director) run unless a deployment says `off`. Off is
// the plain cooldown with no game routes for admins: the switch for when the rules table itself is
// in doubt. Day to day, an admin's emergency switch does the same from the admin screen.
const ARCADE = process.env['QUAD_ARCADE'] !== 'off';
const rawSaturation = Number(process.env['QUAD_COOLDOWN_SATURATION_RPM']);
const COOLDOWN_SATURATION_RPM = Number.isFinite(rawSaturation) && rawSaturation > 0 ? rawSaturation : 120;

export type RuntimeCleanup = () => Promise<void>;

export interface RuntimeApp {
  readonly app: FastifyInstance;
  readonly cleanups: readonly RuntimeCleanup[];
  /**
   * One pass of the text dispatcher, skipped when another API process is in the middle of one.
   * Absent when no text provider is configured. The listener (index.ts) calls it on a timer.
   */
  readonly dispatchTexts?: () => Promise<void>;
  /** One pass of Quad's game tick (the director, zones, texts). The listener calls it on a timer. */
  readonly tickGame?: () => Promise<void>;
}

export interface RuntimeAppOptions {
  readonly logger?: FastifyServerOptions['logger'];
}

interface MailRuntimeConfig {
  readonly logToken: boolean;
  readonly provider?: string;
  readonly resendApiKey?: string;
  readonly emailApiKey?: string;
  readonly emailFrom?: string;
  readonly webBaseUrl?: string;
  readonly log: (message: string) => void;
}

interface MailRuntimeSelection {
  readonly mail: MailTransport;
  readonly delivers: boolean;
  readonly warning?: string;
}

function configuredResendApiKey(config: MailRuntimeConfig): string | undefined {
  if (config.resendApiKey) return config.resendApiKey;
  return config.provider?.toLowerCase() === 'resend' ? config.emailApiKey : undefined;
}

function buildRuntimeMailTransport(config: MailRuntimeConfig): MailRuntimeSelection {
  const provider = config.provider?.trim().toLowerCase();
  const apiKey = configuredResendApiKey(config);
  if ((provider === undefined || provider === '' || provider === 'resend') && apiKey && config.emailFrom && config.webBaseUrl) {
    return {
      mail: new ResendMailTransport({
        apiKey,
        from: config.emailFrom,
        baseUrl: config.webBaseUrl,
        log: config.log,
      }),
      delivers: true,
    };
  }

  if (config.logToken) {
    return { mail: new LogMailTransport(config.log), delivers: false };
  }

  const missing = [
    ...(apiKey ? [] : ['RESEND_API_KEY']),
    ...(config.emailFrom ? [] : ['EMAIL_FROM']),
    ...(config.webBaseUrl ? [] : ['WEB_BASE_URL']),
  ];
  const unsupportedProvider =
    provider && provider !== 'resend' ? ` Unsupported EMAIL_PROVIDER "${provider}" is not wired.` : '';
  const missingConfig = missing.length > 0 ? ` Missing ${missing.join(', ')}.` : '';
  return {
    mail: new NullMailTransport(config.log),
    delivers: false,
    warning: `No mail provider is configured: email verification links are NOT delivered.${unsupportedProvider}${missingConfig}`,
  };
}

/**
 * Afterclass+ (docs/PAYMENTS.md) opens only when the secret key, the webhook signing secret and the
 * monthly price are all set. Otherwise every money route answers 503 and the page says it is not open.
 */
export function loadPayments(env: Record<string, string | undefined>): { payments?: Payments; note: string } {
  const secretKey = env['STRIPE_SECRET_KEY']?.trim();
  const webhookSecret = env['STRIPE_WEBHOOK_SECRET']?.trim();
  const priceId = env['STRIPE_PRICE_PLUS_MONTHLY']?.trim();
  if (!secretKey || !webhookSecret || !priceId) return { note: 'Afterclass+ is off: STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET and STRIPE_PRICE_PLUS_MONTHLY are not all set.' };
  const mode = secretKey.startsWith('sk_live_') || secretKey.startsWith('rk_live_') ? 'live' : 'test';
  const prices = cataloguePrices(env['STRIPE_CATALOGUE_PRICES']);
  const store = Object.keys(prices).length > 0 ? ` Store prices: ${Object.keys(prices).sort().join(', ')}.` : ' The store sells nothing (STRIPE_CATALOGUE_PRICES is not set).';
  // Sponsor invoices open only once the owner has written down how sales tax is handled on them.
  const tax = env['STRIPE_SPONSOR_INVOICE_TAX']?.trim();
  const sponsorTax = tax === 'none' || tax === 'stripe' ? tax : undefined;
  const billing = sponsorTax ? ` Sponsor invoices are on (tax: ${sponsorTax}).` : ' Sponsor invoices are off (STRIPE_SPONSOR_INVOICE_TAX is not "none" or "stripe").';
  const shopMonth = env['STRIPE_PRICE_SHOP_MONTHLY']?.trim();
  const shopYear = env['STRIPE_PRICE_SHOP_YEARLY']?.trim();
  const shopPrices = { ...(shopMonth ? { month: shopMonth } : {}), ...(shopYear ? { year: shopYear } : {}) };
  const plans = shopMonth || shopYear ? ` Shop plans: ${[shopMonth ? 'monthly' : '', shopYear ? 'yearly' : ''].filter(Boolean).join(' and ')}.` : ' Shop plans are not sold (STRIPE_PRICE_SHOP_MONTHLY and STRIPE_PRICE_SHOP_YEARLY are not set).';
  return {
    payments: { stripe: new StripeRest({ secretKey }), test: mode === 'test', priceId, webhookSecret, prices, ...(sponsorTax ? { sponsorTax } : {}), ...(shopMonth || shopYear ? { shopPrices } : {}) },
    note: `Afterclass+ is on (Stripe ${mode} mode).${store}${billing}${plans}`,
  };
}

/**
 * Shops' own registers (docs/SPONSORS.md §19). A shop can connect Square only when the app's id and
 * secret, which Square they are for, and a key to encrypt the shop's tokens with are all set.
 */
export function loadRegisters(env: Record<string, string | undefined>, ring: Keyring | null): { registers?: Registers; note: string } {
  const appId = env['SQUARE_APP_ID']?.trim();
  const secret = env['SQUARE_APP_SECRET']?.trim();
  const environment = env['SQUARE_ENVIRONMENT']?.trim();
  if (!appId || !secret || !isSquareEnvironment(environment)) return { note: 'Shops cannot connect Square: SQUARE_APP_ID, SQUARE_APP_SECRET and SQUARE_ENVIRONMENT (production or sandbox) are not all set.' };
  if (!ring) return { note: "Shops cannot connect Square: SECRETS_KEYRING is not set, and a shop's tokens are never stored unencrypted." };
  return { registers: { reader: new SquareRest({ appId, secret, environment }), ring }, note: `Shops can connect Square (${environment}).` };
}

/**
 * `STRIPE_CATALOGUE_PRICES`: a JSON object of product key to Stripe price id, such as
 * {"starter":"price_…","season":"price_…","drop:bnr_first_edition":"price_…"}. Anything that is not
 * a `price_` id is left out, and an unreadable value sells nothing.
 */
export function cataloguePrices(raw: string | undefined): Readonly<Record<string, string>> {
  try {
    const parsed: unknown = raw ? JSON.parse(raw) : {};
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return {};
    return Object.fromEntries(Object.entries(parsed).filter((e): e is [string, string] => typeof e[1] === 'string' && /^price_[A-Za-z0-9_]+$/.test(e[1])));
  } catch {
    return {};
  }
}

export async function createRuntimeApp(opts: RuntimeAppOptions = {}): Promise<RuntimeApp> {
  // The keyring for third-party secrets at rest (docs/SECURITY.md §17a). Read first, so a malformed
  // SECRETS_KEYRING stops the API at boot, not at the first token it writes.
  const registers = loadRegisters(process.env, keyringFromEnv(process.env));
  // Group commit for placements (docs/PERFORMANCE.md §21c). Read here so a bad value stops boot.
  const placeBatch = placementBatchConfig(process.env);
  let placement: PlacementDeps | undefined;
  let bus: RealtimeBus | undefined;
  let sessionStore: SessionStore | undefined;
  let sessionRedis: Redis | undefined;
  let authService: AuthService | undefined;
  let platformRepo: PlatformRepository | undefined;
  let platformMail: MailTransport | undefined;
  let mailWarning: string | undefined;
  let mailNote = '';
  let texts: Texts | undefined;
  let textsNote = '';
  let pushTransport: PushTransport | undefined;
  let pushNote = '';
  // Until the app exists there is no logger; afterwards warnings go through it.
  let textsWarn: (message: string, err?: unknown) => void = (message) => void process.stderr.write(`[texts] ${message}\n`);
  const readinessChecks: ReadinessCheck[] = [];
  const cleanups: RuntimeCleanup[] = [];
  if (DATABASE_URL) {
    const prisma = createPrismaClient({ connectionString: DATABASE_URL });
    cleanups.push(() => prisma.$disconnect());
    // Deep readiness: a trivial query proves the DB is reachable (not just that the process is up).
    readinessChecks.push({
      name: 'database',
      check: async () => {
        await prisma.$queryRaw`SELECT 1`;
      },
    });
    // Redis-backed fan-out (cross-node) when REDIS_URL is set; otherwise in-memory (single node).
    // Both implement the same RealtimeBus interface, so nothing else changes.
    bus = REDIS_URL ? new RedisRealtimeBus(REDIS_URL) : new InMemoryRealtimeBus();
    await bus.ready();
    cleanups.push(async () => {
      await bus?.close();
    });
    // Redis fast-path for the dynamic-cooldown load (offloads the per-placement DB count). Falls back
    // to the indexed DB count when Redis is absent or cannot be read.
    let rateCounter: RateCounter | undefined;
    if (DYNAMIC_COOLDOWN && REDIS_URL) {
      // Fail fast rather than queue: by default ioredis holds a command through ~20 reconnect attempts
      // (about 10 s) while Redis is down, and forever on a hung server, and every placement would wait
      // that long before cooldownInForce falls back to the database count.
      const rcRedis = new Redis(REDIS_URL, { enableOfflineQueue: false, maxRetriesPerRequest: 1, commandTimeout: 500 });
      cleanups.push(async () => {
        // Without the offline queue a quit while Redis is down rejects; the counter holds nothing to flush.
        await rcRedis.quit().catch(() => rcRedis.disconnect());
      });
      rateCounter = new RedisRateCounter(rcRedis);
    }
    placement = {
      repo: createPlacementRepository(prisma),
      cooldownMs: COOLDOWN_MS,
      now: () => new Date(),
      bus,
      ...(DYNAMIC_COOLDOWN
        ? {
            dynamicCooldown: {
              minMs: MIN_COOLDOWN_MS,
              maxMs: MAX_COOLDOWN_MS,
              saturationRatePerMin: COOLDOWN_SATURATION_RPM,
            },
          }
        : {}),
      ...(rateCounter ? { rateCounter } : {}),
    };
    if (placeBatch.enabled) {
      const base = placement;
      placement = { ...base, batch: placementBatcher(base, placeBatch, (message, detail) => void process.stderr.write(`[placement] ${message} ${JSON.stringify(detail, (_k, v: unknown) => (v instanceof Error ? v.message : v))}\n`)) };
    }
    // Server-side sessions (Redis where available). The verification front-door that issues
    // sessions is a follow-on; until then this validates sessions only (none exist yet → 401).
    if (REDIS_URL) {
      sessionRedis = new Redis(REDIS_URL);
      sessionStore = new RedisSessionStore(sessionRedis);
      const redis = sessionRedis;
      cleanups.push(async () => {
        await redis.quit();
      });
      readinessChecks.push({
        name: 'redis',
        check: async () => {
          await redis.ping();
        },
      });
    } else {
      sessionStore = new InMemorySessionStore();
    }
    // Verification front-door: tokens share the session Redis (distinct key prefix).
    const verifications = sessionRedis ? new RedisVerificationStore(sessionRedis) : new InMemoryVerificationStore();
    // Mail transport. The verification token is a bearer credential (it alone mints a session), so it
    // must never reach production logs. Log it ONLY outside production (dev needs it to complete the
    // local flow with no provider) or on an explicit opt-in; in production with no real provider, use
    // the token-free transport AND warn that links aren't delivered (no silent "success"). Production
    // wires Resend via this same MailTransport seam.
    const isProd = process.env['NODE_ENV'] === 'production';
    const logToken = !isProd || process.env['QUAD_LOG_MAIL_TOKEN'] === '1';
    const logAuth = (m: string): void => void process.stdout.write(`[auth] ${m}\n`);
    const mailSelection = buildRuntimeMailTransport({
      logToken,
      ...(process.env['EMAIL_PROVIDER'] ? { provider: process.env['EMAIL_PROVIDER'] } : {}),
      ...(process.env['RESEND_API_KEY'] ? { resendApiKey: process.env['RESEND_API_KEY'] } : {}),
      ...(process.env['EMAIL_API_KEY'] ? { emailApiKey: process.env['EMAIL_API_KEY'] } : {}),
      ...(process.env['EMAIL_FROM'] ? { emailFrom: process.env['EMAIL_FROM'] } : {}),
      ...(SIGN_IN_BASE_URL ? { webBaseUrl: SIGN_IN_BASE_URL } : {}),
      log: logAuth,
    });
    // A private test site names the only addresses it may write to; everyone else gets nothing.
    // A setting that is there but names no address closes mail; it never opens it to everyone.
    const onlyTo = onlyToSetting(process.env['AFTERCLASS_MAIL_ONLY_TO']);
    const mail = onlyTo ? new OnlyToMailTransport(mailSelection.mail, onlyTo, logAuth) : mailSelection.mail;
    if (onlyTo) mailNote = onlyTo.size > 0 ? `mail goes to ${onlyTo.size} named address${onlyTo.size === 1 ? '' : 'es'} only (AFTERCLASS_MAIL_ONLY_TO).` : 'AFTERCLASS_MAIL_ONLY_TO names no address, so no mail is sent.';
    platformMail = mail;
    mailWarning = !mailSelection.delivers && !logToken ? mailSelection.warning : undefined;
    platformRepo = createPlatformRepository(prisma);
    const platform = platformRepo;
    // Texts. The provider is wired only when its key and sending number are both set and there is a
    // site for the links to open on; otherwise texts are "not configured": verification answers 503
    // and nothing is queued. The log transport prints codes, so it is never wired in production.
    const linkBase = SIGN_IN_BASE_URL?.replace(/\/+$/, '');
    const telnyxKey = process.env['TELNYX_API_KEY']?.trim();
    const telnyxFrom = process.env['TELNYX_FROM_NUMBER']?.trim();
    const profile = process.env['TELNYX_MESSAGING_PROFILE_ID']?.trim();
    let transport: TextTransport | undefined;
    if (!linkBase) textsNote = 'texts are off: no platform host for links (AFTERCLASS_PLATFORM_HOST).';
    else if (telnyxKey && telnyxFrom && /^\+1\d{10}$/.test(telnyxFrom)) {
      transport = new TelnyxTransport({ apiKey: telnyxKey, from: telnyxFrom, ...(profile ? { messagingProfileId: profile } : {}) });
      textsNote = 'texts are on (provider configured).';
    } else if (!isProd && process.env['TEXTS_DEV_LOG'] === '1') {
      transport = new LogTextTransport((m) => void process.stdout.write(`[texts] ${m}\n`));
      textsNote = 'texts are printed to this log, not sent (TEXTS_DEV_LOG=1).';
    } else {
      textsNote = telnyxKey && telnyxFrom ? 'texts are off: TELNYX_FROM_NUMBER must look like +12015550123.' : 'texts are off: TELNYX_API_KEY and TELNYX_FROM_NUMBER are not both set.';
    }
    texts = createTexts({
      repo: platform,
      config: loadTextsConfig(process.env, linkBase ?? DEFAULT_TEXTS_CONFIG.linkBase, (m) => textsWarn(m)),
      ...(transport ? { transport } : {}),
      now: () => new Date(),
      warn: (message, err) => textsWarn(message, err),
    });
    // Push. Wired only when this server's key pair and a contact are set (`node scripts/push-keys.mjs`
    // makes a pair); otherwise push is "not available": nothing is asked, stored or sent.
    const pushPublic = process.env['PUSH_VAPID_PUBLIC_KEY']?.trim();
    const pushPrivate = process.env['PUSH_VAPID_PRIVATE_KEY']?.trim();
    const support = process.env['AFTERCLASS_SUPPORT_EMAIL']?.trim();
    const pushContact = process.env['PUSH_CONTACT']?.trim() || (support ? `mailto:${support}` : '');
    if (pushPublic && pushPrivate) {
      pushTransport = createVapidTransport({ publicKey: pushPublic, privateKey: pushPrivate, subject: pushContact }) ?? undefined;
      pushNote = pushTransport ? 'push is on (keys configured).' : 'push is off: PUSH_VAPID_PUBLIC_KEY and PUSH_VAPID_PRIVATE_KEY must be one key pair, and PUSH_CONTACT a mailto: or https: address.';
    } else if (!isProd && process.env['PUSH_DEV_LOG'] === '1') {
      // A key pair for this run only, so a browser can subscribe; what would be sent is printed.
      const pair = createECDH('prime256v1');
      pair.generateKeys();
      pushTransport = createLogPushTransport(pair.getPublicKey().toString('base64url'), (m) => void process.stdout.write(`[push] ${m}\n`));
      pushNote = 'push is printed to this log, not sent (PUSH_DEV_LOG=1).';
    } else {
      pushNote = 'push is off: PUSH_VAPID_PUBLIC_KEY and PUSH_VAPID_PRIVATE_KEY are not both set.';
    }
    authService = new AuthService({
      verifications,
      mail,
      repo: placement.repo,
      sessions: sessionStore,
      verificationTtlSeconds: VERIFICATION_TTL_SECONDS,
      sessionTtlSeconds: SESSION_TTL_SECONDS,
      onSignIn: inviteSignIn({ repo: platformRepo, quad: placement.repo, now: () => new Date() }),
    });
  }

  const payments = loadPayments(process.env);
  const sidecar = ucomputeFromEnv(process.env);
  const app = await buildApp({
    // `true` means the API's own logger: every line scrubbed of personal data and secrets (security/redact.ts).
    logger: opts.logger === undefined || opts.logger === true ? redactingLogger() : opts.logger,
    trustProxy: TRUST_PROXY,
    ...(readinessChecks.length ? { readinessChecks } : {}),
    ...(placement ? { placement, ...(ARCADE ? { gameplay: {} } : {}) } : {}),
    ...(platformRepo
      ? {
          platform: {
            repo: platformRepo,
            rewards: loadRewards(process.env, (m) => void process.stderr.write(`[platform] ${m}\n`)),
            ...(texts ? { texts } : {}),
            ...(pushTransport ? { pushTransport } : {}),
            ...(platformMail ? { mail: platformMail } : {}),
            ...(SIGN_IN_BASE_URL ? { siteUrl: SIGN_IN_BASE_URL } : {}),
            ...(HASH_SECRET ? { hashSecret: HASH_SECRET } : {}),
            ...(isTestSite(process.env) ? { testSite: true as const } : {}),
            ...(payments.payments ? { payments: payments.payments } : {}),
            ...(registers.registers ? { registers: registers.registers } : {}),
            ...(sidecar.ucompute ? { ucompute: sidecar.ucompute } : {}),
            weather: weatherFromEnv(process.env, (m, err) => void process.stderr.write(`[weather] ${m} (${err instanceof Error ? err.message : String(err)})\n`)),
          },
        }
      : {}),
    // Cross-node abuse protection when Redis is available (reuses the session client; distinct key
    // prefix). Without Redis, buildApp falls back to a single-node in-memory limiter.
    ...(sessionRedis ? { rateLimiter: new RedisRateLimiter(sessionRedis) } : {}),
    ...(sessionStore
      ? {
          auth: {
            sessionStore,
            ...(authService ? { service: authService } : {}),
            sessionTtlSeconds: SESSION_TTL_SECONDS,
            cookieSecure: COOKIE_SECURE,
            // Staging only (docs/TESTING.md "Synthetic accounts"); production hosts refuse it regardless.
            ...(process.env['SYNTHETIC_SIGNIN_SECRET'] ? { syntheticSecret: process.env['SYNTHETIC_SIGNIN_SECRET'] } : {}),
          },
        }
      : {}),
  });
  if (!placement) {
    app.log.warn('DATABASE_URL is not set — placement routes are disabled (health only).');
  }
  const syntheticSecret = process.env['SYNTHETIC_SIGNIN_SECRET'];
  if (syntheticSecret) {
    app.log.warn(syntheticSecret.length >= 32 ? 'Load-test sign-in is ON (SYNTHETIC_SIGNIN_SECRET); production hosts still refuse it.' : 'SYNTHETIC_SIGNIN_SECRET is shorter than 32 characters; load-test sign-in stays off.');
  }
  if (mailWarning) {
    app.log.warn(mailWarning);
  }
  if (platformRepo && !HASH_SECRET) {
    app.log.warn('AFTERCLASS_HASH_SECRET is not set (32 characters or more): school requests are refused until it is.');
  }
  if (platformRepo) {
    // Bring the shop's first-party catalog in line with the code. Serving does not wait for it, and a
    // failure only means the shelves stay as the last successful start left them.
    void platformRepo.economy.syncCatalog(CATALOG).then(
      () => app.log.info({ items: CATALOG.length }, 'shop catalog synced'),
      (err: unknown) => app.log.error({ err }, 'shop catalog sync failed: the shop keeps the items it already had'),
    );
  }
  textsWarn = (message, err) => app.log.warn({ err }, message);
  if (mailNote) app.log.info(mailNote);
  if (textsNote) app.log.info(textsNote);
  if (pushNote) app.log.info(pushNote);
  if (platformRepo) app.log.info(payments.note);
  if (platformRepo) app.log.info(registers.note);
  if (platformRepo) app.log.info(sidecar.note);

  const quad = app.quad;
  const dispatcher = texts?.available ? texts : undefined;
  const lock = platformRepo?.texts;
  return {
    app,
    cleanups,
    ...(quad ? { tickGame: () => quad.tick() } : {}),
    ...(dispatcher && lock
      ? {
          dispatchTexts: async () => {
            await lock.asOnlyDispatcher(() => dispatcher.tick());
          },
        }
      : {}),
  };
}
