# ADR-0014: Creator Marketplace for Workshop Cosmetics

- **Status:** **Accepted** · **Date:** 2026-12 · **Deciders:** Product owner · **Linked docs:** `docs/NON_GOALS.md`, `docs/ECONOMY.md`, `docs/WORKSHOP.md`, `docs/PRODUCT.md`, ADR-0011, ADR-0013, ADR-0015

## 1. Context

The Workshop lets players draw cosmetics; staff review them and the shop sells the approved ones for tickets, paying the creator a share (`WORKSHOP.md`, `ECONOMY.md`). Once bought, an item is account-bound: ADR-0011 §2 item 4 forbids trading and resale, `ECONOMY.md` §1 says tickets cannot be transferred between players, and `NG-MARKETPLACE` excludes buying, selling or trading any in-product asset.

The product owner decided on 2026-12-06 to add a creator marketplace, where Workshop cosmetics change hands between players for tickets. `NON_GOALS.md` requires an ADR before `NG-MARKETPLACE` changes. This is that record.

## 2. Decision

**Players may list and buy Workshop cosmetics for tickets through a marketplace that settles in escrow.**

1. **What can be traded.** Workshop (community) cosmetics only. First-party catalog items, earned-only items, prizes and anything on or about a game board (pixels, regions, coordinates, names, colors) cannot be listed. `NG-MARKETPLACE`'s anti-backdoor rules for in-canvas entities hold in full.
2. **Priced in tickets.** Every listing and every sale is in tickets. No listing has a money price.
3. **Escrow settlement.** Listing an item moves it into escrow; a sale moves the buyer's tickets into escrow and settles both sides in one database transaction through the ledger (`applyLedger`), with the same idempotency, locking and no-negative-balance guarantees as a purchase. A cancelled or failed trade returns both sides.
4. **Tickets move between players only here.** The `ECONOMY.md` rule "tickets cannot be transferred between players" is narrowed: tickets move from one player to another only as marketplace escrow settlement. There are no gifts, tips or direct transfers.
5. **Self-trade and alt-account defenses are required** before the marketplace opens: a player cannot buy their own listing; trades between accounts that share signals (device, network, invite chain) are refused or held for review; prices are bounded; listing and buying are rate limited; and staff can freeze, reverse (by new ledger entries) and audit any trade. Each defense has a test.
6. **No cash payouts yet.** Creators keep earning in tickets. Cash payouts wait until the payments provider chosen under ADR-0013 supports payouts and will be decided in their own ADR. Whatever that design is, tickets themselves never convert to money (`NG-CRYPTO`'s "points redeemable for value" rule is unchanged).
7. **No game power.** An item bought on the marketplace is a cosmetic like any other: `NG-PURCHASE-POWER` and `NG-UNEQUAL-POWER` hold.
8. **Policies change with the feature.** `docs/TERMS.md`, `docs/PRIVACY.md` and the `/terms` and `/privacy` pages change in the same PR that opens the marketplace, so the policy describes what actually ships.

### What stays excluded

`NG-NFT` and `NG-CRYPTO` are unchanged: no minting, no wallets, no on-chain ownership or provenance, no cash-out of tickets. Ownership lives only in Afterclass's own database.

## 3. Consequences

+ Creators gain a second way to earn from their work, and collectors can find items after a drop closes.
+ Ticket movement between players stays inside one audited path.
− Markets invite wash trading and alt-account farming; the defenses in item 5 are a launch requirement, not a follow-up.
− The economy's supply and price rules become harder to tune. Rates stay in the reward table.

## 4. Alternatives Considered

- **Keep items account-bound.** Rejected by the owner.
- **Money-priced listings.** Rejected: brings payouts, tax and fraud forward before a provider exists.
- **Free-form player-to-player ticket transfers.** Rejected: an unaudited transfer path is the main tool of farming and real-money black markets.

## 5. Affected Docs / Contracts

`NON_GOALS.md` (`NG-MARKETPLACE` amended), `PRODUCT.md` (`P-NONGOAL-3`), ADR-0011 (§2 items 3 and 4, transfer and trading clauses), `ECONOMY.md` §1, `ROADMAP.md`. `WORKSHOP.md`, `API.md`, `DATABASE.md`, `TERMS.md` and `PRIVACY.md` change in the marketplace PR.

## 6. Migration / Rollout Notes

No code changes. The marketplace ships behind a server-side flag, with escrow tables, settlement tests and the item 5 defenses in the same PR.

## 7. Follow-Up Actions

A creator royalty on resales, listing fees as a ticket sink, and the order-book design are decided in the marketplace PR. Cash payouts need their own ADR once a provider supports them.

Decided in the marketplace PR (`WORKSHOP.md` §8): fixed-price asks matched by price, then time, then id, with the matching checked against an independent oracle in CI; a house fee on each sale (10% by default, rounded up) is the ticket sink, not a fee for listing; no creator royalty on resales for now. The linked-account signals are the identity key and recent invites, since no device or network signal is stored.

## Document Control
- **Path:** `docs/adr/0014-creator-marketplace.md` · **Acceptance:** ☑ owner decision recorded ☑ scope limited to Workshop cosmetics ☑ ticket transfer narrowed to escrow ☑ self-trade defenses required ☑ cash payouts deferred ☑ crypto and NFTs unchanged ☑ alternatives listed.
