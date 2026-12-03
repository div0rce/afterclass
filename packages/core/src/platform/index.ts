// @quad/core — Afterclass platform contracts (REST shapes shared by apps/api and apps/web).
// Everything here is DC2: a public handle, cosmetics and counts. An email address or a phone
// number is never a field of any type in this file. All a player is ever shown about their own
// phone is whether it is verified and a masked form with its last four numbers.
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

// ---- Texts (SMS) -----------------------------------------------------------------------------------

/** The four kinds of text a player can turn on. Each is its own switch and every one starts off. */
export const TEXT_CATEGORIES = ['game', 'event', 'social', 'release'] as const;
export type TextCategory = (typeof TEXT_CATEGORIES)[number];
export type TextSwitches = Readonly<Record<TextCategory, boolean>>;

/** What each switch means and how often it can text. Shown beside the switch, so it is part of what was agreed to. */
export const TEXT_CATEGORY_INFO: Readonly<Record<TextCategory, { readonly label: string; readonly about: string }>> = {
  game: { label: 'Game reminders', about: 'When your Quad battery is full or a reward unlocks. At most one a day.' },
  event: { label: 'Major events', about: 'When a big event is about to start. At most one a day.' },
  social: { label: 'Friends and guilds', about: 'When someone adds you or invites you to a guild while you are away. At most one a day.' },
  release: { label: 'Weekly release', about: 'When the new game of the week opens. About one a week. This one is promotional.' },
};

/**
 * What a player is shown before turning any switch on. The version is stored with every opt-in, so
 * change the number whenever a word changes. The screen also links /terms and /privacy.
 */
export const TEXT_DISCLOSURE = {
  version: 1,
  text:
    'Afterclass Texts. Turning a switch on means you agree to get automated text messages from Afterclass at the number you verified, ' +
    'only for the kinds you turn on: game reminders, major event announcements, friend and guild invitations, and weekly release ' +
    'announcements (promotional). Texts are optional and never needed to play. Message frequency varies. Msg & data rates may apply. ' +
    'Reply STOP to cancel, HELP for help.',
} as const;

/** GET and PUT /api/v1/notifications/preferences, and the answer of the three /api/v1/account/phone calls. */
export interface NotificationPreferencesResponse {
  /** False when the server has no text provider: the form is not offered. */
  readonly available: boolean;
  readonly phone: {
    readonly verified: boolean;
    /** Like "•••• 0123". */
    readonly masked?: string;
    /** A code was sent and has not expired. */
    readonly pending?: { readonly masked: string; readonly expiresAt: string };
  };
  /** The phone replied STOP: nothing can be turned on until it sends START. */
  readonly stopped: boolean;
  readonly texts: TextSwitches;
  /** Tickets granted by the call that verified the number (present on that answer only). */
  readonly rewarded?: number;
}

/** PUT /api/v1/notifications/preferences. Turning a switch on needs `consent: true` and the disclosure version shown. */
export interface UpdateNotificationPreferencesCommand {
  readonly texts: Partial<TextSwitches>;
  readonly consent?: boolean;
  readonly disclosure?: number;
}

/** One side of the with-and-without comparison: texts old enough to judge, and how many of those players played within a day. */
export interface TextEffectGroup {
  readonly texts: number;
  readonly played: number;
  readonly rate: number | null;
}

/** GET /api/v1/staff/texts/stats — one row per kind of text. Counts only; no phone number is involved. */
export interface TextKindStats {
  readonly kind: string;
  readonly requested: number;
  readonly queued: number;
  readonly sent: number;
  readonly delivered: number;
  readonly failed: number;
  readonly expired: number;
  readonly suppressed: Readonly<Record<string, number>>;
  readonly clicks: number;
  readonly clickRate: number | null;
  /** Players who replied STOP within a day of one of these texts. */
  readonly stops: number;
  readonly costUsd: number;
  readonly effect: {
    /** Always true: this compares two small groups; it does not prove a text caused anything. */
    readonly estimate: true;
    readonly sent: TextEffectGroup;
    readonly holdout: TextEffectGroup;
    /** sent.rate minus holdout.rate: null until both sides have at least 30 judged texts. */
    readonly difference: number | null;
    /** Cost of one sent text divided by the difference: null unless the difference is positive. */
    readonly costPerReturnUsd: number | null;
  };
}

export interface StaffTextStatsResponse {
  readonly days: number;
  readonly holdoutPercent: number;
  readonly budget: { readonly dailyUsd: number; readonly monthlyUsd: number; readonly spentTodayUsd: number; readonly spentMonthUsd: number };
  readonly kinds: readonly TextKindStats[];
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
