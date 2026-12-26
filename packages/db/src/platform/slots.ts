// @quad/db — the slot book's log (ADR-0043, docs/SPONSORS.md §18). Append-only: a week on sale, then bids.
import type { feed } from '@quad/core';
import { audit } from './staff.js';
import type { Db } from './shared.js';

export interface SlotLog {
  readonly shares: number;
  readonly least: number;
  readonly bids: ReadonlyArray<feed.SlotBid & { readonly name: string }>;
}
interface SlotWrite { readonly tenantId: string; readonly week: string; readonly shares: number; readonly cents: number; readonly byUserId: string; readonly at: Date }

export interface SlotsRepository {
  /** A campus week as it was written, oldest bid first, or null when it was never put on sale. */
  week(tenantId: string, week: string): Promise<SlotLog | null>;
  /** Put a week on sale. False when it already is. */
  sell(input: SlotWrite): Promise<boolean>;
  bid(input: SlotWrite & { readonly sponsorId: string; readonly label: string }): Promise<void>;
}

export function slots(db: Db): SlotsRepository {
  return {
    async week(tenantId, week) {
      const rows = await db.slotLog.findMany({ where: { tenantId, week }, orderBy: { seq: 'asc' }, select: { sponsorId: true, shares: true, cents: true, sponsor: { select: { name: true } } } });
      const sale = rows.find((r) => r.sponsorId === null);
      if (!sale) return null;
      return { shares: sale.shares, least: sale.cents, bids: rows.flatMap((r) => (r.sponsorId && r.sponsor ? [{ sponsorId: r.sponsorId, name: r.sponsor.name, shares: r.shares, cents: r.cents }] : [])) };
    },
    async sell(input) {
      return db.$transaction(async (tx) => {
        const { count } = await tx.slotLog.createMany({ data: [{ ...input, sponsorId: null }], skipDuplicates: true });
        if (count === 1) await audit(tx, { tenantId: input.tenantId, actorId: input.byUserId, action: 'sponsor.slots.sell', targetType: 'slot_week', targetId: input.week, details: { shares: input.shares, cents: input.cents } });
        return count === 1;
      });
    },
    async bid({ label, ...input }) {
      await db.$transaction(async (tx) => {
        await tx.slotLog.create({ data: input });
        await audit(tx, { tenantId: input.tenantId, actorId: input.byUserId, action: 'sponsor.slots.bid', targetType: 'sponsor', targetId: input.sponsorId, details: { label, week: input.week, shares: input.shares, cents: input.cents } });
      });
    },
  };
}
