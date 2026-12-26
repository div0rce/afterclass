# Quad: Frontend Architecture (`apps/web`)

> **This document defines the web application: its shell, routes, component architecture, state model, integration seams, and the UX/accessibility/privacy/security responsibilities it owns.** It conforms to [`PRODUCT.md`](PRODUCT.md), [`PRINCIPLES.md`](PRINCIPLES.md), [`NON_GOALS.md`](NON_GOALS.md), [`ARCHITECTURE.md`](ARCHITECTURE.md), and [`SYSTEM_CONTEXT.md`](SYSTEM_CONTEXT.md); IDs are cited (`P-*`, `PRIN-*`, `ARCH-INV-*`, `CTX-INV-*`, `B*`, `DC*`).
>
> **⚠️ Dependency-order note.** The documentation manifest lists `RENDERING.md` as a dependency of this doc, but **`FRONTEND.md` is authored before `RENDERING.md`.** Therefore this document defines **only the web-app shell, UI/state boundaries, and the integration *seam* with `@quad/render`**, the dedicated canvas engine. **Deep canvas-rendering internals (dirty-region, batching, zoom math, GPU/2D strategy) are deferred to [`RENDERING.md`](RENDERING.md).** Where this doc touches rendering, it describes the *mount/feed contract*, not the algorithm.
>
> **Altitude:** frontend architecture only. **No** backend schemas, REST endpoint specs, WebSocket payload specs, database tables, or rendering algorithms. **No** versions (see [`TECH_BASELINE.md`](TECH_BASELINE.md)). **No** app code or package files.
>
> **Naming:** platform = **Quad**; **Rutgers Quad** = tenant #1 (a config example only). No tenant literal appears in UI logic or strings (`PRIN-CONFIG-OVER-CODE`, `ARCH-INV-8`).

---

## 1. Purpose & Scope

`apps/web` is the **presentation tier**: it renders the live canvas and surrounding experience, captures user intents, and orchestrates calls to the backend, and nothing more. It is the human-facing surface of the system black box described in `SYSTEM_CONTEXT.md`, operating from the **public-internet (`B1`)** and **authenticated-participant (`B2`)** boundaries.

**In scope:** Next.js app shell, route/page architecture, component hierarchy, client/server boundary, the client state model, integration seams (REST, WebSocket, `@quad/render`, `@quad/core`, `@quad/config`), mobile-first interaction, accessibility, tenant theming, in-UI privacy, moderation/reporting UI *shells*, error/offline/reconnect UX, and the performance/security/testing responsibilities the frontend owns.

**Out of scope (owned elsewhere):** canvas rendering internals (`RENDERING.md`), REST contracts (`API.md`), WebSocket payloads/lifecycle (`WEBSOCKETS.md`), auth mechanism (`AUTHENTICATION.md`), tenant resolution (`MULTI_TENANCY.md`), moderation tooling (`MODERATION.md`), shared component inventory/design system (`specs/ui`, `@quad/ui`).

---

## 2. Responsibilities vs. Non-Responsibilities

| `apps/web` **is** responsible for | `apps/web` is **not** responsible for |
| --- | --- |
| Presenting the canvas + UI and capturing intents (select color, choose cell, confirm) | **Deciding placement validity** — server-authoritative (`ARCH-INV-3`, `B2`) |
| Displaying the cooldown countdown from server-provided values | **Deciding cooldown eligibility** — server computes/enforces (`P-COOL-1`, `PRIN-FAIRNESS`) |
| Orchestrating data fetching + realtime subscription | **Owning truth** — the event log/projections are the source of truth (`ARCH-INV-1/2`) |
| Reflecting auth/session state in the UI | **Deciding tenant membership** — established at the auth boundary (`B2`/`B6`) |
| Rendering moderation/report UI shells and submitting intents | **Moderation authority/actions/audit** — server-side (`B3`, `P-MOD-4`) |
| Mounting and feeding `@quad/render` | **Low-level rendering** — `@quad/render` owns it (`ARCH-INV-7` analogue → `FE-INV-7`) |
| Theming per tenant via `@quad/config` | **Defining tenant facts** — config, not code (`ARCH-INV-8`) |

**Governing rule:** the frontend **renders and orchestrates; it never decides anything fairness- or security-critical, and never trusts its own state for those decisions** (`FE-INV-2`, `FE-INV-3`).

---

## 3. Next.js App Structure (High Level)

`apps/web` is a Next.js **App Router** application (version baseline in `TECH_BASELINE.md`; Turbopack is the default bundler there). High-level structure:

- **`app/`**: routes via the App Router. A **tenant-aware root layout** establishes theme + session context; nested layouts wrap feature areas. Server Components render shells, SEO, and initial data; Client Components own interactivity.
- **`components/`**: presentational + container components (the canvas surface, palette, panels, dialogs), composed from `@quad/ui` primitives.
- **`lib/`**: thin client-side seams: the typed REST client, the WebSocket client wrapper, the `@quad/render` adapter, data-fetching hooks, and tenant/theme bootstrapping from `@quad/config`. **No domain/business logic lives here**, it orchestrates and adapts.
- **`public/`**: static assets (non-tenant; tenant branding comes from config).
- **`tests/`**: component, E2E, a11y, and rendering-seam suites (§17).

The internal folder taxonomy is indicative; the binding rules are the boundaries (§6), state model (§7), and invariants (§18), not the directory names.

---

## 4. Route / Page Architecture

Routes are tenant-scoped (the active tenant is resolved upstream, mechanism in `MULTI_TENANCY.md`). Each page's *type* and *data sources* are fixed here; concrete endpoints/payloads are deferred.

