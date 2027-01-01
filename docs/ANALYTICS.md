# Quad: Analytics

> **Derived-feature doc.** Analytics are **derived projections, never authoritative**; this doc does not redefine event semantics, storage, or contracts. Conforms to [`EVENT_SOURCING.md`](EVENT_SOURCING.md), [`DATABASE.md`](DATABASE.md), [`BACKEND.md`](BACKEND.md), [`COOLDOWN.md`](COOLDOWN.md), [`MODERATION.md`](MODERATION.md), [`SYSTEM_CONTEXT.md`](SYSTEM_CONTEXT.md), [`MULTI_TENANCY.md`](MULTI_TENANCY.md), [`PRODUCT.md`](PRODUCT.md), [`PRINCIPLES.md`](PRINCIPLES.md). Contradictions flagged in §10.
>
> No app code/schemas/versions. Tenant-neutral (Rutgers Quad = tenant #1).

## 1. Purpose & Scope
Analytics turn the event log + projections into metrics for product insight, archive stats, and operational health (`P-FEAT-7`). **In scope:** metric catalog, derivation pipeline, public-vs-admin scope, freshness, rebuild. **Out of scope:** event semantics (`EVENT_SOURCING.md`), storage (`DATABASE.md`), leaderboard ranking (`LEADERBOARDS.md`), heatmap visualization (`HEATMAPS.md`).

## 2. Responsibilities vs. Non-Responsibilities
| Analytics own | Analytics don't own |
| --- | --- |
| Metric definitions + projection pipeline | The event log/source of truth (`EVENT_SOURCING.md`) |
| Public vs admin/operator scoping | Leaderboard ranking math (`LEADERBOARDS.md`) |
| Freshness/rebuild expectations | Heatmap derivation (`HEATMAPS.md`) |

## 3. Dependency References
`EVENT_SOURCING.md` (source events), `DATABASE.md` (§7 `analytics_aggregates`, §10 projections), `BACKEND.md` (§15 projection jobs), `COOLDOWN.md` (cooldown samples), `MODERATION.md` (rollback/audit counts), `MULTI_TENANCY.md` (scope), `SYSTEM_CONTEXT.md` (`DC*`).

## 4. Metrics Derived from Log/Projections
| Category | Examples |
| --- | --- |
| **Placement volume** | placements/min/hour/day, per term |
| **Active users** | approximate concurrent (presence), unique participants/term |
| **Contested pixels** | cells with most placements/changes |
| **Rollback/moderation counts** | compensations, removals, reports, resolution time |
| **Cooldown samples** | global cooldown value over time + load score |
| **Replay/archive stats** | term totals, final coverage, color usage |
| **Tenant/canvas health** | error rates, projection lag, latency (operational) |

## 5. Source-of-Truth Rule
Analytics are **derived, never authoritative** (`ANALYTICS-INV-1`). The event log is the only truth; every metric is reproducible by replay. Disagreement ⇒ rebuild analytics from the log.

## 6. Projection Pipeline
```mermaid
flowchart LR
  LOG[("event log (truth)")] --> JOBS["projection jobs (BACKEND §15)"]
  RDS[("Redis: presence/cooldown samples")] --> JOBS
  JOBS --> AGG[("analytics_aggregates (projections)")]
  AGG --> PUB["public/aggregate metrics"]
  AGG --> ADM["admin/operator dashboards"]
```
Incremental where cheap; job-recomputed for heavy aggregates; eventually consistent (§8).

## 7. Privacy
**Aggregate-only by default; no `DC3`** ever (`ANALYTICS-INV-3`). User-scoped metrics exist only as **profile-owned** stats under profile privacy (`PROFILES.md`), never exposing another user's identity beyond `DC2`. Operational telemetry (`DC5`) stays scrubbed of `DC3` (`BE-INV-10`).

## 8. Public vs Admin/Operator Analytics · Freshness · Rebuild
- **Public/aggregate:** participation totals, color usage, contested areas (non-identifying).
- **Admin/operator:** health, moderation, abuse, cooldown internals (tenant-scoped; operator cross-tenant audited).
- **Freshness:** eventually consistent; "today" metrics refresh promptly; cadence → `PERFORMANCE.md`.
- **Rebuild/backfill:** any analytic is rebuildable from the log (`ANALYTICS-INV-2`); new metrics backfill what the log supports (gaps documented, `EVENT_SOURCING.md` §17).

## 9. Failure Modes · Testing
- **Failure:** projection lag (serve last good + flag), inconsistent stats (rebuild), rebuild mismatch (log is truth; investigate).
- **Testing:** derivation correctness, rebuild determinism vs incremental, aggregate-only/no-`DC3`, tenant isolation, public-vs-admin scoping.

## 10. Decisions Deferred
| Decision | Owner |
| --- | --- |
| Exact metric formulas + windows | impl / product |
| Refresh cadence + cache TTLs | `PERFORMANCE.md` |
| Analytics retention | `DATABASE.md`/`OPERATIONS.md` |
| OLAP/warehouse vs in-DB projections | impl / `DEPLOYMENT.md` |

## 11. Analytics Invariants (`ANALYTICS-INV-*`)
- **`ANALYTICS-INV-1`** Analytics are derived, never authoritative; the event log is the only source of truth.
- **`ANALYTICS-INV-2`** Every metric is rebuildable from the log; rebuild matches incremental within tolerance.
- **`ANALYTICS-INV-3`** Public analytics are aggregate and contain no `DC3`; user-level metrics are profile-owned only.
- **`ANALYTICS-INV-4`** Analytics are tenant-scoped; cross-tenant only via audited operator access.
- **`ANALYTICS-INV-5`** to **`ANALYTICS-INV-9`**: growth measurement, §13.3.

## 12. Diagrams
### 12.1 Pipeline: §6.
### 12.2 Public vs admin access
```mermaid
flowchart TB
  AGG[("analytics projections")] --> P["public: aggregate, non-identifying"]
  AGG --> A["admin/operator: health/moderation/cooldown (scoped, audited)"]
```

## 13. Growth measurement (funnel, cohorts, acquisition)

Built, first party and aggregate only: no third-party script, no fingerprint, no device id. The purpose wording in `PRIVACY.md` §2 covers it. Code: `apps/web/src/proxy.ts` and `apps/web/src/components/arrival.tsx` (the browser side), `apps/api/src/platform/growth.ts` (routes), `packages/core/src/platform/growth-report.ts` (the arithmetic, shared with the Ops MCP), `packages/db/src/platform/growth.ts` (storage, read through the views in §13.4), `apps/web/src/platform/desk-growth.tsx` (the staff room). Experiments that read these numbers are registered in `EXPERIMENTS.md`.

### 13.1 What is recorded

| Step | Where it comes from | Stored as |
| --- | --- | --- |
| **Visit** | Each page load runs `Arrival`, which posts once per browser tab (a `sessionStorage` flag that is never sent) to `POST /api/v1/visits` with the address's `utm_source`, `utm_medium` and `utm_campaign`, then takes those tags off the address. A page that sends the visitor on before it is drawn keeps the tags on the address it sends them to (`/` to the feed, to a game, or to first run for a first open from the app, `FRONTEND.md` §9b), so the page they land on counts the visit. The API counts it only when nobody is signed in and the browser has no `ac_visit` cookie, then sets that cookie (HttpOnly, for the platform root, gone when the browser closes). So a visit that moves from afterclass.lol to a game's host is one visit, not two. A game host's `/` keeps the tags when it redirects to the game's page. | `daily_counters` row (`metric = visit`, campus `''`, key `source/medium/campaign` or `direct`), plus one. |
| **Invite link open** | The web proxy lands `/r/CODE[/game]` on `?utm_source=invite&utm_medium=link`. The visit post from that landing carries the `ac_ref` cookie, and the API adds one for that code. A later page view carries the cookie but not the tag, so it is not another open. | `daily_counters` row (`metric = invite_open`, the inviter's campus, key = the code). |
| **Share** | A signed-in player finishes sharing their invite link (the share sheet completed, a copy that worked, or Text a friend tapped) on the invite page, the last onboarding step or Quad's battery-spent panel. The page posts `POST /api/v1/shares` with `{surface}`: `invite`, `start` or `session`, or `wrapped` when it is a Semester Wrapped card that was shared (`WRAPPED.md` §5) (anything else is `422`). 30 an hour per player. | `daily_counters` row (`metric = share`, the player's campus, key = the surface). Who shared is not stored. |
| **Sitting** | A signed-in player's unbroken time here, built in memory from requests that already happen and written once when it is over (§13.9, ADR-0032). | `sittings` row: start, end, time in front, counts, pages reached, pages where something was done, first and last page, last thing done. 30 days. No account on it for an under-18. |
| **Drop claim** | An account claims a drop for the first time (`POST /api/v1/drops/{code}/claim` answers 201; a repeat claim adds nothing). New visitors a sticker brought are ordinary visits: a sticker's address carries `utm_source=qr&utm_medium=sticker&utm_campaign=<code>` (`DROPS.md` §3). | `daily_counters` row (`metric = drops`, the campus, key `claimed`), plus one. |
| **Drop tap** | The server takes a signed tap of a tag or a scan of a rotating code (`POST /api/v1/drops/{code}/tap` answers 201). A count of taps, not of people (`DROPS.md` §8). | `daily_counters` row (`metric = drops`, the campus, key `tapped`), plus one. |
| **Drop set** | An account's claim completes a season's set and the bonus item is given (`DROPS.md` §9). | `daily_counters` row (`metric = drops`, the campus, key `set`), plus one. |
| **Feed opened / caught up** | The feed is read (`GET /api/v1/feed`), and a signed-in reader reaches the end of the catch-up (`POST /api/v1/feed/seen`). Load-test accounts add nothing (`FEED.md` §6). | `daily_counters`, metric `feed`, keys `opened` and `caught_up`: day, campus, count. No account on it. |
| **Feed mix shown / done** | A card below the line was on screen for a second, and a card's own thing was tapped (`POST /api/v1/feed/mix/:id`), each once per card. Load-test accounts add nothing (`FEED.md` §7.2). | `daily_counters`, metric `feed_mix`, keys `shown` and `done`: day, campus, count. No account on it. Per kind and situation: `feed_counts`, also with no account. |
| **Quick match played / waiting** | A hand is locked (`POST /api/v1/quick`) and met another player's hand, or found none and waits. Load-test accounts add nothing (`FEED.md` §7.6). | `daily_counters`, metric `quick`, keys `played` and `waiting`: day, campus, count. No account on it. |
| **Moment tried / beaten** | A try at a playable moment is taken (`POST /api/v1/moments/:id/try`), and one decided there and then beat it. Tries decided later by the game (a daily score, a Squirrels win, a Last Bus score, an Eyes Down GPA, a Fat Sandwich, ground on Quad) are counted as tried only. Load-test accounts add nothing (`MOMENTS.md`). | `daily_counters`, metric `moments`, keys `<game>.tried` and `<game>.beat`: day, campus, count. No account on it. |
| **Room steps** | The API, as it happens: a room was made, a piece was set down, a visitor came in (once per visitor and campus day), a stamp was left, a loan for the loft or the nook was taken (`ROOM.md` §11). Load-test accounts add nothing. | `daily_counters`, metric `room`, keys `opened`, `placed`, `visited`, `stamped`, `loan.loft`, `loan.nook`: day, campus, count. No account on it. |
| **Sponsor line or card view / click, deal taken / activated, shop visit / repeat visit** | A page's slot line is returned (`POST /api/v1/slots/{slot}`), a sponsored feed card was half on screen for a second (`POST /api/v1/feed/sponsor/{id}/seen`), or a link followed (`GET /api/v1/slots/go/{id}`, then a redirect); a player takes a shop's deal, or activates it; a player claims a drop that names a shop. `SPONSORS.md` §4, §9, §11, §13. | `daily_counters` row (`metric = sponsor_view`, `sponsor_click`, `coupon_claim`, `coupon_redeem`, `drop_visit` or `drop_repeat`, the viewer's or player's campus or `''`, key = the placement id, `house.<id>`, or the drop id for the two visit metrics), on that campus's calendar day (UTC with no campus). Who saw, clicked, took or activated is not in the counter; a load-test account adds nothing. Not part of the Growth report; staff read them in the Sponsors room and the monthly sponsor report. Their 30-day view and click totals, every campus together, appear on the public media kit under a small-number floor (`SPONSORS.md` §8). |
| **Page and card view** | The root layout mounts `SurfaceView` (`apps/web/src/platform/surface-view.tsx`), which posts `POST /api/v1/views` with `{surface}` each time the path lands on another page; the id is the page's, by route, from `PAGE_SURFACES` in `@quad/core` (`surfaces.ts`). A card that counts its own showing mounts `SurfaceView` with its id (`CARD_SURFACES`: the streak card, the homepage rivalry card, the phone and texts panel, the App panel in Settings, and the Quad practice round, counted once per opening). Anything not on those lists is `422`. 600 an hour per address. Signed in or out alike: the cover the surface manifest needs (ADR-0024, `META.md`). | `daily_counters` row (`metric = surface_view`, the signed-in player's campus or `''` signed out, key = the surface id). Who looked is not stored; a load-test account adds nothing. |
| **Installed app and push** | The API: a signed-in browser reports the first time it runs from the Home Screen (`POST /api/v1/app/installed`, once per browser), an account turns push on with no subscription before it or turns it off, and a day's push is accepted by a push service (`NOTIFICATIONS.md` §14). An app opened from the Home Screen also arrives tagged `utm_source=app&utm_medium=homescreen`. | `daily_counters`, metric `app`, keys `installed`, `push_on`, `push_off`, `push_sent`: day, campus, count. No account on it; a load-test account adds nothing. |
| **Daily game steps** | The API, as it happens: a game started, finished, shared (`POST /api/v1/daily/shared` after a share that worked), a guest game started or finished, a guest game claimed by an account, a load-test game started (`DAILY.md` §8). A shared result's link carries `utm_source=daily&utm_medium=share`, so a visit that came from one is counted by the Visit row above, and a game begun from one is counted by the row below. | `daily_counters` (`metric: 'daily'`, `key` is the step), per campus day. Where and what, never who. |
| **Daily game source** | `POST /api/v1/daily/start`, when it makes a new game and the page sent the campaign tags of the link it was opened with (`DAILY.md` §8). Only sources on the API's list (`daily`, `qr`, `chalk`, `invite`) are counted; a load-test game is not. | `daily_counters` (`metric: 'daily_source'`, `key` is `source/medium`, so `daily/share` is games begun from a shared result), per campus day. No account on it. |
| **Acquisition source** | The proxy writes the first clean set of utm tags it sees into the HttpOnly `ac_src` cookie (first touch, 30 days, never overwritten). `POST /auth/verify/request` stores it with the pending sign-in (like `ac_ref`, it survives the email round trip); the sign-in that **creates** an account saves it, and confirmation clears the cookie. | `User.signupSource`, `signupMedium`, `signupCampaign` (nullable). |
| **Chalk address** | The proxy answers a campus's chalk address (`/busch`) with a redirect to today's game carrying `utm_source=chalk&utm_medium=street&utm_campaign=<zone>`, and sets `ac_src` when the browser has none (`HIT_BAR.md` §3). | Nothing of its own: the landing is a Visit, and the tags are the Acquisition source. |
| **Sign-up** | The account's creation time. | `User.createdAt` (already stored). |
| **First play** | The earliest `game_participation.first_at`. | Already stored. |
| **Return on day 1, 7, 30** | A `game_days` row on the UTC day exactly N days after the sign-up day. | Already stored. |

