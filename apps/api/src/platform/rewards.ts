// apps/api — the one place every ticket amount lives (brief §9: "centralized configurable reward
// system"). Defaults are below; an operator can override any number with a JSON file named by
// AFTERCLASS_REWARDS_FILE and a restart, no rebuild. Nothing here can change a rule of play: tickets
// only buy cosmetics (ADR-0011).
import { readFileSync } from 'node:fs';
import type { platform as contracts } from '@quad/core';

export interface Milestone {
  readonly count: number;
  readonly tickets: number;
  /** A catalog item granted with the milestone. */
  readonly itemId?: string;
}

export interface RewardsConfig {
  readonly quad: {
    /** Tickets per pixel placed. */
    readonly placement: number;
    /** Extra for the first pixel of each UTC day. */
    readonly firstOfDay: number;
    /** Most tickets a player can earn from placing in one UTC day. */
    readonly dailyCap: number;
  };
  /** The daily game (docs/DAILY.md §5). */
  readonly daily: {
    /** Tickets for finishing the day's game. */
    readonly play: number;
    /** Most tickets the settled score adds: this much for a perfect score, in proportion below it. */
    readonly scoreMax: number;
  };
  readonly onboarding: number;
  readonly tutorial: number;
  readonly phoneVerified: number;
  readonly referral: {
    /** To the inviter, each time someone they invited becomes a real player. */
    readonly referrer: number;
    /** Welcome bonus to the invited player at the same moment. */
    readonly referred: number;
    /** Lifetime milestones on the number of qualified invites. */
    readonly milestones: readonly Milestone[];
    /** Per game, per season of that game: invite this many friends in... */
    readonly gameGoal: number;
    /** ...to unlock this many tickets, and the game's own reward (Quad: Rally, whose numbers are in Quad's rules, docs/GAMEPLAY.md). */
    readonly gameTickets: number;
  };
  /** The campus ambassador bonus (docs/AMBASSADORS.md), on top of `referral.referrer`. */
  readonly ambassador: {
    /** Tickets for each real sign-up that plays. */
    readonly tickets: number;
    /** Granted with the first real sign-up. */
    readonly itemId: string;
    /** Most sign-ups paid per ambassador per term. */
    readonly termCap: number;
  };
  /** Afterclass+ (docs/PAYMENTS.md): what each paid month brings. Tickets only buy cosmetics. */
  readonly plus: {
    /** Tickets per paid billing period (ledger kind `plus.grant`: bought, not earned). */
    readonly tickets: number;
    /** Granted with the first paid period; kept after the subscription ends. */
    readonly itemId: string;
  };
  /**
   * The starter pack (docs/PAYMENTS.md §11), sold once per account for money: these tickets (ledger kind
   * `catalogue.starter`: bought, not earned) and this shop item. The item must have a ticket price in
   * the shop: the store shows that price next to the pack, so the comparison is the real one.
   */
  readonly starter: {
    readonly tickets: number;
    readonly itemId: string;
  };
  /**
   * The season (docs/PAYMENTS.md §11): points every game counts between `startsAt` and `endsAt` unlock
   * the tiers of each track (`count` points). The free track is for everyone; the paid track needs
   * that season's pass. Never reorder or remove tiers during a season: claims are kept by position.
   */
  readonly season: {
    readonly id: string;
    readonly name: string;
    readonly startsAt: string;
    readonly endsAt: string;
    readonly free: readonly Milestone[];
    readonly paid: readonly Milestone[];
  };
  readonly creator: {
    /** Creator's share of each community sale, in basis points (7000 = 70%). */
    readonly shareBps: number;
    readonly minPrice: number;
    readonly maxPrice: number;
    /** Most submissions one creator may have waiting for review. */
    readonly maxPending: number;
  };
  /** The Workshop marketplace (docs/WORKSHOP.md §8). Tickets only; no money anywhere. */
  readonly market: {
    /** 1: open. 0: closed, every market route answers 404 (the server-side switch ADR-0014 asks for). */
    readonly open: number;
    /** House fee on each sale in basis points (1000 = 10%), rounded up: a sink. */
    readonly feeBps: number;
    /** Price bounds of a listing, in tickets. */
    readonly minPrice: number;
    readonly maxPrice: number;
    /** Most listings one account may start, and buys it may make, per UTC day. */
    readonly listsPerDay: number;
    readonly buysPerDay: number;
    /** Days an account must exist before it can list or buy. */
    readonly coolingDays: number;
    /** An invite between two accounts within this many days means they cannot trade with each other. */
    readonly linkDays: number;
  };
  readonly guild: {
    /** Tickets to found a guild (a sink, and a brake on throwaway guilds). */
    readonly createCost: number;
    readonly maxMembers: number;
    /** A guild's score counts its best `scoreTop` members, each capped at `scoreMemberCap` points. */
    readonly scoreTop: number;
    readonly scoreMemberCap: number;
    /** The weekly challenge: this many members score in the week (fewer for a smaller guild). */
    readonly challengeMembers: number;
  };
  /** Streaks, freezes, dailies and the comeback bonus (docs/RETENTION.md). */
  readonly retention: contracts.StreakRules;
  readonly schools: {
    /**
     * Confirmed students a requested school needs before staff review it. Reaching it changes what
     * the school's page says and nothing else: no campus is ever opened by a number.
     */
    readonly reviewThreshold: number;
  };
  /** Guild recruiting and the duo queue (docs/PAIRING.md). No tickets: numbers only, like the rest. */
  readonly pairing: {
    /** Most suggestions one list shows. */
    readonly suggestions: number;
    /** The duo queue: 0 is off (the default, since no game uses it yet), 1 is on. */
    readonly duo: number;
    /** Seconds a player waits for a partner before their place lapses; also how long a new pair shows. */
    readonly duoWaitSeconds: number;
    /** Hours before the same two players can be paired again. */
    readonly duoRepeatHours: number;
  };
  /** The feed's endless mix (docs/FEED.md §7). */
  readonly feed: {
    /** The campus day learning turns on for half of players, as a number: 20270201. Zero: the starting table for everyone. */
    readonly learnFrom: number;
  };
  /** The brain (docs/adr/0045-the-brain.md). */
  readonly brain: {
    /**
     * The campus day, as YYYYMMDD, from which the brain chooses the homepage card for its half of the
     * players it may think about, set by hand. 0: no day; it starts when the judge has finished O-01.
     */
    readonly liveFrom: number;
  };
  /** The judge (docs/adr/0046-the-judge.md). */
  readonly experiments: {
    /** 1: when an experiment is over everyone gets the winning arm, and what waited for it starts. 0: verdicts are only written down. */
    readonly act: number;
  };
  /** Save and win back (docs/adr/0039-save-and-win-back.md). */
  readonly winback: {
    /** 1: one message when a membership is ending or a checkout was left. 0: none, and nobody is counted. */
    readonly on: number;
  };
  /** The quick match in the feed (docs/FEED.md §7.6). */
  readonly quick: {
    /** Hands one player may lock in a campus day. Zero: the quick match is off. */
    readonly perDay: number;
  };
  /** The household (docs/HOUSEHOLD.md §3). */
  readonly household: {
    /** Tickets to each roommate who did a chore, once for each time it comes round. */
    readonly chore: number;
    /** Chores that pay one player in a campus day. */
    readonly choresPerDay: number;
    /** What finishing the whole week's list adds to everybody's tickets from playing, in percent, and for how many days. */
    readonly buffPercent: number;
    readonly buffDays: number;
  };
  /** The room's expansions (docs/ROOM.md §6): what each loan is for, in tickets. Paid from play, never charged. */
  readonly room: {
    readonly loft: number;
    readonly nook: number;
  };
}

