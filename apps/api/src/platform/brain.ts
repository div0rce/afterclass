// apps/api — the brain at the homepage card (ADR-0045). For a player known to be 18 or older it thinks
// about the same options the rules weighed, and its thought is stored beside the decision. Until
// `brain.liveFrom` it only watches: the rules choose. From that day it chooses for half of those players.
//
//   GET /api/v1/staff/brain   what it has learned, how often it agrees with the rules, and both halves
//
// It is never in the way: if a read fails, the thought is left out and the rules choose.
import type { FastifyPluginAsync } from 'fastify';
import { platform as contracts, type domain } from '@quad/core';
import type { Platform } from './platform.js';
import { intParam, noStore, query, requireStaff } from './http.js';
import { campusDay } from './sponsors.js';
import { settled, type Settled } from './judge.js';

const DAY_MS = 86_400_000;

/** `brain.liveFrom` as a day, or null while it is 0. */
export const liveFromDay = (n: number): string | null => {
  const s = String(n);
  return /^\d{8}$/.test(s) ? `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}` : null;
};

/** Whether it chooses, and for whom: by C-01, which the judge starts and ends, or from the day set by hand. */
export function brainMode(platform: Pick<Platform, 'now' | 'rewards'>, tenantId: string, test: Settled): contracts.StaffBrainResponse['mode'] {
  const winner = test.winner('C-01');
  if (winner !== null) return winner === 'brain' ? 'won' : 'lost';
  const from = liveFromDay(platform.rewards.brain.liveFrom);
  return test.brainSince !== null || (from !== null && campusDay(platform.now(), tenantId) >= from) ? 'live' : 'watching';
}

export interface Brain {
  /** What the brain makes of these options for this player, who must be known to be 18 or older. */
  consider(account: domain.Account, candidates: readonly contracts.Candidate[]): Promise<contracts.StoredThought | null>;
}

export function createBrain(platform: Platform): Brain {
  // A campus's counts move by the day, so they are read at most once an hour, not on every page.
  // The read itself is what is held, so players who arrive together share one; a failed one is dropped.
  const held = new Map<string, { at: number; learned: Promise<contracts.BrainLearned> }>();
  function learned(tenantId: string, now: Date): Promise<contracts.BrainLearned> {
    const have = held.get(tenantId);
    if (have && now.getTime() - have.at < contracts.BRAIN_LEARN_MS) return have.learned;
    const fresh = { at: now.getTime(), learned: platform.repo.brain.learned({ tenantId, now, days: contracts.BRAIN_LEARN_DAYS }) };
    held.set(tenantId, fresh);
    fresh.learned.catch(() => {
      if (held.get(tenantId) === fresh) held.delete(tenantId);
    });
    return fresh.learned;
  }
  return {
    async consider(account, candidates) {
      const now = platform.now();
      try {
        const [test, counts, player] = await Promise.all([
          settled(platform),
          learned(account.tenantId, now),
          platform.repo.brain.player({ userId: account.userId, now, days: contracts.BRAIN_LEARN_DAYS, restDays: contracts.BRAIN_REST_DAYS }),
        ]);
        const day = campusDay(now, account.tenantId);
        const mode = brainMode(platform, account.tenantId, test);
        const live = mode === 'live' || mode === 'won';
        // Once C-01 is met it chooses for everyone it may think about; if it was not, for nobody.
        const arm = mode === 'won' ? 'brain' : contracts.brainArm(account.userId);
        // Only a choice that is really made explores; a watching brain says what it would pick.
        const thought = contracts.think({ candidates, learned: counts, player, seed: contracts.brainSeed(account.userId, day), explore: live && arm === 'brain' });
        return { ...thought, arm, live };
      } catch (err) {
        platform.warn('the brain could not think', err);
        return null;
      }
    },
  };
}

export function makeBrainRoutes(platform: Platform): FastifyPluginAsync {
  const desk = { preHandler: platform.limit('staff-desk', 120, 60) };
  return async (app) => {
    app.get('/api/v1/staff/brain', desk, async (request, reply) => {
      const account = requireStaff(request, reply, 'admin');
      if (!account) return reply;
      const q = query(request);
      const now = platform.now();
      const days = intParam(q['days'], 28, 1, contracts.DECISION_KEEP_DAYS);
      // An admin sees their own campus whatever they ask for; only the operator sees others.
      const tenantId = account.role === 'operator' ? (q['campus'] ? q['campus'] : null) : account.tenantId;
      const since = new Date(now.getTime() - days * DAY_MS);
      // Whole days, and inside the 30 a visit is kept (SITTING_KEEP_DAYS).
      const visitsFrom = Math.floor(now.getTime() / DAY_MS) * DAY_MS - contracts.BRAIN_LEARN_DAYS * DAY_MS;
      const visitsSince = new Date(Math.max(since.getTime(), visitsFrom));
      const liveFrom = liveFromDay(platform.rewards.brain.liveFrom);
      const mode = brainMode(platform, account.tenantId, await settled(platform));
      const [learned, read] = await Promise.all([
        platform.repo.brain.learned({ tenantId, now, days: contracts.BRAIN_LEARN_DAYS }),
        platform.repo.brain.read({ tenantId, since, visitsSince, live: mode !== 'watching', policies: [contracts.BRAIN_POLICY, contracts.BRAIN_EXPLORE_POLICY] }),
      ]);
      const same = read.differs.filter((d) => d.shown === d.brain);
      const count = (rows: ReadonlyArray<{ decisions: number }>): number => rows.reduce((n, r) => n + r.decisions, 0);
      noStore(reply);
      return reply.send({
        since: since.toISOString(), visitsSince: visitsSince.toISOString(), days, campus: tenantId, policy: contracts.BRAIN_POLICY, mode, liveFrom,
        thoughts: count(read.differs), agreed: count(same), differs: read.differs.filter((d) => d.shown !== d.brain), learned, arms: read.arms,
      } satisfies contracts.StaffBrainResponse);
    });
  };
}