A tag is kept only if it matches `^[a-z0-9][a-z0-9._-]{0,39}$` after lowercasing (`platform.cleanTags` in `@quad/core`), so an address, a name or free text pasted into a link is dropped and never stored. A counter row has no column that could hold a person: day, campus, metric, key, count.

Page and card views are page loads, not people or attention: a reload is another view, a blocked script is none, and they are graded C like visits (§13.8). Counts are estimates of arrivals, not of people: one browser is one visit until it closes, so a second visit the same day is missed and two browsers are two visits; a blocked script is none, and an invite opened by a signed-in player may be missed if another request cleared `ac_ref` first. Synthetic load-test accounts (`isSynthetic`, `TESTING.md` §8b) are left out of the sign-up rows the report is built from (`ops_signups` skips them); visits are counted before anyone signs in, so a load run that loads pages would add visits. A share from a synthetic account is not counted.

### 13.2 The report: `GET /api/v1/staff/growth`

Admins and the operator only (`403` for anyone else). An admin always gets their own campus, whatever `campus` says; the operator gets every campus, or one by `campus`. Visits are not tied to a campus, so a single-campus report shows none (`visits: null`). The window is `weeks` whole weeks of sign-ups (default 12), from a Monday (UTC) through today, so the oldest cohort is a full week.

