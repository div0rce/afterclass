// apps/api — the judge (ADR-0046): experiments that start, read and settle themselves. A timed pass
// writes an experiment's plan down when it starts, reads it on its registered date, once, and stores the
// verdict; from then on everyone gets the winning arm. docs/EXPERIMENTS.md is the wording of every plan.
//
//   the timed pass                  starts what is due to start, reads what is due to be read
//   GET /api/v1/staff/experiments   every plan, its reads, and how right the brain's forecasts were
//
// With `experiments.act` 0 in the reward table it only writes down what it finds: no arm moves, and
// nothing starts by itself.
import { createHash } from 'node:crypto';
import type { FastifyPluginAsync } from 'fastify';
import { feed, platform as contracts } from '@quad/core';
import { listTenants } from '@quad/config';
import type { Platform } from './platform.js';
import { fail, noStore, requireStaff } from './http.js';
import { canonical } from './policies.js';

const DAY_MS = 86_400_000;
/** How often the pass looks for something due, and how long a server goes on what it last knew. */
export const JUDGE_EVERY_MS = 60 * 60_000;
export const SETTLED_MS = 60_000;

export const planHash = (plan: contracts.ExperimentPlan): string => createHash('sha256').update(canonical(plan)).digest('hex');

type Deps = Pick<Platform, 'repo' | 'now' | 'warn' | 'rewards'>;

/** What the rest of the platform asks: who won, and whether the brain's test has begun. */
export interface Settled {
  /** The arm everyone gets, once the experiment is over. Null: each player keeps their own arm. */
  winner(id: contracts.JudgedId): string | null;
  /** When C-01 started: from then on the brain chooses for its half. Null: not yet. */
  readonly brainSince: Date | null;
}
const NOTHING: Settled = { winner: () => null, brainSince: null };

const held = new WeakMap<object, { at: number; settled: Promise<Settled> }>();

/**
 * Read at most once a minute per server. If it cannot be read, players keep the arm they were given:
 * an experiment that is over goes on a little longer, and nobody is moved by a failure.
 */
export async function settled(platform: Deps): Promise<Settled> {
  if (platform.rewards.experiments.act === 0) return NOTHING;
  const now = platform.now().getTime();
  const have = held.get(platform);
  if (have && now - have.at >= 0 && now - have.at < SETTLED_MS) return have.settled;
  const reading = (async (): Promise<Settled> => {
    const [runs, reads] = await Promise.all([platform.repo.judge.runs(), platform.repo.judge.reads()]);
    const winners = new Map(reads.flatMap((r) => (r.winner === null ? [] : [[r.experiment, r.winner] as const])));
    return { winner: (id) => winners.get(id) ?? null, brainSince: runs.find((r) => r.id === 'C-01')?.startedAt ?? null };
  })().catch((err: unknown) => {
    platform.warn('the judge could not be asked who won', err);
    return have?.settled ?? NOTHING;
  });
  held.set(platform, { at: now, settled: reading });
  return reading;
}

const share = (k: number, n: number): contracts.Measure | null => {
  const r = contracts.wilson(k, n);
  return r.rate === null || r.low === null || r.high === null ? null : { n, value: r.rate, low: r.low, high: r.high };
};
const none = (plan: contracts.ExperimentPlan): contracts.ArmReading => ({ players: 0, units: 0, metric: null, guards: Object.fromEntries(plan.guards.map((g) => [g.name, null])) });

/**
 * The numbers for one experiment, as its row in the register says to take them, over every campus. `at`
 * is the read's own date: nothing after it counts, so a server that was off reads what it would have.
 */
