// @quad/db — deleting an account (docs/PRIVACY.md §6, docs/AUTHENTICATION.md §16).
//
// The account's row is never removed: pixels, the ticket history, market sales, event and tournament
// results and the staff logs point at it and other players depend on them. Deleting an account empties
// the row of everything that says who it was, deletes what was only theirs, and leaves the rest tied
// to a row with no name. `ERASE_PLAN` says which is which for every column that points at an account,
// and `apps/api/src/platform/erase.test.ts` fails when the schema gains one this plan does not name.
import type { Db, Tx } from './shared.js';
import { markGuildWeeks } from './shared.js';
import { departGuild } from './guilds.js';
import { departHousehold } from './household.js';
import { departRides } from './rides.js';

/**
 * What deleting an account does with each column that points at it.
 * - `delete`: every row naming the account there is deleted, in this order.
 * - `keep`: the row stays, tied to the now-nameless account.
 * - `special`: handled by its own step in `erase` (named beside the entry).
 */
export const ERASE_PLAN: Readonly<Record<string, 'delete' | 'keep' | 'special'>> = {
  // ---- Only theirs: deleted -------------------------------------------------------------------------
  'PhoneVerification.userId': 'delete',
  'TextPreference.userId': 'delete',
  'PushSubscription.userId': 'delete',
  'PushSend.userId': 'delete',
  'Notification.userId': 'delete',
  'RivalNotice.userId': 'delete',
  'ReleaseAlert.userId': 'delete',
  'Winback.userId': 'delete',
  'ReleaseNotice.userId': 'delete',
  'TutorialCompletion.userId': 'delete',
  'UserAchievement.userId': 'delete',
  'EquippedItem.userId': 'delete',
  'Streak.userId': 'delete',
  'SponsorCouponCode.userId': 'delete',
  'SponsorDealUse.userId': 'delete',
  'SponsorShow.userId': 'delete',
  'Decision.userId': 'delete',
  'ExperimentExposure.userId': 'delete',
  'RpsPrediction.userId': 'delete',
  'BlackoutSide.userId': 'delete',
  'CampusBracketVote.userId': 'delete',
  'ValentineResult.userId': 'delete',
  'ValentineAnswer.userId': 'delete',
  'ValentineEntry.userId': 'delete',
  'DailyVote.userId': 'delete',
  'DailyRun.userId': 'delete', // its plays go with it
  'DropSetClaim.userId': 'delete',
  'DropClaim.userId': 'delete',
  'DropHold.usedByUserId': 'delete',
  'FeedShow.userId': 'delete',
  'FeedMute.userId': 'delete',
  'FeedPref.userId': 'delete',
  'FeedEvent.actorUserId': 'delete',
  'FeedEvent.subjectUserId': 'delete',
  'QuickPlay.userId': 'delete',
  'QuickMatch.challengerUserId': 'delete',
  'QuickMatch.defenderUserId': 'delete',
  'DuelRating.userId': 'delete',
  'DuelMatch.seatA': 'delete',
  'DuelMatch.seatB': 'delete',
  'SoloRun.userId': 'delete',
  'SoloProgress.userId': 'delete',
  'PartyMember.userId': 'delete', // the room passes the host's chair on and a game drops them (docs/PARTY.md §2)
  'GroundLife.userId': 'delete',
  'MomentTry.userId': 'delete',
  'Moment.ownerUserId': 'delete', // every try at them goes with it
  'RoomStamp.visitorUserId': 'delete',
  'RoomSnapshotStamp.visitorUserId': 'delete',
  'RoomVisit.visitorUserId': 'delete',
  'RoomLoan.userId': 'delete',
  'Room.userId': 'delete', // its placements, saved rooms, stamps and visits go with it
  'QuadPlayerState.userId': 'delete',
  'Sitting.userId': 'delete', // their visits; one still open when they delete is stored after, and the timed pass takes it
  'PassingPref.userId': 'delete',
  'PassingCode.userId': 'delete', // nothing another phone heard can name them after this
  'HouseholdInvite.userId': 'delete',
  'HouseholdInvite.byUserId': 'delete',
  'HouseholdHelper.userId': 'delete',
  'HouseholdGrocery.userId': 'delete',
  'HouseholdCost.paidById': 'delete', // who it was for goes with it
  'HouseholdShare.userId': 'delete',
  // ---- Between them and other players: ended ---------------------------------------------------------
  'RoomFloor.userId': 'delete', // the floors friends' rooms had in their building
  'RoomFloor.friendUserId': 'delete', // and their floor in each friend's
  'Friendship.requesterUserId': 'delete',
  'Friendship.addresseeUserId': 'delete',
  'Block.blockerUserId': 'delete',
  'Block.blockedUserId': 'delete',
  'Pass.lowUserId': 'delete', // who passed them, and whom they passed
  'Pass.highUserId': 'delete',
  'GuildRequest.userId': 'delete',
  'GuildSeeker.userId': 'delete',
  'GuildMembership.userId': 'delete',
  'DuoEntry.userId': 'delete',
  'DuoPair.userA': 'delete',
  'DuoPair.userB': 'delete',
  'HouseholdMember.userId': 'special', // departHousehold: their photos, thumbs and things go with the row; a home nobody is left in ends
  'HouseholdTurn.userId': 'special', // departHousehold: what was theirs to do goes to the others, and what is past is nobody's
  'HouseholdTurn.swapById': 'special',
  'HouseholdCost.addedById': 'special', // what a roommate paid stays theirs, with nobody named as its writer
  'GuildMember.userId': 'special', // departGuild: the crew gets a new owner, or closes if they were alone
  'MarketListing.sellerId': 'special', // open listings are taken down; sales stay
  'MoneyEvent.userId': 'special', // retain payment totals without the account link
  'ValentineResult.partnerUserId': 'special', // their match keeps a result with nobody on it, and is told the match is gone
  'GroundCamp.seatA': 'special', // the seat is emptied, and the computer plays on in it with the one who is left
  'GroundCamp.seatB': 'special',
  'Membership.userId': 'special', // status becomes `deleted`: off every board, count and mailing
  'Ambassador.userId': 'special', // the reason they wrote is blanked; the term's record stays
  // ---- Records other players or the books depend on: kept, with no name ------------------------------
  'Pixel.ownerUserId': 'keep',
  'PixelEvent.actorUserId': 'keep',
  'QuadShield.userId': 'keep', // the relock rule reads ended shields
  'QuadPowerupUse.userId': 'keep', // a canvas's replay record
  'Wallet.userId': 'keep',
  'LedgerEntry.userId': 'keep',
  'InventoryItem.userId': 'keep',
  'Item.creatorUserId': 'keep',
  'MarketListing.buyerId': 'keep',
  'CataloguePurchase.userId': 'keep',
  'PlusSubscription.userId': 'keep',
  'SeasonClaim.userId': 'keep',
  'PlatformReferral.referrerUserId': 'keep',
  'PlatformReferral.referredUserId': 'keep',
  'GameReferral.referrerUserId': 'keep',
  'GameReferral.referredUserId': 'keep',
  'GameParticipation.userId': 'keep',
  'GameBuff.userId': 'keep',
  'GameDay.userId': 'keep',
  'ActiveDay.userId': 'keep',
  'CampusDay.userId': 'keep',
  'Guild.createdByUserId': 'keep',
  'EventEntry.userId': 'keep',
  'EventEntryMember.userId': 'keep',
  'RpsEntry.userId': 'keep',
  'RpsMatch.seatA': 'keep',
  'RpsMatch.seatB': 'keep',
  'ModerationAction.actorUserId': 'keep',
  'Report.reporterUserId': 'keep',
  'ContentReport.reporterUserId': 'keep',
  'StaffAction.actorId': 'keep',
  'TextConsent.userId': 'keep',
  'TextMessage.userId': 'keep',
  // ---- Houses, clubs and the hall race (docs/HOUSE.md, docs/CLUBS.md) -----------------------------------
  'HouseRun.userId': 'delete',
  'HouseRun.guardUserId': 'special', // another player's run keeps its score; who had the door is blanked
  'HouseMark.userId': 'delete',
  'ClubReply.userId': 'delete',
  'HallCount.userId': 'delete',
  'ClubEvent.createdByUserId': 'keep', // the club's event, by a nameless account
  // ---- Ride share (docs/RIDES.md §7) --------------------------------------------------------------------
  'RideSeat.userId': 'delete',
  'Ride.hostUserId': 'special', // a ride still to leave is handed on or called off first; then theirs are deleted
  'RideDriver.userId': 'keep', // the record of what a driver said yes to
  'RideReport.reporterUserId': 'keep',
  'RideReport.reportedUserId': 'keep',
};

