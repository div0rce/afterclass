// apps/api — growth measurement (docs/ANALYTICS.md §13). Two routes:
//
//   POST /api/v1/visits        a page tells us a visitor arrived, with the link's campaign tags. We add
//                              one to a day's count. Nothing about the visitor is kept: no account, no
//                              IP, no device id. Opening someone's invite link adds one to that link's count.
//                              An HttpOnly `ac_visit` cookie (until the browser closes) stops a recount.
//   POST /api/v1/shares        a signed-in player shared their invite link (share sheet, text or copy).
//                              One more on the day's count for that surface, at their campus. The
//                              count says where shares happen, never who shared.
//   POST /api/v1/views         a page or card was shown (docs/ANALYTICS.md §13.1, ADR-0024): one more on
//                              the day's count for that surface, a fixed id. Signed out: no campus.
//                              Signed in: the player's campus; a load-test account adds nothing.
//   GET  /api/v1/staff/growth  the staff Growth report: funnel, weekly cohorts, sources, invites,
//                              active players, return across release weeks and MRR (§13.5-§13.7), and
//                              how the homepage card's recommendations closed (ADR-0021), and Quad
//                              Pulse's holdout read (ADR-0022, EXPERIMENTS.md P-01), and offers,
//                              bandit against rotation (ADR-0023, EXPERIMENTS.md O-01).
//                              Admins see their own campus; the operator sees every campus or picks one.
//   GET  /api/v1/partners/kit  the public media kit (docs/SPONSORS.md §8): a few totals for every
//                              campus together, each under a small-number floor, cached 10 minutes.
import type { FastifyPluginAsync } from 'fastify';
import { platform as contracts } from '@quad/core';
import { loadWeeks } from '@quad/config/games';
import { REFERRAL_COOKIE, VISIT_COOKIE, setVisitCookie } from '../auth/cookies.js';
import type { Platform } from './platform.js';
import { parseRef } from './invites.js';
import { body, fail, intParam, noStore, query, requireAccount, requireStaff } from './http.js';
import { campusZone } from './streaks.js';

const utcDay = (at: Date): string => at.toISOString().slice(0, 10);
const KIT_CACHE_MS = 10 * 60_000;

