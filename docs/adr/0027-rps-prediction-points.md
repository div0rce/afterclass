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
3. **RPS has no reward of its own.** There is no RPS pay per play, no RPS invite reward, no RPS or prediction achievement and no RPS ledger kind. Any of these would need a new ADR. A finished match is a play like any other game's, so the platform-wide rules for playing apply to it as they do to every game: the daily streak, an invite qualifying on the invited player's first play, and achievements such as "Double major" (play two different games). Those pay for playing, never for predicting: predictors are not players of the match, and a prediction is never a play.
4. **The rule is a test.** `apps/api/src/platform/rps-points.test.ts` reads the shipped source, the Prisma schema and the migrations, and fails if any of these appears:
   - a forbidden route;
   - a new column on predictions;
   - a model that refers to predictions;
   - a write other than inserting your own pick or settling it;
   - code that touches both predictions and value (ledger, economy, items, payments), in one file or through an exported API function that reads predictions and is called from a file that touches value;
   - an RPS pay entry, invite reward, achievement or ledger kind, or a prediction achievement.
5. **The test is mutation-checked.** The test plants 15 forbidden paths in copies of the source, and every one must make the check fail. These include a transfer route, a points store route, a redemption into tickets, a balance column, an RPS ticket payout, an RPS invite reward, a prediction achievement, and a prediction reader in one file called from payment code in another. A gift route that grants tickets was also planted on disk by hand. The test failed with three findings, and passed again once the route was reverted.
6. **Accuracy is private.** Accuracy history shows on the owner's profile only.

## 3. Consequences

+ Predictions can never become a wager or a currency without deleting a test and writing a new ADR.
+ There is nothing to reconcile: points are derived from the predictions themselves.
− A future feature that wants prediction rewards (a badge, say) has to come through a new ADR. It must give nothing transferable or purchasable.
− The structural test matches source text. It follows exported API functions across files, but a path written to dodge its patterns (a reader hidden in the repository layer, or reached through a renamed alias) could slip past it. Code review and this ADR are the backstop.
