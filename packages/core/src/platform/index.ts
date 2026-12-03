// @quad/core — Afterclass platform contracts (REST shapes shared by apps/api and apps/web).
// Everything here is DC2: a public handle, cosmetics and counts. An email address or a phone
// number is never a field of any type in this file.
import type { ItemArt } from '../art/index.js';
import type { Role } from '../domain/identity.js';
import type { TenantConfig } from '../tenant/index.js';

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

// ---- Schools ("Add your school") -------------------------------------------------------------------

/**
 * Where a school stands, as anyone may see it. `live`: its students can play now. `approved`: staff
 * decided to open it (there is still no date). `requested`: at least one student confirmed a
 * university address. `unrequested`: a listed school nobody has asked for yet.
 */
export type SchoolStatus = 'live' | 'approved' | 'requested' | 'unrequested';

export interface SchoolView {
  readonly slug: string;
  readonly name: string;
  readonly status: SchoolStatus;
  /** Students who confirmed a university address. An unconfirmed request is never in this number. */
  readonly count: number;
  /** How many confirmed students it takes before staff review the school. It is not a launch promise. */
  readonly threshold: number;
  /** Email domains a student of this school registers with. */
  readonly domains: readonly string[];
  /** On the Afterclass list or confirmed by staff. False for a school students typed in themselves. */
  readonly recognized: boolean;
  /** For a live school: the host its students play on, when one is configured. */
  readonly playHost?: string;
}

/** GET /api/v1/schools?q= */
export interface SchoolsResponse {
  readonly schools: readonly SchoolView[];
}

/** GET /api/v1/schools/:slug and POST /api/v1/schools/interest/confirm */
export interface SchoolResponse {
  readonly school: SchoolView;
}

export type StaffSchoolStatus = 'requested' | 'eligible' | 'approved' | 'rejected';

/** What a person copies into the tenant registry to open an approved school. Nothing applies it. */
export interface LaunchSheet {
  /** The entry for TENANTS in packages/config/src/tenants.ts. */
  readonly tenant: TenantConfig;
  /** The entry to append to QUAD_TENANT_HOSTS, with a suggested host. */
  readonly tenantHosts: string;
  /** Game ids planned for this campus. */
  readonly games: readonly string[];
}

/** One row of the staff table. Counts only: no address is ever part of it. */
export interface StaffSchool {
  readonly slug: string;
  readonly name: string;
  readonly status: StaffSchoolStatus;
  /** A tenant with this slug exists: students there can play. */
  readonly live: boolean;
  /** On the Afterclass list (packages/config). */
  readonly listed: boolean;
  /** Staff confirmed the school is real and that the domains are its own. */
  readonly verified: boolean;
  readonly domains: readonly string[];
  readonly count: number;
  readonly unconfirmed: number;
  /** Confirmed students waiting for the launch notice. */
  readonly notify: number;
  readonly threshold: number;
  readonly thresholdOverride?: number;
  readonly launchGames: readonly string[];
  /** Slug of the school this one was merged into. */
  readonly mergedInto?: string;
  /** Other schools with the same name or a shared email domain. */
  readonly duplicates: readonly string[];
  readonly launchNotifiedAt?: string;
  readonly createdAt: string;
  /** Present once the school is approved. */
  readonly launchSheet?: LaunchSheet;
}

/** GET /api/v1/staff/schools */
export interface StaffSchoolsResponse {
  readonly schools: readonly StaffSchool[];
  /** The configured review threshold, used where a school has no override. */
  readonly threshold: number;
  readonly games: ReadonlyArray<{ readonly id: string; readonly name: string }>;
}

/** PATCH /api/v1/staff/schools/:slug */
export interface UpdateSchoolCommand {
  readonly name?: string;
  readonly slug?: string;
  readonly domains?: readonly string[];
  readonly verified?: boolean;
  readonly status?: StaffSchoolStatus;
  /** null clears the override. */
  readonly threshold?: number | null;
  readonly launchGames?: readonly string[];
}