export function makeGrowthRoutes(platform: Platform, opts: { readonly cookieSecure: boolean }): FastifyPluginAsync {
  const { repo } = platform;
  // Per address: a page sends at most one a tab, so this only stops a script inflating the counts.
  const beacon = { preHandler: platform.limit('visits', 60, 3600, 'ip') };
  // Per player: a real share is a tap in the player's own apps; past this it is a script.
  const shares = { preHandler: platform.limit('shares', 30, 3600) };
  // Per address: one a page or card shown; past this it is a script.
  const views = { preHandler: platform.limit('views', 600, 3600, 'ip') };
  const desk = { preHandler: platform.limit('staff-desk', 120, 60) };
  const kitRead = { preHandler: platform.limit('partners-kit', 120, 60, 'ip') };

  // The public media kit is the same for everyone: read at most every 10 minutes, whoever asks.
  let kit: { at: number; answer: Promise<contracts.MediaKitResponse> } | null = null;

  return async (app) => {
    app.get('/api/v1/partners/kit', kitRead, async (_request, reply) => {
      if (!kit || Date.now() - kit.at > KIT_CACHE_MS) {
        const now = platform.now();
        const answer = repo.growth
          .mediaKit(contracts.daysBack(now, 7), contracts.daysBack(now, contracts.MEDIA_KIT_WINDOW_DAYS))
          .then((counts) => contracts.mediaKitFrom(counts, now));
        kit = { at: Date.now(), answer };
        answer.catch(() => {
          kit = null;
        });
      }
      return reply.header('Cache-Control', 'public, max-age=600').send(await kit.answer);
    });

    app.post('/api/v1/visits', beacon, async (request, reply) => {
      const input = body(request);
      const tags = contracts.cleanTags(input['source'], input['medium'], input['campaign']);
      const day = utcDay(platform.now());
      try {
        // A player who is signed in is not a visit; their return is counted from their plays. A
        // browser that already counted (any Afterclass host, until it closes) is not counted again.
        if (!request.account && !request.cookies?.[VISIT_COOKIE]) {
          await repo.growth.count(day, '', 'visit', tags ? contracts.encodeTags(tags) : 'direct');
          setVisitCookie(reply, request, opts.cookieSecure);
        }
        // The web proxy tags an invite link's landing `utm_source=invite`, so a later page view
        // carrying the same cookie is not counted as another open.
        const ref = tags?.source === 'invite' ? parseRef(request.cookies?.[REFERRAL_COOKIE]) : null;
        const campus = ref ? await repo.growth.campusOfCode(ref.code) : null;
        if (ref && campus) await repo.growth.count(day, campus, 'invite_open', ref.code);
      } catch (err) {
        platform.warn('a visit could not be counted', err); // a count is never the visitor's problem
      }
      return reply.status(204).send();
    });

    app.post('/api/v1/shares', shares, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      const surface = body(request)['surface'];
      if (!contracts.isShareSurface(surface)) return fail(reply, request, 422, 'VALIDATION_ERROR', 'Unknown share surface.');
      try {
        await repo.growth.countShare(utcDay(platform.now()), account.userId, account.tenantId, surface);
      } catch (err) {
        platform.warn('a share could not be counted', err); // a count is never the player's problem
      }
      return reply.status(204).send();
    });

    app.post('/api/v1/views', views, async (request, reply) => {
      const surface = body(request)['surface'];
      if (!contracts.isViewSurface(surface)) return fail(reply, request, 422, 'VALIDATION_ERROR', 'Unknown surface.');
      try {
        const account = request.account;
        await repo.growth.countView(utcDay(platform.now()), account?.userId ?? null, account?.tenantId ?? '', surface);
      } catch (err) {
        platform.warn('a view could not be counted', err); // a count is never the visitor's problem
      }
      return reply.status(204).send();
    });

    app.get('/api/v1/staff/growth', desk, async (request, reply) => {
      const account = requireStaff(request, reply, 'admin');
      if (!account) return reply;
      const q = query(request);
      const weeks = intParam(q['weeks'], 12, 1, 52);
      const all = await repo.growth.campuses();
      // An admin sees their own campus whatever they ask for; only the operator sees others.
      const operator = account.role === 'operator';
      const asked = operator ? (q['campus'] ?? '') : account.tenantId;
      const campus = all.find((c) => c.id === asked) ?? null;
      const tenantId = campus?.id ?? (operator ? null : account.tenantId);
      const now = platform.now();
      const since = contracts.windowStart(now, weeks);
      // Active players follow the campus clock: the last day that has ended on every campus shown.
      const day = contracts.lastEndedDay(now, (tenantId ? [tenantId] : all.map((c) => c.id)).map(campusZone));
      const mauFrom = contracts.addDays(day, -(contracts.MAU_DAYS - 1));
      // The lineup's weeks that start inside the window, on the arcade's schedule (Monday to Friday,
      // breaks skipped, ADR-0018 and ADR-0031; none before launch is set). A re-run week counts like
      // any other. Their days are read from a day earlier, so a campus clock behind UTC still has
      // the week's first evening.
      const weekList = contracts.releaseWeeks(loadWeeks().flatMap((w) => (w.startsAt === null ? [] : [{ week: w.week, releaseAt: new Date(w.startsAt) }]))).filter((w) => w.start >= new Date(`${since}T00:00:00Z`));
      const from = contracts.addDays(mauFrom < since ? mauFrom : since, -1);
      const [rows, counters, active, subscriptions, decided, pulse, offers] = await Promise.all([
        repo.growth.signups(since, tenantId),
        repo.growth.counters(since, tenantId),
        repo.growth.activeDays(from, tenantId),
        repo.plus.recurring(tenantId, now),
        repo.decisions.counts(new Date(`${since}T00:00:00Z`), tenantId),
        repo.experiments.returns({
          experiment: contracts.PULSE_EXPERIMENT, since: new Date(`${since}T00:00:00Z`), now, tenantId, gapMs: contracts.PULSE_RETURN_GAP_MS, windowMs: contracts.PULSE_RETURN_WINDOW_MS,
        }),
        repo.experiments.offerRead({
          experiment: contracts.OFFERS_EXPERIMENT, since: new Date(`${since}T00:00:00Z`), now, tenantId,
          policies: { bandit: `${contracts.BASELINE_POLICY}+${contracts.offerPolicyName('bandit')}`, rotation: `${contracts.BASELINE_POLICY}+${contracts.offerPolicyName('rotation')}` },
        }),
      ]);
      noStore(reply);
      return reply.send({
        campus: campus ?? (tenantId ? { id: tenantId, title: tenantId } : null),
        campuses: operator ? all : [],
        weeks,
        since,
        ...contracts.growthReport({ rows, counters, withVisits: tenantId === null, now }),
        activity: contracts.activeCounts(active, day),
        releaseReturns: contracts.releaseReturns(active, weekList, now).reverse(),
        revenue: contracts.mrr(subscriptions.map((sub) => ({ kind: 'subscription' as const, ...sub })), now),
        nextCard: decided.map((d) => ({ ...d, action: d.action as contracts.NextAction })),
        pulse: pulse.map((a) => ({ ...a, arm: a.arm as contracts.PulseArm })),
        offers: offers.map((a) => ({ ...a, arm: a.arm as contracts.OfferArm })),
      } satisfies contracts.StaffGrowthResponse);
    });
  };
}
