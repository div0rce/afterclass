# Payments: Afterclass+ and the store

> Owner: Afterclass. Decisions: ADR-0013 (what may be sold), ADR-0015 (the line every paid surface is
> built to). Code: `apps/api/src/platform/plus.ts` (routes), `apps/api/src/platform/stripe.ts` (the only
> file that talks to Stripe), `packages/db/src/platform/plus.ts` (storage, the monthly grant, counts),
> `apps/web/src/platform/plus.tsx` (the `/plus` page). The store (§11): `apps/api/src/platform/store.ts`,
> `packages/db/src/platform/catalogue.ts`, `apps/web/src/platform/store.tsx` (the `/store` page). Terms:
> `TERMS.md` §6a and §6b. Privacy: `PRIVACY.md`.

## 1. What it is

Afterclass+ is a monthly subscription, auto-renewing, priced by one Stripe Price (US$4.99 a month at
launch). Each paid month brings:

| Perk | How | Where |
| --- | --- | --- |
| Tickets | 500 per paid billing period, through the ledger (kind `plus.grant`) | `rewards.plus.tickets` |
| The Plus frame | granted with the first paid period; kept after the subscription ends | `rewards.plus.itemId` (`frm_plus`) |
| A Plus badge on the profile | `PlayerProfile.plus` while `isPlus` is true | `apps/api/src/platform/profile.ts` |
| A look for the profile: one of eleven colors, one of three card cuts | `PlayerProfile.look` while `isPlus` is true; the choice is kept, unshown, after the subscription ends (`PROFILES.md` §5b) | `packages/core/src/platform/profile-look.ts` |
| No ads | `seesAds(isPlus)` in `@quad/core`; there are no ads yet, and every future ad surface calls it first | `packages/core/src/platform/plus.ts` |

Nothing here changes a rule of play (ADR-0013 §2 item 7): game code never reads `isPlus`. Tickets from
`plus.grant` are bought, not earned; when random rewards exist they refuse them (ADR-0013 §2 item 8).

## 2. Stripe, as merchant of record

Afterclass uses **Stripe Managed Payments**: Stripe (shown to buyers as Link) is the merchant of
record. It charges the buyer, collects and files sales tax, sends receipts and handles disputes.
Managed Payments works **only** with Stripe-hosted Checkout and Payment Links, so:

- every purchase is a Checkout Session with `managed_payments[enabled]=true`: `subscription` mode for
  Afterclass+, `payment` mode (one payment) for the store (§11);
- there is no card form, Elements or Payment Intent anywhere in Afterclass, and Afterclass never sees a
  card, a billing address or the buyer's name;
- Adaptive Pricing is always on, so Checkout may show the price in the buyer's currency.

The API calls Stripe's REST API with `fetch` (form-encoded, `Authorization: Bearer <key>`); there is no
Stripe SDK. Nothing pins `Stripe-Version`: the account's default API version answers, and
`parseSubscription` reads the billing period from either place Stripe has kept it (on the subscription
before API version 2025-03-31, on its items since) and the invoice's subscription from either place
(`parent.subscription_details.subscription` since that version, `subscription` before).

## 3. The flow

```
/plus  ── POST /api/v1/plus/checkout {adult:true} ──▶ Stripe Checkout (hosted)
  ▲                                                        │ pays
  │                                                        ▼
  └──── success_url /plus?checkout=done ◀──────── Stripe ──┤
                                                           │ webhook events
        POST /api/v1/plus/webhook ◀────────────────────────┘
          verify signature → lock the subscription → GET /v1/subscriptions/{id} → store + record event id → pay once
```

1. `GET /api/v1/plus` shows the price **read from Stripe** (`GET /v1/prices/{STRIPE_PRICE_PLUS_MONTHLY}`,
   kept ten minutes), the perks and the player's subscription. If Stripe is not configured, or the
   price cannot be read, `open` is false and the page says subscriptions are not open yet.
2. The player ticks **I am 18 or older** (§4) and presses Subscribe. Next to the button, before paying,
   the page states the price, that it renews automatically every month at that price until cancelled,
   that tax shown at checkout may be added, and that cancelling is the Manage subscription button on the
   same page and keeps Plus to the end of the paid month (ADR-0015 rules 2 and 3).
3. `POST /api/v1/plus/checkout` creates the session with `client_reference_id` and
   `metadata.user_id` = the account id, `subscription_data.metadata.user_id` = the account id (so every
   later event about the subscription names the player), and `customer` = the player's Stripe customer
   if they had one before. It answers `{url}`; the page sends the browser there.
4. Stripe sends events to the webhook (§5). The page, back on `/plus?checkout=done`, says the payment
   can take a minute to show and offers to check again.