/** The address a deleted account's row holds: never deliverable, never a campus address, unique. */
export const erasedEmail = (userId: string): string => `deleted-${userId}@deleted.invalid`;

/** How long a deleted account's identity hash stays, so re-making it earns no invite credit (INVITES.md). */
export const IDENTITY_KEEP_DAYS = 30;

const LISTED = ['open', 'frozen'];
const delegate = (model: string): string => model.charAt(0).toLowerCase() + model.slice(1);

/** Postgres ended this transaction to break a deadlock or a write conflict; running it again is safe. */
function lockConflict(err: unknown): boolean {
  const e = err as { code?: unknown; message?: unknown } | null;
  return e?.code === 'P2034' || (typeof e?.message === 'string' && /40P01|40001|deadlock detected/.test(e.message));
}

type Deleter = { deleteMany(args: { where: Record<string, string> }): Promise<{ count: number }> };

/** Delete everything that was only theirs (the `delete` entries of the plan), in the plan's order. */
async function scrub(tx: Tx, userId: string, now = new Date()): Promise<void> {
  // Here, so a late yes to an invitation is undone too. UTC's day is at most one off the campus's: that only moves who takes over a chore due this minute.
  await departHousehold(tx, userId, now.toISOString().slice(0, 10), true);
  await departRides(tx, userId, now);
  await tx.moneyEvent.updateMany({ where: { userId }, data: { userId: null } });
  // A text still waiting to tell someone about them (a friend request, a crew invite) loses the name,
  // whatever username it was written under, and is not sent if it was about nobody else.
  await tx.$executeRaw`
    UPDATE text_messages SET
      names = ARRAY(SELECT x.n FROM unnest(names, about) WITH ORDINALITY AS x(n, a, i) WHERE x.a IS DISTINCT FROM ${userId}::text ORDER BY x.i),
      about = array_remove(about, ${userId}::text),
      status = CASE WHEN cardinality(array_remove(about, ${userId}::text)) = 0 THEN 'expired' ELSE status END
    WHERE status = 'queued' AND ${userId}::text = ANY(about) AND cardinality(about) = cardinality(names)`;
  await tx.valentineResult.updateMany({ where: { partnerUserId: userId }, data: { partnerUserId: null } });
  await tx.groundCamp.updateMany({ where: { seatA: userId }, data: { seatA: null } });
  await tx.groundCamp.updateMany({ where: { seatB: userId }, data: { seatB: null } });
  await tx.houseRun.updateMany({ where: { guardUserId: userId }, data: { guardUserId: null } });
  for (const [column, how] of Object.entries(ERASE_PLAN)) {
    if (how !== 'delete') continue;
    const [model, field] = column.split('.') as [string, string];
    await (tx as unknown as Record<string, Deleter>)[delegate(model)]!.deleteMany({ where: { [field]: userId } });
  }
}

