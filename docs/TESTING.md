# Quad: Testing Strategy

> **Engineering-process doc.** Owns the full test strategy + merge-blocking matrix. Conforms to `ENGINEERING_WORKFLOW.md`, `MILESTONES.md`, `SECURITY.md`, `PERFORMANCE.md`, all Phase 2 docs. Does not rewrite contracts; contradictions → unresolved risks. No tests/code/versions; tenant-neutral (Rutgers Quad = tenant #1).

## 1. Purpose & Scope
Tests are how Quad earns the right to claim correctness (`PROC-DP-4`). **In scope:** test principles, layers, the critical-subsystem matrix, required tests by milestone group, merge-blocking rules, fixtures/data policy, CI expectations. **Out of scope:** concrete test files (impl), perf *budgets* (`PERFORMANCE.md`), security *threats* (`SECURITY.md`).

## 2. Responsibilities vs. Non-Responsibilities
| Testing owns | Doesn't own |
| --- | --- |
| Layers, matrix, merge-blocking rules, fixtures policy | Budgets (`PERFORMANCE.md`) / threats (`SECURITY.md`) |
| What must be tested per subsystem/milestone | Contract definitions (their docs) |

## 3. Principles
- **`T-DP-1` Tests before claims**: no "works" without commands + results (`PROC-INV-4`).
- **`T-DP-2` Critical systems never manual-only**: event sourcing/cooldown/auth/WS/rendering/moderation/tenant isolation are automated.
- **`T-DP-3` Contract tests for shared contracts**: `@quad/core` DTOs/WS/events validated.
- **`T-DP-4` Integration uses real Postgres/Redis** (Dockerized), not mocks, for stateful correctness.
- **`T-DP-5` Security/performance gates** where relevant; no fabricated results.

## 4. Test Layers
| Layer | Scope |
| --- | --- |
| **Typecheck/static** | strict TS + lint (no `any` in domain) |
| **Unit** | pure domain (`@quad/core`), services, components |
| **Integration** | api + real Postgres + Redis |
| **Contract** | request/response/WS/event shapes vs `@quad/core` |
| **E2E (Playwright)** | user journeys, incl. mobile/touch |
| **Security** | authz, CSRF/origin, no-`DC3`, integrity (`SECURITY.md` §18) |
| **Performance/load** | budgets `B01–B14` at load tiers (`PERFORMANCE.md`) |
| **Migration** | up/down, expand/contract, no destructive log change |
| **Accessibility** | axe + keyboard/ARIA (`FRONTEND.md` §10) |
| **Smoke** | post-deploy health/critical-path (`DEPLOYMENT.md`) |

## 5. Critical-Subsystem Test Matrix
| Subsystem | Must verify |
| --- | --- |
| **Event sourcing** | append-only; per-canvas ordering; idempotency; rebuild determinism (`ES-INV-*`) |
| **Database/projections** | atomic append+projection; tenant-scoped uniqueness; one row per `(canvas,x,y)` |
| **API** | catalog conformance; error model; idempotency; `COOLDOWN_ACTIVE`≠`RATE_LIMITED` |
| **WebSockets** | connect/subscribe authz; fan-out; reconnect convergence; monotonic guard |
| **Auth/session** | verification flow; domain allowlist; revoke-on-ban; CSRF/origin |
| **Multi-tenancy** | cross-tenant→404; no default tenant; no leakage |
| **Cooldown** | bounds 5–20; smoothing; fail-closed; one charge; no bypass |
| **Rendering** | snapshot/delta; dirty-region; crisp zoom; no per-pixel React re-render |
| **Moderation/audit** | compensating events; atomic audit; no hard delete; sanitized replay |
| **Replay/archive** | replay determinism; archive generation + reproducibility; immutability |
| **Analytics/leaderboards/profiles/heatmaps** | derived/rebuildable; aggregate-only; no `DC3`; no shame metrics |
| **Deployment** | migration dry-run; smoke; rollback drill; tenant-routing; Redis eviction-policy |

### 5.1 Replay check (canvas replay determinism)
`apps/api/src/services/replay-check.test.ts` is a differential test with a shrinker, the pattern of quant-systems-lab (an independent oracle, ADR 0002 there; a deterministic shrinker, ADR 0004 there). It needs no database.

- **The engine side** runs each command through the real rules in `@quad/core` (`decidePlacement`, `decideShield`, `decideSecondWind`), writes the event log and the live projection the way `gameplay-repository.place` and `placement-repository.rollbackPixel` do, and replays the log through the real fold (`gameplay.foldLog`, `gameplay.boardAt`, `gameplay.cellSurvivors`). The repository reads the same fold for point-in-time replay (`reconstructAt`), a cell's public history and both rollbacks, so the test covers the code those paths run.
- **The reference model** is written from `GAMEPLAY.md` §2 and §4 and the moderation stack (`MODERATION.md`), with no call into `@quad/core`: its own battery (a list of return times), power-up grants, shields with their relock and area limits, Bursts and a per-cell stack that a rollback pops.
- **The commands** are seeded and random: placements, Bursts, Shields, Second Winds and moderator rollbacks from three players on a 16x16 canvas, most of them in one 6x6 patch mid-canvas so cells are overwritten and shields get in the way, with the cooldown in force (5, 10 or 20 minutes) and the time between commands both varying; some gaps are exactly a cooldown, a shield's life or its relock, and the area limit is exactly one shield, so each rule is met on its edge to the millisecond. Events and Rally are not generated.
- **What must agree:** every command's verdict (accepted, or the refusal with its wait or shield end), the last sequence number, the final image byte for byte, the public replay halfway through the log (a placement rolled back later never shows), every cell's surviving history (seq, color, player), each player's plays (a Burst is one), counted placements, held power-ups and charges at the end, and the cells each player holds. The live projection must equal the replay of the stored log, and a second replay must give the same bytes and log.
- **A failure** is shrunk, greedily and deterministically, to a sequence from which no command can be removed (it drops chunks, then pulls each field toward zero) and printed with its seed: `replay check failed: …`, `seed 47 (reproduce: REPLAY_SEED=47 REPLAY_RUNS=1 pnpm check:replay)` and the minimal commands, one JSON object a line. A third test plants a bug (a fold that ignores rollbacks) and checks it shrinks to a placement and its rollback.
- **Where it runs.** Unit tests run seeds 1 to 300 (`REPLAY_RUNS`, `REPLAY_SEED` change that). The CI `quality` job's "Replay check" step runs `pnpm check:replay`, 20000 seeds in a few seconds (2000 miss the rarest edge, a shield raised the millisecond its relock ends); `REPLAY_SEED=100000 REPLAY_RUNS=100000 pnpm check:replay` explores fresh seeds.
- **What it cannot catch:** a mistake shared by the rules and the model's reading of `GAMEPLAY.md`, the SQL itself (the integration suite covers the stored projection and replay against Postgres), and events, Rally and the director, which it does not generate.
- **On a real database.** `scripts/replay-db.mjs` (`DATABASE_URL=… node scripts/replay-db.mjs [--canvas <id>]`, read-only, in one repeatable-read snapshot so a placement committed mid-check is no divergence) loads a canvas's stored `pixel_events` in sequence order, replays them through the same fold (`gameplay.foldLog`) and compares each cell's surviving top placement with the `pixels` projection: painted or not, color and owner. It prints the events checked and every divergence (up to ten examples per canvas) and exits 1 on any. `staging.sh replay` runs it after a load run (`PERFORMANCE.md` §21b). `apps/api/src/__tests__/replay-db.integration.test.ts` places, overwrites and rolls back through the real app and expects 0, then plants one divergence of each kind (a `PixelPlaced` in the log without its projection, a projection row with no placement behind it, a wrong color, a wrong owner) and expects exactly those 4; it fails if the check reads the log out of order or compares any cell but the top survivor. A second case commits a placement between the log read and the projection read and expects 0.

### 5.2 Every page fits its screen (layout regression)
A page that is exactly as wide as the screen can still be broken: a heading pushed out of its column, words cut off by their box, or one line laid over the next. "No sideways scroll" passes all three, and did on the day "Pick your name" lost its heading.

- **The audit** (`scripts/layout-audit.mjs`) runs inside the page and reports four things, each naming the element: `sideways` (the page scrolls sideways), `offscreen` (something read or pressed reaches past the screen's edge), `spills` (words need more room than their box has, sideways or downwards, or a parent that hides overflow cuts them off) and `overlaps` (two pieces of text share space). It measures the words themselves, not only their boxes, and only what a player can see: an ellipsis, a line clamp and a scrolling box are decisions and are left alone. Art that is meant to bleed or stack opts out with `data-layout="free"`, with the reason beside it.
- **The suite** (`pnpm test:e2e:layout`, `scripts/e2e-layout.mjs`) reads the list of pages from `apps/web/src/app`, so a new page is walked the day it is added, and opens each at 375×667, 768×1024 and 1440×900, signed out and signed in, plus a missing address on each host (which must answer 404) and all of first run: every card of the tour as a visitor and as a new account, every step of setup (with an empty name, a 24-character name and a taken one) and the last screen. A path with a `[part]` needs an entry in the script's `PARTS` (the look check, §5.3, reads the same list); without one the suite fails and says so. It needs the same local stack and variables as the other browser suites (§8a), and where that stack can text a code it verifies its account's phone from the log first; `E2E_SHOTS=<folder>` saves each screen that fails, `E2E_ONLY=/start,/plus` walks only those pages.
- **The arcade keeps its promises.** The same suite then opens the arcade as a visitor (`/`) and as a player (`/arcade`) with each "what next" card over the games: no pixel today, which is the server's own answer for a new player, then pixels painted over, an offer, and the widest one there is, Quad Pulse with three places (the suite answers `POST /next` itself for those three, since a scratch database has nothing painted over and nothing on sale). It does the same, as a visitor and with an offer, with another game on top than Quad: `scripts/e2e-games-file.mjs` changes the games file the stack reads for as long as the pass takes and puts it back, so `AFTERCLASS_GAMES_FILE` has to name a copy of `scripts/e2e-games.json`, never the file itself. Each is opened at three phones (the biggest 440×956), a tablet and five laptop windows from 1100×700 to 1920×1080 (`ARCADE_SIZES`), and fails with a sentence for each promise broken (`arcadeProblems`): the game on top is the one that should be; it has a key or a countdown and it is on the first screen, above the tab bar on a phone; its card never covers its art (Quad's mural excepted); the line under the stage arrived, fits the room kept for it when it is one of ours, and its label, words and key do not touch; the Daily band's crowd, name and key do not touch; the shelf holds an even number of covers in full rows, two rows past a phone's width, all one size and neither under 110px nor over 240px wide, its two rows never pulled apart; on a laptop Quad's mural and the line under it end level with the shelf; on a phone the motto takes one line, the stage is no taller than its scene, and from 800px tall the whole Daily band ends above the tab bar, also with "No pixel today?" over the games; in the "what next" card the character is drawn, the character, the words and the key do not touch, nothing reaches past the card's edge, and "No pixel today?" is one band of 90px at most; and on a laptop the stage, the line under it and both rows of covers end inside one view. With the Quad Pulse card two of these give way, as designed: the one view (the card takes a row of its own), and below a laptop's width the game's key on the first screen (the card stands above the game). That pass also runs the audit every page gets. A change to the arcade that breaks one of these is a regression, not a redesign; change the promise here and in `FRONTEND.md` first.
- **Every page has a way back.** After a page fits, the same walk asks how a player leaves it: a tab or the You button is lit, or a round key of at least 44px sits in the top left and leads to another page (`a.ac-back` on Afterclass, `a.quad-back` on Quad, the room's own key). Signed in, the key is pressed and the page must be left. A page with neither fails by name, which is how the staff controls on Quad were found to be a dead end for anyone but an admin.
- **Every picture loads.** On each page of the walk, the two not-found screens and first run, the suite watches the image requests (an `<img>`, an SVG `<image>`, a CSS background) and fails, naming the file, when one answers an error, ends on something that is not a picture (a redirect to a page), or arrives and cannot be drawn (each file that arrived is decoded again in the page, so a corrupt file inside an SVG or behind a CSS background is caught too). A shop's logo under `/sponsors/` was once redirected by the middleware and never served; the partners page's sample logo is the file that proves that path.
- **As a link in a chat.** The same suite reads every one of those pages the way Messages reads a pasted link (`scripts/unfurl-audit.mjs`; rules in `FRONTEND.md` §4b) and fails on one that would show as a gray box: no picture or one that does not load, no icon, a relative address, or a title that says the site twice. It also asks each host for `/apple-touch-icon.png`, `/apple-touch-icon-precomposed.png` and `/favicon.ico`, which must be images and never a page.
- **One class, one sheet.** `apps/web/src/stylesheets.test.ts` (unit) fails when two stylesheets give rules to the same class, which is what broke "Pick your name": the streak card and first run both styled `.st-head`. Its list of known doubles may only shrink. It also fails when a sheet reads a variable that nothing sets (`var(--name)` with no fallback, no sheet declaring it and no code naming it), because a declaration like that is thrown away whole: a renamed color or a font that is no longer loaded takes the rule with it and nothing else complains. A game's pages are drawn outside `.ac-root`, so a sheet outside `src/platform/` is held to the variables set outside it: a color only Afterclass's sheets name does not exist on Quad's screens (that is how the staff emergency switch lost its dark off state).
- **Where it runs.** The CI `browser_suites` job runs the suite after the platform suite, so the pages hold real things. A failure names the page, the size and the element.
- **What it cannot catch:** how a page looks (spacing, color, taste), states the walk does not reach (an open menu, a game in play), widths between the ones it opens, and real devices.

### 5.3 Every screen looks the way it was meant to (look regression)
§5.2 proves a page fits. It passed while the arcade went bleak and an email went out with its pictures missing, because fitting is not looking right. The look check compares pictures.

- **What it does.** `pnpm test:look` (`scripts/look/run.sh`) builds the pull request and the commit it started from, runs each against its own fresh database, photographs every screen of both, and sets them side by side. **No picture is stored in the repository: `main` is the reference.** A redesign becomes the reference the moment it merges, and nobody refreshes a baseline.
<<<<<<< HEAD
- **The screens** (`scripts/look/capture.mjs`). Every page under `apps/web/src/app` (`scripts/pages.mjs`, with the same `PARTS` as §5.2, so a new page is photographed the day it is added), on a phone (390×844, touch, 2x) and a laptop (1440×900), as five people: `out` (a visitor), `new` (an account just past first run), `active` (a player with tickets, a friend, a crew, a room with a stamp, today's daily game played, an event entered), `staff` (the desk, `/admin/*` only) and `app` (the active player in the iPhone shell: the phone size with the `AfterclassApp/…` user agent). Then the flows in `scripts/look/flows.mjs` for screens no address reaches (every step of first run), and every email in `apps/api/src/auth/email-catalogue.ts`, on a phone also as Gmail's dark mode on an iPhone draws it (`scripts/look/gmail-dark.mjs`: every color turned over, background pictures left alone; a stand-in, so a real phone has the last word).
=======
- **The screens** (`scripts/look/capture.mjs`). Every page under `apps/web/src/app` (`scripts/pages.mjs`, with the same `PARTS` as §5.2, so a new page is photographed the day it is added), on a phone (390×844, touch, 2x) and a laptop (1440×900), as five people: `out` (a visitor), `new` (an account just past first run), `active` (a player with tickets, a friend, a crew, a room with a stamp, today's daily game played, an event entered), `staff` (the desk, `/admin/*` only) and `app` (the active player in the iPhone shell: the phone size with the `AfterclassApp/…` user agent). Then the flows in `scripts/look/flows.mjs` for screens no address reaches (every step of first run, each "what next" card, the arcade with another game on its stage; each side reads its own copy of `scripts/e2e-games.json`, so a flow can change it), and every email in `apps/api/src/auth/email-catalogue.ts`.
>>>>>>> e97f3f6 (Arcade: Quad leads until launch, and the what-next note is drawn)
- **The people and their things** are made by `scripts/look/seed.mjs` through the API, with fixed names and wording, so the same build gives the same pictures. The same seed runs against both sides; a step the older side cannot do is skipped there. A step that fails on this branch fails the check, and so does a flow that stops halfway, even when `main` has the same fault: either would leave screens unphotographed.
- **What is not a change.** A clock is not a design: times of day, countdowns, "3 minutes ago", an account's invite code and the local port are rewritten to stand-ins of the same shape before the picture. Anything else that moves by itself (a live count, a sponsor's line, art that rotates by the day) carries `data-look="live"` on its element and is painted over; its box is still compared. The flash of an unlock (`FRONTEND.md` §9c-3) would land on whichever page a new account opened next, so each browser here is told its unlocks were cheered already; the platform suite is what checks the flash. A picture is retaken until two in a row match.
- **What fails it** (`scripts/look/compare.mjs`):
  - a screen changed or disappeared and the pull request does not say it meant to;
  - a screen will not hold still (make it the same on every load, or mark the moving part `data-look="live"`);
  - a page throws a script error, or shows a picture that did not load, and did not before;
  - an email carries a picture that is not a full `https` address on the site, or that the running web app does not hand to a stranger (no cookie) as a PNG, JPEG or GIF; or, for a picture carried inside the mail (`cid:`), one the mail does not carry or that is not one of those kinds.
- **Saying a change was meant.** Add one file, `look/changes/<short-name>.txt`, in the same pull request: a `#` line saying what changed and who asked, then the page paths, one a line (`*` stands for any run of characters; an email is `mail/<its name>`, a flow's screens answer to the page they start from). Only files the pull request itself adds or edits count, so an old file excuses nothing. Details: `look/changes/README.md`.
- **The report.** `.look/report/index.html` locally; in CI the `look-report` artifact and the job summary. Every changed screen is there as before, after and difference, with the reason given for it. That is what a redesign is approved from.
- **Emails, apart from their pictures.** `apps/api/src/auth/email-catalogue.test.ts` (unit) checks each catalogue email's pictures against the files in `apps/web/public/mail` (they exist, are PNGs, and have the shape the mail gives them), that the middleware leaves `/mail/` alone, and that no API file but the one layout writes mail HTML, so no email can carry a picture the catalogue does not check.
- **The iPhone app.** Its screens are the site's, photographed as `app`. The `ios_build` CI job compiles the shell for the simulator on every pull request. The shell's own three screens (opening, no signal, the share sheet) are not photographed yet: that needs an Xcode UI test target (`IOS.md` §4).
- **Where it runs.** The CI `look` job on every pull request; `verify` requires it. `LOOK_ONLY=/arcade,/room pnpm test:look` photographs only those pages while working; `LOOK_SELF=1 pnpm test:look` sets the last commit against itself and must find nothing, which is how a new `data-look` or seed step is proved steady.
- **Adding to it.** A new page needs nothing. A page with a `[part]` needs its entry in `PARTS` (`scripts/e2e-layout.mjs`, as for §5.2). A feature whose pages are empty without data adds a step to the seed; a record with a page of its own (an event, a crew) is handed back in the seed's `made`, and its page is photographed beside the "no such" one from `PARTS`. A screen behind a tap adds a flow. A new kind of email adds a catalogue entry. All in the pull request that adds the feature.
- **What it cannot catch:** whether a look is good (it only shows that it changed, and to what), sizes between the two it opens (§5.2 walks three for fit), states no flow reaches, real devices and real mail apps (a wall in front of a private test site hides the art from a mail app; `/mail/*` must be public on any host that sends mail), and behaviour, which the journeys in §8a hold.

## 6. Required Tests by Milestone Group
- **M0–M9:** static/build green; migration up/down; integration harness boots.
- **M10–M19:** event-sourcing + projection atomicity/idempotency; WS broadcast; reconnect; render seam.
- **M20–M29:** auth/session; tenant isolation; cooldown enforcement/fail-closed; rate limits.
- **M30–M39:** moderation compensation + atomic audit; profiles/leaderboards (DC2, no shame); a11y baseline.
- **M40–M49:** replay determinism; archive generation/reproducibility; analytics derivation.
- **M50–M59:** full security suite; load tests to budgets; DR restore drill; deploy smoke + rollback.

## 7. Merge-Blocking Rules
A PR **cannot merge** if: typecheck/lint fails · required unit/integration/contract tests fail or are missing · a touched critical subsystem lacks its matrix tests · security tests fail · a hot-path perf budget regresses (where gated) · docs/specs not updated with a contract change. (`TEST-INV-2`.)

## 8. Test Data / Fixtures Policy
Synthetic fixtures + factories (`@quad/testing`); tenant-scoped; **Rutgers data only as example/seed**. Deterministic where possible.

## 8a. Local Test Harness (`@quad/testing`)
The `@quad/testing` package provides reusable, dependency-light building blocks (no product behavior):
- **Fixtures**: `tenantFixtures()` (configured tenants from `@quad/config`) and `makeTenantFixture(overrides?)` (tenant-neutral, DC2-only, **no default tenant**).
- **Readiness helpers**: `waitForPostgres()` (real connect + `SELECT 1`) and `waitForRedis()` (RESP `PING` → `+PONG`): **protocol-level** checks, not just an open TCP port, so a container that has opened its port before the datastore is ready cannot produce a false-green. `waitForPort()` / `isDockerRunning()` are lower-level primitives.
- **Local URLs/creds**: `localTestDatabaseUrl()`, `tenantHost()`, `tenantHostHeader()`, `localTestUrl()`, local-only values matching `docker-compose.yml` (never secrets).

**Tiers & commands** (always run via Turbo so workspace deps `@quad/core`/`@quad/config` build first):
- **Unit** (no Docker; part of `pnpm check`): `pnpm test`.
- **Integration** (needs local datastores): `docker compose up -d postgres redis` → `DATABASE_URL=postgresql://quad:quad@127.0.0.1:5432/quad_test pnpm test:integration` (after `createdb` and `db:migrate:deploy` on that database) → `docker compose down`. The tests empty every table of the database they use, so there is no default: without `DATABASE_URL` the API's and the Ops MCP's integration tests stop before connecting (`apps/api/src/__tests__/test-database.ts`, the top of `apps/ops-mcp/src/ops.integration.test.ts`), and a bare `npx vitest run` that picks them up stops the same way. Never point it at a database you want to keep, such as the one a local dev server uses. `apps/ops-mcp`'s suite shares the test database with `apps/api`'s, which wipes tables between tests, so its `turbo.json` runs it after the api suite, never alongside. It creates a role of its own for the run (a copy of `deploy/sql/ops-readonly-role.sql` under a random name) and drops it after; a role is cluster-wide, so point it only at a local or CI database.
- **Legacy carry-over** (needs Postgres and a `psql` that may create a database): `PGPASSWORD=quad PSQL='psql -h 127.0.0.1 -U quad' pnpm check:legacy-migration` builds the pre-platform schema in its own scratch database (`quad_legacy_check`), seeds old-shape rows and proves the platform migration keeps them. CI runs it in the integration job.

- **Browser suites** (Playwright, against a running local stack and a scratch database they may write to): `pnpm test:e2e:quad` (`scripts/e2e-quad-gameplay.mjs`, the Quad arcade rules on the campus host, with the event director, the 9 PM Power Hour and the term Finale off so the only events are the ones it starts at any hour of the day, and that /canvas unfurls into a PNG card) and `pnpm test:e2e:platform` (`scripts/e2e-platform.mjs`, the Afterclass site on the platform root and the Quad subdomain: sign-in, first run, profile, shop and locker, friends, guilds and their progress, scores, achievements, inbox, events, workshop, the staff desk, Add your school, link previews (each shared page names an absolute `og:image` that answers a PNG), the way back (a cold link shows a key to the screen's parent, a visit from another screen steps back through history, tabs and You show no key, a desk shows the name and rooms instead, and Quad shows the account's own tickets and avatar and a key that lands on the arcade), the arcade moving by itself (with Quad on top and again with the bracket, whose stage is a drawn scene; on a phone every cover and that stage take a turn, with a mouse only that stage does, a tablet that comes off its trackpad starts, and nothing does for a player who asked for less motion; the page's clock is stepped by hand), Quad leading the arcade before launch and the "what next" card over it (drawn as the player's own character, standing at once when a player comes back to the page while the server's answer is held, moving nothing when it arrives, its key opening Quad and its decision counted as followed once), the arcade's Daily key following the account when somebody else signs in from another tab, and no sideways scroll at 375×812, 768×1024 and 1440×900). Each needs `E2E_URL`, `E2E_API_LOG` (the API's output; outside production sign-in links and texted codes are printed there) and `DATABASE_URL` of that same local database; the platform and layout suites also need `AFTERCLASS_GAMES_FILE`, the copy of `scripts/e2e-games.json` that the API and the web app were started with, to see the arcade with another game on top (with `E2E_REQUIRE_DAILY` set, as in CI, they fail without it); the header of each script has the stack recipe. `E2E_SHOTS=<folder>` saves a screenshot of every state, `E2E_CHANNEL=chrome` uses an installed Chrome. `pnpm test:e2e:layout` (§5.2) walks every page for fit with the same variables. All exit non-zero on any failure. The platform suite walks first run with the phone step when the server can text a code and without it when it cannot: the tour on a first open from the app, the way in, setup to the last screen, and an account that quits halfway (it is brought back to the step it left from the feed, the arcade, You, a room and `/`, is refused a play by the server until it has a name, and can sign out). An account a suite only needs past first run finishes it through the API (`scripts/e2e-first-run.mjs`), since every page sends an unfinished account back to it. Every account a suite makes signs in from one address, and sign-in allows ten calls a minute from one: past that a suite waits as long as the server's `Retry-After` says and asks once more (`scripts/e2e-sign-in.mjs`).

Integration tests target the Dockerized Postgres/Redis in `docker-compose.yml` (`TEST-INV-3`) and assert **protocol** readiness, not just port reachability.

## 8b. Synthetic Accounts (load tests)
A load run against a shared server signs in **synthetic accounts**: `User.isSynthetic = true` (migration `20261215090000_synthetic_users`), address `<name>+<tenant id>@synthetic.invalid`. `.invalid` is reserved (RFC 2606), belongs to no university and receives no mail, so no student can ever hold one and the magic-link sign-in can never reach one.

- **How they sign in.** `POST /api/v1/auth/synthetic` on a university's game host, body `{ "name": "<[a-z0-9-]{1,32}>" }`, header `x-synthetic-secret: <SYNTHETIC_SIGNIN_SECRET>`. The same name is the same account each time. The answer sets the normal session cookie.
- **Where it is refused.** On `afterclass.lol` and every host one label under it (`quad.afterclass.lol`, `www.afterclass.lol`) it answers `403` before anything else is read, whatever the server's settings (`isProductionHost` in `@quad/config`). Elsewhere it answers `404` unless the API has `SYNTHETIC_SIGNIN_SECRET` of 32 or more characters, and `403` for a wrong secret. A staging copy lives under a `staging` label (`quad.staging.afterclass.lol`) or on another domain. Never set the secret on production.
- **What their plays do.** A placement lands on the canvas and goes out over the socket like anyone's. Nothing else follows: no day or season tally, no tickets, no invite credit, no achievement or notification (`recordPlay` returns first; `settle` unlocks nothing). A recount from the event log (`scores.recountQuad`) skips them too.
- **Where they never appear.** Every scoreboard and guild score (`scores.eligible`, `guilds.scores`), the "x% of players" count behind achievement rarity (`progress.activePlayers`), a term archive's participants and top placers (`getArchiveStats`; their pixels still count in its placement total), the players counted for an event in the staff's game history (`game.participation`), and the leaderboard tallies. A real account is never turned into a synthetic one (`findOrCreateUserByEmail(email, true)` throws for it).
- **The rule for anything that counts people.** Analytics, funnels, cohorts and the staff Growth numbers add `realPlayer('<user id column>')` from `packages/db/src/platform/shared.ts` to their query, or filter `isSynthetic: false` in Prisma. The staff Growth report and the Ops MCP read their sign-up rows from the `ops_signups` view (migration `20261216093713_ops_views`), which filters `NOT u."isSynthetic"`, and `apps/api/src/__tests__/synthetic.integration.test.ts` checks a synthetic account is left out of them, as it does for the boards.
- **Not filtered.** The live "here now" count on the canvas counts sockets, synthetic ones included. That is why load runs happen on staging only.

The tests: `apps/api/src/__tests__/synthetic.integration.test.ts` (refusals, the marked account, no tallies, tickets, achievements or board rows, and the harness below in its local mode). `packages/config/src/platform.test.ts` covers `isProductionHost`.

**Socket load harness.** `scripts/load/socket-load.mjs` (Node, no dependency beyond the `ws` the API already has) signs in N synthetic accounts, opens one live socket each, places at a fixed rate and reports connect success, placement-to-delta latency p50/p95/p99, server errors and server memory. It refuses any target that is not local or under a `staging` label. `--local` sends every connection to 127.0.0.1, which is how the integration test above runs it at N = 5 on every CI run; `--dry-run` checks the target and prints the plan. How to run it on staging, and why never on production: `PERFORMANCE.md` §21a.

## 9. No Production Data
Never use real student/production data in tests/dev (`SEC-INV` privacy). `DC3` never in fixtures beyond synthetic.

## 10. No Fabricated Results
Test results are reported with the commands that produced them; a skipped/failing test is reported as such (`PROC-INV-10`).

## 11. CI Expectations
CI runs (Turbo-cached) lint → typecheck → unit → integration (PG+Redis) → contract → build → security/dep/secret scan → relevant e2e; perf/load on a schedule or pre-launch. The `browser_suites` job builds the API and web app, runs them against its own Postgres and Redis behind `scripts/dev-edge.mjs`, and runs the browser suites (Quad gameplay, the Afterclass platform, and every page fits its screen, §5.2) with the bundled Chromium; `verify` requires it. On a pull request the `look` job runs the look check (§5.3) and `ios_build` compiles the iPhone shell; `verify` requires both. Green required before deploy (`DEPLOYMENT.md` §14).

**Outdated runs.** A push to a pull request stops the run of its older commit, which can no longer merge. A run on `main` always finishes, and a stopped run fails `verify` rather than passing it (`scripts/ci-workflow.test.mjs`).

**Quad invariant catalogue.** `docs/GAMEPLAY.md` §14 is a table mapping each Quad rule that must never break (banked charges, per-charge deadlines, Land Rush, Burst consistency, the emergency switch, no double spend, no cross-university action, and the §12 risks) to the tests that hold it. `pnpm check:invariants` (`scripts/check-invariants.mjs`, Node only, no dependencies) fails if a named test file is gone or no longer has a running `it`/`test` with the exact name given (a `.skip` or `.todo` does not count); the `quality` job runs it before compiling anything. Renaming or deleting a catalogued test means updating the table in the same change; a new invariant gets its row and its test together.

## 12. Testing Invariants (`TEST-INV-*`)
- **`TEST-INV-1`** Every feature ships with tests; claims require commands + results.
- **`TEST-INV-2`** Critical-subsystem matrix tests gate merge; missing tests block.
- **`TEST-INV-3`** Integration tests use real Postgres/Redis, not mocks, for stateful behavior.
- **`TEST-INV-4`** Shared contracts have contract tests; `@quad/core` is the source.
- **`TEST-INV-5`** No production data, no `DC3` in fixtures, no fabricated results.
- **`TEST-INV-6`** Every change carries a regression test that fails without it: a fix has the test that would have caught the bug, a screen is in the look check (§5.3), a journey is in a browser suite, an email is in the catalogue. A look that changes is declared in `look/changes/`.

## 13. Diagrams
```mermaid
flowchart TB
  E2E["e2e (few)"] --> INT["integration (more)"] --> UNIT["unit + contract (most)"] --> STATIC["typecheck/lint (all)"]
```
```mermaid
flowchart LR
  L["lint/types"] --> U["unit"] --> I["integration (PG+Redis)"] --> C["contract"] --> B["build"] --> S["security/scan"] --> E["e2e"] --> GATE{"all green?"} -- yes --> OK["mergeable/deployable"]
  GATE -- no --> FIX["fix"]
```

## 14. Document Control
- **Path:** `docs/TESTING.md` · **Purpose:** full test strategy + merge-blocking matrix.
- **Dependencies:** `ENGINEERING_WORKFLOW`, `MILESTONES`, `SECURITY`, `PERFORMANCE`, all Phase 2 docs. **Consumed by:** every implementation milestone, `REVIEW_PROCESS`, CI (Phase 4).
- **Acceptance:** ☑ principles ☑ layers ☑ critical-subsystem matrix ☑ tests by group ☑ merge-blocking ☑ fixtures/no-prod-data/no-fabrication ☑ CI ☑ `TEST-INV-*` ☑ 2 diagrams ☑ no code/versions ☑ tenant-neutral.
- **Next:** `docs/OBSERVABILITY.md`.