async function take(platform: Deps, plan: contracts.ExperimentPlan, id: contracts.JudgedId, startedAt: Date, at: Date, confidence = 0.95): Promise<contracts.Reading> {
  const { repo } = platform;
  const arms = (of: (arm: string) => contracts.ArmReading | undefined, gap: contracts.Measure | null = null): contracts.Reading =>
    ({ test: of(plan.test) ?? none(plan), control: of(plan.control) ?? none(plan), gap });

  if (id === 'P-01') {
    const rows = await repo.experiments.returns({ experiment: contracts.PULSE_EXPERIMENT, since: startedAt, now: at, tenantId: null, gapMs: contracts.PULSE_RETURN_GAP_MS, windowMs: contracts.PULSE_RETURN_WINDOW_MS });
    return arms((arm) => {
      const r = rows.find((x) => x.arm === arm);
      return r && { players: r.zeroPlayers, units: r.zeroPlayers, metric: share(r.zeroReturned, r.zeroPlayers), guards: {} };
    });
  }
  if (id === 'O-01') {
    const rows = await repo.experiments.offerRead({
      experiment: contracts.OFFERS_EXPERIMENT, since: startedAt, now: at, tenantId: null,
      policies: { bandit: `${contracts.BASELINE_POLICY}+${contracts.offerPolicyName('bandit')}`, rotation: `${contracts.BASELINE_POLICY}+${contracts.offerPolicyName('rotation')}` },
    });
    return arms((arm) => {
      const r = rows.find((x) => x.arm === arm);
      return r && { players: r.players, units: r.closed, metric: share(r.acted, r.closed), guards: { 'back on day 7': share(r.d7Returned, r.d7Players) } };
    });
  }
  if (id === 'M-01') {
    const day = (when: Date): string => when.toISOString().slice(0, 10);
    const until = day(new Date(at.getTime() - 2 * DAY_MS));
    // A day counts for "back the next day" while the visits of the day after it are still stored.
    const seen = contracts.visitsSince(startedAt, at, platform.now());
    const backFrom = seen === null ? until : [day(startedAt), day(new Date(seen.getTime() - DAY_MS))].sort()[1] as string;
    const zones = new Map(listTenants().map((t) => [t.id as string, t.timeZone ?? 'UTC']));
    const rows = await repo.judge.feedArms({ from: day(startedAt), until, backFrom, at, zones });
    return arms((arm) => {
      const mine = rows.filter((r) => r.arm === arm);
      const of = (x: (r: (typeof mine)[number]) => number, n: (r: (typeof mine)[number]) => number, what: string) => contracts.measure(mine.map((r) => ({ x: x(r), n: n(r) })), `${id}:${arm}:${what}`, confidence);
      return {
        players: mine.length, units: mine.reduce((sum, r) => sum + r.days, 0), metric: of((r) => r.done, (r) => r.shown, 'done'),
        guards: { 'back the next day': of((r) => r.back, (r) => r.backDays, 'back'), 'daily game finished': of((r) => r.finished, (r) => r.days, 'daily') },
      };
    });
  }
  if (id === 'W-01') {
    const rows = await repo.winback.halves({ since: startedAt, now: at });
    const paid = (arm: string): contracts.PlayerPart[] => rows.filter((r) => r.arm === arm).map((r) => ({ x: r.cents, n: 1 }));
    return arms((arm) => {
      const mine = rows.filter((r) => r.arm === arm);
      return { players: mine.length, units: mine.length, metric: contracts.measure(paid(arm), `${id}:${arm}:cents`, confidence), guards: { 'back within 14 days': share(mine.filter((r) => r.back).length, mine.length) } };
    }, contracts.gap(paid(plan.test), paid(plan.control), `${id}:gap`, confidence));
  }
  const seen = contracts.visitsSince(startedAt, at, platform.now());
  const rows = await repo.brain.halves({ since: startedAt, visitsSince: seen ?? at, until: at });
  const half = (arm: string, x: 'cents' | 'visits'): contracts.PlayerPart[] => rows.filter((r) => r.arm === arm).map((r) => ({ x: r[x], n: 1 }));
  return arms((arm) => {
    const players = half(arm, 'cents');
    return { players: players.length, units: players.length, metric: contracts.measure(players, `${id}:${arm}:cents`, confidence), guards: { 'visit days': seen && contracts.measure(half(arm, 'visits'), `${id}:${arm}:visits`, confidence) } };
  }, contracts.gap(half(plan.test, 'cents'), half(plan.control, 'cents'), `${id}:gap`, confidence));
}

