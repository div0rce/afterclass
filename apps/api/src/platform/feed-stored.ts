// apps/api — the feed's stored cards (docs/FEED.md §3a): what happened to the reader and what the
// whole campus is told, read from rows other parts of Afterclass already keep. None of these is an
// event in `feed_events`; each is drawn at read time from the thing itself, so a card can never say
// something the stored row does not.
//
//   yours    settled (in feed.ts), added, territory, stamped, shared, standing, wrapped
//   campus   blackout, said (in feed.ts), result, hunt, bracket, roomweek, event, note
import type { FastifyPluginAsync } from 'fastify';
import { feed as rules, platform as contracts, room as room_, type daily } from '@quad/core';
import { campusOffers, colorHexForValue, currentGame, getTenantBySlug, listTenants } from '@quad/config';
import { loadGames, withStatus } from '@quad/config/games';
import type { Platform } from './platform.js';
import { readResult } from './drops.js';
import { eventState } from './events.js';
import { guildSummaries } from './guilds.js';
import { createClubs } from './clubs.js';
import { createBlackout } from './blackout.js';
import { bracketReleased } from './campus-bracket.js';
import { wrappedFor, wrappedOpen } from './wrapped.js';
import { campusZone } from './streaks.js';
import { body, campusMidnight, cleanText, fail, noStore, param, query, requireStaff, toCard, weekStart } from './http.js';

const DAY_MS = 86_400_000;
/** An event is news from this long before it starts. */
const EVENT_AHEAD_DAYS = 7;
/** Films kept in memory: a campus shows one result card at a time. */
const FILMS_KEPT = 8;
/** Players read to find three who may be named on a "you both said" card. */
const SHARED_POOL = 60;
/** The newest stamps read for one card: enough to find three visitors who may be named. */
const STAMPED_POOL = 50;
/** Notes the desk lists. */
const NOTES_LISTED = 50;
/** A note's window is at most this long. */
const NOTE_MAX_DAYS = 14;

/** "You were right. We added it.": the first answer of a settled game that was added to the list late and scored. */
export function addedCard(day: string, yesterday: boolean, answers: readonly daily.DailyAnswerView[]): rules.AddedCard | null {
  const hit = answers.find((a) => a.addedLate && a.answer !== null && a.points > 0);
  return hit?.answer ? { id: `added:${day}`, kind: 'added', day, yesterday, prompt: hit.prompt, answer: hit.answer, points: hit.points } : null;
}

/** Where a guild stands among this week's scores: its place, and how many guilds scored. Null when it has no score. */
export function standingOf(guildId: string, scores: ReadonlyMap<string, { score: number }>): { rank: number; of: number } | null {
  const own = scores.get(guildId)?.score ?? 0;
  if (own <= 0) return null;
  const scored = [...scores.values()].filter((s) => s.score > 0);
  return { rank: 1 + scored.filter((s) => s.score > own).length, of: scored.length };
}

/** A staff note's line and link, cleaned, or what is wrong with them. A link is a page of this site and nothing else. */
export function noteDraft(input: Record<string, unknown>, now: Date): { line: string; href: string | null; startsAt: Date; endsAt: Date } | { error: string } {
  // Too long is refused, not cut: a note is read exactly as it was written.
  const line = typeof input['line'] === 'string' && input['line'].trim().length <= rules.NOTE_MAX ? cleanText(input['line'], rules.NOTE_MAX) : null;
  if (!line) return { error: `A note needs a line of at most ${rules.NOTE_MAX} characters.` };
  const raw = input['href'];
  let href: string | null = null;
  if (raw !== undefined && raw !== null && raw !== '') {
    if (typeof raw !== 'string' || !/^\/[a-z0-9\-/_]{0,120}$/i.test(raw) || raw.startsWith('//')) return { error: 'href is a page of this site, such as /events.' };
    href = raw;
  }
  const time = (key: string): Date | null => (typeof input[key] === 'string' && !Number.isNaN(Date.parse(input[key])) ? new Date(input[key]) : null);
  const startsAt = input['startsAt'] === undefined ? now : time('startsAt');
  const endsAt = time('endsAt');
  if (!startsAt || !endsAt) return { error: 'A note needs endsAt, and startsAt when it is not now.' };
  if (endsAt.getTime() <= Math.max(startsAt.getTime(), now.getTime())) return { error: 'A note ends after it starts, and in the future.' };
  if (endsAt.getTime() - startsAt.getTime() > NOTE_MAX_DAYS * DAY_MS) return { error: `A note runs for at most ${NOTE_MAX_DAYS} days.` };
  return { line, href, startsAt, endsAt };
}

