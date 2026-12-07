// @quad/db — competitive events. Every change to an event, its entries or its bracket runs in one
// transaction that first locks the event's row (`locked`), so capacity can never be oversold, a
// bracket is never rewritten by two reports at once, and results are made final exactly once.
//
// The caller decides WHAT changes (it holds the rules: state from the clock, bracket math, ranks);
// this file makes sure it happens atomically, and hands the caller only operations bound to that
// transaction. Prizes go through `applyLedger` and `grantItem` like every other ticket and item.
import type { Prisma } from '../generated/prisma/client.js';
import type { Conn, Db, Tx } from './shared.js';
import { ROSTERS, isUniqueViolation } from './shared.js';
import { applyLedger, grantItem, lockWallets, type LedgerInput, type LedgerResult } from './economy.js';
import { notify } from './progress.js';
import { audit, type StaffActionInput } from './staff.js';

const EVENT_SELECT = {
  id: true, tenantId: true, slug: true, gameId: true, title: true, description: true, format: true, entryKind: true, status: true,
  registrationOpensAt: true, registrationClosesAt: true, startsAt: true, endsAt: true, capacity: true, eligibility: true, prizes: true,
  major: true, inviteOnly: true, finalizedAt: true, seededAt: true, remindedAt: true, startedAt: true, rosteredAt: true, publishedAt: true, createdAt: true,
} as const;

export interface EventRow {
  readonly id: string;
  readonly tenantId: string;
  readonly slug: string;
  readonly gameId: string | null;
  readonly title: string;
  readonly description: string;
  readonly format: string;
  readonly entryKind: string;
  /** draft | published | cancelled | completed. Where a published event stands is a matter of time. */
  readonly status: string;
  readonly registrationOpensAt: Date;
  readonly registrationClosesAt: Date;
  readonly startsAt: Date;
  readonly endsAt: Date;
  readonly capacity: number | null;
  readonly eligibility: unknown;
  readonly prizes: unknown;
  readonly major: boolean;
  /** Entering takes an access code. */
  readonly inviteOnly: boolean;
  readonly finalizedAt: Date | null;
  readonly seededAt: Date | null;
  readonly remindedAt: Date | null;
  readonly startedAt: Date | null;
  readonly rosteredAt: Date | null;
  readonly publishedAt: Date | null;
  readonly createdAt: Date;
}

/** What staff define. Money is not on this list: both money columns stay at their default, 0. */
export interface EventDefinition {
  readonly title: string;
  readonly description: string;
  readonly format: string;
  readonly entryKind: string;
  readonly gameId: string | null;
  readonly registrationOpensAt: Date;
  readonly registrationClosesAt: Date;
  readonly startsAt: Date;
  readonly endsAt: Date;
  readonly capacity: number | null;
  readonly eligibility: Record<string, unknown>;
  readonly scoring: Record<string, unknown>;
  readonly prizes: ReadonlyArray<Record<string, unknown>>;
  readonly major: boolean;
  readonly inviteOnly: boolean;
}

export interface EventEntryRow {
  readonly id: string;
  readonly userId: string | null;
  readonly guildId: string | null;
  readonly registeredByUserId: string;
  readonly status: string;
  readonly seed: number | null;
  readonly score: number | null;
  readonly rank: number | null;
  readonly note: string | null;
  /** The access code it came in with, in an invite-only event. */
  readonly accessCodeId: string | null;
  readonly createdAt: Date;
}

/** An invite-only event's access code. The code itself is never stored, only its hash. */
export interface EventAccessCodeRow {
  readonly id: string;
  readonly maxUses: number;
  readonly uses: number;
  readonly expiresAt: Date;
  readonly revokedAt: Date | null;
  readonly createdAt: Date;
}

export interface EventMatchRow {
  readonly round: number;
  readonly slot: number;
  readonly entryAId: string | null;
  readonly entryBId: string | null;
  readonly winnerEntryId: string | null;
  readonly scoreA: number | null;
  readonly scoreB: number | null;
  readonly status: string;
  readonly reportedByUserId: string | null;
  readonly reportedAt: Date | null;
}

