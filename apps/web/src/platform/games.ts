// apps/web — Afterclass game registry (server-only data; plain functions so it is unit-testable).
// Afterclass is the parent platform; each GAME lives on its own subdomain. Games are a separate axis
// from UNIVERSITY tenants (@quad/config TENANTS): a game is "what you play", a tenant is "whose campus
// it is". Quad stays multi-tenant underneath; this registry only drives the platform landing page.
//
// The dates themselves (Week 01, break-aware weekly slots, operator overrides) come from
// `@quad/config/games`, which the API's release alerts read too.
import { GAMES, getGame } from '@quad/config';
import { duelGameEnabled, valentineStatus, withStatus, type GameDefinition, type ScheduledGame, type WeekSlot } from '@quad/config/games';
import { valentine } from '@quad/core';

export { dailyGameEnabled, dailyPromptSeconds, duelGameEnabled, launchAt, loadGames, loadWeeks, weekSlots, withStatus, type GameDefinition, type GameRun, type GameStatus, type ScheduledGame, type WeekSlot } from '@quad/config/games';

/** In early access: playable before launch is set, so not "out" and not "released". */
export function isEarlyAccess(g: ScheduledGame): boolean {
  return g.playable && g.releaseAt === null;
}

/** One week ahead on the arcade's schedule. */
export interface ComingWeek {
  readonly week: number;
  /** Null until launch is set: the week is then named by its number. */
  readonly startsAt: string | null;
  /** The game that runs; null for a re-run week whose game has not been named. */
  readonly game: Pick<ScheduledGame, 'id' | 'name' | 'tagline'> | null;
  readonly rerun: boolean;
}

/** A seasonal game that is announced and cannot be played yet: a cover with one line, no day and no link. */
export type SoonGame = Pick<ScheduledGame, 'id' | 'name' | 'tagline'>;

/**
 * Whether Valentine is announced at `now`: from December until the fourteenth of February, on the
 * launch campus's clock. Its room is not built yet, so it is announced and never more; once the
 * fourteenth has come without it, nothing says it is coming.
 */
export function valentineAnnounced(now: number, env: Record<string, string | undefined> = process.env): boolean {
  const { phase } = valentineStatus(now, env);
  return phase === 'soon' || phase === 'open';
}

/** The seasonal games the arcade announces at `now`. */
export function announced(now: number, env: Record<string, string | undefined> = process.env): readonly SoonGame[] {
  const game = getGame(valentine.VALENTINE_GAME);
  return game && valentineAnnounced(now, env) ? [game] : [];
}

/** A head-to-head game that is on (docs/DUELS.md): it has no week, and is played on the platform itself. */
export type DuelGame = SoonGame & { readonly path: string };

/** The head-to-head games that are on. */
export function openDuels(env: Record<string, string | undefined> = process.env): readonly DuelGame[] {
  return GAMES.flatMap(({ id, name, tagline, path }) => (path && duelGameEnabled(id, env) ? [{ id, name, tagline, path }] : []));
}

/** How many weeks ahead the arcade lists. */
export const WEEKS_AHEAD = 4;

export interface Lineup {
  /** The live game, else the most recent playable one (early access before launch); null before Week 01. */
  readonly featured: ScheduledGame | null;
  /** The next game to release (earliest future release date), for the countdown. */
  readonly next: ScheduledGame | null;
  readonly games: readonly ScheduledGame[];
  /** The weeks still to come, soonest first, at most `WEEKS_AHEAD`. Empty when no schedule was passed. */
  readonly coming: readonly ComingWeek[];
  /** Games whose week is over, the latest first, without the featured one. */
  readonly past: readonly ScheduledGame[];
  /** Seasonal games that are announced and not open (`announced`). Never featured, next, coming or past. */
  readonly soon: readonly SoonGame[];
  /** Head-to-head games that are on (`openDuels`). Never featured, next, coming or past. */
  readonly duels: readonly DuelGame[];
}

