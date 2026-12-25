// apps/api — the games that make playable moments today, and how a try at each is judged
// (docs/MOMENTS.md §5). Each is one `MomentGame`. What a reader has to find out (the other hand, the
// throws to come) is read here from the game's own rows when the try arrives; it is never on a card.
//
//   daily  beat     another player's score on today's five; decided when the reader finishes theirs
//   quick  ghost    a player on a run of wins, met hand against hand in the card
//   rps    replay   a bracket match from the point its winner was one round from out
//   quad   turf     a ninth of the canvas one player holds; decided by what the reader paints
import { moments as rules, platform as contracts, quick, rps } from '@quad/core';
import { campusOffers } from '@quad/config';
import { loadGames, withStatus } from '@quad/config/games';
import type { Platform } from './platform.js';
import { dailyOpen } from './daily.js';
import { endMoments, factsOf, offerMoment, playOf, type MomentCtx, type MomentGame } from './moments.js';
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
  // Decided by `scored`, when the reader's own five are done.
  judge: async () => ({ outcome: 'open' }),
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

/** Decide the reader's open turf tries: taken when they painted over one of the holder's cells there, missed when the time ran out. */
async function settleTurf({ platform, tenantId, userId, now }: MomentCtx): Promise<void> {
  const tries = await platform.repo.moments.openTries({ userId, game: 'quad' });
  if (tries.length === 0) return;
  const canvas = await quadCanvas(platform, tenantId, now);
  for (const t of tries) {
    const [canvasId, part] = [t.moment.about.slice(0, t.moment.about.lastIndexOf(':')), Number(t.moment.about.slice(t.moment.about.lastIndexOf(':') + 1))];
    const took = canvas !== null && canvas.id === canvasId && Number.isInteger(part)
      && (await platform.repo.moments.tookFrom({ canvasId, width: canvas.width, height: canvas.height, part, userId, ownerUserId: t.moment.ownerUserId, since: t.at }));
    if (took) await platform.repo.moments.settle({ momentId: t.moment.id, userId, outcome: 'beat', now });
    else if (now.getTime() - t.at.getTime() >= rules.TURF_HOURS * HOUR_MS || canvas === null || canvas.id !== canvasId) await platform.repo.moments.settle({ momentId: t.moment.id, userId, outcome: 'missed', now });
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
  refresh: async (ctx) => {
    await refreshTurf(ctx.platform, ctx.tenantId, ctx.now);
    await settleTurf(ctx);
  },
};

/** Every game that makes moments today. A new game adds itself here (docs/MOMENTS.md §6). */
export const MOMENT_GAMES: readonly MomentGame[] = [daily, quickGhost, rpsReplay, quadTurf];
