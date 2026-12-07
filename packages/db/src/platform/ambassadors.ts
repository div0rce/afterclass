// @quad/db — campus ambassadors (docs/AMBASSADORS.md). An ambassador is a player whose application
// staff approved for one term at one campus. Their link is their ordinary invite link: nothing here
// records a second kind of invite. What an ambassadorship adds is read off `platform_referrals`:
//
//   a sign-up   an account created through their link between approval and the end of the term
//               (or staff removing them, if that came first)
//   a real one  a sign-up that is not a load-test account and played before that end
//               (its invite qualified, INVITES.md §3)
//
// The bonus for a real one is paid inside the invite's own qualifying transaction (invites.ts), on a
// ledger key naming the invited account, so it is paid once however the plays arrive.
import { Prisma } from '../generated/prisma/client.js';
import type { Db, Tx } from './shared.js';
import { realPlayer } from './shared.js';
import { audit } from './staff.js';
import { applyLedger, grantItem } from './economy.js';
import { notify } from './progress.js';

export type AmbassadorStatus = 'pending' | 'active' | 'declined' | 'removed';

/** The ambassador slice of the reward table (apps/api `rewards.ambassador`). */
export interface AmbassadorRewards {
  /** Tickets for each real sign-up, on top of the invite's own payment. */
  readonly tickets: number;
  /** A catalog item granted with the first real sign-up of a term (kept for good, like any reward). */
  readonly itemId?: string;
  /** Most real sign-ups paid per ambassador per term. The count goes on; the payments stop. */
  readonly termCap: number;
}

export interface AmbassadorRow {
  readonly id: string;
  readonly tenantId: string;
  readonly userId: string;
  readonly term: string;
  readonly termStartsAt: Date;
  readonly termEndsAt: Date;
  readonly status: AmbassadorStatus;
  readonly reason: string;
  readonly appliedAt: Date;
  readonly approvedAt: Date | null;
  readonly decidedAt: Date | null;
}

export interface AmbassadorCounts {
  /** Times their link was opened (whole UTC days from the day of approval to the end of the term). */
  readonly opens: number;
  /** Accounts created through their link in the window. */
  readonly signups: number;
  /** Of those, real players who played before the term ended. */
  readonly played: number;
}

export interface BoardRow {
  readonly userId: string;
  readonly played: number;
}

const SELECT = {
  id: true, tenantId: true, userId: true, term: true, termStartsAt: true, termEndsAt: true, status: true, reason: true,
  appliedAt: true, approvedAt: true, decidedAt: true,
} as const;

const asRow = (r: Omit<AmbassadorRow, 'status'> & { status: string }): AmbassadorRow => ({ ...r, status: r.status as AmbassadorStatus });

/** Where an ambassadorship stops counting: the end of its term, or its removal if that came first. */
const ENDS = Prisma.sql`CASE WHEN a.status = 'removed' AND a.decided_at < a.term_ends_at THEN a.decided_at ELSE a.term_ends_at END`;

/** The same end, for one row read in TypeScript. */
export const countsUntil = (row: Pick<AmbassadorRow, 'status' | 'decidedAt' | 'termEndsAt'>): Date =>
  row.status === 'removed' && row.decidedAt && row.decidedAt < row.termEndsAt ? row.decidedAt : row.termEndsAt;

/**
 * How many real sign-ups an ambassadorship has so far: referred while it was active, not a load-test
 * account, and played before the term ended. The one definition the dashboard, the board, the
 * certificate and the payment cap all use.
 */
function playedSql(where: Prisma.Sql): Prisma.Sql {
  return Prisma.sql`
    SELECT a.user_id AS "userId", a.approved_at AS "approvedAt", count(r.id)::int AS played
    FROM ambassadors a
    LEFT JOIN platform_referrals r
      ON r.referrer_user_id = a.user_id AND r.status = 'qualified'
     AND r.created_at >= a.approved_at AND r.created_at < ${ENDS} AND r.qualified_at < ${ENDS}
     AND ${realPlayer('r.referred_user_id')}
    WHERE ${where}
    GROUP BY a.id`;
}

