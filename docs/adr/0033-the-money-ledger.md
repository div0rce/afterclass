# ADR-0033: The Money Ledger: One Event per Payment, Tied to the Offer It Followed

- **Status:** **Accepted** · **Date:** 2026-12 · **Deciders:** Product owner (the commercial intelligence build, 2026-12-24) · **Linked docs:** ADR-0015, ADR-0021, ADR-0023, ADR-0032, `docs/PAYMENTS.md` §15, `docs/API.md`, `docs/DATABASE.md`, `docs/PRIVACY.md`

## 1. Context

Money arrives four ways: Afterclass+ (`plus_subscriptions`), the store (`catalogue_purchases`), a shop's invoice (`sponsor_invoices`) and a shop's plan (`sponsor_plans`). Each record holds its own latest state. A subscription's record holds only its current period, so last month's payment is gone from it the moment it renews. Nothing lists payments over time, and nothing says whether a payment followed an offer we chose to show (ADR-0021). Until both exist, a choice cannot be scored in dollars.

Two limits shape the answer. The Stripe webhook treats each event as a prompt and re-reads the truth from Stripe (`PAYMENTS.md` §5), and the shop tables are written by code this ledger must not reach into. And production Postgres is on one spinning disk.

## 2. Decision

1. **A money event** is one payment received (`paid`, a positive amount) or taken back (`reversed`, negative: a refund or a lost dispute), in the currency it was charged in, with where it came from (`plus`, `store`, `shop_invoice`, `shop_plan`), when, the campus, and the account or the shop.
2. **Events are posted from the records, not from the webhook.** A timed pass (every five minutes) runs one `INSERT ... SELECT` over the four record tables for what has no event yet. `(source, kind, ref)` is unique, so the pass can run any number of times, on any number of nodes, and a payment is never posted twice. No request writes an event and no webhook handler changed.
3. **What counts as paid** is what each record already says: a store purchase with `paid_at`; the same purchase again, negative, once it has `revoked_at`; an invoice with status `paid`; each period of an `active` Afterclass+ subscription; each period of an `active` shop plan that Stripe has said is paid (`live_until` equals `period_end`).
4. **A renewal settles first.** At a renewal Stripe moves the period on about an hour before it takes the payment. A renewed period is posted once it began two hours ago (`MONEY_SETTLE_MS`) and the subscription is still `active`; a renewal whose payment failed is `past_due` by then and is not posted until it recovers. A subscription's first period does not wait (its record was made after the period began, and it is only `active` once paid), and neither does a shop plan's period, which Stripe has already said is paid.
5. **The offer it followed.** A player's payment carries the homepage offer they were last shown in the 24 hours before it, when that offer sells the thing paid for (`plus_offer` for Afterclass+, `store_offer` for the store): the action and the policy that chose it, copied onto the event because a decision is deleted after 90 days. A refund carries its payment's offer, copied from the payment's own event, so what an offer earned is net however late the refund comes. It is an association inside a window, not proof the offer caused the payment; the randomized offers test (ADR-0023) is what proves cause.
6. **Who is left out.** A load-test account's payments are never posted. An event outlives its account: the account is removed from it and the amount stays.
7. **The staff read** is `GET /api/v1/staff/money` (admin, own campus; the operator: all): paid, taken back, net and payments by source and currency, the part that followed an offer, and an audit count of payments on record with no event and of store or invoice events whose record no longer says so, both kept to the same campus as the totals. Totals only.

## 3. Consequences

+ Every payment over time in one table, including subscription renewals that the subscription's own record forgets.
+ A decision can be scored in net dollars, per policy.
+ Idempotent by construction, and at most one statement every five minutes.
+ The audit says when the ledger and the records disagree, instead of assuming they do not.
− A subscription period that began and ended between two passes while the API was down for more than a whole period is missed. The API would have to be down for a month.
− A renewal is posted two hours after it happens, not at once.
− A paid period is lost if its subscription stops being `active` before it is posted: a renewal cancelled or banned inside its two hours, or a first payment cancelled inside the five minutes between passes. The records keep no proof of a paid period once the status changes. Closing this needs the paid period stored when Stripe reports the invoice paid.
− A shop plan's record keeps the end of its period, so the event's date is one calendar interval before it, which can be up to three days off the true start.
− A partly refunded purchase is not a reversal: the store revokes a purchase only on a full refund or a dispute (`PAYMENTS.md` §11), and an Afterclass+ refund is not on its record, so it is not in the ledger. Stripe's own reports stay the books; this ledger is for choosing, not for accounting.
− Amounts are gross, as charged: Stripe's fees and tax are not subtracted.

## 4. Alternatives considered

- **Post from the webhook handlers.** Rejected: it trusts the moment and payload of an event, which the webhook is built not to do, needs a change in each handler (two owned by other work), and a missed event is a missed dollar with nothing to notice it.
- **Read Stripe's balance transactions.** The true books, with fees. Rejected for now: a new API scope and a paging sync, for a number the product does not yet need. It can replace the source later without changing the table.
- **No table: compute from the records on read.** Rejected: the records do not keep a subscription's past periods.
