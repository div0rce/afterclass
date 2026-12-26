// @quad/db — what running Afterclass costs a month (ADR-0042, docs/SPONSORS.md §17). A row each time the
// operator changes the costs, so what the floor stood on at any date can be read back.
import { platform as contracts, type platform } from '@quad/core';
import { audit } from './staff.js';
import type { Db } from './shared.js';

export interface CostsRow { readonly costs: platform.ShopCosts; readonly at: Date }

export interface CostsRepository {
  /** The costs in use, or null when none were ever given. */
  latest(): Promise<CostsRow | null>;
  /** The amounts are not written to the staff log, which admins read; only that they changed. */
  save(input: { costs: platform.ShopCosts; tenantId: string; byUserId: string; at: Date }): Promise<void>;
  /** Shops whose plan is paid at `now`, at every campus or at one. */
  paying(now: Date, tenantId?: string): Promise<number>;
}

export function costs(db: Db): CostsRepository {
  return {
    async latest() {
      const row = await db.shopCosts.findFirst({ orderBy: [{ at: 'desc' }, { id: 'desc' }] });
      if (!row) return null;
      const { server, services, tags, help, dues, feeBps, feeCents, marginBps, at } = row;
      return { costs: { monthly: { server, services, tags, help, dues }, feeBps, feeCents, marginBps }, at };
    },
    async save({ costs: c, tenantId, byUserId, at }) {
      await db.$transaction(async (tx) => {
        const row = await tx.shopCosts.create({ data: { ...c.monthly, feeBps: c.feeBps, feeCents: c.feeCents, marginBps: c.marginBps, at } });
        await audit(tx, { tenantId, actorId: byUserId, action: 'sponsor.costs', targetType: 'shop_costs', targetId: row.id });
      });
    },
    async paying(now, tenantId) {
      const plans = await db.sponsorPlan.findMany({ where: { liveUntil: { not: null }, ...(tenantId ? { tenantId } : {}) }, select: { sponsorId: true, liveUntil: true, status: true, pausedUntil: true } });
      return new Set(plans.filter((p) => contracts.planLive({ ...p, status: p.status as platform.PlanStatus }, now)).map((p) => p.sponsorId)).size;
    },
  };
}