/** Pay an ambassador for a real sign-up. Runs inside the invite's qualifying transaction, after the
 *  inviter's wallet is locked and the referral flipped to `qualified`. */
export async function payAmbassador(
  tx: Tx,
  input: { tenantId: string; inviterId: string; invitedId: string; referredAt: Date; now: Date; reward: AmbassadorRewards },
): Promise<void> {
  const { reward, now } = input;
  const amb = await tx.ambassador.findFirst({
    where: { tenantId: input.tenantId, userId: input.inviterId, status: 'active', approvedAt: { lte: input.referredAt }, termEndsAt: { gt: input.referredAt } },
    select: { id: true, term: true, termEndsAt: true },
  });
  // Played after the term ended: an invite like any other, no ambassador bonus.
  if (!amb || now >= amb.termEndsAt) return;
  // Never for a load-test account on either side (docs/TESTING.md "Synthetic accounts").
  if ((await tx.user.count({ where: { id: { in: [input.inviterId, input.invitedId] }, isSynthetic: true } })) > 0) return;
  // The cap counts bonuses already paid on this ambassadorship, not today's real sign-ups: a paid
  // account later marked as a load-test one drops out of the count but keeps its payment, so it must
  // not free a slot. The inviter's wallet lock serialises this with every other payment to them.
  const paidSoFar = await tx.ledgerEntry.count({ where: { userId: input.inviterId, kind: 'ambassador.signup', refType: 'ambassador', refId: amb.id } });
  if (paidSoFar >= reward.termCap) return; // a replay of a paid sign-up pays nothing either way
  const paid = reward.tickets > 0 && (await applyLedger(tx, {
    userId: input.inviterId, delta: reward.tickets, kind: 'ambassador.signup', idempotencyKey: `ambassador:signup:${input.invitedId}`,
    refType: 'ambassador', refId: amb.id, memo: 'Ambassador: a student you brought played',
  }, undefined, now)).kind === 'applied';
  const item = reward.itemId ? await tx.item.findUnique({ where: { id: reward.itemId }, select: { id: true, name: true } }) : null;
  const granted = item && (await grantItem(tx, input.inviterId, item.id, 'reward', `ambassador:${amb.term}`)) ? item.name : null;
  if (paid || granted) await notify(tx, input.inviterId, 'ambassador.signup', { tickets: paid ? reward.tickets : 0, ...(granted ? { item: granted } : {}) });
}

