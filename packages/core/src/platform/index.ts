// @quad/core — Afterclass platform contracts (REST shapes shared by apps/api and apps/web).
// Everything here is DC2: a public handle, cosmetics and counts. An email address or a phone
// number is never a field of any type in this file. All a player is ever shown about their own
// phone is whether it is verified and a masked form with its last four numbers.
import type { ClubStanding } from '../clubs/index.js';
import type { ItemArt, ItemKind } from '../art/index.js';
import type { Prestige } from './catalogue.js';
import type { Role } from '../domain/identity.js';
import type { TenantConfig } from '../tenant/index.js';
import type { Paginated } from '../dto/index.js';
import type { PredictionRecord } from '../rps/index.js';
import type { SentinelView } from './sentinel.js';
import type { InboxLine } from './inbox.js';

/** How a player appears anywhere on the platform: name plus the cosmetics they have equipped. */
export interface PlayerCard {
  readonly handle: string;
  readonly displayName?: string;
  /** Their character: a look string (docs/CHARACTER.md §2). Every player has one, made or given. */
  readonly look: string;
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
      /** Rival pushes and the weekly campus email: on unless the player turned them off. */
      readonly mail: MailSwitches;
      readonly privacy: PrivacySettings;
      readonly tickets: number;
      readonly unread: number;
      readonly referralCode: string;
      readonly guild?: { readonly slug: string; readonly name: string; readonly tag?: string; readonly role: string };
      /** Graduation year, age answer and Instagram handle: the player's own, sent to nobody else. */
      readonly details: AccountDetails;
      /** False until they make their own character; until then `card.look` is a starting one. */
      readonly characterMade: boolean;
      /** Only while the student market is open: without it the shop shows no way there. */
      readonly market?: true;
      /** Only on a private test site: the player may wipe their own account and begin again. Absent everywhere else. */
      readonly canStartOver?: true;
    };

/** PUT /api/v1/account/character: save the character a player made. Answers with the same. */
export interface SaveCharacter {
  readonly look: string;
}

export interface UpdateAccountCommand {
  /** One of `graduationYears(now)`. */
  readonly graduationYear?: number;
  /** true: "I am 18 or older". false: "I am under 18", which also removes an Instagram handle. */
  readonly adult?: boolean;
  /** They were shown that Afterclass is 18 and over and went on (ADR-0059). Does not undo "I am under 18". */
  readonly ageLine?: true;
  /** An Instagram handle to show, or null for none. Refused unless the account counts as 18 or older. */
  readonly instagram?: string | null;
  /** The profile page's color and cut (profile-look.ts). Putting one on is refused without Afterclass+. */
  readonly look?: import('./profile-look.js').ProfileLookPatch;
  readonly handle?: string;
  readonly displayName?: string;
  readonly bio?: string;
  readonly privacy?: Partial<PrivacySettings>;
  readonly consents?: { readonly smsMarketing?: boolean; readonly releaseEmail?: boolean };
  readonly mail?: Partial<MailSwitches>;
}

/** Mail that is on by default, each with its own switch (docs/NOTIFICATIONS.md §12). */
export interface MailSwitches {
  /** The daily rival email: who passed you, what was painted over. */
  readonly rivalEmail: boolean;
  /** The same rival notice in the in-app inbox. */
  readonly rivalInbox: boolean;
  /** The weekly campus standing email. */
  readonly weeklyEmail: boolean;
  /** The one message when a membership is ending or a checkout was left, in the inbox and by email. */
  readonly offers: boolean;
}

export const MAIL_SWITCHES = ['rivalEmail', 'rivalInbox', 'weeklyEmail', 'offers'] as const;

/** The kinds of email an unsubscribe link can stop. */
export type MailKind = 'rival' | 'weekly' | 'release' | 'offer';

/** One campus in this week's standing. */
export interface CampusStanding {
  readonly slug: string;
  readonly name: string;
  readonly rank: number;
  readonly points: number;
  readonly players: number;
}