export const DEFAULT_REWARDS: RewardsConfig = {
  quad: { placement: 5, firstOfDay: 20, dailyCap: 150 },
  daily: { play: 30, scoreMax: 20 },
  onboarding: 150,
  tutorial: 50,
  phoneVerified: 50,
  referral: {
    referrer: 200,
    referred: 100,
    milestones: [
      { count: 1, tickets: 100 },
      { count: 3, tickets: 300, itemId: 'frm_ringleader' },
      { count: 10, tickets: 1000, itemId: 'ttl_headliner' },
      { count: 25, tickets: 2500, itemId: 'bnr_marquee' },
    ],
    gameGoal: 3,
    gameTickets: 150,
  },
  ambassador: { tickets: 100, itemId: 'frm_ambassador', termCap: 50 },
  plus: { tickets: 500, itemId: 'frm_plus' },
  starter: { tickets: 500, itemId: 'frm_open_late' },
  season: {
    id: 'season-1',
    name: 'Season One',
    startsAt: '2026-12-21T00:00:00.000Z',
    endsAt: '2027-03-21T00:00:00.000Z',
    free: [
      { count: 25, tickets: 50 },
      { count: 100, tickets: 75 },
      { count: 250, tickets: 100 },
      { count: 500, tickets: 150 },
      { count: 1000, tickets: 200, itemId: 'ttl_season_one' },
    ],
    paid: [
      { count: 25, tickets: 150 },
      { count: 100, tickets: 200, itemId: 'frm_season_pass' },
      { count: 250, tickets: 250 },
      { count: 500, tickets: 300 },
      { count: 1000, tickets: 400, itemId: 'bnr_season_pass' },
    ],
  },
  creator: { shareBps: 7000, minPrice: 50, maxPrice: 2000, maxPending: 3 },
  market: { open: 1, feeBps: 1000, minPrice: 10, maxPrice: 5000, listsPerDay: 10, buysPerDay: 20, coolingDays: 7, linkDays: 30 },
  guild: { createCost: 100, maxMembers: 50, scoreTop: 10, scoreMemberCap: 200, challengeMembers: 3 },
  retention: {
    maxFreezes: 2,
    freezeEvery: 7,
    freezePrice: 200,
    comebackAfterDays: 7,
    comeback: 150,
    comebackCooldownDays: 30,
    dailiesPerDay: 3,
    dailies: [
      // The spring retune: the three richest tasks pay 50 together (they paid 140), so the daily game's
      // 30 to 50 is the day's main earner (docs/ECONOMY.md §2).
      { count: 1, tickets: 5 },
      { count: 5, tickets: 10 },
      { count: 10, tickets: 10 },
      { count: 15, tickets: 15 },
      { count: 20, tickets: 15 },
      { count: 30, tickets: 20 },
    ],
  },
  schools: { reviewThreshold: 100 },
  pairing: { suggestions: 10, duo: 0, duoWaitSeconds: 120, duoRepeatHours: 24 },
  feed: { learnFrom: 20270201 },
  brain: { liveFrom: 0 },
  experiments: { act: 1 },
  winback: { on: 1 },
  quick: { perDay: 20 },
  household: { chore: 10, choresPerDay: 3, buffPercent: 10, buffDays: 7 },
  room: { loft: 600, nook: 1200 },
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Overlay `patch` on `base`, keeping only keys `base` already has and only sane numbers. */
function overlay<T>(base: T, patch: unknown): T {
  if (!isRecord(patch) || !isRecord(base)) return base;
  const out: Record<string, unknown> = { ...base };
  for (const [key, current] of Object.entries(base)) {
    const next = patch[key];
    if (next === undefined) continue;
    if (typeof current === 'string') {
      if (typeof next === 'string' && next.length > 0 && next.length <= 100) out[key] = next;
    } else if (typeof current === 'number') {
      if (typeof next === 'number' && Number.isInteger(next) && next >= 0 && next <= 1_000_000) out[key] = next;
    } else if (Array.isArray(current)) {
      const ok = Array.isArray(next) && next.every((m) => isRecord(m) && Number.isInteger(m['count']) && Number.isInteger(m['tickets']) && (m['tickets'] as number) >= 0);
      if (ok) out[key] = next;
    } else {
      out[key] = overlay(current, next);
    }
  }
  return out as T;
}

/** `feed.learnFrom` or `brain.liveFrom` as given: 0 (never) or a real calendar day written YYYYMMDD. Anything else is null. */
function learnDay(raw: unknown): number | null {
  if (raw === 0) return 0;
  if (typeof raw !== 'number' || !Number.isInteger(raw) || raw < 20000101 || raw > 99991231) return null;
  const [y, m, d] = [Math.floor(raw / 10000), Math.floor(raw / 100) % 100, raw % 100];
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d ? raw : null;
}

export function mergeRewards(patch: unknown): RewardsConfig {
  const merged = overlay(DEFAULT_REWARDS, patch);
  return {
    ...merged,
    // A creator can never be paid more than the buyer spent.
    creator: { ...merged.creator, shareBps: Math.min(merged.creator.shareBps, 10_000) },
    // A fee can never take more than the price, and a listing is never free.
    market: { ...merged.market, feeBps: Math.min(merged.market.feeBps, 10_000), minPrice: Math.max(1, merged.market.minPrice) },
    // A streak needs at least one day per freeze earned, and at most three dailies show (STREAK_RULES).
    retention: {
      ...merged.retention,
      freezeEvery: Math.max(1, merged.retention.freezeEvery),
      freezePrice: Math.max(1, merged.retention.freezePrice),
      comebackAfterDays: Math.max(2, merged.retention.comebackAfterDays),
      dailiesPerDay: Math.min(3, merged.retention.dailiesPerDay),
    },
    // A season's tiers are climbed in order, so they are kept in ascending order of points.
    season: { ...merged.season, free: [...merged.season.free].sort((a, b) => a.count - b.count), paid: [...merged.season.paid].sort((a, b) => a.count - b.count) },
    // Progress is measured against it, so it is never zero.
    schools: { reviewThreshold: Math.max(1, merged.schools.reviewThreshold) },
    // A wait of zero would time everyone out at once; more than 50 suggestions is a directory, not a suggestion.
    pairing: { ...merged.pairing, suggestions: Math.min(50, merged.pairing.suggestions), duoWaitSeconds: Math.max(10, merged.pairing.duoWaitSeconds) },
    // A day, not an amount: the overlay's ceiling for amounts would refuse every real date.
    // More than fifty hands a day is a grind, not a filler.
    quick: { perDay: Math.min(50, merged.quick.perDay) },
    // A buff past double, or longer than the week that earned it, is not a small thank-you any more.
    household: { ...merged.household, buffPercent: Math.min(100, merged.household.buffPercent), buffDays: Math.min(7, merged.household.buffDays) },
    // A loan of nothing would never close.
    room: { loft: Math.max(1, merged.room.loft), nook: Math.max(1, merged.room.nook) },
    feed: { learnFrom: learnDay(isRecord(patch) && isRecord(patch['feed']) ? patch['feed']['learnFrom'] : undefined) ?? DEFAULT_REWARDS.feed.learnFrom },
    brain: { liveFrom: learnDay(isRecord(patch) && isRecord(patch['brain']) ? patch['brain']['liveFrom'] : undefined) ?? DEFAULT_REWARDS.brain.liveFrom },
  };
}

export function loadRewards(env: Record<string, string | undefined> = process.env, warn: (m: string) => void = () => undefined): RewardsConfig {
  const file = env['AFTERCLASS_REWARDS_FILE'];
  if (!file) return DEFAULT_REWARDS;
  try {
    return mergeRewards(JSON.parse(readFileSync(file, 'utf8')));
  } catch {
    // ponytail: a bad file falls back to the defaults instead of taking the API down; the warning says so.
    warn(`AFTERCLASS_REWARDS_FILE could not be read (${file}); using the default reward table.`);
    return DEFAULT_REWARDS;
  }
}
