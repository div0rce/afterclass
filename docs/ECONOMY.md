# Afterclass: The Ticket Economy

Tickets are the one currency of Afterclass. Players earn them by playing and spend them on cosmetics.
This document says where tickets come from, where they go, how every movement is recorded, and what
staff can do. Endpoints are listed in `API.md` §12.1.

## 1. What tickets are, and are not

- **Tickets have no cash value.** They cannot be bought, sold, or cashed out, and they move between
  players only as market settlement (ADR-0014, `WORKSHOP.md` §8): a buyer pays a listing's price and
  its seller gets it less the house fee, in one transaction. No gift, tip or direct transfer exists.
- **No payment code path exists.** There is no price in money anywhere in the schema, no payment
  provider, no checkout route. `402` is never returned. An integration test posts to the obvious
  guesses (deposit, top-up, withdraw, transfer, checkout) and expects `404` and unchanged balances.
- **Tickets buy cosmetics and streak freezes only.** Nothing in the shop changes a rule of play
  (ADR-0011). A freeze protects a streak count and nothing else (`RETENTION.md`).
- **The server decides everything.** A client sends an item id and a key; it never sends a balance,
  an amount to earn, or a price to charge. `expectedPrice` on a purchase can only cause a refusal.

### Decided, not built

These are approved and will change this document in the PR that ships each one. Until then the
rules above describe the running system.

- **Money (ADR-0013).** Afterclass+ (`PAYMENTS.md` §1 to §10) and the store's starter pack, season
  pass and limited drops (`PAYMENTS.md` §11) are built. Cosmetics, streak freezes, a starter pack and a season pass may
  be sold for money; Afterclass+, the starter pack and the season pass may include tickets. No
  standalone ticket pack. Tickets that came with a paid product are recorded as bought and can never
  open a random reward; random rewards open with earned tickets only. Selling a streak freeze for money
  waits for checkout; buying one with tickets is built (§2, `RETENTION.md`).
  Checkout records an 18+ attestation. The no-payment-route test above is replaced by the checkout
  PR, not before.
- **Rewarded ads (ADR-0013).** Watching an ad by choice may pay tickets, through the ledger, as an
  earned source with its own kind and cap.
- Every price, count and deadline these show follows ADR-0015.

## 2. Sources and sinks

Every amount lives in one table, `DEFAULT_REWARDS` in `apps/api/src/platform/rewards.ts`. To change
one without a rebuild, point `AFTERCLASS_REWARDS_FILE` at a JSON file holding only the keys to
override and restart the API. A file that cannot be read falls back to the defaults with a warning.

### Sources