/** The weekly look at C-01: only ever a reason to stop. */
async function harm(platform: Deps, plan: contracts.ExperimentPlan, startedAt: Date, at: Date): Promise<{ stop: boolean; because: string; numbers: contracts.Reading }> {
  const numbers = await take(platform, plan, 'C-01', startedAt, at);
  const seen = contracts.visitsSince(startedAt, at, platform.now());
  const rows = seen === null ? [] : await platform.repo.brain.halves({ since: startedAt, visitsSince: seen, until: at });
  const visits = (arm: string): contracts.PlayerPart[] => rows.filter((r) => r.arm === arm).map((r) => ({ x: r.visits, n: 1 }));
  const [test, control] = [visits(plan.test), visits(plan.control)];
  const fewest = Math.min(test.length, control.length);
  const gap = contracts.gap(test, control, 'C-01:harm', 0.99);
  if (fewest < contracts.STOP_MIN_PLAYERS || gap === null) return { stop: false, because: 'too few players to say', numbers };
  return gap.high < 0 ? { stop: true, because: `${plan.stopFor} fell`, numbers } : { stop: false, because: 'players are not leaving', numbers };
}

/** When an experiment that has no plan stored yet started, or null if it has not. */
async function begins(platform: Deps, id: contracts.JudgedId, over: ReadonlySet<string>): Promise<Date | null> {
  const now = platform.now();
  const from = (day: number): Date | null => {
    const s = String(day);
    const at = day === 0 ? null : new Date(`${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}T00:00:00Z`);
    return at !== null && at <= now ? at : null;
  };
  if (id === 'P-01') return platform.repo.judge.firstExposure(contracts.PULSE_EXPERIMENT);
  if (id === 'O-01') return platform.repo.judge.firstExposure(contracts.OFFERS_EXPERIMENT);
  if (id === 'M-01') return from(platform.rewards.feed.learnFrom);
  if (id === 'W-01') return platform.repo.winback.first();
  // C-01 shares its players with O-01, so it waits for O-01 to be over; or for the day an owner set by hand.
  if (from(platform.rewards.brain.liveFrom)) return now;
  return platform.rewards.experiments.act !== 0 && over.has('O-01') ? now : null;
}

/** One look at everything: start, read, settle. Safe on two servers at once: each start and each date is stored once. */
export async function runJudge(platform: Deps): Promise<void> {
  const { judge } = platform.repo;
  const now = platform.now();
  const [runs, reads] = await Promise.all([judge.runs(), judge.reads()]);
  const over = new Set(reads.filter((r) => r.winner !== null).map((r) => r.experiment));
  for (const id of contracts.JUDGED) {
    try {
      const plan = contracts.PLANS[id];
      let run = runs.find((r) => r.id === id);
      if (!run) {
        const startedAt = await begins(platform, id, over);
        if (startedAt === null) continue;
        await judge.start({ id, plan, planHash: planHash(plan), startedAt, now });
        run = (await judge.runs()).find((r) => r.id === id);
        held.delete(platform);
      }
      if (!run || over.has(id)) continue;
      // A plan edited after its start is not the plan that was registered: it is reported, never read.
      if (run.planHash !== planHash(plan)) {
        platform.warn(`${id} is not read`, new Error('its plan changed after it started'));
        continue;
      }
      const due = contracts.due(plan, run.startedAt, reads.filter((r) => r.experiment === id) as contracts.StoredRead[], now);
      if (due === null) continue;
      if (due.kind === 'check') {
        const { stop, because, numbers } = await harm(platform, plan, run.startedAt, due.at);
        await judge.record({ experiment: id, kind: 'check', due: due.at, at: now, verdict: stop ? 'stopped' : 'fine', because, winner: stop ? plan.control : null, numbers });
      } else {
        const numbers = await take(platform, plan, id, run.startedAt, due.at);
        const { verdict, because } = contracts.judge(plan, numbers);
        const winner = contracts.winnerOf(plan, verdict, due.last);
        await judge.record({ experiment: id, kind: 'read', due: due.at, at: now, verdict, because, winner, numbers });
        // In the same pass: what waited for this one (C-01 for O-01) may begin.
        if (winner !== null) over.add(id);
      }
      held.delete(platform);
    } catch (err) {
      platform.warn(`${id} could not be read`, err);
    }
  }
}

