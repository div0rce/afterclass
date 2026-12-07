# ADR-0020: Money Gates (monetization stage gates as code)

- **Status:** **Accepted** · **Date:** 2026-12 · **Deciders:** Product owner · **Linked docs:** ADR-0013, ADR-0014, ADR-0015, `PAYMENTS.md`, `SPONSORS.md`, `ECONOMY.md` §10, `API.md`

## 1. Context

Afterclass has four surfaces that take money or sell for it: Afterclass+ checkout, the store (starter pack, season pass, limited drops), the Workshop market, and sponsor placements. Each had only its own technical switch (Stripe configured, a price set, `market.open`). Nothing recorded *why* a surface was allowed to be on, or who decided. The owner's plan (M6) asks that every money surface turn on only against recorded evidence, such as an active-user count or a graded experiment, and that the decision be auditable. Ads do not exist yet, and the first one must not be able to skip that step. (This ADR takes 0020 because 0019 may be claimed by a PR in flight.)

## 2. Decision

1. **One table, `money_gates`, one row per surface**: `plus`, `store`, `market`, `sponsors`, and `ads` (reserved; no ad surface exists). A surface is open only while its row's state is `approved`. With no row, or a `proposed` or `revoked` row, it is closed.
2. **Evidence is required, and the database enforces it.** A row carries one kind of evidence: `active-users` (a whole number above zero and where it came from), `experiment` (an experiment id and its grade), or `pre-gate launch` (written only by the M6 migration; see 5). CHECK constraints refuse a row without its evidence fields, an approved row without an approver and time, and a revoked row without who and when.
3. **Two people, as for sponsor placements.** One admin proposes (evidence plus a reason); a different admin approves the proposal they read (the approval names its `proposedAt`, so a newer proposal made meanwhile is refused, not approved unseen). A CHECK refuses an approver equal to the proposer. Any admin can revoke, with a reason, at once. An open surface must be revoked before new evidence is recorded, so a proposal never closes a surface by accident.
4. **Every change is on the staff record.** `money_gate.propose`, `money_gate.approve` and `money_gate.revoke` are written to `staff_actions` in the same transaction as the change, platform-wide (no tenant), with the evidence and reason. The desk shows the latest 50. The row is only the current decision; the record is the history.
5. **The deploy changes nothing in production.** The migration seeds `approved` rows for `plus`, `store`, `market` and `sponsors` with evidence `pre-gate launch` and reason `live before M6`. A gate is an AND with each surface's existing switch, so a seeded row never opens what that switch keeps closed. `ads` is not seeded. The owner, or any admin, can revoke a seeded gate and reopen it later with real evidence.
6. **What a closed gate does, per surface:**
   - **Afterclass+**: `POST /plus/checkout` answers `503` ("not open"); `GET /plus` reports `open: false` with no price, so the page shows no Subscribe button. Existing subscribers keep their perks, their Manage subscription portal, and renewals.
   - **Store**: `POST /store/checkout` answers `503`; `GET /store` shows no price for the starter pack, the season pass or any drop, so no Buy button shows. The free track, claims of tiers already bought, and things already owned are unchanged.
   - **Market**: every player market route answers `404` ("The market is not open"), as when `market.open` is 0; the page says the market is not open. Listings stay as they are and return when it reopens. Staff market routes stay, so staff can clear things up.
   - **Sponsors**: slots show house lines only, and a sponsor placement's click link answers `404`, as a draft's does. Staff can still write and approve placements; none serves until the gate opens.
   - **Ads**: reserved. The first ad surface must check this gate (and `seesAds`) before it shows anything.
7. **Never gated:** Stripe's webhook (`/plus/webhook`), refunds and disputes, the timed sweep that settles held purchases and cancels banned players' billing, the subscription portal, and entitlements already paid for. A gate stops new sales, never a refund or a record.
8. **Admins only** (`admin` or `operator`) reach the gate routes and the desk room. Gates are platform-wide, like Stripe itself.

## 3. Consequences

+ Every money surface has a named, evidenced, second-person decision behind it, and a record of each change.
+ The first ad surface cannot ship without a real approval.
+ Revoking is one click with a reason and takes effect on the next request; no deploy.
− One more primary-key read per money request.
− A campus admin can propose, approve (another's) or revoke a platform-wide gate. Revisit if that is too broad (6).
− `pre-gate launch` rows rest on no evidence beyond "it was already live"; the owner should replace them with real evidence in time.

## 4. Alternatives Considered

- **Environment flags:** rejected; they record no evidence or approver and need a deploy to change.
- **Two-person rule off:** rejected; the sponsor pipeline already sets that bar for anything that earns money.
- **A history table besides `staff_actions`:** rejected; the staff record is append-only already and is where every other staff decision lives.
- **Seeding nothing (all closed on deploy):** rejected; it would switch off live surfaces on deploy, changing production behaviour.

## 5. Affected Docs / Contracts

`PAYMENTS.md` §12, `SPONSORS.md` §7, `ECONOMY.md` §10, `API.md` (money gates; the closed-gate answers of plus, store, market and slots). New table `money_gates` (migration `20261223164200_money_gates`, additive). New contracts in `@quad/core` (`MONEY_SURFACES`, `StaffMoneyGatesResponse`). No WebSocket or event contract changes.

## 6. When to Revisit

- The owner wants only the operator, not campus admins, to change gates: change the role check in `apps/api/src/platform/money-gates.ts`.
- Evidence should be checked against the database (for example the active-user count read from the growth counters rather than typed): add that when the M3 activity metrics land.
- The first ad surface is built: wire it to the `ads` gate.

## Document Control

- **Path:** `docs/adr/0020-money-gates.md` · **Acceptance:** ☑ table with evidence ☑ two-person approval ☑ staff record ☑ per-surface 404/503 ☑ webhooks and perks never gated ☑ migration keeps production as it was.