| Page / Route (illustrative) | Nature | Auth | Primary data sources | Notes |
| --- | --- | --- | --- | --- |
| **Game host root** (`/` on a game or university host) | Server redirect | Public | None | Sends everyone to `/canvas`, which visitors can watch and sign in from; a new account is onboarded at `/start` (§9b). There is no separate signed-out landing page: the old `/welcome` and `/home` addresses redirect to `/canvas` (`src/platform/routes.ts`) |
| **Live canvas** (`/canvas`) | Client island over server shell | Public view / `B2` to place | REST snapshot + **WebSocket** deltas; the player's own cooldown (`GET /canvas/current/cooldown`) | The heartbeat and the game screen (§9); mounts `@quad/render` (§8); placement requires `B2` |
| **Auth entry / verification states** | Server + client | Transitional | Auth flow (mechanism → `AUTHENTICATION.md`) | States: signed-out, email-sent, verifying, verified, error; **no passwords** (`NG-ANON`) |
| **Pixel history** (the tag of a picked pixel) | Client, on the board (`src/canvas/pixel-tag.tsx`) | Public view | REST (per-pixel history) | Stands beside a picked cell, story and all, with nothing more to press (`P-ATTR-5/6`); shows `DC2` handle only |
| **Profile** | Server shell + client | `B2` (own) / public view per policy | REST (profile stats, heatmap) | `DC2` identity; respects profile privacy (`P-PROF-4`) |
| **Scores** (`/scores`, platform host) | Client | Public view; your own row when signed in | `GET /scores/boards`, `GET /scores` | `DC2` identities; boards, scopes and periods per `LEADERBOARDS.md`. The Quad host's old `/leaderboards` address redirects here |
| **Archives** (list + per-term) | Server-rendered | Public/`B2` | REST (archive index, term archive) + object-storage assets | Permanent, browsable (`P-ARCH-2`) |
| **Replay** (per-term) | Client | Public/`B2` | REST/asset (replay data) | Play/pause/scrub/speed/jump (`P-REPLAY-2`) |
| **Report flow** | Client dialog | `B2` | Submits report intent (REST) | Available to participants (`P-JOURNEY-6`) |
| **Moderator / admin surfaces** | Client **UI shells only** | `B3` (role-gated UX) | Submit intents (REST); read queues | **Authority is server-side**; gating is UX, not security (`FE-INV-10`) |
| **Deal calculator** (`/partners/deal`, platform host) | Client room (`src/app/(platform)/partners/deal`, `apps/web/src/platform/deal-calculator.tsx`, `sdl-` styles) | Public | REST (`GET /api/v1/partners/plans`) | Helps a shop owner pick a percent off and a minimum order (`SPONSORS.md` §8.3): the deal in one line, two orders stacked to scale on a counter, three sliders and a key that opens an email with the deal in it. Two columns from 900 px |
| **Partners** (`/partners`, `/partners/media-kit`, platform host) | Client rooms inside the Afterclass shell (`src/app/(platform)/partners`, `apps/web/src/platform/partners.tsx`) | Public | REST (`GET /api/v1/partners/kit`) | The shop sales page and a one-page printable media kit (`SPONSORS.md` §8). The sales page is art first, built phone first: a drawn shop on the room's stage, three drawn steps, the prices as two tiles (Free; the plan's price from Stripe through `GET /api/v1/partners/plans`, "Ask us" when none is set) with one line on renewing and cancelling, and one key to email us. Two columns from 900 px. The longer lists and the numbers (already floored by the API) are on the kit, which the page links only when the player count is a real number |
| **A shop's plan** (`/partners/plan/[token]`, platform host) | Client room (`src/app/(platform)/partners/plan/[token]`, `apps/web/src/platform/shop-plan.tsx`, `spl-` styles) | Public; the address is the key (`SPONSORS.md` §14) | REST (`GET /api/v1/partners/plan/{token}` and its `pay`, `portal`, `resume`, `cancel`, `keep`) | Built phone first. The stage is the shop itself in its own look (`shop-art.tsx`, `SPONSORS.md` §15), open while the code is on and shuttered while it is off, with whether the code is on, until when and what it renews at; under it the one next step, then cancel and the card (no pause: staff set one for a shop that asks). States: loading, not a plan, not paid, waiting for Stripe, on, paused, set to end, card failed, ended. Not indexed, and sends no referrer |
| **Terms / Privacy / Content policy** (`/terms`, `/privacy`, `/policy`, platform host) | Static rooms inside the Afterclass shell (`src/app/(platform)/terms`, `privacy`, `policy`) | Public | None | Mirror `TERMS.md`, `PRIVACY.md` and `CONTENT_POLICY.md` (the docs are authoritative, and the page never says so: it is written for players). Terms and Privacy are linked from sign-in and from You; the content policy from the Terms, where its way back leads, and from the moderator console. One set of rules for every game, so a game host redirects these addresses to the platform (`PLATFORM_PATHS`) |
| **First run** (`/start`, and `/signin`, which opens it on the email; platform host) | Client | Public up to the code; signed in after it | `POST /auth/verify/request`, `POST /auth/verify/code`, `GET /account/onboarding`, `PATCH /account`, `GET /players/{handle}` (is the name free), `GET /invites`, `POST /account/onboarding/complete`, `POST /auth/signout` | One flow, left to right, from the first open to the first game: a pixel to place, the sign-in, who you are, the daily and your room tried once. Also where an account that quit halfway is brought back from any page (§9b). No bar, rooms or tabs around it |
| **Semester Wrapped** (`/wrapped`, platform host) | Client (`apps/web/src/platform/wrapped.tsx`); each card is a PNG from `/wrapped/card/<kind>` | Signed in | `GET /wrapped`, `POST /shares` | The term as cards, one number and one picture each, side by side. The picture is drawn by the server from stored numbers and is the file Share hands over (`WRAPPED.md`) |
| **Invite** (`/invite`, platform host) | Client | Signed in | `GET /invites`, `POST /shares` | "Invite three friends. Unlock a reward. Every game." Seats, link with Share / Text a friend / Copy (each completed share counted per surface, `ANALYTICS.md` §13), links to @afterclass.lol, lifetime track, friends brought in (`INVITES.md`). Styles in `src/platform/invite.css` |
| **The arcade** (`/` for a visitor and `/arcade` for a player, on `AFTERCLASS_PLATFORM_HOST` only) | Server-rendered + five client islands (release countdown; Quad's animated mural; the Daily band's key; the `game` slot line; whose turn it is to move) | Public | Game registry (`src/platform/games.ts`, read per request); `GET /games/live` for the top game's live line (§9e); `GET /daily` for a signed-in player's key on the Daily band; `POST /slots/game` for the line under the stage | Parent-platform page, not a tenant page (`src/app/(platform)/page.tsx`). It sits inside the same Afterclass shell as every room, so moving between the Arcade and a room keeps one bar and tab bar (no flash); the homepage only drops the rooms' column width for its own wide shelf. It is a plain arcade with no map (`src/platform/landing.tsx`, layout in `src/platform/arcade.css`, classes `ar-*`), laid out the way a game company's storefront is: one game leads on a stage of its own, every other game is a cover of one size with one line under it, and no row is left short. **The week's game** (the hero: the live game, else the one most recently out, else a countdown to the first; before launch is set nothing has come out, so it is the earliest week's game that is open, which is Quad, and any other game open beside it stands on the shelf) has its art above its card, never under it: Quad's is its mural, filling the stage behind the card; any other game stands a drawn scene (`Stage` in `src/platform/covers.tsx`), or its cover until it has one. The card holds the name (sized to stay on one line), one line, and PLAY NOW or the countdown. **Under the stage** is the `game` slot line (`SlotLine`, `src/platform/sponsor-line.tsx`): "Sponsored · Presented by …" or "From Afterclass" on a ticket of its own, loaded in the browser (`POST /slots/game`) into room kept for it: a line of ours fits that room, so nothing moves when it arrives. A sponsor's coupon is a stub under the line and stands outside that room, so what follows it moves down once when such a ticket arrives (keeping a coupon's height for every ticket would leave a gap under all the others); see `SPONSORS.md`. **Today's game** (the Daily band, when the daily game is on) is one band: the crowd, the name and a key. The key says Play to a visitor; for a signed-in player it reads `GET /daily` (`DailyKey`, `src/platform/landing-client.tsx`) and says Play, Results, "Back tomorrow" (today's is closed) or "Not here yet" (no game today), so the band never sends anyone to an empty page. The answer is for one day: the key asks again a moment after today's game closes, and when the page is looked at again after a minute or more away. It is also one player's: when somebody else signs in from another tab, the key starts over and asks for them. **What next** (`NextCard`, `src/platform/next-card.tsx`, for a signed-in player; the server picks the card, ADR-0021) is a second band, over the week's game: the player's own character at the near end, what they say in a bubble with a small picture of it, and a key, the whole band one link. No pixel today: "No pixel today?" ("No Quad today?" when another game is on the stage, so the line always says which game it means) beside an empty square of the board whose pixel keeps not being there, on Quad's red. Pixels painted over: "We lost 14 pixels." beside nine squares with as many of them taken, eight at most. Quad Pulse (ADR-0022) lists its places under that line, each a link of its own. An offer (ADR-0023) takes its room's color and says who it is for, with no price, count or deadline. On a phone its bubble leaves the picture out, so the name fits on one line. A sponsor's line keeps its labelled ticket and never speaks as the player. The first time, the card comes after the page does, so it opens its own room; coming back to the arcade it is standing already, and the server's new answer replaces it in place. **The shelf** is one list of covers (`shelf()` in `games.ts` gives the order; art drawn in code in `covers.tsx`): first the games whose week is over, oldest first ("Still open" while playable and a link, "Ended" once put away); then any game open now beside the one on top ("Out now"); then the weeks ahead from the schedule (`loadWeeks`, ADR-0031), four at most, each with the day it opens, the nearest one counting down when the hero is not (a re-run week shows the game that comes back, or a cover of its own until an operator has named it); then any seasonal game (Valentine: `announced()` in `games.ts`, `VALENTINE.md` §2), saying "Coming soon" with no day and no link until it is switched on and open, then a link that says where its season stands; then games that are drawn and not built (Six Degrees, Outbreak, Hitman, The Button: `LATER` in `covers.tsx`, not in the registry), each saying "Later" with no day, no countdown and no link, so the page promises nothing it cannot keep. The shelf always holds an even number of covers, eight when there are enough (`laterCount` drops one "Later" cover rather than leave a row short). **The art moves.** Every cover has a part that plays a short move, and so does every stage (an `ac-*` class on the part, its keyframes in `platform.css`). With a mouse a cover moves under the pointer; with a finger there is nothing to hover, so the covers on screen take turns by themselves, one at a time, and the stage takes its turn on any device (`ArcadeMotion`, `src/platform/arcade-motion.tsx`, marks the piece whose turn it is with `data-play` for a second and a half). Nothing loops: a page of endless loops kept a slow phone's processor busy even at rest. A piece off screen, a tab nobody is looking at and a player who asked for less motion are given no turn. A new cover needs a moving part in both lists, hover and `data-play`, and `covers.test.tsx` fails without one. **Sizes.** A phone stacks the pieces: the motto on one line, the week's game on a stage no taller than its scene, its key on the first screen above the tab bar, and the shelf two across. On a phone 800px tall or more the whole Daily band is on that first screen too, with "No pixel today?" standing over the game as well: the stage gives up height for it. (A card with more to say, an offer or a list of places, comes first and pushes the Daily down.) From 621px the shelf stands in two full rows. From 1100px the stage and the shelf sit side by side under the motto and the Daily band, and the stage, the line under it and both rows of covers fit one view from 1100×700 to 1920×1080 (the page's width follows the window's height); a signed-in player's "what next" card sits in the stage's column, and the stage's scene gives up height for it before the page grows. The one card too wide for that column, Quad Pulse with its list of places (ADR-0022), takes a row of its own across the page there, its sentence beside its places; the page is then taller than one view by about that row, and the game's key is still on the first screen. Quad's mural then runs down to the shelf's last line with its card near the top; a drawn scene keeps a height of its own. Its places stand side by side only where the card itself is 820px wide or more (a container query in `next-card.css`), wherever a page puts it. `pnpm test:e2e:layout` holds the page to all of this (`TESTING.md` §5.2). Only a playable game is ever a link. Before launch is set (`AFTERCLASS_WEEK1_AT` unset, empty or invalid) there are no dates and no countdown: Quad, enabled, is playable and its hero says "Early access", the weeks ahead say "Week 2" to "Week 5", and nothing says "Out now" (ADR-0015, ADR-0018 §2.7). The mural is a client-side simulation, **not canvas data** (see §4a). See `MULTI_TENANCY.md` §12a |
| **Squirrels** (`/squirrels`, platform host) | Server page that reads the game's switch, then a client game (`src/platform/squirrels.tsx`, `squirrels-scene.ts` in three.js, `duel-client.ts`, `squirrels.css`) | Public: a visitor plays the computer in their own browser; a match against a student needs an account | `GET /duels/squirrels`; the socket `/api/v1/duels/squirrels/ws` | The lobby, the queue, the match and the result on one page (`SQUIRRELS.md`). three.js loads with this page and no other |
| **Valentine** (`/valentine`, platform host) | Server-rendered frame (`src/app/(platform)/valentine`, `src/platform/valentine.tsx`, art in `valentine-art.tsx`, `vl-` styles), read per request; the room itself is a client island (`valentine-room.tsx`) | Public; the cards, joining and the match need an account that is 18 or older | None while the game is off (the season's days come from `valentineStatus` in `@quad/config/games`). On: `GET /valentine`, `POST /valentine/answer`, `/join`, `/leave`; `PATCH /account` for the age answer; `PUT /blocks/{handle}` and the shared report dialog | `VALENTINE.md` §8. Off (the default) it is the heart in two halves on the room's pink, the name and one line on an ink counter: "Coming soon." from December 1 to February 14, "Closed for now." the rest of the year, with nothing to press and nothing about a player. On, the same stage is played: today's cards one at a time, the short survey, joining as five one-question screens, then the match. `ValentineScreen` draws every state from what the server said and holds none of the game; `ValentinePlay` loads and sends, and asks again at the moment matches come out |
| **Staff Sponsors** (`/admin/sponsors`, platform host) | Client | Admins (moderators see a locked door) | `GET /staff/sponsors`, `POST /staff/sponsors`, `POST /staff/sponsor-placements`, `POST /staff/sponsor-placements/{id}/approve\|end` | Every placement with its state (draft, scheduled, live, ended), maker and approver, and true views and clicks; Approve on another admin's draft (your own says another admin approves it); End now / Throw away with a reason. Forms for a placement (with a live preview of the labelled line) and a sponsor (category required; banned categories listed). House lines with their counts. Event pages carry the `event` slot line under their crumbs (`SPONSORS.md`) |
| **Ambassadors** (`/ambassadors`, `/ambassadors/certificate/<term>`, platform host) | Client | Signed in | `GET /ambassadors`, `POST /ambassadors/apply`, `GET /ambassadors/certificate/{term}`, `POST /shares` | Apply with a reason; once approved, the true counts (link opens, signed up, played), the ordinary invite link with Share / Text a friend / Copy, the campus board for the term, past terms; a printable certificate with the resume line to copy and a PNG (`/ambassadors/certificate/<term>/image`, the player's own session, `private, no-store`). The profile shows an Ambassador sticker while active. Staff decide in the desk's Ambassadors room (admins). Styles in `src/platform/ambassadors.css` (`AMBASSADORS.md`) |
| **Afterclass+** (`/plus`, platform host) | Client | Signed in | `GET /plus`, `POST /plus/checkout`, `POST /plus/portal` | The price as Stripe has it, the perks, a required "I am 18 or older" box, and the renewal and cancel terms next to the Subscribe button; a subscriber sees the renewal or end date and Manage subscription (Stripe's Customer Portal). Both buttons send the browser to a Stripe-hosted page; no card field exists in the app. The profile shows a Plus sticker while subscribed; staff see counts in the desk's Afterclass+ room (admins). Styles in `src/platform/plus.css` (`PAYMENTS.md`) |
| **Store** (`/store`, platform host, reached from You) | Client (`src/platform/store.tsx`) | Signed in | `GET /store`, `POST /store/checkout`, `POST /store/claim` | Two columns on a wide screen, one on a phone. The season: its points (the server's sum), a meter to the next tier, and a ladder of tiers with the free track and, while the pass is on sale or owned, the pass track side by side (locked cells show a lock), and Claim when something reached is unclaimed. For sale: one "I am 18 or older" box for the column, then the pass, the starter pack (its tickets, its item and that item's real shop price, added up) and each drop (its art and "N of M left", the database's count), each with its price as Stripe has it and a one-payment line next to the button. Buy sends the browser to Stripe Checkout. Nothing is shown for sale without a configured price. The profile shows a prestige rank sticker, and its owner the tickets spent and the next rank. Styles in `src/platform/store.css` (`PAYMENTS.md` §11, `ECONOMY.md` §9) |
| **Afterclass rooms** (platform host: `/locker`, `/achievements`, `/friends`, `/guilds`, `/guilds/<address>`, `/events`, `/invite`, `/workshop`, `/market`, `/schools`, `/u/<username>`, `/notifications`, `/settings`) | Client pages inside the platform shell (`src/app/(platform)`), built from one kit (`src/platform/ui.tsx`, `social.tsx`, `wardrobe.tsx`, `rooms.css`, `social.css`, `shop.css`, `locker.css`) | Afterclass account | Account API (`API.md` §12a) and the ticket economy (`API.md` §12.1, `ECONOMY.md`) through `src/platform/api.ts` | Every action is decided again on the server; in-room menus and confirmations are native `popover` and `<dialog>` (getting around never is: see §9c); a room owns one color; a price, a balance or a count on screen is always the server's; no chat, no feed, no presence |
| **Feed** (`/feed`, platform host) | Server page that reads the game registry for this week's game, then a client reel (`src/platform/feed.tsx`, `feed-card.tsx`, `feed-art.tsx`, `feed-mix.tsx`, `feed-match.tsx`, `feed.css`) | Public catch-up at a campus (`?campus=` for a visitor); the endless mix and the quick match need an account | `GET /feed`, `POST /feed/seen`, `PUT /feed/me`, `GET /feed/mix`, `POST /feed/mix/:id`, `POST /feed/reset`, `POST /quick` | One card to a screen, scrolled inside the page with a stop on every card; each card is a scene drawn in code from what the API sent, on an ink counter with one line and one key. No footer on this page. Owned by `FEED.md` (§3 the cards, §7.7 the reel, §7.8 the look) |
| **Shop** (`/shop`, platform host; the ticket purse in the top bar opens it) | Client (`src/app/(platform)/shop/page.tsx`, `src/platform/shopfront.tsx`, `shop-tray.tsx`, `shopfront.css`) | Public; buying needs an account | `GET /shop`, `GET /wallet`, `GET /streak`, `POST /shop/:id/buy`, `POST /streak/freezes`, `PUT /locker/equipped/:slot` | One screen of shelves and a tray that rises with the thing that was tapped (§9d-3) |
| **Room** (`/room`, `/room/[handle]`, platform host) | Client pages (`src/platform/room.tsx`, `room-scene.tsx`, `room-keys.tsx`, `room-outside.tsx`, `room-hall.tsx`, `world/`, `room.css`) | An account. Another player's room opens only to those its owner lets in | `GET /room`, `GET /room/shop`, `GET /rooms/:handle`, `POST /shop/:id/buy`, `PUT`/`DELETE /room/placements/:itemId`, `POST /room/clear`, `PUT /room/floor`, `PUT /room/wallpaper`, `PUT /room/entry`, `GET /room/halls`, `PUT /room/hall`, `POST /room/loans`, `POST /rooms/:handle/stamp`, `DELETE /room/stamps/:handle` | The room drawn corner-on (2.5D) is the whole screen: it covers the shell's bar and tabs, is dragged and pinched like a game board, and one bar of five keys floats over the bottom of it. Pieces are pixel art from the API, the building is the hall its owner lives in, drawn in the page a slice at a time (`hs-` styles) under the campus's real sun, moon and weather. A piece chosen lands in the room picked, slides under a finger by quarters of a tile, turns and is locked; one from the shop is tried there before it is bought. Owned by `ROOM.md` (§2 the drawing, §5 moving things, §5a the shop, §12 the states) |
| **You** (`/you`, platform host) | Client page inside the platform shell (`src/app/(platform)/you/page.tsx`) | Public; a visitor sees the same map with a sign-in card | The signed-in player from `usePlayer`; `GET /streak` for the streak card | The player's face as a key to the character maker (a pencil on it, or "Make it you" until they have made one), their name as a key to their profile and the Settings gear beside them, the streak card (§9d), then every room the tab bar does not hold as a door with a name and no caption or section heading (`.ac-ways`, listed in `src/platform/hub.ts`, which the iPhone app's You is written from): four big doors (Shop, Locker, Friends, Scores), twelve keys (Daily, RPS, Drops, The Hunt, Crews, Events, Achievements, Wrapped, Invite, Workshop, Market, Store) and Afterclass+ across the bottom; then Staff desk (staff only) and Sign out, and Ambassadors and Add your campus as plain links. The You button, your face in the top bar, opens it (§9c) |
| **Link previews and icons** (`/opengraph-image`, `/twitter-image`, `/invite/card`, `/schools/<slug>/opengraph-image-*`, the same under `/u/<username>`, `/room/<username>`, `/guilds/<address>`, `/rps`, `/drops` and `/d/<code>`, `/og/afterclass.mp4`, `/icon/32`, `/icon/192`, `/apple-icon`, `/apple-touch-icon.png`, `/favicon.ico`; every host) | Image routes (PNG, drawn by `next/og`) | Public | Quad's card reads the public canvas snapshot; a school's card its name; nothing else | What a message app shows under a shared link, and the site icon. See §4b |

---

### 4a. Design realization & deferred UI data

The screens are skinned to the design system in [`specs/ui/DesignSystem.md`](../specs/ui/DesignSystem.md). The design comps depict some affordances that have **no backing field or endpoint yet**; the frontend **omits them rather than fabricating data** (`FE-INV-2` posture — the UI shows only what the server provides). Tracked omissions, by screen:

- **Live canvas:** a live painter count, a total-pixels figure, and a global cooldown chip are omitted (there is no stats endpoint; the screen shows the player's **own** countdown). The "just placed" feed is real: it is seeded from `GET /canvas/current/placements/recent` and extended by live `PixelPlaced` messages, never simulated. A custom color is mixed in the tray (a hue strip and a shade field, §9a) and travels as an encoded color value (`encodeCustomColor`, `@quad/config`). Wherever a color is told in words, a mixed one goes by the name of the color it is closest to (`colorNameForValue`: the nearest named shade in OKLab, which is how near two colors look), never as "Custom" or a hex code.
- **Afterclass homepage mural:** Quad's art on the homepage (`pixel-timelapse.tsx` over `campus-territories.ts` + `campus-art.ts`) is a **client-side simulation, not canvas data**. It is a randomized collage of campus and org artwork that paints in and then gets raided, redrawn every animation frame. It pauses off-screen or in a hidden tab, and shows a static settled board under `prefers-reduced-motion`: one chosen board, the same on every visit (`opened` in `pixel-timelapse.tsx`), so a picture that is looked at rather than watched is one picked by eye, and the look check (`TESTING.md` §5.3) can compare it.
- **Sign in (the code):** once a link is sent, the card has one more field, "Code", for the six digits in the same mail (`autocomplete="one-time-code"`, numeric keys, spaces accepted), and a "Sign in" key. A wrong or spent code says "That code didn't work." and the field stays. It only works in the browser that asked (`AUTHENTICATION.md` §6). The tab remembers that a mail is on its way (`signin:pending` in `sessionStorage`: a time, no address, 15 minutes), so a reload, or the iPhone app coming back from Mail, still shows the field; without the address it says "your email" and offers no "Send it again".
- **Sign in:** accepted-domain chips are omitted — the allowed-domain list is a tenant fact **not** in `PublicTenant` (would violate `FE-INV-6` if hardcoded); link-expiry minutes and the post-verify handle are omitted (not delivered to the client).
- **Profile** (`/u/<username>`, platform host): the card, the strip of figures and the Style tray are `PROFILES.md` §5b (`profile-look.tsx`, `profile-look.css`, prefix `pf-`). pixels placed, still standing, longest streak and favorite color come from the profile DTO; a recent-placements list is omitted (no field for it).
- **Archives:** per-card pixel/painter/day counts are omitted on the list (the summary carries none); the per-term "days" stat is omitted. Each card does show its term's finished picture (`src/archives/archive-thumb.tsx`), painted from that term's final snapshot, which the card asks for only once it is near the screen; until it answers the card shows the board's size. A term's name travels in the address encoded and is read back with `termFromParam` (`src/archives/term-param.ts`), so a name with a space in it ("Fall 2026") opens.
- **Replay:** calendar date/month labels are omitted — the engine exposes only an event sequence, so progress is shown as a sequence-based "% of term"; the jump-to-moment and per-pixel-replay feature cards are omitted (no deep-link or per-cell-history surface).
- **Moderation:** only the real Resolve / Dismiss actions render; roll-back / suspend / ban, the summary stat cards, and the audit-log timeline are omitted (no endpoints).

**Deferred follow-ups (separate changes, owning docs update when built):** expand the canvas palette toward the ~32-colour target (`@quad/config`, `P-CANVAS-4`); surface tenant accepted email-domains (`@quad/config` / `AUTHENTICATION.md`); a recent-placements field on the profile (`PROFILES.md`), per-term archive card stats (`ARCHIVES.md`); moderation roll-back/suspend/ban + queue counts + audit feed (`MODERATION.md`); and promotion of the token/primitive layer into `@quad/ui`.

### 4b. Link previews and icons

A link texted or posted anywhere unfurls into a card, and every tab and search result shows the host's own icon. All of it is drawn in code by `next/og` (Satori and Resvg), in `src/og/`.

- **Head tags.** The root layout's metadata comes from `src/og/site-metadata.ts`, per host. The homepage is "Afterclass · New game every week" and every other page on the platform root goes by its own name, `%s · Afterclass`; a game host is "Quad · Afterclass" with `%s · Quad`. Every page carries `og:site_name` Afterclass, `og:title`, `og:description` and `twitter:card` `summary_large_image`. The shared title (`og:title`, `twitter:title`) is the page's own name and never the site's ("New game every week", "Quad", "The Hunt"): Messages prints the site under it, and Apple's technote TN3156 asks that it not be said twice. The tab's `<title>` keeps the site's name. A page with a card of its own builds its tags with `shared()` in `src/og/shared.ts`. `metadataBase` is the request's own host and scheme (always https for a public host, `schemeFor` in `src/platform/routes.ts`), so every `og:image` is an absolute URL, as iMessage and Discord require; a host we do not serve gets no `metadataBase`, so a forged Host header never becomes a link in our page. Rooms set their own tab title with `<title>` (`src/platform/ui.tsx`), so the platform root's metadata has no default title: a browser shows the first `<title>` in the page, and a default stood in front of every room's. `pnpm test:e2e:layout` reads the name of every page it opens.
- **Cards (1200x630 PNG).** `src/app/opengraph-image.tsx` (and `twitter-image.tsx`, the same image) answers on every page without its own card:
  - on the platform root, the Afterclass card: the wordmark, "New game every week." and the shelf of covers from the emails (`public/mail/shelf.png`);
  - on a game host, Quad's card: its pixel lettering, "One campus. One canvas." and the **live canvas** in a frame. The server reads the public snapshot the canvas page paints from (`/api/v1/canvas/current/snapshot`, through `QUAD_API_UPSTREAM` or `API_PROXY_ORIGIN` with the game host as the Host header, `src/lib/server-api.ts`), crops it to the painted part and draws it with hard pixel edges (`src/og/canvas-art.ts`). The read is cached for five minutes per host, failures included. An empty or nearly empty canvas (under 12 painted pixels) or an API that cannot be reached shows a stand-in canvas (a pixel heart) instead; the card is never a broken image.
  - `/feed` has a card of its own: "FEED" beside a reel of three cards on the night (`feedCard` in `src/og/cards.tsx`). `/daily` has one too, the crowd on its green. `/bracket` has one, the field drawn as a tree on its gold (`bracketCard`). `/blackout` has one, a hall at night with some windows on, the same picture whoever has shown up (`blackoutCard`). `/valentine` has one, the heart in two halves on its pink (`valentineCard`). `/squirrels` has one, the squirrel from its cover on the lawn (`squirrelsCard`). A signed-in player's `/` is sent to the feed, so their copy of the link unfurls as the feed; a crawler carries no sign-in and gets the Afterclass card.
  - `/schools/<slug>` has a card with the school's name ("AFTERCLASS at ..."; `src/platform/school-name.ts`, the same name the page shows).
  - An invite: a platform invite link (`/r/<code>`) lands on `/?invited=1`, whose preview is "You're invited to Afterclass" with its own card (`/invite/card`, `src/og/invited.ts`); `/invite` itself unfurls the same way. A game invite lands on the game, so it shows Quad's card. No card carries a player's name, email, phone or anything else private.
  - Links players paste to each other are drawn from the address alone and never ask the API, so a card says nothing its link does not already say: `/u/<username>` is the player's mark and `@username` on the mark's own color (`profileCard`); `/room/<username>` is the room's door with the mark on it and "KNOCK KNOCK.", never the room, which stays its owner's to show (`roomCard`); `/guilds/<address>` is three flags and "CREW", the same for every crew (`crewCard`); `/rps` and each bracket of it is the cover on its side (`rpsCard`); `/drops` and a sticker's own `/d/<code>` are the season's stickers, the same for every code (`dropsCard`). An address that is not a username, or is a name no account may take (`cardHandle`, with the same `rejectName` as sign-up), gets the Afterclass card and the root tags. The longest username in the widest letters still fits: it breaks onto a second line on a profile and is cut on a room's sticker.
  - **The clip.** On the platform root the head also names `og:video`, `/og/afterclass.mp4` by its whole address: Apple's note on rich previews (TN3156) says Messages plays a plain MP4 named there in the bubble; where it does not, the picture shows as before. Not yet seen playing: on 2026-12-25 Apple's fetcher on a Mac downloaded the clip from a plain local server but handed back no video, so it is to be looked at again on the live site. It is the Afterclass card's own entrance (the shelf comes up, the wordmark drops in, the sticker is slapped on, the confetti lands; `homeCard({ at })`), 3.5 seconds, about 100 KB, ending on exactly the still card. It is baked by `node scripts/build-preview-clip.mjs` (needs ffmpeg) into `public/og/`, with a hash of three of its frames beside it; `src/og/clip.test.tsx` fails when the card is redrawn and the clip is not baked again. A page with a card of its own replaces the root `openGraph` and so never carries the clip.
  - Every image answers `Cache-Control: public, max-age=300`.
- **Icons.** `src/app/icon.tsx` serves a 32px tab icon and a 192px one (a multiple of 48, as Google Search asks); `src/app/apple-icon.tsx` a square 180px home-screen icon. `/apple-touch-icon.png`, `/apple-touch-icon-precomposed.png` and `/favicon.ico` (the 32px icon in an ICO wrapper) answer the same icons at the addresses phones and browsers ask for without being told. The platform root shows Afterclass's mark (a paper "A" in Dela Gothic One on the night, with one ticket-yellow pixel); a game host shows Quad's pixel "Q" on its red field, the Q of its cover. Both read at 16px.
- **Fonts.** Satori only uses fonts it is handed, and only TTF/OTF/WOFF. `src/og/assets/` holds Latin subsets of the site's own Dela Gothic One and Figtree (800), both SIL Open Font License; the build traces them into the standalone output because they are read by literal path. A card is read at about 300px wide in a chat bubble, so every word on one is at least 30px.
- **Proxy.** `/opengraph-image`, `/twitter-image`, `/apple-icon`, `/apple-touch-icon*`, `/og/*` and `/icon/*` are left out of the host routing (`src/proxy.ts` matcher), so the platform root answers its own.
- **Tests.** `src/og/cards.test.tsx` renders every card and icon on each kind of host and checks the PNG and its size, and checks each host's head metadata; `OG_PREVIEW_DIR=<folder>` writes the PNGs there to look at. `scripts/e2e-platform.mjs` and `scripts/e2e-quad-gameplay.mjs` read the shared pages' HTML as a crawler would and fetch the `og:image` it names. `scripts/e2e-layout.mjs` reads **every page the app has** the way Messages does (`scripts/unfurl-audit.mjs`: Messages' own user agent, no sign-in, no JavaScript) and fails on a page with no picture, a picture under 900px wide or one that does not load, no square icon of 108px or more, a relative address, a title that carries the site's name, a page over 1 MB or a clip that is not an MP4; a new page is read the day it is added. `src/og/clip.test.tsx` holds the clip to the card.
- **What cannot be checked here.** Whether a bubble is rich on a given phone is also the phone's doing: Messages shows a plain gray bubble for a link in the middle of a sentence, for a sender who is not in the recipient's contacts until they tap, for an SMS, and for any site behind a sign-in wall (the private test site always). Apple's own fetcher (`LPMetadataProvider` in LinkPresentation) run on a Mac against the live site is the true test; on 2026-12-25 it returned the title, the 1200x630 picture and the 180px icon for both hosts.

---

### 4c. What crawlers are told, and the page for a missing address

- **One list, three files.** `src/og/site-map.ts` holds, for each kind of host, the pages anyone can read signed out and the prefixes that are a player's own rooms, sign-in or staff pages. `app/robots.ts` (`/robots.txt`) allows the site, disallows those prefixes and names the sitemap; `app/sitemap.ts` (`/sitemap.xml`) lists only the public pages; `app/llms.txt/route.ts` (`/llms.txt`) says in plain text what the site is and links the same pages. Each answers for the host that asked (Afterclass on the platform root, Quad on a game host), with `https` on any public host. A host we do not serve gets `Disallow: /`, an empty sitemap and a 404 for `llms.txt`, so a forged Host header never becomes an address. Invite links (`/r/...`) stay open so their previews unfurl. The proxy lets the three files through untouched (`src/proxy.ts` matcher).
- **Adding a page.** A new public page worth finding goes in `PUBLIC`; a new signed-in or staff area goes in `PRIVATE`. `src/og/site-map.test.ts` fails if a page is in both.
- **A missing address** (`app/not-found.tsx`, drawings in `src/lost/lost.tsx`, styles `src/lost/lost.css`, classes `lost-*`) answers 404 with `noindex` and a drawn page in the host's own look: inside the Afterclass shell, an arcade machine whose screen reads 404 under a taped "out of order" note; on a game host, a Quad board whose pixels spell 404 around one unplaced cell. One line of words and one button back (the games, or the canvas). On the platform root an unknown top-level address still redirects home (`routes.ts`); the 404 is what an address under a real room shows.
- **A room that breaks** (`app/(platform)/error.tsx`) stays inside the Afterclass shell and shows the same machine reading OOPS, one line and a Try again button that redraws the room. Only the error's server digest is logged in the browser, never its message.
- **Tests.** `src/lost/lost.test.tsx` (the letters stay inside the machine's screen; each page has one heading, a described drawing and one way on); `src/og/site-map.test.ts` (hosts, https, no page both public and private, forged hosts); `scripts/e2e-layout.mjs` opens the missing page on both hosts (status 404, the drawing present, fits at three sizes) and fetches `robots.txt` and `sitemap.xml` on both.

## 5. Component Hierarchy (Architecture Level)

A logical hierarchy (not an exhaustive prop list). The canvas page is the critical surface.

```mermaid
flowchart TD
  ROOT["RootLayout<br/>(TenantThemeProvider · SessionProvider)"]
  ROOT --> NAV["AppChrome (Header / Nav / Footer)"]
  ROOT --> PAGES["Routed pages"]
  PAGES --> CANVAS["CanvasPage (client island)"]
  PAGES --> PROFILE["ProfilePage"]
  PAGES --> BOARDS["ScoresPage (platform host)"]
  PAGES --> ARCHIVE["ArchiveBrowser"]
  PAGES --> REPLAY["ReplayPlayer"]
  PAGES --> MODSHELL["Moderation/Admin Shells (role-gated UX)"]

  CANVAS --> VIEWPORT["CanvasViewport<br/>(mounts @quad/render)"]
  CANVAS --> PALETTE["PalettePicker (from @quad/config)"]
  CANVAS --> COOL["CooldownIndicator (display-only)"]
  CANVAS --> COORD["CoordinateReadout"]
  CANVAS --> INSPECT["PixelInspector / HistoryPanel"]
  CANVAS --> CONFIRM["PlacementConfirm (deliberate 2-step)"]
  CANVAS --> CONN["ConnectionStatus (reconnect UX)"]

  REPLAY --> SCRUB["TimelineScrubber + SpeedControls"]
  MODSHELL --> REPORTQ["ReportQueue / ActionForms (submit intents only)"]
```

- **`CanvasViewport`** is the only component that touches `@quad/render` (the seam in §8); everything else is standard React composed from `@quad/ui`.
- **`CooldownIndicator`** is strictly a display of server-provided state (§7); it never gates placement itself.
- Moderation/admin components are **shells** that submit intents and display server-provided queues/state.

---

## 6. Client / Server Component Boundary

- **Server Components** render: marketing/landing, SEO metadata, page shells, archive/leaderboard listings, and initial data hydration (fast first paint, no client JS for static parts).
- **Client Components** own interactivity: the **CanvasViewport** (a client island), palette, cooldown indicator, inspectors, replay scrubber, dialogs, and anything driven by realtime updates or gestures.
- **Rules:**
  - The live canvas is a **client island** mounted within a server-rendered shell so the page is fast and SEO-friendly while the canvas stays fully interactive.
  - Request-time server APIs are awaited per the App Router model (see `TECH_BASELINE.md`); the frontend does not assume synchronous request data.
  - **No business logic in either kind of component** (`FE-INV-1`): data fetching lives in server components or dedicated client data hooks; decisions live on the server.

---

## 7. State Model

Five state categories. **Every authoritative value is server-owned; the client holds mirrors and view state.**

| State | Source of truth | Owner in `apps/web` | Lifetime | Notes |
| --- | --- | --- | --- | --- |
| **Server-sourced data** (canvas snapshot, profiles, boards, archives) | Server (REST) | Data-fetch hooks/cache | Cached + revalidated | Read model; never mutated client-side except via server round-trip |
| **Local UI state** (view transform/zoom/pan, selected color, open panels, dialog state) | Client | Component/local store | Session/ephemeral | Pure presentation; safe to own fully |
| **Realtime canvas state** (live deltas) | Server (WebSocket) | WS client → render adapter | Live; rebuilt on reconnect | Deltas applied over the snapshot; **converges to server truth on reconnect** (`ARCHITECTURE.md` §11) |
| **Cooldown state** (remaining time) | **Server** (global, authoritative) | The Place button (display) | Until next placement allowed | **Display-only countdown** derived from server values: read on load from `GET /canvas/current/cooldown`, then restarted by each placement result or `COOLDOWN_ACTIVE` rejection; never a client decision (`P-COOL-5`, `FE-INV-3`) |
| **Auth/session state** | **Server** (session) | SessionProvider (read-only reflection) | Session | UI reflects membership/role; UI gating is UX, not enforcement (`FE-INV-10`) |

**Principle:** local UI state may be fully client-owned; **fairness/identity/validity state is only a reflection** of server truth. On any divergence (e.g., after reconnect or a rejected placement), the client re-syncs to the server (§14).

---

## 8. Integration Seams

Five seams, each a thin, typed boundary. The frontend owns the *adapter*, not the other side's internals.

1. **REST client**, a thin wrapper issuing authenticated requests, typed end-to-end by **`@quad/core` DTOs**. It carries no business logic and defines no shapes of its own. Endpoint contracts → `API.md`.
2. **WebSocket client**, connects to the tenant/canvas channel, applies inbound updates, and handles reconnect by re-fetching a snapshot and resubscribing. Messages are typed by **`@quad/core` WS schemas**. Lifecycle/payloads → `WEBSOCKETS.md`.
3. **`@quad/render` seam (mount/feed)**, `CanvasViewport` **mounts** the engine and **feeds** it: (a) the initial canvas snapshot, (b) a stream of applied deltas, (c) view commands (zoom/pan/select). The engine **emits back** interaction events (hover/long-press target, coordinate under cursor, cell selection) which the React layer turns into UI (inspector, coordinate readout, placement confirm). **This doc defines only this contract; the rendering algorithm is `RENDERING.md`'s** (`FE-INV-7`).
4. **`@quad/core` contracts**, the single source of shared types (DTOs, WS payloads, domain enums like palette/coordinate types). The web app **imports** them and **never declares parallel types** (`FE-INV-4`, `ARCH-INV-6`).
5. **`@quad/config` (tenant theme/branding/features)**, supplies the active tenant's theme tokens, palette, title/logo, and feature flags (e.g., whether read-only viewing is enabled). The UI reads tenant facts **only** from here (`FE-INV-6`).

```mermaid
flowchart LR
  subgraph Web["apps/web"]
    HOOKS["data hooks + stores"]
    REST["REST client"]
    WS["WS client"]
    ADAPT["render adapter"]
    THEME["theme/config bootstrap"]
  end
  CORE["@quad/core contracts"]
  RENDER["@quad/render engine"]
  CFG["@quad/config"]
  HOOKS --> REST
  HOOKS --> WS
  REST -. typed by .-> CORE
  WS -. typed by .-> CORE
  ADAPT --> RENDER
  ADAPT -. types .-> CORE
  THEME --> CFG
  WS --> ADAPT
```

---

## 9. Mobile-First Interaction Model

Mobile is the primary target (`P-USER-1`, `PRIN-MOBILE-FIRST`). The interaction layer (inside/around `CanvasViewport`) translates input into view commands fed to `@quad/render` and into placement intents.

- **Pinch-zoom** and **drag-pan** for navigating the canvas (`P-CANVAS-8`), with deep-zoom support and crisp pixels (crispness owned by `RENDERING.md`).
- **Tap-to-target / tap-to-place** as the touch placement path (`P-JOURNEY-2`).
- **Touch hover alternative:** since touch has no hover (`P-ATTR-2`), inspection uses **tap-to-inspect / long-press** to reveal coordinate + `DC2` attribution, instead of desktop hover.
- **Safe confirmation UX:** placement is a **deliberate two-step**: select a cell, then confirm, so a stray tap never wastes the (5–20 min) cooldown (`FE-INV-8`). Desktop mirrors this with a confirm affordance.
- **Responsive layout:** controls reachable one-handed; the canvas remains the focal element across breakpoints.

Gesture disambiguation (pan vs. place vs. zoom) is a frontend concern; the precise heuristics are an implementation detail flagged in §19.

### 9a. The game screen (`/canvas`)

The canvas is the screen, not a widget on a page: a dark table that never scrolls, the lit board on it, and a paint tray. The table is the Afterclass night and the tray is a deck (`DESIGN.md` §7); the board is framed with a hard shadow and rests 12px clear of the table's edge. One DOM, three arrangements, chosen by the same media queries in `src/canvas/game.css` and `src/canvas/canvas-view.tsx`:

| Arrangement | When | Layout |
| --- | --- | --- |
| **stacked** | a phone or tablet held upright (≤ 540px wide, or portrait up to 1024px) | No app bar. The HUD floats over the table: Quad's plate (its name, the live line, and the game's menu when pressed) and the player's corner. The tray is docked under the thumb: the paint box and one line of keys, Place and the power-ups in hand. Along the foot of the board, just above the tray: the way back at the left, the view key at the right and, once the battery is spent, Bring a friend between them. |
| **rail** | a phone on its side (≤ 760px wide or ≤ 520px tall, not stacked) | No app bar. The tray is a right rail, 344px wide so its top carries the whole HUD in one row; only the way back and the view key sit on the stage, at its foot. |
| **roomy** | everything larger | App bar, board, and a right rail that carries every control (the way back in the app bar; live light, cell under the cursor, zoom, palette, Place and the live feed in the rail). Only a picked pixel's tag stands on the stage. |

Rules that hold in every arrangement:

- **The same frame as every Afterclass screen.** On a phone the way back is bottom left, under the thumb: 12px from the left edge and 12px above the bottom one, or above the tray on the game screen, the phone's own bars included. At a desk it leads the app bar. It is `GameBack`, a link to `/afterclass`, which the server sends to the platform's arcade. Top right is the player (`GameMeView` in `src/components/game-bar.tsx`): tickets in the ticket yellow, linked to the shop, and the player's face, linked to You, or one Sign in key. Both are platform paths, which a game host sends on to the platform. A link from a game's page to a platform path is a plain `<a>`, never `<Link>`: a router link fetches the page in the background from the game's own address, the answer is a redirect to another address, and the page's security policy refuses it every time the link is on screen (`components/game-bar.test.tsx` reads the game's pages for one). The account is asked for once (`useAccount`) and feeds the bar and the HUD alike; nothing in the bar is computed by the page. It is asked for again when the tab is looked at and when the page says something paid (`accountChanged`: a placement landed, the practice round closed), so tickets earned on the screen show without a reload and the number is still the server's; when two answers cross, the later question wins (`newestAnswer`). Quad's other pages (`/archives`, a term, its replay, the staff pages) carry the same three parts in `AppBar`, and show them in every state, signed out and refused included.
- **One action.** The Place button's label is the state of play: pick a color, pick a pixel, place, sign in, or the countdown to the next pixel (filling like a bar recharging). `placeState` (`src/canvas/placement.ts`, unit-tested) is the only place that decides which.
- **Color → cell → confirm** (`P-JOURNEY-2`, `FE-INV-8`). The palette is always visible; a selected cell wears the color in hand inside its reticle, so the player sees the result before confirming. Nothing is drawn on the board until the server accepts it (`FE-INV-9`); then the cell rings once, the tray says so, and the selection clears with the color kept.
- **A touch never guesses.** A tap on cells drawn smaller than a finger can single out (16px) glides in to 28px cells around the tap and selects the cell under it; from there every tap is exact. Max zoom is 40px cells.
- **The board rests clear of the controls.** A fitted board gives up at most 12% of its size to sit clear of the HUD row and the zoom buttons (`fitCell`), rests centered between them (`restAt`), and can be over-panned by a strip's width so no cell is ever stuck under a control (`clampAxis`). All three are pure and unit-tested in `src/canvas/gestures.ts`.
- **A picked pixel tells its own story.** Its tag (`pixel-tag.tsx`) stands on the board beside it: the color by name, the coordinates, and everyone who painted it, newest first, with nothing to press to get there. Your own pixels say You. It stands above the pixel, clear of the finger, or below where there is more room (`tagSpot`), clear of the HUD, of the keys and of the block a power-up would paint; where neither side has room for a story it keeps to its first line. Pressing the pixel again, or the table, lets go of it.
- **The mixer takes the paint box's place.** Plus puts the given colors away and opens, in nearly the same space, on the color in hand: a shade field, a hue strip, the eyedropper and the way back to the given colors (`color-mixer.tsx`; the numbers in `mixer.ts`). What is under the finger is the color it gives, end to end. The eyedropper is the board's own: the next painted pixel pressed gives its color, on every phone (no iPhone has the browser's).
- **Placing never moves the board.** Picking a cell, picking a color and placing leave the tray exactly as tall as it was. Where the table does change size (the mixer opens, the phone turns), a zoomed-in board keeps its cell size and center, a selected cell stays in sight, a fitted board re-fits, and all of it, lines included, is drawn in the same frame as the change.
- **A pixel lands.** It drops onto its cell, hits, and tosses chips of its own color that fall back down (`landing.ts` says what each moment looks like, `landing-art.tsx` paints it), with a knock and, where the phone can, a thud under the thumb as it hits (`feel` in `src/platform/native.ts`: the phone's own in the iPhone app, a short buzz on Android). A power-up's block lands the same way. Under reduced motion the pixel is simply there.
- **The feed is a map.** Pressing a "just placed" entry flies to that pixel and rings it.
- **Sharp at any zoom.** A cell is a whole number of the screen's own pixels (`crispCell`), and the board is laid out at its real size, never scaled by a transform: a scaled layer goes soft. Cell lines are painted in device pixels on an overlay, only once cells are at least 10px, so they stay hairlines.
- **A spent battery is the end of a session.** When a signed-in player's charges reach zero, the screen offers their invite link (`src/canvas/session-share.tsx`; the share sheet, or the clipboard where there is none or it cannot open): on a phone one key, Bring a friend, at the foot of the board; at a desk a small panel under Place, which also says the charges come back on their own and links @afterclass.lol on Instagram and TikTok. It goes once a charge is back. Nothing is locked behind sharing (`INVITES.md` §7).

`scripts/e2e-canvas.mjs` holds this screen to its contract in a real browser at a desk and on a phone (§17).

### 9b. First run (`/start`, `/signin`)

First run is **one flow, read left to right**, that ends in the first game. It shows what Afterclass is by letting you do it, and signing in is one of its steps, not a second thing after an introduction. It is played, not read: no screen has more than about twenty words (`first-run.test.tsx` counts them). There is no way out of it into a list of games.

Code: `src/platform/start.tsx` (the flow and its steps), `sign-in.tsx` (the email, the code and the emailed link), `first.tsx` (the frame every screen is drawn in), `lounge.tsx` and `lounge-art.tsx` (the scene), `setup.ts` (who is sent back here, and which step they are shown); styles `start.css` (`st-`) and `lounge.css` (`lg-`).

**Who lands here**

- **A first open from the app.** The iPhone shell's only start address is `/?utm_source=app&utm_medium=ios` (`IOS.md`). `app/(platform)/page.tsx` sends a visitor who asks for that to `/start`, with the campaign tags kept so the visit is still counted (`ANALYTICS.md` §13). A visitor on the web still gets the arcade at `/`, and first run at `/start`.
- **Somebody who came to sign in** (`/signin`): the same screens, opened on the email. A player goes on to where they were headed once the code is in; a new account carries on from there with its name, with no page loaded in between (the address becomes `/start`). The emailed link opens `/signin/confirm`, the same scene, which sends a new account to `/start?next=...` (`afterSignIn`, `src/auth/auth-client.ts`).
- **An account that quit before the end, from any page.** `PlayerProvider` (`src/platform/player.tsx`) draws nothing of the page and replaces it with `/start?next=<that page>` for an account that is not onboarded, or is still under the name it was created with (`unfinished`, `setup.ts`). A game's own pages do the same through `resumeSetup` (`src/auth/auth-client.ts`), which both of their questions about who is here go through: `fetchSession` (`GET /session` says `onboarded`) and the account in the player's corner (`fetchAccount`, `src/components/game-bar.tsx`), the only one Quad's archive, a term and its replay ask. What stays open: `/start`, `/signin`, `/settings` (sign out everywhere, delete the account) and what anyone may read (`/privacy`, `/terms`, `/unsubscribe`, `/policy`, `/partners`, `/schools`). The pages only move the player. What an account with no name may do is the server's rule, checked on every write (`API.md` "A name first"), so nothing it does is ever shown to others under a name nobody picked.

- **A player who starts over, on a private test site only** (`DEPLOYMENT.md` §6a). There `AccountResponse` carries `canStartOver`, and Settings opens with a **Start over** key (`src/platform/start-over.tsx`): asked once more, it sends the same `DELETE /api/v1/account` as Delete account, clears what this browser kept for the site (a step of first run, how-tos seen, drafts) and loads `/start`. Quad keeps its notes under its own address, so a Quad tutorial closed on this device stays closed; its menu replays it. Anywhere else the field is absent and nothing is drawn.

**The scene.** One pixel lounge stays on screen the whole way: a couch, three of our people on it who play, laugh and cheer, a screen on the wall, and one seat that is kept for you. It is never rebuilt between steps, so what you do shows up in it: the pixel you place lands the way one lands on Quad (`GAMEPLAY.md`) and stays on the board, the seat goes from open to a grey nobody to you, and everybody gets up when you do something. What is on the wall is the game the step is about: Quad's boards being painted pixel by pixel, the daily, your room. Quad is the game on show. Everything in it is drawn from what the game has (the characters of `CHARACTER.md`, Quad's palette, the free starter furniture of `ROOM.md` §4), and none of it is a number or a name of a real player. It is decoration to a screen reader; the steps say what is needed in words. Under `prefers-reduced-motion`, and in a tab nobody is looking at, it is one still picture.

**The steps.** The lounge above, one thing to do below it, and a line of segments across the top for how far along you are. On slides in from the right, back from the left. Nothing has to be scrolled to at any size (`scripts/e2e-layout.mjs` measures it).

| Screen | What happens | Required |
| --- | --- | --- |
| **One pixel is yours.** | A finished picture on Quad with one pixel missing, and six colors. One tap places it, everybody cheers, and the next screen comes by itself. "I have an account" goes straight to it. | A tap |
| **Your seat is open.** | The university email. The Terms and the Privacy Policy are linked under the key. | **Yes** |
| **Check your email.** | The address it went to and six boxes, set in the headings' font, over one real field, so a phone offers the code over its keyboard and a paste works. The sixth digit signs in: there is nothing left to press. A wrong code empties the boxes and says so. "Send it again" is under it; after a reload the page no longer knows the address and offers a different one instead. | **Yes** |
| **Pick your name** | The seat has a grey person with a question mark until the first letter. From then on it is somebody else with every letter, and whoever the last letter leaves there is who everybody will see (`character.called`, `CHARACTER.md` §1). A beat after typing stops, the page asks whether the name is free. Saving is still what decides (409 means taken). Until a name is saved the account can do nothing else (`API.md` "A name first"). | **Yes** |
| **Pick your class** | The graduation years the server offers (`OnboardingResponse.years`), drawn as pennants: four at first and "Later than YYYY" for the rest, then 18 or older, or under. Saved with `PATCH /account`. The server refuses to end first run without both (`PROFILES.md` §5a), and a reload comes back to this step until they are answered. | **Yes** |
| **Make it you** | The character maker, filling the screen (`CHARACTER.md` §4): 18 people to start from, then every part of them. Skip keeps the person the name gave. | Skip |
| **Verify your phone** | The same phone form as Settings (`src/platform/texts.tsx`). Only where texts are switched on for the deployment and the account has no verified number. There is no Skip: Continue appears once the number is verified, later steps do not open before that, and the server refuses to end first run without it. Verifying turns no text on: each kind of text is its own switch with its own consent. | **Yes**, where texts are switched on |
| **Say what nobody else says.** | The daily's one rule, tried: everybody on the couch has said pepperoni. Saying it too gets nowhere; anything else wins and moves on. Left out where the daily is switched off. | Skip |
| **This room is yours.** | Your room on the wall with you in it, and the pieces a new room is given, to tap in. Practice: nothing is saved, and the real room has the same pieces waiting. | Skip |
| **You're in, @name.** | Everybody is up and paper falls. The tickets the server said it paid (nothing is shown when it paid nothing), then **Start playing**, which works at once. Under it, offers that wait for nobody: Bring a friend (what an invite pays is the server's number) and "Tell me when a new game comes out" (`consents.releaseEmail`, saved the moment it is switched; `NOTIFICATIONS.md` §13). | The way on |

An account that finished first run before a name was asked for comes back for what it is missing and nothing else: its name first, then its phone where texts are switched on and no number is verified (`stepsFor`, `setup.ts`). It is not asked its class again, gets no second welcome screen, and goes straight on when the last of them is done.

- **Ending.** `POST /account/onboarding/complete` marks first run done, pays once and answers with what it paid and where to go: the validated `next`, or the feed. A player who is already through and opens `/start` or `/signin` is sent on without seeing a step.
- **Quitting keeps the place.** The step is kept in local storage (`ac.start.step`) until first run ends, so closing the app halfway and opening it again, on any page, comes back to the step that was left. The name and the character are already on the server, and a character that was not saved is kept in the browser. Without storage the flow resumes just after the name; without a name it starts at the name. A reload while a code is on its way comes back to the code.
- **The ways out.** Back is a round key at the thumb, bottom left, on every step that has something behind it; on `/signin` it leads to the arcade. A quiet **Sign out** is on the name step, for an address that was the wrong one: the account keeps its place and the next sign-in opens first run again.
- **Phones first.** One column, and the way on is always the lowest thing, under the thumb. With an on-screen keyboard up the frame ends where the keyboard starts, so the field, its key and the scene are all still in view. Inputs are 16px or larger (no zoom on focus), targets are 44px or taller.
- **Motion.** Slides, the seat's hop and the panel growing to its next size are all off under `prefers-reduced-motion`.
- **Focus.** A new screen moves focus to its heading, so a keyboard and a screen reader start where the eye does, and to its field where there is a mouse. The code is the exception: it is all there is to do, so it always has the focus.

---

### 9b-2. How-tos (`src/platform/howto.tsx`, `howto-topics.tsx`, `howto-art.tsx`, `howto.css`)

A rule a player has to know is not printed on the page it belongs to. It is a **how-to**: a few picture cards, read left to right like first run (§9b), shown at the moment the rule starts to matter and never more than one press away after that.

- **The key.** `<How id="…" />` draws a round "?" key, 44px to the thumb, named for what it explains ("How streaks work"). It goes beside the thing it explains. The page that already holds the numbers hands them over (`data`); otherwise the how-to loads them itself. Until the numbers are there the key waits, disabled.
- **The sheet.** Pressing the key opens a modal `<dialog>` over the whole screen: feed cards (`Card`) side by side, one to a screen, a phone's width on a wide one. Each card is a poster word, a drawn scene that plays as the card arrives, one line and at most one line of small print. "Next", a swipe or the right arrow key turns to the next card, the round key beside it goes back one, the last card's key is "Got it", a cross is on every card, and Escape closes it. Focus returns to the key.
- **Once, unasked.** A how-to opens by itself the first time its subject matters to the player (`due`), and marks itself seen when it is closed, by whichever way. Where the player is in the middle of something else the key is there and nothing opens (`unasked={false}`: the streak freeze in the shop). The mark is the browser's own (`localStorage`, `ac.how.<id>.<version>`, listed in `PRIVACY.md`); where the browser cannot keep one, nothing opens unasked and the key still works. Raising a how-to's `version` shows it once more to everyone.
- **Whose numbers.** Every number on a card or in a scene comes from the how-to's own `GET`. None is typed into the page, so a change to the reward table changes the cards with it.
- **Words.** A line is at most 52 characters and small print at most 48 (held by `howto.test.tsx`): a how-to that needs more is two cards, or is not a how-to.

| How-to | Opens unasked when | Cards | Numbers from |
| --- | --- | --- | --- |
| `streak` | the player has a streak to keep or a freeze that could be spent | Streak (one play a day, before campus midnight), Freeze (spent by itself on a missed day; miss more days than freezes held and the streak starts over), ×N (how many can be held, earned every N days of streak or bought with tickets, never money), Dailies (new at campus midnight, each pays once by itself), Back (the comeback bonus, its wait and its spacing) | `GET /api/v1/streak` (`RETENTION.md` §6) |
| `invite` | a friend has followed the player's link | Link (a friend counts once they play), Seats (how many friends this season and what they pay, new to Afterclass or not; left out when no game runs invites), Both (what a new player pays each side), Yours (contacts are never seen, nothing is locked behind sharing) | `GET /api/v1/invites` (`INVITES.md`) |
| `crew` | the player is in a crew | Crew (one, in every game), Week (how many members count and the most each can add), Found (what "Let crews find me" matches on), Start (what a new crew costs) | `GET /api/v1/guilds` (`scoring`, `createCost`) |
| `market` | there is something to buy or to sell | Trade (what is sold, and that the Workshop is where to make one), the fee (its percentage is the poster word, and the slice torn off the ticket is its true share), Listed (not worn while listed, taken down any time), Cash (tickets are never cashed out and not sold on their own) | `GET /api/v1/market` (`WORKSHOP.md` §8) |

The cards are written in `howto-topics.tsx`, one function a topic. A room's key sits in the corner of its marquee (`Room`'s `how`). The rooms above print none of what their cards say: what stays on the page is what is true right now (seats filled, today's listings against the caps, when a new account can trade) and the one line of consent beside "Let crews find me". The browser scripts mark every how-to seen from one list (`scripts/how-tos.mjs`), and `howto.test.tsx` fails when a topic is missing from it, from this table or from every page.

The streak how-to carries all five of the server's streak rules (`streakRules`), one card each. The freeze spending rule is said on its second card, in a picture and a line, because a freeze is spent without asking.

### 9c. Getting around Afterclass

Nothing is behind a menu. Afterclass opens on the feed: a signed-in player who asks for `/` is sent to `/feed` (the page reads only that the sign-in cookie is there; the feed asks the API who they are, and an account that has not finished first run is sent back to it, §9b). A visitor's `/` is the arcade, the front door, and a link that says it is an invite keeps that landing; a visitor who opens the app gets first run instead (§9b). The tab bar holds three tabs, left to right (`TABS` in `src/platform/rooms.ts`): Feed, where the app opens; Arcade (the games, `/arcade`, the same page a visitor sees at `/`), which stays lit inside its own games (`arcadeHolds`: Daily, RPS, The Hunt, the bracket, Blackout, Valentine); and Room (`/room`); the top bar holds your tickets (the shop), the bell (notifications) and the You button, which is your avatar. The You button opens `/you`, a page that lays out every other room as a tile (§4). So every room is one tap away (a tab, the bell) or two (You, then its tile), and always in sight. The button gets a ring on the hub, in every room the hub opens and on your own profile (`AVATAR_YOU` in `src/platform/rooms.ts`); on wide screens the bar shows the same Feed, Arcade and Room. The top bar is one thin line: the page starts 52px from the top of the window on a phone and 76px on a wide screen (`--ac-bar-h` in `rooms.css`; `scripts/e2e-platform.mjs` holds it to that). A visitor sees the same tabs and the same You button (a plain mark beside Sign in), leading to the same map and a way to sign in; a room that needs an account asks for one when opened. `/signin` and `/start` show no rooms or tabs. Every other platform page but the feed, which is one card to a screen (`FEED.md` §7.7), and the shop, which is one screen of shelves (§9d-3), ends with the same footer (`SiteFoot` in `src/platform/socials.tsx`): Afterclass's two official accounts, Instagram and TikTok @afterclass.lol (only these two; no other networks), the not-affiliated line, and Privacy and Terms. The social links are plain links that open in a new tab; nothing from either network loads on Afterclass.

**The way back.** Where the tab bar shows (under 860px), every screen that is not a tab or You has a round key at the left end of the tab bar, bottom left and in thumb's reach (`BackKey` in `src/platform/shell.tsx`); the tabs share the rest of the row, and the top bar keeps the name. It is a real link to the screen this one hangs from (`parentOf` in `src/platform/ways-back.ts`: a detail page to its list, a game to the arcade, everything else to You), so it works with no script and for a player who arrived cold from a link. When pressed, it steps back in history instead if the page before this one was another Afterclass screen (`stepsBack`, read from the browser's Navigation API where there is one; sign-in and first run are never stepped back into), which keeps a list's scroll and a player's place. Going up takes the screen's place in history (`wayBack`, a replace and never a push), so pressing again goes on up: a crew opened from a link leads to the crews and then to You, never back down to that crew. A campus carried in the address is kept. Tabs and You show no key; `/room`, `/signin` and `/start` have no top bar and draw their own way on. On wide screens the bar keeps its name and rooms and the key is hidden. A new page needs nothing: it hangs from You until `ways-back.ts` says otherwise, and `ways-back.test.ts` fails if a page's parent does not exist or its chain does not end at a tab or You. Quad's own key (`GameBack`) leads to the arcade (§9a).

**Empty is a door.** The way back is not the only way on: a room with nothing in it yet has a key in its own body that goes somewhere there is something to do, and says so in the key instead of a sentence about waiting. The daily with no game today, the bracket before and between its weeks and RPS where nothing can be played open the arcade; an empty scoreboard opens the thing that puts a player on it (`firstKey` in `src/platform/scores.tsx`: Quad's canvas, achievements, an invite, crews); RPS with no tournament on is a quick match (`RPS.md` §4); a hunt sends a player to their crew while it runs and to the arcade before and after (`wayOn` in `src/platform/hunt.tsx`); each group of achievements opens the place it is earned; the store with nothing on sale opens the ticket shop; Afterclass+ while it is closed opens the arcade. `scripts/e2e-platform.mjs` opens every room of the hub as a new player with nothing in any of them and fails on one with nothing to press.

**Copy lint.** `scripts/copy-lint.mjs` (`pnpm check:copy`, run in CI's quality job) scans `src/` for wording ADR-0015 rules out: a scarcity or countdown with the number typed into the text rather than read from data ("only 3 left", "ends in 2 hours", a typed `00:59:59`), pressure ("act now", "last chance"), "free" beside a price, and ad wording that reads as a recommendation ("recommended for you"). Whole-line comments are skipped. A line that is right anyway carries `copy-lint: allow <rule>` and a reason on that line or the one above. It is a regex pass, so copy assembled from pieces is not caught; review still owns that.

### 9c-2. Moving between screens (`src/platform/motion.tsx`, `motion.css`, `src/platform/api.ts`)

A tap is answered on the frame it lands, and a screen a player has seen is never drawn from nothing twice. Four things do it, all mounted once in the shell (`<Motion />`):

- **What a screen last showed is kept.** `useApi` keeps the last answer of every GET while the page is open (60 paths, oldest dropped) and returns it on the first render of the next visit, then asks again behind it and swaps in the new answer. A refusal drops what was kept for its path, so an old answer never stands in for one. Being told to slow down (429) is not a refusal: what is on screen stays, and the page asks once more when the server said it would answer. The staff desk (`/api/v1/staff/*`) and the inbox (`/api/v1/notifications`, which opening marks read) are never kept. `PlayerProvider` empties everything when the signed-in player changes, and an answer asked for before the change is dropped when it lands.
- **The three tabs are loaded ahead** (`prefetch` on the tab bar's links), so a tab opens from what the browser already holds instead of a round trip to the server.
- **The tab lights on the tap.** The link a tap is heading for is known at once (`useGoing`), and the tab bar marks it `data-lit` before its screen arrives; `aria-current` stays on where the player really is. A pressed tab dips (`:active`).
- **A new screen comes in from the side its tab sits on** (`travel`, read from `TABS` in `rooms.ts`): 18 pixels and 180 ms, once, on `main`. A screen no tab opens rises 8 pixels.

**The bus.** The way to a player's room and back is a ride: a wet campus street comes in, the red campus bus pulls up out of the distance, close up, and drives on past. It points the way the Room tab sits among the tabs, so on the way back the same bus is seen from its other side. The sky over it is the one campus has right now (`rideSky`, the room's own `skyAt`): day, sunset (and sunrise) or night. It takes 520 ms to pull up and 320 ms to leave. It is a change of scene, not a preloader (`DESIGN.md` §5): the room loads underneath while the bus pulls up, and the street leaves as soon as the bus is there and the room is too; if the room never arrives, the street leaves after five seconds.

The art is pixel drawings made by code: `node scripts/ride-art.mjs` draws the street and the bus as a small three-dimensional scene and writes the 18 pictures in `src/platform/ride/` (three skies, a phone and a wide shape, and for each an empty street and the bus driving either way). Change the script and run it, never a picture by hand. Only the sign is lit by the page (`ride-scene.tsx`), because its route changes. A phone shows the drawing one drawn pixel to one CSS pixel; the pictures the next ride needs (three, under 160 KB together) are fetched once the page is quiet, and not at all for a player who will see no bus. The sign reads a real route of the player's campus, from the campus's `transit` config (`tenant.busSign`, `MULTI_TENANCY.md` §12a): the route to the part of campus the player lives on, a weekend route on Saturday and Sunday by the campus clock. Where a player lives is not on the account yet, so today every sign is the campus's own route. A campus with no `transit` gets no bus and the plain slide.

**The way back.** The room covers the screen and carries its own way out: **Leave**, the first key of its bar, in the bottom left corner, whichever way the tabs run. It goes to the screen the room was opened from (`useWayBack`; kept in `sessionStorage` as `ac_back`, only ever a path on this site that is not the room, sign-in or first run), and to the feed when there was none.

When the player changes (another account signs in, here or in another tab) everything kept is dropped and every screen still open asks again as the new player; what the last one was shown is never drawn for them. The way back out of the room is read as the player taps Room, so a filter chosen on a board is still chosen on the way back.

Under `prefers-reduced-motion` there is no slide and no bus; the tab still lights and screens still open from what was kept. The browser suite holds all of it (`scripts/e2e-platform.mjs`): the lit tab on the tap, the bus's side and sign, its pictures and its sky, the ride over inside a second and a half, the way back, a second visit with no empty floor, and no ride with reduced motion. `motion.test.tsx` holds the direction rules, the way back's safety and the kept answers; `ride-scene.test.tsx` holds the pictures, the sky by the clock and that the sign's lamps land on the bus's sign box.

### 9c-4. A page while it loads (`src/platform/bones.tsx`, `bones.css`)

No page waits with a word. Until its answer is here a page shows the shapes of what is coming, where it will stand: headings, rows, cards, a poster. `SHAPES` in `bones.tsx` holds each page's by its address, so a page asks for nothing: `Gate` (`ui.tsx`) draws them while `loading`, and a `Suspense` fallback is `<Bones />`. A list that loads inside a page says its own (`<Gate bones={['rows 6 58']}>`). They are the page's own colors and breathe slowly; with reduced motion they stand still. A screen reader hears "Loading". The room (its floor), the feed (its card) and Quad (a blank board, `.quad-ghost`) draw their own.

Nothing already on screen may move when the answer lands: the streak keeps its place in the top bar and on You, and a title's numbers keep theirs. `pnpm test:e2e:layout` opens every page on a phone and a desktop with every answer held back and fails on a loading word, on shapes that leave the first screen bare or the page's foot in it, and on a title or a bar key that moves when the answers land. `bones.test.tsx` fails when a new page has no shapes; add it to `SHAPES`.

### 9c-3. The flash when an achievement unlocks (`src/platform/cheer.tsx`, `cheer.css`)

An unlock is celebrated where the player is, not on a page they have to visit. The medal bursts up through the middle of the screen over turning light, with "Achievement unlocked", its name and the tickets it paid, for 1.7 seconds, and is gone by itself. It covers the screen and takes no tap (`pointer-events: none`), so play under it never stops. It is a popover, so it stands over an open dialog too. The phone is felt once (`feel('win')` in `native.ts`: the iPhone app's own touch, or a buzz where the browser has one). With reduced motion the same card stands still for the same moment.

Nothing new is asked of the server but one more read. After any write that worked and could have earned something (`isEarning` in `api.ts`; counters, reading marks, sign-in and the staff desk are left out) the account is read again half a second later, so the flash and the tickets show on the screen where they were earned. The flash is mounted afresh for each player, so nothing queued for one is ever shown to another. An unlock is already an `achievement` notification, so when the account's unread count rises `<Cheers />` (mounted once in the shell) reads the newest ten and shows each unread unlock newer than the last one cheered for that account on this device (`ac_cheered:<handle>` in `localStorage`: the server's time of that unlock and nothing else), oldest first, three at most. A device with no mark cheers only an unlock from the last two minutes, so signing in on a new phone replays nothing. Quad is on its own host with no shell, so its board mounts the same flash (`CheersFor`) with the account it already reads after every pixel; that host keeps a mark of its own, so an unlock flashed there is put down as read and Afterclass does not flash it again (`e2e-quad-gameplay.mjs`). `cheer.test.ts` holds those rules; the browser suite holds the flash, that it takes no tap, that it leaves by itself and that it never shows twice.

### 9d. Streaks, freezes and dailies (`src/platform/streak.tsx`, `streak.css`)

**The fire grows with the streak.** It is one pixel drawing in seven stages (`src/platform/streak-fire.ts`): cold logs at 0, then a bigger or hotter flame from day 1, 3, 7, 14, 30 and 100, the last one violet. Ice blue stays the freezes' color. A lit fire has a face. Both places read the stage from the count the server sent.

Three views of one response, `GET /api/v1/streak` (`RETENTION.md`): the **card** on You (a campfire, the count, the best, and the freezes as blocks of ice stacked beside the count and no taller than it, which open the freeze in the shop; a green check on the fire once today counts; a freeze the next play will spend blinks; today's dailies as one bar cut where each pays, its score over its goal and its prize under the cut, and the time left to campus midnight. The card prints no sentence: where the streak stands is its heading's label for a screen reader, and the rules are the streak tutorial's, `RETENTION.md` §3), the **fire** in the top bar beside the bell (`StreakFlame`, signed-in only: the same campfire with the day count beside it, or cut into its corner on a phone; it opens You, and its label says when today still needs a play; the bar never remounts between rooms, so the fire reloads itself when the campus day ends and when a tab hidden past that returns), and the **freeze** by the shop's window (`/shop#freezes` opens it: price, held of most, a two-step buy with one `Idempotency-Key` per purchase, refused past the most; §9d-3). Nothing is computed in the browser but the countdown's ticking: the count, progress, deadline and price are the server's. When the countdown reaches zero the card reloads, so the next day's dailies replace the expired ones. Notifications add `streak.freeze`, `streak.earned` and `streak.comeback` lines. Checked at 375 px and 1280 px (no sideways scroll).

### 9d-2. The market (`/market`, `src/app/(platform)/market/page.tsx`, `market.css`)

The Market room (orange marquee, under You on a phone) is one `GET /api/v1/market` (`WORKSHOP.md` §8), built from the locker's tiles, a `<dialog>` of its own (`shop.css`) and the workshop's rows. **For sale**: one tile per item with its lowest price and how many are listed (`listed`, counted in full); the tile opens a `<dialog>` with the whole book, lowest price first (the best ask outlined, the player's own dimmed and marked "Yours"), the fee rule in one line, and a two-step buy (balance, price, balance after, then "Confirm, spend N") that sends `maxPrice` equal to the best ask that is not the player's own, with one `Idempotency-Key` per buy kept across retries. **Sell yours**: the Workshop items the player owns and could list; a tile opens a price field with "Buyer pays / House fee, 10% / You get" worked out by `marketFee` from `@quad/core` (the same function the server settles with), and today's listings and buys against the caps under it. **Your listings**: price, fee, what the seller gets or got, status chip, and "Take down" on an open one. A cooling account sees the date it can trade. Every refusal is the server's message. The dialog keeps the item it opened on, so a buy that takes the last listing, or a listing that takes the item off "Sell yours", still shows its result. The shop's Students aisle links here; notifications add `market.sold`. Checked at 375 px and 1280 px (no sideways scroll).

### 9d-3. The shop (`/shop`, `src/platform/shopfront.tsx`, `shop-tray.tsx`, `shopfront.css`)

A place, not a page of cards: the screen between the top bar and the tab bar is the store, and the page itself never scrolls.

- **Aisles.** A row of keys along the top, each a sprite and a word, and the aisles side by side under it. A swipe or a key moves one along; the key of the aisle that comes to rest is lit and kept in sight. A jump across the store is a cut, and so is every move for a player who asked for less motion. The aisle in view is the only one a keyboard or a screen reader can reach (`inert`). Each thing stands in one aisle by its kind (`aisleOf`), a student's work in Students, which also leads to the market. An aisle with nothing in it is not shown.
- **Shelves.** Three things to a board on a phone (two banners or titles), more on a wide screen, and the boards go on to the end of the aisle. A thing is drawn at a whole number of pixels to a cell, touching its board; a frame is drawn round the player's own face. Its price hangs under it on a ticket: lit when they can pay it, unlit when they cannot, and Yours, Sold out or Earned in its place when there is nothing to pay. What can be bought stands first, the cheapest nearest (`shelved`). The name, the kind and what is left are in the key's label.
- **The window** is the first aisle: what the shop features (`shelves: featured`) on blocks under an awning, with names, and on the shelf below it the streak freeze and whatever is running out or leaving, with the count or the days the server sent.
- **The tray** is a `<dialog>` that rises from the bottom (a box in the middle at a desk). Pulled down by its picture, tapped outside, Escape or its key put it away. At its top is the thing itself: on the player when it is worn (their face, frame, banner, title and name), on its piece of shelf when it is not. Then its name, what it is, one line, and the keys.
- **Buying** takes two presses unless the thing is free. The first asks and says what the player has and what is left after; the key that spends is not where the first one was, so a double tap spends nothing. The page sends the price it showed and the server charges its own or refuses. One key names a purchase until the server has clearly said yes or no (`settled`), so a lost answer pressed again is never charged twice. Too few tickets: how many are missing, the three things that pay the most, and a way to a game. Tickets are not sold on their own (ADR-0013).
- **What is bought leads on**: something worn is put on from the tray; something for a room goes to `/room?try=<item>` in hand (`ROOM.md` §5a), and can be tried there before it is bought.
- **States.** Opening: the awning and dark keys. Not reached: a card on the awning's wall with what happened and Try again. A visitor sees every aisle and price; the key on the tray is Sign in.

Tested by `shopfront.test.tsx` and the shop's steps in `scripts/e2e-platform.mjs`; photographed aisle by aisle by `scripts/look/flows.mjs`.

### 9e. Live line

A playable game's card on the homepage, the hero, and the LIVE light in the game carry one short line from `GET /api/v1/games/live` (`src/platform/live-client.tsx`, words in `src/platform/live.ts`): "12 here now" when the server sent a count, else the next live window ("Live tonight 9–10 PM EST", "Live tomorrow…", "Live Mon…"), else nothing. During a window the card is lit with a green ring and the line says "Live hour now, till 10 PM". The line is loaded in the browser only, never server-rendered or written into a link preview, and is absent until it loads and when there is nothing true to say. Times are in the viewer's time zone (campus time as the fallback). Who is counted and why is `GAMEPLAY.md` §11a. The game's LIVE light carries the short form ("14 here", "next 9 PM", "next tmrw 9 PM", "live hour"), and on a narrow phone it is the part of the bar that gives way (ellipsis) before the menu or the player's chip. The light lets presses through to the board, so it has no tooltip: the full sentence is on the homepage only.

A window the LiveOps calendar made (`LIVEOPS.md`) carries its reason, and the line says it instead of "Live": "Finals week study break, tonight 9–10 PM EST", during it "Finals week study break now, till 10 PM", and after a count "12 here now · Finals week study break". With no count to show, the LIVE light says "study break" during one and "next 9 PM" before it, as for any window; with a count it keeps "12 here".

**Staff Valentine room** (`/admin/valentine`, `src/platform/desk-valentine.tsx`): one line for where the season stands, three counts (played a card, joined, ready to match) and, once the campus is paired, how it went. It names nobody (`VALENTINE.md` §8).

**Staff Hit bar room** (`/admin/bar`, `src/platform/desk-bar.tsx`, classes `hb-`): the eleven launch measures, one row each, drawn as a track with a notch at the worry level and one at the hit level (`HIT_BAR.md` §5); under them the chalk addresses, this season's drop spots and the other day counts. A campus with no launch set says so and draws no tracks.

**Staff Growth room** (`/admin/growth`, `src/platform/desk-growth.tsx`): the funnel, active players (DAU, WAU, MAU and DAU of MAU, for the last campus day that has ended), return from one release week to the next, recurring revenue (Afterclass+ MRR), weekly cohorts, sources and invites (`ANALYTICS.md` §13). Every share shows n and a 95% range; each active-player, release-week and MRR number has its evidence grade (A, B or C) in a small outlined badge beside it, with the meaning on hover. Tables scroll sideways on a phone rather than squeezing.

**Staff LiveOps room** (`/admin/liveops`, `src/platform/desk-liveops.tsx`): today's phase, this term, whether promotional pushes are held and the next study break as tiles, then the campus calendar as a table of stretches (from, to, a phase chip, and what LiveOps does in words built from `LIVEOPS_RULES`), the current stretch marked "now". It reads `@quad/config` directly, so it shows the same data and rules the API uses. Both columns wrap (the dates column takes about a third of a phone), so at 375px the table fits without sideways scrolling; from 720px the dates sit on one line.

### 9f. Guild recruiting (`/guilds`, `/guilds/<address>`)

**Guilds are called crews wherever a player reads.** A crew is a club or a dorm you play for. Every label, button, message, notification and legal page says "crew"; the code, the tables, the API routes and the page addresses (`/guilds`) keep the name guild, so nothing stored or linked changed. New player-facing copy says crew.

Two ends of one opt-in (`PAIRING.md`). On `/guilds`, a player with no guild sees **Looking for a crew** above the search: one switch (`ac-check`, `role="switch"`, off until they turn it on) labelled "Let crews find me", with what it shares written under it. On, the section lists guilds at their school with an open seat as ordinary `GuildRow`s, each with one more line, the server's counts ("3 shared play days", "· 2 shared games" when more than one), and a hint saying how the list is ordered and over how many days. Off, the list goes and the player is off every officer's list at once. On a guild page, whoever may invite sees a **Looking for a crew (n)** fold under "Invite a friend" while the guild has an open seat: player chips with the same count line and an Invite button that goes through the guild's own invite endpoint. Nothing is counted or ranked in the browser. The words avoid "picked for you" and the like (`copy-lint`): a list ordered by schedule is described as exactly that. Checked at 375 px and 1280 px (no sideways scroll). The duo queue has no screen: no game uses it yet.

### 9g. The installed app and its push (`src/app/manifest.ts`, `src/platform/app.tsx`, `app.css`, `public/sw.js`)

**Installing.** `manifest.ts` answers `/manifest.webmanifest` for the host it was asked on: Afterclass on the platform root, the game's name on a game host. It opens standalone at `/` (signed-in players land on the feed) with the tags `utm_source=app&utm_medium=homescreen`, in the ink of the shell (`app-color.ts`, also the `theme-color`). Icons are drawn in code like every other icon (§4b): `/icon/192`, and `/app-icon/512` and `/app-icon/maskable` (the mark inset so a round mask does not cut it) from `src/app/app-icon/[id]/route.tsx`. The root layout's `appleWebApp` metadata gives iOS the title and status bar. `Installed` (in the root layout, draws nothing) posts `POST /api/v1/app/installed` once per browser the first time a page runs standalone.

**Inside the iPhone app.** `src/platform/native.ts` is the only code that talks to the shell ([IOS.md](IOS.md) §1): `feel` for a tap (in the room a tick for each step a piece is slid past, a thud when it is locked or a stamp is pressed, one for a purchase and one for a move that does not fit; in the shop a tick when a swipe lands on an aisle, and the same for buying), and the local daily reminder (`RemindAsk` on a finished daily game, `RemindSetting` in Settings, both absent outside the app). `window.print()` needs nothing from a page. Every call does nothing outside the app.

**The worker.** `public/sw.js` shows a push and opens the path it names (only a path on this site) when tapped. It has no `fetch` handler and caches nothing, so no page is ever served stale. It is registered only when a player turns push on. The page policy allows it with `worker-src 'self'` (`SECURITY.md` §15b).

**The ask** (`PushAsk`, on a finished daily game that has not settled yet, signed in, under Share). A drawn bell, "Tell me when my score settles." and "One a day at most." as one key. Its states: hidden (push not configured, not supported, already on in this browser, or the game has settled); the key; working; on ("On. One a day at most. Off in Settings."); blocked in the browser's settings (one line saying where to allow it); and on an iPhone in Safari, the install step instead (a drawn Share glyph, "Tap Share, then Add to Home Screen."), because iOS gives push only to the installed app. Inside the iPhone app ([IOS.md](IOS.md)) the install step is never shown: its web view has no Share control, and push there waits for the native channel. The browser's permission prompt opens only from the tap.

**The switch** (`AppSettings`, "App" in Settings, counted as the `panel.app` card). One switch (`role="switch"`) for the settled-score push: off deletes the subscription on every device in one tap. On needs a first finished game and a browser that allows it; until then the switch is disabled and one line says which ("Finish a daily game first."). Where the browser offers to install the site (Chrome, Edge) the panel has an "Add to Home Screen" key that opens the browser's own prompt, and on an iPhone in Safari it shows the Share step. When push is on for the account but not in this browser (`subscribedHere` asks the browser, since the server's `on` is the account's, then asks the server whether that subscription is still the account's and drops it here when it is not), the ask is still offered on a finished game and the panel has a "Turn on for this device too" key, which adds this browser and leaves the others. The switch stays for an account with push on even when the server has no keys, so off is always reachable. Signing out (`signOut` in `auth-client.ts`, and the You page) calls `leaveHere` first, which takes this browser's subscription off the account and out of the browser. With nothing to offer the panel is absent. Rules and storage: `NOTIFICATIONS.md` §14. Classes are prefixed `pw-`. Checked at 375 px in the browser suite, with the browser's permission and push manager stood in (a headless browser has neither).

## 10. Accessibility (Canvas-Heavy App)

A pixel canvas is inherently opaque to assistive tech, so the frontend provides accessible **parallels** (target: WCAG AA; detailed bar in `TESTING.md`/`specs/ui`):

- **Keyboard navigation:** move a focus cursor across cells (arrows), read the focused cell's coordinate/color, and place via keyboard with the same confirm step. The cell cursor is drawn only while the keyboard is steering the board (`:focus-visible`), so touch and mouse players never see it.
- **ARIA live regions:** announce cooldown changes, placement success/rejection, and reconnect status (`P-COOL-5`).
- **Accessible pixel inspection:** the inspector/history panel is fully navigable and exposes coordinate, color (by name/value, not color alone), `DC2` owner, and timestamps as text.
- **Don't rely on color alone:** palette entries carry names/labels; UI state uses text/icons in addition to color.
- **Focus management** in modals/dialogs (inspector, report, confirm); visible focus styles. On the game screen the tray is a `region` ("Your next pixel") that becomes a `dialog` ("Place a pixel") while a cell is selected; Escape cancels the selection.
- **Reduced-motion** support for replay/animations (on the game screen: no glides, no blinking reticle, no landing); **adequate touch-target sizing** (the Place button is at least 50px tall, zoom and close buttons at least 40px on touch screens); sufficient contrast for chrome.

Accessibility is a launch concern only at the **baseline** in MVP; richer enhancements are post-MVP (`P-POST-8`) but the parallels above are required from the start.

---

## 11. Tenant Theming / Branding Rules

- The active tenant's **theme tokens, palette, title, and logo** come from `@quad/config`; the root layout injects the tenant primary as a CSS custom property and the accent token **`--qa`** (with tints `--qa-tint`/`--qa-tint2`) is **derived from it in CSS**, so the whole UI tracks config with no hardcoded campus colour. Concrete tokens, the type scale, and the `.quad-*` primitives are speced in [`specs/ui/DesignSystem.md`](../specs/ui/DesignSystem.md).
- **No tenant literals** in components or strings, Rutgers Quad's Scarlet theme, domains, and palette are **config values for tenant #1**, identical in mechanism to any future tenant (`PRIN-CONFIG-OVER-CODE`, `ARCH-INV-8`, `FE-INV-6`).
- The **color palette is tenant configuration** (`P-CANVAS-4`); the UI renders whatever palette config provides, with no hardcoded color set.
- The app is effectively **white-label**: swapping the tenant changes branding/palette/feature-flags without code changes (`P-ADMIN-1/2`).

---

## 12. UI Privacy Rules

Built directly on the data classes in `SYSTEM_CONTEXT.md` §7:

- **Show `DC2` (public handle / display name) only.** Attribution everywhere, hover/inspect, pixel history, profiles, leaderboards, uses the public handle (`P-ATTR-3`).
- **Never render or log `DC3`** (full email, internal ids, tokens) anywhere in the UI or client logs (`P-ATTR-4`, `CTX-INV-3`, `FE-INV-5`).
- **Respect profile privacy settings** (`P-PROF-4`): the UI honors what a user has chosen to expose.
- **Moderator shells** may surface additional context only as the server provides it for authorized roles; the UI still never invents identity exposure, and any expanded identity view is governed by `MODERATION.md`/`AUTHENTICATION.md`, not decided here.
- **No client-side persistence** of sensitive identity beyond the session the server grants.

---

## 13. Moderation / Reporting UI Boundaries

- **Reporting** is a participant-facing dialog that submits a report *intent*; triage/decisions happen server-side (`P-JOURNEY-6`, `B3`).
- **Moderator/admin surfaces are UI shells**: they display server-provided queues/state and submit action *intents*. They **do not** decide authority, perform actions, or write audit entries, all of that is server-side (`P-MOD-4`, `FE-INV-2`).
- **Role-gated rendering is UX only.** Hiding a tool from a non-moderator improves UX but is **not** a security control; the server enforces authority regardless (`FE-INV-10`).
- Tool inventory, action semantics, and audit are owned by `MODERATION.md`.

---

## 14. Error / Loading / Offline / Reconnect UX

- **Loading:** the shape of what is coming on every page (§9c-4); a clear initial-snapshot state for the canvas before first paint.
- **Placement outcomes:** a placement is **not shown as final until the server acks it** (`FE-INV-9`); on rejection, show the reason and remaining cooldown (`P-COOL-5/7`). Optimistic feedback, if any, is visibly provisional and reconciled to the server result.
- **WebSocket disconnect:** show a non-alarming "reconnecting" state; on reconnect, **re-fetch the canvas snapshot and resubscribe**, then converge to server truth (consistent with `ARCHITECTURE.md` §11 and `FE-INV-3`).
- **Offline:** detect connectivity loss; disable placement affordances with explanation; recover gracefully when back online.
- **Error boundaries:** isolate a failing panel (e.g., inspector) without taking down the canvas; surface actionable messages, never raw internals (and never `DC3`).

---

## 15. Frontend Performance Responsibilities

Frontend owns the **client-side share** of the budgets in `PERFORMANCE.md` (it does not define them):

- Keep the UI **feeling instantaneous** (`PRIN-ALIVE`): fast initial canvas paint from the snapshot, responsive controls.
- **Feed `@quad/render` efficiently:** batch applied deltas and avoid a React re-render per pixel, **React orchestrates; the engine paints** (rendering FPS/dirty-region is `RENDERING.md`'s concern, but the frontend must not create needless React work that starves it).
- **Code-split / lazy-load** heavy, non-critical views (e.g., replay), keep the main thread free during canvas interaction, and minimize bundle weight on the canvas path.
- Measure against the client-side budgets; regressions on the canvas path are gated by tests (`§17`, `PERFORMANCE.md`).

---

## 16. Frontend Security Responsibilities

Defense-in-depth; the frontend enforces nothing authoritatively (`B1`/`B2` posture):

- **Never trust client state for fairness/security** (`FE-INV-3`): validity, cooldown, authority, and membership are server-decided; the UI only reflects them.
- **Authenticated requests:** every state-changing call carries the server-issued session/credential (mechanism + CSRF posture → `AUTHENTICATION.md`/`SECURITY.md`).
- **XSS hygiene:** escape/encode all user-controlled text (handles, report text) before display; avoid unsafe HTML injection. The canvas is pixels, not markup, but inspector/handle/text surfaces must be safe.
- **No secrets in the client bundle**; respect `DC3` non-exposure (`§12`); avoid leaking identifiers into client logs (`CTX-INV-8`).
- Treat all server data as the source of truth and all user input as untrusted.

---

## 17. Testing Expectations

Frontend test layers (tooling per `TECH_BASELINE.md`; overall strategy in `TESTING.md`):

- **Component tests**: UI logic, state transitions, cooldown display, confirm flow, privacy rendering (`DC2` only), role-gated rendering (UX).
- **Playwright E2E flows**: onboarding/verification states, place-a-pixel (with confirm), inspect pixel history, profile, leaderboard, replay scrub, report submission.
- **Mobile/touch tests**: device emulation for pinch-zoom, drag-pan, tap-place, long-press inspect; responsive layout. `scripts/e2e-canvas.mjs` runs the game screen twice, at a desk and as an upright phone with real touch input, and fails if the page scrolls, the board rests under a control, a touch on too-small cells does not dive in, the reticle does not wear the color in hand, a picked pixel's tag is out of sight or on top of its pixel, the mixer gives another color than the one pressed, or the tray moves. `scripts/e2e-quad-gameplay.mjs` places a pixel on a screen of three device pixels to one and reads every frame of it: the board, the table and the tray may not move, and nothing may be stretched.
- **Accessibility tests**: automated (axe) + keyboard navigation, ARIA live announcements, focus management, contrast/color-independence.
- **Rendering-seam tests**: verify the web app feeds `@quad/render` the correct snapshot/deltas/view-commands and correctly handles emitted events, using a **mock/contract of the render seam**, **without** testing rendering internals (those are `RENDERING.md`/`@quad/render`'s tests). This keeps the seam verified while honoring the ownership boundary.

Critical UX (placement confirm, reconnect convergence, privacy non-exposure) must be covered by automated tests, not manual checks only.

---

## 18. Frontend Invariants (`FE-INV-*`)

- **`FE-INV-1`** No business logic in React components, they render and orchestrate only.
- **`FE-INV-2`** The frontend never decides placement validity, cooldown eligibility, moderation authority, or tenant membership; it displays server decisions.
- **`FE-INV-3`** Client state is never authoritative for fairness/security; the UI mirrors server truth and converges on reconnect.
- **`FE-INV-4`** All shared shapes (DTOs/WS payloads) come from `@quad/core`; the web app declares no parallel types.
- **`FE-INV-5`** `DC3` (full email/internal ids/tokens) is never rendered or logged client-side; only `DC2` is shown.
- **`FE-INV-6`** No tenant literals in UI logic/strings; branding, palette, and feature flags come from `@quad/config`.
- **`FE-INV-7`** `apps/web` mounts and feeds `@quad/render` but contains no low-level rendering algorithm.
- **`FE-INV-8`** Placement is a deliberate, confirmed action; no accidental one-tap placement wastes a cooldown.
- **`FE-INV-9`** Optimistic UI never presents an unconfirmed placement as final.
- **`FE-INV-10`** Role-gated UI is UX only, never a security control.

---

## 19. Decisions Deferred to Deeper Docs

| Open decision | Owner |
| --- | --- |
| Canvas rendering internals (dirty-region, batching, zoom math, 2D vs WebGL) + exact mount/feed event shape | `RENDERING.md`, `@quad/render` |
| REST endpoint contracts the data hooks call | `API.md` |
| WebSocket message payloads + connection lifecycle/reconnect protocol | `WEBSOCKETS.md` |
| Auth/session mechanism, where the session crosses into the WS handshake, CSRF posture | `AUTHENTICATION.md`, `ADR-0006` |
| Tenant resolution at the routing layer (host/subdomain → tenant) | `MULTI_TENANCY.md` |
| Moderation tool inventory + any expanded identity exposure in moderator shells | `MODERATION.md` |
| Data-fetching/caching library + client state-management approach | Frontend implementation decision (flagged; pick at `START IMPLEMENTATION`) |
| Read-only spectator UI surface (changes public routes) | `P-Q-2` → `MULTI_TENANCY.md`/product |
| Public-handle exposure specifics in profiles/attribution | `P-Q-1` → `PROFILES.md`/`AUTHENTICATION.md` |
| Shared component inventory / design-system tokens | **Resolved (app-local):** token layer + `.quad-*` primitives in `apps/web` (`app/globals.css` + `components/ui/`), fonts via `next/font`, speced in [`specs/ui/DesignSystem.md`](../specs/ui/DesignSystem.md); promotion to `@quad/ui` deferred to a later shared-extraction change |
| Replay export UI | post-MVP (`P-POST-5`) |

---

## 20. Document Control

- **Path:** `docs/FRONTEND.md`
- **Purpose:** Define the `apps/web` architecture, shell, routes, components, state, integration seams, and frontend-owned UX/a11y/privacy/security/testing responsibilities, within the boundaries set by `ARCHITECTURE.md`.
- **Dependencies:** `ARCHITECTURE.md`, `SYSTEM_CONTEXT.md`, `PRODUCT.md`, `PRINCIPLES.md`, `NON_GOALS.md`, `TECH_BASELINE.md`. **Forward dependency (deferred):** `RENDERING.md` (seam consumer, see dependency-order note). **Consumed by:** `specs/ui`, `RENDERING.md`, `API.md`/`WEBSOCKETS.md` (client expectations), `TESTING.md`.
- **Acceptance checklist:** ☑ all 20 parts present ☑ frontend altitude only (no backend schemas/API/WS payloads/DB tables/rendering algorithms) ☑ dependency-order note (authored before `RENDERING.md`; shell + seams only) ☑ hard boundaries encoded (renders/orchestrates, never decides fairness/security; `@quad/render` seam only; no logic in components; no self-trust) ☑ state model with server-as-truth ☑ mobile-first + a11y + privacy (`DC2` only) ☑ moderation UI = shells ☑ `FE-INV-1…10` ☑ versions referenced not declared ☑ tenant-neutral, no Rutgers hardcoding ☑ no app code/package files.
- **Open questions:** see §19 (rendering seam shape, data/state libraries, spectator UI, handle exposure).
- **Next recommended:** `docs/BACKEND.md` (the `apps/api` service architecture, command handling, domain orchestration, transport, jobs).
