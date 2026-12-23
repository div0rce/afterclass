// apps/api — the daily game (docs/DAILY.md, ADR-0029): five prompts a day, the same for everyone on a
// campus, twenty seconds each on the server's clock, scored by how few other players gave the answer.
//
// The server keeps everything that decides a score. A prompt's text leaves here only when the one
// before it is answered or timed out, an answer is judged by when it arrived, and points come from
// @quad/core `daily` over the stored plays: provisionally at the finish, for good when the campus day
// ends (`settle`, run by the listener's timer). Tickets go through the ledger under keys that name the
// day, so nothing is paid twice.
//
// A guest (no account) may play today's five. A guest's run is kept under a hash of a token only their
// browser holds, is never counted or ranked, and is deleted when the day settles unless a campus
// account claims it first.
//
// The whole game sits behind its registry entry (@quad/config GAMES, `dailyGameEnabled`): until it is
// enabled and offered at a campus, every route here answers 404 and the settle pass does nothing.
import { createHash, randomBytes } from 'node:crypto';
import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify';
import { daily as rules, platform as core, push as pushRules } from '@quad/core';
import { campusOffers, getTenantById, getTenantBySlug, listTenants, universityName } from '@quad/config';
import { dailyGameEnabled, dailyPromptSeconds } from '@quad/config/games';
import type { DailyCounts, DailyDayRow, DailyPromptFull, DailyRunRow, RunOwner } from '@quad/db';
import type { Platform } from './platform.js';
import { body, cleanText, fail, intParam, noStore, param, query, requireAccount, requireStaff } from './http.js';
import { noteFeed } from './feed-events.js';
import { recordPlay } from './play.js';
import { campusZone } from './streaks.js';

export const DAILY_GAME = 'daily';
/** How long the server takes an answer after sending a prompt: the prompt's time and the network's. */
/** Seconds for one prompt: the operator's setting, read once when the process starts so a clock never changes under a player. */
export const PROMPT_SECONDS = dailyPromptSeconds('daily');
export const ANSWER_LIMIT_MS = PROMPT_SECONDS * 1000 + rules.ANSWER_GRACE_MS;
/** The counter the hit bar reads (docs/ANALYTICS.md §13.1): one per day, campus and step. Where, never who. */
export const DAILY_METRIC = 'daily';
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const BOARD_ROWS = 50;

/** The daily game is on at this campus: its registry entry is enabled and the campus offers it. */
export function dailyOpen(tenantId: string): boolean {
  return dailyGameEnabled(DAILY_GAME) && campusOffers(tenantId, DAILY_GAME);
}

const guestKey = (token: string): string => createHash('sha256').update(`daily-guest:${token}`).digest('hex');
const mintGuest = (): string => randomBytes(24).toString('base64url');
const isGuestToken = (raw: unknown): raw is string => typeof raw === 'string' && /^[A-Za-z0-9_-]{32}$/.test(raw);

