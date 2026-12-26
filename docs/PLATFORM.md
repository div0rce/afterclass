# Afterclass: the platform interface for games

What a game plugs into, in one place. ADR-0011 decided that games share one account, one ticket wallet, one inventory and one social layer, and reach them only through the pieces below. Each section names the code and the document that owns the detail. Quad is the one game built on it today.

## 1. Registry entry

One line in `GAMES` (`packages/config/src/platform.ts`): `id` (the key in every table), `slug` (its subdomain: `<slug>.afterclass.lol`, `<slug>.afterclass.localhost` in development), `name`, `tagline`, `week` (the week of the lineup it first runs in; a later week can bring it back, ADR-0031), `enabled`, `path` when it is a page on the platform root instead of a subdomain, `cadence` when it is not a week's game (`daily`, or `duel` for a head-to-head game: `DUELS.md` §8), and `tutorialVersion` when it has a tutorial. The web lineup (`apps/web/src/platform/games.ts`) adds dates and the operator's overrides (`AFTERCLASS_GAMES_FILE`); the cover art is keyed by the same id in `apps/web/src/platform/covers.tsx`. The game's host is a platform host because its slug is in `GAMES` (`isTrustedHost`, `MULTI_TENANCY.md` §12a): no tenant entry, alias or cookie setting changes.

A campus may list the games it offers (`TenantConfig.games`). `campusOffers(tenantId, gameId)` is the server's answer: a play of a game the campus does not list records and pays nothing, and no event can be held for it.

## 2. Session and identity

The game reads who is playing from the shared `ac_session` cookie through `GET /api/v1/account` (`AUTHENTICATION.md`). A visitor without a session is sent to the platform's `/signin` and back to the game afterwards; the return address is checked against the allow-list (`safeReturnUrl`). Signing out on any host signs out on all of them. The game never sees an email address or phone number; it gets the player's id, university and public card.

## 3. Reporting a play

After the game's own rules have accepted a move, it calls `recordPlay(platform, { tenantId, userId, gameId, instanceId, key, score, at })` once (`apps/api/src/platform/play.ts`). `instanceId` is the game's season; `key` names the move for good so a repeat pays nothing. That one call feeds profiles, the day tallies, guild scores, scoreboards, invite qualification and the achievement check. Its follow-ups are best effort: a failure is logged and never undoes the move.

**Paying for plays** is a row in `PAY` in the same file, with amounts from the reward table (`apps/api/src/platform/rewards.ts`, `ECONOMY.md`): so much per play, more for the first of the UTC day, under a daily cap. A game with no row pays nothing.

## 4. Scoreboard

One line in `BOARDS` (`apps/api/src/platform/scores.ts`): `playsBoard(gameId, id, name, unit, season)`. It reads the tallies `recordPlay` writes, in every scope and period the board declares (`LEADERBOARDS.md`). The guild board and guild events score the current game (`currentGame()`).

## 5. Invite reward

One entry in `CAMPAIGNS` (`apps/api/src/platform/invites.ts`): the season open now and the reward `{ kind, value, label }` written to `game_buffs` when a player brings in three (`INVITES.md` §8). The game reads `game_buffs` for the player, game and season where its own rules use the reward; Quad's is Rally (`GAMEPLAY.md` §7).

## 6. Achievements

The cross-game ones (`platform.two-games`, `platform.five-games`, lifetime tickets) count a new game as soon as it reports plays. A game's own achievements are rows in `ACHIEVEMENTS` (`apps/api/src/platform/achievements.ts`) judged on a stat in `PlayerStats` (`packages/db/src/platform/progress.ts`); whatever moves that stat calls `checkAchievements` after its write (`ACHIEVEMENTS.md` §3).

## 7. Tutorial

The shared step frame (`apps/web/src/tutorial/tutorial.tsx`) runs the steps the game supplies on a practice surface the game draws, each finished by doing it. Completion goes to `POST /api/v1/tutorials/{gameId}/complete` with the registry's `tutorialVersion`, which records it per player, game and version and pays once (`API.md`, Tutorials). Quad's practice round is `apps/web/src/canvas/quad-tutorial.tsx`. Whether a player dismissed the offer is kept per device in the browser; one tutorial per game (`tutorialId` `main`).

## 8. What a game never does

- It never reads or writes the wallet, the ledger or the inventory. Tickets move only through `recordPlay`'s `PAY` row and the platform's own routes; cosmetics are drawn from the public card.
- It never resolves a tenant from a game host or keeps its own accounts, friends or guilds.
- It never trusts a client for a score, a price or a balance.

## 9. Tests

- `packages/config/src/platform.test.ts`: platform and trusted hosts, return-address allow-list, `campusOffers`.
- `apps/api/src/__tests__/platform-auth.integration.test.ts`: one sign-in across the platform and a game host, sign-out everywhere.
- `apps/api/src/__tests__/platform-economy.integration.test.ts`, `platform-scores.integration.test.ts`, `platform-invites.integration.test.ts`, `platform-achievements.integration.test.ts`: what a reported play pays and counts.
- `apps/api/src/__tests__/platform-events.integration.test.ts` ("a game the campus does not offer"): a play of an unlisted game records nothing.

Known limit: only Quad reports plays today, so no test runs a second game end to end on its own subdomain.
