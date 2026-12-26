// apps/api — the money board and "ask the machine why" (ADR-0040, docs/PAYMENTS.md §17). One staff read
// that gathers what the ledger, the leak finder, the brain and the judge already know into facts, and one
// question box that may only answer by citing them. Nothing here writes, and nothing names a person.
import type { FastifyPluginAsync, FastifyRequest } from 'fastify';
import { platform as contracts, type domain } from '@quad/core';
import type { Platform } from './platform.js';
import { body, cleanText, fail, intParam, noStore, query, requireStaff } from './http.js';
import { brainMode } from './brain.js';
import { settled, staffExperiments } from './judge.js';
import { findLeaks } from './money.js';

const DAY_MS = 86_400_000;
/** Offers are read from decisions, which are kept 90 days. */
export const BOARD_MAX_DAYS = contracts.DECISION_KEEP_DAYS;
/** The board is a dozen reads over a slow disk, so an answer is used again for this long. */
export const BOARD_FRESH_MS = 60_000;

interface Scope {
  readonly days: number;
  /** Null: every campus. */
  readonly tenantId: string | null;
  /** The home campus, for the brain's mode. */
  readonly home: string;
  readonly operator: boolean;
}

async function gather(platform: Platform, scope: Scope, now: Date): Promise<contracts.BoardFact[]> {
  const { repo } = platform;
  const { tenantId, days } = scope;
  const since = new Date(now.getTime() - days * DAY_MS);
  const window = { since, now, tenantId };
  const featureDays = Math.min(days, contracts.BOARD_VISIT_DAYS);
  const [lines, before, audit, players, features, offers, offerMoney, leaks, picks, won, tests] = await Promise.all([
    repo.money.totals(since, tenantId),
    repo.money.totals(new Date(since.getTime() - days * DAY_MS), tenantId, since),
    repo.money.audit(now, tenantId),
    repo.board.players(window),
    repo.board.features({ ...window, since: new Date(now.getTime() - featureDays * DAY_MS) }),
    repo.board.offers(window),
    repo.board.offerMoney(window),
    findLeaks(platform, now, tenantId),
    repo.board.picks({ ...window, since: new Date(now.getTime() - DAY_MS) }),
    settled(platform),
    scope.operator ? staffExperiments(platform) : null,
  ]);
  return contracts.boardFacts({
    days, test: platform.payments?.test === true, lines: contracts.moneyLines(lines), before: contracts.moneyLines(before), audit, players, featureDays, features, offers, offerMoney, leaks,
    brain: { mode: brainMode(platform, scope.home, won), picks }, tests,
  });
}

export function makeBoardRoutes(platform: Platform): FastifyPluginAsync {
  const desk = { preHandler: platform.limit('staff-desk', 120, 60) };
  const asking = { preHandler: platform.limit('staff-ask', 10, 60) };
  const kept = new Map<string, { at: number; facts: Promise<contracts.BoardFact[]> }>();
  let busy = false;

  /** An admin sees their own campus whatever they ask for; only the operator sees others. */
  const scopeOf = (account: domain.Account, request: FastifyRequest): Scope => {
    const q = query(request);
    const operator = account.role === 'operator';
    return { days: intParam(q['days'], 30, 1, BOARD_MAX_DAYS), tenantId: operator ? (q['campus'] ? q['campus'] : null) : account.tenantId, home: account.tenantId, operator };
  };
  const board = async (scope: Scope): Promise<{ at: number; facts: contracts.BoardFact[] }> => {
    const key = JSON.stringify(scope);
    const now = platform.now();
    for (const [k, v] of kept) if (now.getTime() - v.at >= BOARD_FRESH_MS || now.getTime() < v.at) kept.delete(k);
    let have = kept.get(key);
    if (!have) {
      have = { at: now.getTime(), facts: gather(platform, scope, now) };
      kept.set(key, have);
      have.facts.catch(() => kept.delete(key));
    }
    return { at: have.at, facts: await have.facts };
  };

  return async (app) => {
    app.get('/api/v1/staff/board', desk, async (request, reply) => {
      const account = requireStaff(request, reply, 'admin');
      if (!account) return reply;
      const scope = scopeOf(account, request);
      const { at, facts } = await board(scope);
      noStore(reply);
      return reply.send({ at: new Date(at).toISOString(), days: scope.days, campus: scope.tenantId, facts, ask: platform.ucompute !== undefined } satisfies contracts.StaffBoardResponse);
    });

    app.post('/api/v1/staff/board/ask', asking, async (request, reply) => {
      const account = requireStaff(request, reply, 'admin');
      if (!account) return reply;
      const { ucompute } = platform;
      if (!ucompute) return fail(reply, request, 503, 'INTERNAL', 'No model is set up on this server.');
      const question = cleanText(body(request)['question'], contracts.ASK_MAX_CHARS);
      if (!question) return fail(reply, request, 422, 'VALIDATION_ERROR', `Ask one question, up to ${contracts.ASK_MAX_CHARS} characters.`);
      // The same model screens names in 300 ms. One question at a time leaves it room to.
      if (busy) return fail(reply, request, 409, 'CONFLICT', 'It is answering someone else. Try again in a moment.');
      busy = true;
      try {
        const { facts } = await board(scopeOf(account, request));
        const raw = await ucompute.why(contracts.ASK_PROMPT, contracts.askInput(question, facts));
        const lines = raw === null ? null : contracts.readAnswer(raw, facts);
        const cited = new Set(lines?.flatMap((l) => l.cites));
        noStore(reply);
        return await reply.send({ answer: lines ? 'cited' : 'unsure', lines: lines ?? [], facts: facts.filter((f) => cited.has(f.id)), model: ucompute.chatModel } satisfies contracts.StaffAskResponse);
      } finally {
        busy = false;
      }
    });
  };
}