export function lineup(games: readonly GameDefinition[], now: number, weeks: readonly WeekSlot[] = [], soon: readonly SoonGame[] = [], duels: readonly DuelGame[] = []): Lineup {
  const scheduled = [...withStatus(games, now)].sort((a, b) => a.week - b.week);
  const live = scheduled.filter((g) => g.status === 'live');
  const played = scheduled.filter((g) => g.playable);
  // A disabled game whose date has passed is delayed, not "next": the countdown would sit at zero.
  // Before launch no game has a date, so there is no next release and no countdown.
  const upcoming = scheduled.filter((g): g is ScheduledGame & { releaseAt: string } => g.status === 'upcoming' && g.releaseAt !== null && Date.parse(g.releaseAt) > now);
  const lastEnd = (g: ScheduledGame): number => Math.max(0, ...g.runs.filter((r) => Date.parse(r.endsAt) <= now).map((r) => Date.parse(r.endsAt)));
  // Between weeks the game whose run ended last stays on top: a game that came back is the latest, whatever its first week was.
  const featured = live.at(-1) ?? [...played].sort((a, b) => lastEnd(a) - lastEnd(b) || a.week - b.week).at(-1) ?? null;
  const next = [...upcoming].sort((a, b) => Date.parse(a.releaseAt) - Date.parse(b.releaseAt))[0] ?? null;
  const shown = featured ?? next;
  const byId = new Map(scheduled.map((g) => [g.id, g]));
  // With dates, a week is ahead while it has not opened. Without them (launch not set) every week
  // but the first is ahead: Week 1 is the game already in early access.
  const coming = weeks
    .filter((w) => (w.startsAt === null ? w.week > 1 : Date.parse(w.startsAt) > now))
    // A pinned date can move a week past the one after it: the soonest opening comes first.
    .sort((a, b) => (a.startsAt === null || b.startsAt === null ? a.week - b.week : Date.parse(a.startsAt) - Date.parse(b.startsAt) || a.week - b.week))
    .slice(0, WEEKS_AHEAD)
    .map((w): ComingWeek => ({ week: w.week, startsAt: w.startsAt, game: w.gameId ? byId.get(w.gameId) ?? getGame(w.gameId) ?? null : null, rerun: w.rerun }));
  const past = scheduled
    .filter((g) => g.id !== shown?.id && (g.status === 'ended' || g.status === 'archived'))
    .sort((a, b) => lastEnd(b) - lastEnd(a));
  return { featured, next, games: scheduled, coming, past, soon, duels };
}

/** One cover on the arcade's shelf. */
export type ShelfEntry =
  /** A game whose week is over. It stays open for another go while it is still playable. */
  | { readonly kind: 'played'; readonly game: ScheduledGame }
  /** A game that can be played now and is not the one on top (a second game in early access). */
  | { readonly kind: 'open'; readonly game: ScheduledGame }
  /** A head-to-head game, open at any hour. */
  | { readonly kind: 'duel'; readonly game: DuelGame }
  /** A week still to come. */
  | { readonly kind: 'week'; readonly week: ComingWeek }
  /** A seasonal game that is announced and not open. */
  | { readonly kind: 'soon'; readonly game: SoonGame };

/**
 * The season as one shelf beside the game on top, in the order the weeks run: the games already
 * played, any other game open now, the head-to-head games, the weeks ahead, then any seasonal game that
 * is announced. The game on top is never on it, and neither is the first week of a game the page already shows (on top, or open on the shelf as a link). A week
 * that brings a game back is always listed: that is news about the week, not the game again.
 */
export function shelf({ featured, next, games, coming, past, soon, duels }: Lineup): readonly ShelfEntry[] {
  const top = featured ?? next;
  const open = games.filter((g) => g.playable && g.id !== top?.id && !past.some((p) => p.id === g.id));
  const shown = new Set([...(top ? [top.id] : []), ...open.map((g) => g.id)]);
  return [
    ...[...past].sort((a, b) => a.week - b.week).map((game): ShelfEntry => ({ kind: 'played', game })),
    ...open.map((game): ShelfEntry => ({ kind: 'open', game })),
    ...duels.map((game): ShelfEntry => ({ kind: 'duel', game })),
    ...coming.filter((w) => w.rerun || !w.game || !shown.has(w.game.id)).map((week): ShelfEntry => ({ kind: 'week', week })),
    ...soon.map((game): ShelfEntry => ({ kind: 'soon', game })),
  ];
}
