# Cherry Meta: coverage, leakage and opportunity registers

Cherry Meta is the layer that looks for what Afterclass does not measure and does not optimize: where value could leak, and what change might stop it. This is v0 (ADR-0024, milestone M14): three registers kept as files in `docs/meta/`, and a CI check, `scripts/check-meta.mjs` (`pnpm check:meta`), that fails when one of them stops matching the code. Nothing here computes a leak or ranks an opportunity yet; the registers are written by hand and reviewed in PRs.

## 1. What the registers are for

1. **Coverage.** Every surface a person can see (pages, cards, panels, emails, texts, notifications) is listed with the telemetry events it emits, so a surface nobody can measure shows up as a CI failure, not as a blind spot found months later.
2. **Leakage.** The plan's 18 places value could leak, each with how it would be detected, what evidence exists, how strong that evidence is, who owns it and where it stands.
3. **Opportunities.** Each idea for a change, written so it can be wrong: the finding, the hypothesis, what else could explain it, the change, what it is compared against, what it could break, and its status.

## 2. Surface manifest (`docs/meta/surfaces.json`)

- `events`: each telemetry event by name, where it is stored, and `emit`: the files and snippets that record it (the browser call and the API write). `per` snippets are checked once for each surface that names the event, with `{id}`, `{route}` and `{file}` filled in from the surface.
- `surfaces`: each surface with `id`, `kind` (page, card, panel, screen, email, text, notification), `file` (and `route` for a page, `component` for a card, panel or screen), the `events` it emits, and `evidence` snippets of its own. Every surface needs a proof of its own: an event whose `per` snippet is filled with its id, or its own `evidence`. Naming an event that some other surface emits proves nothing about this one.
- `exempt`: a file or component left out, with the reason.

v0 lists 62 surfaces: all 47 pages, 3 cards (what-next, streak, rivalry), 3 panels (sponsor line, the share panel at zero charges, phone and texts), 1 game screen (the Quad practice round), 6 emails, 1 in-app notification and texts. Three card components are exempt: `NextCardView` (the presentational body of `NextCard`), `EventCard` (one item in the events list) and `BigCard` (a display-only player card), each inside a page that counts its own views.

The page and card counts (`page_view`, `card_view`) were added with this register: before it, no page counted its own views for signed-in players; only the homepage's what-next decision and the sponsor line's `sponsor_view` left an indirect trace (`ANALYTICS.md` §13.1, "Page and card view"). Both are stored as `daily_counters` rows with `metric = surface_view` and a key from the fixed list in `@quad/core` `surfaces.ts`.

## 3. Leakage register (`docs/meta/leakage.json`)

The 18 sources are the plan's, by name and in its order (afterclass-ops `plan/vision-gap.md`, from turn 124 of the source conversation): Acquisition, Onboarding, Attention, Gameplay, Spectatorship, Advertising, Subscriptions, Commerce, Checkout, Pricing, Sponsorships, Creators, Referrals, Retention, Infrastructure, Engineering, Experimentation, Portfolio. They are candidate sources, not confirmed leaks. The plan also mentions a 12-category "economic leakage taxonomy" (turn 127) that it does not list; it is not reconciled with these 18 and is not used here.

Each row: `source`, `leak` (where value leaks), `detection` (how it would be seen), `evidence` (repo paths and metrics; a repo path must exist, and a line number is refused because it goes stale silently), optional `cites` (`{file, has}` snippets that must be in the file as written, for a precise anchor), `grade`, `owner`, `status` (`unmeasured`, `partial`, `instrumented`, `measured` or `out-of-scope`).

Grades are FIRST's evidence grades as adapted in `EXPERIMENTS.md` (E0 to E5). No leak has a measured size yet, so every row is E0; a grade moves only through a registered read in `EXPERIMENTS.md`.

## 4. Opportunity register (`docs/meta/opportunities.json`)

Each row: `id`, `leaks` (leakage row ids), `experiment` (an `EXPERIMENTS.md` id, or null), `finding`, `hypothesis`, `alternative` (another explanation for the same finding), `intervention`, `control` (what the change is compared against), `negative` (what it could break), `status` (`open`, `registered`, `running`, `blocked`, `kept`, `removed`, `disproven`) and `grade` (E0 to E5).

A row that becomes an experiment is registered in `EXPERIMENTS.md` before it ships, and that register's rules decide it; this file only records the idea and points there. v0 holds nine rows: four from M11 to M14 (page and card views, the what-next card, Quad Pulse, offers) and five from the leakage register (spectators at zero charges, sponsor slot fill, checkout drop-off, shares per view, reading cherry before M15).

## 5. What the check enforces

`scripts/check-meta.mjs` fails when:

- a page file (`page.tsx`, `.ts`, `.jsx`, `.js` or `.mdx`) under `apps/web/src/app` is in no `kind: "page"` surface and not exempt, or an exported `*Card` component under `apps/web/src` (as a function, async or default function, or const) is in no surface and not exempt;
- a page file is listed under another kind, or a `kind: "page"` surface's file is not a page file or does not serve its `route`;
- a surface or exemption names a `component` its file does not declare, or an exemption has no reason;
- a surface names no event or an unknown event, or has no proof of its own (above);
- an event's `emit` or `per` snippet, or a surface's `evidence` snippet, is not in live shipped code: the file must be under `apps/` or `packages/` and not a test, and the snippet must sit outside comments, outside a string literal, and not behind a literal `false &&`, `null &&` or `if (false)`;
- one of the 18 sources is missing, renamed or listed twice, or a leakage row has an empty field, a grade outside E0 to E5, an unknown status, a repo path in its evidence that does not exist or carries a line number, or a `cites` snippet not in its file;
- an opportunity row's finding, hypothesis, alternative, intervention, control or negative effects is empty, under 12 characters, contains a stand-in anywhere ("TBD", "n/a", "not applicable", "to be determined", "todo"), or opens by saying there is none ("none", "unknown", "no control yet"), or its status or grade is not on the list, or it points at a leakage row that does not exist.

The check proves the recording code is present and live in the source, not that every path reaches it; a call kept but skipped for a subtler reason passes. The tests below hold the runtime side.

Tests: `scripts/check-meta.test.mjs` (a good manifest passes; a surface with no event, a surface with no proof of its own, a page listed as another kind, a removed emitter, an emitter kept only in a string, a doc, a test or behind `false &&`, a page or card not listed in any export form, an exemption for a component that is gone, a missing source, a line-number citation, a missing or placeholder control or alternative each fail), `apps/api/src/platform/surfaces.test.ts` (each path maps to one page; only listed ids are keys), `apps/api/src/__tests__/platform-growth.integration.test.ts` ("a view": counted per surface and campus, nobody stored, load-test accounts and unknown surfaces add nothing).

## 6. Adding to it

- **A new page or card:** add its id to `PAGE_SURFACES` or `CARD_SURFACES` in `@quad/core` `surfaces.ts` (a card also mounts `<SurfaceView id="..." />`), and a surface to `surfaces.json`. CI says what is missing.
- **A new kind of event:** add it to `events` with the snippets that emit it, following `ANALYTICS.md` (fixed keys, no person, load-test accounts left out) and `PRIVACY.md`.
- **A new idea:** add an opportunity row. If it has no control or no other explanation yet, it is not ready to be written down.

## Document Control

- **Path:** `docs/META.md` · **Purpose:** the Cherry Meta registers and their check. **Decision:** ADR-0024. **Dependencies:** `ANALYTICS.md`, `EXPERIMENTS.md`, `PRIVACY.md`.
