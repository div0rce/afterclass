// @quad/core — what the game API says (docs/API.md). Every instant is epoch milliseconds on the
// SERVER's clock; `now` is that clock when the answer was written, so a client can show countdowns
// without trusting its own.
import type { GameEvent, PlayerView, Rect } from './play.js';
import type { PowerupKind, Rules } from './rules.js';

export interface ShieldView extends Rect {
  readonly id: string;
  readonly endsAt: number;
}

/** `GET /canvas/current/game`: the rules in force, what is running, and (signed in) the caller's own standing. */
export interface GameStateResponse {
  readonly now: number;
  readonly canvasId: string;
  /** The rules as enforced right now. With the emergency switch off this is the plain cooldown. */
  readonly rules: Rules;
  /** The cooldown in force (ms): one charge's refill before Rally and events. */
  readonly cooldownMs: number;
  /** Announced, running and upcoming (next 24 hours) events, soonest first. */
  readonly events: readonly GameEvent[];
  readonly shields: readonly ShieldView[];
  readonly me?: PlayerView;
}

/** The arcade part of a placement result. `me` is the caller's standing after it (absent on a replay). */
export interface PlacementGame {
  readonly free: boolean;
  readonly earned: readonly PowerupKind[];
  readonly lost: readonly PowerupKind[];
  readonly now?: number;
  readonly me?: PlayerView;
}

/** A Second Wind or a Shield was used. `me` is absent on a replay. */
export interface PowerupResponse {
  readonly used: PowerupKind;
  readonly shield?: ShieldView;
  readonly now: number;
  readonly me?: PlayerView;
}

export interface AdminEventRow {
  readonly event: GameEvent;
  readonly cancelled: boolean;
  /** Placements made while it ran, and the distinct players who made them. */
  readonly placements: number;
  readonly players: number;
}

export interface AdminDecision {
  readonly minute: number;
  readonly fired: string | null;
  readonly reason: string;
  readonly inputs: Readonly<Record<string, unknown>>;
}

/** `GET /admin/quad`: everything the admin screen shows. */
export interface AdminOverview {
  readonly now: number;
  readonly canvasId: string | null;
  /** The tenant's rules as stored (not reduced by the emergency switch), the defaults, and what may be changed. */
  readonly rules: Rules;
  readonly defaults: Rules;
  readonly bounds: Readonly<Record<string, readonly [number, number, 'x'?]>>;
  /** Signed-in players connected to the canvas on the node that answered. */
  readonly connected: number;
  readonly running: readonly GameEvent[];
  readonly upcoming: readonly GameEvent[];
  readonly history: readonly AdminEventRow[];
  readonly decisions: readonly AdminDecision[];
}
