# ADR-0027: RPS Prediction Points Have No Value

- **Status:** **Accepted** · **Date:** 2026-12 · **Deciders:** Product owner · **Linked docs:** `RPS.md` §6–§7, `PRIVACY.md` §1, `EVENTS.md` §1

## 1. Context

RPS lets players predict who wins a match. A prediction game becomes gambling the moment its points can be bought, sold, transferred or exchanged for something of value. It also becomes gambling if they can be earned with something that was bought. The rule has to hold for every future change, not just this one. So it needs a structural guarantee, not a reviewer's memory.

## 2. Decision

1. **Points are a count, not a balance.** A prediction row holds a pick and whether it came true. A player's points are the number of right calls. There is no balance column, no points table and no ledger kind for RPS.
2. **No path in or out.** No route, service or repository function may:
   - move a prediction or its points between accounts;
   - credit points from a payment, a purchase or a ticket spend;
   - turn points into tickets, money, items, entries or anything else.

   Predictions are free and limited to one per match.
3. **RPS pays nothing.** Playing RPS earns no tickets. Any reward for RPS would need a new ADR.
4. **The rule is a test.** `apps/api/src/platform/rps-points.test.ts` reads the shipped source, the Prisma schema and the migrations, and fails if any of these appears:
   - a forbidden route;
   - a new column on predictions;
   - a model that refers to predictions;
   - a write other than inserting your own pick or settling it;
   - code that touches both predictions and value (ledger, economy, items, payments);
   - an RPS pay entry or ledger kind.
5. **The test is mutation-checked.** The test plants 11 forbidden paths in copies of the source, and every one must make the check fail. These include a transfer route, a points store route, a redemption into tickets, a balance column and an RPS ticket payout. A gift route that grants tickets was also planted on disk by hand. The test failed with three findings, and passed again once the route was reverted.
6. **Accuracy is private.** Accuracy history shows on the owner's profile only.

## 3. Consequences

+ Predictions can never become a wager or a currency without deleting a test and writing a new ADR.
+ There is nothing to reconcile: points are derived from the predictions themselves.
− A future feature that wants prediction rewards (a badge, say) has to come through a new ADR. It must give nothing transferable or purchasable.
− The structural test matches source text. A path written to dodge its patterns could slip past it. Code review and this ADR are the backstop.