- **Funnel:** visits; sign-ups (and sign-ups as a share of visits, when visits are at least sign-ups); played at least once; back on day 1, 7 and 30.
- **Cohorts:** the same, per sign-up week (Monday, UTC), newest first.
- **Sources:** per acquisition source: `invite` when the account arrived by an invite link (it has an inviter, or its sign-up tags say `invite`: past the daily reward cap no inviter is recorded, but it still came by invite), else `utm_source` (with ` / campaign`), else `direct`.
- **Invites:** link opens, links shared from each surface, sign-ups through a link, the share of those who played, and day 7 and day 30 return for invited and not-invited accounts side by side.
- **What next card** (ADR-0021, `EXPERIMENTS.md` I-01): per homepage-card action (territory, play Quad, sponsor line, nothing shown), decisions delivered in the window, the share followed of those closed (followed within 24 hours, or closed by the sweep with no outcome), and how many are still open. Real players only; shown only when there is at least one.
- **Offers: bandit against rotation (O-01)** (ADR-0023, `EXPERIMENTS.md` O-01): per arm (bandit, fixed rotation), real players enrolled (they attested 18+ at checkout) and shown an offer; player-days with an offer decision closed under that arm's policy and the share with one followed (the registered metric; one player counts once a day, however often they reload); and players first exposed in the period whose day 7 after their first offer exposure (over all their exposures, not rebased onto the period) has ended, with the share who played that day (the guardrail, counted as G-01 counts D7). Players under 18 or of unknown age are not enrolled and not counted. Shown only when there is at least one.
- **Quad Pulse holdout (P-01)** (ADR-0022, `EXPERIMENTS.md` P-01): per arm (saw Pulse, holdout), real players exposed (a territory card was chosen for them with at least one changed cell on the current canvas) and the share back within 24 hours (a signed-in homepage visit or a placement 30 minutes to 24 hours after their first exposure), for players with no Quad charge at exposure (the registered population) and for all. Each player counts once; only exposures at least 24 hours old. Shown only when there is at least one.

