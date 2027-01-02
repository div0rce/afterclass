# Quad: REST API Contract

> **This document owns the REST surface: design principles, transport conventions, the resource model, the complete endpoint catalog, the standard error model, idempotency, caching, and the API↔event-sourcing/WebSocket relationships.** It conforms to [`PRODUCT.md`](PRODUCT.md), [`PRINCIPLES.md`](PRINCIPLES.md), [`ARCHITECTURE.md`](ARCHITECTURE.md), [`SYSTEM_CONTEXT.md`](SYSTEM_CONTEXT.md), [`BACKEND.md`](BACKEND.md), [`DATABASE.md`](DATABASE.md), and [`EVENT_SOURCING.md`](EVENT_SOURCING.md); IDs cited (`P-*`, `PRIN-*`, `ARCH-INV-*`, `BE-INV-*`, `ES-INV-*`, `DC*`, `B*`).
>
> **Altitude:** the contract, **paths, methods, auth/tenant scope, DTO *names*, and error conventions.** Concrete **DTO declarations live in `@quad/core`** at implementation. **No** route/source files, **no** WebSocket payloads/lifecycle (`WEBSOCKETS.md`), **no** DB tables/Prisma (`DATABASE.md`), **no** event semantics (`EVENT_SOURCING.md`), **no** versions (`TECH_BASELINE.md`), **no** app code.
>
> **Naming:** platform = **Quad**; **Rutgers Quad** = tenant #1 (example data only). No tenant literal in paths/DTOs (`PRIN-CONFIG-OVER-CODE`).

---

## 1. Purpose & Scope

The REST API is the **command-and-query boundary** between clients and the authoritative backend. Per `ARCHITECTURE.md`/`BACKEND.md`, **REST accepts commands and serves snapshots/history/queries; live updates flow over WebSockets** (`WEBSOCKETS.md`), not polling.

**In scope:** API design principles, transport conventions, auth/tenant expectations at the boundary, response/error model, idempotency, the resource model + **complete endpoint catalog**, per-group endpoint specs (architecture level), DTO naming, caching, rate limiting, moderation/admin safety, security/performance/testing, invariants.

**Out of scope (owned elsewhere):** WS contracts (`WEBSOCKETS.md`), auth mechanics (`AUTHENTICATION.md`), tenant resolution (`MULTI_TENANCY.md`), cooldown algorithm (`COOLDOWN.md`), moderation permission ladder/tools (`MODERATION.md`), DB tables (`DATABASE.md`), event semantics (`EVENT_SOURCING.md`), concrete DTO/types (`@quad/core`).

---

## 2. Responsibilities vs. Non-Responsibilities

| The REST API **owns** | It does **not** own |
| --- | --- |
| Paths, methods, resource model, status/error conventions | Concrete DTO type declarations (those live in `@quad/core`) |
| Which command/query each endpoint maps to | Live update distribution (WebSockets) |
| Auth/tenant scope **expectations** per endpoint | Auth *mechanics* (`AUTHENTICATION.md`) / tenant *resolution* (`MULTI_TENANCY.md`) |
| Idempotency + caching + error contract | Cooldown *computation* (`COOLDOWN.md`); event *semantics* (`EVENT_SOURCING.md`) |
| Output privacy (`DC2` only) at the contract level | Moderation *tools/roles* internals (`MODERATION.md`) |

---

## 3. API Design Principles

- **`API-DP-1` Tenant-scoped by default.** Every endpoint operates within the **resolved tenant** (`B4`); the active tenant comes from request context (host/subdomain, `MULTI_TENANCY.md`), not from a path id. Cross-tenant access exists **only** on explicit platform-operator endpoints (`B5`).
- **`API-DP-2` Typed by `@quad/core`.** Every request/response uses a DTO declared once in `@quad/core`: the same contract the client imports (`ARCH-INV-6`). No untyped payloads.
- **`API-DP-3` No duplicated DTOs.** A shape is defined once; there is no parallel/divergent definition in `apps/api` or `apps/web`.
- **`API-DP-4` No undocumented endpoints.** Every endpoint appears in the catalog (§12); a contract change updates this doc in the **same PR** (`ARCH`/`ENGINEERING_WORKFLOW` governance).
- **`API-DP-5` No business logic in route handlers.** Routes validate + delegate to domain services (`BE`/`FE` parity; `API-INV-4`).
- **`API-DP-6` Commands vs queries.** Commands append events; queries read projections; **no route mutates a projection directly** (`§15`, `ES-INV`).

---

## 4. Transport Conventions

- **HTTPS only**; JSON request/response bodies (binary snapshot is a documented exception, §13).
- **Versioned base path:** `/api/v1/...` (health/readiness are unversioned, §13).
- **Idempotency:** state-changing commands require an **`Idempotency-Key`** header (`§9`).
- **Pagination:** cursor-based for large/append-heavy collections (history, leaderboards), via `?cursor=&limit=`; responses carry a `page` meta with `nextCursor`.
- **Filtering/sorting:** explicit, allow-listed query params per endpoint (e.g., scoreboard `?board=&scope=&period=`); never arbitrary client-controlled SQL-like filters.
- **Timestamps:** ISO-8601 UTC in responses (display only; ordering authority is the event sequence, `ES-INV-4`).
- **Correlation:** clients may send `X-Request-Id`; the server generates one if absent and echoes it in responses/errors and logs (no `DC3` in logs, `BE-INV-10`).

---

## 5. Authentication & Authorization at the API Boundary

- Every request runs the boundary pipeline (`BACKEND.md` §5): **resolve tenant → authenticate → authorize → validate**. The API **expects** an authenticated, tenant-scoped identity for protected endpoints; the **mechanism** (session/token, CSRF, WS-handshake crossing) is owned by `AUTHENTICATION.md` + `ADR-0006`.
- **Auth levels** used in the catalog: `public` (`B1`), `participant` (`B2`), `moderator` (`B3`), `admin` (tenant admin, `B3`), `operator` (platform, `B5`).
- **Authorization is server-side and authoritative** regardless of client UI gating (`BE-INV-6`, `FE-INV-10`). No write endpoint is reachable unauthenticated (`PRIN-NO-ANON`).

---

## 6. Tenant Resolution at the API Boundary

