// @quad/config/lineup — what the arcade shows, in what order and in what words (docs/FRONTEND.md §9b).
// The website draws it (apps/web/src/platform/landing.tsx) and the API sends it to the iPhone app
// (GET /api/v1/arcade), so both read the season from this one place. Server-only, like the schedule.
import { valentine, type platform } from '@quad/core';
import { arcadeGameEnabled, dailyGameEnabled, duelGameEnabled, loadGames, loadWeeks, openGameEnabled, pairGameEnabled, valentineStatus, withStatus, type GameDefinition, type ScheduledGame, type WeekSlot } from './games.js';
import { forAdults, GAMES, getGame, LATER_GAMES } from './platform.js';

type Env = Record<string, string | undefined>;

/** Afterclass launches at Rutgers, so release dates are shown in campus time. */
const CAMPUS_TZ = 'America/New_York';

/** "Dec 8" in campus time. */
export function formatRelease(iso: string): string {
  return new Intl.DateTimeFormat('en-US', { timeZone: CAMPUS_TZ, month: 'short', day: 'numeric' }).format(new Date(iso));
}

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

/**
 * A seasonal game on the shelf. Announced, it is a cover with one line, no day and no link. Once an
 * operator has switched it on and its season has opened, it carries the way into its room and a line
 * that says where the season stands.
 */
export interface SoonGame extends Pick<ScheduledGame, 'id' | 'name' | 'tagline'> {
  /** Where it is played. Left out while it is only announced. */
  readonly href?: string;
  /** The line over the tagline. Left out while it is only announced: the shelf says "Coming soon". */
  readonly when?: string;
}

/**
 * Whether Valentine is announced at `now`: from December until the fourteenth of February, on the
 * launch campus's clock. Switched off it is announced and never more, on the calendar's own days
 * whatever days an operator has pinned; once the fourteenth has come without it, nothing says it is
 * coming.
 */
export function valentineAnnounced(now: number, env: Env = process.env): boolean {
  const status = valentineStatus(now, env);
  const phase = status.enabled ? status.phase : valentineStatus(now, {}).phase;
  return phase === 'soon' || phase === 'open';
}

/** What the shelf says over Valentine's cover while its room can be walked into. */
const VALENTINE_WHEN: Readonly<Partial<Record<valentine.Phase, string>>> = { open: 'Out now', matching: 'Matches soon', revealed: 'Matches are out' };

/**
 * The seasonal games on the arcade's shelf at `now`. Valentine, switched on, is a way into its room
 * from the day its games open until its season ends; before that, and while it is switched off, it
 * is only announced.
 */
export function announced(now: number, env: Env = process.env): readonly SoonGame[] {
  const game = getGame(valentine.VALENTINE_GAME);
  if (!game) return [];
  const { enabled, phase } = valentineStatus(now, env);
  const when = enabled ? VALENTINE_WHEN[phase] : undefined;
  if (when) return [{ id: game.id, name: game.name, tagline: game.tagline, href: '/valentine', when }];
  return valentineAnnounced(now, env) ? [{ id: game.id, name: game.name, tagline: game.tagline }] : [];
}

/** A head-to-head game (docs/DUELS.md) or a game for two (docs/GROUND.md) that is on: it has no week, and is played on the platform itself. */
export interface DuelGame extends Pick<ScheduledGame, 'id' | 'name' | 'tagline'> {
  readonly path: string;
  /** What its cover says of when it can be played. Left out, `1v1`. */
  readonly when?: string;
  /** The word over its cover. Left out: "1v1". */
  readonly when?: string;
}

/** The head-to-head games that are on, then the games for two. */
export function openDuels(env: Env = process.env): readonly DuelGame[] {
  return [
    ...GAMES.flatMap(({ id, name, tagline, path }) => (path && duelGameEnabled(id, env) ? [{ id, name, tagline, path }] : [])),
    ...GAMES.flatMap(({ id, name, tagline, path }) => (path && pairGameEnabled(id, env) ? [{ id, name, tagline, path, when: '2 players' }] : [])),
  ];
}

/** A quick game that is on, played on the platform itself at any hour. */
export type QuickGame = DuelGame;

/** The quick arcade games that are on, in the registry's order. Games for adults are left out: these go to everyone, signed in or not. */
export function openArcade(env: Env = process.env): readonly QuickGame[] {
  return GAMES.flatMap(({ id, name, tagline, path }) => (path && !forAdults(id) && arcadeGameEnabled(id, env) ? [{ id, name, tagline, path }] : []));
}

/** The covers of the games for adults that are on. Only ever sent to a player who may see them (ADR-0050). */
export function adultCovers(env: Env = process.env): readonly platform.ArcadeCover[] {
  return GAMES.flatMap(({ id, name, tagline, path }) => (path && forAdults(id) && arcadeGameEnabled(id, env) ? [cover({ kind: 'quick', game: { id, name, tagline, path } })] : []));
}

