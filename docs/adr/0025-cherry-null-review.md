# ADR-0025: Cherry Null, a Recurring Review that Removes or Justifies Every Live Feature

- **Status:** **Accepted** · **Date:** 2026-12 · **Deciders:** Product owner (milestone M15) · **Linked docs:** ADR-0015, ADR-0020, ADR-0022, ADR-0023, ADR-0024, `META.md` §7, `EXPERIMENTS.md`, `UCOMPUTE.md` §4

## 1. Context

M14 made it hard to ship something nobody can measure. Nothing yet makes it hard to keep something nobody uses. The plan's Cherry Null step (afterclass-ops `plan/vision-gap.md` item 12, `plan/process.md` step 12) asks that every opportunity be decided as build, test, defer, reuse, remove or do nothing, and that we look for features whose removal helps. Before this ADR, the only removal on record was an owner call. M15 states the test: each review produces at least one removal, or a written "keep, because" with evidence for every item, and any integration that has not beaten its baseline within two read dates is removed.

## 2. Decision

1. **A review is a dated file, checked in CI.** `docs/meta/null/YYYY-MM-DD.json`, one per review, kept as history. `scripts/check-null.mjs` (`pnpm check:null`, the "Cherry Null review" CI step) checks the latest one against the code, on the real date. There is no database table and no staff page, as in ADR-0024.
2. **The inventory is found, not written.** The live sources are every surface in the M14 manifest, every route module registered in `app.ts`, every env var any app reads, every app under `apps/`, every Next metadata route (link previews and icons, which have no page), every portfolio repo named in code, and every switchable Quad rule. Each must be covered by an item, and an item covering something no longer live fails as stale. A new route, env var, surface or ported repo cannot reach `main` without a decision.
3. **Every item is decided, with evidence that resolves.** The decision is one of the six. A keep (any decision but `remove`) needs a real "because", under the same placeholder test as ADR-0024's opportunity rows. Every item needs evidence that exists, and at least one pointer that says what it shows: a snippet in a repo file, or an `EXPERIMENTS.md` id. A bare file name, an empty snippet or a path outside the repo does not count. A `remove` either is done in that review (its sources must be gone) or is `pending` with a written plan, for removals that need owner sign-off, such as money surfaces.
4. **The null rule is code, and the register, not the item, decides who it binds.** An integration lists its experiments and its baseline; any item lists every experiment its evidence cites, and an item covering a portfolio repo is an integration. Read dates come from `EXPERIMENTS.md`: written dates, plus offsets from the item's recorded deploy date, which must fall between the experiment's registration and the review date. When two have passed without the Status cell being `met` (the whole cell, a bracketed note allowed), the item must be `remove` or CI fails. The rule binds every integration and every feature whose experiment has a threshold, so P-01's removal rule holds for Quad Pulse, a feature; baselines with "No threshold" (G-01, I-01) have nothing to beat. When an item's reads are relative to a deploy date nobody recorded, CI fails once the earliest possible first read (registration plus the first offset) has come, so a missing deploy date cannot hold the rule off.
5. **Recurring by CI.** A review is due within 7 days after any experiment read date and at least every 31 days. CI fails otherwise, and a weekly scheduled run (`.github/workflows/cherry-null.yml`) fails on `main` too, so the cadence cannot quietly lapse in a repo with no pushes.
6. **The first review (2026-12-13) removes UCompute catalog embeddings.** They were stored by a staff route and read by nothing but their own tests. The route, the client method, the similarity code, the repository and `UCOMPUTE_EMBED_MODEL` are gone. The table stays so no migration ships with it. The other 40 items are kept with reasons, among them two findings: streaks shipped without G-05's registered holdout, and texts run a holdout that no experiment reads. Both are marked `test`.

## 3. Consequences

+ Nothing new stays live by default. It enters the review in the PR that adds it, and leaves when two reads say it did not work.
+ The owner's M12 and M13 rules (Pulse and the bandit removed if not met) are enforced by CI, not by memory.
− CI depends on the date: `main` turns red when a review falls due. That is intended, and the fix is a review, not a code change.
− The check proves the review names everything and its evidence exists. It does not prove a reason is right; PR review does that.
− Sources are found by regex over source text, like ADR-0024's snippets. A route registered another way, or an env var read through a helper, is missed until a source is added.
− Integrations with no experiment (Stripe, Resend, the status page, the UCompute pre-screen) state a baseline in words. The two-read rule cannot bite them until an experiment is registered.

## 4. Alternatives Considered

- **One review per surface (62 items):** rejected. Many surfaces are one feature (seven for schools), and the decision is about the feature. Items cover surfaces, so none is missed.
- **One growing file with every review inside:** rejected. A file per date makes the history and the latest review obvious, and keeps diffs small.
- **Removing every integration that has no experiment:** rejected. Stripe and Resend are dependencies of sign-in and paid surfaces, not levers. Their removal would be a product decision, not a null-policy one.
- **Dropping the embeddings table in the same PR:** deferred. A migration is a stop condition (`ENGINEERING_CONTEXT.md`), and an unused table costs nothing meanwhile.

## 5. Affected Docs / Contracts

New `scripts/check-null.mjs`, `scripts/check-null.test.mjs`, `docs/meta/null/2026-12-13.json`, CI step, `.github/workflows/cherry-null.yml` (weekly), `pnpm check:null`. Removed: `POST /api/v1/staff/ucompute/embeddings`, `UCompute.embed`, `readVectors`, `cosine`, `nearest`, `@quad/db` `embeddings`, `UCOMPUTE_EMBED_MODEL`. Docs: `META.md` §7, `EXPERIMENTS.md` (status after a read), `UCOMPUTE.md`, `API.md`, `OPERATIONS.md` §9d, `deploy/host/README.md`, `docs/README.md`.

## 6. When to Revisit

- An integration gets its first registered read (texts' holdout, the UCompute pre-screen): give it an experiment id.
- A source kind is missed in practice: add it to `sources()`.
- The `embeddings` table: drop it in the next PR that ships a migration, unless a reader has come back by then.

## Document Control

- **Path:** `docs/adr/0025-cherry-null-review.md` · **Acceptance:** ☑ review decides one of six for every live feature and integration ☑ keep-because with resolvable evidence enforced ☑ at least one removal or a keep for every item ☑ two-read-dates rule enforced on a fixed clock in tests and the real date in CI ☑ recurring cadence enforced ☑ first review done, one removal shipped.
