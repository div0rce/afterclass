// apps/api — the games that make playable moments today, and how a try at each is judged
// (docs/MOMENTS.md §5). Each is one `MomentGame`. What a reader has to find out (the other hand, the
// throws to come) is read here from the game's own rows when the try arrives; it is never on a card.
//
//   daily  beat     another player's score on today's five; decided when the reader finishes theirs
//   quick  ghost    a player on a run of wins, met hand against hand in the card
//   rps    replay   a bracket match from the point its winner was one round from out
//   quad   turf     a ninth of the canvas one player holds; decided by what the reader paints
//   bus, deadline  beat  a solo run's score (docs/RUNS.md); decided by the reader's next run
//   exam       beat  the same, with a GPA as the score
//   list   beat     how far a player got at a house; decided by the reader's next try at it
//   bus, squirrels, sandwich, exam, deadline  ghost  a round somebody played in the feed (rounds.ts); decided when the reader's own ends
//   squirrels  beat  the fries a player had left when they won; decided by the reader's next match
//   ground  beat     the days a player lasted in Common Ground; decided as the reader's own run goes on
import { ground, house, moments as rules, platform as contracts, quick, rounds, rps } from '@quad/core';
import { campusOffers } from '@quad/config';
import { loadGames, withStatus } from '@quad/config/games';
import type { Platform } from './platform.js';
import { listOpen } from './house.js';
import { dailyOpen } from './daily.js';
import { duelOpen } from './duel.js';
import { mayKnow } from './adults.js';
import { RUN_RULES, runOpen } from './runs.js';
import { ROUND_RULES, roundOpen } from './rounds.js';
import { daysOf, groundOpen } from './ground.js';
import { beatOutcome, endMoments, factsOf, offerMoment, playOf, type MomentCtx, type MomentGame, type OpenTry } from './moments.js';
import { lockHand, quickPerDay } from './quick.js';
import { turningPointOf } from './rps.js';
import { campusZone } from './streaks.js';

const HOUR_MS = 3_600_000;

/** Today's five, with somebody's score to beat. Open to a reader who has not finished theirs. */
const daily: MomentGame = {
  game: 'daily', type: 'beat',
  open: async ({ platform, tenantId, userId, now }, moment) => {
    if (!dailyOpen(tenantId) || moment.about !== contracts.localDay(now, campusZone(tenantId))) return false;
    const run = await platform.repo.daily.run(tenantId, moment.about, { userId });
    return !run || run.finishedAt === null;
  },
  parse: () => ({}),
  // Decided by `scored`, when the reader's own five are done. They can be finished in another tab
  // between `open` and the try being stored, and then nothing would come to decide it: so it is
  // looked at again here, after the try is stored.
  judge: async ({ platform, tenantId, userId }, moment) => {
    const run = await platform.repo.daily.run(tenantId, moment.about, { userId });
    const theirs = factsOf(moment).score;
    return { outcome: run && run.finishedAt !== null && run.provisional !== null && theirs !== undefined ? beatOutcome(run.provisional, theirs) : 'open' };
  },
};

/** A hand on a run of wins. The try is a quick match against exactly that hand, and counts as one. */
const quickGhost: MomentGame = {
  game: 'quick', type: 'ghost',
  open: async ({ platform, tenantId, userId, now }) => {
    const perDay = quickPerDay(platform);
    if (perDay <= 0) return false;
    return quick.handsLeft(perDay, await platform.repo.quick.playedOn(userId, contracts.localDay(now, campusZone(tenantId)))) > 0;
  },
  parse: (body) => (quick.isHand(body['moves']) ? body['moves'] : null),
  judge: async ({ platform, tenantId, userId }, moment, attempt) => {
    const locked = await lockHand(platform, { tenantId, userId, moves: attempt as quick.Hand, targetPlayId: moment.about });
    if (locked.state === 'full') return { gone: "That's every hand for today." };
    if (locked.state !== 'played') return { gone: 'That hand has moved on.' };
    const outcome = locked.score.outcome === 'won' ? 'beat' : locked.score.outcome === 'lost' ? 'missed' : 'level';
    return { outcome, reveal: { theirs: [...locked.theirs], mine: locked.score.mine, their: locked.score.theirs, left: locked.left } };
  },
};

