# Afterclass Platform: Task Manifest

Every requirement of the platform brief, its status, what it depends on, and the evidence that it works. A row is **done** only when its frontend, backend, persistence, permissions and tests exist and pass. Anything short of that says so.

**Status values:** `planned` · `in progress` · `done` · `blocked` (with the blocker named) · `disabled by design` (built, switched off on purpose).

**Baseline before any change** (commit `0851018`, 2026-12-02): `pnpm check` green (215 unit tests in 45 files, build ok); `pnpm test:integration` green (100 tests against Postgres 17 and Redis 8). Production held 1 tenant, 1 empty 256×256 canvas, 0 accounts, 0 placements, 0 friendships, 0 guilds, 0 sessions, so no legacy rows were at risk.

## A. Identity and authentication (brief §2)

| ID | Requirement | Status | Depends on | Evidence |
| --- | --- | --- | --- | --- |
| A1 | One Afterclass account across every game; Quad-only sign-in removed | done | — | One `ac_session` cookie and one account on every host; Quad sign-in pages and `POST /profiles/me` removed. `apps/api/src/__tests__/platform-auth.integration.test.ts` |
| A2 | Sign in at the platform host authenticates game subdomains (shared session cookie) | done | A1 | `apps/api/src/__tests__/platform-auth.integration.test.ts` ("one sign-in covers the platform and every game"); browser run on `afterclass.localhost` then `quad.afterclass.localhost` |
| A3 | Unauthenticated game visitor is sent to platform sign-in and returned to the game | done | A2 | `apps/web/src/platform/routes.test.ts` ("brings the player back to the game after signing in"); `apps/api/src/__tests__/platform-auth.integration.test.ts` (return URL round trip) |
| A4 | Return destinations validated against an allow-list (no open redirect) | done | A3 | `packages/config/src/platform.test.ts` (`safeReturnUrl`); `apps/api/src/__tests__/platform-auth.integration.test.ts` (open-redirect shapes rejected) |
| A5 | Rutgers verification preserved (university email allow-list) | done | A1 | `apps/api/src/__tests__/platform-auth.integration.test.ts` (non-university address refused with 403) |
| A6 | Existing Quad accounts carry over with data, ownership and history | done | A1 | `scripts/check-legacy-migration.sh` (22 assertions over seeded pre-platform rows); legacy `quad_session` cookie upgraded in place |
| A7 | Session expiry, revocation, sign out everywhere, logout on every subdomain | done | A2 | `apps/api/src/__tests__/platform-auth.integration.test.ts` (expiry, sign out on every host, sign out everywhere, suspended member) |
| A8 | Cookie protections (HttpOnly, Secure, SameSite) and CSRF protection | done | A2 | `apps/api/src/__tests__/platform-auth.integration.test.ts` (cookie attributes; cross-site and form-encoded writes refused) |
| A9 | Referral attribution survives the sign-in redirects | done | A3, H1 | Invite cookie set by the proxy (`apps/web/src/platform/routes.test.ts`), carried through sign-in, read and cleared by the API (`AUTHENTICATION.md` §9a). `apps/api/src/__tests__/platform-invites.integration.test.ts` |
| A10 | Globally unique username | done | A1 | `apps/api/src/__tests__/platform-auth.integration.test.ts` (taken, reserved and malformed usernames); unique index on `handleKey` |

## B. Platform onboarding (brief §3)

| ID | Requirement | Status | Depends on | Evidence |
| --- | --- | --- | --- | --- |
| B1 | First-run flow: username, avatar, how Afterclass works, friends and guilds, invites, notifications | done | A, E, F | `/start`: name with live availability, starter avatar, how Afterclass works, phone (required to finish wherever texts are switched on, enforced by the server; consent to messages kept separate), invite link and release email (`FRONTEND.md` §9b). Look, the explainer and invites can be skipped. Guilds are met in their own room, not in first run. `apps/api/src/__tests__/platform-onboarding.integration.test.ts`; screens in `docs/evidence/platform/` |
| B2 | Completion stored on the server; returning players skip it; customization skippable | done | B1 | `POST /api/v1/account/onboarding/complete` (once, paid once, validated destination); onboarded players are sent on. `apps/api/src/__tests__/platform-onboarding.integration.test.ts` |
| B3 | Verified phone number (code by SMS), kept separate from marketing consent | done (off in production, see blockers) | A1 | `platform-texts.integration.test.ts`, `texts/rules.test.ts`, `texts/transport.test.ts`; `NOTIFICATIONS.md` §1–§2. Verifying turns no switch on; each opt-in stores the disclosure version shown |
| B4 | Text friends an invite link through the phone's own messaging app | done | H1 | `sms:` link with a prefilled message on `/invite` and in first run; no contact access (`apps/web/src/platform/invite.tsx`) |
| B5 | Optional release notifications (opt-in only) | done | B1 | Unticked box in first run, saved to `consents.releaseEmail`; skipping leaves it off. `apps/api/src/__tests__/platform-onboarding.integration.test.ts` |