const dayLabel = (day: string): string => new Date(`${day}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });

function campusName(tenantId: string): string {
  const campus = getTenantById(tenantId as Parameters<typeof getTenantById>[0]);
  return campus ? universityName(campus) : '';
}

/** Who a request plays as: a campus account, or a guest's token at a campus they named. */
interface Seat {
  readonly tenantId: string;
  readonly owner: RunOwner | null;
  readonly userId: string | null;
}

export type DailyGame = ReturnType<typeof createDaily>;

export function createDaily(platform: Platform) {
  const { repo } = platform;
  const today = (tenantId: string, now: Date): string => core.localDay(now, campusZone(tenantId));

  /** Whether a run's owner is among the counted players: a campus account that is not a load-test one. */
  const counted = async (run: Pick<DailyRunRow, 'userId'>): Promise<boolean> => run.userId !== null && !(await repo.accounts.isSynthetic(run.userId));

  const count = (day: string, tenantId: string, step: string): void => {
    void repo.growth.count(day, tenantId, DAILY_METRIC, step).catch((err: unknown) => platform.warn('a daily game counter failed', err));
  };

  function provisional(run: DailyRunRow, prompts: readonly DailyPromptFull[], counts: DailyCounts, isCounted: boolean): Map<number, number> {
    const extra = isCounted ? 0 : 1;
    const points = new Map<number, number>();
    for (const play of run.plays) {
      const field = counts.get(play.promptId);
      const listed = prompts.find((p) => p.id === play.promptId)?.answers.length ?? 0;
      points.set(play.position, play.answerId === null ? 0 : rules.provisionalPoints((field?.answers.get(play.answerId) ?? 0) + extra, (field?.players ?? 0) + extra, rules.expectedShare(listed)));
    }
    return points;
  }

  /** Close a run whose five prompts are done: provisional points, then the play and its tickets, once. */
  async function finish(run: DailyRunRow, dayRow: DailyDayRow, now: Date): Promise<void> {
    const isCounted = await counted(run);
    const points = provisional(run, dayRow.prompts, await repo.daily.counts(run.tenantId, run.day), isCounted);
    if (!(await repo.daily.finish(run.id, points, now))) return;
    if (run.userId === null) return count(run.day, run.tenantId, 'guest_finished');
    await credit(run, now, isCounted);
  }

  /** What a finished run earns its account: a play (streak, active day, boards) and the tickets for playing. */
  async function credit(run: Pick<DailyRunRow, 'tenantId' | 'day' | 'userId' | 'id'>, now: Date, isCounted: boolean): Promise<void> {
    if (run.userId === null) return;
    // One play a day: a finished game is one point on the day, like one Burst is one play (docs/DAILY.md §5).
    await recordPlay(platform, { tenantId: run.tenantId, userId: run.userId, gameId: DAILY_GAME, instanceId: run.day.slice(0, 7), key: `daily:${run.id}`, score: 1, at: now });
    await noteFeed(platform, { tenantId: run.tenantId, kind: 'daily.finished', actorUserId: run.userId, ref: run.day, at: now });
    if (!isCounted) return;
    count(run.day, run.tenantId, 'finished');
    const tickets = platform.rewards.daily.play;
    if (tickets > 0) {
      await repo.economy
        .apply({ userId: run.userId, delta: tickets, kind: 'daily.play', idempotencyKey: `dailygame:play:${run.day}`, refType: 'game', refId: DAILY_GAME, memo: 'Played the daily game' }, undefined, now)
        .catch((err: unknown) => platform.warn('paying for a daily game failed', err));
    }
  }

  async function result(run: DailyRunRow, dayRow: DailyDayRow): Promise<rules.DailyResult> {
    const settled = dayRow.settledAt !== null && run.settled !== null;
    const counts = await repo.daily.counts(run.tenantId, run.day);
    const answers = run.plays.map((play): rules.DailyAnswerView => {
      const prompt = dayRow.prompts.find((p) => p.id === play.promptId);
      const field = counts.get(play.promptId);
      return {
        position: play.position,
        kind: prompt?.kind ?? 'fact',
        prompt: prompt?.text ?? '',
        typed: play.typed,
        answer: prompt?.answers.find((a) => a.id === play.answerId)?.label ?? null,
        unlisted: play.typed !== null && play.answerId === null,
        addedLate: play.addedLate,
        points: (settled ? play.settled : play.provisional) ?? 0,
        ...(settled && play.answerId !== null ? { count: field?.answers.get(play.answerId) ?? 0, players: field?.players ?? 0 } : {}),
      };
    });
    const score = (settled ? run.settled : run.provisional) ?? 0;
    let rank: number | undefined;
    let players = Math.max(0, ...[...counts.values()].map((c) => c.players));
    if (settled) {
      const all = await repo.daily.scores(run.tenantId, run.day);
      players = dayRow.players ?? all.length;
      if (all.some((r) => r.id === run.userId)) rank = 1 + all.filter((r) => r.score > score).length;
    }
    const top = rank === undefined ? undefined : rules.topPercent(rank, players);
    return {
      day: run.day,
      settled,
      score,
      answers,
      players,
      ...(rank !== undefined ? { rank } : {}),
      ...(top !== undefined ? { topPercent: top } : {}),
      tickets: { play: run.userId === null ? 0 : platform.rewards.daily.play, score: settled ? (run.scorePaid ?? 0) : null },
      share: rules.shareText({ dayLabel: dayLabel(run.day), points: answers.map((a) => a.points), score, topPercent: top, campus: campusName(run.tenantId) }),
    };
  }

  function view(seat: Seat, day: string, now: Date, status: rules.DailyStatus, extra: Pick<rules.DailyState, 'prompt' | 'result'> = {}): rules.DailyState {
    return {
      status,
      day,
      closesAt: core.nextMidnight(now, campusZone(seat.tenantId)).toISOString(),
      campus: campusName(seat.tenantId),
      prompts: rules.PROMPTS_PER_DAY,
      seconds: PROMPT_SECONDS,
      guest: seat.userId === null,
      pays: { play: platform.rewards.daily.play, scoreMax: platform.rewards.daily.scoreMax },
      ...extra,
    };
  }

  /** The state of a run as it stands. Finishes a run whose last prompt has timed out; never starts a clock. */
  async function stateOf(seat: Seat, dayRow: DailyDayRow, run: DailyRunRow | null, now: Date): Promise<rules.DailyState> {
    if (!run) return view(seat, dayRow.day, now, 'ready');
    let current = run;
    const open = current.plays.find((p) => p.answeredAt === null);
    const overdue = open !== undefined && now.getTime() > open.servedAt.getTime() + ANSWER_LIMIT_MS;
    if (!current.finishedAt && current.plays.length === dayRow.prompts.length && (!open || overdue) && seat.owner) {
      current = await repo.daily.advance({ tenantId: seat.tenantId, day: dayRow.day, owner: seat.owner, promptIds: dayRow.prompts.map((p) => p.id), now, limitMs: ANSWER_LIMIT_MS });
      await finish(current, dayRow, now);
      current = (await repo.daily.run(seat.tenantId, dayRow.day, seat.owner)) ?? current;
    }
    if (current.finishedAt) return view(seat, dayRow.day, now, 'done', { result: await result(current, dayRow) });
    if (!open || overdue) return view(seat, dayRow.day, now, 'playing');
    const prompt = dayRow.prompts.find((p) => p.id === open.promptId);
    return view(seat, dayRow.day, now, 'playing', {
      prompt: { position: open.position, of: dayRow.prompts.length, kind: prompt?.kind ?? 'fact', text: prompt?.text ?? '', deadline: new Date(open.servedAt.getTime() + PROMPT_SECONDS * 1000).toISOString(), seconds: PROMPT_SECONDS },
    });
  }

  async function state(seat: Seat): Promise<rules.DailyState> {
    const now = platform.now();
    const day = today(seat.tenantId, now);
    const dayRow = dailyOpen(seat.tenantId) ? await repo.daily.openDay(seat.tenantId, day, true) : null;
    if (!dayRow) return view(seat, day, now, 'closed');
    return stateOf(seat, dayRow, seat.owner ? await repo.daily.run(seat.tenantId, day, seat.owner) : null, now);
  }

  /** Start the day's game, or carry on after a prompt timed out: the next prompt is sent and its clock starts. */
  async function start(seat: Seat & { owner: RunOwner }): Promise<rules.DailyState> {
    const now = platform.now();
    const day = today(seat.tenantId, now);
    const dayRow = dailyOpen(seat.tenantId) ? await repo.daily.openDay(seat.tenantId, day, true) : null;
    if (!dayRow) return view(seat, day, now, 'closed');
    const before = await repo.daily.run(seat.tenantId, day, seat.owner);
    const run = await repo.daily.advance({ tenantId: seat.tenantId, day, owner: seat.owner, promptIds: dayRow.prompts.map((p) => p.id), now, limitMs: ANSWER_LIMIT_MS });
    if (!before) count(day, seat.tenantId, seat.userId === null ? 'guest_started' : (await counted(run)) ? 'started' : 'synthetic');
    return stateOf(seat, dayRow, run, now);
  }

  /** Answer the open prompt. Null when `position` is not the open prompt (answered already, or not sent). */
  async function answer(seat: Seat & { owner: RunOwner }, position: number, typed: string): Promise<rules.DailyAnswerResponse | null> {
    const now = platform.now();
    const day = today(seat.tenantId, now);
    const dayRow = dailyOpen(seat.tenantId) ? await repo.daily.openDay(seat.tenantId, day, false) : null;
    const run = dayRow ? await repo.daily.run(seat.tenantId, day, seat.owner) : null;
    const open = run?.plays.find((p) => p.answeredAt === null);
    if (!dayRow || !run || run.finishedAt || !open || open.position !== position) return null;
    const prompt = dayRow.prompts.find((p) => p.id === open.promptId);
    const late = now.getTime() > open.servedAt.getTime() + ANSWER_LIMIT_MS;
    const key = late ? '' : rules.normalize(typed).slice(0, rules.MAX_ANSWER_LENGTH);
    const matched = key.length > 0 && prompt ? rules.matchAnswer(key, prompt.answers) : null;
    const next = await repo.daily.answer({ runId: run.id, position, typed: key.length > 0 ? key : null, answerId: matched?.id ?? null, promptIds: dayRow.prompts.map((p) => p.id), now });
    if (!next) return null;
    return { matched: matched?.label ?? null, late, state: await stateOf(seat, dayRow, next, now) };
  }

  async function resultOn(tenantId: string, userId: string, day: string): Promise<rules.DailyResult | null> {
    const dayRow = await repo.daily.openDay(tenantId, day, false);
    const run = dayRow ? await repo.daily.run(tenantId, day, { userId }) : null;
    return dayRow && run?.finishedAt ? result(run, dayRow) : null;
  }

  /** One settled game whose player may be told, with the campus day the pass ran on. */
  interface Settled {
    readonly tenantId: string;
    readonly campusDay: string;
    readonly run: { readonly userId: string; readonly day: string; readonly score: number };
  }
  /** Pushes leave this many at a time: a push service that does not answer holds up a few, not all. */
  const TELL_AT_ONCE = 8;

  /**
   * The one push there is (docs/NOTIFICATIONS.md §14): a player who turned it on hears that last
   * night's score settled, with the score and where it placed. Only for the day that just ended: a
   * day settled late, after an outage, is old news and sends nothing. It runs after every campus is
   * settled and paid, so nothing a push service does can hold up a payout. Never throws.
   */
  async function tellAll(settled: readonly Settled[]): Promise<void> {
    if (!platform.push.available) return;
    const fresh = settled.filter((s) => s.run.day === core.addDays(s.campusDay, -1));
    // A day's scores and field are read once, however many of its players are told.
    type DayField = { readonly all: Awaited<ReturnType<typeof repo.daily.scores>>; readonly players: number | null | undefined };
    const days = new Map<string, Promise<DayField>>();
    const dayOf = (tenantId: string, day: string): Promise<DayField> => {
      const key = `${tenantId} ${day}`;
      const found = days.get(key) ?? Promise.all([repo.daily.scores(tenantId, day), repo.daily.openDay(tenantId, day, false)]).then(([all, dayRow]): DayField => ({ all, players: dayRow?.players }));
      days.set(key, found);
      return found;
    };
    const tell = async ({ tenantId, campusDay, run }: Settled): Promise<void> => {
      try {
        if (!(await repo.push.isOn(run.userId))) return;
        // The same rank and field the result page shows.
        const { all, players } = await dayOf(tenantId, run.day);
        const top = all.some((r) => r.id === run.userId) ? rules.topPercent(1 + all.filter((r) => r.score > run.score).length, players ?? all.length) : undefined;
        await platform.push.notify({
          userId: run.userId,
          tenantId,
          day: campusDay,
          kind: 'daily.settled',
          message: pushRules.settledMessage({ dayLabel: dayLabel(run.day), score: run.score, topPercent: top, campus: campusName(tenantId) }),
        });
      } catch (err) {
        platform.warn('telling a player their score settled failed', err);
      }
    };
    let next = 0;
    const worker = async (): Promise<void> => {
      while (next < fresh.length) await tell(fresh[next++] as Settled);
    };
    await Promise.all(Array.from({ length: Math.min(TELL_AT_ONCE, fresh.length) }, worker));
  }

  async function sweep(): Promise<void> {
    // The push cap's old rows go on a clock of their own, whether or not a game is on.
    await platform.push.prune().catch((err: unknown) => platform.warn('pruning push sends failed', err));
    if (!dailyGameEnabled(DAILY_GAME)) return;
    const now = platform.now();
    const settled: Settled[] = [];
    // Whatever stops the pass part-way, the players already paid are still told: once a game is
    // marked paid no later pass would come back to it.
    try {
      for (const campus of listTenants()) {
        if (campus.status !== 'active' || !campusOffers(campus.id, DAILY_GAME)) continue;
        for (const day of await repo.daily.unsettled(campus.id, today(campus.id, now))) {
          await repo.daily.settle(campus.id, day, now, rules.settleDay);
        }
        // Paying is its own step, read from what is stored: a pass that stopped between settling and
        // paying is finished by the next one, and the ledger key pays each day's score once.
        for (const run of await repo.daily.unpaid(campus.id)) {
          // A load-test account's score is worked out and never paid (docs/TESTING.md "Synthetic accounts").
          const tickets = run.counted ? rules.scoreTickets(run.score, platform.rewards.daily.scoreMax) : 0;
          if (tickets > 0) {
            await repo.economy.apply({ userId: run.userId, delta: tickets, kind: 'daily.score', idempotencyKey: `dailygame:score:${run.day}`, refType: 'game', refId: DAILY_GAME, memo: `Daily game score, ${dayLabel(run.day)}` }, undefined, now);
          }
          await repo.daily.paid(run.runId, tickets);
          if (run.counted) settled.push({ tenantId: campus.id, campusDay: today(campus.id, now), run });
        }
      }
    } finally {
      await tellAll(settled);
    }
  }

  /** A claimed guest run that was already finished earns what a finished game earns. */
  const creditClaim = async (run: DailyRunRow, now: Date): Promise<void> => credit(run, now, await counted(run));

  return { sweep, state, start, answer, resultOn, creditClaim };
}

export function makeDailyRoutes(platform: Platform, game: DailyGame): FastifyPluginAsync {
  const { repo } = platform;
  const read = { preHandler: platform.limit('daily', 240, 60) };
  const begin = { preHandler: platform.limit('daily-start', 20, 60) };
  const play = { preHandler: platform.limit('daily-answer', 60, 60) };
  const desk = { preHandler: platform.limit('staff-desk', 120, 60) };
  const act = { preHandler: platform.limit('staff-act', 60, 60) };

  /**
   * Who is playing. A signed-in player plays at their own campus. A visitor names a campus
   * (`campus`, its slug: there is no default campus) and, to play, holds a guest token. A 404 is
   * already sent when the game is not on there.
   */
  function seatOf(request: FastifyRequest, reply: FastifyReply, input: Record<string, unknown>): (Seat & { minted?: string }) | null {
    const account = request.account;
    if (account) {
      if (dailyOpen(account.tenantId)) return { tenantId: account.tenantId, owner: { userId: account.userId }, userId: account.userId };
      void fail(reply, request, 404, 'NOT_FOUND', "The daily game isn't open on your campus yet.");
      return null;
    }
    const named = typeof input['campus'] === 'string' ? getTenantBySlug(input['campus']) : undefined;
    const tenantId = request.tenant?.id ?? (named?.status === 'active' ? named.id : undefined);
    if (!tenantId || !dailyOpen(tenantId)) {
      void fail(reply, request, 404, 'NOT_FOUND', "The daily game isn't open there.");
      return null;
    }
    const token = input['guest'];
    return { tenantId, owner: isGuestToken(token) ? { guestKey: guestKey(token) } : null, userId: null };
  }

  return async (app) => {
    app.get('/api/v1/daily', read, async (request, reply) => {
      const seat = seatOf(request, reply, query(request));
      if (!seat) return reply;
      noStore(reply);
      return reply.send(await game.state(seat));
    });

    app.post('/api/v1/daily/start', begin, async (request, reply) => {
      const seat = seatOf(request, reply, body(request));
      if (!seat) return reply;
      noStore(reply);
      if (seat.owner) return reply.send(await game.start({ ...seat, owner: seat.owner }));
      // A visitor with no token gets one: it names their run, and only their browser holds it.
      const guest = mintGuest();
      return reply.send({ ...(await game.start({ ...seat, owner: { guestKey: guestKey(guest) } })), guestToken: guest });
    });

    app.post('/api/v1/daily/answer', play, async (request, reply) => {
      const input = body(request);
      const seat = seatOf(request, reply, input);
      if (!seat) return reply;
      if (!seat.owner) return fail(reply, request, 401, 'UNAUTHENTICATED', 'Start the game first.');
      const position = input['position'];
      const typed = input['text'];
      if (typeof position !== 'number' || !Number.isInteger(position) || position < 1 || position > rules.PROMPTS_PER_DAY) return fail(reply, request, 422, 'VALIDATION_ERROR', 'position is the number of the prompt being answered.');
      if (typeof typed !== 'string' || typed.length > 4 * rules.MAX_ANSWER_LENGTH) return fail(reply, request, 422, 'VALIDATION_ERROR', `text is the answer, at most ${rules.MAX_ANSWER_LENGTH} characters.`);
      const answered = await game.answer({ ...seat, owner: seat.owner }, position, typed);
      if (!answered) return fail(reply, request, 409, 'CONFLICT', 'That prompt is not open.', { reason: 'not_open' });
      noStore(reply);
      return reply.send(answered);
    });

    // A guest who then signs in with a campus account keeps today's game: it is theirs, counted and
    // ranked like any other, and pays what a game pays. One game a day per account, so a second is refused.
    app.post('/api/v1/daily/claim', begin, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      if (!dailyOpen(account.tenantId)) return fail(reply, request, 404, 'NOT_FOUND', "The daily game isn't open on your campus yet.");
      const token = body(request)['guest'];
      if (!isGuestToken(token)) return fail(reply, request, 422, 'VALIDATION_ERROR', 'guest is the token the game gave this browser.');
      const now = platform.now();
      const day = core.localDay(now, campusZone(account.tenantId));
      const claimed = await repo.daily.claim({ tenantId: account.tenantId, day, guestKey: guestKey(token), userId: account.userId });
      if (claimed === 'none') return fail(reply, request, 404, 'NOT_FOUND', "There's no guest game from today to keep.");
      if (claimed === 'played') return fail(reply, request, 409, 'CONFLICT', "You've already played today.", { reason: 'played' });
      void repo.growth.count(day, account.tenantId, DAILY_METRIC, 'claimed').catch((err: unknown) => platform.warn('a daily game counter failed', err));
      if (claimed.finishedAt) await game.creditClaim(claimed, now);
      noStore(reply);
      return reply.send(await game.state({ tenantId: account.tenantId, owner: { userId: account.userId }, userId: account.userId }));
    });

    // The player tapped share on a finished game: one more for the day (the hit bar's share rate).
    app.post('/api/v1/daily/shared', play, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      if (!dailyOpen(account.tenantId)) return fail(reply, request, 404, 'NOT_FOUND', "The daily game isn't open on your campus yet.");
      const day = core.localDay(platform.now(), campusZone(account.tenantId));
      const run = await repo.daily.run(account.tenantId, day, { userId: account.userId });
      if (run?.finishedAt && !(await repo.accounts.isSynthetic(account.userId))) await repo.growth.count(day, account.tenantId, DAILY_METRIC, 'shared');
      return reply.status(204).send();
    });

    // Your own finished game on an earlier day.
    app.get('/api/v1/daily/results/:day', read, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      const day = param(request, 'day');
      const found = dailyOpen(account.tenantId) && DAY_RE.test(day) ? await game.resultOn(account.tenantId, account.userId, day) : null;
      if (!found) return fail(reply, request, 404, 'NOT_FOUND', 'You have no game on that day.');
      noStore(reply);
      return reply.send(found satisfies rules.DailyResult);
    });

    // A settled day as the campus played it: each prompt and how its answers split. Counts, never names.
    // `latest` is the most recent settled day.
    app.get('/api/v1/daily/days/:day', read, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      const day = await settledDay(account.tenantId, param(request, 'day'));
      const dayRow = day ? await repo.daily.openDay(account.tenantId, day, false) : null;
      if (!dayRow?.settledAt) return fail(reply, request, 404, 'NOT_FOUND', 'That day has no settled game.');
      const counts = await repo.daily.counts(account.tenantId, dayRow.day);
      noStore(reply);
      return reply.send({
        day: dayRow.day,
        players: dayRow.players ?? 0,
        prompts: dayRow.prompts.map((p, i) => {
          const field = counts.get(p.id);
          const split = p.answers.flatMap((a) => {
            const n = field?.answers.get(a.id) ?? 0;
            return n > 0 ? [{ answer: a.label, count: n }] : [];
          });
          return { position: i + 1, kind: p.kind, text: p.text, players: field?.players ?? 0, split: split.sort((a, b) => b.count - a.count || a.answer.localeCompare(b.answer)) };
        }),
      } satisfies rules.DailyDayView);
    });

    // A settled day's standings: the campus, your friends or your crew (guild).
    app.get('/api/v1/daily/board', read, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      const q = query(request);
      const scope = (q['scope'] ?? 'campus') as rules.DailyBoardScope;
      if (!['campus', 'friends', 'crew'].includes(scope)) return fail(reply, request, 422, 'VALIDATION_ERROR', 'scope is campus, friends or crew.');
      const day = await settledDay(account.tenantId, q['day'] ?? 'latest');
      if (!day) return fail(reply, request, 404, 'NOT_FOUND', 'No day has settled yet.');
      let pool = await repo.daily.scores(account.tenantId, day);
      if (scope === 'friends') {
        const ids = new Set([account.userId, ...(await repo.social.friendIds(account.tenantId, account.userId))]);
        pool = pool.filter((r) => ids.has(r.id));
      } else if (scope === 'crew') {
        const mine = await repo.guilds.membership(account.tenantId, account.userId);
        const ids = new Set(mine ? (await repo.guilds.roster(mine.guildId)).map((m) => m.userId) : []);
        pool = pool.filter((r) => ids.has(r.id));
      }
      // Only players a board may show, ranked by score then username, the way every board breaks ties.
      const keys = await repo.scores.eligible(account.tenantId, DAILY_GAME, pool.map((r) => r.id));
      const sorted = pool.flatMap((r) => (keys.has(r.id) ? [{ ...r, key: keys.get(r.id) as string }] : [])).sort((a, b) => b.score - a.score || a.key.localeCompare(b.key));
      const ranked = sorted.map((r) => ({ ...r, rank: 1 + sorted.filter((o) => o.score > r.score).length }));
      const hidden = await repo.social.blockedWith(account.userId);
      const shown = ranked.filter((r) => !hidden.has(r.id)).slice(0, intParam(q['limit'], BOARD_ROWS, 1, BOARD_ROWS));
      const own = ranked.find((r) => r.id === account.userId);
      const cards = await repo.accounts.cards([...shown.map((r) => r.id), ...(own ? [own.id] : [])]);
      const toRow = (r: (typeof ranked)[number]): rules.DailyBoardRow[] => {
        const handle = cards.get(r.id)?.handle;
        return handle ? [{ rank: r.rank, handle, score: r.score, you: r.id === account.userId }] : [];
      };
      noStore(reply);
      return reply.send({ day, scope, rows: shown.flatMap(toRow), you: (own ? toRow(own)[0] : undefined) ?? null } satisfies rules.DailyBoard);
    });

    // ---- Staff: the prompt bank and the review queue (docs/DAILY.md §7). Approving is an admin's call. ----

    app.get('/api/v1/staff/daily/prompts', desk, async (request, reply) => {
      const account = requireStaff(request, reply);
      if (!account) return reply;
      const q = query(request);
      const status = q['status'];
      if (status !== undefined && !['draft', 'approved', 'retired'].includes(status)) return fail(reply, request, 422, 'VALIDATION_ERROR', 'status is draft, approved or retired.');
      const [rows, bank] = await Promise.all([repo.daily.listPrompts(account.tenantId, (status as rules.PromptStatus | undefined) ?? null, intParam(q['limit'], 200, 1, 500)), repo.daily.bank(account.tenantId)]);
      noStore(reply);
      return reply.send({
        prompts: rows.map((r): rules.DailyPromptRow => ({ ...r, keep: r.entropyBits === null || r.topShare === null ? null : rules.keepPrompt({ entropyBits: r.entropyBits, topShare: r.topShare }) })),
        bank: { ...bank, days: rules.daysOfPrompts(bank) },
      });
    });

    app.post('/api/v1/staff/daily/prompts', act, async (request, reply) => {
      const account = requireStaff(request, reply, 'admin');
      if (!account) return reply;
      const drafts = body(request)['prompts'];
      if (!Array.isArray(drafts) || drafts.length === 0 || drafts.length > 200) return fail(reply, request, 422, 'VALIDATION_ERROR', 'prompts is a list of 1 to 200 drafts.');
      for (const [i, draft] of (drafts as rules.DailyPromptDraft[]).entries()) {
        const problem = draft && typeof draft === 'object' && typeof draft.text === 'string' ? rules.draftProblem(draft) : 'Each draft is { kind, text, answers }.';
        if (problem) return fail(reply, request, 422, 'VALIDATION_ERROR', `Draft ${i + 1}: ${problem}`);
      }
      const ids = await repo.daily.createPrompts(account.tenantId, drafts as rules.DailyPromptDraft[], account.userId);
      return reply.status(201).send({ ids });
    });

    app.post('/api/v1/staff/daily/prompts/:id/status', act, async (request, reply) => {
      const account = requireStaff(request, reply, 'admin');
      if (!account) return reply;
      const status = body(request)['status'];
      if (status !== 'draft' && status !== 'approved' && status !== 'retired') return fail(reply, request, 422, 'VALIDATION_ERROR', 'status is draft, approved or retired.');
      const prompt = await repo.daily.prompt(account.tenantId, param(request, 'id'));
      if (!prompt) return fail(reply, request, 404, 'NOT_FOUND', 'No such prompt.');
      if (status === 'approved' && prompt.answers.length < rules.MIN_ANSWERS) return fail(reply, request, 409, 'CONFLICT', `A prompt needs ${rules.MIN_ANSWERS} listed answers before it can be approved; this one has ${prompt.answers.length}.`, { reason: 'too_few_answers' });
      await repo.daily.setStatus(account.tenantId, prompt.id, status, account.userId, platform.now());
      return reply.send({ id: prompt.id, status });
    });

    app.get('/api/v1/staff/daily/reviews', desk, async (request, reply) => {
      const account = requireStaff(request, reply);
      if (!account) return reply;
      noStore(reply);
      return reply.send({ reviews: await repo.daily.reviews(account.tenantId, intParam(query(request)['limit'], 100, 1, 200)) });
    });

    // Decide an unlisted answer: `answerId` (another spelling of a listed answer), `label` (a new listed
    // answer) or neither (dismiss). Accepted before the day settles, it is scored at the settle.
    app.post('/api/v1/staff/daily/reviews', act, async (request, reply) => {
      const account = requireStaff(request, reply);
      if (!account) return reply;
      const input = body(request);
      const promptId = input['promptId'];
      const typed = input['typed'];
      if (typeof promptId !== 'string' || typeof typed !== 'string' || typed.length === 0) return fail(reply, request, 422, 'VALIDATION_ERROR', 'Say which: { promptId, typed }.');
      const label = cleanText(input['label'], rules.MAX_ANSWER_LENGTH);
      const answerId = typeof input['answerId'] === 'string' ? input['answerId'] : null;
      if (label && answerId) return fail(reply, request, 422, 'VALIDATION_ERROR', 'Give answerId or label, not both.');
      if (label) {
        const prompt = await repo.daily.prompt(account.tenantId, promptId);
        if (!prompt) return fail(reply, request, 404, 'NOT_FOUND', 'No such prompt.');
        if (rules.matchAnswer(label, prompt.answers)) return fail(reply, request, 409, 'CONFLICT', 'That answer is on the list already. Add this spelling to it with answerId.', { reason: 'listed' });
      }
      const rescored = await repo.daily.review({ tenantId: account.tenantId, promptId, typed, accept: answerId ? { answerId } : label ? { label } : null, now: platform.now() });
      if (rescored === null) return fail(reply, request, 404, 'NOT_FOUND', 'No such prompt or answer.');
      return reply.send({ accepted: Boolean(answerId || label), rescored });
    });
  };

  /** A day named in a URL, or the latest settled one for `latest`; null when it is neither. */
  async function settledDay(tenantId: string, raw: string): Promise<string | null> {
    if (!dailyOpen(tenantId)) return null;
    if (raw === 'latest') return repo.daily.lastSettled(tenantId, core.localDay(platform.now(), campusZone(tenantId)));
    return DAY_RE.test(raw) ? raw : null;
  }
}
