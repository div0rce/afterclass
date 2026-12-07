// apps/api — the campus ambassador program (docs/AMBASSADORS.md). A player applies for the current
// term with a short reason; an admin of their university approves or declines it from the staff
// desk. An ambassador's link is their ordinary invite link (invites.ts), and every number shown is
// read from the invite records (@quad/db ambassadors.ts). Ambassadors are players: no money, no hours,
// no duties.
import type { FastifyPluginAsync } from 'fastify';
import { platform as contracts } from '@quad/core';
import { listTenants, platformOrigin, universityName } from '@quad/config';
import type { AmbassadorRow } from '@quad/db';
import type { Platform } from './platform.js';
import { campusZone } from './streaks.js';
import { body, cleanText, fail, noStore, param, query, requireAccount, requireStaff, toCard } from './http.js';

const REASON_MAX = 500;
const BOARD_MAX = 50;
const ACTIONS = ['approve', 'decline', 'remove'] as const;
const STATES: readonly contracts.AmbassadorState[] = ['pending', 'active', 'declined', 'removed'];

/** The term open at a campus right now, with the instants it starts and ends. */
export function currentTerm(tenantId: string, now: Date): contracts.Term & { readonly startsAt: Date; readonly endsAt: Date } {
  const zone = campusZone(tenantId);
  const term = contracts.termOf(contracts.localDay(now, zone));
  return { ...term, startsAt: contracts.dayStarts(term.startDay, zone), endsAt: contracts.dayStarts(term.endDay, zone) };
}

const iso = (at: Date): string => at.toISOString();
const day = (at: Date): string => at.toISOString().slice(0, 10);

/** Ended, approved and never removed, with at least one real sign-up. */
const certifiable = (row: AmbassadorRow, played: number, now: Date): boolean => row.status === 'active' && row.termEndsAt <= now && played >= 1;

