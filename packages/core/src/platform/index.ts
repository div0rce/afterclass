// @quad/core — Afterclass platform contracts (REST shapes shared by apps/api and apps/web).
// Everything here is DC2: a public handle, cosmetics and counts. An email address or a phone
// number is never a field of any type in this file.
import type { ItemArt } from '../art/index.js';
import type { Role } from '../domain/identity.js';

/** How a player appears anywhere on the platform: name plus the cosmetics they have equipped. */
export interface PlayerCard {
  readonly handle: string;
  readonly displayName?: string;
  readonly avatar?: ItemArt;
  readonly frame?: ItemArt;
  readonly title?: string;
  readonly guildTag?: string;
}

export type ProfileVisibility = 'public' | 'friends' | 'private';
export type FriendRequestPolicy = 'everyone' | 'nobody';
export type ActivityVisibility = 'friends' | 'nobody';

export interface PrivacySettings {
  readonly profileVisibility: ProfileVisibility;
  readonly friendRequestPolicy: FriendRequestPolicy;
  readonly activityVisibility: ActivityVisibility;
}

/** GET /api/v1/account — the signed-in player's own account (private to them). */
export type AccountResponse =
  | { readonly authenticated: false }
  | {
      readonly authenticated: true;
      readonly card: PlayerCard;
      readonly role: Role;
      readonly university: { readonly slug: string; readonly title: string };
      readonly joinedAt: string;
      readonly bio?: string;
      readonly onboarded: boolean;
      readonly phoneVerified: boolean;
      readonly consents: { readonly smsMarketing: boolean; readonly releaseEmail: boolean };
      readonly privacy: PrivacySettings;
      readonly tickets: number;
      readonly unread: number;
      readonly referralCode: string;
      readonly guild?: { readonly slug: string; readonly name: string; readonly tag?: string; readonly role: string };
    };

export interface UpdateAccountCommand {
  readonly handle?: string;
  readonly displayName?: string;
  readonly bio?: string;
  readonly privacy?: Partial<PrivacySettings>;
  readonly consents?: { readonly smsMarketing?: boolean; readonly releaseEmail?: boolean };
}

/** POST /api/v1/auth/verify/confirm */
export interface ConfirmSignInResponse {
  readonly authenticated: true;
  /** True when this sign-in created the account. */
  readonly created: boolean;
  readonly onboarded: boolean;
  /** Where to send the player next: a validated same-site path or trusted absolute URL. */
  readonly next: string | null;
}

// ---- Friends ---------------------------------------------------------------------------------------

/** How the viewer stands with another player. */
export type Relation = 'self' | 'friend' | 'incoming' | 'outgoing' | 'none';

export interface FriendEntry {
  readonly card: PlayerCard;
  readonly since: string;
  /** Present only when this friend turned activity sharing on. Day-level, never a live status. */
  readonly lastPlayed?: { readonly gameId: string; readonly at: string };
}

export interface FriendRequestEntry {
  readonly card: PlayerCard;
  readonly at: string;
}

/** GET /api/v1/friends */
export interface FriendsResponse {
  readonly friends: readonly FriendEntry[];
  readonly incoming: readonly FriendRequestEntry[];
  readonly outgoing: readonly FriendRequestEntry[];
  readonly blocked: readonly PlayerCard[];
}

/** GET /api/v1/players?q= */
export interface PlayerSearchResponse {
  readonly players: ReadonlyArray<{ readonly card: PlayerCard; readonly relation: Relation }>;
}

// ---- Profiles --------------------------------------------------------------------------------------

/** One headline number a game puts on a profile. `color` adds a swatch (Quad's favorite color). */
export interface GameStat {
  readonly label: string;
  readonly value: string;
  readonly color?: string;
}

export interface ProfileGame {
  readonly gameId: string;
  readonly name: string;
  /** Days, never times: a profile says when someone played, not where they are right now. */
  readonly firstPlayed: string;
  /** Only for the owner, and for friends when the owner shares activity. */
  readonly lastPlayed?: string;
  /** How many seasons of the game (for Quad, canvases) they took part in. */
  readonly seasons: number;
  readonly daysPlayed: number;
  readonly stats: readonly GameStat[];
}

/**
 * GET /api/v1/players/:handle. A profile as one player of the university sees another's. When the
 * owner limits who sees it and the viewer is not among them, `limited` is true and only the card
 * and the relation are present. Tickets, inventory and contact details are never on a profile.
 */
export interface PlayerProfile {
  readonly card: PlayerCard;
  readonly relation: Relation;
  readonly limited: boolean;
  readonly banner?: ItemArt;
  readonly university?: string;
  readonly joinedAt?: string;
  readonly bio?: string;
  readonly guild?: { readonly slug: string; readonly name: string; readonly tag?: string; readonly role: GuildRole };
  readonly friends?: number;
  readonly games?: readonly ProfileGame[];
  /** What they have unlocked: counts, points and the newest few. */
  readonly achievements?: {
    readonly unlocked: number;
    readonly total: number;
    readonly points: number;
    readonly recent: ReadonlyArray<{ readonly id: string; readonly name: string; readonly at: string }>;
  };
}

