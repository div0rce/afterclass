// apps/api — a shop's monthly proof (ADR-0041, docs/SPONSORS.md §16).
//
//   the timed pass                     writes each month once it has settled: what each shop is told
//   GET /api/v1/staff/sponsor-proof    admins: the months written, what was left out and why
//
// The shop sees its last month on its own page (sponsor-plans.ts). Nothing is written on a request, and a
// month once written never changes, so a shop is never told two numbers for the same month.
import type { FastifyPluginAsync } from 'fastify';
import { platform as contracts } from '@quad/core';
import type { Platform } from './platform.js';
import { noStore, requireStaff } from './http.js';
import { campusDay, reportSince } from './sponsors.js';

const EVERY_MS = 60 * 60_000;
const DAY_MS = 86_400_000;
const LIST_MONTHS = 12;

/** Write every settled month that is not written yet. */
export async function writeProofs(platform: Pick<Platform, 'repo' | 'now'>): Promise<void> {
  const now = platform.now();
  const { proof } = platform.repo;
  for (const month of contracts.settledMonths(now)) {
    if (await proof.written(month)) continue;
    const counts = await proof.counts(month);
    if (counts.length === 0) continue;
    // A day either side: each act is filed under the day at its player's campus, as its counter was.
    const from = new Date(Date.parse(`${month}-01T00:00:00Z`) - DAY_MS);
    const to = new Date(Date.parse(`${contracts.monthEnd(month)}T00:00:00Z`) + DAY_MS);
    const read = await proof.acts(from, to);
    const inMonth = (a: (typeof read)[number]): boolean => campusDay(a.at, a.campus).startsWith(month);
    // Who took a deal in another month still says whether this month's activations are a farm's.
    const others = read.filter((a) => a.kind === 'took' && !inMonth(a));
    await proof.save(month, contracts.monthProof(counts, read.filter(inMonth), others), now);
  }
}

/** The timed pass: look at most once an hour. A failure is logged and tried again. */
export function createProofPass(platform: Pick<Platform, 'repo' | 'now' | 'warn'>): () => Promise<void> {
  let lookedAt = 0;
  return async () => {
    const now = platform.now().getTime();
    if (now - lookedAt < EVERY_MS) return;
    lookedAt = now;
    try {
      await writeProofs(platform);
    } catch (err) {
      lookedAt = 0;
      platform.warn('proof: could not write a month', err);
    }
  };
}

export function makeProofRoutes(platform: Platform): FastifyPluginAsync {
  const desk = { preHandler: platform.limit('staff-desk', 120, 60) };
  return async (app) => {
    app.get('/api/v1/staff/sponsor-proof', desk, async (request, reply) => {
      const account = requireStaff(request, reply, 'admin');
      if (!account) return reply;
      const since = reportSince(platform.now(), LIST_MONTHS).slice(0, 7);
      const rows = await platform.repo.proof.list({ tenantId: account.role === 'operator' ? null : account.tenantId, since });
      noStore(reply);
      return reply.send({
        proofs: rows.map((r) => ({
          month: r.month, sponsor: { id: r.sponsorId, name: r.sponsorName }, campus: r.tenantId || null, views: r.views, clicks: r.clicks, claimed: r.claimed,
          redeemed: r.redeemed, visits: r.visits, repeats: r.repeats, tapped: r.tapped,
          setAside: contracts.SET_ASIDE.flatMap((why) => { const n = r.setAside[why]; return n ? [{ why, n }] : []; }),
          says: contracts.proofSays(r.sponsorName, r),
        })),
      } satisfies contracts.StaffProofResponse);
    });
  };
}