const ENTRY_SELECT = { id: true, userId: true, guildId: true, registeredByUserId: true, status: true, seed: true, score: true, rank: true, note: true, accessCodeId: true, createdAt: true } as const;
const CODE_SELECT = { id: true, maxUses: true, uses: true, expiresAt: true, revokedAt: true, createdAt: true } as const;
const MATCH_SELECT = { round: true, slot: true, entryAId: true, entryBId: true, winnerEntryId: true, scoreA: true, scoreB: true, status: true, reportedByUserId: true, reportedAt: true } as const;

const json = (value: unknown): Prisma.InputJsonValue => value as Prisma.InputJsonValue;

function definitionData(def: EventDefinition) {
  return { ...def, eligibility: json(def.eligibility), scoring: json(def.scoring), prizes: json(def.prizes) };
}

/** Everything a caller may do to one event while its row is locked. Bound to that transaction. */
export interface EventSession {
  readonly event: EventRow;
  /** The locked transaction, for reads other repositories make (standings at finalize). */
  readonly conn: Tx;
  entries(): Promise<EventEntryRow[]>;
  matches(): Promise<EventMatchRow[]>;
  /** A new entry, or a withdrawn one entered again (keeping the access code it first came in with). */
  putEntry(who: { userId: string } | { guildId: string }, registeredByUserId: string, accessCodeId?: string): Promise<string>;
  /** The event's access codes, newest first. */
  codes(): Promise<EventAccessCodeRow[]>;
  /** The code with this hash, if the event has one. */
  codeByHash(codeHash: string): Promise<EventAccessCodeRow | null>;
  addCode(data: { codeHash: string; maxUses: number; expiresAt: Date; createdByUserId: string }): Promise<EventAccessCodeRow>;
  /** Count one use. False when it is used up, expired or revoked: nothing changes then. */
  useCode(id: string, now: Date): Promise<boolean>;
  revokeCode(id: string, now: Date): Promise<boolean>;
  setEntry(id: string, data: { status?: string; seed?: number | null; score?: number | null; rank?: number | null; note?: string | null }): Promise<void>;
  /** Replace the whole bracket. */
  saveMatches(matches: readonly EventMatchRow[]): Promise<void>;
  set(data: Partial<EventDefinition> & { status?: string; finalizedAt?: Date; seededAt?: Date; publishedAt?: Date }): Promise<void>;
  /** Freeze every entry's final score and rank in one statement. */
  setResults(rows: ReadonlyArray<{ id: string; score: number | null; rank: number | null }>): Promise<void>;
  /** The guild this player is in, their role there, and whether the guild is in good standing. */
  guildOf(userId: string): Promise<{ guildId: string; role: string; active: boolean } | null>;
  /** The players a guild entry puts in the event (see `ROSTERS`). */
  members(entryId: string): Promise<string[]>;
  /**
   * Store every guild entry's roster as it stands now (members who joined by the close), once:
   * later calls change nothing. Taken when registration has closed; before the close it does nothing.
   */
  storeRosters(now: Date): Promise<void>;
  pay(input: LedgerInput, now: Date): Promise<LedgerResult>;
  /**
   * Before paying several prizes: lock the prize items (key share, what a grant takes), then the
   * wallets, each in id order. Items before wallets is the order a purchase and a take-down use too.
   */
  lockPrizes(itemIds: readonly string[], userIds: readonly string[]): Promise<void>;
  /** False when it was already owned, or the item has since been removed from the catalog. */
  grant(userId: string, itemId: string, refId: string): Promise<boolean>;
  notify(userId: string, type: string, data: Record<string, unknown>): Promise<void>;
  audit(entry: StaffActionInput): Promise<void>;
}

