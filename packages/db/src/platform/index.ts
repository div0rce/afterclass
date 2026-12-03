// @quad/db — the Afterclass platform repository: everything shared by every game.
// Game-specific storage (Quad's canvas, event log and projection) stays in `repositories/`.
import type { Db } from './shared.js';
import { accounts } from './accounts.js';
import { economy } from './economy.js';
import { guilds } from './guilds.js';
import { invites } from './invites.js';
import { progress } from './progress.js';
import { schools } from './schools.js';
import { scores } from './scores.js';
import { social } from './social.js';
import { staff } from './staff.js';
import { texts } from './texts.js';
import { tutorials } from './tutorials.js';

export function createPlatformRepository(db: Db) {
  return {
    accounts: accounts(db),
    economy: economy(db),
    guilds: guilds(db),
    invites: invites(db),
    progress: progress(db),
    schools: schools(db),
    scores: scores(db),
    social: social(db),
    staff: staff(db),
    texts: texts(db),
    tutorials: tutorials(db),
  };
}

export type PlatformRepository = ReturnType<typeof createPlatformRepository>;
export type { AccountRow, AccountPatch, CardRow } from './accounts.js';
export type { CatalogItem, DailyCap, InventoryRow, ItemRow, LedgerCursor, LedgerInput, LedgerResult, LedgerRow, PurchaseResult, RefundResult, ShopItemRow } from './economy.js';
export type { GuildAllow, GuildPatch, GuildResult, GuildRow } from './guilds.js';
export { INVITES_PER_DAY } from './invites.js';
export type { GameReward, InvitedRow, InviteRewards, InvitesOverview, Season } from './invites.js';
export type { NotificationRow, PlayerStats } from './progress.js';
export type { SchoolPatch, SchoolRow } from './schools.js';
export type { GameWindow, ScoreRow } from './scores.js';
export type { FriendRequestResult, FriendsOverview, RelationKind } from './social.js';
export type { ContentReportRow, StaffActionInput } from './staff.js';
export type {
  DueText, SendResult, TextCategoryKey, TextConsentSource, TextFacts, TextKindStats, TextOutcome, TextRequestRow, TextSpend, TextState,
  TextSwitches, TextVerdict, VerificationCheck, VerificationStart,
} from './texts.js';