Rules every number follows (`ADR-0015`):

- A share is `k` of `n` with its 95% Wilson score interval, never a bare percentage. `n = 0` shows no share.
- Day N is counted only over accounts whose day N has ended; an account that signed up yesterday is not yet in the day 7 denominator.
- A group under 30 is flagged as too few to read much into.
- Nothing compares two shares and declares a winner. Overlapping ranges are left to the reader, and the page says so.
- No person is named: no handle, code or account id leaves the API in this report.

### 13.3 Invariants

- **`ANALYTICS-INV-5`** Growth counters hold no user id, IP address, device id or free text; their keys are clean tags, an invite code, a share surface or a page or card id from a fixed list, or a sponsor placement or house line id.
- **`ANALYTICS-INV-6`** The Growth report is admin-only and scoped: an admin sees only their own campus; only the operator sees more.
- **`ANALYTICS-INV-7`** Every share in the report carries `n` and a 95% Wilson interval, and counts a return only once its day has ended.
- **`ANALYTICS-INV-8`** The report's funnel inputs are read only through the `ops_*` views (§13.4), which have no column for an account id, email, handle or invite code; the Ops MCP's login role can read those views and nothing else.
- **`ANALYTICS-INV-9`** Active players, release-week return and MRR count real players only (`realPlayer`), are returned as totals with no player key, and carry an evidence grade (§13.8).

