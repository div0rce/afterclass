# ADR-0043: The Slot Book: Extra Feed Shares to the Best Bids

- **Status:** **Accepted** · **Date:** 2026-12 · **Deciders:** Product owner (the commercial intelligence build, 2026-12-24) · **Linked docs:** ADR-0015, ADR-0042, `SPONSORS.md` §11, §18, `API.md`

## 1. Context

Shares in the feed's sponsored slots are set by hand. That works while there is room. Once more shops want them than fit, somebody has to be turned down, and a fixed price turns down whoever asked last rather than whoever wanted it least.

The rule is the order book of Quant Systems Lab (div0rce/quant-systems-lab, `docs/matching_rules.md`): price, then time, each trade at the resting order's own price.

## 2. Decision

1. **The rule is ported, the engine stays the check.** The port is two short pure functions. 200 random weeks were run through the C++ order book and its answers are kept as a test (`slot-book.vectors.json`): bids are resting buy orders, a change is its `modify`, and the week's shares are one sell order, immediate-or-cancel, at the least price.
2. **Shut until it is needed:** eight paying shops on the campus.
3. **A log, not a result.** Bids are appended and never changed, and the week is worked out from them.
4. **It stops before money and before a card.** Placement, second approval and invoice stay as they are.

## 3. Consequences

+ A scarce week goes to whoever values it most, and any week can be shown again, bid by bid.
− Paying one's own bid makes a careful shop bid under what it would pay. A single price for all winners would not, and is not what the engine does.
− The step from the book to the placement is by hand, so a wrong number can be typed. The second admin sees both.

## 4. Alternatives considered

- **Run the C++ engine as a service.** Rejected: one more process to keep alive, for a handful of bids a week.
- **One price for every winner.** Rejected for now: harder to explain at a counter, and there would be nothing to check it against.
- **Let shops bid on their own page.** Rejected until the book has been used: the first ones are taken in person.

## 5. Affected docs and contracts

Table `slot_log` (migration `slot_log`), `GET` and `POST /api/v1/staff/slot-book`, `PUT /api/v1/staff/slot-book/bids`. `SPONSORS.md` §18, `API.md`, `FRONTEND.md`, `DATABASE.md`.

## 6. When to revisit

- A campus has had eight paying shops for a month and nobody has opened the book: remove it.
- Shops ask to bid by themselves.
