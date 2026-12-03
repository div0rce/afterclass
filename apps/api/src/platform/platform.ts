// apps/api — what every platform route is handed. Built once at the composition root (or in a test).
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { PlacementRepository, PlatformRepository } from '@quad/db';
import type { RewardsConfig } from './rewards.js';
import type { Texts } from './texts/service.js';

export type PreHandler = (request: FastifyRequest, reply: FastifyReply) => Promise<void>;

export interface Platform {
  readonly repo: PlatformRepository;
  /** Quad's own storage, for the per-game stats the platform shows (profiles, leaderboards). */
  readonly quad: PlacementRepository;
  readonly rewards: RewardsConfig;
  readonly now: () => Date;
  /** Best-effort follow-up work failed (achievement check, notification). Never thrown to a player. */
  readonly warn: (message: string, err: unknown) => void;
  /** An abuse-protection budget for one kind of action, counted per account; `'ip'` counts per address even when signed in. */
  readonly limit: (bucket: string, limit: number, windowSec: number, by?: 'ip') => PreHandler;
  /** Text messages: the one way any game asks for a text (`texts.request`). */
  readonly texts: Texts;
}