Tests: `apps/api/src/platform/surfaces.test.ts` (a path maps to exactly one page, a fixed route beats a slot, only listed ids are keys), `apps/api/src/platform/growth-report.test.ts` (Wilson values, cohort and return arithmetic, sources, referred versus organic, tag cleaning), `apps/api/src/__tests__/platform-growth.integration.test.ts` (counting, once per browser across hosts, no identifiers, restart, shares by surface, page and card views, sign-up source, role and campus scoping), `apps/web/src/proxy.test.ts` (the invite landing tag, first-touch `ac_src`), `apps/web/src/platform/share.test.ts` (a share is counted only when it happened: not on a closed sheet or a failed copy), `apps/ops-mcp/src/ops.integration.test.ts` (the views as the ops role: the same numbers, load-test accounts left out, no identifier in any output, no table readable).

### 13.4 The views

Migration `20261216093713_ops_views` defines the report's inputs once, as views. The staff Growth report (`@quad/db` `growth.signups`, `growth.counters`, `growth.campuses`) and the Ops MCP (`OPERATIONS.md` §9b) both read them, so they cannot drift apart.

| View | One row per | Columns |
| --- | --- | --- |
| `ops_signups` | real account (not a load-test one), with its first membership's campus | `tenant_id`, `created_at`, `source`, `campaign`, `referred` (credited to an inviter), `first_play_at`, `returned` (which of days 1, 7, 30 it played on) |
| `ops_daily_counters` | day, campus, metric and key | `day`, `tenant_id`, `metric`, `key` (null for `invite_open`: the code is left out), `n`, `links` (invite links summed into the row) |
| `ops_campuses` | campus | `id`, `title` |

