# ADR-0042: The Shop Price Floor: Real Bills, Nothing Assumed

- **Status:** **Accepted** · **Date:** 2026-12 · **Deciders:** Product owner (the commercial intelligence build, 2026-12-24) · **Linked docs:** ADR-0015, ADR-0033, `SPONSORS.md` §14, §17, `API.md`

## 1. Context

A shop's plan was priced from what local shops pay for other things. Nobody had worked out what it has to cost for Afterclass to pay its own bills, and the yearly price is meant to have operating and infrastructure already taken off.

The way to do it comes from FIRST (div0rce/first, `first-economics`): costs are a closed list with no default, so one cannot be left out without anybody noticing, and break-even is costs over what is really kept of each payment.

## 2. Decision

1. **The operator types the costs from bills.** Five lines, Stripe's part and the margin. All of them, every time; a blank is refused by name and a zero has to be typed.
2. **A floor, and the number of shops that covers the costs.** With few shops the second is the useful one: a floor for one shop is only the whole bill.
3. **A year is twelve months of cost,** whatever its price is a discount on.
4. **It informs.** It sets no price and refuses no sale.
5. **The operator's alone,** and the staff log leaves the amounts out.

## 3. Consequences

+ A price that cannot pay for itself is seen before it is set in Stripe.
+ Old costs are kept, so a past price can be read against what was known then.
− It is as good as the bills typed in. Nothing checks them.
− Every cost is laid on the shops, so the floor is high while players pay for anything.

## 4. Alternatives considered

- **Fill in Stripe's published fee.** Rejected: it differs by card, by product and over time, and a number nobody checked would sit in every floor.
- **Refuse to sell under the floor.** Rejected: the first shops may be worth having at a loss, and that is the operator's call.
- **Take the other income off first.** Rejected for now: a good month of memberships would make shops look cheap to serve.

## 5. Affected docs and contracts

Table `shop_costs` (migration `shop_costs`), `GET` and `PUT /api/v1/staff/shop-floor`. `SPONSORS.md` §17, `API.md`, `FRONTEND.md`, `DATABASE.md`.

## 6. When to revisit

- Real shop payments exist: read Stripe's part from them instead of asking.
- A cost turns up that has no line.
