# ADR-0024: Cherry Meta v0, Coverage, Leakage and Opportunity Registers

- **Status:** **Accepted** · **Date:** 2026-12 · **Deciders:** Product owner (milestone M14) · **Linked docs:** ADR-0015, ADR-0021, ADR-0022, ADR-0023, `META.md`, `ANALYTICS.md` §13, `EXPERIMENTS.md`, `PRIVACY.md`, `API.md`

## 1. Context

Cherry Meta is the plan's name for the layer that looks for what Afterclass is not measuring or not optimizing: where value leaks, and which change might stop it. M14 asks for its first version as three registers with a CI test: a manifest of every user-facing surface checked against telemetry, a leakage register for the plan's 18 sources, and opportunity records that each name a finding, hypothesis, alternative explanation, intervention, control, negative effects and status, graded with FIRST's evidence grades. CI fails if a surface in the manifest emits no telemetry event, and if an opportunity row has no control or no alternative explanation.

Taking stock found the first gap at once: before this ADR, none of the 47 pages recorded anything when a signed-in player opened one. The only page-level count was a visit, and a visit is counted only while signed out (`ANALYTICS.md` §13.1).

## 2. Decision

1. **The registers are files in the repo, checked in CI.** `docs/meta/surfaces.json`, `docs/meta/leakage.json` and `docs/meta/opportunities.json`, with `META.md` explaining them. `scripts/check-meta.mjs` (`pnpm check:meta`, the "Cherry Meta registers" CI step) fails when any of the rules in `META.md` §5 breaks. No database table, no service and no staff page in v0.
2. **Telemetry means code that records an event, checked by its source.** Each event in the manifest names the files and snippets that emit it (the client call, the API write); each surface names its events, and some name per-surface evidence. The check reads the source with comments removed, so deleting a mount, renaming a call or dropping a surface id fails CI. It does not prove the code runs; the unit and integration tests named in `META.md` do that.
3. **The manifest is complete by construction.** Every `page.tsx` under `apps/web/src/app` and every exported `*Card` component under `apps/web/src` must be a surface or be exempt with a reason. Emails, texts and in-app notifications are listed by hand, with the records their sends write.
4. **Missing telemetry is added, not exempted.** One new count, `surface_view` in `daily_counters`: the root layout's `SurfaceView` posts `POST /api/v1/views` with the page's id each time the path lands on another page, and a card that counts its own showing (the streak card) mounts it with its id. Keys are a fixed list (`PAGE_SURFACES`, `CARD_SURFACES` in `@quad/core`), so `ANALYTICS-INV-5` holds: no person, address or device in any key. Signed in, the row is at the player's campus; signed out, no campus; a load-test account adds nothing. The three cards exempted are a presentational body, a list item and a display-only player card, each inside a page that counts itself.
5. **Leakage rows are candidates, graded E0 until measured.** The 18 sources are the plan's (turn 124 of the source conversation), by name; the check fails if one is missing, renamed or doubled. Every row carries where value leaks, how it would be detected, evidence (repo paths are checked to exist), a FIRST grade from `EXPERIMENTS.md`, an owner and a status. No source has a measured size, so each is E0; a grade moves only with a registered read.
6. **Opportunity rows are hypotheses, never results.** A row's control and alternative explanation must be real text: empty, under 12 characters, or a stand-in such as "none", "TBD" or "n/a" fails. Status is one of open, registered, running, blocked, kept, removed or disproven; a row that becomes an experiment points at its `EXPERIMENTS.md` id, and the experiment's own rules decide it.

## 3. Consequences

+ A new page, a new `*Card`, or a removed telemetry call cannot reach `main` without the manifest saying so.
+ Signed-in attention per page is countable for the first time, which the attention, subscription and commerce rows need as a denominator.
+ Every idea about a lever has to state what would fool us and what it is compared against before anyone builds it.
− A view is a page load: reloads count again and a blocked script counts none, so views are grade C, like visits (`ANALYTICS.md` §13.8).
− One more request per page view, and a 600 an hour per address limit that can drop counts behind a shared network.
− The check proves the code is there, not that it runs on every path.
− The registers are maintained by hand; nothing yet computes a leak's size or ranks opportunities by value.

## 4. Alternatives Considered

- **A generic client event bus with free-form names:** rejected; free-form names and properties are how a counter ends up holding a person, and the fixed-key counters already cover what v0 needs.
- **Exempt signed-in pages and lean on visits:** rejected; the milestone's test is that every surface emits an event, and visits are blind to signed-in players by design.
- **An AST walk over call sites:** not now; snippet checks catch the deletions and renames that matter at this size. Revisit if code starts building event names dynamically.
- **Registers in the database with a staff view:** deferred; files reviewed in PRs are enough until the registers are computed rather than written.
- **Dollar values on leakage rows:** rejected for v0; there is no measured base to put them on, and invented numbers are ruled out (ADR-0015).

## 5. Affected Docs / Contracts

New `@quad/core` `surfaces.ts` (`PAGE_SURFACES`, `CARD_SURFACES`, `ViewSurface`, `isViewSurface`, `surfaceOf`, `SURFACE_VIEW_METRIC`); `@quad/db` `growth.countView`; route `POST /api/v1/views`; web `SurfaceView`. No migration: `daily_counters` takes the new metric as it is. `META.md` (new), `API.md`, `ANALYTICS.md` §13.1 and `ANALYTICS-INV-5`, `PRIVACY.md` and `/privacy`, `docs/README.md`, CI (`pnpm check:meta`).

## 6. When to Revisit

- G-01's first read (2026-12-20): set leakage grades from what it shows.
- A leak is sized from telemetry: add its measure to the row and consider computing the register.
- Cherry and FIRST are read in full (OPP-09): reconcile this layer and the grades with theirs.

## Document Control

- **Path:** `docs/adr/0024-cherry-meta-v0.md` · **Acceptance:** ☑ surface manifest complete over pages and cards ☑ CI fails on a surface with no telemetry ☑ missing telemetry added (page and card views), not exempted ☑ leakage register for the plan's 18 sources with FIRST grades ☑ opportunity records with control and alternative explanation enforced ☑ privacy.