A view reads its tables with its owner's rights, so a role given `SELECT` on these views reads nothing else.

The active-player, release-week and revenue numbers (§13.5 to §13.7) are not in these views and not in the Ops MCP: counting distinct players needs a player key, and no view carries one. The staff Growth report reads them through `@quad/db` (`growth.activeDays`, `plus.recurring`) inside the API, which counts and returns totals only.

### 13.5 Active players: DAU, WAU, MAU

**Active** means a play on any Afterclass game: the platform counted the play (`recordPlay`: the game accepted the move, the campus offers the game, the account is not a load-test one). A visit, a sign-in or opening a page without playing does **not** count. Plays are the measure because they are what the server records for certain; a visit is an estimate (§13.1) and would make every active count an estimate too.

- **Day:** the campus-local calendar day on the campus's clock (`@quad/config` `timeZone`, `America/New_York` for Rutgers), the same day streaks use. Each counted play upserts one `active_days` row per player, campus and day, keeping the day's first and last play time. The migration that made the table filled it from Quad's placements (`pixel_events`), the only game with plays so far.
- **DAU:** distinct real players with a row on the last campus day that has **ended** (a day is counted only once it is over). With every campus shown, it is the last day that has ended on all of their clocks.
- **WAU:** distinct real players over the 7 days ending on that day. **MAU:** over the **28** days ending on it. 28 rather than 30 so every weekday is counted exactly four times; a 30-day month would weigh two weekdays more.
- **Stickiness:** DAU of MAU, as a share with its 95% Wilson range (§13.2 rules). DAU is a subset of MAU, so it is a true proportion.

