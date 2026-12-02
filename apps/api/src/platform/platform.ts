// apps/api — what every platform route is handed. Built once at the composition root (or in a test).
import type { PlacementRepository, PlatformRepository } from '@quad/db';
import type { RewardsConfig } from './rewards.js';

export interface Platform {
  readonly repo: PlatformRepository;
  /** Quad's own storage, for the per-game stats the platform shows (profiles, leaderboards). */
  readonly quad: PlacementRepository;
  readonly rewards: RewardsConfig;
  readonly now: () => Date;
  /** Best-effort follow-up work failed (achievement check, notification). Never thrown to a player. */
  readonly warn: (message: string, err: unknown) => void;
}