Refused before Stripe is called: not signed in (401), not configured or no readable price (503), the
18+ box not ticked (403 for `adult: false`, 422 for no answer), a load-test account (403), already a
subscriber (409), or a subscription that can still charge them (`past_due`, `unpaid` or `paused`, 409:
it is fixed or cancelled with Manage subscription, so nobody pays for two subscriptions; the page hides
Subscribe in that state, and `me.billing` says so). A Stripe failure is 502 "Nothing was charged".

## 4. The 18+ gate (milestone 25)

Paid features are 18+ (ADR-0013 §2 item 10). The checkout form has a required checkbox; the API
refuses any request without `adult: true`. A yes is stored as `User.adultAttestedAt` (the time of the
latest confirmation) before the session is created, and is asked again on every checkout. A "no" is
refused and **not stored**: Afterclass does not keep a record that a player is a minor. Nothing that is
free becomes paid-only for anyone.

## 5. The webhook

`POST /api/v1/plus/webhook`, in a plugin of its own so its body arrives as the exact bytes Stripe signed
(up to 1 MiB; the rest of the API caps bodies at 16 KiB, except the staff route that takes daily prompt drafts, also 1 MiB).

1. **Signature.** `Stripe-Signature` is `t=<unix seconds>,v1=<hex>[,v1=…][,v0=…]`. The expected
   signature is HMAC-SHA256 of `"<t>.<raw body>"` keyed by `STRIPE_WEBHOOK_SECRET`; any `v1` entry
   matching (constant-time) passes, `v0` (sandbox) is ignored, and `t` must be within 300 seconds of now,
   either way. Anything else is 400 and nothing is stored.
2. **Which events.** `checkout.session.*`, `customer.subscription.*`, `invoice.*`, `charge.refunded` and
   `charge.dispute.created` are handled; any other type is acknowledged and ignored. A Checkout Session in
   `payment` mode, a refund and a dispute go to the store (§11). An `invoice.*` event whose invoice carries
   `metadata.sponsor_invoice_id` is a shop's invoice (§13): it is read fresh from Stripe and stored under the
   same lock-then-dedupe rule, and it never touches a subscription. The rest is Afterclass+.
3. **Idempotent per event id, one subscription at a time.** Each event is handled in one database
   transaction that first takes a lock on its subscription id (`pg_advisory_xact_lock`), then skips an
   event id already in `stripe_events`, reads the subscription from Stripe, stores it and pays any grant,
   and records the event id last. Two events about one subscription therefore run one after the other, so
   an older read can never be written over a newer one. A crash or a Stripe outage part-way rolls it all
   back, the id included, so Stripe's redelivery is handled in full. An event naming no subscription is
   just recorded.
4. **The event is a prompt, Stripe is the truth.** The handler finds the subscription id in the event,
   reads the subscription fresh from Stripe (`GET /v1/subscriptions/{id}?expand[]=latest_invoice`) and stores it as Stripe has it
   now. Events that arrive late or out of order therefore cannot roll a subscription back. If Stripe does
   not answer, the webhook answers 503 and Stripe retries.
5. **Store.** `plus_subscriptions` keeps, per Stripe subscription: the player, the customer id, Stripe's
   status, the current period's start and end, whether it ends at the period's close
   (`cancel_at_period_end`, or `cancel_at` for flexible billing), and what it renews at (its own item's
   price, so changing `STRIPE_PRICE_PLUS_MONTHLY` for new subscribers does not change what an existing
   subscriber is told; the page leaves the amount out if Stripe did not give one). A subscription naming no account here is
   logged and ignored.
6. **The monthly grant.** When the stored status is `active`, the subscription's latest invoice is `paid`
   and the period has not ended, the player is
   paid `rewards.plus.tickets` on ledger key `plus:grant:<subscription id>:<period start>` and, once ever,
   the Plus frame, with a `plus.grant` notification. The key makes it one grant per paid period however
   many events mention it. A renewal is a new period start, so it pays again once its invoice is paid:
   Stripe moves the period on and keeps the status `active` for about an hour while the renewal invoice
   is a draft, so `active` alone is not proof of payment. A renewal that fails (`past_due`) pays nothing
   until Stripe's retry succeeds. A load-test account is stored but never paid.

## 6. Entitlement and cancelling

`isPlus(user)` (`apps/api/src/platform/plus.ts`, `repo.plus.isPlus`) is true when any of the player's
subscriptions has status `active` or `trialing` **and** its current period ends after now, or is in the
grace after a failed renewal (§6a). `unpaid`, `canceled`, `incomplete` and `paused` are not entitled, and
neither is `past_due` once its grace has ended. A cancelled subscription stays entitled
to the end of the month paid for, because Stripe keeps it `active` with `cancel_at_period_end` until then.

**A ban ends the billing** (TERMS.md §6). A banned player can no longer sign in to reach the portal, so
a timed pass (`runPlusSweep`, every minute) finds every subscription that can still charge a player
banned on any campus and cancels it with Stripe (`DELETE /v1/subscriptions/{id}`: now, no refund, as the
Terms say), then stores Stripe's view. If Stripe does not answer, it stays on the list and the next pass
tries again; if Stripe says it already ended, its current view is stored instead.