/** How many of the stored cards fit: the cap less Today, keeping room for NEWS_FLOOR cards of news. Yours first. */
export function fitStored(yours: readonly rules.YoursCard[], campus: readonly rules.CampusCard[]): rules.StoredCard[] {
  return [...yours, ...campus].slice(0, rules.CATCH_UP_MAX - 1 - rules.NEWS_FLOOR);
}

export interface StoredInput {
  readonly tenantId: string;
  readonly userId: string | null;
  readonly reader: rules.Reader;
  /** The start of the catch-up's window. */
  readonly since: Date;
  readonly now: Date;
  /** Asked for by the iPhone app, which is told of no game for adults (ADR-0050). */
  readonly inApp: boolean;
}

export function storedCards(platform: Platform) {
  const { repo } = platform;
  const dark_ = createBlackout(platform);
  const clubs_ = createClubs(platform);

  /** The reader's cells on the current canvas painted over since they last caught up. */
  async function territory({ tenantId, userId, since }: StoredInput): Promise<rules.TerritoryCard | null> {
    if (userId === null) return null;
    const quad = withStatus(loadGames(), platform.now().getTime()).find((g) => g.id === 'quad');
    if (!(quad?.playable ?? false) || !campusOffers(tenantId, 'quad')) return null;
    const canvas = await platform.quad.findCurrentCanvas(tenantId);
    if (!canvas) return null;
    const changed = (await repo.decisions.changedCells({ tenantId, userId, since })).filter((c) => c.canvasId === canvas.id);
    if (changed.length === 0) return null;
    // The canvas shows where (Pulse, ADR-0022); the card only counts, so the P-01 holdout still reads clean.
    return { id: 'territory', kind: 'territory', cells: changed.length, painters: new Set(changed.map((c) => c.painter)).size, where: rules.canvasPart(changed, canvas.width, canvas.height) };
  }

  /** Stamps left on the reader's wall since they last caught up. A stamp from someone they have a block with is not theirs to see. */
  async function stamped({ userId, since, now }: StoredInput): Promise<rules.StampedCard | null> {
    if (userId === null) return null;
    const room = await repo.rooms.current(userId);
    if (!room) return null;
    // The block is applied where the rows are counted and limited, so the count and the stamps drawn are of the same visitors.
    const blocked = await repo.social.blockedWith(userId);
    const { count, rows: seen } = await repo.rooms.stampsSince(room.id, since, now, STAMPED_POOL, [...blocked]);
    const newest = seen[0];
    if (count === 0 || !newest) return null;
    const ids = seen.map((r) => r.visitorUserId);
    const [hidden, cards] = await Promise.all([repo.feed.hiddenAmong(ids), repo.accounts.cards(ids)]);
    // Counted whoever they are; named by handle only, and never a player §4 keeps unnamed.
    const people = seen.flatMap((r) => {
      const row = cards.get(r.visitorUserId);
      return row && !hidden.has(r.visitorUserId) ? [toCard({ ...row, displayName: null })] : [];
    }).slice(0, 3);
    const stamps = seen.map((r) => r.stamp).filter(room_.isStamp).slice(0, rules.STAMPS_DRAWN);
    return { id: `stamped:${newest.at.toISOString()}`, kind: 'stamped', count, people, stamps };
  }

  /** Players who gave the reader's answer to a settled day's opinion prompt: the nearest three who may be named. */
  async function shared({ tenantId, userId, reader }: StoredInput, day: string, yesterday: boolean): Promise<rules.SharedCard | null> {
    if (userId === null) return null;
    // Friends, then crewmates, are put first where the rows are limited, so a friend who answered late is still found.
    const same = await repo.feed.sameOpinion(tenantId, day, userId, SHARED_POOL, { friends: [...reader.friends], crew: [...reader.crew] });
    if (!same || same.userIds.length === 0) return null;
    const near = (id: string): number => (reader.friends.has(id) ? 0 : reader.crew.has(id) ? 1 : 2);
    // A stable sort, so among equals the first to answer comes first.
    const picked = [...same.userIds].sort((a, b) => near(a) - near(b)).slice(0, 3);
    const cards = await repo.accounts.cards(picked);
    const people = picked.flatMap((id) => {
      const row = cards.get(id);
      // By handle only, as every feed card is (ADR-0030): a display name can be a real name.
      return row ? [toCard({ ...row, displayName: null })] : [];
    });
    return people.length > 0 ? { id: `shared:${day}`, kind: 'shared', day, yesterday, answer: same.answer, people, count: Math.max(same.count, people.length) } : null;
  }

  /** The reader's guild on this week's real scores, when it has one. */
  async function standing({ tenantId, userId, now }: StoredInput): Promise<rules.StandingCard | null> {
    if (userId === null) return null;
    const member = await repo.guilds.membership(tenantId, userId);
    if (!member) return null;
    const { scoreTop, scoreMemberCap } = platform.rewards.guild;
    const game = currentGame().id;
    // The same week the crew board ranks: from the campus's Monday (docs/LEADERBOARDS.md §2).
    const week = weekStart(now, campusZone(tenantId));
    const all = await repo.guilds.scores(tenantId, game, week, scoreTop, scoreMemberCap, { campus: true });
    // As the guild board ranks: a suspended guild holds no place.
    const active = new Set((await repo.guilds.byIds([...all.keys()])).filter((g) => g.status === 'active').map((g) => g.id));
    const scores = new Map([...all].filter(([id]) => active.has(id)));
    const place = standingOf(member.guildId, scores);
    if (!place) return null;
    const guild = (await guildSummaries(platform, await repo.guilds.byIds([member.guildId]), scores)).get(member.guildId);
    return guild ? { id: `standing:${week.toISOString().slice(0, 10)}`, kind: 'standing', gameId: game, guild, ...place } : null;
  }

  /** A week of Quad archived inside the window, with its stored totals. */
  async function result({ tenantId, userId, since }: StoredInput): Promise<rules.ResultCard | null> {
    const archive = await repo.feed.lastArchive(tenantId, since);
    if (!archive) return null;
    const stats = await platform.quad.getArchiveStats(tenantId, archive.term);
    if (!stats || stats.totalPlacements === 0) return null;
    let top: rules.ResultCard['top'] = null;
    const first = stats.topPlacers[0];
    const found = first ? await repo.accounts.findByHandle(tenantId, first.handle) : null;
    if (first && found) {
      const [hidden, blocked, cards] = await Promise.all([repo.feed.hiddenAmong([found.userId]), userId ? repo.social.blockedWith(userId) : new Set<string>(), repo.accounts.cards([found.userId])]);
      const row = cards.get(found.userId);
      if (row && !hidden.has(found.userId) && !blocked.has(found.userId)) top = { player: toCard({ ...row, displayName: null }), placed: first.pixelsPlaced };
    }
    return { id: `result:${archive.term}`, kind: 'result', game: 'quad', term: archive.term, placements: stats.totalPlacements, players: stats.participants, top, at: archive.archivedAt.toISOString() };
  }

  /** The Hunt's week, settled inside the window: its stored counts. A week nobody found a spot in is no news. */
  async function hunt({ tenantId, since, now }: StoredInput): Promise<rules.HuntCard | null> {
    const season = await repo.drops.huntResult(tenantId, now);
    const settled = season ? readResult(season) : null;
    if (!season?.settledAt || !settled || settled.finders === 0) return null;
    if (season.settledAt.getTime() <= since.getTime() || season.settledAt.getTime() > now.getTime()) return null;
    return { id: `hunt:${season.id}`, kind: 'hunt', result: settled };
  }

  /**
   * Blackout: tonight's halls for as long as it is on, and its result once, to a reader who last
   * caught up before it was settled. A night nobody lit is no news.
   */
  async function dark({ tenantId, since }: StoredInput): Promise<rules.BlackoutCard | null> {
    const found = await dark_.state(tenantId, null);
    if (!found || found.view.state === 'soon') return null;
    const { view, settledAt } = found;
    const over = view.state === 'over';
    if (over && (view.winners.length === 0 || !settledAt || settledAt.getTime() <= since.getTime())) return null;
    return { id: `blackout:${over ? 'over' : view.day}`, kind: 'blackout', over, night: view.night, day: view.day, sides: view.sides, winners: view.winners };
  }

  /** A campus bracket that finished inside the window: what won, with its stored counts. A bracket nobody voted in is no news, and neither is one at a campus where the bracket is off. */
  async function bracket({ tenantId, since, now }: StoredInput): Promise<rules.BracketCard | null> {
    // The card's key opens the bracket's page, which answers only where the bracket is on.
    if (!bracketReleased(tenantId, now)) return null;
    const done = await repo.bracket.result(tenantId);
    if (!done || done.voters === 0) return null;
    if (done.settledAt.getTime() <= since.getTime() || done.settledAt.getTime() > now.getTime()) return null;
    return { id: `bracket:${done.id}`, kind: 'bracket', title: done.title, winner: done.winner, votes: done.votes, voters: done.voters };
  }

  /**
   * The reader's Semester Wrapped, told once: to a reader who last caught up before it opened. Their
   * own numbers only, by the same read as the page; a term they did nothing in is no card.
   */
  async function wrapped({ tenantId, userId, since, now }: StoredInput): Promise<rules.WrappedOpenCard | null> {
    if (userId === null) return null;
    // The calendar answers first, so a read that cannot be told counts none of the term's rows.
    const term = wrappedOpen(tenantId, now);
    // Told once: only to a reader whose last catch-up was on a campus day before the one it opened on.
    if (!term || contracts.localDay(since, campusZone(tenantId)) >= term.opensOn) return null;
    const mine = await wrappedFor(platform, { userId, tenantId }, now);
    const first = mine.cards[0];
    if (mine.state !== 'open' || !mine.term || !first) return null;
    return { id: `wrapped:${mine.term.code}`, kind: 'wrapped', term: mine.term.title, first: { kind: first.kind, n: first.n } };
  }

  /**
   * The campus's room of the week, told once: to a reader who last caught up before the week began.
   * The same checked read as the room page, which holds no owner who is hidden or under 18. A room is
   * visited signed in, so a visitor is not told; an owner with a block between them and the reader is
   * no card at all, because the card is the name.
   */
  async function roomWeek({ tenantId, userId, since, now }: StoredInput): Promise<rules.RoomWeekCard | null> {
    if (userId === null) return null;
    const zone = campusZone(tenantId);
    if (campusMidnight(weekStart(now, zone), zone).getTime() <= since.getTime()) return null;
    const week = room_.weekOf(contracts.localDay(now, zone));
    const pick = await repo.rooms.weekRoom({ tenantId, week, lastWeek: contracts.addDays(week, -7), minPieces: room_.WEEK_MIN_PIECES });
    if (!pick) return null;
    const mine = pick.userId === userId;
    if (!mine && (await repo.social.blockedWith(userId)).has(pick.userId)) return null;
    const row = (await repo.accounts.cards([pick.userId])).get(pick.userId);
    return row ? { id: `roomweek:${week}`, kind: 'roomweek', week, owner: toCard({ ...row, displayName: null }), mine } : null;
  }

  /** Published events of the campus that start inside a week, the soonest first. */
  async function events({ tenantId, now }: Pick<StoredInput, 'tenantId' | 'now'>): Promise<rules.EventCard[]> {
    return (await repo.events.list(tenantId, false))
      .filter((e) => e.status === 'published' && e.startsAt.getTime() > now.getTime() && e.startsAt.getTime() <= now.getTime() + EVENT_AHEAD_DAYS * DAY_MS)
      .sort((x, y) => x.startsAt.getTime() - y.startsAt.getTime() || (x.slug < y.slug ? -1 : 1))
      .map((e) => ({ id: `event:${e.slug}`, kind: 'event', slug: e.slug, title: e.title, startsAt: e.startsAt.toISOString(), open: eventState(e, now) === 'registration' }));
  }

  /** The next of them: the catch-up's event card. */
  async function event(input: StoredInput): Promise<rules.EventCard | null> {
    return (await events(input))[0] ?? null;
  }

  async function notes({ tenantId, now }: StoredInput): Promise<rules.NoteCard[]> {
    return (await repo.feed.openNotes(tenantId, now, rules.NOTES_SHOWN)).map((n) => ({ id: `note:${n.id}`, kind: 'note', line: n.line, href: n.href, at: n.startsAt.toISOString() }));
  }

  /** What the reader's own club or house has on today or tomorrow (docs/CLUBS.md). */
  const club = ({ tenantId, userId, now }: StoredInput): Promise<rules.ClubCard[]> => clubs_.tell(tenantId, userId, now);

  return { club, territory, stamped, shared, standing, wrapped, result, hunt, dark, bracket, roomWeek, event, events, notes };
}

