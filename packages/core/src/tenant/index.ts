// @quad/core — tenant config contract (T4 skeleton). Tenant-neutral; NO tenant literal here.
// The tenant registry (Rutgers = tenant #1) lives in @quad/config, never in platform code.
import type { TenantId } from '../domain/ids.js';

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
  /** The campus launch: its dates, player targets and chalk addresses (docs/LAUNCH_PLAN.md). Absent: no launch is tracked. */
  readonly launch?: LaunchConfig;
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
}
