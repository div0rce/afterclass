# Workshop

Players draw cosmetics, staff review them, and the shop sells the approved ones on the Community shelf. The creator earns a share of each sale in tickets. Players who own one can resell it to each other on the market (§8), for tickets only.

Code: `apps/api/src/platform/workshop.ts` (validation and routes), `packages/db/src/platform/workshop.ts` (storage, the pending limit, staff decisions), `packages/core/src/art/index.ts` (the art format and its validator), `apps/web/src/platform/workshop.tsx` (the `/workshop` room), `apps/web/src/platform/editor.ts` (the editor's operations, pure). Tests: `apps/api/src/__tests__/platform-workshop.integration.test.ts`, `apps/api/src/platform/workshop.test.ts`, `apps/web/src/platform/editor.test.ts`.

## 1. No uploads

A submission is a small piece of JSON, never a file.

- The only art a player can submit is the pixel format the platform already draws: `{ "type": "pixels", "palette": ["#rrggbb", ...], "rows": ["01.0", ...] }`. Each character of a row is a palette index in base 36, or `.` for clear.
- The server accepts exactly those three fields. Any other field (`url`, `src`, `svg`, `html`, anything) refuses the whole submission; it is not silently dropped.
- The drawing must weigh at most 1,024 bytes as JSON (the largest valid one is under 600) and pass the shared validator `validateArt`: a grid no larger than the kind allows, 1 to 16 colours that are each `#rrggbb`, every row the same width, every index inside the palette, at least one cell painted.
- What is stored is the validator's own normalized copy, not what was sent.
- The API has no multipart or binary parser. A request that is not JSON is answered `415`; one larger than the body limit `413`.
- The web renders a drawing as SVG rectangles it builds itself from the palette and rows. Nothing a player typed is ever used as markup, a link, an image address or a style.

Kinds a player can draw, and their largest grid:

| Kind | Grid |
| --- | --- |
| `collectible` | 16 x 16 |
| `emblem` | 12 x 12 |
| `banner` | 32 x 10 |

Frames, titles and reticles are not drawn in pixels and cannot be submitted. Icons (`avatar`, 16 x 16) are put away and cannot be submitted either (`CHARACTER.md` §6).

## 2. Text rules

- **Name:** 3 to 32 letters, numbers, spaces and `' & . ! -`; the same shape as a guild name. Reserved words and blocked terms are refused (`rejectName`, `@quad/config`), exactly as for guild names.
- **Description:** optional, plain words, at most 140 characters. Control characters are dropped. Markup (`<`, `>`), web addresses and blocked terms are refused.
- **Price:** a whole number of tickets from `creator.minPrice` to `creator.maxPrice` (50 to 2,000 by default, `apps/api/src/platform/rewards.ts`).

The name filter is a floor, not moderation. Everything subtler is what review and reports are for (`CONTENT_POLICY.md`).

## 3. Submitting

`POST /api/v1/workshop` creates an item with source `community` and status `pending`. It is not in the shop, cannot be bought and is visible only to its creator and to staff.

- A creator may have at most `creator.maxPending` (3) submissions waiting. The count is taken under a lock on the creator, so parallel requests cannot pass it. One more answers `409` (`too_many_pending`).
- Submissions are rate limited per account.
- Drafts are not stored on the server. The editor keeps the drawing in the browser until it is submitted.

## 4. Review

Moderators and admins of the creator's university (`/admin/workshop`). Nobody reviews their own submission.

| Decision | From | To | Effect |
| --- | --- | --- | --- |
| Approve | `pending` | `active` | On the Community shelf, with the creator's username. The creator is given a copy (source `creator`). Counts toward the `shop.published` achievement. |
| Reject, with a note | `pending` | `rejected` | Never listed. The creator reads the note on their dashboard and in their inbox. |
| Remove, with a note | `active` | `retired` | Leaves the shop. Players who own it keep it and can still wear it. |
| Remove and hide (`hide: true`) | `active`, `retired` | `removed` | Also stops being drawn anywhere. Inventories are untouched. |
| Remove and refund (`refund: true`, admins only) | as above | as above | Each buyer is refunded through the ordinary refund (`ECONOMY.md` §7), in the same transaction as the take-down, wallets in id order: the item leaves their inventory and they get back what they paid. The `staff_actions` line records `refunded`, the number of purchases refunded. Sending it again (a retry, or a refund asked for after a plain take-down) is not an error: it refunds only purchases still standing, and writes a line only when it refunded any. The creator keeps their copy and the shares already paid; taking those back is a separate adjustment. |

Each decision is one transaction: the item changes status, the creator gets an inbox line (`workshop.approve`, `workshop.reject`, `workshop.remove`, with the note), and a line goes to `staff_actions`. A second decision on a submission that is already decided answers `409`, except a remove-and-refund, as above.

## 5. Reports

Any player can report a shop item (`POST /api/v1/reports/content`, target `item`) for `abuse`, `impersonation`, `copyright`, `spam` or `other` (players and guilds can also be reported for `name`). Reports land in the staff queue (`/admin/reports`) with the item itself shown: its drawing, name, description, status and creator. A copyright report is handled like any other: staff look at the drawing and remove the item, with or without refunds, or dismiss the report. Removing an item closes every open report about it.

## 6. Sales and earnings

A community item is bought like any other item (`ECONOMY.md` §5). In the same transaction the creator is paid `creator.shareBps` of the price (70% by default, rounded down) as a `creator.sale` ledger entry keyed `sale:<item>:<buyer>`.

- A retried purchase is the same purchase: the creator is paid once.
- A creator buying their own item is refused as already owned (they hold the copy given on approval). If they somehow do not hold it, the purchase goes through and pays no share.
- The rest of the price leaves circulation.

The dashboard on `/workshop` lists the creator's submissions with status and review note, and for each item the units sold and tickets earned. Both numbers are read from the `creator.sale` lines of the ledger; there is no separate counter.

## 7. Known limits

- A creator cannot edit or withdraw a submission; a rejected one is redrawn and sent again.
- Review is by people. There is no automatic image check.
- Removing with refund pays buyers back from nowhere (tickets are minted) and leaves the creator's shares in place.
- A copy bought on the market is not a shop purchase: a take-down with refunds does not refund it.

## 8. The market

Players list Workshop items they own for a fixed price in tickets and buy each other's (ADR-0014). Tickets only: no route takes or pays money, and no ticket is cashed out. The market is `/market` on the web.

Code: `packages/core/src/platform/market.ts` (the order book: `compareAsks`, `pickAsk`, `marketFee`, and the contracts), `packages/db/src/platform/market.ts` (escrow and settlement), `apps/api/src/platform/market.ts` (routes), `apps/web/src/app/(platform)/market/page.tsx`. Tests: `apps/api/src/__tests__/platform-market.integration.test.ts`, `apps/api/src/platform/market-book.test.ts`.

### What can be listed

A Workshop (`community`) item of the seller's own university that is `active` or `retired`, and that the seller owns as a copy they bought in the shop (`purchase`), drew (`creator`) or bought on the market (`market`). First-party catalog items cannot be listed (`422`), and neither can a Workshop copy won as an event prize or reward, or given (inventory source `reward` or `grant`): prizes and rewards stay account-bound. An item staff hide everywhere (`removed`) ends every listing of it; each seller keeps their copy.

### Escrow

A listing is a row in `market_listings`, and that row is the escrow: while it is `open` or `frozen` the seller's copy is held. Listing takes it off every slot; wearing it answers `409 listed` (equipping checks and writes under the same item row lock a listing takes, so the two never interleave); it cannot be listed twice (`409 listed`). The tickets never sit anywhere: a sale settles both sides in one transaction.

| Status | Means | Next |
| --- | --- | --- |
| `open` | On the book, buyable. | `sold`, `cancelled` (seller or staff), `frozen` (staff) |
| `frozen` | Held by staff. Not shown, not buyable, the seller cannot take it down. | `open` (staff release), `cancelled` (staff) |
| `sold` | Settled. Names the buyer and the fee taken. | final |
| `cancelled` | Taken down; the copy is the seller's to wear again. | final |

A staff refund of a shop purchase also ends that player's listing of the item, since the copy leaves with the refund.

### The order book

Fixed-price asks. For one item the book is ordered by price, then time listed, then id (`compareAsks`): a total order, so every server agrees on the best ask. A buy names the item and the most it will pay (`maxPrice`). It takes the best ask at or under that price whose seller is neither the buyer nor linked to the buyer (`pickAsk`), at the ask's own price. A listing by a load-test account is never taken, as it is never shown. Asks it had to pass over say why nothing was taken: `self` if the only asks in reach were the buyer's own, else `linked`, else `none`.

`apps/api/src/platform/market-book.test.ts` is the CI check for the matching: 2,000 seeded command streams (list, cancel, buy) run through `pickAsk` and `marketFee` and through an independent oracle written from the rules above, which must agree on every verdict and the final balances, owners and book; tickets must be conserved (held + fees = what was handed out) and no copy made or lost. A failure is shrunk (the deterministic shrinker in `apps/api/src/__tests__/oracle.ts`, shared with the canvas replay check) and printed with its seed. A planted bug (newest first on a price tie) is shown to shrink to two listings and a buy. This is quant-systems-lab's differential-oracle and shrinker pattern (its ADRs 0002, 0004), ported, not its C++ engine: there is no continuous double auction here, only fixed-price asks and buys that take them.

### A sale

`POST /api/v1/market/buy { itemId, maxPrice }` with an `Idempotency-Key` header. One transaction, in this order:

1. Lock the buyer (an advisory lock), so their daily cap holds under parallel requests.
2. If this key already bought something, answer with that first result (`201`). Nothing is charged again. The same key sent for a different item is refused (`409 key_reused`, as every other Idempotency-Key reuse in the API is).
3. Refuse a load-test account (`403`), an account inside its cooling period (`403 cooling`, with `until`), or one at its daily buy cap (`429 cap`).
4. Lock the item row: the same lock a shop purchase, a staff take-down, a listing, a cancel and a freeze take, so none of them interleave. Every trade of one item is serialized.
5. Pick the ask (above). Then refuse a buyer who already owns a copy (`409 owned`).
6. Lock both wallets in id order. Charge the buyer the price (`market.buy`, key `market:buy:<Idempotency-Key>`); too few tickets is `409 insufficient` and writes nothing. Pay the seller the price less the fee (`market.sale`, key `market:sale:<listing>`).
7. Move the copy: off the seller's slots, into the buyer's inventory with source `market`. Close the listing as `sold` with the buyer and the fee. Tell the seller (`market.sold` in their inbox).

So for every sale: tickets in (the price) = tickets out (the seller's share) + the fee. Two buyers racing for one listing: the second waits on the item lock, then finds the listing sold and gets `409 none`; exactly one wins. Both are tested.

### The house fee

`market.feeBps` of the price (1,000 = 10% by default), rounded up, so any fee above zero takes at least one ticket and never more than the price. It is fixed on the listing when it is made (`fee_bps`), shown to the seller before they list ("Buyer pays / House fee / You get") and to the buyer on the item. It is paid to nobody: it leaves circulation, a sink (`ECONOMY.md` §2). The creator earns nothing on a resale; a creator royalty is not built.

### Defenses

| Defense | Rule | Default (`market.*` in the reward table) |
| --- | --- | --- |
| No self-trade | A buy never takes the buyer's own ask (`409 self`). The table also refuses it: `CHECK (buyer_id <> seller_id)`. | — |
| No linked trades | A buy never takes an ask from an account linked to the buyer (`409 linked`): the same `identityKey` (one student's two addresses, `INVITES.md`), or a platform invite between the two, either way, recorded in the last `linkDays` days. Afterclass stores no device or network signal for sign-ins, so these are the signals there are. | `linkDays` 30 |
| Price bounds | A listing's price is a whole number from `minPrice` to `maxPrice` (`422`). | 10 to 5,000 |
| Daily caps | Listings started per UTC day (a cancel does not give one back) and buys per UTC day, counted under the account's lock (`429 cap`). | 10 and 20 |
| Cooling period | An account lists or buys `coolingDays` after it was created (`403 cooling`). `0` turns it off. | 7 |
| Load-test accounts | A synthetic account (`User.isSynthetic`) cannot list or buy, and a listing by one is never shown on the book. | — |
| Staff freeze | Moderators and admins of the university can `freeze`, `release` or `cancel` a listing, with a reason (`POST /api/v1/staff/market/{id}/{action}`), recorded in `staff_actions` as `market.freeze`, `market.release`, `market.cancel`. `GET /api/v1/staff/market` lists open, frozen and sold listings with both sides. Reversing a sale is a staff ticket adjustment (`ECONOMY.md` §7). | — |
| The switch | `market.open` 0 registers no market route (every one answers `404`). | 1 (open) |

### What the page shows

Every number on `/market` comes from the server: the asks of each item (price, fee, seller, when, and `linked` on an ask whose seller is linked to the viewer), the item's lowest price and how many real listings it has, the player's own listings with status, fee and what they got, and today's listings and buys against the caps. The buy button offers the best ask the player may take, skipping their own and linked sellers' asks, and shows its price and seller before they confirm. The player's own listings are every open or frozen one, however old, and the latest 50 closed ones. The seller sees that a listing sold, not who bought it.

### Known limits

- The staff desk (`/admin`) has no market screen yet: freezing, releasing and ending a listing are the staff endpoints above.
- No creator royalty on resales, and no partial fills or bids: a buy takes one whole fixed-price ask.
- Every trade of one item waits on that item's row lock; per-listing locks if one item ever gets busy.
- Reversing a settled sale is a staff ticket adjustment on each side, not an automatic undo.
- A take-down with `refund: true` refunds shop purchases (`source: purchase`) only. A copy bought on the market (`source: market`) is not refunded: its tickets went to another player, not the house. Staff can adjust tickets by hand.
- The page shows at most the 500 cheapest open listings of a university; each item's "N listed" is counted in full.
