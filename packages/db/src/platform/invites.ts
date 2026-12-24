// @quad/db — invitations: who brought whom, and what it earns (docs/INVITES.md).
//
// Two independent records:
//   platform_referrals  a NEW account's one inviter, for good (unique on the invited account)
//   game_referrals      who brought a player into one season of one game (unique per game, season
//                       and invited player, so it starts over with every season)
// A row is `pending` from the moment the link is followed and becomes `qualified` exactly once, when
// the invited player plays; `void` means it can never count. Whoever flips the row pays for it in the
// same transaction, on ledger keys that name the payment, so a replay or a race pays nothing twice.
import type { Conn, Db, Tx } from './shared.js';
import { applyLedger, grantItem, lockWallets } from './economy.js';
import { notify } from './progress.js';
import { payAmbassador, type AmbassadorRewards } from './ambassadors.js';

/**
 * Most invites one player's links may start in any 24 hours, counted per kind. Past it the invited
 * player still signs in and plays; the link just earns nothing more until the window moves on.
 */
export const INVITES_PER_DAY = 30;

/** How many invited players the overview lists (the numbers always count everyone). */
const LIST_MAX = 100;
const DAY_MS = 24 * 60 * 60 * 1000;
/** A season's reward lasts as long as its season: the row is tied to the season, not to a date. */
const SEASON_LONG = new Date('9999-12-31T00:00:00.000Z');
const LIVE = { in: ['pending', 'qualified'] };

/** The slice of the reward table invites read (apps/api `rewards.referral`). */
export interface InviteRewards {
  readonly referrer: number;
  readonly referred: number;
  readonly milestones: ReadonlyArray<{ readonly count: number; readonly tickets: number; readonly itemId?: string }>;
  readonly gameGoal: number;
  readonly gameTickets: number;
  /** The campus ambassador bonus on a real sign-up (docs/AMBASSADORS.md). Absent: none. */
  readonly ambassador?: AmbassadorRewards;
}

/** What a game hands the inviter for a full season goal: a row in `game_buffs` its own rules read. */
export interface GameReward {
  readonly kind: string;
  readonly value: number;
}

export interface Season {
  readonly gameId: string;
  readonly instanceId: string;
}

export interface InvitedRow {
  readonly userId: string;
  /** When they first followed one of the inviter's links. */
  readonly at: Date;
  readonly lifetime: 'waiting' | 'played' | null;
  readonly season: 'waiting' | 'played' | null;
}

export interface InvitesOverview {
  readonly qualified: number;
  readonly waiting: number;
  readonly season: { readonly have: number; readonly waiting: number; readonly unlocked: boolean } | null;
  readonly people: readonly InvitedRow[];
}

const seasonKey = (s: Season): string => `invite:${s.gameId}:${s.instanceId}`;

async function inGoodStanding(conn: Conn, tenantId: string, userId: string): Promise<boolean> {
  return (await conn.membership.count({ where: { tenantId, userId, status: 'active' } })) > 0;
}

async function handles(tx: Tx, userIds: readonly string[]): Promise<Map<string, string>> {
  const users = await tx.user.findMany({ where: { id: { in: [...userIds] } }, select: { id: true, publicHandle: true } });
  return new Map(users.map((u) => [u.id, u.publicHandle ?? '']));
}

