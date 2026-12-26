// @quad/db — a shop's monthly proof (ADR-0041, docs/SPONSORS.md §16): the month's counters, the acts
// behind them, and the row that keeps what the shop was told. The counters say how many; the acts are
// read only to find the ones not to count. Load-test accounts are in neither.
import { platform as contracts, type platform } from '@quad/core';
import { realPlayer, type Db } from './shared.js';

/** An act, and the campus of the player who made it: its day is that campus's day. */
export interface ProofActRow extends platform.ProofAct {
  readonly campus: string;
}
export interface ProofRow extends platform.ProofNumbers {
  readonly month: string;
  readonly sponsorName: string;
}

export interface ProofRepository {
  /** Whether a month is already written. */
  written(month: string): Promise<boolean>;
  counts(month: string): Promise<platform.ProofCounts[]>;
  /** Every shop's acts from `from` up to `to`, and every earlier taking of an offer activated in that time. */
  acts(from: Date, to: Date): Promise<ProofActRow[]>;
  /** Write a month, all shops in one statement. A row already there stays as it was. */
  save(month: string, rows: readonly platform.ProofNumbers[], at: Date): Promise<void>;
  /** Newest month first, then shop. `tenantId` null: every campus. */
  list(input: { tenantId: string | null; since: string }): Promise<ProofRow[]>;
  /** A shop's last written month, its campuses added up. */
  latest(sponsorId: string): Promise<platform.ShopProof | null>;
}