/** The timed pass, at most once an hour. A failure is logged and tried at the next tick. */
export function createJudgePass(platform: Deps): () => Promise<void> {
  let ranAt = 0;
  return async () => {
    const now = platform.now().getTime();
    if (now - ranAt < JUDGE_EVERY_MS) return;
    ranAt = now;
    try {
      await runJudge(platform);
    } catch (err) {
      ranAt = 0;
      platform.warn('the judge could not look', err);
    }
  };
}

/** The feed's arm for a player: M-01's, until it is over and everyone gets the winner's. */
export async function feedArm(platform: Deps, userId: string, day: string, learnFrom: string | null): Promise<feed.LearnArm> {
  const own = feed.learnArm(userId, day, learnFrom);
  const winner = learnFrom === null || day < learnFrom ? null : (await settled(platform)).winner('M-01');
  return winner === 'learned' || winner === 'start' ? winner : own;
}

/** Every plan with its reads, over every campus: for the operator only. */
export async function staffExperiments(platform: Deps): Promise<contracts.StaffExperiment[]> {
  const [runs, reads] = await Promise.all([platform.repo.judge.runs(), platform.repo.judge.reads()]);
  return contracts.JUDGED.map((id): contracts.StaffExperiment => {
    const plan = contracts.PLANS[id];
    const run = runs.find((r) => r.id === id);
    const mine = reads.filter((r) => r.experiment === id);
    const winner = mine.find((r) => r.winner !== null)?.winner ?? null;
    const state = !run ? 'waiting' : winner !== null ? 'over' : run.planHash !== planHash(plan) ? 'changed' : 'running';
    return {
      id, plan, state, startedAt: run?.startedAt.toISOString() ?? null, winner,
      nextRead: run && state === 'running' ? contracts.nextRead(plan, run.startedAt, mine as contracts.StoredRead[])?.toISOString() ?? null : null,
      reads: mine.map((r) => ({ at: r.at.toISOString(), due: r.due.toISOString(), kind: r.kind, verdict: r.verdict as contracts.Verdict | 'fine', because: r.because, numbers: r.numbers as contracts.Reading })),
    };
  });
}

export function makeJudgeRoutes(platform: Platform): FastifyPluginAsync {
  const desk = { preHandler: platform.limit('staff-desk', 120, 60) };
  return async (app) => {
    // The numbers are over every campus, so they are the operator's to see.
    app.get('/api/v1/staff/experiments', desk, async (request, reply) => {
      const account = requireStaff(request, reply, 'admin');
      if (!account) return reply;
      if (account.role !== 'operator') return fail(reply, request, 403, 'FORBIDDEN', 'Only the operator can see every campus.');
      const { repo } = platform;
      const now = platform.now();
      const [experiments, forecasts] = await Promise.all([staffExperiments(platform), repo.brain.forecasts({ now, days: contracts.BRAIN_LEARN_DAYS })]);
      const acts = platform.rewards.experiments.act !== 0;
      const of = (what: 'back' | 'paid') => contracts.calibration(forecasts.filter((f) => f.what === what));
      noStore(reply);
      return reply.send({ acts, experiments, forecasts: { back: of('back'), paid: of('paid') } } satisfies contracts.StaffExperimentsResponse);
    });
  };
}