/** A finished bracket match, from where it turned. The throws met are the ones the other player really made. */
const rpsReplay: MomentGame = {
  game: 'rps', type: 'replay',
  parse: (body, moment) => {
    const moves = body['moves'];
    const throws = playOf(moment)['throws'];
    return Array.isArray(moves) && moves.length === throws && moves.every(rps.isMove) ? moves : null;
  },
  judge: async ({ platform, tenantId }, moment, attempt) => {
    const tournamentId = await platform.repo.rps.tournamentOf(moment.about);
    const match = tournamentId ? (await platform.repo.rps.get(tournamentId))?.matches.find((m) => m.id === moment.about) : undefined;
    const point = match ? turningPointOf(match) : null;
    const loser = match ? (match.winnerSeat === 0 ? match.seatB : match.seatA) : null;
    if (!match || !point || !loser) return { gone: 'That match is gone.' };
    // The throws are the loser's: one who has since asked not to be shown, or left, is not played against.
    const [hidden, gone] = await Promise.all([platform.repo.feed.hiddenAmong([loser]), platform.repo.feed.goneAmong(tenantId, [loser])]);
    if (hidden.has(loser) || gone.has(loser)) return { gone: 'That match is gone.' };
    const result = rules.playReplay(point, attempt as string[]);
    return { outcome: result.outcome, reveal: { met: [...result.met], mine: result.mine, their: result.theirs } };
  },
};

/** How often one campus's canvas is read for who holds what. */
const TURF_EVERY_MS = 5 * 60_000;
const turfReadAt = new Map<string, number>();
/** For tests: forget when each campus was last read. */
export const resetTurf = (): void => turfReadAt.clear();

async function quadCanvas(platform: Platform, tenantId: string, now: Date): Promise<{ id: string; width: number; height: number } | null> {
  const quad = withStatus(loadGames(), now.getTime()).find((g) => g.id === 'quad');
  if (!(quad?.playable ?? false) || !campusOffers(tenantId, 'quad')) return null;
  const canvas = await platform.quad.findCurrentCanvas(tenantId);
  return canvas ? { id: canvas.id, width: canvas.width, height: canvas.height } : null;
}

const turfAbout = (canvasId: string, part: number): string => `${canvasId}:${part}`;

/**
 * Who holds each ninth of the campus's canvas, made into moments. Quad's own write path is not
 * touched: the canvas is read here, at most every few minutes for a campus, when someone's feed asks.
 * A ninth that changed hands ends the old holder's moment.
 */
export async function refreshTurf(platform: Platform, tenantId: string, now: Date): Promise<void> {
  if (now.getTime() - (turfReadAt.get(tenantId) ?? -Infinity) < TURF_EVERY_MS) return;
  turfReadAt.set(tenantId, now.getTime());
  const canvas = await quadCanvas(platform, tenantId, now);
  if (!canvas) return;
  const held = rules.holders(await platform.repo.moments.turf({ canvasId: canvas.id, width: canvas.width, height: canvas.height }));
  for (let part = 0; part < rules.PARTS.length; part++) {
    const holder = held.find((h) => h.part === part);
    await endMoments(platform, { tenantId, game: 'quad', type: 'turf', about: turfAbout(canvas.id, part), ...(holder ? { keepOwner: holder.ownerId } : {}), now });
    if (holder) {
      await offerMoment(platform, {
        tenantId, game: 'quad', type: 'turf', ownerId: holder.ownerId, about: turfAbout(canvas.id, part), facts: { held: holder.held },
        play: { part: rules.PARTS[part] as string }, expiresAt: new Date(now.getTime() + rules.TURF_HOURS * HOUR_MS),
      }, now);
    }
  }
}

/**
 * How a turf try went: taken when the player painted over one of the holder's cells there within the
 * try's own 24 hours, whatever has become of the moment since; missed when that time ran out or the
 * canvas was replaced. Null while it can still be done.
 */
async function decideTurf(platform: Platform, { userId, at, moment }: OpenTry, now: Date): Promise<'beat' | 'missed' | null> {
  const cut = moment.about.lastIndexOf(':');
  const [canvasId, part] = [moment.about.slice(0, cut), Number(moment.about.slice(cut + 1))];
  const until = new Date(at.getTime() + rules.TURF_HOURS * HOUR_MS);
  if (await platform.repo.moments.tookFrom({ canvasId, part, userId, ownerUserId: moment.ownerUserId, since: at, until })) return 'beat';
  if (now.getTime() > until.getTime()) return 'missed';
  return (await quadCanvas(platform, moment.tenantId, now))?.id === canvasId ? null : 'missed';
}

/** Decide the reader's open turf tries that can be decided now. */
async function settleTurf({ platform, userId, now }: MomentCtx): Promise<void> {
  for (const t of await platform.repo.moments.openTries({ userId, game: 'quad' })) {
    const outcome = await decideTurf(platform, { ...t, userId }, now);
    if (outcome) await platform.repo.moments.settle({ momentId: t.moment.id, userId, outcome, now });
  }
}