**Cancel is as easy as subscribe** (ADR-0015 rule 3): the **Manage subscription** button sits on the same
`/plus` page. `POST /api/v1/plus/portal` creates a Stripe Customer Portal session for the player's own
customer and the browser goes there: cancel is two clicks, with no call, chat or email. The portal also
changes the card and lists receipts. Buyers can also manage the subscription from Link.

## 6a. A failed renewal: grace and reminders

A renewal that fails is usually an expired or replaced card, not a player leaving. Stripe keeps the
subscription `past_due` while it retries the card (§8 step 6). Meanwhile:

- **Grace.** The first time the webhook stores a subscription as `past_due`, it dates the failure
  (`past_due_since`). For **7 days** from then (`PLUS_GRACE_MS`, `@quad/core`) the player is still
  entitled: the badge, the frame and no ads. No tickets are paid: the monthly grant still waits for a
  paid invoice (§5.6). When Stripe's retry succeeds the status returns to `active`, the date is cleared
  and the grant is paid. When the grace ends with no payment the player is no longer entitled, and the
  subscription follows whatever Stripe does next.
- **Told once in the app.** The same write files a `plus.payment_failed` notification, and `/plus` shows
  the date the grace ends with the Manage subscription button under it (`me.paymentFailed`).
- **Three emails.** The timed pass (`runPlusReminders`, every minute with the ban sweep) sends one when
  the renewal fails, one on day 3 and one on day 6. Each says how many days of Afterclass+ are left,
  counted from the failure, and has one button to `/plus`. A step is claimed in the database
  (`reminders_sent`) before it is sent, so two servers or a repeated pass send it once. A pass that was
  down for days sends only the latest step due, and nothing once the grace has ended. A send that fails
  is logged and not retried. Load-test and banned accounts get none. Only subscriptions with a step due
  now are read, so renewals waiting for day 3 or day 6 never crowd a new failure out of a pass.
- **A billing notice, not marketing.** The emails are about the reader's own subscription, so they
  carry no unsubscribe link; they stop when the card is fixed or the subscription is cancelled, and
  both are on the page the button opens (ADR-0015 rule 3). Cancelled includes a cancellation set for
  the end of the period (`cancel_at_period_end`): no email is selected or claimed after it.
- **A second failure starts again.** Any status other than `past_due` clears the date and the count.

Staff counts (§7) and MRR (`ANALYTICS.md` §13.7) are unchanged: a `past_due` subscription is counted
as payment failing, not as subscribed, whether or not its grace is running.

## 7. Counts on the staff desk

`GET /api/v1/staff/plus` (admins, their own university; the desk room `/admin/plus`) shows: subscribed
now, of those cancelling, payment failing (`past_due`), and ever subscribed. Each player counts once, by
their latest subscription; members of the university only; **load-test accounts are never counted**
(`realPlayer`). No name or payment detail is shown.

MRR (contracted monthly recurring revenue) from these subscriptions is on the staff Growth report; what counts in it, and how one-off payments, refunds and disputes are treated, is defined in `ANALYTICS.md` §13.7.

## 8. Setup the owner does in Stripe

Do it first in a **sandbox** (test mode), with test keys, then repeat in live mode.

1. **Product and price.** Product "Afterclass+", one recurring Price: US$4.99, monthly. Copy the price id
   (`price_…`) into `STRIPE_PRICE_PLUS_MONTHLY`. Managed Payments must be enabled for the account (done
   2026-12-06, ADR-0013 §3).
2. **Customer Portal** (Settings > Billing > Customer portal): turn on *Cancel subscriptions*, set it to
   cancel **at the end of the billing period**, and leave any cancellation-deflection offers **off** (one
   truthful screen at most, ADR-0015 rule 3). Turn on updating the payment method and invoice history.
   Set the default return link to `https://afterclass.lol/plus`.
