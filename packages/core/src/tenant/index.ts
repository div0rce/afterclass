// @quad/core — tenant config contract (T4 skeleton). Tenant-neutral; NO tenant literal here.
// The tenant registry (Rutgers = tenant #1) lives in @quad/config, never in platform code.
import type { TenantId } from '../domain/ids.js';
import type { HallConfig } from '../blackout/index.js';

export type TenantStatus = 'pending' | 'active' | 'suspended' | 'archived';

export type AuthProviderKind = 'email-verification' | 'sso';

export interface AuthProviderConfig {
  readonly type: AuthProviderKind;
  /** SSO/IdP identifier when type === 'sso'. */
  readonly idp?: string;
}

export type TermCadence = 'semester' | 'quarter' | 'trimester';

export interface FeatureFlags {
  readonly readOnlyViewing?: boolean;
  readonly archiveVisibility?: 'public' | 'members';
}

export interface ThemeTokens {
  readonly primary?: string;
  readonly logo?: string;
}

/** Per-tenant configuration shape consumed from @quad/config (no tenant hardcoded in platform code). */
/** A campus on the map, in degrees, and the id of the US National Weather Service station that reports for it. */
export interface CampusPlace {
  readonly lat: number;
  readonly lon: number;
  readonly station?: string;
}

export interface TenantConfig {
  readonly id: TenantId;
  readonly slug: string;
  readonly publicTitle: string;
  readonly hosts: readonly string[];
  readonly domains: readonly string[];
  readonly authProvider: AuthProviderConfig;
  readonly theme: ThemeTokens;
  readonly palette: string;
  readonly featureFlags: FeatureFlags;
  readonly termCadence: TermCadence;
  readonly status: TenantStatus;
  /** Ids of the platform's games this campus plays. Absent: every enabled game. */
  readonly games?: readonly string[];
  /** IANA zone of the campus, for anything that must respect local time (texts are held overnight). */
  readonly timeZone?: string;
  /** Where the campus is, for its real sunrise and sunset, and the public weather station nearest to it (docs/ROOM.md §2b). Absent: the sky over 40 degrees north on the zero meridian, always clear. */
  readonly place?: CampusPlace;
  /** The campus launch: its dates, player targets and chalk addresses (docs/LAUNCH_PLAN.md). Absent: no launch is tracked. */
  readonly launch?: LaunchConfig;
  /** The campus buses, for the ride drawn on the way to a player's room. Absent: no bus is drawn. */
  readonly transit?: TransitConfig;
  /** What people there call things. A game reads a name from here and never writes one down. Absent: the game uses plain words ("the bus"). */
  readonly words?: CampusWords;
}

/** A campus's own names for the things every campus has. */
export interface CampusWords {
  /** The buses, as their signs read: six characters at most. */
  readonly buses: readonly string[];
  readonly diningHalls: readonly string[];
  /** What the last bus of the night is called. */
  readonly lastBus: string;
  /** What students call being sent the wrong way by the place itself. It names the bus game there (docs/WRONG_STOP.md). */
  readonly wrongStop?: string;
}

/** The route that reaches one part of campus soonest, as its sign reads. */
export interface TransitHome {
  /** The part of campus, named as its chalk zone is. */
  readonly zone: string;
  readonly weekday: string;
  readonly weekend: string;
}

/** What the bus's sign reads. A sign is short: six characters at most (`tenants.test.ts`). */
export interface TransitConfig {
  /** The sign when a player's part of campus is not known. */
  readonly weekday: string;
  readonly weekend: string;
  readonly homes: readonly TransitHome[];
}

/** The longest a bus sign can be and still be read as it passes. */
export const SIGN_MAX = 6;

/**
 * The sign on the bus home: the route to the player's part of campus on a class day or on a weekend,
 * by the campus's own clock (UTC where a campus has none set). `zone` is null when where they live is not known.
 */
export function busSign(transit: TransitConfig, zone: string | null, at: Date, timeZone: string | undefined): string {
  const day = new Intl.DateTimeFormat('en-US', { weekday: 'short', timeZone: timeZone ?? 'UTC' }).format(at);
  const weekend = day === 'Sat' || day === 'Sun';
  const home = zone === null ? undefined : transit.homes.find((h) => h.zone === zone);
  return weekend ? (home?.weekend ?? transit.weekend) : (home?.weekday ?? transit.weekday);
}

/** One short address chalked in one part of campus. It opens today's game and tags the visit. */
export interface ChalkZone {
  /** The address, one lowercase word: `busch` is `/busch` on the platform host. */
  readonly path: string;
  /** What the staff page calls the zone. */
  readonly name: string;
}

/** A number of players to reach by a campus day. */
export interface PlayerTarget {
  /** Campus day, YYYY-MM-DD: the target is read at the end of it. */
  readonly by: string;
  readonly hit: number;
  /** Below this on that day is a worry. Absent: the target has no worry level. */
  readonly worry?: number;
}

export interface LaunchConfig {
  /** The first day players can play, campus day YYYY-MM-DD. */
  readonly day: string;
  /** The day the hit bar is read: four whole weeks of play end the day before. */
  readonly readDay: string;
  /** Player targets, soonest first. */
  readonly players: readonly PlayerTarget[];
  readonly chalk: readonly ChalkZone[];
  /** The halls Blackout lights in the first week (docs/BLACKOUT.md), in the order they appear in each zone. Absent: no Blackout here. */
  readonly blackout?: readonly HallConfig[];
}