### 13.6 Return across release weeks

A **release week** runs from one week of the lineup opening to the next one opening (`@quad/config/games` `loadWeeks`, exactly as the arcade shows them: Week 01 from `AFTERCLASS_WEEK1_AT`, then every Monday at campus midnight, skipping LiveOps breaks such as winter break (ADR-0018, ADR-0031)). A re-run week counts like any other. The week before a break therefore runs until the first Monday after it. For release week N: of the real players who played in week N, the share who played again in week N+1. The share is shown only once week N+1 has ended; until then it is "none due yet". Until launch is set (`AFTERCLASS_WEEK1_AT` unset, empty or invalid) no game has a release date, so there are no release weeks and the panel lists none.

Release boundaries, not calendar weeks, because a release is what is meant to bring a player back. Most weeks open on a Monday at campus midnight and so match a calendar week, but not all: Week 01 opens at the launch hour on whatever day launch is, a pinned date can open a week on any day, and the week before a break runs until the first Monday after it. Counting by calendar week would split those weeks, and a player who comes back for the new game would be counted in the same week as their visit before it opened. A player is in a week when the first or last play of one of their campus days falls inside it; a campus day is shorter than a week, so a day that spans a release counts in both weeks only if it has plays on both sides of the release. Only release weeks that start inside the report window are shown. The API reads `AFTERCLASS_WEEK1_AT` and the games file like the web app does, so a pinned `releaseAt` moves its week here too.

### 13.7 Revenue definitions and MRR

- **Gross revenue:** every amount a buyer paid in a period, before refunds, disputes and fees: Afterclass+ invoices, sponsor payments, and any catalogue sale. Stripe holds it (it is the merchant of record, `PAYMENTS.md`); Afterclass stores no charge records, so the report shows no gross revenue figure. Read it in the Stripe Dashboard.
- **Contracted recurring revenue (MRR):** what subscriptions now in force will bill each month. **Only Afterclass+ subscriptions count.** A subscription counts when its stored Stripe status (`plus_subscriptions.status`) is `active` and its paid period has not ended, at the amount it renews at (`amount_cents`, per currency). A subscription set to cancel counts until its period ends, because that month is paid and contracted. `trialing` (nothing contracted yet), `past_due`, `unpaid`, `paused`, `incomplete` and `canceled` do not count. A subscription with no stored amount is shown apart, as a count, and never priced by guess.
- **One-off payments never count in MRR:** a sponsor payment (even for a month of placements) and a catalogue purchase are gross revenue only. A sponsor contract becomes recurring revenue only when it is billed as a subscription, and then it gets its own line here.
- **Refunds and disputes:** they reduce gross revenue in the period they happen, in Stripe. They change MRR only through the subscription's state: a refund that cancels the subscription, or a lost dispute that ends it, moves its status off `active` and Stripe tells us (`customer.subscription.*`), so it drops out on that update. A refund of a past month that leaves the subscription active does not change MRR, because MRR is what is contracted from now on, not what was kept.
- **Who sees it:** staff only, in the Growth report: an admin sees MRR from their own university's members, the operator every campus. Load-test accounts never count. Plus is monthly only; an annual plan (roadmap M10) will be counted at a twelfth of its price.

### 13.8 Evidence grades