3. **Webhook endpoint** (Developers > Webhooks > Add endpoint): URL
   `https://afterclass.lol/api/v1/plus/webhook`, events `checkout.session.completed`,
   `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`,
   `invoice.paid` and `invoice.payment_failed` (`invoice.paid` is what pays a renewal's tickets), and for the
   store `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed`,
   `checkout.session.expired`, `charge.refunded` and `charge.dispute.created`. Copy its signing secret (`whsec_…`) into
   `STRIPE_WEBHOOK_SECRET`. If Cloudflare's bot protection challenges the request, add a rule that skips
   it for that path: Stripe cannot answer a challenge.
4. **API key.** A secret key, or better a restricted key with write access to Checkout Sessions and
   Customer Portal sessions and read access to Subscriptions and Prices, into `STRIPE_SECRET_KEY`.
5. Restart the API. Its log says `Afterclass+ is on (Stripe test mode).` (or `live mode`).
6. **Failed payments** (Billing > Revenue recovery > Retries): leave **Smart Retries** on (Stripe's
   default for new accounts is 8 tries within 2 weeks), and set what happens when every retry fails to
   **cancel the subscription**, so a card that never works does not stay `past_due` for good. Under
   Billing > Subscriptions and emails, leave **Send emails when card payments fail** **off**: Afterclass
   sends its own three (§6a), and both on would mail the player twice.
7. **Public details** (Settings > Business > Public details): the statement descriptor reads
   `AFTERCLASS.LOL`, and the support email is `hello@afterclass.lol`. A charge a player does not
   recognise becomes a dispute, and Stripe reviews an account above 0.75% disputes.

**Test mode end to end:** with sandbox keys, subscribe on `/plus` with Stripe's test card
`4242 4242 4242 4242`, any future date and any CVC; the page shows the subscription within seconds and
the ledger has one `plus.grant`. Cancel from Manage subscription and check the page says it ends at the
period's close. `stripe trigger` and the Dashboard's *Send test event* also reach the webhook. Locally,
`stripe listen --forward-to localhost:3001/api/v1/plus/webhook` prints a `whsec_…` to use as the secret.

## 9. Environment

| Variable | Default | Notes |
| --- | --- | --- |
| `STRIPE_SECRET_KEY` | unset | Secret. `sk_test_…`/`rk_test_…` in a sandbox, `sk_live_…`/`rk_live_…` live. API only; the web app never sees it |
| `STRIPE_WEBHOOK_SECRET` | unset | Secret. The webhook endpoint's signing secret |
| `STRIPE_PRICE_PLUS_MONTHLY` | unset | The monthly Price id. The amount shown comes from Stripe, never from config |
| `STRIPE_SPONSOR_INVOICE_TAX` | unset | `none` or `stripe`: how sales tax is handled on what a shop pays, by invoice (§13) or by plan (§14). It has no default; unset, no shop can be invoiced or sold a plan |
| `STRIPE_PRICE_SHOP_MONTHLY` | unset | The Stripe Price of a shop's monthly plan (§14): recurring, every month. The amount is whatever the Price says. Unset, the monthly plan is not sold |
| `STRIPE_PRICE_SHOP_YEARLY` | unset | The Stripe Price of a shop's yearly plan (§14): recurring, every year. Unset, the yearly plan is not sold |
| `STRIPE_CATALOGUE_PRICES` | unset | The store's one-time Price ids, as JSON: `{"starter":"price_…","season":"price_…","drop:bnr_first_edition":"price_…"}`. A product with no entry is not on sale; anything that is not a `price_` id is ignored (§11) |

The first three must be set, or Afterclass+ and the store are off: the page says subscriptions are not open and the checkout,
portal and webhook routes answer 503. Ticket and frame amounts are in the rewards table
(`AFTERCLASS_REWARDS_FILE`, `plus.tickets`, `plus.itemId`).

## 10. Tests

- `apps/api/src/platform/stripe.test.ts`: the signature (good, several `v1`, `v0` ignored, wrong secret,
  changed body, stale and future timestamps, garbage), both subscription shapes, the paid latest invoice, cancel in either billing
  mode, the subscription id of each event kind, and the exact Checkout Session parameters.
- `apps/api/src/__tests__/platform-plus.integration.test.ts` (a fake Stripe): 503 everywhere without keys
  and with an unreadable price; the price follows Stripe; the 18+ refusal stores nothing; the attestation
  is stored with its time; signature refusals store nothing; replays of an event id and other events about
  the same period pay once; renewals pay again; a renewal whose invoice is still a draft pays nothing until
  it is paid; a failed renewal pays nothing and refuses a second checkout; it keeps Afterclass+ for seven days
  and then loses it, files one notification, and sends its three emails once each on their days (the latest
  one only after downtime, none after the grace, none once it recovers or is cancelled, none to a load-test
  account, one from concurrent passes); two events for one
  subscription cannot leave the older read on top; a subscriber sees their own renewal price; a ban
  cancels the subscription and is retried through an outage; cancel
  keeps it to the period end; a late older event cannot revive a cancelled one; a Stripe outage is retried;
  load-test accounts cannot subscribe, are never paid and are never counted; the profile badge; the portal;
  staff counts.
- `apps/api/src/platform/plus-reminders.test.ts`: which reminder is due at each moment, and the email
  itself (days left counted from the failure, one button, no pressure wording, no list headers).
- `apps/api/src/platform/store.test.ts`: season tier math, the prestige ladder, the season's dates and
  claim week, what each purchase grants, the exact one-time Checkout parameters, reading a session, which
  events go to the store, and `STRIPE_CATALOGUE_PRICES`.
- `apps/api/src/__tests__/platform-store.integration.test.ts` (a fake Stripe): nothing for sale without a
  price (or with a recurring one); the starter pack's compared price is the shop's, read live; the 18+
  gate and load-test accounts; a paid checkout grants once across a replayed event, a second event and
  three concurrent webhooks; one starter pack per account, even after a refund; two concurrent checkouts
  open one purchase and an open one is resumed; an abandoned or failed checkout holds nothing; a Stripe
  outage is retried; a full refund takes back what it can and records the rest, a partial one nothing; a
  dispute returns a drop's unit; six buyers at once never oversell a stock of three, and an expired hold
  puts the unit back; the timed pass settles a silent hold; season points count inside the season only,
  each tier is claimed once, the pass opens tiers already reached and a refund stops it; the pass is sold
  only during its season and claims close a week after; the prestige rank and who sees the amount; staff
  counts leave load-test accounts out.
- `platform-economy.integration.test.ts` "payments do not exist" still holds: tickets cannot be bought on
  their own, cashed out or sent (ADR-0013 §2 item 9).

## 11. The store (milestone 23)

`/store` sells three things, each for **one payment** (Checkout in `payment` mode, nothing renews), on the
same Stripe account, the same webhook, the same 18+ box and the same rules as Afterclass+. Nothing is random
and nothing changes how a game plays (ADR-0013 §2 items 7 and 8). Prices come from Stripe
(`GET /v1/prices/{id}`, kept ten minutes, one-time prices only: a recurring price is treated as unset);
counts and stock come from Postgres. A product whose price is not configured is neither shown for sale nor
sold (`503`).

| Product | Key in `STRIPE_CATALOGUE_PRICES` | What it grants | Limit |
| --- | --- | --- | --- |
| Starter pack | `starter` | `rewards.starter.tickets` (500) on ledger kind `catalogue.starter` and the item `rewards.starter.itemId` (`frm_open_late`) | One per account, ever. Not offered to a player who already owns the item |
| Season pass | `season` | The season's pass track, claimed tier by tier (below) | One per account per season; sold only between the season's start and end |
| Limited drop | `drop:<item id>` | The item (one listed in `DROPS`, `apps/api/src/platform/catalog.ts`) | One per account; the item's `max_supply` |

**The starter pack's comparison is the real one.** The page states the bundle plainly: the tickets, the
item, and what that item costs in the ticket shop right now (read from `items.price`), and adds them up
("1,300 tickets' worth"). Tickets are not sold on their own, so no money discount is claimed; the item must
be a shop item with a ticket price or the pack is not offered.

**The season** (`rewards.season`: id, name, start, end, a free track and a pass track, each a list of
`{count, tickets, itemId?}` tiers). Season points are the points every game counted for the player on UTC
days from the start up to the end (`game_days.score`; on Quad one pixel is one point), so a tier is reached
by real play. The free track is for everyone and needs no Stripe. `POST /api/v1/store/claim` grants every
reached, unclaimed tier: one `season_claims` row per player, season, track and tier is inserted first, so a
tier pays once however often it is sent. Free-track tickets are earned (`season.free`); pass-track tickets
are bought (`season.paid`) and name the pass purchase, so a refund finds them. A pass bought late still
opens the tiers already reached. Claims stay open for a week after the end (`claimBy`). Tiers are kept by
position: never reorder or remove a tier while a season runs.

**Limited drops.** The stock is `items.max_supply` and `items.sold`, the same columns as the ticket shop,
behind the existing `items_supply_not_oversold` check. Opening a checkout takes the item's row lock,
refuses when `sold >= max_supply` (`409 sold_out`) and adds one to `sold` in the same transaction: a unit is
held while its buyer pays. The count on the page is `max_supply - sold`, held units included, so it never
shows a unit that cannot be bought. A drop is never listed in the ticket shop.

**Flow.**

1. `POST /api/v1/store/checkout {product, itemId?, adult: true}` checks the 18+ answer (stored as on
   `/plus`), refuses a load-test account, then **reserves** a `catalogue_purchases` row: `live_key`
   (`<user>:<product>`, unique, null once expired) makes one live purchase per player and product, and a
   drop's unit is taken. It then creates the Checkout Session with `metadata.purchase_id`, and
   `expires_at` 31 minutes on (Stripe's minimum is 30), which is also the hold's end. If Stripe fails, the
   reservation is let go and nothing is charged (`502`). Pressing Buy again while a checkout is open sends
   the player back to that same Checkout page. Until it is paid the purchase is **pending**, not bought:
   `GET /store` says so (`pending` on the starter pack, the pass and each drop), and the store page shows
   the offer with a note and a **Resume checkout** button that goes through this same path. While a
   checkout that brings an item is pending, that item cannot be bought in the ticket shop (`409
   checkout_open`), so the payment always gets the item it advertised.
2. The webhook settles a purchase from **Stripe's current view of its session**
   (`GET /v1/checkout/sessions/{id}`), under `pg_advisory_xact_lock` on the purchase and with the event id
   recorded in `stripe_events` in the same transaction, exactly as §5: a replay is skipped, two events at
   once run one after the other, a crash or a Stripe outage rolls back (`503`, Stripe retries). Paid
   (`status=complete`, `payment_status=paid`, including a delayed method's `async_payment_succeeded`):
   grant once, keyed `catalogue:<purchase id>` in the ledger and by the purchase on the inventory row.
   Expired, or `async_payment_failed`: let the hold go (a drop's unit is back on sale). Completed but not
   yet paid: wait. A paid purchase notifies the player (`catalogue.paid`: what was bought).
3. A timed pass (with the ban pass, every minute) settles any purchase still pending ten minutes after its
   hold ended by asking Stripe, so a hold never outlives its session if an event is lost. It takes up to 50
   a run, oldest first; one still waiting (a delayed payment) gets `check_after` ten minutes on and is
   skipped until then, so a page of waiting purchases never hides the ones behind it.
4. A session paid after its hold was let go cannot happen while Stripe honours `expires_at`; if it ever
   does, it is logged (`paid after its hold ended`) for a person to refund in Stripe.

**Refunds and disputes.** `charge.refunded` with `refunded: true` (a full refund) or any
`charge.dispute.created` finds the purchase by its PaymentIntent and, once, under the same lock:

- takes back the tickets the purchase granted (the starter pack's, and pass-track tickets claimed), as many
  as the balance holds (`catalogue.revoke`, keyed `catalogue:<purchase id>:revoke`); the rest is recorded
  as `unrecovered` on the purchase, because a balance never goes negative;
- removes the items it granted from the inventory and every slot; a drop's unit goes back on sale;
- marks the purchase `revoked` with the reason: a revoked pass claims nothing more, and the starter pack
  cannot be bought again;
- notifies the player (`catalogue.revoked`: refund or dispute, and the tickets removed).

**A reversal before settling.** Stripe can deliver the refund or dispute before the purchase is settled
(no purchase has that PaymentIntent yet). The reversal is then kept in `catalogue_reversals` (the
PaymentIntent, the reason, when), under an advisory lock on the PaymentIntent that settling also takes
before it grants. When the completion event or the timed pass later finds the session paid, it grants
nothing: the purchase is marked `revoked` with the payment recorded, a drop's unit goes back on sale, and
the player is told (`catalogue.revoked`, 0 tickets).

**What cannot be revoked:** tickets already spent (their count is recorded; what they bought stays), and
nothing is taken back on a **partial** refund. A refund or dispute that names no store purchase (an
Afterclass+ invoice) is recorded (its reversal row is never matched) and otherwise ignored: a refunded subscription follows Stripe's subscription status
(§5). Disputes are revoked when opened; a dispute later won by the seller is not regranted automatically.
A session event that arrives after a take-back changes nothing.

**Counts.** `GET /api/v1/staff/plus` also answers `catalogue`: starter packs, season passes and drops
paid and kept, and purchases revoked, by members of the admin's university; load-test accounts never count
(`realPlayer`).

**Setup.** Create one-time Prices (Product "Starter pack", "Season One pass", "First Edition"), put their
ids in `STRIPE_CATALOGUE_PRICES`, add the store's events to the webhook endpoint (§8) and restart: the log
lists the store prices it read.

## 12. Money gates (M6, ADR-0020)

Afterclass+ checkout (surface `plus`) and store checkout (surface `store`) sell only while their money gate
is approved (`docs/ECONOMY.md` §10). A gate is an AND with everything above: Stripe configured and a price
readable are still needed, so a gate never opens what Stripe setup keeps closed.

- **Closed `plus`:** `POST /plus/checkout` answers `503` ("not open"; nothing is charged). `GET /plus`
  answers `open: false` and `price: null`, so the page shows "Subscriptions are not open yet" and no
  Subscribe button. A subscriber keeps Plus, its tickets each paid month, the Manage subscription portal and
  their renewals: the gate stops new subscriptions only.
- **Closed `store`:** `POST /store/checkout` answers `503`. `GET /store` gives no price to the starter pack,
  the season pass or any drop, so the page shows "Nothing is on sale right now". The free track, claims of
  pass tiers already paid for, and what was bought are unchanged.
- **The homepage card's offers** (ADR-0023): Afterclass+ and the store are offered on the "what next" card
  only while their gate is open (and, for Afterclass+, checkout is configured and the player is not a
  member). The card carries no price; it links to `/plus` or `/store`, which show it and ask for 18+.
- **Never gated:** the webhook (purchases, renewals, refunds and disputes keep settling), the timed sweep
  (held purchases settle; banned players' billing is cancelled) and the portal.
- **Checkouts already open:** a revoke refuses new checkouts only. A Checkout page opened before it can
  still be paid (store: until its 31-minute hold ends; Afterclass+: Stripe's default 24-hour expiry), and the
  webhook grants it. To stop one sooner, expire that Checkout Session in Stripe.
- **On deploy:** the migration records both as approved with evidence `pre-gate launch` and reason
  `live before M6`, so nothing changes. An admin can revoke either from the staff desk (Money gates) and
  reopen it with an active-user count or an experiment grade, approved by a second admin.

## 13. Invoicing a shop

A sponsor placement can be billed by invoice (`SPONSORS.md` §12). It is the one thing here that is not a Checkout sale: Afterclass is the seller, Stripe Invoicing sends the invoice by email and collects it on its hosted page, and nothing is charged automatically.

- **Calls.** `POST /v1/customers` (the shop's name and billing email, kept at Stripe only), `POST /v1/invoices` (`collection_method=send_invoice`, `days_until_due`, `auto_advance=false`, the refund terms as `footer`, `metadata[sponsor_invoice_id]`, `automatic_tax[enabled]` from `STRIPE_SPONSOR_INVOICE_TAX`), `POST /v1/invoiceitems` (one line), `POST /v1/invoices/{id}/finalize`, `POST /v1/invoices/{id}/send`; `POST …/void` or `DELETE` to call one off. Each write carries an `Idempotency-Key` made from our invoice id and the step.
- **Paid.** Only the webhook marks an invoice paid, after reading it from Stripe (§5). A placement billed by invoice serves nothing before that.
- **Setup the owner does.** The API key needs write access to Customers, Invoices and Invoice Items. The webhook endpoint (§8 step 3) also sends `invoice.voided` and `invoice.marked_uncollectible` (`invoice.paid` is already on it). Decide sales tax and set `STRIPE_SPONSOR_INVOICE_TAX`; `stripe` needs Stripe Tax turned on. Invoice branding (name, logo, support address) is Settings > Business > Branding.
- **Not MRR.** A shop's payment is gross revenue only (`ANALYTICS.md` §14).

## 14. A shop's plan

A shop keeps its discount code in the game by a plan, paid by the month or the year (`SPONSORS.md` §14). It is a Stripe subscription with Afterclass as the seller, started on Stripe Checkout. It is not Managed Payments (§2), which covers sales to players.

- **The price is a setting.** `STRIPE_PRICE_SHOP_MONTHLY` and `STRIPE_PRICE_SHOP_YEARLY` name two recurring Prices. No amount is written in the code: `GET /api/v1/partners/plans` reads each Price from Stripe (kept ten minutes) and a Price that is missing, one-time or at the wrong interval is not sold. Changing what new shops pay is making a new Price and changing the setting; a running plan keeps the Price it started on.
- **Calls.** `POST /v1/checkout/sessions` (`mode=subscription`, the shop's customer, one line, `metadata[sponsor_plan_id]` on the session and on `subscription_data`, `automatic_tax[enabled]` from `STRIPE_SPONSOR_INVOICE_TAX`), `GET /v1/subscriptions/{id}` with `latest_invoice` expanded, `POST /v1/subscriptions/{id}` (`pause_collection[behavior]=void` with `resumes_at`, or cleared; `cancel_at_period_end`), `DELETE /v1/subscriptions/{id}` (the operator ending one now, or a shop cancelling after a failed renewal), `POST /v1/billing_portal/sessions`.
- **Paid.** Only the webhook (§5) and our own calls' answers store a plan, always as Stripe has it. Events about a subscription or invoice that carries `sponsor_plan_id`, or whose subscription is already a plan's, go to the plan and never to Afterclass+. The code is on to the end of the last period whose invoice Stripe says is paid, plus three days while a failed renewal is being retried. Returning from Checkout marks nothing.
- **Setup the owner does.** Make the two Prices and set the two settings. The API key also needs write access to Checkout Sessions, Subscriptions and Customer portal sessions. The webhook endpoint already sends `customer.subscription.created`, `.updated`, `.deleted`, `invoice.paid` and `invoice.payment_failed` for Afterclass+; a plan uses the same ones. The customer portal must let a customer update a payment method and see invoices; cancelling and pausing are done on the shop's own page, so the portal need not offer them. For a yearly plan, turn on Stripe's renewal reminder email (Settings, Billing, Subscriptions and emails).
- **Not MRR.** A shop's payment is gross revenue only (`ANALYTICS.md` §14), as an invoice's is.

## 15. The money ledger (ADR-0033)

Every payment received or taken back is one row in `money_events`, so there is one list of money over time and each payment can be tied to the offer its payer was shown.

- **Posted from the records, by the timed pass.** Every five minutes one statement posts what the four record tables say was paid and has no event yet. The webhook (§5) is unchanged and nothing is written on a request. `(source, kind, ref)` is unique, so running it again posts nothing.
- **Sources.** `plus`: each period of an `active` subscription; a renewal once it began two hours ago (it is `active` for about an hour before Stripe takes the payment; one that fails is `past_due` by then), a first period at once. `store`: a purchase with `paid_at`, and a negative `reversed` event once it has `revoked_at`. `shop_invoice`: an invoice with status `paid`. `shop_plan`: each period of an `active` plan whose `live_until` equals its `period_end`.
- **Amounts** are what the record holds: cents as charged, in the currency charged, before Stripe's fees and tax. Currencies are never added together.
- **The offer it followed.** A player's payment carries the homepage offer (`plus_offer` or `store_offer`, ADR-0021) they were last shown in the 24 hours before, and the policy that chose it. A refund carries its payment's offer, copied from the payment's event. This is a window, not proof of cause.
- **Left out.** Load-test accounts. A paid period whose subscription stopped being `active` before it was posted (ADR-0033 §3). Partial refunds and Afterclass+ refunds, which no record holds. Stripe's reports are the books; this is for scoring choices.
- **Read.** `GET /api/v1/staff/money` (admin): totals by source and currency, and `audit`: how many payments on record have no event (`missing`, above zero only until the next pass) and how many store or invoice events no longer match a record (`extra`, which should be zero), for the same campus as the totals.
- **Tests.** `platform-money.integration.test.ts` (posting once, refunds, settling, load-test accounts, the offer window, campus scope, the ledger adding up to the records) and `money-rules.test.ts`.

## 16. The leak finder (ADR-0038)

`GET /api/v1/staff/leaks` lists money that nearly came in and did not, from the same records as the ledger. One read, no writes, totals only.

| Leak | Counted when | Price |
| --- | --- | --- |
| `plus_failing` | a subscription is `past_due` | what it renews at |
| `plus_leaving` | it is paid up and set to end | what it renews at |
| `plus_quiet` | it is active, two weeks old or more, and its player has not been here for 14 days | what it renews at |
| `plus_unpaid` | a checkout was opened 1 to 28 days ago and no subscription followed | what Afterclass+ sells for now |
| `plus_ended` | a member's last subscription ended in the last 90 days and they have none | what it renewed at |
| `store_unpaid` | a store checkout ran out in the last 28 days and the player has not bought that product since | what the product last sold for |
| `shop_failing`, `shop_leaving` | a shop's plan is `past_due`, or active and set to end | what it renews at |
| `shop_overdue` | a sent invoice is past its due day and not paid or void | its amount |
| `shop_unopened` | a plan was opened for a shop over 3 days ago and never paid | none on record |

- **Once each.** A player with several unpaid checkouts for one product, or several ended subscriptions, is one, at the last. A member who left and then opened a checkout is `plus_unpaid` only.
- **What comes back** is measured for four of them, over losses too old to still be a lead and at most a year old: store checkouts later paid, ended members who subscribed again, and, from the save and win back rows (`NOTIFICATIONS.md` §15, message or not), members leaving and Afterclass+ checkouts left who paid within 28 days. The rest are held (`worth` null) until something records what came of them.
- **Left out:** load-test, deleted and banned accounts, players who said they are under 18, currencies other than US dollars.
- **Tests.** `platform-leaks.integration.test.ts` and `leaks-rules.test.ts`.

## 17. The money board (ADR-0040)

`GET /api/v1/staff/board` gathers the ledger, the leak finder, the brain and the judge into facts, and `/admin/board` draws them. Nothing is written, nobody is named, load-test accounts are left out. `days` is 1 to 90 (default 30). An answer is used again for a minute.

| Section | What it holds | From |
|---|---|---|
| `money` | net per source and currency; per player who played; how many paid; whether ledger and records agree | `money_events`, `active_days` |
| `why` | each source against the same number of days before: payments, average payment, money taken back | `money_events` |
| `features` | what the players who opened a feature paid for anything, per player, over 28 days at most | `sittings`, `money_events` |
| `offers` | each homepage offer in player-days, and the payments within 24 hours of it | `decisions`, `money_events` |
| `leaks` | §16 | the leak finder |
| `brain` | its picks over the last day, and what it expected from them | `decisions.thought` |
| `tests` | each judged experiment with its dates, range and winner, once read; for the operator only | `experiment_reads` |
| `gaps` | what no record can answer | nothing |

- **Kinds.** `live` is counted. `test` is money taken while the Stripe key is a test key. `guess` is a forecast. `unmeasured` has no number.
- **Small groups.** A feature opened by fewer than 10 players shows no money. Players under 18 have no account on their visits, so they are in no feature's money.
- **Ask.** `POST /api/v1/staff/board/ask` with `{ question }` (200 characters) answers from the facts only (`UCOMPUTE.md` §3a).
- **Tests.** `board-rules.test.ts`, `platform-board.integration.test.ts`, `desk-board.test.tsx`.

## Document control

- **Grounded in:** ADR-0013, ADR-0015; Stripe's documentation for Managed Payments, Checkout Sessions,
  the Customer Portal and manual webhook signature verification (read 2026-12-06).
- **Changes with:** ADR-0020 (money gates); `TERMS.md` §6a, §6b and `/terms`; `PRIVACY.md` and `/privacy`; `API.md`; `ECONOMY.md`;
  `OPERATIONS.md` §9c.