/**
 * The party room (docs/PARTY.md), on the shelf beside the head-to-head games while it is on and there is
 * at least one game to play in it. The games themselves have no cover: a room is the only way in.
 */
export function openRooms(env: Env = process.env): readonly DuelGame[] {
  if (!GAMES.some((g) => g.cadence === 'open' && !g.path && openGameEnabled(g.id, env))) return [];
  return GAMES.flatMap(({ id, name, tagline, path }) => (id === 'party' && path && openGameEnabled(id, env) ? [{ id, name, tagline, path, when: 'In one room' }] : []));
}

/** How many weeks ahead the arcade lists. */
export const WEEKS_AHEAD = 4;

export interface Lineup {
  /** The live game, else the most recent playable one; before launch, the earliest week's game that is open. Null when none can be played. */
  readonly featured: ScheduledGame | null;
  /** The next game to release (earliest future release date), for the countdown. */
  readonly next: ScheduledGame | null;
  readonly games: readonly ScheduledGame[];
  /** The weeks still to come, soonest first, at most `WEEKS_AHEAD`. Empty when no schedule was passed. */
  readonly coming: readonly ComingWeek[];
  /** Games whose week is over, the latest first, without the featured one. */
  readonly past: readonly ScheduledGame[];
  /** Seasonal games, announced or open in a room of their own (`announced`). Never featured, next, coming or past. */
  readonly soon: readonly SoonGame[];
  /** Head-to-head games that are on (`openDuels`), and the party room (`openRooms`). Never featured, next, coming or past. */
  readonly duels: readonly DuelGame[];
  /** Quick arcade games that are on (`openArcade`). Never featured, next, coming or past. */
  readonly quick: readonly QuickGame[];
}

export function lineup(games: readonly GameDefinition[], now: number, weeks: readonly WeekSlot[] = [], soon: readonly SoonGame[] = [], duels: readonly DuelGame[] = [], quick: readonly QuickGame[] = []): Lineup {
  const scheduled = [...withStatus(games, now)].sort((a, b) => a.week - b.week);
  const live = scheduled.filter((g) => g.status === 'live');
  const played = scheduled.filter((g) => g.playable);
  // A disabled game whose date has passed is delayed, not "next": the countdown would sit at zero.
  // Before launch no game has a date, so there is no next release and no countdown.
  const upcoming = scheduled.filter((g): g is ScheduledGame & { releaseAt: string } => g.status === 'upcoming' && g.releaseAt !== null && Date.parse(g.releaseAt) > now);
  const lastEnd = (g: ScheduledGame): number => Math.max(0, ...g.runs.filter((r) => Date.parse(r.endsAt) <= now).map((r) => Date.parse(r.endsAt)));
  // Before launch nothing has come out, so no game is the latest: Week 1's game is the one shown, and a
  // later game open beside it (a test site's) waits its turn on the shelf.
  // Between weeks the game whose run ended last stays on top: a game that came back is the latest, whatever its first week was.
  const featured = live.at(-1) ?? played.find(isEarlyAccess) ?? [...played].sort((a, b) => lastEnd(a) - lastEnd(b) || a.week - b.week).at(-1) ?? null;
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
  return { featured, next, games: scheduled, coming, past, soon, duels, quick };
}

/** One cover on the arcade's shelf. */
export type ShelfEntry =
  /** A game whose week is over. It stays open for another go while it is still playable. */
  | { readonly kind: 'played'; readonly game: ScheduledGame }
  /** A game that can be played now and is not the one on top (a second game in early access). */
  | { readonly kind: 'open'; readonly game: ScheduledGame }
  /** A head-to-head game, open at any hour. */
  | { readonly kind: 'duel'; readonly game: DuelGame }
  /** A quick arcade game, open at any hour. */
  | { readonly kind: 'quick'; readonly game: QuickGame }
  /** A week still to come. */
  | { readonly kind: 'week'; readonly week: ComingWeek }
  /** A seasonal game: announced, or open in a room of its own. */
  | { readonly kind: 'soon'; readonly game: SoonGame };

/**
 * The season as one shelf beside the game on top, in the order the weeks run: the games already
 * played, any other game open now, the head-to-head games, the quick ones, the weeks ahead, then any seasonal game that
 * is announced. The game on top is never on it, and neither is the first week of a game the page already
 * shows (on top, or open on the shelf as a link). A week that brings a game back is always listed: that
 * is news about the week, not the game again.
 */
