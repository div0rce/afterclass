# ADR-0021: The Decision Contract (one loop: observe, decide, present, attribute)

- **Status:** **Accepted** · **Date:** 2026-12 · **Deciders:** Product owner · **Linked docs:** ADR-0015, ADR-0020, `EXPERIMENTS.md` (I-01), `PRIVACY.md`, `API.md`, `ANALYTICS.md` §13, `GAMEPLAY.md` §14

## 1. Context

Afterclass will recommend things to players: what to play, what changed, an offer. Without one contract every surface would choose in its own way, nothing would record what was recommended or why, and nobody could tell whether a recommendation helped. The owner's plan asks for one decision contract and a first complete loop on it, on the homepage, with a deterministic baseline that later policies are measured against. The shape follows a known engine pattern (observe, evaluate, recommend, reward); no outside data or model is used.

## 2. Decision

1. **Five steps, one call shape.** `observe(request)` reads the facts into a `DecisionContext` (the only I/O before the choice, in `apps/api/src/platform/next.ts`). `generateCandidates(context)` lists every action the surface could recommend, each `eligible` or not with a reason. `evaluate(context, candidates)` picks one. `present(decision)` stores the decision and delivers it with its id. `attributeOutcome(decision.id, outcome)` closes it. The page asks once per player per visit and drops an answer when the player signs out or changes. The types and the policy are pure, in `@quad/core` (`platform/decisions.ts`): no I/O, clock or randomness.
2. **NO_ACTION is always a candidate and always eligible.** `evaluate` adds it if a policy left it out and never treats it as ineligible, so when every other candidate is ineligible the choice is NO_ACTION. NO_ACTION renders as nothing: no card, no placeholder, no prompt.
3. **The baseline policy is deterministic.** Each action has a fixed score: territory (3), play Quad (2), sponsor offer (1), NO_ACTION (0). The eligible candidate with the highest score wins; a tie goes to the earlier action in `NEXT_ACTIONS`. The same context always gives the same candidates and choice. The policy's name (`baseline-1`) is stored on each decision.
4. **Eligibility respects every existing gate.** Territory: Quad is playable and another real player painted over at least one cell the player held when they last looked (their own last placement, or the last territory card they were shown, whichever is later). "Held" is read from the surviving placement history: a cell someone else had already taken does not count, a placement a moderator rolled back is nobody's, and a rollback is never someone painting over you. Play Quad: Quad is playable (live, ended or early access, and offered at the player's campus, the same rule as the landing page) and they have not placed a pixel this campus day (the campus clock, so "today" means what the player reads). Both Quad cards need the page to have a Quad link: the page says so in the request (`{ quad: false }` when it has none), so nothing is stored as delivered that the page cannot show. Sponsor offer: the `sponsors` money gate is open (ADR-0020) and a live, approved sponsor line exists for the game slot at their campus; lines booked together share the card at random, as they share the slot; it is shown labelled "Sponsored" and its link goes through the slot click counter, and its view is counted like any slot view. A page that already shows the game slot's sponsor line says so (`{ slot: true }`), and then no sponsor card is chosen, so one sponsor never shows twice on one page.
5. **Every delivered decision has an id and a terminal outcome.** The decision is stored before it is sent (`decisions` table, NO_ACTION included). Its outcome is `acted` when the player follows the card within 24 hours (a click or a middle click on its link; `POST /api/v1/next/{id}/acted`, one conditional update: only the player's own, at their campus, still open, inside the window, never NO_ACTION), or an explicit `none` written by the timed pass (the listener's events timer) for every decision still open after 24 hours. A CHECK refuses `acted` on NO_ACTION and an outcome without its time.
6. **Data is minimal and short-lived.** A decision holds the player, campus, surface, policy, chosen action, the candidates with their reasons, and the outcome. It is deleted 90 days after delivery, and with the account. Load-test accounts are left out of every count (the staff Growth report's "What next card" panel).

## 3. Consequences

+ One contract every later surface and policy uses; each recommendation is auditable (what was weighed, why, what happened).
+ A baseline with a recorded outcome rate, so a later policy is compared against something real (`EXPERIMENTS.md` I-01).
+ No dark pattern is possible through the card: nothing renders when nothing is worth showing, and a sponsor line is always labelled.
− One stored row per signed-in homepage view; bounded by the 90-day deletion.
− "Acted" means the player followed the card's link; it does not prove the card caused the play (`EXPERIMENTS.md` grades say how far a read goes).

## 4. Alternatives Considered

- **Store only shown cards, not NO_ACTION:** rejected; the rate of NO_ACTION is part of the baseline, and every delivery must carry an id.
- **Attribute a play on Quad as acting, without a click:** deferred; it would add a write to the placement path for a signal the click already gives.
- **A learned or random policy now:** rejected for the first loop; a deterministic baseline comes first so later policies have a fixed comparison.

## 5. Affected Docs / Contracts

New `@quad/core` contracts (`DecisionContext`, `Candidate`, `Decision`, `NO_ACTION`, `NextResponse`, `NextCardStat`); `StaffGrowthResponse.nextCard`. New routes `POST /api/v1/next`, `POST /api/v1/next/{id}/acted` (`API.md`). New table `decisions` (migration `20261225090000_decisions`, additive). `withStatus` moved from the web app to `@quad/config/games` so the API and the landing page read Quad's playability the same way. `PRIVACY.md` and `/privacy`. Invariants in `GAMEPLAY.md` §14. No WebSocket or event contract changes.

## 6. When to Revisit

- A second surface or policy arrives: it adds its actions and its policy name; the contract stays.
- Quad Pulse (the next milestone) replaces the cheap territory query with its own read.
- I-01 is read: decide whether play attribution (a placement inside the window) should count as acting.

## Document Control

- **Path:** `docs/adr/0021-decision-contract.md` · **Acceptance:** ☑ five-step call shape ☑ NO_ACTION always present and renders nothing ☑ deterministic baseline ☑ gates respected ☑ id on every delivery ☑ terminal outcome within the window or by the sweep ☑ additive migration ☑ privacy and retention.