// ---- Notifications ---------------------------------------------------------------------------------

/** One line of the inbox. `data` holds public display fields only: names, counts, slugs. */
export interface NotificationEntry {
  readonly id: string;
  readonly type: string;
  readonly at: string;
  readonly read: boolean;
  readonly data: Readonly<Record<string, string | number | boolean>>;
}

/** GET /api/v1/notifications */
export interface NotificationsResponse {
  readonly items: readonly NotificationEntry[];
  readonly unread: number;
}

// ---- Guilds ----------------------------------------------------------------------------------------

/** public: anyone joins. request: an officer approves. invite: invitation only, and unlisted. */
export type GuildVisibility = 'public' | 'request' | 'invite';
export type GuildRole = 'owner' | 'officer' | 'member';

/** Emblems are built from a fixed set of shapes and colors, so one can never be offensive art. */
export const GUILD_SHAPES = ['shield', 'star', 'bolt', 'crown', 'flag', 'heart', 'trophy', 'pad', 'eye', 'banner'] as const;
export const GUILD_COLORS = [
  '#f7f4ea', '#0b0d1c', '#cc0033', '#ff4d8f', '#ff7a1a', '#ffd635', '#b6f03c', '#0fa697', '#51e9f4', '#2743ff', '#c77dff', '#8a8fb5',
] as const;
export const GUILD_PATTERNS = ['solid', 'stripes', 'checker', 'grid', 'rays', 'dots', 'waves', 'stars'] as const;

export interface GuildEmblem {
  readonly shape: (typeof GUILD_SHAPES)[number];
  readonly fg: string;
  readonly bg: string;
  /** The pattern of the guild's banner, painted in the emblem's two colors. */
  readonly pattern: (typeof GUILD_PATTERNS)[number];
  /** An emblem from the shop that the owner holds, drawn in place of the shape. */
  readonly itemId?: string;
  readonly art?: ItemArt;
}

export const DEFAULT_GUILD_EMBLEM: GuildEmblem = { shape: 'shield', fg: '#f7f4ea', bg: '#0fa697', pattern: 'stripes' };

/** What officers may do. The owner sets it and can always do everything. */
export interface GuildPermissions {
  readonly invite: boolean;
  readonly approve: boolean;
  readonly kick: boolean;
  readonly edit: boolean;
}

export const DEFAULT_GUILD_PERMISSIONS: GuildPermissions = { invite: true, approve: true, kick: false, edit: false };

/** `manage` is everything only the owner does: rename, privacy, roles, permissions, transfer, disband. */
export type GuildAction = keyof GuildPermissions | 'manage';

/** The one permission rule, used by the server to decide and by the page to hide what would fail. */
export function guildCan(role: GuildRole | null | undefined, permissions: GuildPermissions, action: GuildAction): boolean {
  if (role === 'owner') return true;
  return role === 'officer' && action !== 'manage' && permissions[action];
}

export interface GuildSummary {
  readonly slug: string;
  readonly name: string;
  readonly tag?: string;
  readonly emblem: GuildEmblem;
  readonly description?: string;
  readonly visibility: GuildVisibility;
  readonly members: number;
  readonly capacity: number;
  /** This week's score in the current game: the best scorers' points, each capped (see GuildScoring). */
  readonly weekScore: number;
}

export interface GuildMemberEntry {
  readonly card: PlayerCard;
  readonly role: GuildRole;
  readonly joinedAt: string;
  readonly weekScore: number;
}

export interface GuildLogEntry {
  readonly type: string;
  readonly at: string;
  readonly actor?: string;
  readonly target?: string;
}

export interface GuildBadge {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly earned: boolean;
}

/** GET /api/v1/guilds/:slug */
export interface GuildDetail extends GuildSummary {
  readonly status: 'active' | 'suspended' | 'disbanded';
  readonly foundedAt: string;
  readonly roster: readonly GuildMemberEntry[];
  readonly permissions: GuildPermissions;
  readonly stats: { readonly allTimeScore: number; readonly activeThisWeek: number; readonly rank: number | null };
  /** How the weekly score is counted, so the page can explain it. */
  readonly scoring: { readonly gameId: string; readonly top: number; readonly memberCap: number };
  readonly badges: readonly GuildBadge[];
  /** Results in finished events. */
  readonly trophies: ReadonlyArray<{ readonly event: string; readonly title: string; readonly rank: number; readonly at: string }>;
  readonly viewer: {
    readonly role?: GuildRole;
    /** The viewer has a pending invitation to, or a pending request to join, this guild. */
    readonly pending?: 'invite' | 'request';
    readonly inAnotherGuild: boolean;
  };
  /** Members only. */
  readonly log?: readonly GuildLogEntry[];
  /** Officers who may approve or invite. */
  readonly requests?: readonly FriendRequestEntry[];
  readonly invites?: readonly FriendRequestEntry[];
}