export function makeAmbassadorRoutes(platform: Platform): FastifyPluginAsync {
  const { repo, rewards } = platform;
  const read = { preHandler: platform.limit('ambassadors', 60, 60) };
  const applyLimit = { preHandler: platform.limit('ambassador-apply', 5, 3600) };
  const desk = { preHandler: platform.limit('staff-desk', 120, 60) };
  const act = { preHandler: platform.limit('staff-act', 60, 60) };

  return async (app) => {
    app.get('/api/v1/ambassadors', read, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      const now = platform.now();
      const term = currentTerm(account.tenantId, now);
      const [rows, ranked, me, item, hidden] = await Promise.all([
        repo.ambassadors.mine(account.tenantId, account.userId),
        repo.ambassadors.board(account.tenantId, term.label, BOARD_MAX),
        repo.accounts.get(account.userId),
        repo.economy.getItem(rewards.ambassador.itemId),
        repo.social.blockedWith(account.userId),
      ]);
      // The same gate as every other board: an active member with a username, not removed from the
      // invites board (or all boards), and not blocked either way.
      // ponytail: filtered after the top 50 are read, so a removed player can shorten the list; filter
      // in the SQL if a campus ever has more ambassadors than that.
      const shown = await repo.scores.eligible(account.tenantId, 'invites', ranked.map((b) => b.userId));
      const board = ranked.filter((b) => shown.has(b.userId) && !hidden.has(b.userId));
      const current = rows.find((r) => r.term === term.label) ?? null;
      const approved = rows.filter((r) => r.approvedAt !== null);
      const numbers = new Map(await Promise.all(approved.map(async (r) => [r.id, await repo.ambassadors.counts(r)] as const)));
      const cards = await repo.accounts.cards(board.map((b) => b.userId));
      const mine = current ? numbers.get(current.id) : undefined;
      const response: contracts.AmbassadorsResponse = {
        term: { label: term.label, name: term.name, endsAt: iso(term.endsAt) },
        me: current
          ? {
              status: current.status,
              appliedAt: iso(current.appliedAt),
              ...(current.approvedAt ? { approvedAt: iso(current.approvedAt) } : {}),
              ...(mine ? { numbers: mine } : {}),
              ...(current.status === 'active' && me ? { link: `${platformOrigin(request.headers.host)}/r/${me.referralCode}` } : {}),
            }
          : null,
        past: approved
          .filter((r) => r.term !== term.label)
          .map((r) => {
            const played = numbers.get(r.id)?.played ?? 0;
            return { term: r.term, name: contracts.termByLabel(r.term)?.name ?? r.term, played, certificate: certifiable(r, played, now) };
          }),
        board: board.flatMap((b) => {
          const card = cards.get(b.userId);
          return card ? [{ card: toCard(card), played: b.played, me: b.userId === account.userId }] : [];
        }),
        reward: {
          tickets: rewards.ambassador.tickets,
          termCap: rewards.ambassador.termCap,
          ...(item && item.status !== 'removed' ? { item: { name: item.name } } : {}),
        },
        rules: contracts.AMBASSADOR_RULES,
      };
      noStore(reply);
      return reply.send(response);
    });

    app.post('/api/v1/ambassadors/apply', applyLimit, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      const reason = cleanText(body(request)['reason'], REASON_MAX);
      if (!reason || reason.length < 10) return fail(reply, request, 422, 'VALIDATION_ERROR', 'Tell us in a sentence or two why you want to do it (10 to 500 characters).');
      // A load-test account is never an ambassador (docs/TESTING.md "Synthetic accounts").
      if (await repo.accounts.isSynthetic(account.userId)) return fail(reply, request, 403, 'FORBIDDEN', 'This account cannot apply.');
      const now = platform.now();
      const term = currentTerm(account.tenantId, now);
      const made = await repo.ambassadors.apply({ tenantId: account.tenantId, userId: account.userId, term: term.label, termStartsAt: term.startsAt, termEndsAt: term.endsAt, reason, now });
      if (made === 'exists') return fail(reply, request, 409, 'CONFLICT', `You already applied for ${term.name}.`);
      noStore(reply);
      return reply.status(201).send({ status: 'pending', term: term.label });
    });

    app.get('/api/v1/ambassadors/certificate/:term', read, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      const now = platform.now();
      const row = (await repo.ambassadors.mine(account.tenantId, account.userId)).find((r) => r.term === param(request, 'term'));
      const numbers = row ? await repo.ambassadors.counts(row) : null;
      if (!row || !numbers || !row.approvedAt || !certifiable(row, numbers.played, now)) {
        return fail(reply, request, 404, 'NOT_FOUND', 'A certificate is issued after a term ends, to an ambassador with at least one sign-up who played.');
      }
      const card = (await repo.accounts.cards([account.userId])).get(account.userId);
      const tenant = listTenants().find((t) => t.id === account.tenantId);
      if (!card || !tenant) return fail(reply, request, 404, 'NOT_FOUND', 'No such certificate.');
      const response: contracts.AmbassadorCertificate = {
        term: row.term,
        termName: contracts.termByLabel(row.term)?.name ?? row.term,
        university: universityName(tenant),
        card: toCard(card),
        numbers,
        resumeLine: contracts.resumeLine(numbers.played),
        // Campus days: the first day as an ambassador and the term's last day.
        from: contracts.localDay(row.approvedAt, campusZone(account.tenantId)),
        to: contracts.addDays(contracts.termByLabel(row.term)?.endDay ?? day(row.termEndsAt), -1),
      };
      noStore(reply);
      return reply.send(response);
    });

    // ---- The staff desk: admins of the university decide. Moderators cannot. ----

    app.get('/api/v1/staff/ambassadors', desk, async (request, reply) => {
      const account = requireStaff(request, reply, 'admin');
      if (!account) return reply;
      const raw = query(request)['status'];
      const status = STATES.find((s) => s === raw) ?? 'pending';
      // One term at a time (default: the current one), so past terms never crowd out this one.
      const asked = query(request)['term'];
      const term = typeof asked === 'string' && contracts.termByLabel(asked) ? asked : currentTerm(account.tenantId, platform.now()).label;
      const [rows, terms] = await Promise.all([repo.ambassadors.list(account.tenantId, term, status, 200), repo.ambassadors.terms(account.tenantId)]);
      const [cards, numbers] = await Promise.all([
        repo.accounts.cards(rows.map((r) => r.userId)),
        Promise.all(rows.map((r) => (r.approvedAt ? repo.ambassadors.counts(r) : null))),
      ]);
      const response: contracts.StaffAmbassadorsResponse = {
        term,
        terms: terms.includes(term) ? terms : [term, ...terms],
        ambassadors: rows.flatMap((r, i) => {
          const card = cards.get(r.userId);
          const n = numbers[i];
          return card ? [{ id: r.id, card: toCard(card), term: r.term, status: r.status, reason: r.reason, appliedAt: iso(r.appliedAt), ...(n ? { numbers: n } : {}) }] : [];
        }),
      };
      noStore(reply);
      return reply.send(response);
    });

    app.post('/api/v1/staff/ambassadors/:id/:action', act, async (request, reply) => {
      const account = requireStaff(request, reply, 'admin');
      if (!account) return reply;
      const action = ACTIONS.find((a) => a === param(request, 'action'));
      if (!action) return fail(reply, request, 404, 'NOT_FOUND', 'Unknown action.');
      const reason = cleanText(body(request)['reason'], 300);
      if (action !== 'approve' && !reason) return fail(reply, request, 422, 'VALIDATION_ERROR', 'Say why: { reason }.');
      const row = await repo.ambassadors.decide({ tenantId: account.tenantId, id: param(request, 'id'), action, byUserId: account.userId, reason, now: platform.now() });
      if (!row) return fail(reply, request, 404, 'NOT_FOUND', action === 'remove' ? 'No active ambassador by that id here.' : 'No open application by that id here.');
      return reply.send({ status: row.status });
    });
  };
}
