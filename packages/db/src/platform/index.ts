// @quad/db — the Afterclass platform repository: everything shared by every game.
// Game-specific storage (Quad's canvas, event log and projection) stays in `repositories/`.
import type { Db } from './shared.js';
import { accounts } from './accounts.js';
import { economy } from './economy.js';
import { progress } from './progress.js';

export function createPlatformRepository(db: Db) {
  return {
    accounts: accounts(db),
    economy: economy(db),
    progress: progress(db),
  };
}

export type PlatformRepository = ReturnType<typeof createPlatformRepository>;
export type { AccountRow, AccountPatch, CardRow } from './accounts.js';
export type { CatalogItem, DailyCap, InventoryRow, ItemRow, LedgerInput, LedgerResult, LedgerRow, PurchaseResult, ShopItemRow } from './economy.js';
export type { NotificationRow, PlayerStats } from './progress.js';