export function invites(db: Db) {
  /** Record an account's identity key. Written once: the email it is derived from never changes. */
  async function setIdentity(userId: string, key: string): Promise<void> {
    await db.user.updateMany({ where: { id: userId, identityKey: null }, data: { identityKey: key } });
  }

  /** Who owns an invite code at this university. Their standing is judged later, when it would pay. */
  async function inviterByCode(tenantId: string, code: string): Promise<string | null> {
    const owner = await db.user.findUnique({
      where: { referralCode: code },
      select: { id: true, memberships: { where: { tenantId }, select: { id: true } } },
    });
    return owner && owner.memberships.length > 0 ? owner.id : null;
  }

  /**
   * False when the two accounts are one person, or may be: the same account, the same identity key,
   * or an invited account that is a later copy of someone already here. An account with no key yet
   * is refused rather than trusted.
   */
  async function distinctPeople(inviterId: string, invitedId: string): Promise<boolean> {
    if (inviterId === invitedId) return false;
    const rows = await db.user.findMany({ where: { id: { in: [inviterId, invitedId] } }, select: { id: true, identityKey: true, createdAt: true } });
    const inviter = rows.find((r) => r.id === inviterId);
    const invited = rows.find((r) => r.id === invitedId);
    if (!inviter?.identityKey || !invited?.identityKey || inviter.identityKey === invited.identityKey) return false;
    const earlier = await db.user.count({ where: { identityKey: invited.identityKey, id: { not: invitedId }, createdAt: { lte: invited.createdAt } } });
    return earlier === 0;
  }

  const dayAgo = (now: Date): Date => new Date(now.getTime() - DAY_MS);

  /** A brand-new account arrived through someone's link. True when a pending invite was recorded. */
  async function claimPlatform(input: { inviterId: string; invitedId: string; now: Date }): Promise<boolean> {
    if (!(await distinctPeople(input.inviterId, input.invitedId))) return false;
    // ponytail: counted without a lock, so sign-ups that land together can overshoot the ceiling by a
    // few. Lock the inviter's row first if it ever has to be exact.
    const recent = await db.platformReferral.count({ where: { referrerUserId: input.inviterId, createdAt: { gt: dayAgo(input.now) } } });
    if (recent >= INVITES_PER_DAY) return false;
    // The unique invited account is the rule "one inviter, set at creation, never changed".
    const made = await db.platformReferral.createMany({
      data: [{ referrerUserId: input.inviterId, referredUserId: input.invitedId, createdAt: input.now }],
      skipDuplicates: true,
    });
    return made.count === 1;
  }

  /**
   * A player followed someone's link to a game. Recorded only while they have not played this
   * season; the first link they follow keeps them for the season.
   */
  async function claimGame(input: Season & { inviterId: string; invitedId: string; now: Date }): Promise<boolean> {
    const { gameId, instanceId } = input;
    if (!(await distinctPeople(input.inviterId, input.invitedId))) return false;
    if ((await db.gameParticipation.count({ where: { userId: input.invitedId, gameId, instanceId } })) > 0) return false;
    const recent = await db.gameReferral.count({ where: { referrerUserId: input.inviterId, createdAt: { gt: dayAgo(input.now) } } });
    if (recent >= INVITES_PER_DAY) return false;
    const made = await db.gameReferral.createMany({
      data: [{ gameId, instanceId, referrerUserId: input.inviterId, referredUserId: input.invitedId, createdAt: input.now }],
      skipDuplicates: true,
    });
    return made.count === 1;
  }

  /** The new account became a real player: pay both sides and walk the inviter's lifetime track. */
  async function qualifyPlatform(
    ref: { id: string; referrerUserId: string; createdAt: Date },
    input: { tenantId: string; userId: string; gameId: string; now: Date; rewards: InviteRewards },
  ): Promise<void> {
    const { rewards, now } = input;
    const inviter = ref.referrerUserId;
    await db.$transaction(async (tx) => {
      // The inviter's wallet lock puts everything about one inviter in a line, so the count is exact.
      await lockWallets(tx, [inviter, input.userId]);
      const earns = await inGoodStanding(tx, input.tenantId, inviter);
      const flipped = await tx.platformReferral.updateMany({
        where: { id: ref.id, status: 'pending' },
        data: { status: earns ? 'qualified' : 'void', qualifiedAt: now, gameId: input.gameId },
      });
      if (flipped.count === 0) return; // another play of theirs got here first
      const name = await handles(tx, [inviter, input.userId]);

      // The invited player did nothing wrong if their inviter was suspended: the welcome is theirs.
      if (rewards.referred > 0) {
        await applyLedger(tx, { userId: input.userId, delta: rewards.referred, kind: 'referral.welcome', idempotencyKey: 'referral:welcome', refType: 'referral', refId: ref.id, memo: 'Welcome: a friend invited you' }, undefined, now);
        await notify(tx, input.userId, 'invite.welcome', { from: inviter, handle: name.get(inviter) ?? '', tickets: rewards.referred });
      }
      if (!earns) return;

      if (rewards.referrer > 0) {
        await applyLedger(tx, { userId: inviter, delta: rewards.referrer, kind: 'referral.platform', idempotencyKey: `referral:platform:${input.userId}`, refType: 'referral', refId: ref.id, memo: 'A friend you invited played' }, undefined, now);
      }
      await notify(tx, inviter, 'invite.joined', { from: input.userId, handle: name.get(input.userId) ?? '', tickets: rewards.referrer });
      if (rewards.ambassador) {
        await payAmbassador(tx, { tenantId: input.tenantId, inviterId: inviter, invitedId: input.userId, referredAt: ref.createdAt, now, reward: rewards.ambassador });
      }

      const count = await tx.platformReferral.count({ where: { referrerUserId: inviter, status: 'qualified' } });
      for (const m of rewards.milestones) {
        if (count < m.count) continue;
        const key = `referral:milestone:${m.count}`;
        const paid = m.tickets > 0 && (await applyLedger(tx, { userId: inviter, delta: m.tickets, kind: 'referral.milestone', idempotencyKey: key, refType: 'referral', memo: `Invited ${m.count} ${m.count === 1 ? 'friend who plays' : 'friends who play'}` }, undefined, now)).kind === 'applied';
        // An item the catalog does not hold yet must not stop the tickets: it is granted by the next
        // invite that qualifies after it exists.
        const item = m.itemId ? await tx.item.findUnique({ where: { id: m.itemId }, select: { id: true, name: true } }) : null;
        const granted = item && (await grantItem(tx, inviter, item.id, 'reward', key)) ? item.name : null;
        if (paid || granted) await notify(tx, inviter, 'invite.milestone', { count: m.count, tickets: paid ? m.tickets : 0, ...(granted ? { item: granted } : {}) });
      }
    });
  }

  /** The invited player played this season: count them, and unlock the game's reward at the goal. */
  async function qualifyGame(
    ref: { id: string; referrerUserId: string; createdAt: Date },
    input: Season & { tenantId: string; userId: string; now: Date; rewards: InviteRewards; reward?: GameReward },
  ): Promise<void> {
    const { gameId, instanceId, rewards, now } = input;
    const inviter = ref.referrerUserId;
    await db.$transaction(async (tx) => {
      await lockWallets(tx, [inviter]);
      // The rule itself: their FIRST play of the season came after they followed the link. A claim
      // slipped in beside (or after) a play that already happened can therefore never count.
      // ponytail: both stamps come from the API's clock; servers whose clocks disagree by more than
      // the time between following a link and playing would void a real invite. Stamp both from the
      // database clock if that ever shows up.
      const first = await tx.gameParticipation.findUnique({ where: { userId_gameId_instanceId: { userId: input.userId, gameId, instanceId } }, select: { firstAt: true } });
      const counts = first !== null && first.firstAt >= ref.createdAt && (await inGoodStanding(tx, input.tenantId, inviter));
      const flipped = await tx.gameReferral.updateMany({ where: { id: ref.id, status: 'pending' }, data: { status: counts ? 'qualified' : 'void', qualifiedAt: now } });
      if (flipped.count === 0 || !counts) return;

      const have = await tx.gameReferral.count({ where: { referrerUserId: inviter, gameId, instanceId, status: 'qualified' } });
      if (have < rewards.gameGoal) return;
      const key = seasonKey(input);
      const paid = rewards.gameTickets > 0 && (await applyLedger(tx, { userId: inviter, delta: rewards.gameTickets, kind: 'referral.game', idempotencyKey: `referral:game:${gameId}:${instanceId}`, refType: 'game', refId: gameId, memo: 'Invite goal reached this season' }, undefined, now)).kind === 'applied';
      const unlocked = input.reward
        ? (await tx.gameBuff.createMany({ data: [{ userId: inviter, gameId, instanceId, kind: input.reward.kind, value: input.reward.value, sourceKey: key, startsAt: now, expiresAt: SEASON_LONG }], skipDuplicates: true })).count === 1
        : false;
      if (paid || unlocked) await notify(tx, inviter, 'invite.goal', { gameId, tickets: paid ? rewards.gameTickets : 0 });
    });
  }

  /**
   * A game reported that a player played. Whatever was waiting on that is settled now: at most one
   * platform invite and one game invite, each exactly once however many plays arrive together.
   * Returns the inviters it settled something for.
   */
  async function qualify(input: Season & { tenantId: string; userId: string; now: Date; rewards: InviteRewards; reward?: GameReward }): Promise<readonly string[]> {
    const { gameId, instanceId, userId } = input;
    const [lifetime, season] = await Promise.all([
      db.platformReferral.findUnique({ where: { referredUserId: userId }, select: { id: true, referrerUserId: true, status: true, createdAt: true } }),
      db.gameReferral.findUnique({ where: { gameId_instanceId_referredUserId: { gameId, instanceId, referredUserId: userId } }, select: { id: true, referrerUserId: true, status: true, createdAt: true } }),
    ]);
    if (lifetime?.status === 'pending') await qualifyPlatform(lifetime, input);
    if (season?.status === 'pending') await qualifyGame(season, input);
    // The inviters whose numbers may have moved, for whoever tracks what those numbers unlock.
    return [...new Set([lifetime, season].flatMap((ref) => (ref?.status === 'pending' ? [ref.referrerUserId] : [])))];
  }

  /** Everything the invite page shows a player about their own invites. Ids only: no private field. */
  async function overview(userId: string, season: Season | null): Promise<InvitesOverview> {
    const mine = { referrerUserId: userId };
    const list = { select: { referredUserId: true, status: true, createdAt: true }, orderBy: { createdAt: 'desc' }, take: LIST_MAX } as const;
    const [lifetimeCounts, lifetime, seasonCounts, seasonal, reward] = await Promise.all([
      db.platformReferral.groupBy({ by: ['status'], where: mine, _count: { _all: true } }),
      db.platformReferral.findMany({ where: { ...mine, status: LIVE }, ...list }),
      season ? db.gameReferral.groupBy({ by: ['status'], where: { ...mine, ...season }, _count: { _all: true } }) : [],
      season ? db.gameReferral.findMany({ where: { ...mine, ...season, status: LIVE }, ...list }) : [],
      season ? db.gameBuff.findUnique({ where: { userId_sourceKey: { userId, sourceKey: seasonKey(season) } }, select: { id: true } }) : null,
    ]);
    const tally = (rows: ReadonlyArray<{ status: string; _count: { _all: number } }>, status: string): number => rows.find((r) => r.status === status)?._count._all ?? 0;
    const state = (status: string): 'waiting' | 'played' => (status === 'qualified' ? 'played' : 'waiting');

    const people = new Map<string, InvitedRow>();
    for (const r of lifetime) people.set(r.referredUserId, { userId: r.referredUserId, at: r.createdAt, lifetime: state(r.status), season: null });
    for (const r of seasonal) {
      const known = people.get(r.referredUserId);
      people.set(r.referredUserId, { userId: r.referredUserId, at: known && known.at < r.createdAt ? known.at : r.createdAt, lifetime: known?.lifetime ?? null, season: state(r.status) });
    }
    // A block in either direction takes the player off the list. The numbers still count them.
    const ids = [...people.keys()];
    const blocks = ids.length === 0 ? [] : await db.block.findMany({
      where: { OR: [{ blockerUserId: userId, blockedUserId: { in: ids } }, { blockerUserId: { in: ids }, blockedUserId: userId }] },
      select: { blockerUserId: true, blockedUserId: true },
    });
    for (const b of blocks) people.delete(b.blockerUserId === userId ? b.blockedUserId : b.blockerUserId);

    return {
      qualified: tally(lifetimeCounts, 'qualified'),
      waiting: tally(lifetimeCounts, 'pending'),
      season: season ? { have: tally(seasonCounts, 'qualified'), waiting: tally(seasonCounts, 'pending'), unlocked: reward !== null } : null,
      people: [...people.values()].sort((a, b) => b.at.getTime() - a.at.getTime()).slice(0, LIST_MAX),
    };
  }

  return { setIdentity, inviterByCode, claimPlatform, claimGame, qualify, overview };
}
