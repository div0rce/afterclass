// @quad/db — text messages (SMS): which categories a player turned on and the record of every
// change, numbers that replied STOP, phone verification, and the queue of texts with what became of
// each one. The rules that decide whether a text goes out live in the API (platform/texts); this
// file loads the facts those rules read and writes down what they decided, inside one transaction.
//
// The phone number is DC3 like the email. It is read here only to be handed to the sender; it is
// never written to a message row and nothing below returns more than its last four digits to a
// caller that could show it.
import { randomBytes, timingSafeEqual } from 'node:crypto';
import type { Conn, Db, Tx } from './shared.js';
import { isUniqueViolation, utcDayStart } from './shared.js';
import { applyLedger } from './economy.js';

export const TEXT_CATEGORIES = ['game', 'event', 'social', 'release'] as const;
export type TextCategoryKey = (typeof TEXT_CATEGORIES)[number];
export type TextSwitches = Readonly<Record<TextCategoryKey, boolean>>;
export type TextConsentSource = 'settings' | 'stop_keyword' | 'phone_removed' | 'staff' | 'delivery_failed';

const ALL_OFF: TextSwitches = { game: false, event: false, social: false, release: false };
const DAY_MS = 24 * 60 * 60 * 1000;

/** What the settings page may know: never the number itself. */
export interface TextState {
  readonly verified: boolean;
  readonly last4: string | null;
  readonly pending: { readonly last4: string; readonly expiresAt: Date } | null;
  readonly stopped: boolean;
  readonly texts: TextSwitches;
}

export interface TextSpend {
  /** Estimated cost of everything sent since 00:00 UTC, codes excluded (they have their own cap). */
  readonly dayMicros: number;
  /** The same since the first of the month (UTC). */
  readonly monthMicros: number;
  /** Texts waiting to go out: each will cost a segment when it does. */
  readonly queued: number;
}

/** Everything the rules look at for one request. All of it is read under the player's lock. */
export interface TextFacts {
  readonly tenantId: string | null;
  readonly phone: boolean;
  readonly stopped: boolean;
  readonly on: boolean;
  readonly duplicate: boolean;
  readonly seenAt: Date | null;
  readonly playedAt: Date | null;
  /** When a text of this kind last went (or is waiting to go) to this player. */
  readonly lastOfKindAt: Date | null;
  /** Texts already counted against the caps: this category in 24 h, all in 24 h, all in 7 days. */
  readonly dayCategory: number;
  readonly day: number;
  readonly week: number;
  readonly spend: TextSpend;
}

export interface TextRequestRow {
  readonly userId: string;
  readonly category: TextCategoryKey;
  readonly kind: string;
  readonly dedupeKey: string;
  readonly body: string;
  readonly path: string;
  readonly significance: number;
  readonly expiresAt?: Date;
  readonly batch?: { readonly key: string; readonly name: string; readonly id: string };
  readonly now: Date;
}

export interface TextVerdict {
  readonly status: 'queued' | 'suppressed' | 'expired';
  readonly reason?: string;
  /** Record the dedupe key: true once the request got as far as the duplicate check. */
  readonly keyed: boolean;
  /** When it may go out; for a held-out text, when it would have. */
  readonly dueAt?: Date;
}

export interface TextOutcome {
  readonly status: 'queued' | 'suppressed' | 'expired';
  readonly reason?: string;
}

/** One waiting text, locked for this dispatcher, with what is true about its recipient right now. */
export interface DueText {
  readonly id: string;
  readonly userId: string | null;
  readonly tenantId: string | null;
  readonly category: string;
  readonly kind: string;
  readonly body: string;
  readonly linkCode: string;
  readonly names: readonly string[];
  readonly attempts: number;
  /** The verified number, or null when there is none any more. Hand it to the sender and nowhere else. */
  readonly phone: string | null;
  readonly stopped: boolean;
  readonly on: boolean;
  readonly hintedAt: Date | null;
  readonly spend: TextSpend;
}

export type SendResult =
  | { readonly kind: 'sent'; readonly providerId: string; readonly costMicros: number; readonly text: string; readonly hinted: boolean }
  | { readonly kind: 'wait'; readonly dueAt: Date }
  | { readonly kind: 'retry'; readonly dueAt: Date; readonly errorCode: string }
  | { readonly kind: 'failed'; readonly errorCode: string; readonly permanent: boolean }
  | { readonly kind: 'suppressed'; readonly reason: string };

export type VerificationStart =
  | { readonly kind: 'ok'; readonly messageId: string; readonly expiresAt: Date }
  | { readonly kind: 'has_phone' | 'stopped' | 'account_limit' | 'number_limit' | 'cap' };

export type VerificationCheck =
  | { readonly kind: 'ok'; readonly rewarded: number }
  | { readonly kind: 'none' | 'expired' | 'locked' | 'taken' }
  | { readonly kind: 'wrong'; readonly left: number };

export interface TextKindStats {
  readonly kind: string;
  readonly requested: number;
  readonly queued: number;
  readonly sent: number;
  readonly delivered: number;
  readonly failed: number;
  readonly expired: number;
  readonly suppressed: Readonly<Record<string, number>>;
  readonly clicks: number;
  readonly stops: number;
  readonly costMicros: number;
  /** Texts old enough to have been judged, and how many of those players played in the next day. */
  readonly sentJudged: number;
  readonly sentPlayed: number;
  readonly holdoutJudged: number;
  readonly holdoutPlayed: number;
}

