// @quad/db — the Afterclass platform repository: everything shared by every game.
// Game-specific storage (Quad's canvas, event log and projection) stays in `repositories/`.
import type { daily as dailyRules, room as roomRules } from '@quad/core';
import type { Db } from './shared.js';
import { accounts } from './accounts.js';
import { ambassadors } from './ambassadors.js';
import { daily } from './daily.js';
import { drops } from './drops.js';
import { duels } from './duels.js';
import { runs } from './runs.js';
import { feed } from './feed.js';
import { ground } from './ground.js';
import { quick } from './quick.js';
import { moments } from './moments.js';
import { sittings } from './sittings.js';
import { brain } from './brain.js';
import { buses } from './buses.js';
import { judge } from './judge.js';
import { leaks } from './leaks.js';
import { board } from './board.js';
import { winback } from './winback.js';
import { proof } from './proof.js';
import { costs } from './costs.js';
import { money } from './money.js';
import { rooms } from './rooms.js';
import { blackout } from './blackout.js';
import { bracket } from './bracket.js';
import { valentine } from './valentine.js';
import { clubs } from './clubs.js';
import { houses } from './houses.js';
import { catalogue } from './catalogue.js';
import { decisions } from './decisions.js';
import { economy } from './economy.js';
import { erasure } from './erase.js';
import { experiments } from './experiments.js';
import { events } from './events.js';
import { growth } from './growth.js';
import { guilds } from './guilds.js';
import { household } from './household.js';
import { invites } from './invites.js';
import { market } from './market.js';
import { moneyGates } from './money-gates.js';
import { pairing } from './pairing.js';
import { passing } from './passing.js';
import { plus } from './plus.js';
import { progress } from './progress.js';
import { push } from './push.js';
import { registers } from './registers.js';
import { releases } from './releases.js';
import { rivals } from './rivals.js';
import { partyRooms } from './party.js';
import { rps } from './rps.js';
import { schools } from './schools.js';
import { scores } from './scores.js';
import { sentinel } from './sentinel.js';
import { slots } from './slots.js';
import { social } from './social.js';
import { sponsors } from './sponsors.js';
import { staff } from './staff.js';
import { streaks } from './streaks.js';
import { texts } from './texts.js';
import { tutorials } from './tutorials.js';
import { workshop } from './workshop.js';
import { wrapped } from './wrapped.js';

export function createPlatformRepository(db: Db) {
  return {
    accounts: accounts(db),
    ambassadors: ambassadors(db),
    catalogue: catalogue(db),
    daily: daily(db),
    drops: drops(db),
    duels: duels(db),
    runs: runs(db),
    feed: feed(db),
    ground: ground(db),
    quick: quick(db),
    moments: moments(db),
    sittings: sittings(db),
    leaks: leaks(db),
    board: board(db),
    winback: winback(db),
    proof: proof(db),
    costs: costs(db),
    slots: slots(db),
    money: money(db),
    brain: brain(db),
    buses: buses(db),
    judge: judge(db),
    wrapped: wrapped(db),
    rooms: rooms(db),
    blackout: blackout(db),
    bracket: bracket(db),
    valentine: valentine(db),
    decisions: decisions(db),
    economy: economy(db),
    erasure: erasure(db),
    experiments: experiments(db),
    events: events(db),
    growth: growth(db),
    guilds: guilds(db),
    household: household(db),
    invites: invites(db),
    market: market(db),
    moneyGates: moneyGates(db),
    pairing: pairing(db),
    passing: passing(db),
    party: partyRooms(db),
    plus: plus(db),
    progress: progress(db),
    push: push(db),
    registers: registers(db),
    releases: releases(db),
    rivals: rivals(db),
    rps: rps(db),
    schools: schools(db),
    scores: scores(db),
    sentinel: sentinel(db),
    social: social(db),
    sponsors: sponsors(db),
    staff: staff(db),
    streaks: streaks(db),
    texts: texts(db),
    tutorials: tutorials(db),
    workshop: workshop(db),
    houses: houses(db),
    clubs: clubs(db),
  };
}

