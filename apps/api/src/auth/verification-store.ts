// apps/api — pending email-verification tokens. A token is single-use and time-limited: `consume`
// atomically reads-and-deletes it, so a link works exactly once. State is server-side (Redis in
// production; in-memory for dev/tests) — like sessions, losing it just forces re-verification.
import { createHash, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import type { Redis } from 'ioredis';

/** What a verification token grants once confirmed: this email, for this tenant. */
export interface PendingVerification {
  readonly email: string;
  readonly tenantId: string;
  /** Where to send the player after sign-in. Validated (safeReturnUrl) BEFORE it is stored. */
  readonly next?: string;
  /** Invite attribution captured when the link was requested: CODE or CODE.game. */
  readonly ref?: string;
  /** Campaign tags the browser arrived with (`ac_src`, already cleaned): source/medium/campaign. */
  readonly src?: string;
}

export interface VerificationStore {
  create(pending: PendingVerification, token: string, ttlSeconds: number): Promise<void>;
  /** Read-and-delete the token (single-use); null if absent/expired/already used. */
  consume(token: string): Promise<PendingVerification | null>;
  /** Put a typed code beside a token, under the handle only the asking browser holds. */
  createCode(handle: string, code: string, token: string, ttlSeconds: number): Promise<void>;
  /**
   * Try a typed code. The right one returns its token and is gone; a wrong one spends one of
   * CODE_ATTEMPTS, and the last wrong one removes the code for good. Null for wrong, spent or unknown.
   */
  tryCode(handle: string, code: string): Promise<string | null>;
}

/** Six digits is a million codes; this many guesses per handle keeps a guesser at five in a million. */
export const CODE_ATTEMPTS = 5;
export const CODE_PATTERN = /^\d{6}$/;

/** The code a player types from the mail. Drawn evenly from 000000 to 999999. */
export function newVerificationCode(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, '0');
}

/** What the asking browser holds (in an HttpOnly cookie) to be allowed to type the code at all. */
export function newCodeHandle(): string {
  return randomBytes(16).toString('hex');
}
export const HANDLE_PATTERN = /^[0-9a-f]{32}$/;

// The code is stored hashed with its handle, so a read of the store alone does not show a code to type.
function codeDigest(handle: string, code: string): string {
  return createHash('sha256').update(`${handle}:${code}`).digest('hex');
}

function sameDigest(a: string, b: string): boolean {
  const x = Buffer.from(a, 'hex');
  const y = Buffer.from(b, 'hex');
  return x.length === y.length && timingSafeEqual(x, y);
}

/** 256 bits of entropy — the token travels in the magic link and must be unguessable. */
export function newVerificationToken(): string {
  return randomBytes(32).toString('hex');
}

function assertValidTtl(ttlSeconds: number): void {
  if (!Number.isInteger(ttlSeconds) || ttlSeconds <= 0) {
    throw new RangeError('ttlSeconds must be a positive integer');
  }
}

export class InMemoryVerificationStore implements VerificationStore {
  readonly #tokens = new Map<string, { pending: PendingVerification; expiresAt: number }>();
  readonly #now: () => number;

  constructor(now: () => number = () => Date.now()) {
    this.#now = now;
  }

  create(pending: PendingVerification, token: string, ttlSeconds: number): Promise<void> {
    assertValidTtl(ttlSeconds);
    this.#tokens.set(token, { pending, expiresAt: this.#now() + ttlSeconds * 1000 });
    return Promise.resolve();
  }