/** GET /api/v1/rivalry: this week's campus standing. `campuses` is empty unless two or more scored. */
export interface RivalryResponse {
  /** Monday 00:00 UTC. */
  readonly weekStart: string;
  /** The next Monday 00:00 UTC, when the standing resets. */
  readonly weekEnd: string;
  readonly campuses: readonly CampusStanding[];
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
  social: { label: 'Friends and crews', about: 'When someone adds you or invites you to a crew while you are away. At most one a day.' },
  release: { label: 'Weekly release', about: 'When the new game of the week opens. About one a week. This one is promotional.' },
};

/**
 * What a player is shown before turning any switch on. The version is stored with every opt-in, so
 * change the number whenever a word changes. The screen also links /terms and /privacy.
 */
export const TEXT_DISCLOSURE = {
  version: 2,
  text:
    'Afterclass Texts. Turning a switch on means you agree to get automated text messages from Afterclass at the number you verified, ' +
    'only for the kinds you turn on: game reminders, major event announcements, friend and crew invitations, and weekly release ' +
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
  /** A campus ambassador this term (docs/AMBASSADORS.md): the term's name, while it lasts. */
  readonly ambassador?: { readonly term: string };
  /** An Afterclass+ subscriber right now (docs/PAYMENTS.md): a badge, while it lasts. */
  readonly plus?: true;
  /**
   * The prestige rank for tickets spent (docs/ECONOMY.md §9), once one is reached. Others see the rank;
   * the owner also sees what they spent and the next rank.
   */
  readonly prestige?: { readonly rank: string; readonly level: number } | Prestige;
  readonly games?: readonly ProfileGame[];
  /** What they have unlocked: counts, points and the newest few. */
  readonly achievements?: {
    readonly unlocked: number;
    readonly total: number;
    readonly points: number;
    readonly recent: ReadonlyArray<{ readonly id: string; readonly name: string; readonly at: string }>;
  };
  /** RPS prediction accuracy (docs/RPS.md §7). On your own profile only; points have no value (ADR-0027). */
  readonly predictions?: PredictionRecord;
  /**
   * Their Instagram handle, without the @ (docs/PROFILES.md "Details"). Only when they chose to
   * show one and said they are 18 or older. Every reader of a profile is a signed-in campus account.
   */
  readonly instagram?: string;
  /** The color and cut the owner picked for this page, while they subscribe to Afterclass+ (profile-look.ts). */
  readonly look?: import('./profile-look.js').ProfileLook;
}

// ---- Notifications ---------------------------------------------------------------------------------