export type PlatformRepository = ReturnType<typeof createPlatformRepository>;
export type { GroundCampRow, GroundChange, GroundEnding, GroundLifeRow, GroundSeats } from './ground.js';
export { ERASE_PLAN, IDENTITY_KEEP_DAYS, erasedEmail } from './erase.js';
export type { AccountRow, AccountPatch, CardRow, MailSwitches } from './accounts.js';
export type { AmbassadorCounts, AmbassadorRewards, AmbassadorRow, AmbassadorStatus, BoardRow } from './ambassadors.js';
export type { CampusWeek, PaintedOver, RivalRecipient } from './rivals.js';
export type { ReleaseRecipient } from './releases.js';
export type { PushDue, PushTarget } from './push.js';
export type { RpsChanges, RpsEntryRow, RpsMatchRow, RpsRepository, RpsTournamentRow } from './rps.js';
export type { CatalogItem, DailyCap, InventoryRow, ItemRow, LedgerCursor, LedgerInput, LedgerResult, LedgerRow, PurchaseResult, RefundResult, ShopItemRow } from './economy.js';
/** How a day's stored plays are scored: @quad/core `daily.settleDay`, passed to `daily.settle`. */
export type DailyScorer = typeof dailyRules.settleDay;
export type { DailyBankRow, DailyCounts, DailyDayRow, DailyPlayRow, DailyPromptFull, DailyRepository, DailyRunRow, RunOwner, SettledRun } from './daily.js';
export type { ChangedCellRow, DecisionCount, NewDecision } from './decisions.js';
export type { ArmReturn, NewExposure, OfferArmRow, PrescreenArmRow } from './experiments.js';
export type { EventAccessCodeRow, EventDefinition, EventEntryRow, EventMatchRow, EventRow, EventSession } from './events.js';
export type { CounterRow, DailyCounterRow, SignupRow } from './growth.js';
export type { GuildAllow, GuildPatch, GuildResult, GuildRow } from './guilds.js';
export type { WorkshopItemRow, WorkshopResult } from './workshop.js';
export type { BuyResult, ListResult, MarketItemRow, MarketLimits, MarketListingRow } from './market.js';
export type { MoneyEvidenceInput, MoneyGateRow } from './money-gates.js';
export type { DuoRow, PlaySignals } from './pairing.js';
export type { HouseholdPieceRow, HouseholdRepository, HouseholdRows, HouseholdTurnRow } from './household.js';
export type { BusesRepository, BusScoreRow, EtaRow, EtaTrip, MapRow } from './buses.js';
export type { PassedRow, PassingCodeRow, PassingRepository } from './passing.js';
export { entitled } from './plus.js';
export { SPEND_KINDS } from './catalogue.js';
export type { CheckoutState, PurchaseGrant, PurchaseRow, ReserveResult, SeasonTrackTier, SettleResult } from './catalogue.js';
export type { PlusCounts, PlusPerks, PlusReminder, PlusSubscriptionRow, StoredSubscription } from './plus.js';
export { INVITES_PER_DAY } from './invites.js';
export type { GameReward, InvitedRow, InviteRewards, InvitesOverview, Season } from './invites.js';
export type { NotificationRow, PlayerStats } from './progress.js';
export type { SchoolPatch, SchoolRow } from './schools.js';
export type { RegisterRow, RegisterSalesRow } from './registers.js';
export type { CouponRow, DealUseRow, InvoiceAtStripe, InvoiceRow, PlanAtStripe, PlanRow, LineTotals, PlacementInput, PlacementRow, SponsorMonthRow, SponsorRow, SponsorShowRow } from './sponsors.js';
export type { GameWindow, ScoreRow } from './scores.js';
export type { FriendRequestResult, FriendsOverview, RelationKind } from './social.js';
export type { ContentReportRow, StaffActionInput } from './staff.js';
export type { NewSuggestion, SentinelArmRow, SuggestionRow } from './sentinel.js';
/** Sentinel's storage, exported only so its policy version hashes the evidence gathering in it (docs/SENTINEL.md §2). */
export { sentinel as sentinelStore } from './sentinel.js';
export type { FreezeResult, StreakRow } from './streaks.js';
export type {
  DueText, SendResult, TextCategoryKey, TextConsentSource, TextFacts, TextKindStats, TextOutcome, TextRequestRow, TextSpend, TextState,
  TextSwitches, TextVerdict, VerificationCheck, VerificationStart,
} from './texts.js';
export type { CrewFinds, DropRow, DropsRepository, NewDrop, NewSeason, SeasonRow } from './drops.js';
export type { FeedEventRow, FeedRepository, FeedShowRow, NewFeedEvent, NewFeedShow } from './feed.js';
export type { QuickLocked, QuickRepository } from './quick.js';
export type { MomentRow, MomentsRepository, MomentTryRow, OpenMomentRow } from './moments.js';
export type { PartyRepository, PartyRoomRow, PartyStep } from './party.js';
export type { NewSitting, SittingsRepository } from './sittings.js';
export type { LeaksRepository } from './leaks.js';
export type { BoardRepository } from './board.js';
export type { WinbackCandidate, WinbackRepository } from './winback.js';
export type { CostsRepository, CostsRow } from './costs.js';
export type { SlotLog, SlotsRepository } from './slots.js';
export type { ProofActRow, ProofRepository, ProofRow } from './proof.js';
export type { MoneyRepository } from './money.js';
export type { BrainRepository } from './brain.js';
export { brain as brainStore } from './brain.js';
export type { RunsRepository, SoloDeal, SoloGear } from './runs.js';
export type { DuelFinished, DuelStanding, DuelsRepository } from './duels.js';
export type { WrappedCounts, WrappedRepository, WrappedWindow } from './wrapped.js';
export { layoutOf } from './rooms.js';
/** Where a piece ended up, as the room's rule names a spot. */
export type RoomSpot = roomRules.Spot;
export type { RoomHolding, RoomLoanRow, RoomRow, RoomStanding, RoomsRepository, StarterSet } from './rooms.js';
export type { BlackoutRepository, KeptBlackout } from './blackout.js';
export type { BracketRepository, BracketTallies, CampusBracketResult, CampusBracketRow } from './bracket.js';
export type { ValentineEntryRow, ValentineOutcome, ValentineRepository, ValentineResultRow, ValentineRunRow } from './valentine.js';
export type { HouseChange, HouseMarkRow, HouseRunRow, HousesRepository } from './houses.js';
export type { ClubEventRow, ClubResult, ClubRow, ClubsRepository } from './clubs.js';