function session(tx: Tx, event: EventRow): EventSession {
  return {
    event,
    conn: tx,
    entries: () => tx.eventEntry.findMany({ where: { eventId: event.id }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], select: ENTRY_SELECT }),
    matches: () => tx.eventMatch.findMany({ where: { eventId: event.id }, orderBy: [{ round: 'asc' }, { slot: 'asc' }], select: MATCH_SELECT }),
    async putEntry(who, registeredByUserId, accessCodeId) {
      const where = 'userId' in who ? { eventId_userId: { eventId: event.id, userId: who.userId } } : { eventId_guildId: { eventId: event.id, guildId: who.guildId } };
      const fresh = { status: 'registered', registeredByUserId, note: null, seed: null, score: null, rank: null, ...(accessCodeId ? { accessCodeId } : {}) };
      const row = await tx.eventEntry.upsert({ where, create: { eventId: event.id, ...who, ...fresh }, update: fresh, select: { id: true } });
      return row.id;
    },
    codes: () => tx.eventAccessCode.findMany({ where: { eventId: event.id }, orderBy: [{ createdAt: 'desc' }, { id: 'asc' }], select: CODE_SELECT }),
    codeByHash: (codeHash) => tx.eventAccessCode.findUnique({ where: { eventId_codeHash: { eventId: event.id, codeHash } }, select: CODE_SELECT }),
    addCode: (data) => tx.eventAccessCode.create({ data: { eventId: event.id, ...data }, select: CODE_SELECT }),
    async useCode(id, now) {
      // Under the event's lock already; the conditions (and the table's CHECK) hold even without it.
      const done = await tx.$executeRaw`
        UPDATE event_access_codes SET uses = uses + 1
        WHERE id = ${id} AND event_id = ${event.id} AND revoked_at IS NULL AND expires_at > ${now} AND uses < max_uses`;
      return done === 1;
    },
    async revokeCode(id, now) {
      const done = await tx.eventAccessCode.updateMany({ where: { id, eventId: event.id, revokedAt: null }, data: { revokedAt: now } });
      return done.count === 1;
    },
    async setEntry(id, data) {
      await tx.eventEntry.updateMany({ where: { id, eventId: event.id }, data });
    },
    async saveMatches(matches) {
      await tx.eventMatch.deleteMany({ where: { eventId: event.id } });
      if (matches.length > 0) await tx.eventMatch.createMany({ data: matches.map((m) => ({ ...m, eventId: event.id })) });
    },
    async set(data) {
      const { eligibility, scoring, prizes, ...rest } = data;
      await tx.event.update({
        where: { id: event.id },
        data: { ...rest, ...(eligibility ? { eligibility: json(eligibility) } : {}), ...(scoring ? { scoring: json(scoring) } : {}), ...(prizes ? { prizes: json(prizes) } : {}) },
      });
    },
    async setResults(rows) {
      if (rows.length === 0) return;
      await tx.$executeRaw`
        UPDATE event_entries e SET score = r.score, rank = r.rank
        FROM unnest(${rows.map((r) => r.id)}::text[], ${rows.map((r) => r.score)}::int[], ${rows.map((r) => r.rank)}::int[]) AS r(id, score, rank)
        WHERE e.id = r.id AND e.event_id = ${event.id}`;
    },
    async guildOf(userId) {
      const row = await tx.guildMember.findUnique({ where: { tenantId_userId: { tenantId: event.tenantId, userId } }, select: { guildId: true, role: true, guild: { select: { status: true } } } });
      return row ? { guildId: row.guildId, role: row.role, active: row.guild.status === 'active' } : null;
    },
    async members(entryId) {
      const rows = await tx.$queryRaw<Array<{ user_id: string }>>`SELECT r.user_id FROM ${ROSTERS} r WHERE r.entry_id = ${entryId} ORDER BY r.user_id`;
      return rows.map((r) => r.user_id);
    },
    async storeRosters(now) {
      // Not before the close: a refused early finalize must not end registration.
      if (now < event.registrationClosesAt) return;
      const done = await tx.event.updateMany({ where: { id: event.id, rosteredAt: null }, data: { rosteredAt: now } });
      if (done.count === 0) return;
      // Every guild entry, whatever its status: one put back later keeps the roster it had.
      await tx.$executeRaw`
        INSERT INTO event_entry_members (entry_id, user_id)
        SELECT e.id, gm.user_id FROM event_entries e JOIN events ev ON ev.id = e.event_id
        JOIN guild_members gm ON gm.guild_id = e.guild_id AND gm.joined_at <= ev.registration_closes_at
        WHERE e.event_id = ${event.id}
        ON CONFLICT DO NOTHING`;
    },
    pay: (input, now) => applyLedger(tx, input, undefined, now),
    async lockPrizes(itemIds, userIds) {
      if (itemIds.length > 0) await tx.$queryRaw`SELECT 1 FROM items WHERE id = ANY(${[...new Set(itemIds)]}::text[]) ORDER BY id FOR KEY SHARE`;
      await lockWallets(tx, userIds);
    },
    async grant(userId, itemId, refId) {
      const item = await tx.item.findUnique({ where: { id: itemId }, select: { status: true } });
      return item !== null && item.status !== 'removed' && grantItem(tx, userId, itemId, 'reward', refId);
    },
    notify: (userId, type, data) => notify(tx, userId, type, data),
    audit: (entry) => audit(tx, { tenantId: event.tenantId, ...entry }),
  };
}