/** One moment of a canvas as a timelapse frame: a byte for each kept cell, numbered into `palette` as colors are met. */
export function packFrame(width: number, height: number, step: number, cells: ReadonlyArray<{ x: number; y: number; color: number }>, palette: string[], hex: (color: number) => string): string {
  const w = Math.ceil(width / step);
  const h = Math.ceil(height / step);
  const bytes = new Uint8Array(w * h);
  for (const c of cells) {
    if (c.x % step !== 0 || c.y % step !== 0 || c.x < 0 || c.y < 0 || c.x >= width || c.y >= height) continue;
    const color = hex(c.color);
    let index = palette.indexOf(color);
    // A byte holds 255 colors beside empty; a canvas with more keeps its first 255 and paints the rest as the last.
    if (index < 0) index = palette.length < 256 ? palette.push(color) - 1 : 255;
    bytes[(c.y / step) * w + c.x / step] = index;
  }
  return Buffer.from(bytes).toString('base64');
}

/** A finished week's timelapse, for the result card. Public to its campus, like the archive it is read from. */
export function makeTimelapseRoutes(platform: Platform): FastifyPluginAsync {
  const read = { preHandler: platform.limit('feed-film', 60, 60) };
  /** Finished films by archive, the newest few. */
  const films = new Map<string, rules.TimelapseResponse>();
  return async (app) => {
    app.get('/api/v1/feed/timelapse/:term', read, async (request, reply) => {
      const named = typeof query(request)['campus'] === 'string' ? getTenantBySlug(query(request)['campus'] as string) : undefined;
      const tenantId = request.account?.tenantId ?? request.tenant?.id ?? (named?.status === 'active' ? named.id : undefined);
      const term = param(request, 'term');
      const archive = tenantId ? await platform.quad.findArchiveByTerm(tenantId, term) : null;
      const meta = tenantId && archive ? await platform.quad.getReplayMeta(tenantId, term) : null;
      if (!tenantId || !archive || !meta || meta.eventCount === 0) return fail(reply, request, 404, 'NOT_FOUND', 'No finished week by that name.');
      // The film is chosen by the reader's campus, which a session can decide: never a shared cache's to keep.
      void reply.header('Cache-Control', 'private, max-age=86400, immutable');
      const kept = films.get(archive.id);
      if (kept) return reply.send(kept);
      const key = listTenants().find((t) => t.id === tenantId)?.palette ?? 'default';
      const step = Math.max(1, Math.ceil(Math.max(archive.width, archive.height) / rules.TIMELAPSE_SIDE));
      const palette = [''];
      const frames: string[] = [];
      // One at a time: each is a fold of the log. A finished week never changes, so the film is made once and kept.
      for (const seq of rules.timelapseSeqs(meta.fromSeq, meta.toSeq)) {
        const at = await platform.quad.reconstructAt(archive.id, seq);
        frames.push(packFrame(archive.width, archive.height, step, at.cells, palette, (color) => colorHexForValue(key, color)));
      }
      const film: rules.TimelapseResponse = { term, width: Math.ceil(archive.width / step), height: Math.ceil(archive.height / step), palette, frames };
      if (films.size >= FILMS_KEPT) films.delete(films.keys().next().value as string);
      films.set(archive.id, film);
      return reply.send(film);
    });
  };
}