export function proof(db: Db): ProofRepository {
  const written = async (month: string): Promise<boolean> => (await db.shopProof.count({ where: { month }, take: 1 })) > 0;

  async function counts(month: string): Promise<platform.ProofCounts[]> {
    return db.$queryRaw<platform.ProofCounts[]>`
      SELECT c.sponsor_id AS "sponsorId", coalesce(c.tenant_id, '') AS "tenantId",
        (coalesce(sum(c.n) FILTER (WHERE c.metric = ${contracts.SLOT_VIEW_METRIC}), 0))::int AS views,
        (coalesce(sum(c.n) FILTER (WHERE c.metric = ${contracts.SLOT_CLICK_METRIC}), 0))::int AS clicks,
        (coalesce(sum(c.n) FILTER (WHERE c.metric = ${contracts.COUPON_CLAIM_METRIC}), 0))::int AS claimed,
        (coalesce(sum(c.n) FILTER (WHERE c.metric = ${contracts.COUPON_REDEEM_METRIC}), 0))::int AS redeemed,
        (coalesce(sum(c.n) FILTER (WHERE c.metric = ${contracts.DROP_VISIT_METRIC}), 0))::int AS visits,
        (coalesce(sum(c.n) FILTER (WHERE c.metric = ${contracts.DROP_REPEAT_METRIC}), 0))::int AS repeats
      FROM (
        SELECT d.day, d.metric, d.n, p.sponsor_id, p.tenant_id FROM daily_counters d JOIN sponsor_placements p ON p.id = d.key
        WHERE d.metric IN (${contracts.SLOT_VIEW_METRIC}, ${contracts.SLOT_CLICK_METRIC}, ${contracts.COUPON_CLAIM_METRIC}, ${contracts.COUPON_REDEEM_METRIC})
        UNION ALL
        SELECT d.day, d.metric, d.n, r.sponsor_id, r.tenant_id FROM daily_counters d JOIN drops r ON r.id = d.key
        WHERE d.metric IN (${contracts.DROP_VISIT_METRIC}, ${contracts.DROP_REPEAT_METRIC}) AND r.sponsor_id IS NOT NULL
      ) c
      WHERE c.day >= ${`${month}-01`}::date AND c.day < ${contracts.monthEnd(month)}::date
      GROUP BY 1, 2 ORDER BY 1, 2`;
  }

  async function acts(from: Date, to: Date): Promise<ProofActRow[]> {
    return db.$queryRaw<ProofActRow[]>`
      WITH act AS (
        SELECT 'visit' AS kind, d.sponsor_id, d.tenant_id, d.id AS ref, c.user_id, c.tenant_id AS campus, c.claimed_at AS at, d.kind <> 'code' AS tapped,
          EXISTS (SELECT 1 FROM drop_claims o JOIN drops od ON od.id = o.drop_id
            WHERE o.user_id = c.user_id AND od.sponsor_id = d.sponsor_id AND o.drop_id <> c.drop_id
              AND (o.claimed_at < c.claimed_at OR (o.claimed_at = c.claimed_at AND o.drop_id < c.drop_id))) AS repeat
        FROM drop_claims c JOIN drops d ON d.id = c.drop_id
        WHERE d.sponsor_id IS NOT NULL AND c.claimed_at >= ${from} AND c.claimed_at < ${to}
        UNION ALL
        SELECT 'took', p.sponsor_id, coalesce(p.tenant_id, ''), p.id, k.user_id, k.tenant_id, k.claimed_at, false, false
        FROM sponsor_coupon_codes k JOIN sponsor_placements p ON p.id = k.placement_id
        WHERE k.claimed_at < ${to} AND (k.claimed_at >= ${from} OR k.placement_id IN (
          SELECT uk.placement_id FROM sponsor_deal_uses uu JOIN sponsor_coupon_codes uk ON uk.id = uu.code_id WHERE uu.used_at >= ${from} AND uu.used_at < ${to}))
        UNION ALL
        SELECT 'activated', p.sponsor_id, coalesce(p.tenant_id, ''), p.id, k.user_id, k.tenant_id, u.used_at, false, false
        FROM sponsor_deal_uses u JOIN sponsor_coupon_codes k ON k.id = u.code_id JOIN sponsor_placements p ON p.id = k.placement_id
        WHERE u.used_at >= ${from} AND u.used_at < ${to}
      )
      SELECT a.kind, a.sponsor_id AS "sponsorId", a.tenant_id AS "tenantId", a.ref, a.user_id AS "userId", a.campus, a.at, a.tapped, a.repeat,
        EXISTS (SELECT 1 FROM "Membership" m WHERE m."userId" = a.user_id AND m.role IN ('moderator', 'admin', 'operator')) AS staff,
        EXISTS (SELECT 1 FROM "Membership" m WHERE m."userId" = a.user_id AND m.status = 'banned') AS banned,
        u."identityKey" AS person,
        (SELECT r.referrer_user_id FROM platform_referrals r WHERE r.referred_user_id = a.user_id) AS "inviterId",
        EXISTS (SELECT 1 FROM active_days y WHERE y.user_id = a.user_id AND (y.last_at > a.at + interval '1 hour' OR y.first_at < a.at - interval '1 hour')) AS played
      FROM act a JOIN "User" u ON u.id = a.user_id
      WHERE ${realPlayer('a.user_id')}
      ORDER BY a.at, a.user_id, a.ref, a.kind`;
  }

  async function save(month: string, rows: readonly platform.ProofNumbers[], at: Date): Promise<void> {
    await db.shopProof.createMany({
      data: rows.map((r) => ({
        sponsorId: r.sponsorId, tenantId: r.tenantId, month, views: r.views, clicks: r.clicks, claimed: r.claimed, redeemed: r.redeemed,
        visits: r.visits, repeats: r.repeats, tapped: r.tapped, setAside: { ...r.setAside }, at,
      })),
      skipDuplicates: true,
    });
  }

  async function list(input: { tenantId: string | null; since: string }): Promise<ProofRow[]> {
    const rows = await db.shopProof.findMany({
      where: { month: { gte: input.since }, ...(input.tenantId === null ? {} : { tenantId: { in: [input.tenantId, ''] } }) },
      omit: { at: true },
      include: { sponsor: { select: { name: true } } },
      orderBy: [{ month: 'desc' }, { sponsor: { name: 'asc' } }, { sponsorId: 'asc' }, { tenantId: 'asc' }],
    });
    return rows.map(({ sponsor, setAside, ...r }) => ({ ...r, sponsorName: sponsor.name, setAside: setAside as platform.ProofNumbers['setAside'] }));
  }

  async function latest(sponsorId: string): Promise<platform.ShopProof | null> {
    const last = await db.shopProof.findFirst({ where: { sponsorId }, orderBy: { month: 'desc' }, select: { month: true } });
    if (!last) return null;
    const { _sum: s } = await db.shopProof.aggregate({ where: { sponsorId, month: last.month }, _sum: { views: true, claimed: true, redeemed: true, visits: true } });
    return { month: last.month, views: s.views ?? 0, claimed: s.claimed ?? 0, redeemed: s.redeemed ?? 0, visits: s.visits ?? 0 };
  }

  return { written, counts, acts, save, list, latest };
}