const quadTurf: MomentGame = {
  game: 'quad', type: 'turf',
  open: async ({ platform, tenantId, now }, moment) => {
    const canvas = await quadCanvas(platform, tenantId, now);
    return canvas !== null && moment.about.startsWith(`${canvas.id}:`) && (factsOf(moment).held ?? 0) >= rules.TURF_MIN;
  },
  parse: () => ({}),
  judge: async () => ({ outcome: 'open' }),
  own: { hours: rules.TURF_HOURS, decide: decideTurf },
  refresh: async (ctx) => {
    await refreshTurf(ctx.platform, ctx.tenantId, ctx.now);
    await settleTurf(ctx);
  },
};

/**
 * A match won, with the fries its winner had left. Decided by `scored` when the reader's next match
 * ends. The owner's next win replaces it, which must not cost a reader the match they are in, so a try
 * keeps its own time.
 */
const squirrelsBeat: MomentGame = {
  game: 'squirrels', type: 'beat',
  open: async ({ tenantId }) => duelOpen('squirrels', tenantId),
  parse: () => ({}),
  judge: async () => ({ outcome: 'open' }),
  own: { hours: rules.DUEL_HOURS, decide: async (_platform, attempt, now) => (now.getTime() - attempt.at.getTime() >= rules.DUEL_HOURS * HOUR_MS ? 'missed' : null) },
};

/**
 * A solo run's score, for anyone to beat. Each run is its own crowd, so a try is decided by the
 * reader's next run that began after they took it, like a head-to-head win.
 */
const soloBeat = (game: string): MomentGame => ({
  game, type: 'beat',
  open: async ({ platform, tenantId, userId, inApp }) => runOpen(game, tenantId) && mayKnow(platform, game, { userId, inApp: inApp === true }),
  parse: () => ({}),
  judge: async () => ({ outcome: 'open' }),
  own: squirrelsBeat.own as NonNullable<MomentGame['own']>,
});

/**
 * A round somebody left in the feed, for the same go. It is dealt and decided as a run (rounds.ts), so the
 * try route takes none of these: a try is written down when the round is finished, with how it went.
 */
const roundGhost = (game: rounds.RoundGame): MomentGame => ({
  game, type: 'ghost',
  open: async ({ platform, tenantId, userId, inApp }, moment) => roundOpen(game, tenantId) && rules.readRound(moment.about)?.version === ROUND_RULES[game].version && mayKnow(platform, game, { userId, inApp: inApp === true }),
  parse: () => null,
  judge: async () => ({ gone: 'That one is played in the feed.' }),
});

/**
 * Days somebody lasted. Decided by `groundDay` after each of the reader's own nights, once their run has
 * got further or is over. A reader whose run is already past it has nothing to beat.
 */
const groundBeat: MomentGame = {
  game: ground.GROUND, type: 'beat',
  open: async ({ platform, tenantId, userId }, moment) => groundOpen(tenantId) && (await daysOf(platform, userId)) < (factsOf(moment).score ?? 0),
  parse: () => ({}),
  judge: async () => ({ outcome: 'open' }),
  own: { hours: ground.TRY_DAYS * 24, decide: async (_platform, attempt, now) => (now.getTime() - attempt.at.getTime() >= ground.TRY_DAYS * 24 * HOUR_MS ? 'missed' : null) },
};

/** A run at a house: decided when the reader's next try at that same house ends (house.ts). A door shut since is not offered. */
const listBeat: MomentGame = {
  game: 'list', type: 'beat',
  open: async ({ platform, tenantId }, moment) => {
    const id = String(playOf(moment)['house'] ?? '');
    return listOpen(tenantId) && (house.madeUp(id) !== undefined || (await platform.repo.clubs.doors(tenantId)).some((g) => `crew:${g.id}` === id));
  },
  parse: () => ({}),
  judge: async () => ({ outcome: 'open' }),
  own: { hours: rules.DUEL_HOURS, decide: async (_platform, attempt, now) => (now.getTime() - attempt.at.getTime() >= rules.DUEL_HOURS * HOUR_MS ? 'missed' : null) },
};

/** Every game that makes moments today. A new game adds itself here (docs/MOMENTS.md §6). */
export const MOMENT_GAMES: readonly MomentGame[] = [daily, quickGhost, rpsReplay, quadTurf, squirrelsBeat, ...Object.keys(RUN_RULES).map(soloBeat), ...rounds.ROUND_GAMES.map(roundGhost), groundBeat, listBeat];