| Source | Ledger kind | Default | Key in the reward table |
| --- | --- | --- | --- |
| A pixel placed on Quad | `quad.place` | 5 | `quad.placement` |
| First pixel of the UTC day on Quad | `quad.first_of_day` | 20 | `quad.firstOfDay` |
| Daily cap on the two rows above together | (limit, not an entry) | 150 | `quad.dailyCap` |
| An achievement unlocked | `achievement` | 25 to 500, set on each achievement; paid once, keyed `ach:<id>` | — (`apps/api/src/platform/achievements.ts`, `ACHIEVEMENTS.md`) |
| A community item of yours is bought | `creator.sale` | 70% of the price, rounded down | `creator.shareBps` (7000) |
| Your market listing is bought (another player's tickets, not new ones) | `market.sale` | the price less the house fee | — (`market.feeBps`, `WORKSHOP.md` §8) |
| Finishing or skipping first run, once | `onboarding` | 150 | `onboarding` |
| Finishing a game's tutorial, once per version | `tutorial` | 50 | `tutorial` |
| A friend you invited plays for the first time | `referral.platform` | 200 | `referral.referrer` |
| Your own first play, if you joined through a link | `referral.welcome` | 100 | `referral.referred` |
| A student you brought, as a campus ambassador, plays before the term ends (on top of `referral.platform`) | `ambassador.signup` | 100, at most 50 a term | `ambassador.tickets`, `ambassador.termCap` (`AMBASSADORS.md` §5) |
| Lifetime invite milestones | `referral.milestone` | 100, 300, 1,000, 2,500 at 1, 3, 10, 25 friends | `referral.milestones` |
| A game's invite goal, once per season | `referral.game` | 150 | `referral.gameTickets` |
| A prize in a free event | `event.prize` | set per finishing place on each event by an admin, up to 100,000 a player | — (`EVENTS.md` §6) |
| A daily task reached, once per task per campus day | `streak.daily` | 5 to 20 by task; three drawn a day from a pool of six, 50 a day at most (140 before the spring retune, so the daily game is the day's main earner) | `retention.dailies`, `retention.dailiesPerDay` |
| Finishing the daily game, once per campus day | `daily.play` | 30 | `daily.play` (`DAILY.md` §4) |
| The daily game's score, when the day settles | `daily.score` | up to 20, in proportion to the score out of 500 | `daily.scoreMax` |
| A household chore, to each roommate who did it, once each time it comes round, three a campus day | `household.chore` | 10 | `household.chore`, `household.choresPerDay` (`HOUSEHOLD.md` §3) |
| A play of any game while the player's household has its whole-week bonus, on top of what the play paid | `household.buff` | 10%, for 7 days | `household.buffPercent`, `household.buffDays` |
| First play 7 or more campus days after the last one, once per absence, at most every 30 days | `streak.comeback` | 150 | `retention.comeback`, `retention.comebackAfterDays`, `retention.comebackCooldownDays` |
| A paid month of Afterclass+, once per billing period (bought, not earned: it can never open a random reward, ADR-0013 §2 item 8) | `plus.grant` | 500 | `plus.tickets` (`PAYMENTS.md` §5) |
| A season tier on the free track, claimed once (earned) | `season.free` | set per tier | `season.free` (`PAYMENTS.md` §11) |
| A season tier on the pass track, claimed once with a paid pass (bought: refers to the pass purchase) | `season.paid` | set per tier | `season.paid` |
| The starter pack, once per account (bought) | `catalogue.starter` | 500 | `starter.tickets` |
| Staff grant | `adjustment` | any, up to 100,000 a time | — |
| Refund of a purchase | `shop.refund` | what was paid | — |

Play is paid by `payForPlay` in `apps/api/src/platform/play.ts`, a follow-up that runs once for each
play a game reports. A game is paid only if it has a row in the `PAY` table there; adding a game is
adding a row. An amount set to `0` turns that source off. A payment that would cross the daily cap
is cut down to what is left of the cap; at the cap nothing is recorded. The day is the UTC day of
the play itself, not of the moment the server got round to paying it.

First run and tutorials are paid by `apps/api/src/platform/onboarding.ts` and invites by
`packages/db/src/platform/invites.ts` (`INVITES.md` §3 and §4). Both call `applyLedger` with a key
that names the payment, so each is paid once, and neither is counted against the daily cap. The
milestone items (`frm_ringleader`, `ttl_headliner`, `bnr_marquee`) and the ambassador frame (`frm_ambassador`) are catalog items with no price,
added to the inventory with source `reward`. The reward table also holds the amount for phone
verification, paid by the part of the platform that owns that flow, through the same ledger.

Dailies and the comeback bonus are paid by `trackStreak` in `apps/api/src/platform/streaks.ts`, a
follow-up to each play, in the same transaction that moves the player's streak. They are not counted
against the play cap. Their rules, days and timings are in `RETENTION.md`.

### Sinks

| Sink | Ledger kind | Amount |
| --- | --- | --- |
| Buying an item in the shop | `shop.purchase` | the item's price |
| Founding a guild | `guild.create` | `guild.createCost` (100) |
| Buying a listing on the market (`POST /api/v1/market/buy`) | `market.buy` | the listing's price; all but the house fee goes to the seller as `market.sale` |
| The market's house fee | (no entry: the difference between `market.buy` and `market.sale`, recorded on the listing as `fee`) | `market.feeBps` of the price, rounded up (1000 = 10%), fixed when the listing is made |
| Buying a streak freeze (`POST /api/v1/streak/freezes`) | `streak.freeze` | `retention.freezePrice` (200); refused before any charge when the player holds `retention.maxFreezes` (2) |
| A store purchase refunded in full or disputed: what it granted, as far as the balance goes | `catalogue.revoke` | up to the tickets the purchase granted; the rest is recorded as `unrecovered` on the purchase (`PAYMENTS.md` §11) |
| Staff removal | `adjustment` | any, never below a zero balance |

### The catalog

First-party items are listed in `apps/api/src/platform/catalog.ts` and written to the `items` table
each time the API starts (`shop catalog synced` in the log). If that write fails the API still
serves, with the items it already had. A price of `null` means the item is earned, not sold; a price
of `0` is free and is claimed with the same purchase call.

## 3. The ledger

`ledger_entries` is the record of every ticket that ever moved. `wallets` holds each player's
current balance and lifetime earnings and is always equal to the sum of that player's entries.

| Guarantee | How it is kept |
| --- | --- |
| Every movement is recorded | A balance only changes inside `applyLedger` (`packages/db/src/platform/economy.ts`), which updates the wallet and appends the entry in one transaction. |
| Entries are never edited or removed | A database trigger rejects `UPDATE` and `DELETE` on `ledger_entries`. A mistake is corrected by a new entry. |
| No negative balance | `applyLedger` refuses a spend larger than the balance, and `wallets` has a `CHECK (balance >= 0)` behind it. |
| Nothing is applied twice | Each entry carries an idempotency key, unique per player. A second call with the same key returns the first result and writes nothing. |
| No race between two requests | The wallet row is locked for the length of the transaction. A purchase, and a market buy, lock the item row first, then the wallets in id order, so two purchases cannot deadlock or oversell and two buyers cannot both take one listing. |
| A total order per wallet | Each entry is stamped strictly after the wallet's previous one, and records the balance after it. History pages by `(createdAt, id)`. |

Each entry holds: the player, the signed amount, the balance after it, a kind, the idempotency key,
what it refers to (`refType`, `refId`) and a short memo shown in the player's history.

## 4. Idempotency keys

| Entry | Key | Effect |
| --- | --- | --- |
| Pay for a play | `play:<play key>` (Quad: `play:quad:<canvas>:<sequence>`) | One payment per placement, however often it is reported. |
| First of the day | `first:<game>:<YYYY-MM-DD>` | One bonus per game per UTC day. |
| Purchase | `buy:<item>:<Idempotency-Key header>` | A retried request charges once and returns the first answer. The key is also kept on the inventory row. |
| Creator's share | `sale:<item>:<buyer>` | A creator is paid once per item and buyer, even if the buyer is refunded and buys again. |
| Refund | `refund:<item>:<purchase key>` | A purchase is refunded at most once. |
| Staff adjustment | `adjust:<staff member>:<Idempotency-Key header>` | A double-clicked grant lands once. |
| Founding a guild | `guild:create:<guild>` | One charge per guild. |
| Daily task | `daily:<campus day>:<goal>` | One payment per task per campus day, however often the plays that reach it are reported or race. |
| Daily game | `dailygame:play:<campus day>`, `dailygame:score:<campus day>` | One payment for playing and one for the score per player per campus day, however often the finish or the settle is repeated. |
| Household chore | `chore:<turn>` | One payment per person each time a chore comes round, however often it is ticked. |
| Whole-week bonus | `buff:<the play's own key>` | One bonus per paid play. |
| Comeback bonus | `comeback:<last day played before the absence>` | One bonus per absence. The streak row also records the day it was paid, which enforces the 30-day spacing. |
| Streak freeze | `freeze:<Idempotency-Key header>` | A retried purchase charges once and answers with the first balance. |
| Afterclass+ month | `plus:grant:<Stripe subscription id>:<period start, ISO>` | One grant per paid billing period, however many Stripe events mention it or retry. |
| Ambassador bonus | `ambassador:signup:<invited user id>` | One bonus per student brought in, however their first plays race. |
| Market buy | `market:buy:<Idempotency-Key header>` | A retried buy charges once and answers with the first result. |
| Market sale | `market:sale:<listing>` | A listing pays its seller once. |
| Starter pack tickets | `catalogue:<purchase id>` | One grant per paid purchase, however many Stripe events mention it or race. |
| Store take-back | `catalogue:<purchase id>:revoke` | One take-back per purchase, whatever refund and dispute events arrive. |
| Season tier | `season:<season>:<free or paid>:<tier>` | One payment per tier and track; a `season_claims` row makes the item once too. |
| Event prize | `event:<event>:<entry>` | One prize per player per entry, however often results are made final. A guild entry pays each member of its roster under the same key. |

## 5. Buying

`POST /api/v1/shop/{itemId}/buy` with an `Idempotency-Key` header. In one transaction:

1. Lock the item. Unknown, another university's, or never published: `404`.
2. If the player already owns it through this same key, return the first answer (`201`). Owned any
   other way: `409 owned`.
3. Retired, removed or past its closing time: `410`. Earned-only: `409 earned_only`. Price differs
   from `expectedPrice`: `409 price_changed` with the current price. None left: `409 sold_out`.
4. Lock the wallets and charge. Too few tickets: `409 insufficient` with `balance` and `price`.
5. Add the item to the inventory, count it against the supply, and pay the creator's share if the
   item is a community item made by someone else.

A refused purchase writes nothing at all, so the same key can be sent again once the player can
afford the item. A key that paid for a purchase which was later refunded answers `409 refunded`;
buying again takes a new key.

## 6. The locker

A player owns items and wears at most one per slot: frame, banner, title, and one reticle
per game. `PUT /api/v1/locker/equipped/{slot}` wears an owned item of the right kind;
`DELETE` takes it off. Collectibles are kept, not worn; a guild emblem is flown by a guild, not a
player. Items removed by moderation leave the locker and every card. Retired items stay owned and
wearable. The server sends each item's slot, so no client carries its own slot table.

## 7. What staff can do

All three need the `admin` role and act only on players of the staff member's own university.
Moderators cannot use them.

| Action | Endpoint | Recorded as |
| --- | --- | --- |
| Give or take tickets | `POST /api/v1/staff/tickets` | An `adjustment` entry naming the staff member (`refType: staff`) with the reason as its memo. A reason is required; taking more than the balance is refused. |
| Refund a purchase | `POST /api/v1/staff/refunds` | A `shop.refund` entry for exactly what was paid, naming the staff member and the reason. The item leaves the inventory and every slot, and goes back into the supply. |
| Read a player's ledger | `GET /api/v1/staff/ledger?handle=` | Nothing; it is a read. Lines made by staff show who made them. |

Only bought items can be refunded: a granted item is `409 not_bought`, a free one `409 nothing_paid`.
A creator keeps the share already paid on a refunded sale; taking it back is a separate adjustment
with its own reason.

Community items reach the shop through the workshop's review queue, and staff can take one down
again, with or without refunding its buyers (`WORKSHOP.md` §4, §5). The creator's dashboard reads
units sold and tickets earned straight from the `creator.sale` lines of this ledger.

## 8. Known limits

- A refunded guild emblem stays on a guild that is already flying it.
- A reticle can be worn but Quad's game screen does not draw it yet.
- The staff endpoints are rate limited per staff account. An adjustment and a refund each also leave
  a line in `staff_actions` (`tickets.adjust`, `tickets.refund`) for the staff desk's activity list,
  in the same transaction as the ledger entry. A replayed adjustment or a refused refund writes none.
- Lifetime earnings count every credit, including refunds and staff grants.

## 9. The prestige ladder

A cosmetic rank for tickets spent in Afterclass: every `shop.purchase`, `streak.freeze` and `guild.create`
entry, less every `shop.refund` (`SPEND_KINDS`, `packages/db/src/platform/catalogue.ts`). Nothing is
stored: the rank is worked out from the ledger when a profile is read. Ranks (`PRESTIGE_RANKS`,
`packages/core/src/platform/catalogue.ts`):

| Rank | Tickets spent |
| --- | --- |
| Regular | 1,000 |
| Patron | 5,000 |
| Benefactor | 15,000 |
| Headliner | 40,000 |
| Legend | 100,000 |

It is shown on the profile (`PlayerProfile.prestige`): others see the rank's name once one is reached, on
the same terms as the rest of the profile; the owner also sees the amount spent and the next rank. Money
never buys a rank directly: only tickets spent count, and a rank changes nothing in any game. Tickets that
came with a paid product spend like any other, so they count once spent.

## 10. Money gates (M6, ADR-0020)

Every surface that takes money or sells for it is off until a recorded approval with evidence says it may
be on. The surfaces (`MONEY_SURFACES`, `packages/core/src/platform/money-gates.ts`):

| Surface | What it gates | Closed, it answers |
| --- | --- | --- |
| `plus` | Afterclass+ checkout | `503` on checkout; the page shows no price or Subscribe button (`PAYMENTS.md` §12) |
| `store` | Store checkout: starter pack, season pass, drops | `503` on checkout; no prices, so no Buy buttons (`PAYMENTS.md` §12) |
| `market` | The Workshop market (tickets only) | `404` on every player market route, as with `market.open` 0; the page says the market is not open. Listings stay and return when it reopens; staff market routes stay |
| `sponsors` | Sponsor placements going live | House lines only; a placement's click link `404` (`SPONSORS.md` §7) |
| `ads` | Reserved: no ad surface exists | The first one must check this gate |

**The table.** `money_gates` holds one row per surface: its state (`proposed`, `approved`, `revoked`), the
evidence (`active-users` with a count above zero and its source, or `experiment` with an id and a grade),
the reason, who proposed and approved it and when, and who revoked it and when. A surface is open only
while its row is `approved`. CHECK constraints refuse a row without its evidence, an approval by the
proposer, an approved row without an approver, and a revoked row without who and when.

**Who decides.** Admins (and the operator), in the staff desk's Money gates room or through
`/api/v1/staff/money-gates` (`API.md`). One admin proposes with evidence and a reason; a different admin
approves (the two-person rule of sponsor placements), naming the proposal they read by its `proposedAt`, so a
newer proposal made meanwhile is refused rather than approved unseen. Any admin revokes, with a reason, at once. An open gate
is revoked before new evidence is recorded. Each step writes `money_gate.propose`, `money_gate.approve` or
`money_gate.revoke` to `staff_actions` in the same transaction, platform-wide, with the evidence and reason;
the room shows the latest 50.

**Never gated.** Stripe's webhook, refunds and disputes, the timed sweep, the subscription portal, perks
already paid for, and things already bought or owned. A gate stops new sales only. A Stripe Checkout page
opened before a revoke can still be paid (a store checkout lapses after 31 minutes, an Afterclass+ one after
Stripe's default 24 hours), and the webhook grants it as usual: revoking stops new checkouts, not ones already
open.

**Already live (`pre-gate launch`).** The M6 migration (`20261223164200_money_gates`) records `plus`,
`store`, `market` and `sponsors` as approved, with evidence kind `pre-gate launch` and reason
`live before M6`, so production behaves the same after the deploy. Each surface still needs its own switch
(Stripe keys and prices, `market.open`), so these rows open nothing that was closed. `ads` has no row. The
owner can revoke any of them, and reopen it with real evidence.

## Document Control

- **Path:** `docs/ECONOMY.md`
- **Purpose:** The ticket economy as built: sources, sinks, the ledger and its guarantees, purchase and refund flows, staff tools.
- **Dependencies:** `API.md`, `DATABASE.md`, `RETENTION.md`, `PLATFORM_MANIFEST.md` (section E), ADR-0011, ADR-0013, ADR-0014, ADR-0015, ADR-0020.