/** One line of the inbox. `data` holds public display fields only: names, counts, slugs. */
export interface NotificationEntry {
  readonly id: string;
  readonly type: string;
  readonly at: string;
  readonly read: boolean;
  readonly data: Readonly<Record<string, string | number | boolean>>;
  /** How it reads, worded by the server (inbox.ts). */
  readonly line: InboxLine;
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

// ---- Guild progression (docs/LEADERBOARDS.md §Guild progression) -----------------------------------

/** Experience a guild needs to reach level `n`: 0, 500, 1500, 3000, 5000, ... (500 × n(n−1)/2). */
export const guildLevelXp = (n: number): number => (500 * n * (n - 1)) / 2;

/** The level a guild's experience (the sum of its stored weekly scores) has reached. Level 1 at 0. */
export function guildLevel(xp: number): number {
  let n = 1;
  while (guildLevelXp(n + 1) <= xp) n++;
  return n;
}

/** Extra emblem colors a guild unlocks by level. Cosmetic only: nothing else reads them. */
export const GUILD_UNLOCK_COLORS: ReadonlyArray<{ readonly color: string; readonly name: string; readonly level: number }> = [
  { color: '#b0703c', name: 'Bronze', level: 3 },
  { color: '#c3cad6', name: 'Silver', level: 3 },
  { color: '#c9a227', name: 'Brass', level: 5 },
  { color: '#5b2a86', name: 'Royal', level: 5 },
];

/** The level an emblem color needs (1 for the stock colors). */
export const guildColorLevel = (color: string): number => GUILD_UNLOCK_COLORS.find((u) => u.color === color)?.level ?? 1;

/** Members who must score in a week for the weekly challenge: `members`, but never more than the guild can field. */
export const guildChallengeTarget = (members: number, roster: number, top: number): number => Math.max(1, Math.min(members, roster, top));

/**
 * Weeks in a row, ending with the last closed week, in which the guild met its challenge. `weeks` are
 * the guild's stored weeks (any order); a week with no stored row breaks the run like a missed one.
 */
export function guildStreak(weeks: ReadonlyArray<{ readonly weekStart: string; readonly challengeMet: boolean }>, lastClosed: Date): number {
  const met = new Set(weeks.filter((w) => w.challengeMet).map((w) => w.weekStart.slice(0, 10)));
  let n = 0;
  while (met.has(new Date(lastClosed.getTime() - n * 7 * 86_400_000).toISOString().slice(0, 10))) n++;
  return n;
}

export interface GuildWeek {
  /** Monday 00:00 UTC that began the week. */
  readonly weekStart: string;
  readonly score: number;
  /** Among the university's guilds that scored that week; ties share a rank. */
  readonly rank: number;
  readonly challengeMet: boolean;
}

export interface GuildProgression {
  readonly xp: number;
  readonly level: number;
  /** Experience the next level needs (total, not remaining). */
  readonly nextLevelXp: number;
  /** Weeks in a row the challenge was met, up to the last closed week. */
  readonly streak: number;
  /** This week, live: distinct members who have scored against the target. */
  readonly challenge: { readonly target: number; readonly members: number; readonly met: boolean };
  /** The last 12 stored weeks, newest first. */
  readonly weeks: readonly GuildWeek[];
  /** Stored weeks finished in the top three. */
  readonly podiums: number;
}

export type GuildTrophy =
  | { readonly kind: 'event'; readonly event: string; readonly title: string; readonly rank: number; readonly at: string }
  | { readonly kind: 'week'; readonly rank: number; readonly at: string };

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
  /** Podium finishes: in finished events (`event`), and in closed weeks of the guild board (`week`, `at` is the week's start). */
  readonly trophies: readonly GuildTrophy[];
  readonly progression: GuildProgression;
  /** Whether staff checked it is a real club or house, and what it has on (docs/CLUBS.md). Absent while that is switched off. */
  readonly club?: ClubStanding;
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
  /** How every crew's weekly score is counted: its best `top` members, each for at most `memberCap` points. */
  readonly scoring: { readonly top: number; readonly memberCap: number };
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

export type ReportTarget = 'item' | 'guild' | 'player' | 'club_event';
/** `name`: the player's username or the guild's name itself, as opposed to what they did (U-01 counts only these). */
export type ReportReason = 'name' | 'abuse' | 'impersonation' | 'copyright' | 'spam' | 'other';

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
  /** The reported thing itself, so staff judge what they can see. Exactly one is present when it still exists. */
  readonly card?: PlayerCard;
  /** `status` is absent on a second look: it would say how staff decided. */
  readonly guild?: { readonly name: string; readonly tag?: string; readonly description?: string; readonly status?: string };
  readonly item?: { readonly kind: ItemKind; readonly name: string; readonly description?: string; readonly art: ItemArt; readonly status?: string; readonly source: string; readonly creator?: string };
  readonly event?: { readonly title: string; readonly place: string; readonly startsAt: string; readonly club: string; readonly status?: string };
  /**
   * Sentinel on this report, with its policy version (docs/SENTINEL.md §4). On every report of the open and
   * closed lists; a closed report shows the version only. Absent on a second look.
   */
  readonly sentinel?: SentinelView;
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

/** The unit of a board whose scores are hundredths of a grade point (docs/EYES_DOWN.md §4). */
export const GPA_UNIT = 'GPA';
/** 317 as "3.17". */
export const gpaText = (score: number): string => `${Math.trunc(score / 100)}.${String(Math.trunc(score) % 100).padStart(2, '0')}`;
/** A score as a player reads it: "1,240", or "3.17" on a board counted in GPA. */
export const scoreText = (unit: string, score: number): string => (unit === GPA_UNIT ? gpaText(score) : score.toLocaleString('en-US'));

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

// ---- Invites ---------------------------------------------------------------------------------------

/** One stop on the lifetime track: what it pays, and whether the player has reached it. */
export interface InviteMilestone {
  readonly count: number;
  readonly tickets: number;
  /** Present once the item is in the catalog. */
  readonly item?: { readonly id: string; readonly name: string; readonly kind: string; readonly art: ItemArt };
  readonly reached: boolean;
}

/** `waiting` until the invited player plays, which is the moment an invite counts. */
export type InviteState = 'waiting' | 'played';

/** A player someone brought in. Only their public card: never how to reach them. */
export interface InvitedFriend {
  readonly card: PlayerCard;
  /** The day they followed the link. */
  readonly since: string;
  /** Set when they made their account through the link: counts toward the lifetime track. */
  readonly lifetime?: InviteState;
  /** Set when they followed the link to the current game this season: counts toward its reward. */
  readonly season?: InviteState;
}

/** GET /api/v1/invites */
export interface InvitesResponse {
  /** Built by the server on the platform's own host. `game` is absent when no game runs invites. */
  readonly links: { readonly platform: string; readonly game?: string };
  readonly lifetime: {
    readonly qualified: number;
    readonly waiting: number;
    /** Tickets to the inviter, and to the friend, each time an invite counts. */
    readonly perFriend: number;
    readonly welcome: number;
  };
  readonly milestones: readonly InviteMilestone[];
  /** "Invite three friends. Unlock a reward." for the current game. It starts over every season. */
  readonly game?: {
    readonly gameId: string;
    readonly name: string;
    /** False between seasons: a link followed then cannot count toward anything yet. */
    readonly open: boolean;
    readonly have: number;
    readonly waiting: number;
    readonly goal: number;
    readonly unlocked: boolean;
    readonly reward: { readonly tickets: number; readonly label: string };
  };
  readonly friends: readonly InvitedFriend[];
}

// ---- First run and tutorials -----------------------------------------------------------------------

/** GET /api/v1/account/onboarding */
export interface OnboardingResponse {
  /** Tickets for finishing first run (paid once). */
  readonly reward: number;
  /** The graduation years on offer, soonest first. */
  readonly years: readonly number[];
}

/** POST /api/v1/account/onboarding/complete */
export interface CompleteOnboardingResponse {
  readonly onboarded: true;
  /** Tickets paid by this call: the reward the first time, 0 after. */
  readonly granted: number;
  /** Where to go now: a validated same-site path or trusted absolute URL. */
  readonly next: string;
}

/** GET /api/v1/tutorials/:gameId */
export interface TutorialResponse {
  readonly gameId: string;
  /** The game's current tutorial. A new version can be completed, and paid, again. */
  readonly version: number;
  readonly completed: boolean;
}

/** POST /api/v1/tutorials/:gameId/complete */
export interface CompleteTutorialResponse extends TutorialResponse {
  readonly granted: number;
}

// ---- Tickets, the shop and the locker --------------------------------------------------------------
// Tickets are earned by playing and spent on cosmetics. They have no cash value and no type here
// describes a payment: there is none (ADR-0011).

/** One way to earn tickets, with what the server pays for it right now. */
export interface EarnWay {
  readonly id: string;
  readonly label: string;
  readonly tickets: number;
}

/** GET /api/v1/wallet. Private to its owner. */
export interface WalletResponse {
  readonly balance: number;
  readonly lifetimeEarned: number;
  /** Earned from playing since midnight UTC, the most one day pays that way, and when the day turns over. */
  readonly today: { readonly earned: number; readonly cap: number; readonly resetsAt: string };
  readonly earn: readonly EarnWay[];
}

/** One line of a ticket ledger. `balance` is the balance right after it. */
export interface LedgerLine {
  readonly id: string;
  readonly amount: number;
  readonly balance: number;
  /** What it was: 'quad.place', 'shop.purchase', 'shop.refund', 'adjustment'... */
  readonly kind: string;
  readonly memo?: string;
  readonly at: string;
}

/** GET /api/v1/wallet/history?before=&limit= . Newest first; `page.nextCursor` is the next `before`. */
export type WalletHistoryResponse = Paginated<LedgerLine>;

export const SHOP_SHELVES = ['featured', 'new', 'limited', 'community', 'game', 'profile', 'guild', 'collectibles'] as const;
export type ShopShelf = (typeof SHOP_SHELVES)[number];

export interface ShopItem {
  readonly id: string;
  readonly kind: ItemKind;
  readonly name: string;
  readonly description?: string;
  readonly rarity: string;
  /** Tickets. 0 is free. null is earned, not sold: it can never be bought. */
  readonly price: number | null;
  readonly art: ItemArt;
  /** The game a game cosmetic belongs to. */
  readonly gameId?: string;
  /** A community item: the username of the player who made it. */
  readonly creator?: string;
  /** Present only for a signed-in player. */
  readonly owned?: boolean;
  /** A limited item: how many are left to buy. */
  readonly left?: number;
  /** A seasonal item: when it leaves the shop. */
  readonly until?: string;
  /** An earned-only item: how it is earned, when the server knows. */
  readonly earnedBy?: string;
  /** The slot it is worn in once owned. Absent for what is kept or flown by a guild, never worn. */
  readonly slot?: string;
  readonly shelves: readonly ShopShelf[];
}

/** GET /api/v1/shop */
export interface ShopResponse {
  readonly items: readonly ShopItem[];
}

/** POST /api/v1/shop/:itemId/buy, with an `Idempotency-Key` header. There is no price field. */
export interface BuyItemCommand {
  /** The price the player was shown. If it has changed, the purchase is refused with the new one. */
  readonly expectedPrice?: number;
}

export interface BuyItemResponse {
  readonly itemId: string;
  readonly price: number;
  readonly balance: number;
}

/** Why a purchase was refused with 409: `error.details.reason`. */
export type BuyRefusal = 'owned' | 'sold_out' | 'price_changed' | 'insufficient' | 'earned_only' | 'refunded' | 'checkout_open';

export interface LockerItem {
  readonly id: string;
  readonly kind: ItemKind;
  readonly name: string;
  readonly description?: string;
  readonly rarity: string;
  readonly art: ItemArt;
  readonly gameId?: string;
  /** How it was obtained: 'purchase', 'reward', 'grant' or 'creator'. */
  readonly source: string;
  readonly at: string;
  /** The slot it can be worn in. Absent for what is kept or flown by a guild, never worn. */
  readonly slot?: string;
  /** The slot it is worn in right now. */
  readonly equipped?: string;
}

/** GET /api/v1/locker, and the answer to every change of what is worn. Private to its owner. */
export interface LockerResponse {
  /** The player as everyone else sees them right now. */
  readonly card: PlayerCard;
  readonly banner?: ItemArt;
  /** Everything owned, by kind, newest first. */
  readonly items: Readonly<Record<ItemKind, readonly LockerItem[]>>;
  /** Slot to the id of the item worn in it. */
  readonly equipped: Readonly<Record<string, string>>;
}

/** PUT /api/v1/locker/equipped/:slot */
export interface EquipItemCommand {
  readonly itemId: string;
}

/** POST /api/v1/staff/tickets (admin), with an `Idempotency-Key` header. The player sees `reason`. */
export interface AdjustTicketsCommand {
  readonly handle: string;
  /** Tickets to add (positive) or take (negative). */
  readonly delta: number;
  readonly reason: string;
}

export interface AdjustTicketsResponse {
  readonly handle: string;
  readonly delta: number;
  readonly balance: number;
}

/** POST /api/v1/staff/refunds (admin). The player sees `reason`. */
export interface RefundItemCommand {
  readonly handle: string;
  readonly itemId: string;
  readonly reason: string;
}

export interface RefundItemResponse {
  readonly handle: string;
  readonly itemId: string;
  readonly refunded: number;
  readonly balance: number;
}

export interface StaffLedgerLine extends LedgerLine {
  /** The staff member behind an adjustment or a refund. */
  readonly by?: string;
  /** On a purchase line: the item it bought, which is what a refund names. */
  readonly itemId?: string;
}

/** GET /api/v1/staff/ledger?handle=&before=&limit= (admin) */
export interface StaffLedgerResponse extends Paginated<StaffLedgerLine> {
  readonly handle: string;
  readonly balance: number;
  readonly lifetimeEarned: number;
}

// ---- Events ----------------------------------------------------------------------------------------
// Competitive events are free: prizes are tickets and catalog items. No type here carries money.

export type EventFormat = 'leaderboard' | 'bracket';
export type EventEntryKind = 'solo' | 'guild';

/**
 * Where an event stands. Always worked out by the server from the stored times and status:
 * `upcoming` (published, registration not open yet), `registration`, `closed` (registration over,
 * not started), `live`, `ended` (over, results not final yet), `completed` (results final).
 */
export type EventState = 'draft' | 'upcoming' | 'registration' | 'closed' | 'live' | 'ended' | 'completed' | 'cancelled';
export type EventEntryStatus = 'registered' | 'withdrawn' | 'forfeit' | 'disqualified';

/** Who may enter, checked by the server when they try. */
export interface EventEligibility {
  /** The account must be at least this many days old. */
  readonly minAccountAgeDays?: number;
  /** The player must already have played the event's game. */
  readonly mustHavePlayed?: boolean;
}

/** What one finishing place wins. Everyone who shares the place gets it. */
export interface EventPrize {
  readonly rank: number;
  readonly tickets: number;
  readonly item?: { readonly id: string; readonly name: string; readonly kind: ItemKind; readonly art: ItemArt };
}

export interface EventSummary {
  readonly slug: string;
  readonly title: string;
  readonly description: string;
  readonly format: EventFormat;
  readonly entryKind: EventEntryKind;
  readonly state: EventState;
  /** Staff marked it major: players who turned on event texts may get one before it starts. */
  readonly major: boolean;
  /** Entering takes an access code from staff. */
  readonly inviteOnly: boolean;
  readonly game?: { readonly id: string; readonly name: string };
  readonly registrationOpensAt: string;
  readonly registrationClosesAt: string;
  readonly startsAt: string;
  readonly endsAt: string;
  readonly capacity?: number;
  /** Entries that stand right now. */
  readonly entries: number;
  readonly prizes: readonly EventPrize[];
  /** The viewer (or, in a guild event, their guild) is entered. */
  readonly entered: boolean;
}

/** GET /api/v1/events */
export interface EventsResponse {
  readonly upcoming: readonly EventSummary[];
  readonly live: readonly EventSummary[];
  readonly past: readonly EventSummary[];
}

/** One entry: a player, or a guild in a guild event. `id` names it in a bracket. */
export interface EventEntrant {
  readonly id: string;
  readonly card?: PlayerCard;
  readonly guild?: { readonly slug: string; readonly name: string; readonly tag?: string };
  readonly status: EventEntryStatus;
  readonly seed?: number;
  /** Live while the event runs, frozen once results are final. */
  readonly score?: number;
  readonly rank?: number;
  /** Staff's reason for a forfeit or disqualification. Sent to staff and to the entrant only. */
  readonly note?: string;
}

/** One bracket match. `a`, `b` and `winner` are entry ids; an empty side in round 1 is a bye. */
export interface EventMatch {
  readonly round: number;
  readonly slot: number;
  readonly a?: string;
  readonly b?: string;
  readonly winner?: string;
  readonly scoreA?: number;
  readonly scoreB?: number;
  /** pending: waiting for players. ready: can be played and reported. decided: over. */
  readonly status: 'pending' | 'ready' | 'decided';
}

/** Why the viewer cannot enter right now, in the order the server checks. */
export type EventEntryRefusal =
  | 'not_open' | 'entered' | 'no_guild' | 'not_officer' | 'too_new' | 'not_played' | 'full'
  // Invite-only events: no code given yet, or the code given does not open it.
  | 'code_required' | 'code_invalid' | 'code_expired' | 'code_used_up';

/** POST /api/v1/events/:slug/enter. `code` only for an invite-only event; dashes and case are ignored. */
export interface EnterEventCommand {
  readonly code?: string;
}

/** GET /api/v1/events/:slug */
export interface EventDetail extends EventSummary {
  /** The server's clock, so a countdown never trusts the device's. */
  readonly now: string;
  readonly eligibility: EventEligibility;
  /** A leaderboard event: the UTC days whose plays count, first and last. */
  readonly window?: { readonly from: string; readonly to: string };
  /** A guild leaderboard event: how a guild's score is counted. */
  readonly guildScoring?: { readonly top: number; readonly memberCap: number };
  /** What one point is ("pixels"), for a leaderboard event. */
  readonly unit?: string;
  /** Ranked entries first, by rank; then the rest by name. */
  readonly entrants: readonly EventEntrant[];
  /** A bracket event, once it is drawn. */
  readonly bracket?: { readonly rounds: number; readonly matches: readonly EventMatch[] };
  readonly finalizedAt?: string;
  readonly viewer: {
    readonly entryId?: string;
    readonly status?: EventEntryStatus;
    readonly canEnter: boolean;
    readonly refusal?: EventEntryRefusal;
    readonly canWithdraw: boolean;
    /** In a guild event: the guild the viewer would enter. */
    readonly guild?: { readonly slug: string; readonly name: string; readonly role: GuildRole };
  };
}

/** One line of an event's prize table as staff write it. */
export interface EventPrizeInput {
  readonly rank: number;
  readonly tickets: number;
  readonly itemId?: string;
}

/**
 * POST /api/v1/staff/events and PATCH /api/v1/staff/events/:slug (a draft only). `entryFeeCents`
 * and `cashPrizeCents` exist so that a request carrying either is refused out loud: both must be 0.
 */
export interface StaffEventCommand {
  readonly title: string;
  readonly description: string;
  readonly format: EventFormat;
  readonly entryKind: EventEntryKind;
  readonly gameId?: string | null;
  readonly registrationOpensAt: string;
  readonly registrationClosesAt: string;
  readonly startsAt: string;
  readonly endsAt: string;
  readonly capacity?: number | null;
  readonly eligibility?: EventEligibility;
  readonly prizes: readonly EventPrizeInput[];
  readonly major?: boolean;
  readonly inviteOnly?: boolean;
  readonly entryFeeCents?: number;
  readonly cashPrizeCents?: number;
}

/** GET /api/v1/staff/events: every event of the university, drafts included, newest first. */
export interface StaffEventsResponse {
  /** Always false: paid entry and cash prizes are disabled and no request can turn them on. */
  readonly paidEventsEnabled: boolean;
  readonly events: readonly EventSummary[];
  readonly games: ReadonlyArray<{ readonly id: string; readonly name: string }>;
}

/** One access code of an invite-only event, as staff see it. The code itself is shown once, when made. */
export interface StaffEventCode {
  readonly id: string;
  readonly maxUses: number;
  readonly uses: number;
  readonly expiresAt: string;
  readonly revokedAt?: string;
  readonly createdAt: string;
}

/** GET /api/v1/staff/events/:slug/codes */
export interface StaffEventCodesResponse {
  readonly codes: readonly StaffEventCode[];
}

/** POST /api/v1/staff/events/:slug/codes */
export interface StaffEventCodeCommand {
  /** 1 for one person, more to hand one code to a group. */
  readonly maxUses: number;
  readonly expiresAt: string;
}

/** The answer to making a code: the only time the code itself is sent anywhere. */
export interface StaffEventCodeCreated extends StaffEventCode {
  readonly code: string;
}

// ---- Workshop --------------------------------------------------------------------------------------
// Players draw cosmetics as pixel data (see `art`). Nothing is uploaded: there is no file, URL or
// markup anywhere in a submission.

/** pending: waiting for review. active: on the Community shelf. retired: off the shelf, still owned. removed: taken down everywhere. */
export type WorkshopStatus = 'pending' | 'active' | 'rejected' | 'retired' | 'removed';

/** POST /api/v1/workshop */
export interface SubmitWorkshopItemCommand {
  readonly kind: ItemKind;
  readonly name: string;
  readonly description?: string;
  /** Tickets, within the limits `WorkshopResponse.limits` states. */
  readonly price: number;
  readonly art: { readonly type: 'pixels'; readonly palette: readonly string[]; readonly rows: readonly string[] };
}

export interface WorkshopSubmission {
  readonly id: string;
  readonly kind: ItemKind;
  readonly name: string;
  readonly description?: string;
  readonly price: number;
  readonly art: ItemArt;
  readonly status: WorkshopStatus;
  /** What staff said when they rejected or removed it. */
  readonly note?: string;
  readonly submittedAt: string;
  readonly reviewedAt?: string;
  /** Sales that paid the creator, and what they paid in all. Both read from the ticket ledger. */
  readonly sold: number;
  readonly earned: number;
}

/** GET /api/v1/workshop: the limits, and the caller's own submissions, newest first. */
export interface WorkshopResponse {
  readonly limits: { readonly minPrice: number; readonly maxPrice: number; readonly maxPending: number; readonly shareBps: number };
  readonly pending: number;
  readonly items: readonly WorkshopSubmission[];
}

export interface StaffWorkshopItem extends WorkshopSubmission {
  readonly creator?: string;
  /** Open reports about it. */
  readonly reports: number;
  /** Players who own a copy. */
  readonly owners: number;
}

/** GET /api/v1/staff/workshop?status= */
export interface StaffWorkshopResponse {
  readonly items: readonly StaffWorkshopItem[];
}

// ---- Staff desk ------------------------------------------------------------------------------------

/** A player currently removed from one scoreboard, or from all of them ("*"). */
export interface StaffExclusion {
  readonly handle: string;
  readonly board: string;
  readonly reason: string;
  readonly by?: string;
  readonly at: string;
}

/** GET /api/v1/staff/scores/exclusions?before=&limit= . Newest first; `nextCursor` is the next `before`. */
export interface StaffExclusionsResponse {
  readonly exclusions: readonly StaffExclusion[];
  readonly nextCursor: string | null;
}

/** One line of the staff record: who did what to what, and why when a reason was given. */
export interface StaffActivityEntry {
  readonly id: string;
  /** `thing.verb`: "event.publish", "workshop.approve". */
  readonly action: string;
  readonly targetType: string;
  /** A name fit to read: a title, an item name, a username. */
  readonly target: string;
  readonly by?: string;
  readonly reason?: string;
  readonly at: string;
}

/** GET /api/v1/staff/activity?before=&limit= . Newest first; `nextCursor` is the next `before`. */
export interface StaffActivityResponse {
  readonly entries: readonly StaffActivityEntry[];
  readonly nextCursor: string | null;
}

export * from './details.js';
export * from './handles.js';
export * from './profile-look.js';
import type { AccountDetails } from './details.js';
export * from './bar.js';
export * from './growth.js';
export * from './growth-report.js';
export * from './surfaces.js';
export * from './sittings.js';
export * from './money.js';
export * from './activity.js';
export * from './inbox.js';
export * from './live.js';
export * from './arcade.js';
export * from './liveops.js';
export * from './streaks.js';
export * from './ambassadors.js';
export * from './plus.js';
export * from './catalogue.js';
export * from './sponsors.js';
export * from './shop-deal.js';
export * from './registers.js';
export * from './market.js';
export * from './money-gates.js';
export * from './pairing.js';
export * from './decisions.js';
export * from './pulse.js';
export * from './offers.js';
export * from './brain.js';
export * from './judge.js';
export * from './leaks.js';
export * from './board.js';
export * from './winback.js';
export * from './proof.js';
export * from './floor.js';
export * from './hooks.js';
export * from './bracket.js';
export * from './sentinel.js';