export function ambassadors(db: Db) {
  /** A player applies for a term. 'exists' when they already have a record for it, in any state. */
  async function apply(input: { tenantId: string; userId: string; term: string; termStartsAt: Date; termEndsAt: Date; reason: string; now: Date }): Promise<'created' | 'exists'> {
    const made = await db.ambassador.createMany({
      data: [{ tenantId: input.tenantId, userId: input.userId, term: input.term, termStartsAt: input.termStartsAt, termEndsAt: input.termEndsAt, reason: input.reason, appliedAt: input.now }],
      skipDuplicates: true,
    });
    return made.count === 1 ? 'created' : 'exists';
  }

  /** Every term a player applied for at a campus, newest first. */
  async function mine(tenantId: string, userId: string): Promise<AmbassadorRow[]> {
    return (await db.ambassador.findMany({ where: { tenantId, userId }, select: SELECT, orderBy: { termStartsAt: 'desc' } })).map(asRow);
  }

  /** The ambassadorship active at `now`, if any: what the profile badge reads. */
  async function activeAt(tenantId: string, userId: string, now: Date): Promise<AmbassadorRow | null> {
    const row = await db.ambassador.findFirst({ where: { tenantId, userId, status: 'active', termStartsAt: { lte: now }, termEndsAt: { gt: now } }, select: SELECT });
    return row ? asRow(row) : null;
  }

  /** The true numbers of one approved ambassadorship. */
  async function counts(row: AmbassadorRow): Promise<AmbassadorCounts> {
    if (!row.approvedAt) return { opens: 0, signups: 0, played: 0 };
    const ends = countsUntil(row);
    const window = { gte: row.approvedAt, lt: ends };
    const day = (at: Date): Date => new Date(at.toISOString().slice(0, 10));
    const [owner, signups, played] = await Promise.all([
      db.user.findUnique({ where: { id: row.userId }, select: { referralCode: true } }),
      db.platformReferral.count({ where: { referrerUserId: row.userId, createdAt: window, referred: { isSynthetic: false } } }),
      db.$queryRaw<BoardRow[]>(playedSql(Prisma.sql`a.id = ${row.id}`)),
    ]);
    const opens = owner?.referralCode
      ? (await db.dailyCounter.aggregate({
          where: { metric: 'invite_open', tenantId: row.tenantId, key: owner.referralCode, day: { gte: day(row.approvedAt), lt: day(ends) } },
          _sum: { n: true },
        }))._sum.n ?? 0
      : 0;
    return { opens, signups, played: played[0]?.played ?? 0 };
  }

  /**
   * A campus's ambassadors for one term, most real sign-ups first (ties: the earlier approval). Only
   * active ones; a load-test account is never on it.
   */
  async function board(tenantId: string, term: string, limit: number): Promise<BoardRow[]> {
    const rows = await db.$queryRaw<Array<BoardRow & { approvedAt: Date }>>`
      SELECT * FROM (${playedSql(Prisma.sql`a.tenant_id = ${tenantId} AND a.term = ${term} AND a.status = 'active' AND ${realPlayer('a.user_id')}`)}) b
      ORDER BY b.played DESC, b."approvedAt" ASC, b."userId" ASC
      LIMIT ${limit}`;
    return rows.map((r) => ({ userId: r.userId, played: r.played }));
  }

  /** Staff: one campus's applications and ambassadors for one term in one state, oldest application first. */
  async function list(tenantId: string, term: string, status: AmbassadorStatus, limit: number): Promise<AmbassadorRow[]> {
    return (await db.ambassador.findMany({ where: { tenantId, term, status }, select: SELECT, orderBy: [{ appliedAt: 'asc' }, { id: 'asc' }], take: limit })).map(asRow);
  }

  /** Staff: every term a campus has any application for, newest first. */
  async function terms(tenantId: string): Promise<string[]> {
    const rows = await db.ambassador.findMany({ where: { tenantId }, distinct: ['term'], select: { term: true, termStartsAt: true }, orderBy: { termStartsAt: 'desc' } });
    return rows.map((r) => r.term);
  }

  /**
   * Staff decide: approve or decline a pending application, or remove an active ambassador. One
   * transaction with the staff record and the player's notification. False when the row is not at
   * this campus or not in a state the action applies to (so a double click acts once).
   */
  async function decide(input: { tenantId: string; id: string; action: 'approve' | 'decline' | 'remove'; byUserId: string; reason: string | null; now: Date }): Promise<AmbassadorRow | null> {
    const from: AmbassadorStatus = input.action === 'remove' ? 'active' : 'pending';
    const to: AmbassadorStatus = input.action === 'approve' ? 'active' : input.action === 'decline' ? 'declined' : 'removed';
    return db.$transaction(async (tx) => {
      const changed = await tx.ambassador.updateMany({
        // An application for a term that is over can only be declined.
        where: { id: input.id, tenantId: input.tenantId, status: from, ...(to === 'active' ? { termEndsAt: { gt: input.now } } : {}) },
        data: { status: to, decidedAt: input.now, decidedByUserId: input.byUserId, ...(to === 'active' ? { approvedAt: input.now } : {}) },
      });
      if (changed.count === 0) return null;
      const row = asRow(await tx.ambassador.findUniqueOrThrow({ where: { id: input.id }, select: SELECT }));
      await audit(tx, {
        tenantId: input.tenantId, actorId: input.byUserId, action: `ambassador.${input.action}`, targetType: 'player', targetId: row.userId,
        details: { term: row.term, ...(input.reason ? { reason: input.reason } : {}) },
      });
      await notify(tx, row.userId, `ambassador.${to === 'active' ? 'approved' : to}`, { term: row.term });
      return row;
    });
  }

  return { apply, mine, activeAt, counts, board, list, terms, decide };
}