- The tenant is **resolved at the edge** and attached to request context; all downstream queries/commands are tenant-scoped (`BE-INV-5`, `API-INV-1`).
- **Paths do not embed a tenant id for the active tenant** (it's contextual), keeping the API tenant-neutral. Operator endpoints that span tenants take an explicit tenant identifier in the path/body.
- **Cross-tenant access returns `404 NOT_FOUND`** (not 403) to avoid leaking the existence of another tenant's resources (`API-INV-11`, `CTX-INV-2`). Resolution mechanics → `MULTI_TENANCY.md`.

---

## 7. Response Conventions

- **Single resource:** the resource DTO is returned directly (e.g., `PixelResponse`).
- **Collections:** `{ "data": [ ...DTO ], "page": { "nextCursor": string|null, "limit": number } }`.
- **Commands:** return the command result DTO (e.g., `PlacePixelResultResponse`) on success, with the appropriate `2xx`.
- **No leaking of internal/persistence shapes**: responses are `@quad/core` DTOs, never raw rows.
- Successful reads include cache headers where applicable (§17).

---

## 8. Standard Error Model

All errors share one envelope: `{ "error": { "code": string, "message": string, "details"?: object, "requestId": string } }` (declared as `ErrorResponse` in `@quad/core`). `message` is human-safe; **never** contains internals, stack traces, or `DC3` (`API-INV-8`).

| Condition | HTTP | `code` | Notes |
| --- | --- | --- | --- |
| Validation failure | 422 | `VALIDATION_ERROR` | `details` lists field issues |
| Unauthenticated | 401 | `UNAUTHENTICATED` | no/invalid session |
| Forbidden (role/scope) | 403 | `FORBIDDEN` | authenticated but not allowed |
| Not found | 404 | `NOT_FOUND` | also used for cross-tenant (no existence leak) |
| Conflict | 409 | `CONFLICT` | e.g., idempotency replay mismatch, state conflict |
| **Cooldown active** | 429 | `COOLDOWN_ACTIVE` | includes `Retry-After` + remaining ms in `details` (`P-COOL-5/7`) |
| Rate limited | 429 | `RATE_LIMITED` | distinct from cooldown; abuse/edge throttle. The message says how long until the next try (`waitWords`), the same as `Retry-After` |
| Tenant mismatch | 404 | `TENANT_MISMATCH` | surfaced as not-found to the client (`API-INV-11`) |
| Internal error | 500 | `INTERNAL` | opaque to client; correlate via `requestId` |
| Database busy | 503 | `INTERNAL` | a transaction or lock wait timed out, or the pool was exhausted; nothing was written; `Retry-After: 1`; resend with the same `Idempotency-Key` |

> **Cooldown vs. rate-limit:** both are `429` but **distinct codes**. `COOLDOWN_ACTIVE` is the fairness throttle (expected, per-placement); `RATE_LIMITED` is abuse protection.

---

## 9. Idempotency Contract for Commands

- **All state-changing commands require an `Idempotency-Key`** header (client-generated per intent).
- The server enforces duplicate-safety (`ES-INV-6`, `DB-INV-8`): a retry/double-tap with the **same key** returns the **original result** without appending a second event or charging cooldown twice.
- A **different body under the same key** is a `409 CONFLICT` (key reuse misuse).
- Keys are **tenant-scoped**. This is the API-level face of the event-sourcing idempotency model (`EVENT_SOURCING.md` §12).

---

## 10. Data Privacy Rules

- **Public/participant responses expose only `DC2`** (public handle/display name) for attribution; **never `DC3`** (full email/internal ids) (`API-INV-7`, `DB-INV-7`, `CTX-INV-3`).
- **`me`-style endpoints** may return the caller's own non-public profile fields, but still not raw sensitive identifiers beyond what the caller owns.
- **Moderator/admin/operator responses are explicitly scoped:** any expanded identity context is available only to authorized roles, tenant-scoped, and governed by `MODERATION.md`/`AUTHENTICATION.md`: never via public/participant endpoints.
- Output filtering happens at the DTO boundary so a projection that *contains* sensitive fields can never serialize them to an unauthorized caller.

---

## 11. Resource Model Overview

| Resource group | Purpose |
| --- | --- |
| **Tenant / meta** | Public tenant identity, branding, palette, feature flags |
| **Auth / session** | Reflect current session/identity (mechanics → `AUTHENTICATION.md`) |
| **Current canvas** | Live canvas metadata + snapshot for initial paint |
| **Pixels** | Placement command; hover/quick-look; per-pixel history |
| **Profiles** | Per-user stats + contribution heatmap |
| **Scores** | Scoreboards: one board per game or platform number, by scope and period |
| **Achievements** | What a player can unlock, their progress and rewards |
| **Archives** | Past terms: metadata + artifact pointers |
| **Replay** | Replay metadata/pointers (assets in object storage; derivation in `EVENT_SOURCING`) |
| **Reports** | Submit/track reports |
| **Moderation** | Reports queue + reversible, audited actions (role-scoped) |
| **Admin** | Tenant config, canvas lifecycle, roster (admin/operator) |
| **Analytics / stats** | Aggregate metrics/heatmaps |
| **Health / readiness** | Liveness/readiness probes |

---

## 12. Complete Endpoint Catalog

Active-tenant endpoints are implicitly tenant-scoped (`API-DP-1`). DTO names are illustrative `@quad/core` names. `Auth` per §5.

| Method | Path | Auth | Tenant scope | Request DTO | Response DTO | Main errors | Owner doc |
| --- | --- | --- | --- | --- | --- | --- | --- |
| GET | `/api/v1/tenant` | public | resolved | — | `TenantMetaResponse` | 404 | `MULTI_TENANCY` |
| GET | `/api/v1/tenant/palette` | public | resolved | — | `PaletteResponse` | 404 | `MULTI_TENANCY` |
| GET | `/api/v1/session` | public | resolved | — | `SessionResponse` (`onboarded` and `ageLine` for a signed-in account: whether first run is finished and whether it is past the 18 and over line, which a game's page reads to send an unfinished account back to it) | — | `AUTHENTICATION`, `FRONTEND` §9b |
| POST | `/api/v1/auth/verify/request` | public | resolved | `RequestVerificationCommand` | `VerificationStartedResponse` | 403,422,429,503 | `AUTHENTICATION` |
| POST | `/api/v1/auth/verify/confirm` | public | resolved | `ConfirmVerificationCommand` | `SessionResponse` | 422,409 | `AUTHENTICATION` |
| POST | `/api/v1/auth/verify/code` | public, with the `ac_verify` cookie the request set | resolved | `{code}` (six digits; spaces ignored) | `SessionResponse` | 422,409 (wrong, expired, used up after five tries, or asked from another browser),429 | `AUTHENTICATION` §6 |
| POST | `/api/v1/auth/signout` | participant | resolved | — | `SignOutResponse` | 401 | `AUTHENTICATION` |
| POST | `/api/v1/auth/synthetic` | load-test secret (`x-synthetic-secret`) | resolved | `{ name }` | `{ status: 'authenticated' }` + session cookie | 403 (any production host, wrong secret),404,422 | `TESTING` §8b |
| GET | `/api/v1/invites` | participant | account | — | `InvitesResponse` (DC2) | 401,404,429 | `INVITES` |
| GET | `/api/v1/ambassadors` | participant | account | — | `AmbassadorsResponse` (the current term, your record and true numbers, past terms, the campus board; `no-store`) | 401,429 | `AMBASSADORS` |
| POST | `/api/v1/ambassadors/apply` | participant | account | `{reason}` (10–500 characters) | `201 {status: 'pending', term}` | 401,403 (load-test account),409 (already applied this term),422,429 (5 an hour) | `AMBASSADORS` |
| GET | `/api/v1/ambassadors/certificate/{term}` | participant | account | — | `AmbassadorCertificate` (only your own, for an ended term with at least one real sign-up; `no-store`) | 401,404,429 | `AMBASSADORS` §6 |
| GET | `/api/v1/plus` | participant | account | — | `PlusResponse` (open or not, the price as Stripe has it, the perks, your subscription's status, period end and whether it is cancelling, `paymentFailed {since, graceEnds}` while a failed renewal is being retried (`PAYMENTS` §6a), when you last confirmed 18+, `adFree`; `no-store`) | 401,429 | `PAYMENTS` |
| POST | `/api/v1/plus/checkout` | participant | account | `{adult: true}` (the 18+ box) | `PlusRedirect {url}`: a Stripe Checkout Session (subscription mode, Managed Payments), `client_reference_id` = your account id, your Stripe customer reused if you had one | 401,403 (`adult: false`, or a load-test account),409 (already subscribed, or a failed renewal still open: fix or cancel it in the portal; or the checkout could not be recorded, as when the account was deleted meanwhile, and was closed),422 (no answer),429 (10 per 10 minutes),502 (Stripe did not answer),503 (Stripe not configured or its price unreadable) | `PAYMENTS` §3, §4 |
| POST | `/api/v1/plus/portal` | participant | account | — | `PlusRedirect {url}`: a Stripe Customer Portal session for your own customer (cancel, card, receipts) | 401,404 (never subscribed),429,502,503 | `PAYMENTS` §6 |
| GET | `/api/v1/store` | participant | account | — | `StoreResponse`: the season (dates, `claimBy`, your points, each track's tiers with reached and claimed, the pass's price or that you own it), the starter pack (price from Stripe, tickets, item, its shop price, the sum, whether you bought it) or null, and the drops on sale (price, `left` and `of` from the database, whether you own one). `pending` on the pass, the starter pack and each drop: a checkout of yours is open and unpaid (not owned; checkout again resumes it); `no-store` | 401,429 | `PAYMENTS` §11 |
| POST | `/api/v1/store/checkout` | participant | account | `{product: 'starter' \| 'season' \| 'drop', itemId?, adult: true}` | `PlusRedirect {url}`: a one-time Stripe Checkout Session (payment mode, Managed Payments) expiring in 31 minutes, or the one you already have open | 401,403 (`adult: false`, or a load-test account),404 (no such drop),409 (`taken`: one per account or season, `owned`, `sold_out`, `closed`: pass outside its season; or the checkout could not be recorded and was closed),422,429 (10 per 10 minutes),502 (Stripe did not answer; nothing held),503 (no price configured or readable) | `PAYMENTS` §11 |
| POST | `/api/v1/store/claim` | participant | account | — | `SeasonClaimResponse {tickets, items}`: what every reached, unclaimed tier granted now (the pass track only with a paid pass) | 401,409 (no season to claim from),429 | `PAYMENTS` §11 |
| POST | `/api/v1/plus/webhook` | Stripe signature (`Stripe-Signature`, HMAC-SHA256, 5-minute tolerance) | none | a Stripe event, raw JSON up to 1 MiB | `{received: true}`; each event id handled once; the subscription is read fresh from Stripe and stored | 400 (bad or stale signature),422,503 (not configured, or Stripe unreachable: Stripe retries) | `PAYMENTS` §5 |
| GET | `/api/v1/account/onboarding` | participant | account | — | `OnboardingResponse` (with `years`, the graduation years first run offers) | 401 | `FRONTEND` §9b |
| PUT | `/api/v1/account/character` | participant | account | `{ look }`: 39 or 40 characters, one pick each ([CHARACTER.md](CHARACTER.md) §2) | `{ look }`, as saved | 401,409 (`{reason: 'name_required'}`),422 (not a character),429 (60 per hour) | `CHARACTER` §2 |
| POST | `/api/v1/account/onboarding/complete` | participant | account | `{ next? }` | `CompleteOnboardingResponse` | 401,409 (`{reason: 'name_required'}` while the account is under the name it was created with, §12a "A name first"; no verified phone, where texts are configured; `{reason: 'details_required'}` when a first run has no graduation year or age answer yet, `PROFILES` §5a),429 | `FRONTEND` §9b |
| GET | `/api/v1/tutorials/{gameId}` | participant | account | — | `TutorialResponse` | 401,404 | `FRONTEND` §9b |
| POST | `/api/v1/tutorials/{gameId}/complete` | participant | account | `{ version }` | `CompleteTutorialResponse` | 401,404,409,422,429 | `FRONTEND` §9b |
| GET | `/api/v1/canvas/current` | public¹ | resolved | — | `CanvasMetaResponse` | 404 | `EVENT_SOURCING`/`DATABASE` |
| GET | `/api/v1/canvas/current/snapshot` | public¹ | resolved | — | `CanvasSnapshotResponse`² | 404 | `RENDERING`/`DATABASE` |
| POST | `/api/v1/canvas/current/pixels` | participant | resolved | `PlacePixelCommand` | `PlacePixelResultResponse` | 401,403,422,**429 COOLDOWN_ACTIVE**,409 | `EVENT_SOURCING`/`COOLDOWN` |
| GET | `/api/v1/canvas/current/cooldown` | participant | resolved | — | `CooldownResponse` | 401,404 | `COOLDOWN` |
| GET | `/api/v1/canvas/current/game` | public¹ | resolved | — | `GameStateResponse` | 404 | `GAMEPLAY` |
| POST | `/api/v1/canvas/current/powerups/second-wind` | participant | resolved | `{}` | `PowerupResponse` | 401,409,422,429 | `GAMEPLAY` §4 |
| POST | `/api/v1/canvas/current/shields` | participant | resolved | `{ at }` | `PowerupResponse` | 401,409,422,429 | `GAMEPLAY` §4 |
| GET | `/api/v1/admin/quad` | admin | resolved | — | `AdminOverview` | 401,403,404 | `GAMEPLAY` §9 |
| PUT | `/api/v1/admin/quad/rules` | admin | resolved | a partial `Rules` | `{ status }` | 401,403,409,422 | `GAMEPLAY` §9 |
| POST | `/api/v1/admin/quad/emergency` | admin | resolved | `{ on }` | `{ status }` | 401,403,422 | `GAMEPLAY` §10 |
| POST | `/api/v1/admin/quad/events` | admin | resolved | `{ kind, startsAt?, major? }` | `{ event }` | 401,403,409,422 | `GAMEPLAY` §6 |
| POST | `/api/v1/admin/quad/events/{id}/cancel` | admin | resolved | `{}` | `{ status }` | 401,403,404 | `GAMEPLAY` §6 |
| PUT | `/api/v1/admin/quad/season-end` | admin | resolved | `{ endsAt }` (ISO-8601 or null) | `{ status }` | 401,403,422 | `GAMEPLAY` §6 |
| POST | `/api/v1/admin/quad/rally` | admin | resolved | `{ handle, hours }` | `{ status }` | 401,403,404,422 | `GAMEPLAY` §7 |
| GET | `/api/v1/canvas/current/pixels/{x}/{y}` | public¹ | resolved | — | `PixelResponse` (DC2) | 404 | `EVENT_SOURCING` |
| GET | `/api/v1/canvas/current/pixels/{x}/{y}/history` | public¹ | resolved | — | `PixelHistoryListResponse` (DC2) | 404 | `EVENT_SOURCING` |
| GET | `/api/v1/canvas/current/placements/recent` | public¹ | resolved | `limit` | `CanvasRecentPlacementsResponse` (DC2) | 404 | `EVENT_SOURCING` |
| GET | `/api/v1/scores/boards` | public | none | — | `ScoreBoardsResponse` | 429 | `LEADERBOARDS` |
| GET | `/api/v1/scores` | public⁶ | account's university⁶ | `board`, `scope`, `period`, `cursor`, `limit`, `university` | `ScoresResponse` (DC2) | 401,404,422,429 | `LEADERBOARDS` |
| PUT | `/api/v1/staff/scores/exclusions/{handle}` | moderator | account's university | `{ board?, reason }` | `{ excluded: true, board }`; for `guilds` or every board, also flags the player's stored guild weeks for a recount | 401,403,404,422 | `LEADERBOARDS` §3, §13 |
| DELETE | `/api/v1/staff/scores/exclusions/{handle}` | moderator | account's university | `{ board?, reason }` | `{ excluded: false, board }`; recounts stored guild weeks as the removal did | 401,403,404,422 | `LEADERBOARDS` §3, §13 |
| GET | `/api/v1/achievements` | participant | account's university | — | `AchievementsResponse` | 401,429 | `ACHIEVEMENTS` |
| GET | `/api/v1/archives` | public¹ | resolved | `ListArchivesQuery` | `ArchiveListResponse` | — | `ARCHIVES` |
| GET | `/api/v1/archives/{term}` | public¹ | resolved | — | `ArchiveResponse` | 404 | `ARCHIVES` |
| GET | `/api/v1/archives/{term}/replay` | public¹ | resolved | — | `ReplayMetaResponse` | 404 | `REPLAY` |
| POST | `/api/v1/reports` | participant | resolved | `SubmitReportCommand` | `ReportResponse` | 401,422,429 | `MODERATION` |
| GET | `/api/v1/moderation/reports` | moderator | resolved | `ListReportsQuery` | `ReportQueueResponse` | 401,403 | `MODERATION` |
| POST | `/api/v1/moderation/actions` | moderator | resolved | `ModerationActionCommand` | `ModerationActionResponse` | 401,403,422,409 | `MODERATION` |
| GET | `/api/v1/admin/tenant/config` | admin | resolved | — | `TenantConfigResponse` | 401,403 | `MULTI_TENANCY` |
| PUT | `/api/v1/admin/tenant/config` | admin | resolved | `UpdateTenantConfigCommand` | `TenantConfigResponse` | 401,403,422 | `MULTI_TENANCY` |
| POST | `/api/v1/admin/canvas/lifecycle` | admin | resolved | `CanvasLifecycleCommand`³ | `CanvasMetaResponse` | 401,403,409 | `ARCHIVES`/`EVENT_SOURCING` |
| GET | `/api/v1/admin/roster` | admin | resolved | `ListRosterQuery` | `RosterResponse` | 401,403 | `MODERATION`/`AUTHENTICATION` |
| POST | `/api/v1/admin/roster/roles` | admin | resolved | `AssignRoleCommand` | `RoleAssignmentResponse` | 401,403,422 | `AUTHENTICATION` |
| GET | `/api/v1/analytics/canvas` | participant¹ | resolved | `AnalyticsQuery` | `AnalyticsResponse` | 422 | `ANALYTICS`/`HEATMAPS` |
| POST | `/api/v1/platform/tenants` | operator | cross-tenant | `OnboardTenantCommand` | `TenantMetaResponse` | 401,403,422 | `MULTI_TENANCY` |
| GET | `/api/v1/platform/tenants` | operator | cross-tenant | `ListTenantsQuery` | `TenantListResponse` | 401,403 | `MULTI_TENANCY` |
| GET | `/api/v1/games/live` | public | optional (none: every campus) | — | `LiveGamesResponse` | — | `GAMEPLAY` §11a |
| GET | `/api/v1/arcade` | public | none | — | `ArcadeResponse`: the server's clock, the week's game on top, whether the Daily is on, and the shelf in order, each with its words and, only when it can be played, its address | — | the arcade in the iPhone app; the site's `/arcade` is drawn from the same function ([IOS.md](IOS.md) §1j) |
| GET | `/api/v1/arcade/adults` | optional | none | — | `ArcadeAdultsResponse` `{shelf}`: the covers the public arcade leaves out, for an account that counts as 18 or over. Anyone else gets an empty list and no reason. The iPhone app gets only games whose `app` switch is on, under their name there (ADR-0062). `no-store` | 429 | ADR-0050 |
| GET | `/api/v1/quad/war` | public | the reader's campus | — | `gameplay.WarResponse` `{war}`: the board before its newest placements (3,000 at most) and then each of them, as cells and colors. `war` is null for a visitor with no campus, and until the board is six tenths painted with 400 placements. No names, no times, and no cell a moderator ever rolled back. `no-store`; made again every five minutes | 429 | ADR-0061 |
| GET | `/api/v1/schools` | public | none | `q` | `SchoolsResponse` | 429 | `MULTI_TENANCY` §14a |
| GET | `/api/v1/schools/{slug}` | public | none | — | `SchoolResponse` | 404 | `MULTI_TENANCY` §14a |
| POST | `/api/v1/schools/interest` | public | none | `{ school, email, notify }`⁵ | `202 { status: 'sent' }` | 404,409,422,429,503 | `MULTI_TENANCY` §14a |
| POST | `/api/v1/schools/interest/confirm` | public | none | `{ token }` | `SchoolResponse` | 409 | `MULTI_TENANCY` §14a |
| POST | `/api/v1/schools/interest/unsubscribe` | public | none | `{ token }` | `{ status: 'unsubscribed' }` | 422 | `PRIVACY` |
| GET | `/api/v1/rivalry` | public | none (every campus) | — | `RivalryResponse` (empty `campuses` unless two or more campuses scored this week) | 429 | `LEADERBOARDS` §14 |
| POST | `/api/v1/email/unsubscribe?token=` | public | none | the signed token in the query or `{ token }`; also accepts the RFC 8058 one-click form post (`List-Unsubscribe=One-Click`), which needs no JSON and no origin | `{ status: 'unsubscribed', kind: 'rival' \| 'weekly' \| 'release' \| 'offer' }` (`release` withdraws `consents.releaseEmail`, `NOTIFICATIONS` §13) | 422 (not a token this server signed), 429 (30 per 10 minutes per token) | `NOTIFICATIONS` §12 |
| GET | `/api/v1/email/unsubscribe?token=` | public | none | — | 302 to `/unsubscribe?token=` (a mail app that opened the one-click address) | — | `NOTIFICATIONS` §12 |
| GET | `/api/v1/staff/schools` | admin | cross-tenant | — | `StaffSchoolsResponse` | 401,403 | `MULTI_TENANCY` §14a |
| PATCH | `/api/v1/staff/schools/{slug}` | admin | cross-tenant | `UpdateSchoolCommand` | `{ school: StaffSchool }` | 401,403,404,409,422 | `MULTI_TENANCY` §14a |
| POST | `/api/v1/staff/schools/{slug}/merge` | admin | cross-tenant | `{ into }` | `{ school: StaffSchool }` | 401,403,404,409,422 | `MULTI_TENANCY` §14a |
| POST | `/api/v1/staff/schools/{slug}/notify-launch` | admin | cross-tenant | — | `{ sent, failed }` | 401,403,404,409 | `MULTI_TENANCY` §14a |
| GET | `/healthz` | public | none | — | `HealthResponse` | — | `OBSERVABILITY` |
| GET | `/readyz` | public | none | — | `ReadinessResponse` | 503 | `OBSERVABILITY` |

### 12a. Afterclass account endpoints

These belong to the Afterclass account, not to a game: they answer on the platform host and on every game host, for the signed-in player's university (`docs/adr/0011-afterclass-platform-layer.md`). All require a session (401 otherwise); every write is checked against the `Origin` and decided on the server, whatever the page showed. DTO names are in `@quad/core` `platform`. A username in a path is the public username, never an internal id. The Quad profile endpoints (`/api/v1/profiles/…`) are gone; `GET /api/v1/players/{username}` replaces them.

**A name first.** Every account is created under a name nobody chose: `user_` and ten hex digits (six after a clash), `platform.PLACEHOLDER_HANDLE`. Until its player picks one (`PATCH /api/v1/account` with `handle`), the account plays nothing and is shown to nobody:

- **Every write is refused** with 409 `CONFLICT` and `details.reason: 'name_required'`, on the platform host and on every game host, by one check that runs before any route's own handler (`apps/api/src/platform/name-first.ts`). A new route is covered without doing anything. Reads are not touched. Four kinds of write go through, and none of them plays, spends, earns or is seen by another player:
  - signing in and out, and first run: `/api/v1/auth/*`, `/api/v1/account/onboarding/*`;
  - the account's own settings, because saying no never waits for a name: `PATCH` and `DELETE /api/v1/account`, `/api/v1/account/phone` and `/verify` (`DELETE` takes the number back), `/api/v1/notifications/preferences`, `/api/v1/push`, `/push/here` and `/push/leave`, `/api/v1/feed/me` and `/feed/reset`;
  - what a mailed link or a shop's own link does, where the token is what is checked and not who is signed in: `/api/v1/email/unsubscribe`, `/api/v1/schools/interest` with `/confirm` and `/unsubscribe`, `/api/v1/partners/plan/{token}/*`;
  - the counters every page sends, which name nobody: `/api/v1/views`, `/api/v1/views/left`, `/api/v1/visits`, `/api/v1/app/installed`.
- **First run cannot end** on that name: `POST /api/v1/account/onboarding/complete` answers the same 409.
- **Nobody is shown it.** Player search and the crew finder leave the account out, `GET /api/v1/players/{handle}` answers 404 for it, and an account that played under that name before this rule is left off the feed's cards and the boards until it picks one. The name alone decides: an account that finished first run under it is hidden too, and `user_friendly` is not.
- **The shape is reserved.** A player cannot pick a name that looks like one (422); `user_friendly` is fine.
- A load-test account (`TESTING.md` "Synthetic accounts") never picks a name and is not held to this: nothing it does is shown anywhere.

The pages send such an account back to first run (`FRONTEND.md` §9b); this rule is what holds when a page does not.

| Method | Path | Request | Response | Main errors |
| --- | --- | --- | --- | --- |
| GET | `/api/v1/account` | — | `AccountResponse` (own card, tickets, unread count, privacy, consents, mail switches, guild; `market: true` where the market is open to this player, so the shop shows its counter; `canStartOver: true` on a private test site only, `DEPLOYMENT` §6a) | 401 |
| PATCH | `/api/v1/account` | `UpdateAccountCommand` (`mail: { rivalEmail?, rivalInbox?, weeklyEmail?, offers? }` turns rival and weekly mail, and membership and checkout messages, off or on, `NOTIFICATIONS` §12, §15; `graduationYear`, `ageLine: true` (went past the line that Afterclass is 18 and over, ADR-0059; changes no answer about age, and can't be taken back), `adult` (the age answer; `false` also deletes the Instagram handle) and `instagram` (a handle, or `null` to remove it), `PROFILES` §5a; `look: { color?, card? }`, a name to set it or `null` to take it off, `PROFILES` §5b) | `AccountResponse` (with `details: { graduationYear, age, ageLine, instagram }`; `age` is what the account counts as) | 403 (`{reason: 'adult_required'}`: an Instagram handle on an account that does not count as 18 or older; `{reason: 'plus_required'}`: setting a look without Afterclass+), 409 (username taken), 422 (also an unknown mail switch, a year first run does not offer, a handle Instagram would not accept, a color or card that is not on the list) |
| DELETE | `/api/v1/account` | `{ confirm }`: the player's own username (`PRIVACY` §6, `AUTHENTICATION` §16) | 204; the account is deleted, every session ended and the session cookie cleared. Cannot be undone | 401,422,429,503 (an open checkout could not be closed, or Afterclass+ could not be cancelled: nothing deleted) |
| POST | `/api/v1/auth/signout-all` | — | — | 401 |
| GET | `/api/v1/players?q=` | 2 to 24 characters of a username | `PlayerSearchResponse` (cards and how you stand with each) | 422, 429 |
| GET | `/api/v1/players/{username}` | — | `PlayerProfile` (limited to the card when the owner's privacy says so) | 404 |
| GET | `/api/v1/friends` | — | `FriendsResponse` (friends, incoming, outgoing, blocked) | — |
| POST | `/api/v1/friends/requests` | `{handle}` | 201 `{status:'pending'}` or 200 `{status:'friends'}` when they had already asked | 403, 404, 409, 429 |
| POST | `/api/v1/friends/requests/{username}/accept` | — | — | 404 |
| DELETE | `/api/v1/friends/requests/{username}` | — (declines theirs or cancels yours) | — | 404 |
| DELETE | `/api/v1/friends/{username}` | — | — | 404 |
| POST | `/api/v1/friends/{username}/invite` | `{gameId}` | 201, or 200 `{status:'already'}` (one per friend, per game, per day) | 403, 404 |
| PUT, DELETE | `/api/v1/blocks/{username}` | — | — | 404 |
| GET | `/api/v1/guilds?q=` | optional search | `GuildsResponse` (list, your guild, your invitations, founding cost, how a week is scored) | — |
| POST | `/api/v1/guilds` | `CreateGuildCommand` | 201 `{slug}` | 409 (name or tag taken, already in a guild, not enough tickets), 422 (including an emblem color the guild's level has not unlocked) |
| GET | `/api/v1/guilds/{slug}` | — | `GuildDetail` (requests, invitations and the log only for those allowed to see them). `progression`: `{ xp, level, nextLevelXp, streak, challenge: { target, members, met }, weeks: [{ weekStart, score, rank, challengeMet }] (last 12 closed weeks, newest first), podiums }`; `trophies` holds `{ kind: 'event', event, title, rank, at }` and `{ kind: 'week', rank, at }` (a top-three closed week, `at` its Monday). See `LEADERBOARDS.md` §13 | 404 |
| PATCH | `/api/v1/guilds/{slug}` | `UpdateGuildCommand` | — | 403, 409, 422 (including an emblem color above the guild's level) |
| DELETE | `/api/v1/guilds/{slug}` | — (owner disbands) | — | 403 |
| POST | `/api/v1/guilds/leave` | — | — | 409 (an owner with members hands the guild over first) |
| POST | `/api/v1/guilds/{slug}/join` | — (open guild, or accepting an invitation; 404 when a block stands between the player and the guild's owner) | — | 403, 404, 409 (full, already in a guild) |
| POST, DELETE | `/api/v1/guilds/{slug}/requests` | — (ask to join, take the request back; 404 under the same block) | — | 403, 404, 409, 429 |
| POST, DELETE | `/api/v1/guilds/{slug}/requests/{username}[/accept]` | — (officers answer a request) | — | 403, 404, 409 |
| POST | `/api/v1/guilds/{slug}/invites` | `{handle}` (a friend of the inviter, or a player at this university who turned on "looking for a guild", `PAIRING.md`) | — | 403, 404, 409, 429 |
| GET, PUT | `/api/v1/pairing/guild` | PUT `{on: boolean}` ("looking for a guild", off by default) | `GuildSeekingResponse`: `{on, lookbackDays, guilds?: [{guild, sharedDays, sharedGames}]}`, guilds with an open seat, best schedule match first (`PAIRING.md`) | 409 (turning it on while in a guild), 422 |
| GET | `/api/v1/guilds/{slug}/recruits` | — (the owner, or an officer who may invite) | `GuildRecruitsResponse`: `{recruits: [{card, sharedDays, sharedGames}], lookbackDays}`; empty while the guild is full | 403, 404 |
| GET, POST, DELETE | `/api/v1/pairing/duo` | POST `{mode}` (a game id) | `DuoStatus`: `off`, `idle` (`timedOut` once), `waiting` (`since`, `expiresAt`) or `paired` (`partner` card). Off unless the reward table's `pairing.duo` is 1 (`PAIRING.md`) | 404 (off), 422 |
| DELETE | `/api/v1/guilds/{slug}/invites[/{username}]` | — (decline yours, or take one back) | — | 403, 404 |
| DELETE | `/api/v1/guilds/{slug}/members/{username}` | — | — | 403, 404 |
| PUT | `/api/v1/guilds/{slug}/members/{username}/role` | `{role}` (owner only) | — | 403, 404, 422 |
| POST | `/api/v1/guilds/{slug}/transfer` | `{handle}` (owner only) | — | 403, 404 |
| POST | `/api/v1/reports/content` | `ReportContentCommand` (a player, a guild or a shop item) | 202 | 404, 422, 429 |
| GET | `/api/v1/notifications` | — | `NotificationsResponse`; each entry carries its `line` (words, room, where it leads: `inboxLine` in `@quad/core`), so every client reads the same | — |
| POST | `/api/v1/notifications/read` | `{ids?}` (all when omitted) | — | — |
| GET | `/api/v1/staff/reports` | — (moderators) | report queue, each with Sentinel's suggestion and its policy version | 403 |
| POST | `/api/v1/staff/reports/{id}` | resolution (moderators) | — | 403, 404 |
| GET | `/api/v1/staff/second-look` | — (admins) | decided reports for a blind second look | 403 |
| POST | `/api/v1/staff/second-look/{id}` | `{look}` (admins) | — | 403, 404, 409, 422 |
| POST | `/api/v1/staff/guilds/{slug}/{action}` | `suspend`, `restore` or `disband` (moderators; written to the audit log) | — | 403, 404 |

No response on this list carries an email address, a phone number or another player's ticket balance.

¹ *Public vs participant on read endpoints depends on the read-only-viewing decision `P-Q-2` (`MULTI_TENANCY.md`); if read-only is disabled, these require `participant`.*
² *Snapshot may use an efficient/binary encoding for the initial paint (shape owned by `RENDERING.md`); it is the documented non-JSON exception.*
³ *`CanvasLifecycleCommand` covers create/activate/freeze/archive transitions, each producing the corresponding lifecycle event (`EVENT_SOURCING.md` §7); destructive deletion is not offered.*
⁵ *School requests ("Add your school"). `school` is a slug from the search, or `{ name }` for a school that is not listed. No account is needed. The answer is the same `202` whether the address is new, waiting for confirmation or already counted, so it cannot be used to learn who registered; only a fault in the request itself is refused (not a university address `422`, an address from another school `422`, a school that already plays `409`). The email address and both tokens (confirm: 64 hex characters, valid 24 hours until used; unsubscribe: `<id>.<signature>`) travel only in the mailed links and in these request bodies. They are never part of a response or a log line. `count` in `SchoolView` is the number of confirmed addresses; `threshold` is when staff review a school, not a launch promise. Budgets: reads 600/min and requests 20/10 min per IP, 5 requests/hour per address, confirm and unsubscribe 30/10 min per IP. Approving a school changes no tenant: `launchSheet` in the staff answer is text for a person to apply.*

⁶ *Signed out, only the `university` scope of a board marked `public` can be read; the university is the game host's, or `?university=<slug>` on the platform host. Every other board and scope needs an account and reads that account's university.*

### 12.1 Afterclass: tickets, shop and locker

These run on the Afterclass account, not on one game. "Own university" means the caller's account tenant; the shop also answers signed-out visitors with the first-party catalog. Commands marked ⁴ require an `Idempotency-Key` header (§9). `409` bodies carry `error.details.reason`. Rules and flows: `ECONOMY.md`.

| Method | Path | Auth | Tenant scope | Request DTO | Response DTO | Main errors | Owner doc |
| --- | --- | --- | --- | --- | --- | --- | --- |
| GET | `/api/v1/wallet` | participant | own university | — | `WalletResponse` | 401 | `ECONOMY` |
| GET | `/api/v1/wallet/history` | participant | own university | `before`, `limit` | `WalletHistoryResponse` | 401,422 | `ECONOMY` |
| GET | `/api/v1/shop` | public | own university, else the host's | — | `ShopResponse` | 429 | `ECONOMY` |
| POST | `/api/v1/shop/{itemId}/buy` ⁴ | participant | own university | `BuyItemCommand` | `BuyItemResponse` (201) | 401,404,**409** (`owned`, `sold_out`, `earned_only`, `refunded`, `price_changed`, `insufficient`, `checkout_open`: a store checkout of yours that brings this item is open),410,422,429 | `ECONOMY` |
| GET | `/api/v1/locker` | participant | own university | — | `LockerResponse` | 401,404 | `ECONOMY` |
| PUT | `/api/v1/locker/equipped/{slot}` | participant | own university | `EquipItemCommand` | `LockerResponse` | 401,404,409 (`listed`: on the market),422,429 | `ECONOMY` |
| DELETE | `/api/v1/locker/equipped/{slot}` | participant | own university | — | `LockerResponse` | 401,404,429 | `ECONOMY` |
| POST | `/api/v1/staff/tickets` ⁴ | admin | own university | `AdjustTicketsCommand` | `AdjustTicketsResponse` | 401,403,404,409,422,429 | `ECONOMY` |
| POST | `/api/v1/staff/refunds` | admin | own university | `RefundItemCommand` | `RefundItemResponse` | 401,403,404,**409** (`not_bought`, `nothing_paid`),422,429 | `ECONOMY` |
| GET | `/api/v1/staff/ledger` | admin | own university | `handle`, `before`, `limit` | `StaffLedgerResponse` | 401,403,404,422 | `ECONOMY` |
| GET | `/api/v1/streak` | participant | own university | — | `StreakResponse` | 401,429 | `RETENTION` |
| POST | `/api/v1/streak/freezes` ⁴ | participant | own university | `{expectedPrice?}` (refusal only: the charge is always the server's price) | `BuyFreezeResponse` (201) | 401,**409** (`full`, `insufficient`, `price_changed`),422,429 | `RETENTION` |

No endpoint takes or returns money: tickets have no cash value and there is no payment path (`ECONOMY.md` §1). `410` uses the error code `NOT_FOUND`; the status is what tells an item that is not on sale (retired, past its last day, or before its first) from an unknown one.

### 12.2 Afterclass: phone and text messages

A verified phone and consent to texts are separate: verifying turns nothing on, and each kind of text has its own switch that starts off. Rules, limits, costs and the provider: `NOTIFICATIONS.md`. With no provider configured the phone endpoints answer `503` and store nothing.

| Method | Path | Auth | Tenant scope | Request DTO | Response DTO | Main errors | Owner doc |
| --- | --- | --- | --- | --- | --- | --- | --- |
| POST | `/api/v1/account/phone` | participant | own university | `{phone}` (a US number, the caller's own) | `NotificationPreferencesResponse` | 401,409 (a number is already on the account; the number is on the stop list),422,429,502,503 | `NOTIFICATIONS` |
| POST | `/api/v1/account/phone/verify` | participant | own university | `{code}` | `NotificationPreferencesResponse` | 401,409 (number on another account),422 (wrong or expired code),429 | `NOTIFICATIONS` |
| DELETE | `/api/v1/account/phone` | participant | own university | — (also turns every switch off) | `NotificationPreferencesResponse` | 401,429 | `NOTIFICATIONS` |
| GET | `/api/v1/notifications/preferences` | participant | own university | — | `NotificationPreferencesResponse` | 401 | `NOTIFICATIONS` |
| PUT | `/api/v1/notifications/preferences` | participant | own university | `UpdateNotificationPreferencesCommand`; turning a switch on needs `consent: true` and the `disclosure` version shown | `NotificationPreferencesResponse` | 401,409 (no verified phone; the number replied STOP; the disclosure changed),422,429,503 | `NOTIFICATIONS` |
| GET | `/api/v1/t/{code}` | public | — | — | 302 to a path on our own site; records the first open | 429 | `NOTIFICATIONS` |
| GET | `/api/v1/staff/texts/stats` | admin | own university | `days` (1–90) | `StaffTextStatsResponse` (counts only) | 401,403 | `NOTIFICATIONS` |
| POST | `/api/v1/texts/webhook/telnyx` | provider signature (Ed25519 over `<timestamp>\|<body>`) | — | delivery receipts, STOP, START, HELP | `{received}` | 401 (signature),422,429,503 | `NOTIFICATIONS` |

No response carries a phone number back in full, and no endpoint accepts anyone's number but the caller's own.

### 12.3 Afterclass: events

Free competitions inside the caller's university. Where an event stands (`state`) is derived on the server from its stored times and the server clock on every response. A draft answers `404` to anyone who is not staff. Refusals to enter carry `error.details.reason`. Rules: `EVENTS.md`.

| Method | Path | Auth | Tenant scope | Request DTO | Response DTO | Main errors | Owner doc |
| --- | --- | --- | --- | --- | --- | --- | --- |
| GET | `/api/v1/events` | participant | own university | — | `EventsResponse` (upcoming, live, past) | 401,429 | `EVENTS` |
| GET | `/api/v1/events/{slug}` | participant | own university | — | `EventDetail` (rules, entrants, standings or bracket, results, what the caller may do) | 401,404,429 | `EVENTS` |
| POST | `/api/v1/events/{slug}/enter` | participant | own university | `EnterEventCommand`: `{code?}`, an access code for an invite-only event (a guild event enters the caller's guild) | `{entered: true}` (201) | 401,**403** (`not_officer`, `too_new`, `not_played`, `code_required`, `code_invalid`, `code_expired`),404,**409** (`not_open`, including a bracket already drawn; `entered`, `no_guild`, `full`, `code_used_up`),422,429 (also: more than 10 code tries in 10 minutes) | `EVENTS` §3a |
| DELETE | `/api/v1/events/{slug}/enter` | participant | own university | — | `{entered: false}` | 401,403,404,409 (registration closed or bracket drawn),429 | `EVENTS` |
| GET | `/api/v1/staff/events` | moderator | own university | — | `StaffEventsResponse` (drafts included; `paidEventsEnabled` is always `false`) | 401,403 | `EVENTS` |
| POST | `/api/v1/staff/events` | admin | own university | `StaffEventCommand` | `{slug}` (201) | 401,403,409,**422** (`paid_events_disabled` for any entry fee or cash prize other than 0; a removed prize item; a bracket prize for a place a bracket cannot decide) | `EVENTS` |
| PATCH | `/api/v1/staff/events/{slug}` | admin | own university | `StaffEventCommand` (the whole definition; drafts only) | `{slug}` | 401,403,404,409,422 | `EVENTS` |
| POST | `/api/v1/staff/events/{slug}/publish` | admin | own university | — | `{status}` | 401,403,404,409 | `EVENTS` |
| POST | `/api/v1/staff/events/{slug}/cancel` | admin | own university | `{reason}` | `{status}` (a draft cancelled before publishing stays hidden from players) | 401,403,404,409 (results are final),422 | `EVENTS` |
| POST | `/api/v1/staff/events/{slug}/entries/{entryId}` | moderator | own university | `{status: "disqualified" \| "forfeit" \| "registered", note}` | `{status}` | 401,403 (also: the caller is in the event),404,409 (also: putting back into a full event),422 | `EVENTS` |
| POST | `/api/v1/staff/events/{slug}/matches/{round}/{slot}` | moderator | own university | `{winner, scoreA?, scoreB?}` (`winner` is an entry id) | `{reported, done}` | 401,403 (also: the caller is in the event),404,409 (not ready; too late to correct),422 | `EVENTS` |
| POST | `/api/v1/staff/events/{slug}/finalize` | moderator | own university | — | `{status: "completed", already}`; safe to repeat | 401,403 (also: the caller is in the event),404,409 (not over; bracket not started or unfinished; cancelled) | `EVENTS` |
| GET | `/api/v1/staff/events/{slug}/codes` | moderator | own university | — | `StaffEventCodesResponse` (uses, cap, expiry, revoked; never the codes) | 401,403,404 | `EVENTS` §3a |
| POST | `/api/v1/staff/events/{slug}/codes` | moderator | own university | `StaffEventCodeCommand`: `{maxUses, expiresAt}` | `StaffEventCodeCreated` (201): the only response that carries the code | 401,403,404,409 (not invite-only; over; 200 codes already),422 | `EVENTS` §3a |
| POST | `/api/v1/staff/events/{slug}/codes/{id}/revoke` | moderator | own university | — | `{revoked: true}`; safe to repeat | 401,403,404 | `EVENTS` §3a |

No endpoint takes an entry fee or pays a cash prize, and none exists to withdraw anything: prizes are tickets and catalog items.

### 12.3a Afterclass: RPS

Brackets of rock, paper, scissors with commit-reveal moves, a spectator stream and free predictions (`RPS.md`). Until RPS is released on the caller's campus, `GET /api/v1/rps` answers `{open: false}` and every other route `404` (`not_released`). Another campus's tournament or match answers `404`.

| Method | Path | Auth | Tenant scope | Request DTO | Response DTO | Main errors | Owner doc |
| --- | --- | --- | --- | --- | --- | --- | --- |
| GET | `/api/v1/rps` | participant | own university | — | `RpsHome` (open, tournaments, your prediction record) | 401,429 | `RPS` |
| GET | `/api/v1/rps/predictions` | participant | own university | — | `PredictionRecord` (points, correct, settled, history) | 401,404,429 | `RPS` §6 |
| GET | `/api/v1/rps/tournaments/{id}` | participant | own university | — | `RpsTournamentView` (bracket, standing, your match, live matches, your calls) | 401,404,429 | `RPS` §4 |
| POST | `/api/v1/rps/tournaments/{id}/join`, `/leave` | participant | own university | — | `{joined}` | 401,404,409 (`not_open`, `full`),429 | `RPS` §4 |
| POST | `/api/v1/rps/matches/{id}/commit` | participant (a seat) | own university | `{round, commit}` (64 hex) | `{match}` (your seat's view) | 401,403 (not your match),404,409 (`phase`, `stale`, `already`, `done`, `bad_commit`),422,429 | `RPS` §3 |
| POST | `/api/v1/rps/matches/{id}/reveal` | participant (a seat) | own university | `{round, move, salt}` | `{match}` | 401,403,404,409 (`bad_reveal` and the above),422,429 | `RPS` §3 |
| POST | `/api/v1/rps/matches/{id}/forfeit` | participant (a seat) | own university | — | `{match}` | 401,403,404,409,429 | `RPS` §2 |
| POST | `/api/v1/rps/matches/{id}/predict` | participant (not a seat) | own university | `{pick: 0 \| 1}` | `{matchId, pick}` | 401,404,409 (`own_match`, `closed`, `already`),422,429 | `RPS` §6 |
| GET | `/api/v1/rps/tournaments/{id}/stream` | participant | own university | — | `text/event-stream` of `RpsFrame` (`hello`, `match`, `bracket`, `spectate`) | 401,404,429 | `RPS` §5 |
| POST | `/api/v1/staff/rps/tournaments` | moderator | own university | `{bestOf}` (1, 3, 5, 7, 9) | `{id}` (201) | 401,403,404,422 | `RPS` §4 |
| POST | `/api/v1/staff/rps/tournaments/{id}/start` | moderator | own university | — | `{started: true}` | 401,403,404,409 (`not_open`, `too_few`) | `RPS` §4 |

No RPS route moves, buys, grants or redeems prediction points (ADR-0027).

### 12.3a2 Afterclass: the campus bracket

A field of campus things voted down to one, a round a campus day (`BRACKET.md`). Until the game is on at the campus, every player route answers `404`. A signed-in player reads and votes at their own campus. A visitor may read a campus named by slug (`campus`).

| Method | Path | Auth | Tenant scope | Request DTO | Response DTO | Main errors | Owner doc |
|---|---|---|---|---|---|---|---|
| GET | `/api/v1/bracket` | participant, or a visitor with `?campus=` | own or named university | — | `BracketView` (none, soon, voting or done; a matchup's split only once it is closed or the caller has voted on it) | 404,429 | `BRACKET` §2 |
| POST | `/api/v1/bracket/vote` | participant | own university | `{id, round, slot, entry}` | `BracketVoteResponse` (the matchup with its split, and how many of today's are left) | 401,404,409 (`closed`, `voted`),422,429 | `BRACKET` §2, §4 |
| GET | `/api/v1/staff/bracket` | moderator | own university | — | `{brackets: StaffBracket[], released}` | 401,403 | `BRACKET` §6 |
| POST | `/api/v1/staff/bracket` | admin | own university | `{title, startDay, entries: [{name, color?}]}` | `StaffBracket` (201, a draft) | 401,403,422 | `BRACKET` §1 |
| POST | `/api/v1/staff/bracket/{id}/publish` | admin | own university | — | `StaffBracket` | 401,403,404,409 (`late`, `not_draft`, `busy`) | `BRACKET` §1 |
| DELETE | `/api/v1/staff/bracket/{id}` | admin | own university | — | 204 | 401,403,404,409 (`started`) | `BRACKET` §1 |

### 12.3a3 Afterclass: Valentine

Fourteen days of cards, then one match (`VALENTINE.md`). While the game is off or out of season at the campus, every player route but `leave` answers `404`: what a player gave can always be taken back. Everything is at the caller's own campus.

| Method | Path | Auth | Tenant scope | Request DTO | Response DTO | Main errors | Owner doc |
|---|---|---|---|---|---|---|---|
| GET | `/api/v1/valentine` | participant, or a visitor | own university; a visitor gets the season alone | — | `ValentineView`. A visitor, an account with no age answer and one under 18 get the phase, the season, `standing` and, until the games end, when the campus day turns (`turnsAt`) only. A player gets the open rounds, the survey, their own answers and entry, and once the campus is paired their `match`: the partner's username, character, chosen contact, the counts and up to three shared picks, or why there is none | 404,429 | `VALENTINE` §5, §6 |
| POST | `/api/v1/valentine/answer` | participant, 18 or older | own university | `{card, option, had?}` (`had`: how much the page knew they had given) | `AnswerResponse` (their answers, and the split once ten players answered the card); the first answer stands | 401,403,404,409 (the day has not opened: `early`; the games are over; the player left after the page loaded: `left`),422,429 | `VALENTINE` §3, §5, §6 |
| POST | `/api/v1/valentine/ride` | participant, 18 or older | own university | `{picks: [eight options, in order], had?}` | `RideResponse` (their answers, and `counted`: false when an earlier ride stands and this one changed nothing); stored whole or not at all | 401,403,404,409 (the day has not come: `early`; the games are over; `left`),422,429 | `VALENTINE` §3a |
| POST | `/api/v1/valentine/join` | participant, 18 or older | own university | `{gender, into, goal, contact: {kind, value}, shown: true, had?}` | `ValentineView`; again to change it, until the games are over | 401,403,404,409 (the games are over; `left`),422 (with the sentence to show; `shown` missing),429 | `VALENTINE` §5 |
| POST | `/api/v1/valentine/leave` | participant | own account | — | 204; deletes their answers, entry and match in every season, whether or not the game is on | 401,429 | `VALENTINE` §5 |
| GET | `/api/v1/staff/valentine` | moderator | own university | — | `ValentineDesk` (counts, and how the pairing went; no names) | 401,403 | `VALENTINE` §8 |

### 12.3a4 Afterclass: Blackout

The launch week's event: every hall starts dark and whoever shows up lights it (`BLACKOUT.md`). Until it is on, and at a campus with none, every route answers `404`. A signed-in player reads and picks at their own campus. A visitor may read a campus named by slug (`campus`).

| Method | Path | Auth | Tenant scope | Request DTO | Response DTO | Main errors | Owner doc |
|---|---|---|---|---|---|---|---|
| GET | `/api/v1/blackout` | participant, or a visitor with `?campus=` | own or named university | — | `BlackoutView` (soon, on or over; each side's players and lit windows; `mine` only for a signed-in player) | 404,429 | `BLACKOUT` §2 |
| POST | `/api/v1/blackout/side` | participant | own university | `{zone}` | `BlackoutView` | 401,404,409 (`picked`, `over`),422,429 | `BLACKOUT` §3 |

### 12.3b Afterclass: the daily game

Five prompts a day, scored by how rare each answer is and settled at the campus's midnight (`DAILY.md`). Until the game is on at the campus, every route answers `404`. A signed-in player plays at their own campus. A visitor names a campus by slug (`campus`) and holds a guest token (`guest`, 32 URL-safe characters, minted by `start`); there is no default campus.

| Method | Path | Auth | Tenant scope | Request DTO | Response DTO | Main errors | Owner doc |
| --- | --- | --- | --- | --- | --- | --- | --- |
| GET | `/api/v1/daily` | participant, or a visitor with `?campus=` (and `&guest=`) | own or named university | — | `DailyState` (closed, ready, playing with the open prompt, or done with the result) | 404,429 | `DAILY` §1 |
| POST | `/api/v1/daily/start` | participant, or a visitor with `{campus, guest?}` | own or named university | `{source?, medium?}`: the tags of the link the page was opened with, counted once for a new game (`DAILY` §8) | `DailyState`, plus `guestToken` when a visitor's game was just made | 404,429 | `DAILY` §1, §5 |
| POST | `/api/v1/daily/answer` | participant, or a visitor with `{campus, guest}` | own or named university | `{position, text}` | `DailyAnswerResponse` (the listed answer it was read as, whether it was late, the next state) | 404,409 (`not_open`: not the open prompt),422,429 | `DAILY` §1–§2 |
| POST | `/api/v1/daily/claim` | participant | own university | `{guest}` | `DailyState` | 401,404 (no guest game today),409 (already played),422 | `DAILY` §5 |
| POST | `/api/v1/daily/shared` | participant | own university | `{day?}` (an earlier day of the player's own; today without it) | 204 | 401,404 | `DAILY` §8 |
| GET | `/api/v1/daily/results/{day}` | participant | own university | — | `DailyResult` (the caller's own game that day) | 401,404 | `DAILY` §3 |
| GET | `/api/v1/daily/days/{day}` (`latest` for the last settled day) | participant | own university | — | `DailyDayView` (each prompt and the count behind each answer; no names) | 401,404 (not settled) | `DAILY` §7 |
| GET | `/api/v1/daily/board` | participant | own university | `?scope=campus\|friends\|crew&day=` | `DailyBoard` | 401,404,422 | `DAILY` §7 |
| GET | `/api/v1/staff/daily/prompts` | moderator | own university | `?status=` `&limit=` (200, at most 500) | `{prompts, counts, bank}` (`counts` is the whole bank by status, whatever the list shows; the bank counts approved prompts by kind and the days they fill) | 401,403,404,422 | `DAILY` §6 |
| POST | `/api/v1/staff/daily/prompts` | admin | own university | `{prompts: DailyPromptDraft[]}`, 1 to 200, in a body of up to 1 MiB (a draft lists up to 400 answers) | `{ids}` (201) | 401,403,404,413,422 | `DAILY` §6 |
| POST | `/api/v1/staff/daily/prompts/{id}/status` | admin | own university | `{status}` (draft, approved, retired; `proven` is set only by the check) | `{status}` | 401,403,404,409 (`too_few_answers`, `ran`),422 | `DAILY` §6 |
| POST | `/api/v1/staff/daily/prompts/{id}/reuse` | admin | own university | — | `{id}` of the new draft (201) | 401,403,404,409 (`not_proven`, `waiting`) | `DAILY` §6 |
| GET | `/api/v1/staff/daily/proven` | admin | own university | — | `{prompts: DailyPromptDraft[]}`: every proven prompt, up to 5,000 | 401,403,404 | `DAILY` §6 |
| GET | `/api/v1/staff/daily/days` | moderator | own university | `?days=` (1 to 60, default 7) | `{days: DailyDayCounts[]}` | 401,403,404 | `DAILY` §8 |
| GET | `/api/v1/staff/daily/reviews` | moderator | own university | — | `{reviews: DailyReviewRow[]}`, each with its prompt's listed `answers` | 401,403,404 | `DAILY` §6 |
| POST | `/api/v1/staff/daily/reviews` | moderator | own university | `{promptId, typed, answerId? \| label?}` (neither dismisses) | `{accepted, rescored}` | 401,403,404,409 (`listed`; `full`: that answer holds 20 spellings, or the prompt 400 answers),422 | `DAILY` §6 |

### 12.3b-1 Afterclass: head-to-head games

Two players, a match a minute or two long (`DUELS.md`). The queue and the match run over a socket (`WEBSOCKETS.md` §29); REST answers the lobby only.

| Method | Path | Auth | Tenant scope | Request DTO | Response DTO | Main errors | Owner doc |
| --- | --- | --- | --- | --- | --- | --- | --- |
| GET | `/api/v1/duels/{game}` | signed in | own university | — | `DuelHome` `{open, color, rating, tier, next, played, won, lost, streak, lastTier, seasonEnds, today}`: `open` false while the game is off or not offered here; `next` is the next lobby up and how far away it is; `lastTier` is the best lobby of the last month played in, or null; `seasonEnds` is when this month's rank ends; `today` is the game's rule for the day, null before a first match. `no-store` | 401,404 (no such game),429 | `DUELS` §3 |
### 12.3b-2 Afterclass: party rooms

Several phones in one room (`PARTY.md`). Until rooms are on, every route answers `404` (`not_released`). Every route needs a signed-in player; a room is found only by players of its campus, and a wrong code, another campus's room, a room the caller was removed from and a room holding a player blocked either way all answer the same `404` (`no_room`).

| Method | Path | Who | Scope | Body | Returns | Errors | Doc |
|---|---|---|---|---|---|---|---|
| GET | `/api/v1/party` | participant | own university | — | `PartyHome` (`open`, and the open rooms the caller is in) | 401,429 | `PARTY` §1 |
| POST | `/api/v1/party/rooms` | participant | own university | — | `{code}` (201) | 401,404,409 (`no_code`),429 | `PARTY` §1 |
| GET | `/api/v1/party/rooms/{code}` | participant | own university | — | `{in: true, room: RoomView}` for a member, `{in: false, door: RoomDoor}` otherwise | 401,404,429 | `PARTY` §2 |
| POST | `/api/v1/party/rooms/{code}/join` | participant | own university | — | `{room}` | 401,404,409 (`full`),429 | `PARTY` §2 |
| POST | `/api/v1/party/rooms/{code}/leave` | member | own university | — | `{left: true}` | 401,403 (`not_in`),404 | `PARTY` §2 |
| POST | `/api/v1/party/rooms/{code}/remove` | host | own university | `{handle}` | `{room}` | 401,403 (`not_host`, `not_in`),404,422 | `PARTY` §2 |
| POST | `/api/v1/party/rooms/{code}/start` | host | own university | `{game}` | `{room}` | 401,403,404,409 (`playing`, `too_few`, `too_many`),422 (`unknown_game`) | `PARTY` §6 |
| POST | `/api/v1/party/rooms/{code}/stop` | host | own university | — | `{room}` | 401,403,404,409 (`no_game`) | `PARTY` §6 |
| POST | `/api/v1/party/rooms/{code}/move` | member | own university | `{move}` (the game's own shape) | `{room}` | 401,403,404,409 (`no_game`, `bad_move`),429 | `PARTY` §6 |
| POST | `/api/v1/party/rooms/{code}/wave` | member | own university | — | `{waved: true}` | 401,403,404,429 | `PARTY` §2 |
| GET | `/api/v1/party/rooms/{code}/stream` | member | own university | — | server-sent events of `RoomFrame` (`room`, `wave`, `gone`) | 401,403,404,429 | `PARTY` §4 |

### 12.3b-1a Afterclass: solo runs

A game one player plays alone for a score (`RUNS.md`). The score is never in a request: the server plays the run again from its log.

| Method | Path | Auth | Tenant scope | Request DTO | Response DTO | Main errors | Owner doc |
| --- | --- | --- | --- | --- | --- | --- | --- |
| GET | `/api/v1/runs/{game}` | signed in | own university | — | `RunHome` `{open, name?, nights?, best, today, color, words, top, gear?}`: `gear` `{coins, kit, reach}` in a game with a shop; `top` is today's five best, each player once; `name` is what the game is called where it was asked from, while it is open; `nights` `{tonight, beaten}`, in a game that differs each night, is which one tonight is and which the reader has scored on this month. A game with a ladder adds `rung`, how many are beaten this month, and a game with a rule of the day adds `day`, the campus day (`RUNS` §10). A game for adults that is on answers an account that may not play it with `{open: false, standing}`, `age` (never said) or `minor`, and nothing else of the game. `no-store` | 401,404 (no such game),429 | `RUNS` §5, ADR-0050 |
| POST | `/api/v1/runs/{game}` | signed in | own university | `{kind?}`: `plain` (the default) or, in a game with a shop, `kit` | 201 `RunDeal` `{id, seed, version, kind, kit}`, and `rung` in a game with a ladder (the server's choice, `RUNS` §9) and `day` in one with a rule of the day (§10): the last run of this game that was not finished is dropped | 400 (no such kind),401,403 (`reason` `age` or `minor`: a game for adults),404 (not open),429 | `RUNS` §1, §8 |
| POST | `/api/v1/runs/{game}/gear` | signed in | own university | `{item}` | `{gear}`: one level more of that upgrade, paid with what this game's runs earned | 400 (no such upgrade),401,403 (as above),404 (not open, or no shop),409 (`reason` `short` or `full`),429 | `RUNS` §8 |
| POST | `/api/v1/runs/{game}/{id}` | signed in, own run | own university | `{log}`: each touch as `[tick, ...numbers]`; 128 KB at most | `RunDone` `{score, before, place, of}`; a kit run is on no board and adds `{earned, gear}` | 401,403 (as above),404,409 (counted already),422 (`reason`: `version`, `late`, `log`, `unfinished`, `early`),429 | `RUNS` §2 |

### 12.3b-1a Afterclass: Common Ground

Two players, one camp, a day to a turn (`GROUND.md`). All of it is REST. Every answer is the whole `View`, so a page that was behind is right again after any call. While the game is off every route answers 404. Refusals carry `details.reason`: `day` (another day than the camp's), `turn` (not the step for that), `early` and `late` (a walk that could not be over yet, or came too long after dark), `bad`, `short` (they have not got what it costs). `no-store`.

| Method | Path | Auth | Tenant scope | Request DTO | Response DTO | Main errors | Owner doc |
| --- | --- | --- | --- | --- | --- | --- | --- |
| GET | `/api/v1/ground` | participant | own university | — | `View` `{open, now, best, at, looking, me, camp, over}`. `camp.options` is null until the answer is locked; `camp.partner` is a player card or the computer, and nothing else of theirs but their last promises and what is owed. `camp.places` names where one can gather, never what it is laid out from. Marks the bell line about this camp read | 401,404,429 | `GROUND` §4 |
| POST | `/api/v1/ground/find` | participant | own university | — | `View`: in a camp, or looking. The page asks again while it looks | 401,404,429 | `GROUND` §6 |
| POST | `/api/v1/ground/rest` | participant | own university | — | `View`: stops looking, or puts the ending away | 401,404,429 | `GROUND` §8 |
| POST | `/api/v1/ground/gather` | participant | own university | `{day, place}`: 0 or 1, the first when left out | `{clearing, day}`: what the evening's clearing is laid out from. The evening begins. A place once set out for stays the place | 401,404,409,422,429 | `GROUND` §3 |
| POST | `/api/v1/ground/haul` | participant | own university | `{day, trail: {turns, end}}`: the walk, never what it gathered | `View` | 401,404,409,422,429 | `GROUND` §3 |
| POST | `/api/v1/ground/deal` | participant | own university | `{day}` | `View`: swapped with the trader, or fed the dog. Once a day each | 401,404,409,429 | `GROUND` §2a |
| POST | `/api/v1/ground/answer` | participant | own university | `{day, answer}`: `okay`, `no` or `silent` | `View`, now with two options | 401,404,409,422,429 | `GROUND` §4 |
| POST | `/api/v1/ground/choose` | participant | own university | `{day, pick}`: 0 or 1 | `View` | 401,404,409,422,429 | `GROUND` §4 |
| POST | `/api/v1/ground/ask` | participant | own university | `{day, ask: {good, n}}`, 1 to 12 | `View`; the night falls if the other one is done | 401,404,409,422,429 | `GROUND` §1 |
| POST | `/api/v1/ground/on` | participant | own university | `{day}` | `View`: moved on from a partner gone for a day | 401,404,409,429 | `GROUND` §5 |

### 12.3b-1a Afterclass: Not on the List

A house, a visitor and five spots (`HOUSE.md`). Every route answers 404 while the `list` switch is off, and every answer is `no-store`. Reads are held to 300 a minute per player, tries to 30, taps to 120.

| Method | Path | Auth | Tenant scope | Request DTO | Response DTO | Main errors | Owner doc |
| --- | --- | --- | --- | --- | --- | --- | --- |
| GET | `/api/v1/list` | signed in | own university | — | `ListResponse` `{houses: [{id, name, real, keptOut, tries, best, yours}], run}`; `run` is the reader's try that is still going | 401,404,429 | `HOUSE` §5 |
| POST | `/api/v1/list/runs` | signed in | own university | `{house}` | 201 `ListRun`; a player already at a house is given that try back | 401,404 (no such house, or its door is shut),409 (their own house),429 | `HOUSE` §1 |
| GET | `/api/v1/list/runs/{id}` | its visitor | own try | — | `ListRun`: what the visitor may know, never where the house is watching | 401,404,429 | `HOUSE` §2 |
| POST | `/api/v1/list/runs/{id}/pick` | its visitor | own try | `{spot, choice}` | `ListRun` | 401,404,409 (that spot has passed, or that way is shut),429 | `HOUSE` §2 |
| GET | `/api/v1/list/door` | a member of a house whose door is on | own house | — | `DoorResponse` `{waiting: {id, left} or null, run}`: never who is there, never the way they took | 401,404,429 | `HOUSE` §4 |
| POST | `/api/v1/list/door/{id}/{take\|post\|move}` | the same; `post` and `move` only by the member who took it | own house | `take` none; `post` `{spot, choice}`; `move` `{spot, choice or null}` | `HouseView` with its `id` | 401,404,409 (somebody else has it, or that moment has passed),429 | `HOUSE` §2 |

### 12.3b-1b Afterclass: clubs, what's on, the hall race and top played

`CLUBS.md`. A part that is switched off answers 404, except the public row, which answers empty.

| Method | Path | Auth | Tenant scope | Request DTO | Response DTO | Main errors | Owner doc |
| --- | --- | --- | --- | --- | --- | --- | --- |
| GET | `/api/v1/whats-on` | signed in | own university | — | `WhatsOnResponse` `{today, zone, days, race, post, crew}`; `days` is null with clubs off, `race` outside its weeks. `no-store` | 401,404,429 | `CLUBS` §2, §3 |
| POST | `/api/v1/clubs/{slug}/ask` | its owner or officer | own university | `{kind: "club" or "house"}` | 202 `{asked}` | 401,403,404,409,422,429 | `CLUBS` §1 |
| PUT | `/api/v1/clubs/{slug}/door` | its owner or officer | own university | `{on}` | `{on}` | 401,403,404,409 (not a house),422,429 | `HOUSE` §4 |
| POST | `/api/v1/clubs/{slug}/events` | its owner or officer | own university | `{title, place, at: "2027-01-22T19:00" on the campus clock, picture}` | 201 `{id}` | 401,403,404,409 (not marked, or five that week),422,429 (20 an hour) | `CLUBS` §2 |
| DELETE | `/api/v1/clubs/events/{id}` | its owner or officer | own university | — | 204 | 401,403,404,429 | `CLUBS` §2 |
| PUT | `/api/v1/clubs/events/{id}/going` | signed in | own university | `{going}` | `{going: number, mine}`; never who | 401,404,409 (over),422,429 | `CLUBS` §2 |
| PUT | `/api/v1/halls/count` | signed in | own account | `{on}` | `HallRace` | 401,404 (no race now),409 (`no_hall`, or the race is over),422,429 | `CLUBS` §3 |
| GET | `/api/v1/arcade/top` | public | the reader's campus, or `?campus=` | — | `TopPlayedResponse` `{games: [{id, players}], whatsOn}`; `games` is empty until three have twenty people each. `no-store` | 429 | `CLUBS` §4 |

### 12.3b-1c Afterclass: ride share

`RIDES.md`. Off, every route answers 404. Each write answers with the whole page as it now stands, and a refusal carries `details.reason`.

| Method | Path | Auth | Tenant scope | Request DTO | Response DTO | Main errors | Owner doc |
| --- | --- | --- | --- | --- | --- | --- | --- |
| GET | `/api/v1/rides` | signed in | own university | — | `RidesResponse` `{zone, places, spots, mine, open, missing, driver}`; `open` is empty while anything is missing, `driver` is null with student drivers off. `no-store` | 401,404,429 | `RIDES` §1 |
| POST | `/api/v1/rides` | phone verified, 18 or older | own university | `{kind: "uber" or "drive", place, spot, at: "2027-01-22T06:00" on the campus clock, seats, openTo?, car?: {color, model, plate}}` | `RidesResponse` | 401,403 (`phone`, `age`, `minor`, `paused`, `missed`, `confirm`),404,409 (`busy`, `too_many`),422,429 (10 an hour) | `RIDES` §3 |
| POST | `/api/v1/rides/{id}/seat` | the same | own university | `{words?}`, needed for a student driver | `RidesResponse` | 401,403,404,409 (`warning`, `full`, `busy`, `already`, `refused`, `over`),429 | `RIDES` §3, §4 |
| DELETE | `/api/v1/rides/{id}/seat` | somebody in it, or who asked | own university | — | `RidesResponse` | 401,404,409 (`over`),429 | `RIDES` §3 |
| PUT | `/api/v1/rides/{id}/seats/{handle}` | its driver | own university | `{yes}` | `RidesResponse` | 401,404,409 (`full`, `busy`, `over`),422,429 | `RIDES` §3 |
| PUT | `/api/v1/rides/{id}/here` | somebody in it | own university | `{late?: 5 or 10}` | `RidesResponse` | 401,404,409 (`early`, `over`),422,429 | `RIDES` §3 |
| POST | `/api/v1/rides/{id}/report` | somebody in it | own university | `{handle, reason, note?}` | `RidesResponse` | 401,404,422,429 (20 an hour) | `RIDES` §6 |
| PUT | `/api/v1/rides/driver` | phone verified, 18 or older | own account | `{words, yes: [all four ids]}` | `RidesResponse` | 401,403,404,409 (`words`),422,429 | `RIDES` §4 |

### 12.3b-2 Afterclass: Semester Wrapped

One player's term, a number to a card (`WRAPPED.md`).

| Method | Path | Who | Scope | Body | Returns | Errors | Rules |
| --- | --- | --- | --- | --- | --- | --- | --- |
| GET | `/api/v1/wrapped` | participant | own university, own rows only | — | `WrappedResponse` `{state: none \| early \| open, campus, term, cards}`; `cards` is empty unless `open`. 60 a minute per player (`wrapped`) | 401,429 | `WRAPPED` §1, §2 |

### 12.3c Afterclass: drops

A code on a sticker, an NFC tag or a rotating code that gives a dated item, once per account; seasons of them, and The Hunt (`DROPS.md`).

| Method | Path | Who | Scope | Body | Returns | Errors | Rules |
| --- | --- | --- | --- | --- | --- | --- | --- |
| GET | `/api/v1/drops/{code}` | anyone | the drop's university | `?h=` a hold, to learn whether it is still good | `DropView` (`blocked` says why the caller cannot claim) | 404,429 | `DROPS` §1, §3 |
| POST | `/api/v1/drops/{code}/claim` | participant | own university | `{hold?}`: the hold a tap gave, for a tag or rotating drop | `DropClaimResponse` `{created, setDone, drop}` (201 when this request made the claim, 200 when it was already made) | 401,404 (not a drop on your campus),409 (not open; `tap_needed`; `hold_gone`),429 | `DROPS` §2, §8 |
| POST | `/api/v1/drops/{code}/tap` | anyone | the drop's university | `{e, c}` as a tag wrote them, or `{r}` from a rotating code | `{hold, expiresAt}` (201): good for 15 minutes and one claim | 403 (not signed by the tag),404 (not a tag or rotating drop),409 (tap already used; code has changed; not open),429 (20 a minute) | `DROPS` §8 |
| GET | `/api/v1/hunt` | anyone | own university, or `?campus=` signed out | — | `SeasonResponse` `{campus, zone, season, crews, result, signedIn}` (`zone` is the campus's time zone, which the page shows the days in): the campus's hunt, settled on the first read after its week | 429 | `DROPS` §11 |
| GET | `/api/v1/drops/season` | anyone | own university, or `?campus=` signed out | — | `SeasonResponse` for the season that is not a hunt | 429 | `DROPS` §9 |
| GET | `/api/v1/staff/drops` | moderator | own university | `?limit=` (1 to 200, default 100) | `StaffDropsResponse` `{drops, items, shops, seasons, signed}` (`shops`: the sponsors a drop may name; each drop carries its `shop`) | 401,403 | `DROPS` §4 |
| POST | `/api/v1/staff/drops` | admin | own university | `NewDropCommand` (`kind`, `seasonId`, `rareItemId` with `rareOneIn`, `hint` are optional) | `{id, code, path, state, kind, tagTemplate?}` (201) | 401,403,409 (season full, settled or already held),422,503 (a tag or rotating drop with no `AFTERCLASS_HASH_SECRET`) | `DROPS` §4, §8 to §10 |
| POST | `/api/v1/staff/drop-seasons` | admin | own university | `NewSeasonCommand` | `{id, state}` (201) | 401,403,409 (another hunt that week),422 | `DROPS` §9, §11 |
| GET | `/api/v1/staff/drops/{id}/rotating` | moderator | own university | — | `RotatingCode` `{code, nextAt, leftMs}` (`leftMs` is what the screen counts down from, so a phone whose clock is off still turns on time) | 401,403,404,409 (not open) | `DROPS` §8.2 |
| POST | `/api/v1/staff/drops/{id}/end` | admin | own university | — | `{state}` | 401,403,404,409 (already ended) | `DROPS` §4 |

### 12.3d Afterclass: the feed

What a campus did since the reader last looked, public by handle (`FEED.md`, ADR-0030).

| Method | Path | Who | Scope | Body | Returns | Errors | Rules |
| --- | --- | --- | --- | --- | --- | --- | --- |
| GET | `/api/v1/feed` | anyone | own university, or `?campus=<slug>` signed out | — | `FeedResponse` (`cards`, `since`, `until`, `hidden`, `tailor`); `?as=reel`: `ReelResponse` | 404 (no campus named),429 | `FEED` §1–§4, §12 |
| POST | `/api/v1/feed/seen` | account | self | `{until?}` | 204 | 401,422,429 | `FEED` §3.6 |
| GET | `/api/v1/feed/me` | account | self | — | `{hidden, tailor}` | 401,429 | `FEED` §4, §7.3 |
| PUT | `/api/v1/feed/me` | account | self | `{hidden?, tailor?}` | `{hidden, tailor}` | 401,422,429 | `FEED` §4, §7.3 |
| POST | `/api/v1/feed/said` | account | self | `{day, answer}` | `{day, mine, split}`; `?as=reel` adds `told` | 401,404,422,429 | `FEED` §7.9, §12 |
| GET | `/api/v1/feed/timelapse/:term` | public | the site's or the named university | `?campus` for a visitor | `TimelapseResponse` | 404,429 | `FEED` §3a |
| GET | `/api/v1/staff/feed/notes` | moderator | own university | — | `{notes: NoteRow[]}` | 401,403,429 | `FEED` §3a |
| POST | `/api/v1/staff/feed/notes` | admin | own university | `{line, href?, startsAt?, endsAt}` | `{note}` | 401,403,422,429 | `FEED` §3a |
| POST | `/api/v1/staff/feed/notes/:id/end` | admin | own university | — | 204 | 401,403,404,429 | `FEED` §3a |
| GET | `/api/v1/push` | account | self | — | `{available, publicKey, on, earned}` | 401,429 | `NOTIFICATIONS` §14 |
| POST | `/api/v1/push` | account | self | `{endpoint, keys: {p256dh, auth}}` | `{available, publicKey, on, earned}` | 401,409 `not_yet`,422,429,503 | `NOTIFICATIONS` §14 |
| DELETE | `/api/v1/push` | account | self | — | `{available, publicKey, on, earned}` | 401,429 | `NOTIFICATIONS` §14 |
| POST | `/api/v1/push/leave` | account | self | `{endpoint}` | 204 | 401,422,429 | `NOTIFICATIONS` §14 |
| POST | `/api/v1/push/here` | account | self | `{endpoint}` | `{here}` | 401,422,429 | `NOTIFICATIONS` §14 |
| GET | `/api/v1/passing` | account | self | — | `PassingState`: `{on, needs}`; `needs` is `age` until the player counts as 18 or older, else null | 401,429 | `PASSING` §3 |
| POST | `/api/v1/passing` | account | self | — | `PassingState`. Turns passing on | 401,409 `age`,429 | `PASSING` §3 |
| DELETE | `/api/v1/passing` | account | self | — | `PassingState`. Turns it off and deletes the player's codes | 401,429 | `PASSING` §3 |
| POST | `/api/v1/passing/codes` | account | self | — | `CodesResponse`: the two Bluetooth ids and 96 codes of 15 minutes each, the same ones when asked again. 30 an hour | 401,409 `off`,429 | `PASSING` §2 |
| POST | `/api/v1/passing/heard` | account | self | `{heard: [{code, at}]}`, 200 at most | `204` whatever matched. 120 an hour | 401,422,429 | `PASSING` §2 |
| GET | `/api/v1/passing/passed` | account | self | — | `PassedResponse`: `{passed: [{player, day, days}]}`, today's and yesterday's shown passes | 401,429 | `PASSING` §4 |
| POST | `/api/v1/app/installed` | account | self | — | 204 | 401,429 | `NOTIFICATIONS` §14, `ANALYTICS` §13.1 |
| GET | `/api/v1/feed/mix` | account | self, own university | `?from=<slot>` | `MixResponse` (`cards`, `next`, `opensAt`); `?as=reel`: `ReelMixResponse` | 401,429 | `FEED` §7, §12 |
| POST | `/api/v1/feed/mix/:id` | account | own card | `{ms?, done?, less?}` | 204 | 401,404,422,429 | `FEED` §7.2 |
| POST | `/api/v1/feed/reset` | account | self | — | 204 | 401,429 | `FEED` §7.2 |
| POST | `/api/v1/feed/sponsor/{id}/seen` | account | own served card | — | 204, adding one `sponsor_view` the first time. 120 a minute | 401,404,429 | `FEED` §11, `SPONSORS` §11 |
| GET | `/api/v1/quick` | account | self | — | `QuickHome` (`open`, `left`: the hands left today). 120 a minute | 401,429 | `FEED` §7.6 |
| POST | `/api/v1/quick` | account | self, own university | `{moves}` (three of `rock`, `paper`, `scissors`) | `QuickResponse` (`state`, `mine`, `left`; when `played` also `theirs`, `opponent`, `score`); `?as=reel` adds `told` | 401,404,409,422,429 | `FEED` §7.6, §12 |
| POST | `/api/v1/moments/:id/try` | account | self, own university | `{moves}` (three throws, or as many as the match has left), or `{}` | `TryResponse` (`outcome`, `tally`, `reveal`); `?as=reel` adds `told` | 401,404,409,422,429 | `MOMENTS`, `FEED` §7.14, §12 |

### 12.3e Afterclass: the room

A player's dorm room: pieces on a grid, who may come in, stamps and the loan (`ROOM.md`). A drawing here may be `fine: 2` (two of its cells to one of the room) and bring a `shadow` and a `light` (`ROOM` §2c, §3). Answers over 8 KB are gzipped for a caller that takes it.

| Method | Path | Who | Scope | Body | Returns | Errors | Rules |
| --- | --- | --- | --- | --- | --- | --- | --- |
| GET | `/api/v1/room` | account | self | — | `RoomView` (made with the starter set on the first read). Each piece in `standing` has its `turn` and its size facing that way; furniture in `items` carries all four sides (`art.turns`), here and nowhere else (`ROOM` §3). `own.neighbors` is the friends in the building under the room, `{card, floor, lit}`, highest floor first (`ROOM` §2a); `own.party` the party on today and its favor (§9a); `own.weekly` whether this room can be picked for room of the week and `own.week` whose it is (§9b); `own.kept` the terms kept (§9c); `own.hall` the hall picked (null until answered, `none` for rather not say) and `own.hallSeenBy` `friends` or `me`; `own.doors` `{whatsOn, home, requests}`, which of the room's doors stand on this campus and the friend requests waiting (§13). `hall` `{id, name, zone, near?, look}` is the hall the building is drawn as, and `sky` the campus's own (`ROOM` §2b) | 401,404,429 | `ROOM` §1, §4 |
| GET | `/api/v1/rooms/{handle}` | account | own university | — | `RoomView` (`instagram` when the owner shows one; `building` `{floor, me, home, neighbors}` when the room has a floor in the caller's own building: the floor, the caller's card and room as it stands, and the caller's friends by floor, `ROOM` §2a; `hall` is the owner's only for a friend of an owner who counts as 18 or over, and otherwise the caller's own), or `RoomClosed` `{closed, owner}` when the caller may not come in | 401,404 (no such player, or blocked),429 | `ROOM` §7, §8 |
| GET | `/api/v1/rooms/{handle}/picture` | account | own university | — | `RoomShot` `{room, sky, hall?}`: the room as it stands, to look at on a profile. Counts no visit and tells nobody. `hall` by the same rule as the room itself | 401,404 (no such player, blocked, no room, or a door shut to the caller),429 | `PROFILES` §5b |
| PUT | `/api/v1/room/placements/{itemId}` | account | own room | `{surface, x, y, turn?}` or `{auto: true}`. `x` and `y` are in tiles, in quarters of one, and on the corkboard whole slots; `turn` is 0 to 3, furniture only. Left out, a piece faces as it is sold | `{itemId, surface, x, y, turn}` | 401,404 (not owned),409 (taken, no loft, no space, listed on the market),422,429 | `ROOM` §2, §5 |
| GET | `/api/v1/room/shop` | account | self | — | `{items}`: what is for sale that a room can hold and the caller does not own, what leaves the shop soonest first and then the cheapest. Each has its `price` in tickets, all four sides (`art.turns`) so it can be tried, and `left` (a limited one) or `until` (a seasonal one). Buying is `POST /api/v1/shop/{id}/buy` | 401,429 | `ROOM` §5a |
| DELETE | `/api/v1/room/placements/{itemId}` | account | own room | — | 204 | 401,404,429 | `ROOM` §5 |
| POST | `/api/v1/room/clear` | account | own room | — | `{cleared}` | 401,404,429 | `ROOM` §5 |
| PUT | `/api/v1/room/floor`, `/api/v1/room/wallpaper` | account | own room | `{itemId}` (null lifts it) | `{kind, itemId}` | 401,404 (not owned),422,429 | `ROOM` §2 |
| PUT | `/api/v1/room/entry` | account | own room | `{entry}` (`friends`, `campus`, `nobody`) | `{entry}` | 401,404,422,429 | `ROOM` §7 |
| GET | `/api/v1/room/halls` | account | own university | — | `{halls}`: every hall of the caller's campus, the same for everyone, each without what stands round it (`look.around`, `ROOM` §2d) | 401,429 | `ROOM` §2b |
| PUT | `/api/v1/room/hall` | account | own room | `{hall}` (an id from the list, or `none`) | `{hall}` | 401,404,422,429 | `ROOM` §2b |
| GET | `/api/v1/room/kept/{term}` | account | self | — | `RoomView` of the room as it was kept for a term label (`S27`), with `keptOn` and `mine: false` | 401,404,429 | `ROOM` §9c |
| POST | `/api/v1/room/loans` | account | own room | `{expansion}` (`loft`, then `nook`) | `RoomLoan` (201) | 401,404,409 (have it, a loan is open, loft first),422,429 | `ROOM` §6 |
| POST | `/api/v1/rooms/{handle}/stamp` | account | a room the caller may enter | `{stamp}` | `{stamp}` (201) | 401,403 (may not come in),404,409 (own room, already stamped),422,429 | `ROOM` §8 |
| DELETE | `/api/v1/room/stamps/{handle}` | account | own room | — | 204 | 401,404,429 | `ROOM` §8 |

### 12.3e2 Afterclass: the household

Roommates, their chores, groceries and costs, and the room they share (`HOUSEHOLD.md`). Every route answers 404 until the household is switched on, and 401 without an account. Who a player is and where they live come from the session, never from the request. A write answers with the page as it then stands.

| Method | Path | Who | Scope | Body | Returns | Errors | Rules |
| --- | --- | --- | --- | --- | --- | --- | --- |
| GET | `/api/v1/household` | account | own household | — | `HouseholdResponse`: `{home, invites}`; `home` is null for somebody in none. A turn whose day went by undone is not in it | 401,429 | `HOUSEHOLD` §3, §6 |
| POST | `/api/v1/household/invites` | account | own university | `{handle}` | `HouseholdResponse`. The first ask makes the household. 20 a day | 401,404,409 (already, full, refused),422,429 | `HOUSEHOLD` §2 |
| DELETE | `/api/v1/household/invites/{handle}` | account | own household | — | `HouseholdResponse` | 401,404,429 | `HOUSEHOLD` §2 |
| POST | `/api/v1/household/invitations/{id}` | account | asked | — | `HouseholdResponse`. Yes: moves in | 401,404,409 (`living`, `full`),429 | `HOUSEHOLD` §2 |
| DELETE | `/api/v1/household/invitations/{id}` | account | asked | — | `HouseholdResponse`. No: holds 30 days | 401,404,429 | `HOUSEHOLD` §2 |
| POST | `/api/v1/household/leave` | account | own household | — | `HouseholdResponse` | 401,409,429 | `HOUSEHOLD` §2 |
| POST | `/api/v1/household/list` | account | own household | — | `HouseholdResponse`. The eight common chores, shared out | 401,409,429 | `HOUSEHOLD` §3 |
| POST | `/api/v1/household/chores` | account | own household | `{common}` or `{name}`, and `{weekday}` | `HouseholdResponse` | 401,409,422,429 | `HOUSEHOLD` §3 |
| DELETE | `/api/v1/household/chores/{id}` | account | own household | — | `HouseholdResponse` | 401,404,429 | `HOUSEHOLD` §3 |
| POST | `/api/v1/household/turns/{id}/done` | account | own household | `{helpers?}`, usernames; the caller when left out | `DoneResponse`: the page, `tickets` paid to the caller, `whole` when it finished the week | 401,404,409 (`already`, `closed`),422,429 | `HOUSEHOLD` §3 |
| POST, PUT, DELETE | `/api/v1/household/turns/{id}/swap` | account | the two of the swap | `{for}` to ask, a turn of the caller's | `HouseholdResponse`. POST asks, PUT says yes, DELETE says no or takes it back | 401,404,429 | `HOUSEHOLD` §3 |
| PUT | `/api/v1/household/turns/{id}/photo` | account | own household | `{jpeg}`, base64, 600 KB at most | `HouseholdResponse`. 40 an hour | 401,404,409 (`taken`),413,422,429 | `HOUSEHOLD` §4 |
| GET | `/api/v1/household/photos/{id}` | account | the household it was taken in, now | — | `image/jpeg`, `no-store` | 401,404,429 | `HOUSEHOLD` §4 |
| DELETE | `/api/v1/household/photos/{id}` | account | own photo | — | `HouseholdResponse` | 401,404,429 | `HOUSEHOLD` §4 |
| PUT, DELETE | `/api/v1/household/photos/{id}/thumb` | account | a roommate's photo | — | `HouseholdResponse` | 401,404,429 | `HOUSEHOLD` §4 |
| POST | `/api/v1/household/groceries` | account | own household | `{name}` | `HouseholdResponse` | 401,409,422,429 | `HOUSEHOLD` §6 |
| PUT, DELETE | `/api/v1/household/groceries/{id}` | account | own household | `{got}` for PUT | `HouseholdResponse` | 401,404,422,429 | `HOUSEHOLD` §6 |
| POST | `/api/v1/household/costs` | account | own household | `{what, jar, cents, paidBy, for, key}` | `HouseholdResponse`. One `key` writes one cost | 401,404,422,429 | `HOUSEHOLD` §6 |
| DELETE | `/api/v1/household/costs/{id}` | account | paid it or wrote it down | — | `HouseholdResponse` | 401,404,429 | `HOUSEHOLD` §6 |
| POST | `/api/v1/household/paybacks` | account | one of the two | `{from, to, cents, key}` | `HouseholdResponse`. Written down, never moved | 401,404,422,429 | `HOUSEHOLD` §6 |
| PUT | `/api/v1/household/jars/{jar}` | account | own household | `{cents}` a month; 0 for none | `HouseholdResponse` | 401,422,429 | `HOUSEHOLD` §6 |
| GET | `/api/v1/household/room` | account | own household | — | `SharedRoom` | 401,409,429 | `HOUSEHOLD` §5 |
| PUT, DELETE | `/api/v1/household/room/{itemId}` | account | own item | `{surface, x, y, turn?}`, or `{}` for the first free spot | `SharedRoom` | 401,404,409,422,429 | `HOUSEHOLD` §5 |

### 12.4 Afterclass: workshop

Player-made cosmetics. A submission is JSON pixel data only; there is no upload endpoint and the API parses nothing but JSON (`415` otherwise). Rules: `WORKSHOP.md`.

| Method | Path | Auth | Tenant scope | Request DTO | Response DTO | Main errors | Owner doc |
| --- | --- | --- | --- | --- | --- | --- | --- |
| GET | `/api/v1/workshop` | participant | own university | — | `WorkshopResponse` (limits, the caller's submissions with status, review note, units sold, tickets earned) | 401,429 | `WORKSHOP` |
| POST | `/api/v1/workshop` | participant | own university | `SubmitWorkshopItemCommand` | `{id, status: "pending"}` (201) | 401,**409** (`too_many_pending`),413,415,422,429 | `WORKSHOP` |
| GET | `/api/v1/staff/workshop` | moderator | own university | `status` (`pending` by default) | `StaffWorkshopResponse` | 401,403 | `WORKSHOP` |
| POST | `/api/v1/staff/workshop/{id}/approve` | moderator | own university | `{note?}` | `{status: "active"}` | 401,403 (own submission),404,409 (already decided) | `WORKSHOP` |
| POST | `/api/v1/staff/workshop/{id}/reject` | moderator | own university | `{note}` | `{status: "rejected"}` | 401,403,404,409,422 | `WORKSHOP` |
| POST | `/api/v1/staff/workshop/{id}/remove` | moderator; `refund: true` needs admin | own university | `{note, hide?, refund?}` | `{status: "retired" \| "removed", refunded?}`; with `refund`, repeating it is not an error and refunds only purchases still standing (`refunded: 0` on a retry); closes the open reports about the item, each with a decision record like `POST /api/v1/staff/reports/{id}`'s plus `via: "workshop.remove"` | 401,403,404,409 (not in the shop),422 | `WORKSHOP` |
| POST | `/api/v1/staff/ucompute/blurb` | admin | own university or catalog item | `{itemId}` | `{draft, saved: false}`: a draft only, nothing is saved | 401,403,404,429,503 (UCompute off or no answer in 300 ms) | `UCOMPUTE` §3 |

#### Market

Workshop items traded between players for tickets, settled in escrow (`WORKSHOP.md` §8). With `market.open` 0 none of these routes exist (`404`); with the `market` money gate closed (`ECONOMY.md` §10) every player route answers `404` too, and the staff routes stay. Refusals carry `details.reason`.

| Method | Path | Auth | Tenant scope | Request DTO | Response DTO | Main errors | Owner doc |
| --- | --- | --- | --- | --- | --- | --- | --- |
| GET | `/api/v1/market` | participant | own university | — | `MarketResponse` (rules, today's counts, cooling date, every item's asks best first with `linked` on those the caller cannot take and its full count of listings, what the caller could list, the caller's held listings and latest 50 closed ones) | 401,429 | `WORKSHOP` |
| POST | `/api/v1/market/listings` | participant | own university | `{itemId, price}` | `{id, price, fee}` (201) | 401,403 (`cooling`, test account),404 (not owned),409 (`listed`),422 (price bounds, not a Workshop item),429 (`cap`) | `WORKSHOP` |
| DELETE | `/api/v1/market/listings/{id}` | participant (the seller) | own listing | — | 204 | 401,404,409 (`frozen`, `closed`) | `WORKSHOP` |
| POST | `/api/v1/market/buy` | participant | own university | `{itemId, maxPrice}` + `Idempotency-Key` | `MarketBuyResponse` (201; a repeated key answers the first result) | 401,403 (`cooling`, test account),404,409 (`none`, `self`, `linked`, `owned`, `insufficient`, `key_reused`: the key bought another item),422,429 (`cap`) | `WORKSHOP` |
| GET | `/api/v1/staff/market` | moderator | own university | — | `{listings: StaffMarketListing[]}` (open, frozen and sold, with seller and buyer) | 401,403 | `WORKSHOP` |
| POST | `/api/v1/staff/market/{id}/{freeze\|release\|cancel}` | moderator | own university | `{reason}` | `{status}` | 401,403,404,409 (wrong state),422 | `WORKSHOP` |

### 12.5 Afterclass: staff desk

What `/admin` reads besides the endpoints above and in §12.1 to §12.4. Every one checks the caller's role on the server; none trusts a client's idea of who is staff. Budgets are per staff account (`429 RATE_LIMITED`): the reads below share 120 a minute (`staff-desk`), and acting on a report, a guild or a board removal shares 60 a minute (`staff-act`). The activity list and the removals list page newest first with a keyset cursor: `nextCursor` is passed back as `before` (a malformed `before` is `422`), the same shape as the wallet history. Every action and its line in `staff_actions` commit in one transaction, and an action that changed nothing (a repeat, a refusal) writes no line.

| Method | Path | Auth | Tenant scope | Request DTO | Response DTO | Main errors | Owner doc |
| --- | --- | --- | --- | --- | --- | --- | --- |
| GET | `/api/v1/staff/reports` | moderator | own university | `status` (`open` by default) | `StaffReportsResponse`; each row carries the reported player card, guild or item, and `sentinel` (`SentinelView`): the stored suggestion's id, its policy version (always a stored `policy_versions` id) and `shown`; when shown (S-01), also `verdict` (`flag` or `clear`), `why` and `evidence` (ids only: the name rule broken and its version, the pre-screen flag's suggestion id, category and version, the open and upheld report ids). An open report is triaged on this read and its suggestion stored when the version or evidence changed, and the caller is noted as having seen it (`report_views`). On `resolved` and `dismissed`, `sentinel` is the version only (`{id, policy, shown: false}`), or the legacy version `sentinel@5f55eae6647f` with no `id` for a report decided without a suggestion | 401,403,429 | `SENTINEL` §4, `MODERATION` |
| POST | `/api/v1/staff/reports/{id}` | moderator | own university | `{status: "resolved" \| "dismissed"}` | `{status}`; the staff action records the report's latest Sentinel suggestion (made now if the desk never triaged it): its id, version, verdict, arm (`shown`) and whether this moderator saw it on the desk (`seen`), and the thing as judged (`judged`, without status) | 401,403,404,422,429 | `MODERATION`, `SENTINEL` §4 |
| GET | `/api/v1/staff/second-look` | admin | own university | — | `StaffReportsResponse`: up to 20 decided reports with no second look yet, not decided by the caller and not seen by them on the open desk, in a fixed hashed order; each shows the thing as staff judged it (from the decision record), with no `status` on its guild or item, no `sentinel`, no decision, no decider | 401,403,429 | `SENTINEL` §4, `EXPERIMENTS` S-01 |
| POST | `/api/v1/staff/second-look/{id}` | admin | own university | `{look: "breaks" \| "fine"}` | `{look}`; recorded once per report on `staff_actions` (`report.second_look`), the report itself unchanged | 401,403,404 (not a decided report here),409 (the caller decided it, saw it while it was open, or it already had its look),422,429 | `SENTINEL` §4, `EXPERIMENTS` S-01 |
| POST | `/api/v1/staff/guilds/{slug}/{suspend\|restore\|disband}` | moderator | own university | `{reason}` | `{ok}` (suspending a suspended guild changes nothing and records nothing); `suspend` and `disband` close the open reports about the guild, each with a decision record like `POST /api/v1/staff/reports/{id}`'s plus `via` | 401,403,404,422,429 | `MODERATION` |
| GET | `/api/v1/staff/clubs` | moderator | own university | — | `{asks: ClubAsk[]}`: crews waiting to be marked, oldest first | 401,403,429 | `CLUBS` §1 |
| POST | `/api/v1/staff/clubs/{slug}` | moderator | own university | `{kind: "club", "house" or "crew", reason}` | `{kind}`; `crew` takes the mark off. Audited | 401,403,404,409,422,429 | `CLUBS` §1 |
| POST | `/api/v1/staff/club-events/{id}/remove` | moderator | own university | `{reason}` | `{ok}`; closes the open reports about the event, each with its decision record. Audited | 401,403,404,422,429 | `CLUBS` §2 |
| GET | `/api/v1/staff/scores/exclusions` | moderator | own university | `before`, `limit` (1–200, default 100) | `StaffExclusionsResponse` (who is off which board, why, by whom; `nextCursor`) | 401,403,422,429 | `LEADERBOARDS` |
| PUT, DELETE | `/api/v1/staff/scores/exclusions/{handle}` | moderator | own university | `{board?, reason}` | `{excluded, board}` | 401,403,404,422,429 | `LEADERBOARDS` |
| GET | `/api/v1/staff/activity` | moderator | own university | `before`, `limit` (1–100, default 50) | `StaffActivityResponse` (`staff_actions` recorded at this university, by its `tenant_id`: what, on what, who, why; `nextCursor`) | 401,403,422,429 | `MODERATION` |
| GET | `/api/v1/staff/ambassadors` | admin | own university | `status` (`pending` by default, or `active`, `declined`, `removed`); `term` (a label such as `F26`; the current term by default) | `StaffAmbassadorsResponse` (the term listed and every term with an application, newest first; per row: card, term, the applicant's reason, and the true numbers once approved) | 401,403,429 | `AMBASSADORS` §3 |
| POST | `/api/v1/staff/ambassadors/{id}/{approve\|decline\|remove}` | admin | own university | `{reason}` (required to decline or remove) | `{status}`; a repeat, another university's id or an approval for a term that is over is `404` and records nothing | 401,403,404,422,429 | `AMBASSADORS` §3 |
| GET | `/api/v1/staff/plus` | admin | own university | — | `StaffPlusResponse` (subscribed now, of those cancelling, payment failing, ever subscribed, and `catalogue`: starter packs, season passes and drops paid and kept, and purchases revoked; real players only) | 401,403,429 | `PAYMENTS` §7 |
| GET | `/api/v1/staff/money-gates` | admin | platform-wide | — | `StaffMoneyGatesResponse`: each money surface (`plus`, `store`, `market`, `sponsors`, `ads`) with its state (null: nothing recorded), `open`, evidence, reason, proposer, approver, revoker and times (`proposedAt` for a staff proposal), and `mine`; and `record`, the latest 50 gate changes from `staff_actions` | 401,403,429 | `ECONOMY` §10 |
| POST | `/api/v1/staff/money-gates/{surface}/propose` | admin | platform-wide | `{evidence: {kind: 'active-users', value, source} \| {kind: 'experiment', experimentId, grade}, reason}` | `{state: 'proposed'}` (closed until approved); recorded as `money_gate.propose`. Already open is `409` (revoke first) | 401,403,404 (unknown surface),409,422,429 | `ECONOMY` §10 |
| POST | `/api/v1/staff/money-gates/{surface}/approve` | admin (not the proposer) | platform-wide | `{proposedAt}` (the proposal's time from the list, so only the proposal the admin read is approved) | `{state: 'approved'}`: the surface is open; recorded as `money_gate.approve`. The proposer approving, nothing proposed, or a newer proposal than `proposedAt` is `409` | 401,403,404,409,422,429 | `ECONOMY` §10 |
| POST | `/api/v1/staff/money-gates/{surface}/revoke` | admin | platform-wide | `{reason}` | `{state: 'revoked'}`: closed at once; recorded as `money_gate.revoke`. Nothing to revoke is `409` | 401,403,404,409,422,429 | `ECONOMY` §10 |
| POST | `/api/v1/slots/{slot}` | public | none (a signed-in caller's campus widens what can be picked) | `{event?}` (`slot` is `game` or `event`; `event` names the event's address and is required for it) | `SlotResponse`: `{line}`, a live approved sponsor placement (`kind: 'sponsor'`, sponsor, text, optional image, optional `coupon` offer, `href` to the click counter) or the day's house line (`kind: 'house'`). Adds one `sponsor_view` for that line, on the caller's campus day (UTC signed out); nothing about the caller is stored and a load-test account adds nothing. `no-store`. 300 an hour per IP (`slot-views`) | 404 (unknown slot),422,429 | `SPONSORS` §1, §4 |
| GET | `/api/v1/slots/go/{id}` | public | none | — (`id` a placement id or `house.<id>`) | `302` to the sponsor's link (or the house line's page), after adding one `sponsor_click`; outside the window or pulled, `302` to `/` uncounted. `Referrer-Policy: no-referrer`. 60 an hour per IP (`slot-clicks`) | 404 (unknown or draft),429 | `SPONSORS` §4 |
| POST | `/api/v1/next` | signed in | own university | `{quad?, slot?}` | `NextResponse` `{decisionId, card}`: the homepage "what next" card chosen by the baseline policy (ADR-0021), stored as a decision before it is sent. `quad: false` says the page has no Quad link, so no Quad card is chosen; `slot: true` says the page already shows the game slot's sponsor line, so no sponsor card is chosen. `card` is `{kind: 'territory', cells, pulse?}` (`pulse` only for a player in Quad Pulse's arm of P-01, ADR-0022: `{regions: [{x, y, w, h, cells, painters, latestAt}], more}`, at most 3 regions ranked by the ADR's rule, `more` the changed cells in the rest; no painter or canvas is named; each territory card with a changed cell on the current canvas stores an exposure), `{kind: 'play_quad'}`, a labelled `{kind: 'sponsor_offer', id, sponsor, text, href}` (only with the `sponsors` money gate open; adds one `sponsor_view`), `{kind: 'plus_offer'}` (only with the `plus` gate open, the Afterclass+ price read from Stripe as `/plus` needs it, and the player not a member) or `{kind: 'store_offer'}` (only with the `store` gate open and something on `/store` this player can buy or resume: a starter or pass price, or a drop with stock they do not own), at most one offer, picked by fixed rotation or, for a player enrolled in O-01's bandit arm, by the bandit (ADR-0023; an offer shown to an enrolled player stores an exposure), or `null` for NO_ACTION, which the page renders as nothing. Every answer carries a `decisionId`. `no-store`. 240 an hour per player (`next`) | 401,429 | ADR-0021 |
| POST | `/api/v1/next/{id}/acted` | signed in | own university | `{}` | `204`: the caller followed their own card; the decision's outcome is `acted`, once, within 24 hours of delivery. Another player's, another campus's, a NO_ACTION, an already closed or a late decision is `404`. Decisions still open after 24 hours are closed with outcome `none` by the timed pass, and deleted 90 days after delivery. 240 an hour per player (`next-acted`) | 401,404,429 | ADR-0021 |
| GET | `/api/v1/partners/kit` | public | none (every campus together) | — | `MediaKitResponse`: `asOf`, `floor`, `windowDays` (30) and five figures (players who ever played, weekly actives, play days and slot views and clicks in the window), each `{exact}` or, below the floor, `{under: floor}`. Load-test accounts left out. One database read serves 10 minutes (`Cache-Control: public, max-age=600`). 120 a minute per IP | 429 | `SPONSORS` §8 |
| GET | `/api/v1/staff/sponsors` | admin | own university (the operator: all) | — | `StaffSponsorsResponse`: every sponsor; placements at the caller's campus and for every campus (newest window first, up to 200) with their state (`unpaid` while an invoiced one waits for payment), maker, approver, `mine`, `coupon`, `weight`, `billing`, `invoice`, and total views, clicks, deals taken and deals activated, `couponMinCents`; each sponsor's `every` and `everyPlus`; each house line with its views and clicks; `invoices` (newest first); `billing` `{open, why}` | 401,403,429 | `SPONSORS` §2 |
| POST | `/api/v1/staff/sponsors` | admin | — | `{name, category, notes?}` | `201` the sponsor. A banned category, or a name or notes pointing at one, is `422` | 401,403,422,429 | `SPONSORS` §3 |
| POST | `/api/v1/staff/sponsors/{id}/look` | admin | — | `{kind?, color?, logo?}`: `kind` one of `SHOP_ART_KINDS`, `color` `#rrggbb`, `logo` a file of ours under `/sponsors/`. A part left out goes back to its default | `{look}` `ShopLook` `{kind, color, logo}`; on the staff record | 401,403,404,422,429 | `SPONSORS` §15 |
| POST | `/api/v1/staff/sponsor-placements` | admin | own university (the operator: `campus`, empty for every campus) | `{sponsorId, slot, event?, text, link, image?, coupon?, couponMinCents?, weight?, billing?, startsAt, endsAt, campus?}` (`slot`: `game`, `event` or `feed`; `coupon`: the offer, 3 to 80 characters, approved with the placement; `couponMinCents`: the least to spend for it, 100 to 50000, required with a `coupon`; `weight`: a feed card's shares, 1 to 10; `billing`: `free` (default) or `invoice`) | `201 {id, state: 'draft'}` | 401,403,422 (banned word, bad link, image or offer, window over or reversed, no such event at the campus),429 | `SPONSORS` §2, §3, §9 |
| POST | `/api/v1/slots/coupon/{id}` | signed in | the placement's campus, or every campus | — (`id` a placement id) | `PlayerCoupon` `{id, sponsor, offer, minCents, look, every, state, claimedAt, redeemBy, activeMs, againOn}` (`state`: `ready`, `active`, `used` or `over`): `201` a deal taken (adds one `coupon_claim` at the player's campus day; a load-test account adds nothing), `200` the one the player already holds for this offer. Not live, no offer, or not shown at the player's campus is `404`. `no-store`. 30 an hour per player (`coupon-claims`) | 401,404,429 | `SPONSORS` §9 |
| GET | `/api/v1/coupons` | signed in | own | — | `CouponsResponse` `{coupons}`: the player's deals, newest first. `no-store` | 401 | `SPONSORS` §9 |
| POST | `/api/v1/coupons/{id}/activate` | signed in | own | `{screen}`: 16 to 64 letters and digits the open screen drew at random | `ActivateResponse` `{started, coupon}`: `201` the deal is used and live for 30 minutes (adds one `coupon_redeem`; a load-test account adds nothing), `200` it was already live and moved to this screen. Used this period, over, or another shop's deal of the player still live, is `409`. One use per player, shop and period is the database's. `no-store`. 60 an hour per player (`coupon-activations`) | 401,404,409,422,429 | `SPONSORS` §9.1 |
| GET | `/api/v1/coupons/{id}/screen` | signed in | own | `?screen=` | `ScreenResponse` `{here, activeMs}`: whether that screen is still the one showing the deal, and the milliseconds it has left. `no-store`. 900 an hour per player (`coupon-screens`) | 401,404,429 | `SPONSORS` §9.1 |
| POST | `/api/v1/staff/sponsors/{id}/deal` | admin | — | `{every, everyPlus?}`: `every` is `day`, `week`, `month` or `once`; `everyPlus` the same or `any` (default) | `{every, everyPlus}`: how often one player, and one Afterclass+ member, may use the shop's deal; on the staff record | 401,403,404,422,429 | `SPONSORS` §9.1 |
| GET | `/api/v1/staff/sponsor-report` | admin | placements at own university and every campus (the operator: all) | `?months=` (1 to 36, default 12) `&format=csv` | `SponsorReportResponse` `{since, rows}`: per sponsor per month since the first of the month `months - 1` back, views, clicks, deals taken, deals activated, drop visits and repeat visits, summed from `daily_counters`, and `sales` (`{orders, cents, source}` or `null`: what the register sold, `SPONSORS` §19); newest month, then sponsor name, then id. `format=csv` returns the same rows as `text/csv` (an attachment). `no-store` | 401,403,429 | `SPONSORS` §10 |
| POST | `/api/v1/staff/sponsor-placements/{id}/approve` | admin | own university (all-campus placements: the operator) | — | `{state}` (`scheduled` or `live`). The maker approving is `409`; not a draft or window over is `409`; another campus's is `404` | 401,403,404,409,422,429 | `SPONSORS` §2 |
| POST | `/api/v1/staff/sponsor-placements/{id}/end` | admin | as above | `{reason}` | `{state: 'ended'}`; already ended is `409` | 401,403,404,409,422,429 | `SPONSORS` §2 |
| GET | `/api/v1/staff/sponsor-proof` | admin | own university and every campus (the operator: all) | — | `StaffProofResponse` `{proofs}`: the settled months of the last 12, newest first, per shop and campus: `views`, `clicks`, `claimed`, `redeemed`, `visits`, `repeats`, `tapped` (visits made by a tag or a rotating code), `setAside` (`[{why, n}]`) and `says` (the month in words). Written once by the timed pass; names nobody. `no-store` | 401,403,429 | `SPONSORS` §16 |
| GET, PUT | `/api/v1/staff/shop-floor` | operator | every campus | PUT: `{monthly: {server, services, tags, help, dues}, feeBps, feeCents, marginBps}`, all of them, whole numbers (cents; hundredths of a percent) | `ShopFloorResponse` `{costs, setAt, paying, floors: [{shops, now, month, year}], prices: [{interval, cents, covers, under}]}`: the least a plan can cost at so many shops, and Stripe's price now beside it. Nothing until the costs are given; `under` is null while no shop pays. Changes no price. `no-store` | 401,403,422,429 | `SPONSORS` §17 |
| GET, POST | `/api/v1/staff/slot-book` | admin | own university | POST: `{shares, least}`: put next week's extra feed shares on sale, once | `SlotBookResponse` `{open, paying, nextWeek, next, running}`; a week is `{week, closesAt, shares, least, lines: [{sponsor, shares, cents, gets, pays}]}`, best bid first, worked out from the log each time. `no-store` | 401,403,409 (under eight paying shops, or already on sale),422,429 | `SPONSORS` §18 |
| PUT | `/api/v1/staff/slot-book/bids` | admin | own university | `{sponsorId, shares, cents}`: a shop's bid for one share; 0 shares takes it back | `SlotBookResponse` | 401,403,409,422,429 | `SPONSORS` §18 |
| GET | `/api/v1/partners/plans` | public | none | — | `PlanPricesResponse` `{month, year}`: each `{amountCents, currency}` as Stripe's Price has it now, or `null` when that plan is not sold. Kept 10 minutes. 120 a minute per IP | 429 | `SPONSORS` §14 |
| GET | `/api/v1/partners/plan/{token}` | the shop's address | that shop's plan | — | `ShopPlanResponse`: `shop`, `look` (§15), `interval`, `status` (`pending`, `active`, `past_due`, `ended`), `live`, `amountCents`, `currency`, `periodEnd`, `liveUntil`, `cancelAtPeriodEnd`, `pausedUntil`, `terms`, `proof` (the last settled month: `month`, `views`, `claimed`, `redeemed`, `visits`; null before one is written, §16), `months` (this campus month, and the last when it had any: `{month, activated, sales}`), `register` (`{kind, state}`, `state` `off`, `no_discount`, `on` or `lost`; `null` when none can be connected). `no-store`. 120 in 10 minutes per IP | 404 (not a plan's address),429 | `SPONSORS` §14 |
| POST | `/api/v1/partners/plan/{token}/pay` · `/portal` | the shop's address | as above | — | `{url}`: Stripe's payment page (only while nothing is paid), or Stripe's page for the card and receipts. 20 in 10 minutes per IP | 404,409,429,502,503 | `SPONSORS` §14 |
| POST | `/api/v1/partners/plan/{token}/resume` · `/cancel` · `/keep` | the shop's address | as above | — | `ShopPlanResponse` as Stripe then has it. `resume` ends a pause staff set. `cancel` ends at the end of the paid period (at once when the renewal has failed); `keep` takes it back | 404,409,422,429,502 | `SPONSORS` §14 |
| POST | `/api/v1/partners/plan/{token}/register` | the shop's address | as above | — | `{url}`: Square's own sign-in page. Sets `ac_register`, an HttpOnly cookie for ten minutes that only the callback reads. 20 in 10 minutes per IP | 404,409 (the plan is not running),429,503 (not set up) | `SPONSORS` §19 |
| GET | `/api/v1/partners/register/callback` | the `ac_register` cookie | that shop | `?code=&state=` from Square | `303` to the shop's page with `?register=on`, `no` or `failed`; to `/partners` when the cookie and `state` do not match. `no-store`, no referrer. 20 in 10 minutes per IP | 429 | `SPONSORS` §19 |
| POST | `/api/v1/partners/plan/{token}/register/disconnect` | the shop's address | as above | — | `ShopPlanResponse`. Ends the access at Square and deletes the sign-in; sales stay | 404,429 | `SPONSORS` §19 |
| POST | `/api/v1/staff/sponsors/{id}/register-total` | admin | own university | `{month, orders, cents}`: whole numbers, a month that has started | the same: what a shop on another register counted itself; saving a month again replaces it | 401,403,404,409 (its register counts that month),422,429 | `SPONSORS` §19 |
| POST | `/api/v1/staff/sponsor-plans/{id}/pause` · `/resume` | admin | own university's plans (the operator: all) | `pause`: `{months, reason}`, 1 to 4, monthly plans only; `resume`: `{reason}` | `StaffPlan` as Stripe then has it; on the staff record. A pause is not offered on the shop's page | 401,403,404,409,422,429,502 | `SPONSORS` §14 |
| POST | `/api/v1/staff/sponsor-plans` | admin | own university (the operator: all) | `{sponsorId, interval, email?}` (`interval` `month` or `year`; `email` needed the first time, sent to Stripe and not stored) | `PlanLinkResponse` `{plan, payUrl, manageUrl}`, each address shown once: `201`; `202` with `payUrl: null` when Stripe did not answer (the shop pays from its own address) | 401,403,409 (a plan is running),422,429,503 (Stripe, the tax setting or the price not set) | `SPONSORS` §14 |
| POST | `/api/v1/staff/sponsor-plans/{id}/link` | admin | as above | — | `PlanLinkResponse` with a new `manageUrl`; the old address stops working | 401,403,404,429 | `SPONSORS` §14 |
| POST | `/api/v1/staff/sponsor-plans/{id}/end` | operator | all | `{reason}` | `{state: "ended"}`: cancelled at Stripe now, code off at once | 401,403,404,409,422,429,502,503 | `SPONSORS` §14 |
| POST | `/api/v1/staff/sponsor-invoices` | admin | own university (the operator: all) | `{sponsorId, placementIds, amount, dueDays?, memo?, email?}` (`amount` in dollars, `"249"` or `"249.50"`; `email` needed the first time, sent to Stripe and not stored) | `InvoiceResponse` `{invoice}`: `201` made and sent by Stripe; `202` kept as not sent when Stripe did not answer | 401,403,409 (a placement is free, over or already on an invoice),422,429,502,503 (Stripe or `STRIPE_SPONSOR_INVOICE_TAX` not set) | `SPONSORS` §12 |
| POST | `/api/v1/staff/sponsor-invoices/{id}/send` | admin | as above | — | `InvoiceResponse`: an invoice not yet sent, sent | 401,403,404,409 (already sent),429,502,503 | `SPONSORS` §12 |
| POST | `/api/v1/staff/sponsor-invoices/{id}/void` | admin | as above | `{reason}` | `{state}`: `void`, or `dropped` for one never sent. Voided at Stripe first | 401,403,404,409 (paid, or already void),422,429,502,503 | `SPONSORS` §12 |
| GET | `/api/v1/staff/growth` | admin | own university; the operator: every university, or `campus` | `weeks` (1–52, default 12), `campus` (operator only; ignored for an admin) | `StaffGrowthResponse` (totals and shares with n and a 95% Wilson range; `nextCard`: per homepage-card action, delivered, acted, closed with no outcome and still open, and `policies` (the policy versions behind those decisions, each a stored `policy_versions` id, `SENTINEL.md` §2), real players only; `pulse`: per P-01 arm, players exposed and back within 24 hours, all and with no Quad charge (ADR-0022); `offers`: per O-01 arm, players exposed, offer decisions closed and followed, and players with day 7 ended and back on it (ADR-0023); no person named; `no-store`) | 401,403,429 | `ANALYTICS` §13 |
| GET | `/api/v1/staff/bar` | admin | own university; the operator: the first university with a launch set, or `campus` | `campus` (operator only; ignored for an admin) | `StaffBarResponse` (the eleven hit-bar measures, each with its levels, value, what it is out of and a status; the other day counts; chalk addresses with arrivals, sign-ups and played; this season's claims per shop; no person named; `no-store`) | 401,403,429 | `HIT_BAR` |
| POST | `/api/v1/shares` | participant | own university | `{surface}`: `invite`, `start`, `session` or `wrapped` | `204`. Adds one to the day's `share` count for that surface at the player's university; who shared is not stored. 30 an hour per player (`shares`) | 401,403,415,422,429 | `ANALYTICS` §13 |
| POST | `/api/v1/visits` | public | none | `{source?, medium?, campaign?}` (utm tags; anything outside the tag pattern is dropped) | `204`. Adds one to a day count; nothing about the caller is stored. 60 an hour per IP (`visits`) | 403,415,429 | `ANALYTICS` §13 |
| POST | `/api/v1/views` | public | none | `{surface}`: a page or card id from `PAGE_SURFACES`/`CARD_SURFACES` in `@quad/core` (anything else is `422`) | `204`. Adds one to the day's `surface_view` count for that surface, at the signed-in player's university or none when signed out; nobody is stored, and a load-test account adds nothing. 600 an hour per IP (`views`) | 403,415,422,429 | `ANALYTICS` §13.1, ADR-0024 |
| POST | `/api/v1/views/left` | public | none | `{surface, ms}`: a page id as above and how many milliseconds it was in front (a number, 0 or more) | `204`. For a signed-in player it adds `ms` to their open sitting's time in front, never more than the time since the last report; it opens no sitting and is ignored for anyone else. Nothing is written on the request. 600 an hour per IP (`views-left`) | 403,415,422,429 | `ANALYTICS` §13.9, ADR-0032 |
| GET | `/api/v1/staff/sittings` | admin | own university; the operator: every university, or `campus` | `days` (1–30, default 7), `campus` | `StaffSittingsResponse`: sittings since the start of the window with the share that did nothing, average seconds in front, shares by length, and per page how many sittings reached it, did something there and ended there. Counts and `Rate`s only, never a person | 401,403,422,429 | `ANALYTICS` §13.9 |
| GET | `/api/v1/staff/money` | admin | own university; the operator: every university, or `campus` | `days` (1–400, default 30), `campus` | `StaffMoneyResponse`: `lines`, one per source (`plus`, `store`, `shop_invoice`, `shop_plan`) and currency with `paid`, `reversed`, `net` (cents) and `payments`, and `afterOffer` (the net and payments whose payer was shown the matching homepage offer in the 24 hours before); `audit` `{missing, extra}`: payments on record with no event yet, and events whose record no longer says so, for the same campus. Totals only; `no-store` | 401,403,429 | `PAYMENTS` §15 |
| GET | `/api/v1/staff/leaks` | admin | own university; the operator: every university, or `campus` | `campus` | `StaffLeaksResponse`: `leaks`, ranked, each with its `id`, `count`, `cents` at stake, `unpriced` (counted, but no record holds a price), `comesBack` (the share that came back before with its range; null: not measured or under 30 past losses) and `worth` (cents at the low end of that range; null: held). Totals only, US dollars only; `no-store` | 401,403,429 | ADR-0038, `PAYMENTS` §16 |
| GET | `/api/v1/staff/board` | admin | own university, without the tests' numbers; the operator: every university, or `campus` | `days` (1 to 90, default 30), `campus` | `StaffBoardResponse`: `facts`, each with `id`, `section`, `label`, `value` (null exactly when `unmeasured`), `says`, `state` (`live`, `test`, `guess`, `unmeasured`) and `from`; `ask` (the server has a model). Totals only; `no-store` | 401,403,429 | ADR-0040, `PAYMENTS` §17 |
| POST | `/api/v1/staff/board/ask` | admin | as the board | `{ question }` (up to 200 characters), `days`, `campus` | `StaffAskResponse`: `answer` (`cited` or `unsure`), `lines` with the fact ids each `cites`, those `facts` in full, `model`. Writes nothing; 10 a minute, one at a time | 401,403,409,422,429,503 (no model) | ADR-0040, `UCOMPUTE` §3a |
| GET | `/api/v1/staff/brain` | admin | own university; the operator: every university, or `campus` | `days` (1–90, default 28), `campus` | `StaffBrainResponse`: `mode` (`watching`; `live` for its half; `won` for every known adult or `lost` for nobody, once C-01 is over) and `liveFrom`; `thoughts` and `agreed` (cards the rules chose where the brain also had a choice, and how often it would have done the same), `differs` (what was shown, what it would have shown, how often); `learned` (the counts it scores from, 28 days whatever `days` is); `arms` (each half: players, days here on any page and net cents paid since first thought about, the days only from `visitsSince`, at most 28 days back, because visits are kept 30, in the current mode only). Totals only; `no-store` | 401,403,429 | ADR-0045 |
| GET | `/api/v1/staff/experiments` | operator | every university | none | `StaffExperimentsResponse`: `acts` (whether verdicts are acted on), `experiments` (each judged plan as code, its `state` (`waiting`, `running`, `over`, or `changed` when the plan is not the one it started under), start, next read, winner, and every read with its verdict, reason and numbers) and `forecasts` (what the brain said against what happened over 28 days: back the next day, and paid, with the score of always saying the average beside it). Totals only; `no-store` | 401,403,429 | ADR-0046 |

The desk's Guilds room (`/admin/guilds`) looks a guild up by its address through `GET /api/v1/guilds/{slug}`, which answers staff for a suspended guild too, and acts through the guild endpoint above: a guild can be suspended, restored or disbanded whether or not anyone reported it, and a suspended one can be found again to restore it. For admins the desk also opens Quad's game controls (`/moderation/quad` on the game host, `GAMEPLAY.md` §9); moderators do not see that door, and the API refuses them (`403`) anyway.

---

## 13. Endpoint Specs by Group (Architecture Level)

- **Tenant / meta**: public reads of tenant identity, palette, and feature flags from `@quad/config`; cacheable (short TTL/ETag).
- **Session / auth state**: `GET /session` reflects the current identity (or anonymous); `auth/verify/*` and `signout` are thin entry points whose mechanics live in `AUTHENTICATION.md` (no passwords, `NG-ANON`).
- **Invites**: `GET /invites` returns the caller's two invite links (built by the server on the platform host of the request, never from client input), lifetime numbers and milestone track, the current game's season progress toward its reward, and the public cards of the players they invited with whether each has played. `no-store`; never an email address. Invites are recorded from the `ac_ref` cookie (`AUTHENTICATION.md` §9a), so there is no claim endpoint. Tenant scope `account` in the catalog means the university comes from the signed-in account rather than the host: these endpoints answer on the platform host and on every game host. Rules in `INVITES.md`.
- **Sponsor and house slots**: `POST /slots/{slot}` returns one labelled line for the weekly game card or an event (a live, second-person-approved sponsor placement, else a house line) and counts it as a view; its `href` is `GET /slots/go/{id}`, which counts a click and redirects. Admins write sponsors and placements in the staff desk; another admin approves. A placement may carry a deal: a signed-in player takes it once (`POST /slots/coupon/{id}`) and activates it (`POST /coupons/{id}/activate`) as often as the shop allows. `GET /staff/sponsor-report` is the monthly report, as JSON or CSV. With the `sponsors` money gate closed, slots show house lines only, a placement's link answers 404 and no new deal can be taken. Rules in `SPONSORS.md`.
- **What next**: `POST /next` observes the signed-in player (Quad playable, a pixel placed this campus day, cells they held when they last looked painted over since, a live sponsor line behind the `sponsors` gate), lets the baseline policy choose one action or NO_ACTION, stores the decision and returns it with its id; `POST /next/{id}/acted` attributes the outcome. Contract in ADR-0021. A territory card carries Quad Pulse's regions for players in its arm (ADR-0022); each region links to the game host's `/canvas?at=x,y,w,h`, which opens the canvas on it. Offers (a sponsor line, Afterclass+, the store) are each eligible only while their money gate is open, never outrank territory or play Quad, and are picked by fixed rotation or O-01's bandit (ADR-0023). A player who said they are under 18 is offered neither Afterclass+ nor the store (`HOOKS.md`).
- **Ambassadors**: `GET /ambassadors` returns the current campus term, the caller's application for it (with, once approved, their ordinary invite link and the true counts: link opens, sign-ups, sign-ups who played), their past terms with whether a certificate is issued, the campus board for the term, the reward numbers and the program's rules. `POST /ambassadors/apply` records one application per player per campus per term. `GET /ambassadors/certificate/{term}` answers only for the caller's own ended term with at least one real sign-up. A player's profile (`GET /players/{handle}`) carries `ambassador: {term}` while they are an active ambassador. Rules in `AMBASSADORS.md`.
- **Afterclass+**: `GET /plus` shows the price read from Stripe and the caller's subscription. `POST /plus/checkout` needs `{adult: true}` and returns a Stripe Checkout URL; `POST /plus/portal` returns a Customer Portal URL. `POST /plus/webhook` is Stripe's. With the `plus` money gate closed (`ECONOMY.md` §10), checkout answers 503 and `GET /plus` answers `open: false`; the portal and webhook are never gated. Without `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` and `STRIPE_PRICE_PLUS_MONTHLY` the checkout, portal and webhook routes answer 503, `GET /plus` answers `open: false`, and the page says subscriptions are not open. A profile carries `plus: true` while its owner subscribes. Rules in `PAYMENTS.md`.
- **Store**: `GET /store`, `POST /store/checkout` and `POST /store/claim` (`PAYMENTS.md` §11). The same webhook settles store purchases (payment-mode sessions) and takes them back on a full refund or a dispute. With the `store` money gate closed, checkout answers 503 and `GET /store` shows no prices. A profile carries `prestige` (`ECONOMY.md` §9): the rank for others, the rank, amount and next rank for its owner.
- **First run**: `GET /account/onboarding` lists what first run offers (its reward and the graduation years). The character is made with `PUT /account/character`, there and any time after (`CHARACTER.md` §4). `POST /account/onboarding/complete` marks first run done whether its optional steps were finished or skipped (never without a picked name, §12a "A name first"), pays `rewards.onboarding` once however often it is called, and returns `next`: the caller's `next` when it passes the same allow-list as sign-in return URLs, otherwise the current game. A bad `next` is replaced, not refused.
- **Tutorials**: `GET /tutorials/{gameId}` returns the game's current tutorial version and whether the caller has completed it. `POST /tutorials/{gameId}/complete` with that version records it and pays `rewards.tutorial` once per game and version; an unknown game is 404, a version that is not the current one is 409, a missing or non-integer version is 422.
- **Canvas snapshot/metadata**: `GET /canvas/current` returns term/state/dimensions/palette ref, and the campus's own color as `accent` when it has one (the iPhone app paints Quad's key with it, [IOS.md](IOS.md) §1e); `GET /canvas/current/snapshot` returns the current projection for initial paint (then the client subscribes via WS for deltas, `§16`).
- **Placement command**: `POST /canvas/current/pixels` accepts `PlacePixelCommand` (x, y, color, and `use: "burst"` to spend a held Burst) + `Idempotency-Key`; the server validates, judges the placement by the rules in force (a banked charge, a free event placement, shields: `GAMEPLAY.md`), appends one `PixelPlaced` per painted cell, updates the projection, and publishes via WS; returns `PlacePixelResultResponse` (with `cells` and, under the arcade rules, `game`: whether it was free, power-ups earned or lost, and the caller's battery), `429 COOLDOWN_ACTIVE` with `retryAfterMs` when no charge is available, or `409` with `details.reason` (`shielded`, `no_powerup`, `nothing_to_paint`) (`§8/§9`).
- **Arcade state and power-ups**: `GET /canvas/current/game` returns the rules in force, the cooldown in force, the events announced or running, the shields up, and for a signed-in caller their battery (`charges`, `cap`, `refills` as `{ from, until }` per charge on its way back, `nextChargeAt`, `fullAt`), power-ups and Rally. Every instant is the server's. `POST /canvas/current/powerups/second-wind` and `POST /canvas/current/shields` spend a held power-up; both need an `Idempotency-Key`, and a refusal says why in `details.reason` (`no_powerup`, `full`, `overlap`, `relock`, `area`).
- **Quad admin**: `GET /admin/quad` returns the stored rules, the defaults, the bounds, what is running and upcoming, recent events with how many took part, and the director's recent decisions. Every change (`rules`, `emergency`, `events`, `events/{id}/cancel`, `season-end`, `rally`) is admin-only within the university, needs an `Idempotency-Key`, is checked against the bounds on the server, and writes an audit entry. With `QUAD_ARCADE=off` these routes do not exist.
- **Own cooldown (display)**: `GET /canvas/current/cooldown` returns the caller's `remainingMs` and the `cooldownMs` a placement made now would start, so a screen opened mid-cooldown shows the right countdown. It is `no-store`, never decides anything (the placement command still does), and answers 404 when no canvas is open for placement.
- **Recent placements**: `GET /canvas/current/placements/recent?limit=` returns the newest placements on the current canvas (DC2 attribution only), used to seed the live feed and to recover events missed while a tab was inactive.
- **Pixel history**: `GET .../pixels/{x}/{y}` (current cell + `DC2` attribution) and `.../history` (ordered per-pixel events as `DC2`), paginated.
- **Profiles**: `me` (own stats) and `{handle}` (public stats + heatmap, `DC2`, honoring privacy `P-PROF-4`).
- **Scores**: `GET /scores/boards` lists the boards; `GET /scores` returns one board for a scope (`university`, `friends`, `guild`) and period (`week`, `season`, `all`) with competition ranks, the caller's own row and an opaque cursor. Staff remove a player from a board, or put them back, with a reason. `DC2` only (`LEADERBOARDS.md`).
- **Achievements**: `GET /achievements` returns every definition with the caller's progress or unlock date, its reward and how many players hold it; a locked secret is sent without its rule (`ACHIEVEMENTS.md`).
- **Archives**: list + per-term metadata with artifact pointers (immutable; strongly cacheable).
- **Replay metadata**: `ReplayMetaResponse` pointers; **assets** live in object storage and **derivation** in `EVENT_SOURCING.md`/`REPLAY.md` (sanitized default, §15 there).
- **Reports**: participants submit reports (rate-limited); status visible to the reporter as appropriate.
- **Moderation**: reports queue + `ModerationActionCommand`; role+tenant scoped; **every action writes audit; no hard delete** (`§19`).
- **Admin**: tenant config (config-driven, no code change), canvas lifecycle transitions, roster/role management; admin-scoped.
- **Analytics**: aggregate/heatmap reads (`ANALYTICS`/`HEATMAPS`).
- **Health/readiness**: unversioned, tenant-less probes for orchestration/observability.

---

## 14. DTO Naming Conventions

DTOs are declared in `@quad/core` (`API-INV-2`):

- **Query DTOs** (GET inputs): `List<Resource>Query`, `<Resource>Query`.
- **Command DTOs** (state-changing inputs): `<Verb><Resource>Command` (e.g., `PlacePixelCommand`, `SubmitReportCommand`, `ModerationActionCommand`).
- **Response DTOs:** `<Resource>Response`, `<Resource>ListResponse`, `<Verb><Resource>ResultResponse`.
- **Error DTO:** `ErrorResponse` (single shape, §8).
- Names are **stable + canonical** (deprecate, don't rename); no tenant-specific DTO names.

---

## 15. API Relationship to Event Sourcing

- **Commands append events**: `POST` command endpoints produce domain events via the backend (`EVENT_SOURCING.md`); they never write projections directly.
- **Queries read projections**: `GET` endpoints read derived read models (current canvas, history, stats, leaderboards, analytics).
- **No route mutates a projection directly** (`API-INV-5`); projections change only as a consequence of appended events.

```mermaid
flowchart LR
  POSTc["POST command<br/>(e.g., PlacePixelCommand)"] --> SVC["domain service + handler"]
  SVC --> EV["append event"]
  EV --> PR[("projections")]
  GETq["GET query"] --> PR
  PR --> RESP["query response (DTO)"]
  EV --> WS["WS publish (live update)"]
```

---

## 16. API Relationship to WebSockets

- **REST accepts commands and serves snapshots/history/queries; WebSockets distribute live updates** (`WEBSOCKETS.md`).
- **No polling** for live canvas state (`PRIN-ALIVE`, `API-INV-12`): a client fetches the snapshot once (`GET /canvas/current/snapshot`), then receives deltas over WS; on reconnect it re-fetches the snapshot and resubscribes (`EVENT_SOURCING`/`ARCHITECTURE` §11).
- The placement command's *result* returns over REST; its *broadcast* to all clients goes over WS.

---

## 17. Caching Rules

| Cacheable | Not cacheable |
| --- | --- |
| Archives + per-term metadata (immutable) → long TTL + `ETag` | Placement command responses |
| Replay metadata for archived terms (immutable) | `GET /session` + any auth-bearing/private response |
| Tenant meta/palette → short TTL + `ETag` | Moderation/admin/operator responses |
| Leaderboards/analytics → short TTL (eventually consistent) | Current snapshot beyond a very short window (rely on WS for liveness) |

- **`ETag`/conditional requests** for history/archives/profiles; **`Cache-Control: private`** for participant-specific reads; **`no-store`** for commands and sensitive responses.
- **Never shared-cache** responses that could contain participant-private data; never cache anything that could expose `DC3` (none should).

---

## 18. Rate Limiting & Abuse Posture (API Level)

- **Edge rate limiting** per identity and per IP on all endpoints, stricter on write/auth endpoints (`B1`); `429 RATE_LIMITED` on breach. Every write has a budget: its own, or the shared 120 a minute per account (`SECURITY.md` §15a).
- **What a budget is counted against**: a signed-in request's budget belongs to the account's university; a signed-out one is counted per address across the whole platform. The host a request was sent to never picks the bucket, so asking through another host does not start a fresh budget. Reads of guild pages and edits to the account carry budgets like every write.
- **Cooldown is separate** from rate limiting, it's the fairness throttle on placement (`429 COOLDOWN_ACTIVE`), not an abuse control. The placement budget (240 requests a minute per account by default, shared by the power-up commands) is the only limit on a Land Rush, whose placements are otherwise unlimited (`GAMEPLAY.md` §6); it answers `429 RATE_LIMITED`.
- **Abuse hooks** (bot signals, suspicious patterns) sit at the boundary; specifics + thresholds are owned by `SECURITY.md` (`P-ABUSE-*`).

---

## 19. Moderation / Admin API Safety Rules

- **Role-scoped + tenant-scoped**: moderation/admin endpoints require the appropriate role within the resolved tenant (`B3`); operator endpoints are the only cross-tenant ones (`B5`).
- **Audit required**: every moderation/admin state change writes an audit entry atomically with its effect (`API-INV-10`, `DB-INV-6`, `BE-INV-8`).
- **No hard delete**: "removal/rollback" produces compensating events; history is preserved (`PRIN-NO-INVISIBLE-LOSS`).
- **No fairness bypass**: admin/moderation power never shortens the holder's own cooldown or grants them a placement advantage (`P-COOL-6`, `NG-UNEQUAL-POWER`). What a Quad admin can change is the rules for everyone, within bounds, and Rally for a named player; both are audited (`GAMEPLAY.md` §9).

---

## 20. API Security Considerations

- **Auth/CSRF** mechanics delegated to `AUTHENTICATION.md`; the API **expects** authenticated, authorized, tenant-scoped calls and enforces authorization server-side (`BE-INV-6`).
- **Input validation**: every request validated against its `@quad/core` schema; reject malformed input (`422`).
- **Output filtering**: responses serialize only the DTO's allowed fields; `DC3` is structurally unreachable on public/participant endpoints (`§10`).
- **Tenant isolation**: enforced on every endpoint; cross-tenant attempts return `404` (`§6`).
- **Sensitive-data handling**: no `DC3` in URLs, query params, logs, or errors; `Idempotency-Key`/correlation ids are non-sensitive. Threat model → `SECURITY.md`.

---

## 21. API Performance Considerations

- **Hot placement path** (`POST .../pixels`) is the latency-critical write, minimal work before the append transaction; cooldown check is a fast Redis read.
- **Snapshot size**: `GET .../snapshot` may be large; an efficient/binary encoding + compression is expected (shape → `RENDERING.md`), and the client relies on WS deltas afterward rather than re-fetching.
- **Pixel history query shape**: paginated, index-backed per `(canvas, x, y, sequence)` (`DATABASE.md` §13).
- **Profiles/leaderboards**: paginated, served from projections; eventually-consistent freshness is acceptable.
- Concrete budgets owned by `PERFORMANCE.md`.

---

## 22. Testing Expectations

API test layers (against real api + Postgres/Redis; strategy → `TESTING.md`):

- **Contract tests**: requests/responses conform to `@quad/core` DTOs; the catalog (§12) matches reality (no undocumented endpoints).
- **Route behavior tests**: happy paths + the full error model (§8).
- **Authorization tests**: each auth level enforced; UI-gated actions still rejected server-side.
- **Tenant isolation tests**: cross-tenant access returns `404`; no data leak (`P-AC-13`).
- **Idempotency tests**: duplicate `Idempotency-Key` returns the original result; no double event/cooldown.
- **Cooldown-active tests**: placement during cooldown returns `429 COOLDOWN_ACTIVE` with retry info.
- **Moderation audit tests**: moderation/admin actions write audit + are reversible (no hard delete).
- **Privacy tests**: public/participant responses never include `DC3`.

---

## 23. API Invariants (`API-INV-*`)

- **`API-INV-1`** Every endpoint is tenant-scoped by default; cross-tenant only via operator endpoints.
- **`API-INV-2`** All request/response DTOs are declared in `@quad/core`; no duplicated/untyped payloads.
- **`API-INV-3`** No undocumented endpoints, every endpoint is in the catalog; contract changes update this doc in the same PR.
- **`API-INV-4`** No business logic in route handlers; routes validate + delegate.
- **`API-INV-5`** Commands append events; queries read projections; no route mutates a projection directly.
- **`API-INV-6`** State-changing commands require an `Idempotency-Key` and are duplicate-safe.
- **`API-INV-7`** Public/participant responses expose only `DC2`; never `DC3`.
- **`API-INV-8`** Errors use the standard typed model; internals/`DC3` never leak.
- **`API-INV-9`** Cooldown is enforced server-side; placement returns `429 COOLDOWN_ACTIVE` when active.
- **`API-INV-10`** Moderation/admin endpoints are role+tenant scoped, write audit, and never hard-delete.
- **`API-INV-11`** Cross-tenant access returns `404` (no existence leak).
- **`API-INV-12`** Live canvas updates are via WebSocket, not polling; REST serves snapshots/commands/history.

---

## 24. Diagrams

### 24.1 REST command flow
```mermaid
sequenceDiagram
  participant C as Client (apps/web)
  participant A as apps/api (REST)
  participant S as service + handler
  participant ES as event log + projection
  participant WS as @quad/realtime
  C->>A: POST command (+ Idempotency-Key)
  A->>A: resolve tenant · authenticate · authorize · validate
  A->>S: delegate command
  S->>ES: append event + update projection (atomic)
  S->>WS: publish live update
  A-->>C: 2xx result  /  429 COOLDOWN_ACTIVE  /  4xx error
```

### 24.2 Query / projection flow
```mermaid
sequenceDiagram
  participant C as Client
  participant A as apps/api (REST)
  participant P as projection (read model)
  C->>A: GET query (+ ETag if cached)
  A->>A: resolve tenant · authorize · validate query
  A->>P: read projection
  A-->>C: DTO response (+ cache headers) / 304 / 404
```

### 24.3 API ↔ event sourcing
See §15 (commands→events→projections; queries←projections; events→WS).

---

## 25. Decisions Deferred to Deeper Docs

| Open decision | Owner |
| --- | --- |
| Concrete DTO field shapes/types | `@quad/core` (implementation) |
| WebSocket message contracts + lifecycle | `WEBSOCKETS.md` |
| Auth/session mechanics, CSRF, verify flow internals | `AUTHENTICATION.md`, `ADR-0006` |
| Tenant resolution mechanism (host/subdomain) | `MULTI_TENANCY.md` |
| Cooldown computation behind `COOLDOWN_ACTIVE` | `COOLDOWN.md` |
| Snapshot encoding (binary/efficient) | `RENDERING.md` |
| Moderation permission ladder + action taxonomy | `MODERATION.md` |
| Read-only viewing → public vs participant on read endpoints | `P-Q-2` → `MULTI_TENANCY.md` |
| Rate-limit thresholds + abuse heuristics | `SECURITY.md` |
| Analytics query taxonomy | `ANALYTICS.md`/`HEATMAPS.md` |

---

## 26. Document Control

- **Path:** `docs/API.md`
- **Purpose:** Define Quad's complete REST contract, paths, resource model, DTO names, error/idempotency/caching conventions, that `apps/api` implements and `apps/web` consumes, built on the events/projections of `EVENT_SOURCING.md`/`DATABASE.md`.
- **Dependencies:** `BACKEND.md`, `DATABASE.md`, `EVENT_SOURCING.md`, `ARCHITECTURE.md`, `SYSTEM_CONTEXT.md`, `PRODUCT.md`, `PRINCIPLES.md`. **Consumed by:** `WEBSOCKETS.md`, `AUTHENTICATION.md`, `MODERATION.md`, `PROFILES.md`, `LEADERBOARDS.md`, `ARCHIVES.md`, `REPLAY.md`, `ANALYTICS.md`, `FRONTEND.md` (client), `@quad/core` (DTOs), `specs/api`.
- **Acceptance checklist:** ☑ all 26 parts present ☑ contract altitude (paths/DTO names/errors; no route/source files or DTO declarations) ☑ design principles (tenant-scoped, `@quad/core`-typed, no dup DTOs, no undocumented endpoints, no logic in routes) ☑ transport conventions ☑ standard error model incl. `COOLDOWN_ACTIVE` vs `RATE_LIMITED` ☑ idempotency contract ☑ privacy (`DC2` only) ☑ complete endpoint catalog (method/path/auth/tenant/req/resp/errors/owner) ☑ per-group specs ☑ DTO naming ☑ API↔ES + API↔WS relationships (no polling) ☑ caching + rate limiting + moderation/admin safety ☑ `API-INV-1…12` ☑ 3 Mermaid diagrams ☑ versions referenced not declared ☑ tenant-neutral (Rutgers = example) ☑ no app code/package files.
- **Open questions:** see §25 (DTO shapes, WS contracts, auth mechanics, read-only public/participant, rate limits).
- **Next recommended:** `docs/WEBSOCKETS.md` (live message contracts + connection lifecycle that distribute the updates these commands produce).
