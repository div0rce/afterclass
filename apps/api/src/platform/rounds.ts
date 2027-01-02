// apps/api — rounds (docs/FEED.md §7.17, ADR-0067): which games have one this reader may play in the feed
// now, by which rules, and what a finished one leaves behind for the next player. The run itself is dealt
// and judged where every solo run is (runs.ts).
import { feed as feedRules, moments, platform as contracts, rounds as rules, runs } from '@quad/core';
import * as sandwich from '@quad/sandwich';
import { campusOffers, titleOf } from '@quad/config';
import { arcadeGameEnabled, inAppToo } from '@quad/config/games';
import type { SoloDeal } from '@quad/db';
import { unknownTo } from './adults.js';
import { duelOpen } from './duel.js';
import { toCard } from './http.js';
import { beatOutcome, endMoments, factsOf, offerMoment } from './moments.js';
import type { Platform } from './platform.js';
import { campusZone } from './streaks.js';

const DAY_MS = 86_400_000;

/** Every round's rules, by the game's registry id. */
export const ROUND_RULES: Readonly<Record<rules.RoundGame, runs.RunRules<unknown>>> = {
  // Nothing here looks inside a game's state, so each game's own type ends here.
  bus: rules.BUS as unknown as runs.RunRules<unknown>,
  squirrels: rules.SQUIRRELS as unknown as runs.RunRules<unknown>,
  sandwich: sandwich.ROUND as unknown as runs.RunRules<unknown>,
  exam: rules.EXAM as unknown as runs.RunRules<unknown>,
  deadline: rules.DEADLINE as unknown as runs.RunRules<unknown>,
};

/** Whether a game's round may be dealt: the game itself is on, at this campus. Squirrels is switched on as a game for two. */
export const roundOpen = (game: rules.RoundGame, tenantId: string): boolean => (game === 'squirrels' ? duelOpen(game, tenantId) : arcadeGameEnabled(game) && campusOffers(tenantId, game));

/** The rounds this reader may play, in the order theirs come up today. A visitor is offered none that is for adults. */
export async function roundsFor(platform: Platform, who: { readonly tenantId: string; readonly userId: string | null; readonly inApp: boolean; readonly fresh?: boolean }, day: string): Promise<rules.RoundOffer[]> {
  const open = rules.ROUND_GAMES.filter((g) => roundOpen(g, who.tenantId) && (!who.inApp || inAppToo(g)));
  const secret = await unknownTo(platform, open, who);
  const known = open.filter((g) => !secret.has(g)).map((game) => ({ game, name: titleOf(game, who.inApp) }));
  return feedRules.roundOrder(known, who.fresh ? null : who.userId, day);
}

/** A moment that is somebody's round of this game, if this player may still have a go at it. */
export async function roundMoment(platform: Platform, input: { tenantId: string; userId: string; game: rules.RoundGame; id: string; now: Date }) {
  const row = (await platform.repo.moments.open({ tenantId: input.tenantId, readerId: input.userId, now: input.now, limit: 1, id: input.id }))[0];
  const was = row && row.type === 'ghost' && row.game === input.game ? moments.readRound(row.about) : null;
  return row && was && was.version === ROUND_RULES[input.game].version && runs.isSeed(was.seed) ? { row, seed: was.seed } : null;
}

/**
 * What a finished round comes to. Played against somebody, the go at theirs is decided now: it is written
 * down once, when it is finished, so a round that is swiped away costs nothing. A good enough one is left
 * for the next player, in place of the one this player left before.
 */
export async function roundDone(platform: Platform, run: SoloDeal, userId: string, score: number, now: Date): Promise<rules.RoundLeft> {
  const { tenantId } = run;
  const game = run.game as rules.RoundGame;
  let against: rules.RoundLeft['against'];
  // They were let at it when it was dealt. Its player may have left a newer one since, which must not cost anybody the go they are in.
  const met = run.momentId === null ? null : await platform.repo.moments.one(run.momentId);
  const theirs = met ? factsOf(met).score : undefined;
  const owner = met ? (await platform.repo.accounts.cards([met.ownerUserId])).get(met.ownerUserId) : undefined;
  if (met && owner && theirs !== undefined) {
    const outcome = beatOutcome(score, theirs);
    if (await platform.repo.moments.tryOnce({ momentId: met.id, userId, outcome, now })) {
      if (!(await platform.repo.accounts.isSynthetic(userId))) {
        const day = contracts.localDay(now, campusZone(tenantId));
        const count = (key: string): Promise<unknown> => platform.repo.growth.count(day, tenantId, 'moments', key).catch((err: unknown) => platform.warn('a moment counter failed', err));
        await count(`${game}.tried`);
        if (outcome === 'beat') await count(`${game}.beat`);
      }
      against = { handle: toCard({ ...owner, displayName: null }).handle, outcome, score: theirs, ...(await platform.repo.moments.tally(met.id)) };
    }
  }
  if (score < rules.ROUND_WORDS[game].good) return { left: false, ...(against ? { against } : {}) };
  const about = moments.roundAbout(run.seed, run.version);
  const made = await offerMoment(platform, { tenantId, game, type: 'ghost', ownerId: userId, about, facts: { score }, play: { round: true }, expiresAt: new Date(now.getTime() + moments.DUEL_DAYS * DAY_MS) }, now);
  if (made !== null) await endMoments(platform, { tenantId, game, type: 'ghost', ownerUserId: userId, keepAbout: about, now });
  return { left: made !== null, ...(against ? { against } : {}) };
}