const toNote = (n: { id: string; line: string; href: string | null; startsAt: Date; endsAt: Date; endedAt: Date | null }): rules.NoteRow => ({
  id: n.id, line: n.line, href: n.href, startsAt: n.startsAt.toISOString(), endsAt: n.endsAt.toISOString(), endedAt: n.endedAt?.toISOString() ?? null,
});

/**
 * The desk's side of staff notes. A note is one short line an admin writes for their own campus; it
 * is the only text on the feed a person typed, so only an admin may write one and every one is kept.
 */
export function makeFeedNoteRoutes(platform: Platform): FastifyPluginAsync {
  const { repo } = platform;
  const desk = { preHandler: platform.limit('staff-feed', 120, 60) };
  const act = { preHandler: platform.limit('staff-feed-act', 30, 60) };
  return async (app) => {
    app.get('/api/v1/staff/feed/notes', desk, async (request, reply) => {
      const account = requireStaff(request, reply);
      if (!account) return reply;
      noStore(reply);
      return reply.send({ notes: (await repo.feed.notes(account.tenantId, NOTES_LISTED)).map(toNote) });
    });

    app.post('/api/v1/staff/feed/notes', act, async (request, reply) => {
      const account = requireStaff(request, reply, 'admin');
      if (!account) return reply;
      const now = platform.now();
      const draft = noteDraft(body(request), now);
      if ('error' in draft) return fail(reply, request, 422, 'VALIDATION_ERROR', draft.error);
      const note = await repo.feed.addNote({ tenantId: account.tenantId, ...draft, createdBy: account.userId });
      await repo.staff.audit({ tenantId: account.tenantId, actorId: account.userId, action: 'feed.note', targetType: 'feed_note', targetId: note.id, details: { label: note.line } }).catch((err: unknown) => platform.warn('a staff action was not logged', err));
      return reply.status(201).send({ note: toNote(note) });
    });

    app.post('/api/v1/staff/feed/notes/:id/end', act, async (request, reply) => {
      const account = requireStaff(request, reply, 'admin');
      if (!account) return reply;
      const id = param(request, 'id');
      if (!(await repo.feed.endNote(account.tenantId, id, platform.now()))) return fail(reply, request, 404, 'NOT_FOUND', 'No such note on this campus.');
      await repo.staff.audit({ tenantId: account.tenantId, actorId: account.userId, action: 'feed.note.end', targetType: 'feed_note', targetId: id }).catch((err: unknown) => platform.warn('a staff action was not logged', err));
      return reply.status(204).send();
    });
  };
}