export function erasure(db: Db) {
  /**
   * Delete an account, all or nothing. `gone` when it is already deleted, `not_found` when there is
   * no such account. The caller has cancelled billing and ends the sessions. `closed` is every
   * checkout it has closed with Stripe: one recorded since (`checkout_open`) deletes nothing, so the
   * caller closes that one too. Checked under the row lock, which `rememberCheckout` and
   * `attachSession` wait for: a checkout is either seen here or refused there.
   */
  async function erase(userId: string, now: Date, closed: readonly string[]): Promise<'ok' | 'gone' | 'not_found' | 'checkout_open'> {
    // The caller has already ended the sessions, so a deletion must not be lost to a passing lock
    // conflict with another transaction: it is all or nothing, and is simply run again.
    for (let attempt = 1; ; attempt++) {
      try {
        return await eraseOnce(userId, now, closed);
      } catch (err) {
        if (attempt >= 4 || !lockConflict(err)) throw err;
      }
    }
  }

  function eraseOnce(userId: string, now: Date, closed: readonly string[]): Promise<'ok' | 'gone' | 'not_found' | 'checkout_open'> {
    return db.$transaction(async (tx: Tx) => {
      // One deletion at a time for this account, and no other write to its row meanwhile. NO KEY:
      // a row that only points at the account (a notice a crew leaves its new owner) can still be
      // inserted, so two members of one crew deleting at once do not wait on each other in a ring.
      const locked = await tx.$queryRaw<Array<{ status: string; referralCode: string | null; publicHandle: string | null }>>`
        SELECT status, "referralCode", "publicHandle" FROM "User" WHERE id = ${userId} FOR NO KEY UPDATE`;
      const row = locked[0];
      if (!row) return 'not_found';
      if (row.status === 'deleted') return 'gone';
      if ((await openCheckouts(userId, tx)).some((id) => !closed.includes(id))) return 'checkout_open';

      await departGuild(tx, userId, now);
      await scrub(tx, userId, now);
      // Other players' inboxes hold the name as it was written (a friend request, a crew invite):
      // those notices go, so the name is not shown on, or linked from, after someone else takes it.
      // Notices say who they are from (`from`, never sent to a browser), so one written under an
      // earlier username goes too. One from before notices carried `from` is matched on the name
      // the account holds now; a notice that names its sender is never matched by name, so a name
      // someone else used first takes none of their notices with it.
      await tx.$executeRaw`
        DELETE FROM notifications
        WHERE user_id <> ${userId}
          AND (data->>'from' = ${userId} OR (data->>'from' IS NULL AND ${row.publicHandle}::text IS NOT NULL AND data->>'handle' = ${row.publicHandle}))`;
      await tx.marketListing.updateMany({ where: { sellerId: userId, status: { in: LISTED } }, data: { status: 'cancelled', closedAt: now } });
      await tx.ambassador.updateMany({ where: { userId }, data: { reason: '' } });
      // How often their invite link was opened is counted under the code; the code goes too.
      if (row.referralCode) await tx.dailyCounter.deleteMany({ where: { metric: 'invite_open', key: row.referralCode } });

      const memberships = await tx.membership.findMany({ where: { userId }, select: { tenantId: true } });
      await tx.membership.updateMany({ where: { userId }, data: { status: 'deleted' } });
      // Only active accounts count toward a guild: its stored weeks are recounted.
      for (const m of memberships) await markGuildWeeks(tx, m.tenantId, userId);

      await tx.user.update({
        where: { id: userId },
        data: {
          email: erasedEmail(userId),
          status: 'deleted',
          deletedAt: now,
          publicHandle: null,
          handleKey: null,
          displayName: null,
          bio: null,
          referralCode: null,
          phoneE164: null,
          phoneVerifiedAt: null,
          smsMarketingConsentAt: null,
          releaseEmailOptInAt: null,
          rivalEmailOffAt: now,
          rivalInboxOffAt: now,
          weeklyEmailOffAt: now,
          offersOffAt: now,
          signupSource: null,
          signupMedium: null,
          signupCampaign: null,
          adultAttestedAt: null,
          ageLineAt: null,
          minorSaidAt: null,
          graduationYear: null,
          instagramHandle: null,
          profileColor: null,
          profileCard: null,
          look: null,
          hall: null,
          plusCheckoutIds: [],
          plusCheckoutAt: null,
          // identityKey stays for IDENTITY_KEEP_DAYS (forgetIdentities), then goes.
        },
      });
      return 'ok';
    }, { timeout: 30_000 });
  }

  /** Drop the identity hash of accounts deleted before `before`. Returns how many. */
  async function forgetIdentities(before: Date): Promise<number> {
    const done = await db.user.updateMany({ where: { status: 'deleted', deletedAt: { lt: before }, identityKey: { not: null } }, data: { identityKey: null } });
    return done.count;
  }

  /**
   * Checkout Sessions of theirs that could still be paid: every Afterclass+ one they opened, and every
   * store purchase still waiting. The caller closes them with Stripe before `erase`.
   */
  async function openCheckouts(userId: string, on: Db | Tx = db): Promise<string[]> {
    const u = await on.user.findUnique({ where: { id: userId }, select: { plusCheckoutIds: true } });
    const waiting = await on.cataloguePurchase.findMany({ where: { userId, status: 'pending', sessionId: { not: null } }, select: { sessionId: true } });
    return [...(u?.plusCheckoutIds ?? []), ...waiting.map((w) => w.sessionId)].filter((id): id is string => typeof id === 'string');
  }

  /**
   * Delete again what is only theirs, for accounts deleted since `since`. A request that had already
   * passed the sign-in check when the account went can still write a row (a phone code, a push
   * subscription); ending the sessions cannot stop it, and this removes what it left. Returns how many
   * accounts were gone over.
   */
  async function rescrub(since: Date): Promise<number> {
    const recent = await db.user.findMany({ where: { status: 'deleted', deletedAt: { gte: since } }, select: { id: true } });
    for (const u of recent) await db.$transaction((tx: Tx) => scrub(tx, u.id), { timeout: 30_000 });
    return recent.length;
  }

  return { erase, forgetIdentities, openCheckouts, rescrub };
}
