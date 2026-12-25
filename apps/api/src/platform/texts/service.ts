// apps/api — text messages: the one service every game and the platform share.
//
//   texts.request(...)   the only way a text is asked for. It never sends anything itself: it writes
//                        down the request and what the rules decided (queued, or not and why).
//   texts.tick(now)      the dispatcher. Sends what is due, inside allowed hours and the budget.
//
// A verified phone is not consent: every category starts off and is turned on one by one, by the
// player, on a screen that shows the disclosure. Nothing here ever turns one on.
// The rules are in rules.ts, the words in messages.ts, the provider in transport.ts; this file is
// the order things happen in. docs/NOTIFICATIONS.md is the same thing in prose.
import { randomInt } from 'node:crypto';
import { platform as contracts } from '@quad/core';
import { listTenants } from '@quad/config';
import type { DueText, PlatformRepository, SendResult, TextOutcome, VerificationCheck } from '@quad/db';
import { STARTED, STOPPED, TEXTS_ON, helpReply, verificationCode, type TextDraft } from './messages.js';
import {
  codeHash, composeText, decide, fitsOneSegment, keywordOf, maskPhone, nextSendTime, normalizeUsPhone, overBudget, sameSitePath, toHash,
  validTimeZone, whoOf, type TextsConfig,
} from './rules.js';
import { smsChannel, TextSendError, type Channel, type ChannelName, type ProviderEvent, type TextTransport } from './transport.js';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const CODE_TTL_MS = 10 * MINUTE;
const CODE_ATTEMPTS = 5;
/** A friend request or guild invite becomes a text only for a player away at least this long. */
const AWAY_MS = 2 * HOUR;
/** Texts sent per tick. ponytail: one at a time on one connection; raise it, or claim rows in bulk, if a release ever needs thousands an hour. */
const SEND_BATCH = 20;
/** Permanent failures in a row before a player's texts are turned off. */
const MAX_FAILURES = 3;
/** Replies (to STOP, START, HELP) one number can draw from us in an hour. */
const REPLIES_PER_HOUR = 3;
/** Message words are forgotten after this long; consent records are kept. */
const KEEP_DAYS = 90;
/** "Reply STOP" rides along on a text every 30 days when there is room. */
const REMIND_MS = 30 * DAY;
const STOP_LINE = ' Reply STOP to cancel.';
const KIND = /^[a-z][a-z0-9_]{1,39}$/;
/** Both sides of the with-and-without comparison need this many judged texts before a difference is reported. */
const MIN_SAMPLE = 30;

export interface TextRequest {
  readonly userId: string;
  readonly category: contracts.TextCategory;
  /** What this text is, for the caps and the stats ("battery_full"). */
  readonly kind: string;
  /** One text per player per key, ever. Put in whatever makes the occasion unique. */
  readonly dedupeKey: string;
  /** The words, without the link. */
  readonly body: string;
  /** Where the tracked link opens: a path on our own site ("/canvas"). */
  readonly path: string;
  /** After this the text is worth nothing and is dropped rather than sent late. */
  readonly expiresAt?: Date;
  /** 0 (the default) to 9. When the budget or a tick is tight, higher goes first. */
  readonly significance?: number;
  /** Requests with the same key that arrive while one is waiting share that one text; `name` fills `{who}`. */
  readonly batch?: { readonly key: string; readonly name: string; readonly id: string };
}

export type SendCodeResult =
  | 'sent' | 'unavailable' | 'invalid' | 'has_phone' | 'stopped' | 'account_limit' | 'number_limit' | 'cap' | 'undeliverable' | 'send_failed';

export interface TextsDeps {
  readonly repo: PlatformRepository;
  readonly config: TextsConfig;
  /** Absent when no provider is configured: then nothing is sent and nothing is queued. */
  readonly transport?: TextTransport;
  readonly now: () => Date;
  readonly warn: (message: string, err?: unknown) => void;
  /** Is this player in a game right now? A game knows better than the default (last request, last score). */
  readonly isActive?: (userId: string, now: Date) => Promise<boolean>;
}

function asSendError(err: unknown): TextSendError {
  return err instanceof TextSendError ? err : new TextSendError('transient', 'unknown');
}

const round = (value: number, places: number): number => Number(value.toFixed(places));
const usd = (micros: number): number => round(micros / 1_000_000, 4);