Every number from §13.5 to §13.7 carries an evidence grade, shown beside it on the staff page (`EVIDENCE` in `@quad/core`), in the evidence-register format the experiments use (`EXPERIMENTS.md`):

| Grade | Means | Numbers |
| --- | --- | --- |
| **A** | Counted from records the server wrote as it happened | DAU, WAU, MAU |
| **B** | Worked out from such records by a written rule (a ratio, a release boundary, a price mirrored from Stripe) | DAU of MAU, return across release weeks, MRR |
| **C** | An estimate: an assumption fills a gap | none of these (visits, §13.1, are of this kind) |

Tests: `apps/api/src/platform/activity.test.ts` (DAU/WAU/MAU windows, the campus midnight across both daylight-saving changes, release-week return and its boundaries, MRR inclusions and exclusions), `apps/api/src/__tests__/platform-growth.integration.test.ts` (a play files its campus day; a load-test account counts in none of the numbers, for the operator and a campus admin), `apps/web/src/platform/desk-growth.test.tsx` (each number shows its grade).

### 13.9 Sittings: how long a visit runs, where it goes, where it ends

A **sitting** is one signed-in player's unbroken time on Afterclass (ADR-0032). It opens on the first signal and is over once 30 minutes pass with none.

| Signal | Read from | Adds |
| --- | --- | --- |
| **Shown** | `POST /api/v1/views` answering 204 | the page or card to the pages reached; it becomes the last page |
| **Did** | a route on `DID_ROUTES` (`@quad/core`) answering 2xx | one thing done, on that route's page; it becomes the last thing done. The feed's card route counts only when its body says `done` (it also carries time on a card). A head-to-head match is played over a socket, which no request carries, so the server signals `duel.play` itself when a match begins, on that game's page; a solo run signals `run.play` the same way when its score is in. In the report a page's "did something there" counts only sittings that also reached the page |
| **Left** | `POST /api/v1/views/left` `{surface, ms}`, sent by `SurfaceView` when the page is hidden or left | `ms` to the time in front, never more than the time since the last report |

Open sittings are held in the API's memory. The timed pass writes the ones that are over in one insert and deletes rows older than 30 days; a shutdown writes the open ones. Load-test accounts are dropped; an account that said it is under 18 is stored with no account. One API process is assumed (ADR-0032 §3).

`GET /api/v1/staff/sittings?days=` (1 to 30, default 7) returns `StaffSittingsResponse`: sittings, the share that did nothing, average seconds in front (over the sittings that reported any, with that count), shares by length (under 1, 1 to 5, 5 to 15, over 15 minutes), and per page: sittings that reached it, the share of those that did something there, and the share of all sittings that ended there. Every share is a `Rate` with its Wilson 95% range, as in §13.2. An admin reads their own campus; the operator reads all, or `campus`. Evidence grade A for counts, C for time in front (the page reports it).

Tests: `apps/api/src/platform/sittings-rules.test.ts`, `apps/api/src/__tests__/platform-sittings.integration.test.ts`, `apps/web/src/platform/desk-sittings.test.tsx`.

## 14. Document Control
- **Path:** `docs/ANALYTICS.md` · **Purpose:** derived metrics/projection definitions.
- **Dependencies:** `EVENT_SOURCING`, `DATABASE`, `BACKEND`, `COOLDOWN`, `MODERATION`, `MULTI_TENANCY`, `SYSTEM_CONTEXT`. **Consumed by:** `LEADERBOARDS`, `HEATMAPS`, `PROFILES`, `ARCHIVES`, `OBSERVABILITY`, `specs/*`.
- **Acceptance:** ☑ metric catalog ☑ derived-not-authoritative ☑ pipeline ☑ aggregate-only/no-`DC3` ☑ public-vs-admin ☑ rebuild ☑ `ANALYTICS-INV-*` ☑ tenant-neutral ☑ no code/versions.
- **Open questions:** §10. **Next:** `docs/LEADERBOARDS.md`.
