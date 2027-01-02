// apps/api — Fastify type augmentation.
import type { domain, tenant } from '@quad/core';
import type { Game } from './services/gameplay.js';

/** Tenant resolved for the current request (DC2 config), or null when the host is unknown. */
export type TenantContext = tenant.TenantConfig;

declare module 'fastify' {
  interface FastifyInstance {
    /** Quad's gameplay service, present when placement is wired. The listener calls `quad.tick()`. */
    quad?: Game;
    /** Take every timed step that is due (event steps, closing ended guild weeks). Present when the platform layer is. */
    runEvents?: () => Promise<void>;
    runRivals?: () => Promise<void>;
    runPlusSweep?: () => Promise<void>;
    /** Read the shops' registers that are due (docs/SPONSORS.md §19). */
    runRegisters?: () => Promise<void>;
    runPairingSweep?: () => Promise<void>;
    runReleaseAlerts?: () => Promise<void>;
    runWinback?: () => Promise<void>;
    /** Apply RPS deadlines that are due (docs/RPS.md §3). */
    runRps?: () => Promise<void>;
    /** Settle daily-game days that have ended, and pay their scores (docs/DAILY.md §4). */
    runDaily?: () => Promise<void>;
    /** Close campus-bracket rounds whose day has ended (docs/BRACKET.md §4). */
    runBracket?: () => Promise<void>;
    /** Pair each campus whose Valentine matches are due, and delete what an ended season held (docs/VALENTINE.md §5). */
    runValentine?: () => Promise<void>;
    /** Delete finished head-to-head matches past their keep time (docs/DUELS.md §7). */
    runDuels?: () => Promise<void>;
    /** Settle party-room game deadlines that are due (docs/PARTY.md §4). */
    runParty?: () => Promise<void>;
    /** One look at every campus's buses (docs/BUSES.md §2). */
    runBuses?: () => Promise<void>;
    /** Close party rooms nobody has touched for two hours (docs/PARTY.md §3). */
    runPartyTidy?: () => Promise<void>;
    /** Delete Common Ground runs past their keep time (docs/GROUND.md §7). */
    runGround?: () => Promise<void>;
  }
  interface FastifyRequest {
    /** Resolved tenant, or null when the host does not map to a known tenant (NO default). */
    tenant: TenantContext | null;
    /** The signed-in Afterclass account on ANY trusted host, or null. Platform features use this. */
    account: domain.Account | null;
    /** The account acting on its own university's game host, or null. Game writes use this. */
    principal: domain.Principal | null;
  }
}