/** One lock per player: every decision about their texts and switches happens one at a time. */
async function lockUser(tx: Tx, userId: string): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`texts:${userId}`}, 0))`;
}

/**
 * One lock for spending: whoever checks the budget and then sends holds it, so two sends cannot both
 * take the last room. Held briefly by a send at once (it reserves, then lets go) and for one text by the dispatcher.
 */
async function lockBudget(tx: Tx): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended('texts:budget', 0))`;
}

/** Money spent, plus money reserved: a text still `sending` counts at its estimate from when it was asked for. */
async function spendOf(conn: Conn, now: Date): Promise<TextSpend> {
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const rows = await conn.$queryRaw<Array<{ day: bigint; month: bigint; queued: number }>>`
    SELECT
      COALESCE(sum(cost_micros) FILTER (WHERE COALESCE(sent_at, created_at) >= ${utcDayStart(now)}::timestamp), 0)::bigint AS day,
      COALESCE(sum(cost_micros), 0)::bigint AS month,
      (SELECT count(*) FROM text_messages WHERE status = 'queued')::int AS queued
    FROM text_messages
    WHERE category <> 'verify' AND (sent_at >= ${monthStart}::timestamp OR (status = 'sending' AND created_at >= ${monthStart}::timestamp))`;
  const row = rows[0];
  return { dayMicros: Number(row?.day ?? 0), monthMicros: Number(row?.month ?? 0), queued: row?.queued ?? 0 };
}

/** The account a verified number belongs to, with its university. */
async function ownerOf(conn: Conn, phone: string): Promise<{ userId: string; tenantId: string | null } | null> {
  const u = await conn.user.findFirst({
    where: { phoneE164: phone, phoneVerifiedAt: { not: null } },
    select: { id: true, memberships: { where: { status: 'active' }, select: { tenantId: true }, take: 1 } },
  });
  return u ? { userId: u.id, tenantId: u.memberships[0]?.tenantId ?? null } : null;
}

/**
 * The one write path for the four switches. Writes only what actually changed, appends a consent
 * record for each change, and keeps the account's promotional consent in step with `release`.
 * Must run inside a transaction.
 */
async function switchCategories(
  tx: Tx,
  input: { userId: string; changes: Partial<TextSwitches>; source: TextConsentSource; now: Date; disclosure?: number; ip?: string },
): Promise<{ changed: TextCategoryKey[]; first: boolean }> {
  await lockUser(tx, input.userId);
  const current = await tx.textPreference.findUnique({ where: { userId: input.userId } });
  const changed = TEXT_CATEGORIES.filter((c) => input.changes[c] !== undefined && input.changes[c] !== (current?.[c] ?? false));
  if (changed.length === 0) return { changed, first: false };
  const values = Object.fromEntries(changed.map((c) => [c, input.changes[c] === true]));
  // The first switch turned on for this number earns one confirmation text.
  const first = !current?.welcomedAt && changed.some((c) => input.changes[c] === true);
  const welcome = first ? { welcomedAt: input.now } : {};
  await tx.textPreference.upsert({
    where: { userId: input.userId },
    create: { userId: input.userId, ...values, ...welcome, seenAt: input.now },
    update: { ...values, ...welcome },
  });
  await tx.textConsent.createMany({
    data: changed.map((category) => {
      const granted = input.changes[category] === true;
      return {
        userId: input.userId,
        category,
        granted,
        source: input.source,
        disclosure: granted ? (input.disclosure ?? null) : null,
        ip: granted ? (input.ip ?? null) : null,
        createdAt: input.now,
      };
    }),
  });
  if (changed.includes('release')) {
    await tx.user.updateMany({ where: { id: input.userId, status: { not: 'deleted' } }, data: { smsMarketingConsentAt: input.changes.release ? input.now : null } });
  }
  return { changed, first };
}

/** Everything off, recorded, and the next opt-in starts fresh (a new confirmation, a new failure count). */
async function allOff(tx: Tx, userId: string, source: TextConsentSource, now: Date): Promise<void> {
  await switchCategories(tx, { userId, changes: ALL_OFF, source, now });
  await tx.textPreference.updateMany({ where: { userId }, data: { welcomedAt: null, hintedAt: null, failures: 0 } });
}

