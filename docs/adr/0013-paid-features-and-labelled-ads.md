# ADR-0013: Paid Features, Sponsorship and Labelled Ads

- **Status:** **Accepted** · **Date:** 2026-12 · **Deciders:** Product owner · **Linked docs:** `docs/NON_GOALS.md`, `docs/PRINCIPLES.md`, `docs/PRODUCT.md`, `docs/ECONOMY.md`, `docs/ROADMAP.md`, ADR-0011, ADR-0012, ADR-0015

## 1. Context

Afterclass runs a new campus game every week on one home host. It has no income. The product owner decided on 2026-12-06 that the platform will make money from subscriptions, cosmetic purchases, sponsorship and ads, without selling game power.

Today the rules forbid all of it. `NG-PAYMENTS` excludes payments, subscriptions, stores and "remove ads for $". ADR-0011 §2 items 3 and 4 say tickets cannot be bought and that real-money payments stay excluded. `PRIN-NO-PAY-TO-WIN` forbids premium tiers, and `P-NONGOAL-3` says "no payments of any kind". `NON_GOALS.md` requires a product-owner decision recorded as an ADR before any non-goal changes. This is that record for money.

## 2. Decision

**Afterclass may take money for things that do not change how a game is played. Nothing bought changes game power.**

1. **Afterclass+ subscription.** A recurring paid membership. It may include no ads, cosmetic perks and a monthly ticket grant. Auto-renew may be on by default, under the cancellation rules of ADR-0015.
2. **Cosmetic purchases.** Cosmetics (the item kinds of ADR-0011 §2 item 4) may be sold for money as well as for tickets.
3. **Starter pack and season pass.** A one-time starter pack and a season (battle) pass across games may be sold. Their contents are cosmetics and tickets. A discount shown on either is against a real prior or component price (ADR-0015).
4. **Streak freezes.** A freeze that protects a streak count may be earned, bought with tickets or sold for money. It is the one non-cosmetic item tickets or money may buy, and it changes no cooldown, charge, placement or other rule of play (ADR-0015 rule 8).
5. **Labelled sponsorship.** A sponsor may present an event, a drop or a placement ("Presented by …"). It is always labelled as sponsored. Alcohol and gambling sponsors are not accepted.
6. **Labelled ads.** Two formats only: rewarded ads (a player chooses to watch one and earns tickets) and interstitials between rounds. Every ad is labelled as an ad. Subscribers see none. An ad never appears inside a round, never grants a charge, a power-up or any other game power, and never looks like game content.
7. **No purchased power.** `NG-PURCHASE-POWER`, `NG-UNEQUAL-POWER`, `PRIN-NO-PAY-TO-WIN` and `P-COOL-6` hold in full. No subscription, purchase, ad view or sponsorship may alter a cooldown, a charge, a power-up, placement priority, an event benefit, a ranking or any other game's rules of play. Game code still does not read entitlements, inventory or balances when deciding an outcome (ADR-0011 §2 item 5).
8. **Random rewards are never sold for money.** A reward with a random outcome (a crate, a mystery drop, a spin) can be opened only with earned tickets. Tickets that came with a paid product (the Afterclass+ grant, a starter pack, a pass) are recorded as bought and cannot open one. No money buys a chance.
9. **Tickets are not sold on their own.** A paid product may include tickets. A standalone ticket pack is not part of this decision and needs its own ADR.
10. **Paid features are 18+.** Checkout asks the buyer to attest they are 18 or older and records the attestation. Nothing that is free today becomes paid-only for a younger player.
11. **Policies change with the feature.** `docs/TERMS.md`, `docs/PRIVACY.md` and the `/terms` and `/privacy` pages are not changed by this ADR. Each changes in the same PR as the paid feature, ad format or sponsor slot that needs it, so the policy describes what actually ships. Until then the published Terms ("Afterclass takes no money at all") remain true and binding.

### What stays excluded

- `NG-CRYPTO` and `NG-NFT` are unchanged: no tokens, coins, wallets, minting or on-chain ownership, and no ticket is redeemable for money.
- Paid event entry, cash prizes, withdrawals and real-money wagering stay excluded (ADR-0011 §2 item 7 unchanged).
- Tips, donations to a player and any paid placement, region or name on a game board stay excluded.

## 3. Consequences

+ The platform can fund itself without giving paying players an edge.
+ Every paid surface is reviewed against one written standard (ADR-0015).
− Payments go through **Stripe Managed Payments**, which is the merchant of record: it collects and files sales tax and VAT and handles fraud and disputes, for 3.5% on top of Stripe's processing fee. The owner activated the account on 2026-12-06 as a sole proprietor with a payout bank linked. Managed Payments works only with Stripe Checkout and Payment Links, so every purchase goes through hosted Checkout.
− Money adds refunds, chargebacks, tax and consumer-protection duties (auto-renewal law in particular). A legal read before the first real charge is recommended.
− The ledger must tell bought tickets from earned ones, so random rewards can refuse bought ones.

## 4. Alternatives Considered

- **Keep `NG-PAYMENTS` as written.** Rejected by the owner: the platform needs income.
- **Sell power (boosts, extra charges, skips).** Rejected: violates `PRIN-FAIRNESS` and `NG-PURCHASE-POWER`.
- **Paid loot boxes.** Rejected: random rewards stay earned-ticket only (ADR-0015 "Out").
- **Ads without labels, or native ads styled as game content.** Rejected: disguised ads are out (ADR-0015).

## 5. Affected Docs / Contracts

`NON_GOALS.md` (`NG-PAYMENTS` amended; `NG-PURCHASE-POWER`, `NG-UNEQUAL-POWER`, `NG-CRYPTO`, `NG-NFT` confirmed unchanged), `PRINCIPLES.md` (`PRIN-NO-PAY-TO-WIN`), `PRODUCT.md` (`P-NONGOAL-3`, `P-NONGOAL-7`), ADR-0011 (§2 items 3 and 4, money clauses), `ECONOMY.md` §1, `ROADMAP.md`. Not changed here: `TERMS.md`, `PRIVACY.md`, `/terms`, `/privacy` (see item 11).

## 6. Migration / Rollout Notes

No code changes. Each paid feature ships as its own PR behind a server-side flag, with its Terms and Privacy changes, its tests and the ADR-0015 checks. The existing test that expects `404` for payment routes stays until the checkout PR replaces it.

## 7. Follow-Up Actions

Payments provider: Stripe Managed Payments (chosen 2026-12-06; Lemon Squeezy had closed new signups, and Paddle costs more on small sales). Still open: the owner chooses an ad network. A ledger kind or flag for bought tickets lands with the first paid product. An optional legal review of the money terms before the first real charge.

## Document Control
- **Path:** `docs/adr/0013-paid-features-and-labelled-ads.md` · **Acceptance:** ☑ owner decision recorded ☑ no purchased power restated ☑ random rewards earned-only ☑ 18+ at checkout ☑ crypto and NFTs unchanged ☑ policies deferred to the feature PRs ☑ alternatives listed.