  consume(token: string): Promise<PendingVerification | null> {
    const entry = this.#tokens.get(token);
    if (!entry) return Promise.resolve(null);
    this.#tokens.delete(token); // single-use
    if (entry.expiresAt <= this.#now()) return Promise.resolve(null);
    return Promise.resolve(entry.pending);
  }

  readonly #codes = new Map<string, { digest: string; token: string; left: number; expiresAt: number }>();

  createCode(handle: string, code: string, token: string, ttlSeconds: number): Promise<void> {
    assertValidTtl(ttlSeconds);
    this.#codes.set(handle, { digest: codeDigest(handle, code), token, left: CODE_ATTEMPTS, expiresAt: this.#now() + ttlSeconds * 1000 });
    return Promise.resolve();
  }

  tryCode(handle: string, code: string): Promise<string | null> {
    const entry = this.#codes.get(handle);
    if (!entry) return Promise.resolve(null);
    if (entry.expiresAt <= this.#now()) {
      this.#codes.delete(handle);
      return Promise.resolve(null);
    }
    entry.left -= 1;
    const right = sameDigest(entry.digest, codeDigest(handle, code));
    if (right || entry.left <= 0) this.#codes.delete(handle);
    return Promise.resolve(right ? entry.token : null);
  }
}

const KEY_PREFIX = 'quad:verify:';
const CODE_PREFIX = 'quad:verifycode:';

function parsePendingVerification(raw: string): PendingVerification | null {
  try {
    const value = JSON.parse(raw) as unknown;
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
    const pending = value as Record<string, unknown>;
    if (typeof pending['email'] !== 'string' || pending['email'].length === 0) return null;
    if (typeof pending['tenantId'] !== 'string' || pending['tenantId'].length === 0) return null;
    return {
      email: pending['email'],
      tenantId: pending['tenantId'],
      ...(typeof pending['next'] === 'string' ? { next: pending['next'] } : {}),
      ...(typeof pending['ref'] === 'string' ? { ref: pending['ref'] } : {}),
      ...(typeof pending['src'] === 'string' ? { src: pending['src'] } : {}),
    };
  } catch {
    return null;
  }
}

export class RedisVerificationStore implements VerificationStore {
  readonly #redis: Redis;

  constructor(redis: Redis) {
    this.#redis = redis;
  }

  async create(pending: PendingVerification, token: string, ttlSeconds: number): Promise<void> {
    assertValidTtl(ttlSeconds);
    await this.#redis.set(KEY_PREFIX + token, JSON.stringify(pending), 'EX', ttlSeconds);
  }

  async consume(token: string): Promise<PendingVerification | null> {
    // GETDEL is atomic single-use (Redis 6.2+; Compose runs Redis 8).
    const raw = await this.#redis.getdel(KEY_PREFIX + token);
    return raw === null ? null : parsePendingVerification(raw);
  }

  async createCode(handle: string, code: string, token: string, ttlSeconds: number): Promise<void> {
    assertValidTtl(ttlSeconds);
    const key = CODE_PREFIX + handle;
    await this.#redis
      .multi()
      .set(key, JSON.stringify({ d: codeDigest(handle, code), t: token }), 'EX', ttlSeconds)
      .set(`${key}:left`, String(CODE_ATTEMPTS), 'EX', ttlSeconds)
      .exec();
  }

  async tryCode(handle: string, code: string): Promise<string | null> {
    const key = CODE_PREFIX + handle;
    // The count is spent first and atomically, so guesses sent at once cannot share one attempt.
    const left = await this.#redis.decr(`${key}:left`);
    if (left < 0) {
      // No count means no code (never made, expired, or used up); the DECR must not leave a key behind.
      await this.#redis.del(key, `${key}:left`);
      return null;
    }
    const raw = await this.#redis.get(key);
    let entry: { d?: unknown; t?: unknown } | null = null;
    try {
      entry = raw === null ? null : (JSON.parse(raw) as { d?: unknown; t?: unknown });
    } catch {
      entry = null;
    }
    const right = entry !== null && typeof entry.d === 'string' && typeof entry.t === 'string' && sameDigest(entry.d, codeDigest(handle, code));
    if (right || left === 0 || entry === null) await this.#redis.del(key, `${key}:left`);
    return right ? (entry as { t: string }).t : null;
  }
}
