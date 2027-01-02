# ADR-0023: Offers on the What-Next Card, Bandit against Fixed Rotation

- **Status:** **Accepted** · **Date:** 2026-12 · **Deciders:** Product owner (milestone M13, ledger #24) · **Linked docs:** ADR-0013, ADR-0015, ADR-0020, ADR-0021, ADR-0022, `EXPERIMENTS.md` (O-01), `PRIVACY.md`, `API.md`, `ANALYTICS.md` §13, `GAMEPLAY.md` §14

## 1. Context

The homepage "what next" card (ADR-0021) can already show one offer, a live sponsor line. M13 asks for personalized offers on the same loop: an AdaptiveMobs bandit chooses among the offers, against fixed rotation, in a pre-registered randomized experiment. The bandit is kept only if it beats rotation on the registered metric with no drop in day 7 retention; otherwise rotation stays. Two constraints shape it. Offers may only be things that already exist and may sell now (ADR-0013, ADR-0015, the money gates of ADR-0020). And whether profiling or targeting 17-year-olds is lawful under New Jersey's minor-privacy rules is an open attorney question (ledger M24), so the safe default applies until it is settled.

## 2. Decision

1. **Three offers, all existing, each behind its gate.** `sponsor_offer` (a live sponsor line, unchanged from ADR-0021, `sponsors` gate), `plus_offer` (Afterclass+: the `plus` gate is open, its price reads from Stripe through the same `plusPrice` `/plus` uses to show itself open, and the player is not a member and has no subscription still billing) and `store_offer` (the store: the `store` gate is open and `storeOnSale` finds something on the player's own `/store` view, read by the same `storeView` the route answers with: a starter or pass price, or a drop with stock left that they do not own, or their own held checkout). The card never says a page is open that would say it is not. A closed gate makes its offer ineligible. The plus and store cards say only that the page is open, that it is for players 18 or older and that everything free stays free, and link to `/plus` or `/store`, which show the price and ask for 18+ themselves. No new price, product or Stripe object; no price, count, deadline or guilt on the card (ADR-0015). Subscribers' sponsor lines now follow `showsSponsorLines` with the real entitlement.
2. **Offers stay below play.** Every offer keeps ADR-0021's fixed score (1). The offer policy picks one eligible offer; only that one competes, so territory (3) and play Quad (2) always win over it, and NO_ACTION is still always a candidate and always eligible. A decision that shows an offer stores its policy as `baseline-1+<offer policy>`: `o01-bandit`, `o01-rotation` or `rotation`.
3. **Fixed rotation** (`rotate`, `packages/core/src/platform/offers.ts`): the eligible offers in a fixed order (sponsor, Afterclass+, store), one per campus day, offset per player by a hash so not everyone sees the same offer on the same day. It reads nothing about what anyone followed.
4. **Players under 18 or of unknown age get rotation only.** *(Amended by ADR-0044: a player who said they are under 18 is offered neither Afterclass+ nor the store, only a labelled sponsor line.)* *(Amended by ADR-0059: Afterclass is now for people 18 or older, and going past that line is not a confirmation here. It enrolls nobody.)* The only age signal Afterclass holds is `User.adultAttestedAt`, set when a player confirms 18+ at an Afterclass+ or store checkout. A player without it is not enrolled: rotation, never the bandit, no exposure, and their outcomes are never read by the bandit (its counts come only from decisions stored under `o01-bandit`, which only enrolled players get). This holds until an attorney determination on profiling minors is recorded and this ADR is amended.
5. **The bandit, ported from AdaptiveMobs.** `banditPick` is AdaptiveMobs' `ContextualBandit.choose` (div0rce `adaptive-mobs`, `src/main/java/dev/adaptivemobs/learning/ContextualBandit.java`), ported to TypeScript, not taken as a dependency (the source is a Java game plugin). Kept: only legal actions are passed in; actions are sorted, so ties and the random pick do not depend on input order; with probability 0.1 a uniformly random action, otherwise the highest mean reward, an unseen action counting as 0, first in sorted order on a tie. The reward is 1 for a decision followed within 24 hours and 0 for one closed without that, so the running mean is acted over closed. Dropped: the per-individual knowledge scope (no per-player model: one shared mean per offer per campus), the bounded in-memory table (the counts are read from stored decisions, which are deleted after 90 days, so the bandit forgets on the same clock) and the utility prior. Randomness is a seeded mulberry32 generator; the API seeds it with a hash of the player and the instant, so the core stays pure and a test clock repeats a pick exactly.
6. **The bandit learns only from real players' attributed outcomes.** `decisions.offerStats` counts, per offer, closed player-days (one player on one UTC day, followed if any of that day's decisions was) at the player's campus whose policy is `baseline-1+o01-bandit`, leaving out load-test accounts and open decisions. Every homepage load is a decision, so counting decisions would let one player reloading and tapping steer the shared campus mean; O-01's read uses the same unit. The read goes through an index on `(tenant_id, policy)`, so an enrolled homepage load does not scan every campus's decisions. Rotation's decisions, unenrolled players and other campuses teach it nothing.
7. **The experiment (O-01).** Enrolled players are split by FNV-1a of `offers-1:<user id>`: half bandit, half fixed rotation (the control). No one chooses an arm and it never changes. Each offer card shown to an enrolled player stores an exposure in `experiment_exposures` in their arm. The registered metric, guardrail, threshold, minimum sample and read date are in `EXPERIMENTS.md` O-01, with the rule: the bandit is kept only if it beats rotation on the metric with no drop in day 7 return; otherwise rotation stays. The staff Growth report reads both arms ("Offers: bandit against rotation (O-01)").
8. **Data is minimal and short-lived.** Nothing new is stored about a player beyond ADR-0021's decision (now possibly an offer, with the policy that picked it) and, for enrolled players, an exposure (experiment, campus, player, arm, when). `zero_charges` is false on O-01 exposures and not read. Both are deleted 90 days after they were written and with the account. `adultAttestedAt` is an existing field, newly read here; `PRIVACY.md` and `/privacy` say so.

## 3. Consequences

+ Offers ride the same contract: every offer shown has a decision id, a terminal outcome and a recorded reason.
+ A closed gate turns its offer off at once; a minor or a player of unknown age is never profiled.
+ The bandit has to earn its place against a fixed control, with retention as a guardrail.
− Only players who attested 18+ at checkout are enrolled, so O-01 may take a long time to reach its sample; the read date allows one underpowered re-read, then rotation stays.
− "Followed" is a click on the card's link, not a purchase; O-01 measures interest, not revenue.
− One more read per homepage view for an enrolled bandit-arm player (the offer counts), plus the entitlement reads.

## 4. Alternatives Considered

- **Thompson sampling or UCB:** not now; M13 names AdaptiveMobs, whose bandit is epsilon-greedy, and with three arms the difference is small. Revisit if O-01 is met and the bandit stays.
- **A per-player model (AdaptiveMobs' individual scope):** rejected; it is the profiling the open minors question is about, and three offers do not need it.
- **Enroll players of unknown age:** rejected; the owner's default is safety until the attorney answers.
- **New offers (discounts, bundles, a trial):** rejected; M13 allows only what already exists and sells, and ADR-0015 holds prices true.
- **A table of bandit state:** rejected; the stored decisions already hold every reward, and reading them keeps one source and one deletion clock.

## 5. Affected Docs / Contracts

`@quad/core`: new `platform/offers.ts` (`OFFER_ACTIONS`, `OfferPolicy`, `OfferArmStat`, `OfferArmRead`, `offerArm`, `enrolledArm`, `rotate`, `rotationTurn`, `banditPick`, `chooseOffer`, `seeded`, `OFFERS_EXPERIMENT`); `NEXT_ACTIONS` adds `plus_offer` and `store_offer`; `DecisionContext` adds optional `plus`, `store`, `offers`; `NextCard` adds `{kind: 'plus_offer'}` and `{kind: 'store_offer'}`; `fnv1a` exported; `StaffGrowthResponse.offers`. `@quad/db`: `decisions.offerStats`, `experiments.offerRead`. Migration `20261227090000_offers` widens two CHECKs (decision actions, exposure arms) and adds the index `decisions(tenant_id, policy)`; additive. `plusPrice` (`apps/api/src/platform/plus.ts`) and `storeView`/`storeOnSale` (`store.ts`) are shared by the routes and the card. `API.md`, `ANALYTICS.md` §13, `EXPERIMENTS.md` O-01, `PRIVACY.md` and `/privacy`, invariants in `GAMEPLAY.md` §14. No WebSocket or event contract changes.

## 6. When to Revisit

- O-01's read date: keep the bandit or remove it (rotation stays), written in `EXPERIMENTS.md`.
- An attorney determination on profiling minors is recorded: amend §2.4.
- A new money surface (ads) opens: it becomes an offer only through its own gate and `seesAds`.

## Document Control

- **Path:** `docs/adr/0023-offers-bandit-vs-rotation.md` · **Acceptance:** ☑ offers are existing things behind their gates ☑ NO_ACTION always present ☑ offers never outrank play ☑ bandit ported with attribution, deterministic from a seed ☑ under 18 or unknown age: rotation only ☑ learns from real players' attributed outcomes only ☑ pre-registered experiment with a D7 guardrail ☑ additive migration ☑ privacy and retention.