export function texts(db: Db) {
  async function state(userId: string, now: Date): Promise<TextState> {
    const u = await db.user.findUnique({
      where: { id: userId },
      select: {
        phoneE164: true,
        phoneVerifiedAt: true,
        textPreference: { select: { game: true, event: true, social: true, release: true } },
        phoneVerification: { select: { phoneE164: true, expiresAt: true } },
      },
    });
    const phone = u?.phoneVerifiedAt ? u.phoneE164 : null;
    const waiting = u?.phoneVerification && u.phoneVerification.expiresAt > now ? u.phoneVerification : null;
    return {
      verified: phone !== null,
      last4: phone ? phone.slice(-4) : null,
      pending: waiting ? { last4: waiting.phoneE164.slice(-4), expiresAt: waiting.expiresAt } : null,
      stopped: phone ? (await db.textStop.count({ where: { phoneE164: phone } })) > 0 : false,
      texts: u?.textPreference ?? ALL_OFF,
    };
  }

  /** Change switches from the settings page (or by staff). Turning one on needs a verified number that has not said STOP. */
  async function setCategories(input: {
    userId: string; changes: Partial<TextSwitches>; source: TextConsentSource; now: Date; disclosure?: number; ip?: string;
  }): Promise<{ kind: 'ok'; changed: TextCategoryKey[]; confirmTo: string | null } | { kind: 'no_phone' | 'stopped' }> {
    return db.$transaction(async (tx) => {
      await lockUser(tx, input.userId);
      let phone: string | null = null;
      if (Object.values(input.changes).some((v) => v === true)) {
        const u = await tx.user.findUnique({ where: { id: input.userId }, select: { phoneE164: true, phoneVerifiedAt: true } });
        if (!u?.phoneE164 || !u.phoneVerifiedAt) return { kind: 'no_phone' as const };
        if ((await tx.textStop.count({ where: { phoneE164: u.phoneE164 } })) > 0) return { kind: 'stopped' as const };
        phone = u.phoneE164;
      }
      const { changed, first } = await switchCategories(tx, input);
      // The number to send the one "texts are on" confirmation to, when this was the first opt-in.
      return { kind: 'ok' as const, changed, confirmTo: first ? phone : null };
    });
  }

  /**
   * Run `work` unless another API process is already running it: a transaction-scoped advisory
   * lock held for as long as the work takes. False when someone else had it.
   */
  async function asOnlyDispatcher(work: () => Promise<unknown>): Promise<boolean> {
    return db.$transaction(
      async (tx) => {
        const got = await tx.$queryRaw<Array<{ locked: boolean }>>`SELECT pg_try_advisory_xact_lock(hashtextextended('texts:tick', 0)) AS locked`;
        if (!got[0]?.locked) return false;
        await work();
        return true;
      },
      { timeout: 300_000, maxWait: 10_000 },
    );
  }

  /** Too many permanent failures: stop texting this player, and say why in the consent history. */
  async function turnOff(userId: string, source: TextConsentSource, now: Date): Promise<void> {
    await db.$transaction((tx) => allOff(tx, userId, source, now));
  }

  /**
   * Check every limit on verification codes and, if they pass, store the new code (hashed) and the
   * message row the send will be recorded on. One global lock: codes are rare and this is where an
   * SMS pumping attack is stopped, so the counts must be exact.
   */
  async function startVerification(input: {
    userId: string; tenantId: string | null; phone: string; toHash: string; codeHash: string; now: Date; ttlMs: number;
    limits: { perHour: number; perDay: number; perNumberDay: number; dailyCap: number };
  }): Promise<VerificationStart> {
    const { userId, toHash, now, limits } = input;
    return db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended('texts:verify', 0))`;
      const u = await tx.user.findUnique({ where: { id: userId }, select: { phoneVerifiedAt: true, status: true } });
      // A deleted account starts nothing (a request that began before the deletion ends here).
      if (!u || u.phoneVerifiedAt || u.status === 'deleted') return { kind: 'has_phone' as const };
      const stopped = (await tx.textStop.count({ where: { phoneE164: input.phone } })) > 0;
      const counts = await tx.$queryRaw<Array<{ hour: number; day: number; number: number; today: number }>>`
        SELECT
          count(*) FILTER (WHERE user_id = ${userId} AND created_at > ${new Date(now.getTime() - 3_600_000)}::timestamp)::int AS hour,
          count(*) FILTER (WHERE user_id = ${userId} AND created_at > ${new Date(now.getTime() - DAY_MS)}::timestamp)::int AS day,
          count(*) FILTER (WHERE to_hash = ${toHash} AND created_at > ${new Date(now.getTime() - DAY_MS)}::timestamp)::int AS number,
          count(*) FILTER (WHERE created_at >= ${utcDayStart(now)}::timestamp)::int AS today
        FROM text_messages WHERE category = 'verify' AND created_at > ${new Date(now.getTime() - DAY_MS)}::timestamp`;
      const c = counts[0] ?? { hour: 0, day: 0, number: 0, today: 0 };
      if (c.hour >= limits.perHour || c.day >= limits.perDay) return { kind: 'account_limit' as const };
      if (stopped) {
        // Nothing is sent, but the try is on the record: asking about numbers is limited like sending to them.
        await tx.textMessage.create({ data: { userId, tenantId: input.tenantId, category: 'verify', kind: 'verify_code', status: 'suppressed', reason: 'stopped', toHash, createdAt: now } });
        return { kind: 'stopped' as const };
      }
      if (c.number >= limits.perNumberDay) return { kind: 'number_limit' as const };
      if (c.today >= limits.dailyCap) return { kind: 'cap' as const };
      const expiresAt = new Date(now.getTime() + input.ttlMs);
      const fresh = { phoneE164: input.phone, codeHash: input.codeHash, attempts: 0, expiresAt };
      await tx.phoneVerification.upsert({
        where: { userId },
        create: { userId, ...fresh, windowStartedAt: now },
        update: { ...fresh, sends: { increment: 1 } },
      });
      const message = await tx.textMessage.create({
        data: { userId, tenantId: input.tenantId, category: 'verify', kind: 'verify_code', status: 'sending', toHash, createdAt: now },
        select: { id: true },
      });
      return { kind: 'ok' as const, messageId: message.id, expiresAt };
    });
  }

  /**
   * Check a code. Every try counts, right or wrong, before the comparison, so two guesses sent at
   * once cannot share one attempt. On success the number is attached and the reward is paid in the
   * same transaction, once per account ever (the ledger key says so).
   */
  async function verifyCode(input: { userId: string; codeHash: string; now: Date; maxAttempts: number; reward: number }): Promise<VerificationCheck> {
    const { userId, now } = input;
    try {
      return await db.$transaction(async (tx) => {
        const rows = await tx.$queryRaw<Array<{ phone_e164: string; code_hash: string; attempts: number; expires_at: Date }>>`
          UPDATE phone_verifications SET attempts = attempts + 1 WHERE user_id = ${userId}
          RETURNING phone_e164, code_hash, attempts, expires_at`;
        const row = rows[0];
        if (!row) return { kind: 'none' as const };
        if (row.expires_at <= now) return { kind: 'expired' as const };
        if (row.attempts > input.maxAttempts) return { kind: 'locked' as const };
        const stored = Buffer.from(row.code_hash);
        const given = Buffer.from(input.codeHash);
        if (stored.length !== given.length || !timingSafeEqual(stored, given)) {
          return { kind: 'wrong' as const, left: input.maxAttempts - row.attempts };
        }
        await tx.phoneVerification.delete({ where: { userId } });
        if ((await tx.user.count({ where: { phoneE164: row.phone_e164, NOT: { id: userId } } })) > 0) return { kind: 'taken' as const };
        // A deleted account takes no number (a request that began before the deletion ends here).
        const set = await tx.user.updateMany({ where: { id: userId, status: { not: 'deleted' } }, data: { phoneE164: row.phone_e164, phoneVerifiedAt: now } });
        if (set.count === 0) return { kind: 'taken' as const };
        if (input.reward <= 0) return { kind: 'ok' as const, rewarded: 0 };
        const paid = await applyLedger(tx, { userId, delta: input.reward, kind: 'phone.verified', memo: 'Verified your phone', idempotencyKey: 'phone:verified' }, undefined, now);
        return { kind: 'ok' as const, rewarded: paid.kind === 'applied' ? paid.delta : 0 };
      });
    } catch (e) {
      // Two accounts confirming the same number at the same moment: the unique index picks one.
      if (isUniqueViolation(e)) return { kind: 'taken' };
      throw e;
    }
  }

  /** Remove the number. Every switch goes off first, on the record, and any waiting code is dropped. */
  async function removePhone(userId: string, now: Date): Promise<void> {
    await db.$transaction(async (tx) => {
      await allOff(tx, userId, 'phone_removed', now);
      await tx.user.update({ where: { id: userId }, data: { phoneE164: null, phoneVerifiedAt: null, smsMarketingConsentAt: null } });
      await tx.phoneVerification.deleteMany({ where: { userId } });
    });
  }

  async function loadFacts(tx: Tx, input: TextRequestRow): Promise<TextFacts | null> {
    const { userId, category, kind, now } = input;
    const dayAgo = new Date(now.getTime() - DAY_MS);
    const weekAgo = new Date(now.getTime() - 7 * DAY_MS);
    const rows = await tx.$queryRaw<Array<{
      tenant_id: string | null; phone: boolean; stopped: boolean; enabled: boolean; duplicate: boolean; seen_at: Date | null;
      played_at: Date | null; played_day: Date | null; last_of_kind: Date | null; day_category: number; day: number; week: number;
    }>>`
      SELECT
        (SELECT m."tenantId" FROM "Membership" m WHERE m."userId" = u.id AND m.status = 'active' ORDER BY m."createdAt" LIMIT 1) AS tenant_id,
        (u."phoneE164" IS NOT NULL AND u."phoneVerifiedAt" IS NOT NULL) AS phone,
        EXISTS (SELECT 1 FROM text_stops s WHERE s.phone_e164 = u."phoneE164") AS stopped,
        COALESCE(CASE ${category}::text WHEN 'game' THEN p.game WHEN 'event' THEN p.event WHEN 'social' THEN p.social ELSE p.release END, false) AS enabled,
        EXISTS (SELECT 1 FROM text_messages t WHERE t.user_id = u.id AND t.dedupe_key = ${input.dedupeKey}) AS duplicate,
        p.seen_at,
        (SELECT max(g.last_at) FROM game_participation g WHERE g.user_id = u.id) AS played_at,
        (SELECT max(d.day) FROM game_days d WHERE d.user_id = u.id) AS played_day,
        c.last_of_kind, c.day_category, c.day, c.week
      FROM "User" u
      LEFT JOIN text_preferences p ON p.user_id = u.id
      CROSS JOIN LATERAL (
        SELECT
          max(COALESCE(t.sent_at, t.due_at, t.created_at)) FILTER (WHERE t.kind = ${kind}) AS last_of_kind,
          count(*) FILTER (WHERE t.category = ${category} AND (t.status = 'queued' OR COALESCE(t.sent_at, t.due_at) > ${dayAgo}::timestamp))::int AS day_category,
          count(*) FILTER (WHERE t.status = 'queued' OR COALESCE(t.sent_at, t.due_at) > ${dayAgo}::timestamp)::int AS day,
          count(*) FILTER (WHERE t.status = 'queued' OR COALESCE(t.sent_at, t.due_at) > ${weekAgo}::timestamp)::int AS week
        FROM text_messages t
        WHERE t.user_id = u.id AND t.category IN ('game', 'event', 'social', 'release')
          -- What counts against a cap: a text that went, one that is waiting, and one held out for
          -- measurement (so both groups of the comparison live under the same rules).
          AND (t.status IN ('queued', 'sent', 'delivered') OR t.reason = 'holdout')
      ) c
      WHERE u.id = ${userId}`;
    const row = rows[0];
    if (!row) return null;
    // A day row only says "some time that day"; the participation time is exact when there is one.
    const played = [row.played_at, row.played_day].filter((d): d is Date => d !== null).sort((a, b) => b.getTime() - a.getTime())[0] ?? null;
    return {
      tenantId: row.tenant_id,
      phone: row.phone,
      stopped: row.stopped,
      on: row.enabled,
      duplicate: row.duplicate,
      seenAt: row.seen_at,
      playedAt: played,
      lastOfKindAt: row.last_of_kind,
      dayCategory: row.day_category,
      day: row.day,
      week: row.week,
      spend: await spendOf(tx, now),
    };
  }

  /**
   * Ask for a text. Under the player's lock: join a waiting batch if there is one, otherwise load the
   * facts, let the rules decide, and write the row with that decision. A duplicate writes nothing.
   */
  async function request(input: TextRequestRow, decide: (facts: TextFacts) => TextVerdict): Promise<TextOutcome> {
    try {
      return await db.$transaction(async (tx) => {
        await lockUser(tx, input.userId);
        if (input.batch) {
          const { key, name, id } = input.batch;
          // Only a text whose names all have an id behind them: one queued before ids were kept is left as it is.
          const joined = await tx.$executeRaw`
            UPDATE text_messages
            SET names = CASE WHEN ${id}::text = ANY(about) OR cardinality(names) >= 100 THEN names ELSE array_append(names, ${name}::text) END,
                about = CASE WHEN ${id}::text = ANY(about) OR cardinality(names) >= 100 THEN about ELSE array_append(about, ${id}::text) END
            WHERE status = 'queued' AND id = (
              SELECT id FROM text_messages WHERE user_id = ${input.userId} AND status = 'queued' AND batch_key = ${key} AND cardinality(about) = cardinality(names) ORDER BY created_at LIMIT 1)`;
          if (joined > 0) return { status: 'queued' as const };
        }
        const facts = await loadFacts(tx, input);
        if (!facts) return { status: 'suppressed' as const, reason: 'no_phone' };
        const verdict = decide(facts);
        if (verdict.reason === 'duplicate') return { status: verdict.status, reason: verdict.reason };
        const queued = verdict.status === 'queued';
        await tx.textMessage.create({
          data: {
            userId: input.userId,
            tenantId: facts.tenantId,
            category: input.category,
            kind: input.kind,
            status: verdict.status,
            reason: verdict.reason ?? null,
            dedupeKey: verdict.keyed ? input.dedupeKey : null,
            significance: input.significance,
            expiresAt: input.expiresAt ?? null,
            dueAt: verdict.dueAt ?? null,
            createdAt: input.now,
            // Only a text that will be sent keeps its words and gets a link.
            ...(queued
              ? { body: input.body, path: input.path, linkCode: randomBytes(5).toString('hex'), batchKey: input.batch?.key ?? null, names: input.batch ? [input.batch.name] : [], about: input.batch ? [input.batch.id] : [] }
              : {}),
          },
        });
        return { status: verdict.status, ...(verdict.reason ? { reason: verdict.reason } : {}) };
      });
    } catch (e) {
      // ponytail: a link-code collision (10 hex characters) would land here too and drop that one text.
      if (isUniqueViolation(e)) return { status: 'suppressed', reason: 'duplicate' };
      throw e;
    }
  }

  /** Waiting texts whose moment has passed are never sent. */
  async function expire(now: Date): Promise<number> {
    const res = await db.textMessage.updateMany({ where: { status: 'queued', expiresAt: { lte: now } }, data: { status: 'expired' } });
    return res.count;
  }

  /**
   * Take the next due text, hold its row lock while `handle` sends it, and record what happened.
   * SKIP LOCKED means a second dispatcher takes a different row or none: no text is sent twice.
   * Returns null when nothing is due.
   */
  async function sendNext(now: Date, handle: (text: DueText) => Promise<SendResult>): Promise<{ result: SendResult; userId: string | null; failures: number } | null> {
    return db.$transaction(
      async (tx) => {
        const rows = await tx.$queryRaw<Array<{
          id: string; user_id: string | null; tenant_id: string | null; category: string; kind: string; body: string | null; link_code: string | null;
          names: string[] | null; about: string[] | null; attempts: number; phone: string | null; stopped: boolean; enabled: boolean; hinted_at: Date | null;
        }>>`
          SELECT t.id, t.user_id, t.tenant_id, t.category, t.kind, t.body, t.link_code, t.names, t.about, t.attempts,
            CASE WHEN u."phoneVerifiedAt" IS NOT NULL THEN u."phoneE164" END AS phone,
            EXISTS (SELECT 1 FROM text_stops s WHERE s.phone_e164 = u."phoneE164") AS stopped,
            COALESCE(CASE t.category WHEN 'game' THEN p.game WHEN 'event' THEN p.event WHEN 'social' THEN p.social WHEN 'release' THEN p.release END, false) AS enabled,
            p.hinted_at
          FROM text_messages t
          LEFT JOIN "User" u ON u.id = t.user_id
          LEFT JOIN text_preferences p ON p.user_id = t.user_id
          WHERE t.status = 'queued' AND t.due_at <= ${now}::timestamp
          ORDER BY t.significance DESC, t.due_at, t.id
          LIMIT 1
          FOR UPDATE OF t SKIP LOCKED`;
        const row = rows[0];
        if (!row) return null;
        // A name whose account was deleted while the text waited is never sent, even one written after
        // the deletion by a request that was already under way.
        const about = row.about?.length === row.names?.length ? (row.about ?? []) : [];
        const gone = about.length === 0 ? [] : (await tx.user.findMany({ where: { id: { in: about }, status: 'deleted' }, select: { id: true } })).map((u) => u.id);
        const names = (row.names ?? []).filter((_, i) => !gone.includes(about[i] ?? ''));
        if (gone.length > 0 && names.length === 0) {
          await tx.textMessage.update({ where: { id: row.id }, data: { status: 'expired', names: [], about: [] } });
          return { result: { kind: 'suppressed', reason: 'sender_gone' }, userId: row.user_id, failures: 0 };
        }
        // Held through the send, so a text sent at once waits and then sees this one's cost.
        await lockBudget(tx);
        const result = await handle({
          id: row.id, userId: row.user_id, tenantId: row.tenant_id, category: row.category, kind: row.kind, body: row.body ?? '',
          linkCode: row.link_code ?? '', names, attempts: row.attempts, phone: row.phone, stopped: row.stopped, on: row.enabled,
          hintedAt: row.hinted_at, spend: await spendOf(tx, now),
        });
        const where = { id: row.id };
        let failures = 0;
        switch (result.kind) {
          case 'sent':
            await tx.textMessage.update({
              where,
              data: { status: 'sent', providerId: result.providerId, sentAt: now, body: result.text, errorCode: null, costMicros: { increment: result.costMicros }, attempts: { increment: 1 } },
            });
            if (result.hinted && row.user_id) await tx.textPreference.updateMany({ where: { userId: row.user_id }, data: { hintedAt: now } });
            break;
          case 'wait':
            await tx.textMessage.update({ where, data: { dueAt: result.dueAt } });
            break;
          case 'retry':
            await tx.textMessage.update({ where, data: { dueAt: result.dueAt, errorCode: result.errorCode, attempts: { increment: 1 } } });
            break;
          case 'failed':
            await tx.textMessage.update({ where, data: { status: 'failed', reason: 'send_failed', errorCode: result.errorCode, attempts: { increment: 1 } } });
            if (result.permanent && row.user_id) failures = await countFailure(tx, row.user_id);
            break;
          case 'suppressed':
            await tx.textMessage.update({ where, data: { status: 'suppressed', reason: result.reason } });
            break;
        }
        return { result, userId: row.user_id, failures };
      },
      // The provider call happens inside: allow for its 10 second timeout.
      { timeout: 30_000, maxWait: 10_000 },
    );
  }

  async function countFailure(conn: Conn, userId: string): Promise<number> {
    const rows = await conn.$queryRaw<Array<{ failures: number }>>`UPDATE text_preferences SET failures = failures + 1 WHERE user_id = ${userId} RETURNING failures`;
    return rows[0]?.failures ?? 0;
  }

  /**
   * The row for a text sent at once (a reply to STOP or HELP, the opt-in confirmation), written only
   * if `fits` the spend. The row reserves its estimated cost until `finishDirect` settles it. Null: no room.
   */
  async function createDirect(
    input: { userId: string | null; tenantId: string | null; kind: string; toHash: string; costMicros: number; now: Date },
    fits: (spend: TextSpend) => boolean,
  ): Promise<string | null> {
    return db.$transaction(
      async (tx) => {
        await lockBudget(tx);
        if (!fits(await spendOf(tx, input.now))) return null;
        const row = await tx.textMessage.create({
          data: { userId: input.userId, tenantId: input.tenantId, category: 'service', kind: input.kind, status: 'sending', toHash: input.toHash, costMicros: input.costMicros, createdAt: input.now },
          select: { id: true },
        });
        return row.id;
      },
      // The dispatcher holds the budget lock through one provider call (10 second timeout).
      // ponytail: a process that dies mid-send keeps its reservation until the day (or month) turns.
      { timeout: 30_000, maxWait: 10_000 },
    );
  }

  /** What became of a text sent at once. A verification code's words are never kept. */
  async function finishDirect(id: string, result: { providerId: string; costMicros: number; body?: string } | { errorCode: string }, now: Date): Promise<void> {
    await db.textMessage.update({
      where: { id },
      data: 'providerId' in result
        ? { status: 'sent', providerId: result.providerId, costMicros: result.costMicros, sentAt: now, body: result.body ?? null, attempts: 1 }
        : { status: 'failed', reason: 'send_failed', errorCode: result.errorCode, costMicros: 0, attempts: 1 },
    });
  }

  /** How many replies went to this number since `since` (a cap on answering HELP over and over). */
  async function repliesTo(toHash: string, since: Date): Promise<number> {
    return db.textMessage.count({ where: { category: 'service', toHash, createdAt: { gt: since } } });
  }

  async function spend(now: Date): Promise<TextSpend> {
    return spendOf(db, now);
  }

  /** True the first time a provider event id is seen. */
  async function claimEvent(id: string, now: Date): Promise<boolean> {
    const res = await db.textWebhookEvent.createMany({ data: [{ id, receivedAt: now }], skipDuplicates: true });
    return res.count === 1;
  }

  /** Handling failed: forget the event so the provider's retry is processed. */
  async function releaseEvent(id: string): Promise<void> {
    await db.textWebhookEvent.deleteMany({ where: { id } });
  }

  /**
   * A delivery receipt. Delivered clears the player's failure count; a failure the carrier calls
   * permanent adds to it. Returns the count so the caller can turn texts off at three.
   */
  async function receipt(input: { providerId: string; delivered: boolean; errorCode?: string; permanent?: boolean; now: Date }): Promise<{ userId: string | null; failures: number } | null> {
    const row = await db.textMessage.findFirst({ where: { providerId: input.providerId }, select: { id: true, userId: true, category: true, status: true } });
    if (!row) return null;
    const counts = row.userId !== null && row.category !== 'verify';
    if (input.delivered) {
      if (row.status === 'delivered') return { userId: row.userId, failures: 0 };
      await db.textMessage.update({ where: { id: row.id }, data: { status: 'delivered', deliveredAt: input.now, reason: null } });
      if (counts && row.userId) await db.textPreference.updateMany({ where: { userId: row.userId }, data: { failures: 0 } });
      return { userId: row.userId, failures: 0 };
    }
    // A late failure never overwrites a delivery, and is counted once.
    const changed = await db.textMessage.updateMany({ where: { id: row.id, status: 'sent' }, data: { status: 'failed', reason: 'undelivered', errorCode: input.errorCode ?? null } });
    const failures = changed.count === 1 && counts && input.permanent && row.userId ? await countFailure(db, row.userId) : 0;
    return { userId: row.userId, failures };
  }

  /**
   * The phone said STOP. The number goes on the stop list (whoever holds it), its account's switches
   * all go off on the record, and the last text sent in the past day is marked as the one that was
   * answered with a STOP. `fresh` is false when it was already stopped: then nothing is confirmed twice.
   */
  async function stop(phone: string, now: Date): Promise<{ fresh: boolean; userId: string | null; tenantId: string | null }> {
    return db.$transaction(async (tx) => {
      const made = await tx.textStop.createMany({ data: [{ phoneE164: phone, stoppedAt: now }], skipDuplicates: true });
      const owner = await ownerOf(tx, phone);
      if (owner) {
        await allOff(tx, owner.userId, 'stop_keyword', now);
        await tx.$executeRaw`
          UPDATE text_messages SET stopped_at = ${now}::timestamp
          WHERE stopped_at IS NULL AND id = (
            SELECT id FROM text_messages
            WHERE user_id = ${owner.userId} AND sent_at > ${new Date(now.getTime() - DAY_MS)}::timestamp AND category IN ('game', 'event', 'social', 'release')
            ORDER BY sent_at DESC LIMIT 1)`;
      }
      return { fresh: made.count === 1, userId: owner?.userId ?? null, tenantId: owner?.tenantId ?? null };
    });
  }

  /** The phone said START: texts are allowed again. Nothing is turned on. */
  async function start(phone: string): Promise<{ cleared: boolean; userId: string | null; tenantId: string | null }> {
    const gone = await db.textStop.deleteMany({ where: { phoneE164: phone } });
    const owner = await ownerOf(db, phone);
    return { cleared: gone.count === 1, userId: owner?.userId ?? null, tenantId: owner?.tenantId ?? null };
  }

  async function owner(phone: string): Promise<{ userId: string; tenantId: string | null } | null> {
    return ownerOf(db, phone);
  }

  /** A tracked link was opened: keep the first time, answer with the path it stands for. */
  async function click(code: string, now: Date): Promise<string | null> {
    const rows = await db.$queryRaw<Array<{ path: string | null }>>`
      UPDATE text_messages SET clicked_at = COALESCE(clicked_at, ${now}::timestamp) WHERE link_code = ${code} RETURNING path`;
    return rows[0]?.path ?? null;
  }

  /**
   * Note that a signed-in player made a request. Only players with a preferences row are tracked
   * (nobody else can get a text), and at most one write every five minutes.
   */
  async function seen(userId: string, now: Date): Promise<void> {
    await db.$executeRaw`
      UPDATE text_preferences SET seen_at = ${now}::timestamp
      WHERE user_id = ${userId} AND (seen_at IS NULL OR seen_at < ${new Date(now.getTime() - 300_000)}::timestamp)`;
  }

  async function lastSeen(userId: string): Promise<Date | null> {
    return (await db.textPreference.findUnique({ where: { userId }, select: { seenAt: true } }))?.seenAt ?? null;
  }

  /**
   * Housekeeping, run by the dispatcher about once an hour:
   *  - judge each text that went (or was held out) a day ago: did the player play since?
   *  - forget the words of every text after `keepDays`, and the rows that only say "this player had
   *    texts off" (they are the bulk of the table and say nothing a count of switches does not);
   *  - drop handled provider events and codes nobody used.
   * Consent records are never touched.
   */
  async function sweep(now: Date, keepDays: number): Promise<void> {
    const old = new Date(now.getTime() - keepDays * DAY_MS);
    // ponytail: "since" has no upper bound, so a dispatcher that was down judges over a longer window.
    await db.$executeRaw`
      UPDATE text_messages m SET played = (
        EXISTS (SELECT 1 FROM game_participation g WHERE g.user_id = m.user_id AND g.last_at > COALESCE(m.sent_at, m.due_at))
        OR EXISTS (SELECT 1 FROM game_days d WHERE d.user_id = m.user_id AND d.day > COALESCE(m.sent_at, m.due_at)::date))
      WHERE m.played IS NULL AND m.user_id IS NOT NULL
        AND m.created_at > ${new Date(now.getTime() - 7 * DAY_MS)}::timestamp
        AND m.category IN ('game', 'event', 'social', 'release')
        AND (m.sent_at IS NOT NULL OR m.reason = 'holdout')
        AND COALESCE(m.sent_at, m.due_at) <= ${new Date(now.getTime() - DAY_MS)}::timestamp`;
    await db.textMessage.updateMany({ where: { createdAt: { lt: old }, body: { not: null } }, data: { body: null } });
    await db.textMessage.deleteMany({ where: { createdAt: { lt: old }, status: 'suppressed', reason: { in: ['no_phone', 'stopped', 'category_off'] } } });
    await db.textWebhookEvent.deleteMany({ where: { receivedAt: { lt: new Date(now.getTime() - 30 * DAY_MS) } } });
    await db.phoneVerification.deleteMany({ where: { expiresAt: { lt: new Date(now.getTime() - DAY_MS) } } });
  }

  /** Counts per kind of text for one university. No phone number is anywhere near this query. */
  async function stats(tenantId: string, since: Date): Promise<TextKindStats[]> {
    const [totals, reasons] = await Promise.all([
      db.$queryRaw<Array<{
        kind: string; requested: number; queued: number; sent: number; delivered: number; failed: number; expired: number; clicks: number; stops: number;
        cost_micros: bigint; sent_judged: number; sent_played: number; holdout_judged: number; holdout_played: number;
      }>>`
        SELECT kind,
          count(*)::int AS requested,
          count(*) FILTER (WHERE status = 'queued')::int AS queued,
          count(*) FILTER (WHERE sent_at IS NOT NULL)::int AS sent,
          count(*) FILTER (WHERE status = 'delivered')::int AS delivered,
          count(*) FILTER (WHERE status = 'failed')::int AS failed,
          count(*) FILTER (WHERE status = 'expired')::int AS expired,
          count(*) FILTER (WHERE clicked_at IS NOT NULL)::int AS clicks,
          count(*) FILTER (WHERE stopped_at IS NOT NULL)::int AS stops,
          COALESCE(sum(cost_micros) FILTER (WHERE status <> 'sending'), 0)::bigint AS cost_micros, -- a reservation is not spend yet
          count(*) FILTER (WHERE sent_at IS NOT NULL AND played IS NOT NULL)::int AS sent_judged,
          count(*) FILTER (WHERE sent_at IS NOT NULL AND played)::int AS sent_played,
          count(*) FILTER (WHERE reason = 'holdout' AND played IS NOT NULL)::int AS holdout_judged,
          count(*) FILTER (WHERE reason = 'holdout' AND played)::int AS holdout_played
        FROM text_messages WHERE tenant_id = ${tenantId} AND created_at >= ${since}::timestamp
        GROUP BY kind ORDER BY kind`,
      db.textMessage.groupBy({ by: ['kind', 'reason'], where: { tenantId, createdAt: { gte: since }, status: 'suppressed' }, _count: { _all: true } }),
    ]);
    return totals.map((t) => ({
      kind: t.kind,
      requested: t.requested,
      queued: t.queued,
      sent: t.sent,
      delivered: t.delivered,
      failed: t.failed,
      expired: t.expired,
      suppressed: Object.fromEntries(reasons.filter((r) => r.kind === t.kind).map((r) => [r.reason ?? 'unknown', r._count._all])),
      clicks: t.clicks,
      stops: t.stops,
      costMicros: Number(t.cost_micros),
      sentJudged: t.sent_judged,
      sentPlayed: t.sent_played,
      holdoutJudged: t.holdout_judged,
      holdoutPlayed: t.holdout_played,
    }));
  }

  return {
    state, setCategories, asOnlyDispatcher, turnOff, startVerification, verifyCode, removePhone, request, expire, sendNext, createDirect, finishDirect,
    repliesTo, spend, claimEvent, releaseEvent, receipt, stop, start, owner, click, seen, lastSeen, sweep, stats,
  };
}