/** GET /api/v1/guilds */
export interface GuildsResponse {
  readonly mine?: GuildSummary & { readonly role: GuildRole };
  readonly invites: ReadonlyArray<{ readonly guild: GuildSummary; readonly from?: PlayerCard; readonly at: string }>;
  readonly guilds: readonly GuildSummary[];
  readonly createCost: number;
}

export interface CreateGuildCommand {
  readonly name: string;
  readonly tag: string;
  readonly description?: string;
  readonly visibility?: GuildVisibility;
  readonly emblem?: Partial<GuildEmblem>;
}

export interface UpdateGuildCommand {
  readonly name?: string;
  readonly tag?: string;
  readonly description?: string;
  readonly visibility?: GuildVisibility;
  readonly emblem?: Partial<GuildEmblem>;
  readonly permissions?: Partial<GuildPermissions>;
}

// ---- Reports ---------------------------------------------------------------------------------------

export type ReportTarget = 'item' | 'guild' | 'player';
export type ReportReason = 'abuse' | 'impersonation' | 'copyright' | 'spam' | 'other';

/** POST /api/v1/reports/content */
export interface ReportContentCommand {
  readonly targetType: ReportTarget;
  /** An item id, a guild slug, or a username. */
  readonly target: string;
  readonly reason: ReportReason;
  readonly note?: string;
}

/** One row of the moderation queue. `target` is what staff act on: an item id, a guild slug or a username. */
export interface StaffReport {
  readonly id: string;
  readonly targetType: ReportTarget;
  readonly target: string;
  readonly label: string;
  readonly reason: ReportReason;
  readonly note?: string;
  readonly reporter?: string;
  readonly at: string;
}

/** GET /api/v1/staff/reports */
export interface StaffReportsResponse {
  readonly reports: readonly StaffReport[];
}

// ---- Achievements ----------------------------------------------------------------------------------

/**
 * One achievement as its owner sees it. A secret one they have not unlocked carries only `id` (an
 * opaque placeholder), `group`, `secret: true` and the name "Secret".
 */
export interface AchievementEntry {
  readonly id: string;
  readonly group: string;
  readonly name: string;
  readonly secret?: true;
  readonly description?: string;
  /** Tickets paid once, when it unlocks. */
  readonly tickets?: number;
  /** What it adds to the achievement points board. */
  readonly points?: number;
  /** A collectible granted with it. `name` and `art` are present once the catalog has the item. */
  readonly item?: { readonly id: string; readonly name?: string; readonly art?: ItemArt };
  readonly unlockedAt?: string;
  /** Locked only: how far along. */
  readonly progress?: { readonly have: number; readonly need: number };
  /** How many active players of the university hold it. */
  readonly holders?: number;
}

/** GET /api/v1/achievements */
export interface AchievementsResponse {
  /** In display order. */
  readonly groups: ReadonlyArray<{ readonly id: string; readonly name: string }>;
  readonly achievements: readonly AchievementEntry[];
  readonly unlocked: number;
  readonly total: number;
  readonly points: number;
  /** Active players at the university: what `holders` is a share of. Never zero. */
  readonly players: number;
}

// ---- Scoreboards -----------------------------------------------------------------------------------

export type ScoreScope = 'university' | 'friends' | 'guild';
export type ScorePeriod = 'week' | 'season' | 'all';

/** One scoreboard. A board counts one thing in one game (or one platform-wide number), never a mix. */
export interface ScoreBoard {
  readonly id: string;
  readonly name: string;
  /** What one point is: "pixels", "points", "invites". */
  readonly unit: string;
  readonly kind: 'players' | 'guilds';
  readonly game?: { readonly id: string; readonly name: string };
  readonly periods: readonly ScorePeriod[];
  readonly scopes: readonly ScoreScope[];
  /** The university scope can be read without signing in. */
  readonly public: boolean;
}

/** GET /api/v1/scores/boards */
export interface ScoreBoardsResponse {
  readonly boards: readonly ScoreBoard[];
}

/** Ties share a rank and the next rank skips (1, 2, 2, 4). `card` on player boards, `guild` on guild boards. */
export interface ScoreRow {
  readonly rank: number;
  readonly score: number;
  readonly card?: PlayerCard;
  readonly guild?: GuildSummary;
}

/** GET /api/v1/scores */
export interface ScoresResponse {
  readonly board: ScoreBoard;
  readonly scope: ScoreScope;
  readonly period: ScorePeriod;
  readonly rows: readonly ScoreRow[];
  /** The caller's own row (their guild's on a guild board), on this page or not. Null with no score. */
  readonly you: ScoreRow | null;
  /** Pass back as `cursor` for the next page; null on the last one. */
  readonly nextCursor: string | null;
  /** How many hold a rank on this board in this scope. */
  readonly total: number;
}