export function shelf({ featured, next, games, coming, past, soon, duels, quick }: Lineup): readonly ShelfEntry[] {
  const top = featured ?? next;
  const open = games.filter((g) => g.playable && g.id !== top?.id && !past.some((p) => p.id === g.id));
  const shown = new Set([...(top ? [top.id] : []), ...open.map((g) => g.id)]);
  return [
    ...[...past].sort((a, b) => a.week - b.week).map((game): ShelfEntry => ({ kind: 'played', game })),
    ...open.map((game): ShelfEntry => ({ kind: 'open', game })),
    ...duels.map((game): ShelfEntry => ({ kind: 'duel', game })),
    ...quick.map((game): ShelfEntry => ({ kind: 'quick', game })),
    ...coming.filter((w) => w.rerun || !w.game || !shown.has(w.game.id)).map((week): ShelfEntry => ({ kind: 'week', week })),
    ...soon.map((game): ShelfEntry => ({ kind: 'soon', game })),
  ];
}

/** The most covers the shelf holds once the games for later are counted in. */
const SHELF_FULL = 8;

/**
 * How many of the games for later the shelf shows beside `season` covers of its own: enough to fill it
 * to eight, and one fewer when that would leave an odd count, so the shelf is always two full rows.
 */
export function laterCount(season: number, available: number): number {
  const room = Math.min(available, Math.max(0, SHELF_FULL - season));
  return room > 0 && (season + room) % 2 === 1 ? room - 1 : room;
}

/** The cover of a week whose returning game has not been named yet. */
export const ENCORE_COVER = 'encore';

/** When the week a game is in closes; for a game between its weeks, when its first one did. */
export function endOf(g: ScheduledGame): string | null {
  return g.status === 'live' && g.run ? g.run.endsAt : g.endsAt;
}

function cover(entry: ShelfEntry): platform.ArcadeCover {
  if (entry.kind === 'week') {
    const { game, rerun, startsAt, week } = entry.week;
    return {
      key: `week-${week}`,
      cover: game?.id ?? ENCORE_COVER,
      name: game?.name ?? 'ENCORE',
      tagline: game ? (rerun ? `${game.name} is back.` : game.tagline) : 'One of these comes back.',
      when: startsAt ? formatRelease(startsAt) : `Week ${week}`,
      ...(startsAt ? { startsAt } : {}),
    };
  }
  const { id, name, tagline } = entry.game;
  if (entry.kind === 'soon') {
    const { when = 'Coming soon', href } = entry.game;
    return { key: id, cover: id, name, tagline, when, ...(href ? { url: href } : {}) };
  }
  // Open at any hour, against another student or the computer.
  if (entry.kind === 'duel') return { key: id, cover: id, name, tagline, when: entry.game.when ?? '1v1', url: entry.game.path };
  if (entry.kind === 'quick') return { key: id, cover: id, name, tagline, when: 'Play anytime', url: entry.game.path };
  const { game } = entry;
  const when = !game.playable ? 'Ended' : entry.kind === 'played' ? 'Still open' : isEarlyAccess(game) ? 'Early access' : 'Out now';
  return { key: id, cover: id, name, tagline, when, ...(game.playable ? { url: game.url } : {}) };
}

/** The whole arcade as it stands at `now`: the game on top, whether the daily game is on, and the shelf. */
export function arcade(season: Lineup, now: number, daily: boolean): platform.ArcadeResponse {
  const { featured, next, coming } = season;
  const top = featured ?? next;
  const own = shelf(season).map(cover);
  // The game on top already counts down when it is not out; otherwise the first dated week ahead does.
  const counted = top && !top.playable ? null : coming.find((w) => w.startsAt !== null);
  return {
    now,
    top: top
      ? {
          key: top.id,
          cover: top.id,
          name: top.name,
          tagline: top.tagline,
          // Before launch is set nothing is "out": the game already open is in early access (ADR-0018).
          when: isEarlyAccess(top) ? 'Early access' : null,
          ...(top.playable ? { url: top.url } : top.releaseAt ? { opensAt: top.releaseAt } : {}),
          endsAt: endOf(top),
        }
      : null,
    daily,
    shelf: [
      ...own.map((c) => (counted?.startsAt && c.key === `week-${counted.week}` ? { ...c, opensAt: counted.startsAt } : c)),
      ...LATER_GAMES.slice(0, laterCount(own.length, LATER_GAMES.length)).map((g) => ({ key: g.id, cover: g.id, name: g.name, tagline: g.tagline, when: 'Later' })),
    ],
  };
}

/** The arcade read from the schedule at `now`, its games linked on the hosts `originOf` and `platformOrigin` name. */
export function readArcade(now: number, originOf: (slug: string) => string, platformOrigin: string, env: Env = process.env): platform.ArcadeResponse {
  return arcade(lineup(loadGames(env, originOf, platformOrigin), now, loadWeeks(env), announced(now, env), [...openDuels(env), ...openRooms(env)], openArcade(env)), now, dailyGameEnabled('daily', env));
}