export function createTexts(deps: TextsDeps) {
  const { repo, config } = deps;
  // How a text is delivered. `push` is a named channel with no sender, so it can never be picked.
  const channels: Partial<Record<ChannelName, Channel>> = deps.transport ? { sms: smsChannel(deps.transport) } : {};
  const channel = channels.sms;
  let budgetWarnedOn = '';
  let sweptAt = 0;

  function zoneOf(tenantId: string | null): string {
    const zone = listTenants().find((t) => t.id === tenantId)?.timeZone;
    return zone && validTimeZone(zone) ? zone : config.timeZone;
  }

  /** One warning a day is enough to know the budget is the reason texts stopped. */
  function budgetReached(now: Date): void {
    const day = now.toISOString().slice(0, 10);
    if (day === budgetWarnedOn) return;
    budgetWarnedOn = day;
    deps.warn(`texts: the budget is spent (daily ${config.dailyBudgetCents} cents, monthly ${config.monthlyBudgetCents} cents); texts are being suppressed with reason "budget".`);
  }

  const linkFor = (code: string): string => `${config.linkBase}/t/${code}`;

  /**
   * Ask for a text. Safe to call from anywhere: it never throws and never waits on the provider.
   * The answer says whether it was queued and, if not, the first rule that said no.
   */
  async function request(input: TextRequest): Promise<TextOutcome> {
    if (!channel) return { status: 'suppressed', reason: 'not_configured' };
    try {
      const path = sameSitePath(input.path);
      const body = input.body.trim();
      if (!contracts.TEXT_CATEGORIES.includes(input.category) || !KIND.test(input.kind) || !input.dedupeKey || input.dedupeKey.length > 200 || !path || !body) {
        deps.warn(`texts: refused a malformed request (kind "${String(input.kind).slice(0, 40)}")`);
        return { status: 'suppressed', reason: 'invalid' };
      }
      const now = deps.now();
      // Judged at its longest: a batch can grow to "name and 99 others" before it goes.
      const longest = composeText(body, input.batch ? `${input.batch.name} and 99 others` : '', linkFor('0'.repeat(10)));
      const active = input.category === 'game' && deps.isActive ? await deps.isActive(input.userId, now) : undefined;
      const outcome = await repo.texts.request(
        {
          userId: input.userId, category: input.category, kind: input.kind, dedupeKey: input.dedupeKey, body, path, now,
          significance: Math.max(0, Math.min(9, Math.trunc(input.significance ?? 0))),
          ...(input.expiresAt ? { expiresAt: input.expiresAt } : {}),
          ...(input.batch ? { batch: input.batch } : {}),
        },
        (facts) =>
          decide(
            facts,
            {
              userId: input.userId, category: input.category, kind: input.kind, now, unsendable: !fitsOneSegment(longest), batched: input.batch !== undefined,
              timeZone: zoneOf(facts.tenantId),
              ...(input.expiresAt ? { expiresAt: input.expiresAt } : {}),
              ...(active !== undefined ? { active } : {}),
            },
            config,
          ),
      );
      if (outcome.reason === 'budget') budgetReached(now);
      return outcome;
    } catch (err) {
      deps.warn('texts: a request could not be recorded', err);
      return { status: 'suppressed', reason: 'error' };
    }
  }

  /** Check a waiting text against what is true now, send it, and say what happened. */
  async function deliver(text: DueText, now: Date, onOptOut: (phone: string) => void): Promise<SendResult> {
    if (!channel) return { kind: 'suppressed', reason: 'not_configured' };
    // Things change while a text waits: the number is removed, the phone says STOP, the switch goes off.
    if (!text.phone) return { kind: 'suppressed', reason: 'no_phone' };
    if (text.stopped) return { kind: 'suppressed', reason: 'stopped' };
    if (!text.on) return { kind: 'suppressed', reason: 'category_off' };
    const opens = nextSendTime(now, zoneOf(text.tenantId), config.hours);
    if (opens > now) return { kind: 'wait', dueAt: opens };
    if (overBudget(text.spend, 0, config)) {
      budgetReached(now);
      return { kind: 'suppressed', reason: 'budget' };
    }
    let body = composeText(text.body, whoOf(text.names), linkFor(text.linkCode));
    const remind = (!text.hintedAt || now.getTime() - text.hintedAt.getTime() >= REMIND_MS) && fitsOneSegment(body + STOP_LINE);
    if (remind) body += STOP_LINE;
    if (!fitsOneSegment(body)) return { kind: 'suppressed', reason: 'too_long' };
    try {
      const { providerId } = await channel.send({ to: text.phone, body });
      return { kind: 'sent', providerId, costMicros: config.costPerSegmentMicros, text: body, hinted: remind };
    } catch (err) {
      const failure = asSendError(err);
      if (failure.optedOut) onOptOut(text.phone);
      if (failure.kind === 'permanent') return { kind: 'failed', errorCode: failure.code, permanent: true };
      const wait = config.retryMinutes[text.attempts];
      return wait === undefined
        ? { kind: 'failed', errorCode: failure.code, permanent: false }
        : { kind: 'retry', dueAt: new Date(now.getTime() + wait * MINUTE), errorCode: failure.code };
    }
  }

  /**
   * The dispatcher: drop what expired, send what is due (a few at a time, each under its own row
   * lock), and about once an hour do the housekeeping. Safe to run from several processes at once.
   */
  async function tick(now: Date = deps.now()): Promise<{ sent: number; failed: number; expired: number }> {
    const out = { sent: 0, failed: 0, expired: 0 };
    if (!channel) return out;
    out.expired = await repo.texts.expire(now);
    for (let i = 0; i < SEND_BATCH; i++) {
      let carrierStop: string | null = null;
      const done = await repo.texts.sendNext(now, (text) => deliver(text, now, (phone) => (carrierStop = phone)));
      if (!done) break;
      if (done.result.kind === 'sent') out.sent += 1;
      if (done.result.kind === 'failed') out.failed += 1;
      if (carrierStop) await repo.texts.stop(carrierStop, now);
      else if (done.userId && done.failures >= MAX_FAILURES) await repo.texts.turnOff(done.userId, 'delivery_failed', now);
    }
    if (now.getTime() - sweptAt >= HOUR || now.getTime() < sweptAt) {
      sweptAt = now.getTime();
      await repo.texts.sweep(now, KEEP_DAYS);
    }
    return out;
  }

  /** Send one text right now on a row that already exists, and record how it went. Null means it went. */
  async function sendDirect(id: string, to: string, body: string, keepBody: boolean, now: Date): Promise<TextSendError | null> {
    let providerId: string;
    try {
      if (!channel) throw new TextSendError('transient', 'not_configured');
      ({ providerId } = await channel.send({ to, body }));
    } catch (err) {
      const failure = asSendError(err);
      await repo.texts.finishDirect(id, { errorCode: failure.code }, now);
      return failure;
    }
    await repo.texts.finishDirect(id, { providerId, costMicros: config.costPerSegmentMicros, ...(keepBody ? { body } : {}) }, now);
    return null;
  }

  /** A confirmation or a reply: one segment, inside the budget, recorded like any other text. */
  async function sendService(to: string, who: { userId: string | null; tenantId: string | null }, kind: string, body: string, now: Date): Promise<void> {
    if (!channel || !fitsOneSegment(body)) return;
    const id = await repo.texts.createDirect(
      { userId: who.userId, tenantId: who.tenantId, kind, toHash: toHash(to), costMicros: config.costPerSegmentMicros, now },
      (spend) => !overBudget(spend, 0, config),
    );
    if (!id) return budgetReached(now);
    const failure = await sendDirect(id, to, body, true, now);
    if (failure?.optedOut) await repo.texts.stop(to, now);
  }

  /** Answer a phone, but not endlessly: a number that keeps texting HELP stops getting replies. */
  async function reply(to: string, who: { userId: string | null; tenantId: string | null }, kind: string, body: string, now: Date): Promise<void> {
    if ((await repo.texts.repliesTo(toHash(to), new Date(now.getTime() - HOUR))) >= REPLIES_PER_HOUR) return;
    await sendService(to, who, kind, body, now);
  }

  async function preferences(userId: string, rewarded?: number): Promise<contracts.NotificationPreferencesResponse> {
    const state = await repo.texts.state(userId, deps.now());
    return {
      available: channel !== undefined,
      phone: {
        verified: state.verified,
        ...(state.last4 ? { masked: maskPhone(state.last4) } : {}),
        ...(state.pending ? { pending: { masked: maskPhone(state.pending.last4), expiresAt: state.pending.expiresAt.toISOString() } } : {}),
      },
      stopped: state.stopped,
      texts: state.texts,
      ...(rewarded !== undefined ? { rewarded } : {}),
    };
  }

  /**
   * Text a six-digit code to a number the player typed. Every limit is checked first, in the
   * database, because this endpoint is what an SMS pumping attack goes for. Only the hash of the
   * code is stored and the code is in no log line and no record.
   */
  async function sendCode(input: { userId: string; tenantId: string | null; phone: unknown }): Promise<SendCodeResult> {
    if (!channel) return 'unavailable';
    const phone = normalizeUsPhone(input.phone);
    if (!phone) return 'invalid';
    const now = deps.now();
    const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
    const started = await repo.texts.startVerification({
      userId: input.userId, tenantId: input.tenantId, phone, toHash: toHash(phone), codeHash: codeHash(input.userId, code), now, ttlMs: CODE_TTL_MS,
      limits: { perHour: 3, perDay: 5, perNumberDay: 3, dailyCap: config.verifyDailyCap },
    });
    if (started.kind !== 'ok') return started.kind;
    const failure = await sendDirect(started.messageId, phone, verificationCode(code), false, now);
    if (!failure) return 'sent';
    return failure.kind === 'permanent' ? 'undeliverable' : 'send_failed';
  }

  /** Check the code. Verifying a number pays its one-time reward and changes nothing else: no switch goes on. */
  async function checkCode(input: { userId: string; code: string; reward: number }): Promise<VerificationCheck> {
    return repo.texts.verifyCode({ userId: input.userId, codeHash: codeHash(input.userId, input.code), now: deps.now(), maxAttempts: CODE_ATTEMPTS, reward: input.reward });
  }

  async function removePhone(userId: string): Promise<void> {
    await repo.texts.removePhone(userId, deps.now());
  }

  /**
   * Turn categories on or off from the settings page. The caller has already checked that an opt-in
   * came with `consent: true` and the current disclosure version. The first opt-in on a number gets
   * one confirmation text.
   */
  async function setSwitches(input: { userId: string; tenantId: string | null; changes: Partial<contracts.TextSwitches>; disclosure?: number; ip?: string }): Promise<'ok' | 'unavailable' | 'no_phone' | 'stopped'> {
    const turningOn = Object.values(input.changes).some((v) => v === true);
    if (turningOn && !channel) return 'unavailable';
    const now = deps.now();
    const result = await repo.texts.setCategories({
      userId: input.userId, changes: input.changes, source: 'settings', now,
      ...(input.disclosure !== undefined ? { disclosure: input.disclosure } : {}),
      ...(input.ip ? { ip: input.ip } : {}),
    });
    if (result.kind !== 'ok') return result.kind;
    if (result.confirmTo) {
      try {
        await sendService(result.confirmTo, { userId: input.userId, tenantId: input.tenantId }, 'texts_on', TEXTS_ON, now);
      } catch (err) {
        // The switch is on either way; the confirmation is a courtesy that failed.
        deps.warn('texts: the opt-in confirmation was not sent', err);
      }
    }
    return 'ok';
  }

  /**
   * A provider event: a delivery receipt, or something a phone texted back. STOP always takes
   * effect; whether we also reply depends on whether the provider already did (one reply, not two).
   */
  async function handle(event: ProviderEvent): Promise<void> {
    const now = deps.now();
    if (event.type === 'receipt') {
      const result = await repo.texts.receipt({
        providerId: event.providerId, delivered: event.delivered, permanent: event.permanent, now,
        ...(event.errorCode ? { errorCode: event.errorCode } : {}),
      });
      const to = event.optedOut ? normalizeUsPhone(event.to) : null;
      if (to) await repo.texts.stop(to, now);
      else if (result?.userId && result.failures >= MAX_FAILURES) await repo.texts.turnOff(result.userId, 'delivery_failed', now);
      return;
    }
    if (event.type !== 'inbound') return;
    const phone = normalizeUsPhone(event.from);
    const keyword = event.keyword ?? keywordOf(event.text);
    if (!phone || !keyword) return;
    if (keyword === 'stop') {
      const stopped = await repo.texts.stop(phone, now);
      if (stopped.fresh && !event.answered) await reply(phone, stopped, 'stop_reply', STOPPED, now);
    } else if (keyword === 'start') {
      const started = await repo.texts.start(phone);
      if (!event.answered) await reply(phone, started, 'start_reply', STARTED, now);
    } else if (!event.answered) {
      const who = await repo.texts.owner(phone);
      await reply(phone, who ?? { userId: null, tenantId: null }, 'help_reply', helpReply(config.supportEmail), now);
    }
  }

  /** A tracked link was opened. Returns where to send the browser: always a path on our own site. */
  async function click(code: string): Promise<string> {
    if (!/^[0-9a-f]{10}$/.test(code)) return '/';
    return sameSitePath(await repo.texts.click(code, deps.now())) ?? '/';
  }

  /** Note that a signed-in player is here. Never awaited by a request and never allowed to fail one. */
  function seen(userId: string): void {
    void repo.texts.seen(userId, deps.now()).catch((err: unknown) => deps.warn('texts: last-seen was not recorded', err));
  }

  /**
   * A friend request or guild invite just reached `toUserId` in the app. If they have been away two
   * hours, ask for a text as well. Requests with the same words share one text while it waits.
   */
  async function social(toUserId: string, draft: TextDraft, from: { readonly id: string; readonly handle: string }): Promise<void> {
    if (!channel) return;
    try {
      const now = deps.now();
      const seenAt = await repo.texts.lastSeen(toUserId);
      if (seenAt && now.getTime() - seenAt.getTime() < AWAY_MS) return;
      await request({ userId: toUserId, ...draft, dedupeKey: `${draft.kind}:${from.handle}:${now.toISOString().slice(0, 10)}`, batch: { key: draft.body, name: from.handle, id: from.id } });
    } catch (err) {
      deps.warn('texts: a social text could not be requested', err);
    }
  }

  /** Numbers for staff: what was asked for, what happened to it, what it cost, and an honest guess at whether it helped. */
  async function stats(tenantId: string, days: number): Promise<contracts.StaffTextStatsResponse> {
    const now = deps.now();
    const [rows, spend] = await Promise.all([repo.texts.stats(tenantId, new Date(now.getTime() - days * DAY)), repo.texts.spend(now)]);
    const group = (texts: number, played: number): contracts.TextEffectGroup => ({ texts, played, rate: texts > 0 ? round(played / texts, 4) : null });
    return {
      days,
      holdoutPercent: config.holdoutPercent,
      budget: {
        dailyUsd: config.dailyBudgetCents / 100,
        monthlyUsd: config.monthlyBudgetCents / 100,
        spentTodayUsd: usd(spend.dayMicros),
        spentMonthUsd: usd(spend.monthMicros),
      },
      kinds: rows.map((k) => {
        const sent = group(k.sentJudged, k.sentPlayed);
        const holdout = group(k.holdoutJudged, k.holdoutPlayed);
        const enough = sent.texts >= MIN_SAMPLE && holdout.texts >= MIN_SAMPLE;
        const difference = enough && sent.rate !== null && holdout.rate !== null ? round(sent.rate - holdout.rate, 4) : null;
        return {
          kind: k.kind,
          requested: k.requested,
          queued: k.queued,
          sent: k.sent,
          delivered: k.delivered,
          failed: k.failed,
          expired: k.expired,
          suppressed: k.suppressed,
          clicks: k.clicks,
          clickRate: k.sent > 0 ? round(k.clicks / k.sent, 4) : null,
          stops: k.stops,
          costUsd: usd(k.costMicros),
          effect: {
            estimate: true as const,
            sent,
            holdout,
            difference,
            // What one more player back within a day cost, if the difference is real. An estimate of an estimate.
            costPerReturnUsd: difference !== null && difference > 0 && k.sent > 0 ? round(k.costMicros / k.sent / 1_000_000 / difference, 2) : null,
          },
        };
      }),
    };
  }

  return {
    /** True when a provider is configured. When false, phone verification answers 503 and nothing is queued. */
    available: channel !== undefined,
    config,
    request, tick, social, seen, preferences, sendCode, checkCode, removePhone, setSwitches, handle, click, stats,
  };
}

export type Texts = ReturnType<typeof createTexts>;