## C. Quad (brief §4, §5)

| ID | Requirement | Status | Depends on | Evidence |
| --- | --- | --- | --- | --- |
| C1 | Mobile redesign: the canvas is the screen; one-thumb placement; clear cooldown | done | — | Game screen in three arrangements (`FRONTEND.md` §9a; `apps/web/src/canvas/canvas-view.tsx`, `game.css`). Unit: `gestures.test.ts` (fit, rest, pan limits), `placement.test.ts` (`placeState`), `canvas-view.test.tsx`. Browser: the phone pass of `scripts/e2e-canvas.mjs` (16 checks with real touch input). Cooldown shown on load: `GET /canvas/current/cooldown`, `apps/api/src/__tests__/placement.integration.test.ts`. One real placement end to end on the local stack with a synthetic account (accepted, ring, countdown, countdown restored after reload). Before and after: `docs/evidence/quad-mobile/` |
| C2 | Desktop experience preserved or improved | done | C1 | App bar kept; the rail carries every control, so nothing covers the board; a live-feed row flies to its pixel; exact RGB entry is now exact. The desk pass of `scripts/e2e-canvas.mjs` (select, wheel zoom, drag pan, pinch, color mixer, layout contract) |
| C3 | Quad guild pages and navigation removed; guilds live on Afterclass | planned | G | |
| C4 | Existing guild data kept as history; members' active guild carried over | planned | G1 | |
| C5 | Game onboarding framework: steps, interactions, completion per player, game and version | in progress | A1 | Completion per player, game and version: `GET` and `POST /api/v1/tutorials/{gameId}`. Steps and interactions are the game's to build. `apps/api/src/__tests__/platform-onboarding.integration.test.ts` |
| C6 | Quad tutorial on a practice canvas, taught by doing, replayable | planned | C1, C5 | |

## D. Profile (brief §6)

| ID | Requirement | Status | Depends on | Evidence |
| --- | --- | --- | --- | --- |
| D1 | Universal profile: username, avatar, banner, cosmetics, university, joined date, games, stats, achievements, guild | done | A1, E, I | Profile page `/u/<username>` with banner, avatar, title, guild tag, university, joined month, friends, guild, achievements (count, points, newest six) and per-game stats beside your own (`apps/web/src/app/(platform)/u/[handle]/page.tsx`; `apps/api/src/__tests__/platform-profile.integration.test.ts`) |
| D2 | Private views: ticket balance, inventory, referral progress, history | done | D1 | Own profile shows the ticket balance and doors to the shop, the locker (inventory and ticket history) and invites (season seats and lifetime track) to the owner only |
| D3 | Privacy settings; email, phone and account metadata never exposed | done | D1 | Profile, friend-request and activity visibility in Settings; a limited profile shows the crest only. `apps/api/src/__tests__/platform-profile.integration.test.ts` (private and friends-only profiles, no email, phone or balance in any response) |

## E. Currency, shop, inventory (brief §9, §10)

