// @quad/core — canonical shared contracts for Quad (T4 skeleton).
//
// Namespaced barrels: identically-named canonical concepts live side-by-side without collision,
// e.g. `events.PixelPlaced` (domain event) vs `ws.PixelPlaced` (broadcast message).
// This package is PURE: no I/O, no DB, no framework imports, no env reads. It is the single
// source of shared contracts — consumers (apps/web, apps/api, …) import from here; nothing
// duplicates these DTOs/events/messages. Real fields are filled in per-spec.
export * as domain from './domain/index.js';
export * as dto from './dto/index.js';
export * as events from './events/index.js';
export * as ws from './ws/index.js';
export * as cooldown from './cooldown/index.js';
export * as tenant from './tenant/index.js';
export * as art from './art/index.js';
export * as platform from './platform/index.js';
export * as gameplay from './gameplay/index.js';
export * as rps from './rps/index.js';
export * as daily from './daily/index.js';
export * as drops from './drops/index.js';
export * as feed from './feed/index.js';
export * as quick from './quick/index.js';
export * as moments from './moments/index.js';
export * as turns from './turns/index.js';
export * as wrapped from './wrapped/index.js';
export * as push from './push/index.js';
export * as room from './room/index.js';
export * as vote from './vote/index.js';
export * as passing from './passing/index.js';
export * as household from './household/index.js';
export * as valentine from './valentine/index.js';
export * as character from './character/index.js';
export * as blackout from './blackout/index.js';
export * as hall from './hall/index.js';
export * as duel from './duel/index.js';
export * as squirrels from './squirrels/index.js';
export * as runs from './runs/index.js';
export * as bus from './bus/index.js';
export * as exam from './exam/index.js';
export * as cooks from './sandwich/cooks.js';
export * as party from './party/index.js';
export * as ground from './ground/index.js';
export * as house from './house/index.js';
export * as clubs from './clubs/index.js';
export * as deadline from './deadline/index.js';
export * as transit from './transit/index.js';