export function events(db: Db) {
  /**
   * A university's events, newest start first, each with how many entries stand. Drafts, and drafts
   * cancelled before they were ever published, only when asked.
   */
  async function list(tenantId: string, drafts: boolean): Promise<Array<EventRow & { entries: number }>> {
    const rows = await db.event.findMany({
      where: { tenantId, ...(drafts ? {} : { status: { not: 'draft' }, NOT: { status: 'cancelled', publishedAt: null } }) },
      orderBy: [{ startsAt: 'desc' }, { id: 'asc' }],
      take: 200,
      select: { ...EVENT_SELECT, _count: { select: { entries: { where: { status: 'registered' } } } } },
    });
    return rows.map(({ _count, ...row }) => ({ ...row, entries: _count.entries }));
  }

  async function bySlug(tenantId: string, slug: string): Promise<EventRow | null> {
    return db.event.findUnique({ where: { tenantId_slug: { tenantId, slug } }, select: EVENT_SELECT });
  }

  async function entries(eventId: string): Promise<EventEntryRow[]> {
    return db.eventEntry.findMany({ where: { eventId }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], select: ENTRY_SELECT });
  }

  async function matches(eventId: string): Promise<EventMatchRow[]> {
    return db.eventMatch.findMany({ where: { eventId }, orderBy: [{ round: 'asc' }, { slot: 'asc' }], select: MATCH_SELECT });
  }

  /** The events among these the player is entered in, themselves or through their guild. */
  async function enteredBy(tenantId: string, userId: string, eventIds: readonly string[]): Promise<Set<string>> {
    if (eventIds.length === 0) return new Set();
    const guild = await db.guildMember.findUnique({ where: { tenantId_userId: { tenantId, userId } }, select: { guildId: true } });
    const rows = await db.eventEntry.findMany({
      where: { eventId: { in: [...eventIds] }, status: 'registered', OR: [{ userId }, ...(guild ? [{ guildId: guild.guildId }] : [])] },
      select: { eventId: true },
    });
    return new Set(rows.map((r) => r.eventId));
  }

  /** A new draft. Null when the university already has an event at that address. */
  async function create(tenantId: string, slug: string, createdByUserId: string, def: EventDefinition, label: string): Promise<EventRow | null> {
    try {
      return await db.$transaction(async (tx) => {
        const row = await tx.event.create({ data: { tenantId, slug, createdByUserId, status: 'draft', ...definitionData(def) }, select: EVENT_SELECT });
        await audit(tx, { tenantId, actorId: createdByUserId, action: 'event.create', targetType: 'event', targetId: row.id, details: { label } });
        return row;
      });
    } catch (e) {
      if (isUniqueViolation(e)) return null;
      throw e;
    }
  }

  /**
   * Run `work` with the event's row locked, in one transaction. Null when there is no such event.
   * `work` must use only the session it is given: another query on the pool while the lock is held
   * could wait on a connection the lock's own queue is holding.
   */
  async function locked<T>(tenantId: string, slug: string, work: (s: EventSession) => Promise<T>): Promise<T | null> {
    return db.$transaction(
      async (tx) => {
        const found = await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM events WHERE tenant_id = ${tenantId} AND slug = ${slug} FOR UPDATE`;
        if (!found[0]) return null;
        const event = await tx.event.findUniqueOrThrow({ where: { id: found[0].id }, select: EVENT_SELECT });
        return work(session(tx, event));
      },
      { timeout: 30_000, maxWait: 20_000 },
    );
  }

  /** Published events with a timed step still to take: rosters to store, a bracket to draw, a reminder to ask for, a start to announce. */
  async function due(now: Date, remindBefore: Date, tenantId?: string): Promise<EventRow[]> {
    return db.event.findMany({
      where: {
        status: 'published',
        ...(tenantId ? { tenantId } : {}),
        OR: [
          { rosteredAt: null, registrationClosesAt: { lte: now } },
          { format: 'bracket', seededAt: null, registrationClosesAt: { lte: now } },
          { startedAt: null, startsAt: { lte: now } },
          { major: true, remindedAt: null, startsAt: { gt: now, lte: remindBefore } },
        ],
      },
      orderBy: { startsAt: 'asc' },
      take: 50,
      select: EVENT_SELECT,
    });
  }

  /**
   * Take a once-only step: run `work`, then mark the step taken, in one transaction. A pass that
   * fails leaves the step open for the next one; one that finds another pass on it moves on. `work`
   * gets the event's players and a way to write their notices that commits with the mark.
   */
  const LOST = new Error('the event changed while the step ran');
  async function once(
    eventId: string,
    step: 'remindedAt' | 'startedAt',
    now: Date,
    work: (players: string[], notify: (userIds: readonly string[], type: string, data: Record<string, unknown>) => Promise<void>) => Promise<void>,
  ): Promise<boolean> {
    // ponytail: the transaction stays open while `work` runs (a text request per player); past a few
    // thousand players, queue the requests in a table and let the pass mark the step at once.
    return db.$transaction(
      async (tx) => {
        // Not the event's row lock: staff changes go on while this runs, and a second pass skips rather than waits.
        const [mine] = await tx.$queryRaw<Array<{ ok: boolean }>>`SELECT pg_try_advisory_xact_lock(hashtext(${`event:${eventId}:${step}`})) AS ok`;
        if (!mine?.ok) return false;
        const open = await tx.event.count({ where: { id: eventId, status: 'published', [step]: null } });
        if (open === 0) return false;
        await work(await players(eventId, tx), async (userIds, type, data) => {
          if (userIds.length > 0) await tx.notification.createMany({ data: userIds.map((userId) => ({ userId, type, data: data as object })) });
        });
        // The count above took no lock: a cancel that committed since then rolls the notices back.
        const marked = await tx.event.updateMany({ where: { id: eventId, status: 'published', [step]: null }, data: { [step]: now } });
        if (marked.count === 0) throw LOST;
        return true;
      },
      { timeout: 120_000, maxWait: 20_000 },
    ).catch((err: unknown) => {
      if (err === LOST) return false;
      throw err;
    });
  }

  /** Everyone in an event: each solo entrant, and every player an entered guild puts in it (see `ROSTERS`). */
  async function players(eventId: string, conn: Conn = db): Promise<string[]> {
    const rows = await conn.$queryRaw<Array<{ id: string }>>`
      SELECT e.user_id AS id FROM event_entries e WHERE e.event_id = ${eventId} AND e.status = 'registered' AND e.user_id IS NOT NULL
      UNION
      SELECT r.user_id FROM event_entries e JOIN ${ROSTERS} r ON r.entry_id = e.id
      WHERE e.event_id = ${eventId} AND e.status = 'registered'`;
    return rows.map((r) => r.id);
  }

  return { list, bySlug, entries, matches, enteredBy, create, locked, due, once, players };
}