| ID | Requirement | Status | Depends on | Evidence |
| --- | --- | --- | --- | --- |
| E1 | One currency with an append-only, auditable ledger | done | A1 | `docs/ECONOMY.md` §3; `apps/api/src/__tests__/platform-economy.integration.test.ts` (after every test the wallet equals the sum of its entries and each entry's running balance checks out; "can never go below zero, by a direct spend or by a race" also shows the database refusing edits and deletions) |
| E2 | Atomic, idempotent, server-authoritative grants and spends; no negative balance, replay or race exploits | done | E1 | `apps/api/src/__tests__/platform-economy.integration.test.ts` ("answers a repeated key with the first result and charges once", "lets 20 purchases at once succeed only as far as the balance goes", "sells a limited item exactly as many times as there are", "never takes a price, a balance or a buyer from the client") |
| E3 | Central, configurable reward table (sources) and sinks | done | E1 | Table: `apps/api/src/platform/rewards.ts`. Paid from it: Quad placements under a daily cap, the creator's share, the shop and guild sinks, first run, tutorials, phone verification, invites and achievements (`platform-economy`, `platform-onboarding`, `platform-invites`, `platform-achievements` integration tests) |
| E4 | Shop: categories, previews, purchase confirmation, ownership | done | E2 | `/shop` (`apps/web/src/app/(platform)/shop/page.tsx`); `platform-economy.integration.test.ts` ("buying", "the shop"); browser run at 375 and 1280 wide: shelves, preview on the player's own card, confirmation with the balance before and after, success, not enough tickets. Screens: `docs/evidence/shop/after-shop-*.jpg` (phone, small phone, tablet, desktop; `before-shop-phone.jpg` is the first layout) |
| E5 | Inventory: equip and unequip, transaction history | done | E4 | `/locker` (`apps/web/src/app/(platform)/locker/page.tsx`); `platform-economy.integration.test.ts` ("the locker", "the wallet"); browser run at 375 and 1280 wide. Screens: `docs/evidence/shop/after-locker-*.jpg` |
| E6 | Curated first-party catalog with original art | done | E4 | 64 cosmetics as data in `apps/api/src/platform/catalog.ts`, held to the art format, id, price and no-duplicate rules by `catalog.test.ts`; every piece at tile and avatar size in `docs/evidence/shop/catalog-sheet.png` |
| E7 | Real-money purchasing | disabled by design | — | No payment code path exists |

## F. Friends (brief §7)

| ID | Requirement | Status | Depends on | Evidence |
| --- | --- | --- | --- | --- |
| F1 | Find by username; send, accept, decline, cancel; remove | done | A1 | `/friends` (search, incoming, friends, outgoing); `apps/api/src/__tests__/platform-social.integration.test.ts`; before and after screenshots in `docs/evidence/social/` |
| F2 | Block and unblock; privacy controls | done | F1 | Block and unblock from Friends and from a profile; who may send requests is a privacy setting. `apps/api/src/__tests__/platform-social.integration.test.ts` (a blocked player cannot find, add or invite) |
| F3 | Notifications for requests and acceptances | done | F1, K1 | Inbox entries for requests and acceptances (`apps/web/src/app/(platform)/notifications/page.tsx`); `apps/api/src/__tests__/platform-social.integration.test.ts` |
| F4 | Invite friends to games and guilds; see friends' achievements | in progress | F1, G, I | Invite a friend to the current game (one per friend, per game, per day) and to your guild; friends' achievements land with I |
| F5 | Friends-only leaderboards | done | F1, J | `scope=friends` on every player board; `apps/api/src/__tests__/platform-scores.integration.test.ts` ("friends scope"); `/scores` page |

## G. Guilds (brief §8)

| ID | Requirement | Status | Depends on | Evidence |
| --- | --- | --- | --- | --- |
| G1 | Create with unique name and tag, emblem, description, visibility | done | A1 | Founding sheet with name, tag, description, who can join and an emblem designer (`apps/web/src/platform/guild-ui.tsx`); founding costs tickets through the ledger. `apps/api/src/__tests__/platform-guilds.integration.test.ts` |
| G2 | Invitations, join requests, roles, member management, ownership transfer, leave, remove | done | G1 | Guild page: join, ask, invite friends, accept or decline, officers, hand-over, leave, remove, disband, each confirmed and each decided again on the server. `apps/api/src/__tests__/platform-guilds.integration.test.ts` |
| G3 | Discovery, guild profile, history, statistics | done | G1 | `/guilds` (search and list), guild page with week score, rank, all-time score, badges, trophies and a members-only log |
| G4 | Guild leaderboards with scoring that does not reward size alone; progression | in progress | G1, J | A guild's week is its top scorers, each capped (`rewards.guild.scoreTop`, `scoreMemberCap`); the roster shows what each member adds. Board `guilds` ranks guilds by it and `scope=guild` ranks players inside one: `apps/api/src/__tests__/platform-scores.integration.test.ts`. Progression is not built |
| G5 | Integrity: server-side permission checks, name rules, reporting, invite rate limits, admin intervention, audit events | in progress | G2 | Permissions, name and tag rules, reports, invitation limits, staff suspend/restore/disband and the audit log are enforced and tested on the server (`platform-guilds.integration.test.ts`); the staff desk screen lands with K5 |

## H. Referrals (brief §12)

| ID | Requirement | Status | Depends on | Evidence |
| --- | --- | --- | --- | --- |
| H1 | Permanent personal invite link; share, copy, text | done | A1 | `GET /api/v1/invites`; `/invite` with Share, Text a friend and Copy. `apps/api/src/__tests__/platform-invites.integration.test.ts` |
| H2 | Platform referral: credit after the new account is verified and plays; one referrer per account; existing accounts never count; lifetime milestones | done | H1, E2 | `apps/api/src/__tests__/platform-invites.integration.test.ts` (qualifies once, parallel first plays, existing accounts, milestones exactly once) |
| H3 | Game referral: "Invite three friends. Unlock a reward. Every game."; resets per game instance; existing players who have not joined that instance count | done | H1 | `apps/api/src/__tests__/platform-invites.integration.test.ts` (existing players count, already played never counts, resets with a new canvas) |
| H4 | Combined attribution: both progress independently and idempotently | done | H2, H3 | `apps/api/src/__tests__/platform-invites.integration.test.ts` (a new account through a game link counts for both; replayed and parallel requests pay once) |
| H5 | Integrity: no self-referral, duplicates or alias farming; no contact access | done | H2 | Rules and reasons in `INVITES.md` §5. `apps/api/src/__tests__/platform-invites.integration.test.ts` (self, other domain, +tag, older twin, suspended inviter, daily ceiling, other university); `apps/api/src/platform/invites.test.ts` |
| H6 | Quad reward | done | H3 | Reaching the goal pays the tickets and writes one `game_buffs` row (`rally`, value 1) for the canvas; inside Quad that row is Rally: one more charge and a faster return (`GAMEPLAY.md` §7, approved in ADR-0012, which amends `P-COOL-6`). `apps/api/src/__tests__/quad-gameplay.integration.test.ts` ("three invited friends who play give the inviter a fourth charge and a faster refill") |

## I. Achievements and collectibles (brief §14)

| ID | Requirement | Status | Depends on | Evidence |
| --- | --- | --- | --- | --- |
| I1 | Event-driven achievement engine, rewards issued exactly once | done | E2 | `docs/ACHIEVEMENTS.md`; `apps/api/src/__tests__/platform-achievements.integration.test.ts` (threshold, paid once, ten racing checks, late item granted once); `/achievements` page |
| I2 | Achievements across games, social, referrals, shop, events; Quad participation record | in progress | I1 | 30 definitions across all six groups, including the first-canvas record. Checked after plays, friendships and guild changes (`apps/api/src/__tests__/platform-achievements.integration.test.ts`); shop, invite, event and setup code still has to call the check (`docs/ACHIEVEMENTS.md` §3) |
| I3 | Unlock notifications | in progress | I1, K1 | One notification per unlock, written with it (`apps/api/src/__tests__/platform-achievements.integration.test.ts`); shown wherever the inbox is (K1) |

## J. Leaderboards (brief §13)

| ID | Requirement | Status | Depends on | Evidence |
| --- | --- | --- | --- | --- |
| J1 | Per game, weekly, all-time; achievements; referrals; cross-game score | in progress | I1, H2 | Boards `quad.placed` (week, season, all), `quad.standing`, `points` (the one cross-game score), `invites`, `guilds`: `apps/api/src/__tests__/platform-scores.integration.test.ts`; `docs/LEADERBOARDS.md`. The invites board stays empty until H2 qualifies referrals |
| J2 | University, friends-only and guild scopes | done | F1, G1 | `apps/api/src/__tests__/platform-scores.integration.test.ts` (friends, guild, another university never appears) |
| J3 | Pagination, ties, inactive accounts, disqualification; computed from real activity only | done | J1 | `apps/api/src/platform/ranking.test.ts`; `apps/api/src/__tests__/platform-scores.integration.test.ts` (ties, paging, suspended and unnamed accounts, blocks, staff removal and return, recount from the event log) |

## K. Events, creator marketplace, moderation (brief §11, §15)

| ID | Requirement | Status | Depends on | Evidence |
| --- | --- | --- | --- | --- |
| K1 | In-app notifications | done | A1 | Bell with unread count and `/notifications`; opening the inbox marks it read. `apps/api/src/__tests__/platform-profile.integration.test.ts` (inbox, read marks) |
| K2 | Free events: registration windows, eligibility, capacity, solo and guild entry, scoring, forfeits, disqualification, results, prizes, archive | planned | E2, J1 | |
| K3 | Paid entry, cash prizes, withdrawals | disabled by design | — | Server rejects them; no payment code path |
| K4 | Creator submissions: draw, preview, price within limits, submit | planned | E4 | |
| K5 | Review queue: approve, reject, remove; reports including copyright | planned | K4 | |
| K6 | Sales, earnings and configurable commission split; creator dashboard | planned | K4, E2 | |
| K7 | No executable or uploaded binary content from players | planned | K4 | |

## L. Design, architecture, testing, release (brief §16–§19)

| ID | Requirement | Status | Depends on | Evidence |
| --- | --- | --- | --- | --- |
| L1 | Platform pages extend the arcade look; homepage stays about games | planned | all UI | |
| L2 | Game and university tenancy kept independent; documented platform interface for games | planned | A | |
| L3 | Unit, integration and browser suites for every feature; reusable regression suites for both sites | planned | all | |
| L4 | Production backup, additive migrations, deploy, verification on the public domains | planned | all | |
| L5 | Device coverage | in progress | C1 | Quad's game screen swept at 18 viewport sizes from 320×568 to 1920×1080 (upright and sideways phones, tablets, desks) in Chrome with touch emulation: no page scroll, no control overlapping another or leaving the screen. Emulation only; no physical-device run is possible from here |

## M. Add your school

| ID | Requirement | Status | Depends on | Evidence |
| --- | --- | --- | --- | --- |
| M1 | Ask for Afterclass at another university with one university email; no account, no Rutgers address | done | — | `POST /api/v1/schools/interest`; `/schools`, `/schools/[slug]`; `apps/api/src/__tests__/platform-schools.integration.test.ts` |
| M2 | Real demand only: the count is confirmed addresses, one per address; no launch dates or promises anywhere | done | M1 | Keyed hash unique per address; confirm by mailed link (`/schools/confirm`); copy checked in `apps/web/src/platform/schools.test.ts` |
| M3 | Review threshold is configuration, with a per-school override | done | M1 | `schools.reviewThreshold` (default 100) in the rewards config; `threshold` on `PATCH /api/v1/staff/schools/{slug}` |
| M4 | A request never provisions a tenant; approval hands staff a launch sheet | done | M1 | `MULTI_TENANCY.md` §14a; integration test "approving opens nothing" |
| M5 | Spam, duplicates and abuse: per-IP and per-address budgets, no answer that reveals who registered, public mail providers and look-alike names refused, staff merge | done | M1 | Integration tests for limits, enumeration, duplicates and merge |
| M6 | Privacy and consent: unticked opt-in for one opening email; address deleted after it, on unsubscribe, or once an unconfirmed link has expired | done | M1 | `PRIVACY.md` §1, §5; `/schools/unsubscribe`; integration tests |
| M7 | Staff review: verify, correct, merge, reject, mark eligible, approve, send the launch notice; append-only log | done | M1 | `/admin/schools`; `staff_actions`; integration tests |
| M8 | Homepage entry point that stays out of the games' way | done | M1 | Masthead line on `/`; `apps/web/src/platform/routing.test.tsx`; pages at phone and desktop size (Chrome, emulated viewports, synthetic counts) in `docs/evidence/schools/` |
| M9 | Per-campus game lists | in progress | M4 | `TenantConfig.games`; the homepage never links a game no active campus offers. A signed-in student still sees every game: filtering by their own campus is not built |

## Known blockers

| Item | Blocker |
| --- | --- |
| B3 in production | Needs an SMS provider account and credentials. Built and tested against a capture transport; stays off in production until credentials exist. |
| E7, K3 | Payment compliance and legal review. Deliberately not built. |
| L5 | Physical phones are not available to the build environment. |
