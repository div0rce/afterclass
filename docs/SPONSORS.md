# Sponsor and House Slots

Labelled "Presented by" sponsorship on Afterclass (ADR-0013 §2 item 5, ADR-0015). A slot is one line on a page, or one card in the feed's fixed sponsor slots (§11). While a sponsor's approved placement is in its window the line says **Sponsored · Presented by &lt;sponsor&gt;**. Otherwise it is a **From Afterclass** house line that points at one of our own pages. A slot is never empty and never unlabelled.

Code: `packages/core/src/platform/sponsors.ts` (slots, categories, the banned list, window states, house lines, contracts), `packages/db/src/platform/sponsors.ts` (storage and counts), `apps/api/src/platform/sponsors.ts` (routes), `apps/web/src/platform/sponsor-line.tsx` + `sponsor.css` (the line), `apps/web/src/platform/desk-sponsors.tsx` (the staff room at `/admin/sponsors`: placements, how often a deal can be used, the monthly report), `apps/web/src/platform/shop-deal.tsx` + `shop-deal.css` (a deal in use, §9.1; in the iPhone app `apps/ios/Afterclass/Deals.swift`, held to the site by `native-deals.test.tsx`). Sponsored cards in the feed (§11): `packages/core/src/feed/sponsor.ts`, `apps/api/src/platform/feed-sponsor.ts`, `apps/web/src/platform/feed-sponsor.tsx` + `feed-sponsor.css`. Billing (§12): the invoice calls in `apps/api/src/platform/stripe.ts`, the webhook in `plus.ts`. Tests: `apps/api/src/platform/sponsors.test.ts`, `feed-sponsor-rules.test.ts`, `stripe.test.ts`, `apps/api/src/__tests__/platform-sponsor-feed.integration.test.ts`, `apps/web/src/platform/feed-sponsor.test.tsx`, `apps/api/src/__tests__/platform-sponsors.integration.test.ts`, `apps/api/src/__tests__/platform-coupons.integration.test.ts`, `apps/web/src/platform/sponsor-line.test.tsx`, `apps/web/src/platform/shop-deal.test.tsx`. The public partners page and media kit (§8): `apps/web/src/platform/partners.tsx` + `partners.css`, tested by `apps/web/src/platform/partners.test.tsx` and `apps/api/src/__tests__/platform-partners.integration.test.ts`.

## 1. Slots

| Slot | Where | Who can see a sponsor in it |
| --- | --- | --- |
| `game` | The arcade, right under the week's game (the homepage hero) and outside its card | Signed out: placements for every campus. Signed in: those plus their own campus's |
| `event` | One event's page, under its crumbs. A placement names the event by its address (`/events/<slug>`) | Signed-in players at that event's campus (events are campus-only) |
| `feed` | A card in the feed's fixed sponsor slots (§11) | Signed-in players at the placement's campus, or every campus. Never an Afterclass+ member |

A line is drawn as a ticket stub (`sponsor.css`, classes `ac-slot*`): a coloured end that carries the label, a perforation, then the words and one key. It lies flat where there is room and stands upright in a narrow column, and a coupon rides under a second perforation. The label is on the ticket in every form.

The page asks for its line in the browser (`POST /api/v1/slots/{slot}`, `{event}` for an event). The server picks a live placement for that slot and viewer, or the day's house line. Two placements live in the same slot at once share it, one picked at random per view. Nothing about the viewer other than their campus decides which line they get.

## 2. The pipeline

Clean-room, after the owner's ops pattern: nothing is published until a review status says approved, set by someone other than its author.

| Stored status | Shown as | Meaning |
| --- | --- | --- |
| `draft` | Draft | Written by one admin. Shows nowhere. |
| `approved` | Scheduled / Live / Ended / Waiting for payment | A **second** admin approved it. Live while `starts_at <= now < ends_at`; scheduled before, ended after. No job flips it: the window is read at every request. A placement billed by invoice (§12) is **Waiting for payment**, and serves nothing, until Stripe says its invoice is paid. |
| `ended` | Ended | Pulled early by an admin, with a reason, or a draft thrown away. Cannot come back; its counts are kept. |

- **Two-person rule.** Whoever made a placement can never approve it: the API answers `409`, and the database refuses it (`sponsor_placements_reviewer_check`). Approval is an admin of the placement's campus; a placement for every campus is the operator's to make and approve.
- Admins only (`requireStaff(…, 'admin')`); moderators get `403`. An admin places on their own campus; the operator may name a campus or leave it empty for every campus. An event placement needs a campus, and the event must exist there.
- A placement cannot be edited. To change one, end it and write a new draft, which needs its own approval.
- Every create, approve and end is on the staff record (`sponsor.create`, `sponsor.placement.create`, `sponsor.placement.approve`, `sponsor.placement.end`).

## 3. What we accept

- **A required category** from a fixed list (`SPONSOR_CATEGORIES`): food and drink (no alcohol), retail, tech, education, campus clubs, local services, entertainment, fitness, jobs, other.
- **Never:** alcohol; gambling, betting and real-money wagering; crypto and NFTs; paid loot boxes and paid random rewards. A banned category is refused by name, by the API (`422`) and by the database (`sponsors_category_check`, which lists only the allowed ones). The sponsor's name, notes, the line and the link are also checked for words that point at a banned category ("brewery", "casino", "sportsbook", "bitcoin", …), at creation and again at approval.
- **The line:** 3 to 140 characters, after "Presented by &lt;name&gt;".
- **A deal (optional):** 3 to 80 characters, like "20% off", with a minimum order from $1 to $500 that the owner picks. Checked for banned words like the line, and approved with it (§9).
- **The link:** an `https` address on a named host, no credentials in it.
- **An image (optional):** only a file of ours under `/sponsors/` (`apps/web/public/sponsors/<name>.png|jpg|webp|svg`, added by a PR). A third-party image URL is refused, so a sponsor's server never sees who looked. Files under `/sponsors/` are static and served as they are. A shop's logo (§15) follows the same rule.
- No contact details are stored for a sponsor: a business name, its category and staff notes only. The address a shop's invoice goes to is given to Stripe and kept there, never here (§12).

## 4. Counts

True counts, aggregate only, in the growth day counters (`daily_counters`, `ANALYTICS.md` §13):

| Metric | When | Row |
| --- | --- | --- |
| `sponsor_view` | The server returned a line to a page (`POST /slots/{slot}`), one per request. For a feed card: the card was half on screen for a second (§11), once per card | The viewer's campus (`''` signed out), key = the placement id, or `house.<id>` for a house line |
| `sponsor_click` | `GET /api/v1/slots/go/{id}`, counted, then `302` to the sponsor's link (or the house line's page) | The same |
| `coupon_claim` | A player took a deal (§9); asking again for the one they hold is not another | The player's campus, key = the placement id |
| `coupon_redeem` | A player activated a shop's deal (§9.1), once per use. It is not proof that anyone paid | The player's campus, key = the placement id |
| `drop_visit` | A player claimed a drop that names a shop (§13), once per player and drop | The player's campus, key = the drop id |
| `drop_repeat` | The same, when that player had already claimed another drop of the same shop | The same |

- **Which day.** Each count is filed under the calendar day at the campus of its row, in that campus's time zone (`timeZone` in `packages/config/src/tenants.ts`; a campus that names none, and a signed-out view, use UTC). So 23:30 on 31 December in New Brunswick is December's, though it is already January in UTC. Counts written before coupons shipped used the UTC day for every row.

- Who saw or clicked is never stored: no account, IP or device id. A signed-in load-test account (`isSynthetic`) is shown the line but adds nothing.
- A click outside the placement's window (a page left open) goes home, uncounted. A draft's link is `404`.
- The redirect sends `Referrer-Policy: no-referrer`; the link carries `rel="sponsored noopener noreferrer"`. The sponsor learns nothing about the player or the page.
- 300 views and 60 clicks an hour per address (`slot-views`, `slot-clicks`); past that, it is a script.
- Staff see each placement's total views, clicks, deals taken and deals activated, and each house line's views and clicks, in the Sponsors room. A sponsor is told its settled months (§16).
- A view is the line arriving in the browser, not a guarantee it was looked at; a blocked script is none.

## 5. Sponsorships are not ads

Afterclass+ subscribers will see **no ads** (ADR-0013). A "Presented by" line is a **sponsorship**, not an ad: one labelled line naming who pays for the game card or event, with no tracking, no third-party code and no data about the player. So the default is that subscribers still see it.

The owner can change that in one place: `SPONSOR_LINES_FOR_SUBSCRIBERS` in `packages/core/src/platform/sponsors.ts` (`'show'` today; `'hide'` hides sponsor lines from subscribers, who then get the house line; the route reads the membership only when it is `'hide'`). Rewarded ads and interstitials are milestone 27, not this.

A **sponsored card in the feed** is different: it takes a whole screen of the scroll, so an Afterclass+ member is never served one (§11), whatever that setting says.

## 6. Rules every change keeps (ADR-0015)

- **`SPONSOR-INV-1`** Every sponsor line says "Sponsored" and "Presented by &lt;name&gt;" where it appears; every house line says "From Afterclass". Neither is styled as game content: the line is a ticket of its own with its label on it, outside the game's card. Tested by rendering.
- **`SPONSOR-INV-2`** Nothing reaches players without approval by a second staff member, inside its window. Tested.
- **`SPONSOR-INV-3`** No banned category, at either layer. Tested.
- **`SPONSOR-INV-4`** Every view and click count is read from `daily_counters` and moves when a view or click happens; none names a person, and a load-test account adds nothing. Tested.
- **`SPONSOR-INV-5`** A sponsorship changes no rule of play, prize, ranking or event benefit (`NG-PURCHASE-POWER`). Game code never reads placements. A coupon is the sponsor's offer, honoured by the sponsor: it pays no tickets and changes nothing in a game.
- **`SPONSOR-INV-6`** A deal is taken once per player per offer, and used at most once per player, per shop, per period, by the database (a unique index each). Tested with 50 activations racing.
- **`SPONSOR-INV-8`** An activation is counted and named as an activation, never as a sale or a paid order: nothing about it knows that anyone paid. What a register sold (§19) stands beside it and is never added to it, taken from it or used to mark it. Tested on the report, its CSV and the shop's page.
- **`SPONSOR-INV-7`** The monthly report is exactly the sum of the day counters for each month, and what the shop's register sold (§19) in columns of its own; it holds no other number. Tested across a month boundary in campus time.

## 7. The money gate (M6, ADR-0020)

Sponsor placements go live only while the `sponsors` money gate is approved (`ECONOMY.md` §10). With it
closed, every slot shows its house line, a sponsor placement's click link answers `404` (as a draft's
does), and nothing is counted for a sponsor. Staff can still write and approve placements; none serves until
the gate opens, and each still needs its own second-admin approval (`SPONSOR-INV-2`). The M6 migration
records the gate as approved (`pre-gate launch`, `live before M6`), so deploying it changes nothing; an
admin can revoke it from the staff desk (Money gates) at once.

## 8. Terms and privacy

`TERMS.md` §8 (Sponsored lines and cards, offers) and `PRIVACY.md` §1, §2, §3, §5 and §6 (aggregate counts, sponsors get no data, images served by us, the deals you take, which sponsored card you were served, and how long each is kept) describe this, and change with it.

## 8. Selling it: the partners page and media kit

`/partners` on the platform host (linked from the site footer as "Sponsor us") is the sales page; `/partners/media-kit` is the longer version on one printable page (its print stylesheet drops the site around it). Both are public and read only real counts.

The sales page is a picture, not a brochure (`DESIGN.md` §1, §3). It carries what an owner needs to say yes and nothing else: a shop drawn in the game, three drawn steps (students scan the sticker, the shop is in their game, they show the deal), the prices (Free for the sticker and item; the plan's monthly and yearly price), one line on how a plan renews and is cancelled, one button to **hello@afterclass.lol** and a link to the deal calculator (§8.3). The lists of what each offer includes, the categories we accept and refuse (§3), and the labelling rules (§6) are on the media kit, in the Terms and in this doc; they are not repeated on the page. The kit is linked from the page only once the player count is a real number and not "under 50" (§8.2). The owner does the outreach and signs every agreement; the page only describes the offer and links to **hello@afterclass.lol**.

### 8.1 What a shop is offered

Two things, in this order. The list lives in `SHOP_OFFERS` (`@quad/core`); the page reads it.

| Offer | Price | What it is |
| --- | --- | --- |
| In the game | Free | A sticker or tap tag for the shop's counter (`DROPS.md`). Students scan it and collect the shop's item. The shop's name is on the item, and the shop gets a true count of scans (§13) |
| Your deal in the game | A plan, by the month or the year (§14) | The shop's discount in the feed (§11) and on its item's page (§9), labelled Sponsored. The owner chooses the minimum order and how often a student can use it, and gets the monthly report (§10) |

No price is written in the code or in this doc. The page shows the plan's price as Stripe has it and shows "Ask us" when none is set (§14); the renewal line is shown with the price. Neither offer promises a number of views, visits or sales. The older `game` and `event` lines (§1) are still made and approved the same way; they are no longer sold as tiers, and are either a free spot or billed by invoice (§12).

### 8.2 The media kit numbers

`GET /api/v1/partners/kit` (`API.md`), every campus together, load-test accounts left out (`realPlayer`, `ops_*` views):

| Figure | Read from |
| --- | --- |
| Players | Real accounts with any `game_participation` row |
| Weekly actives | Real accounts with a `game_days` row in the last 7 UTC days |
| Play days | Real `game_days` rows in the last 30 UTC days (one player, one game, one day) |
| Slot views, slot clicks | `sponsor_view`, `sponsor_click` in `ops_daily_counters`, last 30 UTC days, sponsor and house lines together |

- **Small-number floor.** Any figure under `MEDIA_KIT_FLOOR` (50) leaves the server as `{under: 50}` and shows as "under 50"; the page says why. The precise small count never reaches the browser. Never rounded up, padded or projected.
- One database read serves every request for 10 minutes (`Cache-Control: public, max-age=600`), 120 requests a minute per address.
- No school, day or line is broken out, so nothing on the page is about one player or one sponsor.

- **`SPONSOR-INV-6`** Every media kit figure is a real count from the tables above, with load-test accounts left out, and any figure under the floor is sent only as "under the floor". Tested (`platform-partners.integration.test.ts`, `sponsors.test.ts`, `partners.test.tsx`).
- **`SPONSOR-INV-7`** The tiers name only placements the slots support, per month by invoice, with no promised reach. Tested.

The business test this page serves is `B-01` in `EXPERIMENTS.md`.

### 8.3 The deal calculator

`/partners/deal` (public, linked from the sales page) helps an owner pick a percent off and a minimum order. Three controls: what a usual order comes to, what share of the menu price the food costs, and the percent off. The answer is one line, "20% off $17 or more", over two orders drawn to scale: today's and one with the deal. The math is `shopDeal` in `packages/core/src/platform/shop-deal.ts`.

- **The minimum** is the smallest whole-dollar order at which the shop keeps at least as much, after food, as it keeps from a usual order at full price: `usual × (100 − food) ÷ (100 − food − off)`, rounded up. So a regular who uses the deal costs the shop nothing, and a new customer is all gain.
- **Too steep.** When that is more than twice a usual order (`SHOP_DEAL_STEEP`), the page says to take less off and offers no deal to send.
- **What it counts.** Food only: no wages, rent or card fees, and the page says so. The controls open on example numbers, not on a claim about any shop.
- **The percent comes off the shop's normal menu price**, and the page says that too. A price raised to pay for the discount is a fake discount (ADR-0015).
- **What the plan costs** is one line, "6 orders from new customers cover the $49 month", shown only when Stripe has given a price.
- Nothing entered is sent or stored. The button opens the owner's own email with the deal written in it.

## 9. Deals

A placement may carry a **deal** (the `coupon` columns), written into the draft and approved with it by the second admin, like the rest of the placement. It cannot be added later: end the placement and write a new one.

- **The offer, and its minimum.** The offer is the shop's own words, like "20% off". Every deal has a **minimum order** the owner picks (`coupon_min_cents`, $1 to $500; the API refuses a deal without one). It is written beside the offer wherever it is read ("20% off, $18 or more"), before the player takes it and on the cashier's screen. We never see the order, so the cashier is who checks it. The offer is taken off the shop's normal prices.
- **Take it.** While the placement is live, its line, feed card or drop shows the offer and a **Get this deal** key. A signed-in player at a campus the placement is shown at takes it (`POST /api/v1/slots/coupon/{id}`): **one per player per offer**, held by a unique index on (placement, player), so two taps at once still make one. A signed-out player is asked to sign in. Deals are listed under You (`GET /api/v1/coupons`) until they are over. With the `sponsors` money gate closed (`ECONOMY.md` §10), no new deal is handed out (`404`).
- **No code to show or type.** Neither the player nor the cashier sees one. The row of a deal taken still carries a ten-character record of ours (`XXXXX-XXXXX`, drawn with `node:crypto`), unique across every player and offer. No route sends it.

### 9.1 Using a deal

One key, **Activate**, and nothing for the shop to do or install.

1. **It asks first**, because the use is spent when it starts: the deal, its minimum, how often it can be used and for how long.
2. **Then it is live for 30 minutes** (`DEAL_ACTIVE_MINUTES`, the one setting for it). The phone shows the shop, the deal, its minimum, the player's own Afterclass name and a clock running down. The cashier looks at it and gives the discount. The whole screen moves, so a picture of it gives itself away.
3. **The server holds the end** (`active_until`). A reload, another tab or a phone with a wrong clock shows the same time left.
4. **One deal at a time.** A player has one running, so a second shop's deal waits (`409`) until the first one's half hour ends. The account's row is locked while it starts, so two started together cannot both run. One activation is one order.
5. **One screen at a time.** Each open screen names itself at random; the last one to ask for the deal has it (`POST /api/v1/coupons/{id}/activate {screen}`), and the others say so within ten seconds and stop showing it (`GET …/screen`). A phone that gets no answer for 30 seconds shows no deal either, only that it has no signal, and the deal comes back by itself when an answer does.
6. **When the half hour ends** the page asks the server where the deal stands (`GET /api/v1/coupons`): it can have ended in a new week, when it is good again.

- **How often** is the owner's to decide and staff's to write down, for the shop (`sponsors.deal_every`, `POST /api/v1/staff/sponsors/{id}/deal`): once a day, **once a week (the default)**, once a month, or once per offer. A week is Monday to Sunday on the player's campus clock, like every other week here.
- **An Afterclass+ member** has no limit unless the owner asks for a cap on members (`sponsors.deal_every_plus`, set beside the other): the next use can start when the last one's half hour ends, and every use still needs the minimum order. A member never gets less than everyone else does. The shop has to have agreed to it, so staff ask when they set the shop up.
- **The limit is the database's**: one row in `sponsor_deal_uses` per player, per shop, per period, by a unique index (with no limit, each use is its own period). It is the shop's limit and not the placement's, so two placements of one shop are still one use. Of any number of requests racing exactly one starts the deal, and only that one adds a `coupon_redeem`.
- **What an activation means.** It counts as a use: the student said they are paying. It is not proof that they did, so it is called "activated" everywhere a number is shown (`SPONSOR-INV-8`), and no activation is ever marked as paid from its time.
- **After the offer ends** a player who took the deal and never used it still can, until **14 days** after the placement's booked end (`COUPON_REDEEM_DAYS`), also when the placement ended early or the money gate closed. Someone who has used it does not get another turn, and neither does someone whose code staff marked redeemed by hand before there was a key: the migration keeps that as a use of that offer.
- **No location is read.** With half an hour to use it, a student may start it on the way over, so where the phone is says little, and asking would put a permission prompt at the counter.
- **Kept.** A deal taken names a player, so it is personal data (`PRIVACY.md` §1, §5). It is deleted with its uses **104 days** after the placement's booked end (14 to use it, `COUPON_KEEP_DAYS` = 90 more for queries), by the API's timed pass (with the event steps, every 30 seconds), and with the player's account (`ON DELETE CASCADE`). The day counts stay; they name nobody.
- A load-test account can take and use a deal (so a load run exercises it) but adds no `coupon_claim` or `coupon_redeem`.
- No cap on deals per offer and no "left" count: nothing is scarce that is not, and no number is shown that is not counted (ADR-0015).

## 10. The monthly sponsor report

`GET /api/v1/staff/sponsor-report` (admins; `?months=1..36`, default 12) and the **Monthly report** in the Sponsors room, with a **Download CSV** link (`&format=csv`, the same rows). One row per sponsor per month: shown, tapped, deals taken, deals activated, drop visits and repeat visits (§13), and, when there is one, what its register sold: orders and dollars (§19). It is every count as it was made. What a shop is told is this less what was not a customer (§16).

- Every count but the register's is built from `daily_counters` and nothing else: the six metrics above, joined to the placement or the drop (the key) and its sponsor, summed by the month of each counter's day. Since that day is already the campus day (§4), the month is the campus's month.
- Integer sums, ordered newest month first, then sponsor name, then sponsor id, so the same data gives the same rows every time. A month with nothing counted for a sponsor has no row.
- A campus admin sees placements at their campus and for every campus (as in the room); for an every-campus placement that includes other campuses' counts. The operator sees all.
- House lines are not in it: they are ours, not a sponsor's.
- The register's columns are `register_orders`, `register_dollars` and `register_counted_by` (`register`: read from it; `shop`: its own count, typed in), empty when nothing is known, which is not a nought.
- The CSV quotes names with commas or quotes, and a name starting `=`, `+`, `-` or `@` is prefixed with `'` so a spreadsheet does not run it.

## 11. Sponsored cards in the feed

A `feed` placement is a card in the feed (`FEED.md` §11). It goes through the same pipeline (§2), the same acceptance rules (§3) and the same money gate (§7) as a line.

- **Never ranked.** A sponsored card takes no part in the feed's ranking, above the line or below it. It is not a kind the mix can pick, it is not written to `feed_shows` or `feed_counts`, and nothing a sponsor pays moves any other card.
- **Fixed slots.** The fourth card of the catch-up, when at least three cards come before it. Below the line, the card after every seven cards of the mix: at most one card in eight, never two together and never the first card after the line (`SPONSOR_CATCH_UP_SLOT`, `SPONSOR_EVERY`).
- **At most two a day from one sponsor.** One player is served one sponsor's card at most twice in a campus day, the catch-up counted in (`SPONSOR_DAILY_CAP`). A slot with nobody left to show stays empty: no house card fills it.
- **In proportion to what each shop bought.** A feed placement carries a number of **shares** (1 to 10). Which shop fills a slot is a draw weighted by shares among the placements live for that player, from a generator fixed by the player, the campus day and the slot. Nothing else about the player decides it. A slot keeps the placement it was first given that day; if that placement ends, the slot shows nothing.
- **Labelled.** A "Sponsored" sticker on the scene and "Sponsored · Presented by &lt;shop&gt;" under it, in a dashed frame no game card has (`SPONSOR-INV-1`).
- **None for Afterclass+.** A member is served none, in either place. Signed-out readers are served none either: the cap is per account.
- **It may be playable.** When the placement has a coupon, the card holds it out as a ticket with **Get this deal** (§9). When a live drop of the player's campus names the placement, the card shows the drop's item and says where it is waiting (`DROPS.md`). Otherwise its one key is **Visit**, through the click counter (§4).
- **A view is a look.** `sponsor_view` is counted when the card has been half on screen for a second (`POST /api/v1/feed/sponsor/{id}/seen`), once per card, by the player it was served to. The second is counted only while the page itself is visible: a hidden tab stops it. A card loaded ahead and never reached is not a view.
- **What is stored.** `sponsor_shows`: the player, the campus day, the slot, the placement and whether it was seen. It exists to keep a slot the same on reload and to hold the daily cap. Rows are deleted after 7 days (`SPONSOR_SHOW_KEEP_DAYS`), by the API's timed pass, and with the account or the placement.

- **`SPONSOR-INV-8`** A sponsored card is only ever in a fixed sponsor slot, at most one card in eight, never ranked, labelled, capped at two a day per sponsor and player, and never served to an Afterclass+ member. Tested (`feed-sponsor-rules.test.ts`, `platform-sponsor-feed.integration.test.ts`, `feed-sponsor.test.tsx`).

## 12. Billing a shop

A placement is **free** (the default: the spring's first three shops, and anything given away), **billed by invoice**, or **on the shop's plan** (§14). Which it is is written into the draft and cannot be changed after.

1. **An invoiced placement serves nothing until it is paid.** Approved and inside its window, it is "Waiting for payment" until `paid_at` is set. Only the webhook sets it (step 4). No staff route can mark a placement or an invoice paid.
2. **Making the invoice.** An admin picks the shop's invoiced placements (1 to 20, one campus), an amount ($1 to $100,000), days to pay (14 by default, 90 at most), an optional memo, and, the first time, the email the shop wants it sent to (`POST /api/v1/staff/sponsor-invoices`). A placement is on one live invoice at a time. A shop has one billing address, shared by every campus that bills it: once it is set, only the operator changes it, and an admin who sends another address is refused (403).
3. **Stripe sends and collects it.** Afterclass makes a Stripe customer for the shop, then a one-off invoice with `collection_method=send_invoice`: Stripe emails it and the shop pays on Stripe's hosted page. No card is taken on Afterclass and nothing is charged automatically. Each call to Stripe carries an idempotency key made from our invoice id, and each step reads the invoice's state at Stripe first, so a retry repeats nothing. If Stripe does not answer, the invoice is kept as **Not sent** and an admin sends it again or discards it. An invoice discarded while Stripe was making its draft is never sent: the draft is deleted and the request answers 409. A discard touches only the invoice as the admin saw it, so one that gained a draft in the meantime is not dropped until that draft is cancelled. This is an ordinary invoice with Afterclass as the seller; Managed Payments (`PAYMENTS.md` §2) covers Checkout sales to players, not this.
4. **Paid is Stripe's signed word.** `POST /api/v1/plus/webhook` (`PAYMENTS.md` §5) takes `invoice.*` events whose invoice carries `metadata.sponsor_invoice_id`. The signature is checked, the invoice is read fresh from Stripe, and only when Stripe says `paid` are the invoice and its placements marked paid, in one transaction, once per event id, on the staff record as `sponsor.invoice.paid`. An event that says paid while Stripe does not changes nothing.
5. **Sales tax is decided before the first invoice.** `STRIPE_SPONSOR_INVOICE_TAX` has no default. Unset, no shop can be invoiced and the desk says why. `none`: the invoice has no tax line (the owner's decision that advertising services to these shops are not taxed where they are sold). `stripe`: Stripe Tax works it out, which needs Stripe Tax set up on the account and a tax address on the customer.
6. **Refund terms**, printed at the foot of every invoice (`INVOICE_TERMS`): placements run only after the invoice is paid; cancel before the first placement starts for a full refund; if Afterclass ends a placement early, the days not run are refunded in proportion; a placement ended because it broke the sponsor rules (§3) is not refunded. A refund is made by the owner in Stripe; Afterclass has no refund route.
7. **Calling one off.** An unpaid invoice can be voided with a reason (`POST …/void`): it is voided at Stripe first, so a shop can never pay an invoice we show as void. A paid one cannot be voided here. An invoice Stripe marked uncollectible can still be paid, so its placements stay on it: it is voided first, and only then can they be billed again.

What is stored: `sponsor_invoices` (the shop, the amount, the memo, days to pay, the status, Stripe's invoice id and page, who made it, when it was sent and paid) and `sponsors.stripe_customer_id`. The shop's email, card and tax details are at Stripe only.

- **`SPONSOR-INV-9`** A placement billed by invoice is served to nobody until Stripe's signed event says its invoice is paid, and no invoice is made until sales tax is decided. Tested (`platform-sponsor-feed.integration.test.ts`, `sponsors.test.ts`).

## 13. What a shop is told

Real counts only, from the settled month (§16): **shown** (`sponsor_view`), **tapped** (`sponsor_click`), **deals taken and activated** (§9; an activation is not proof of a sale), for a shop with drops, **visits** and **repeat visits**, and, once its register is connected or its own total is typed in, **sales at the register** (§19).

- A drop may name the shop whose counter it sits on (`drops.sponsor_id`, set when the drop is made, or taken from its placement). A drop cannot be claimed without scanning the sticker in the shop, so a claim is a visit.
- **Visit:** one for each player and drop, counted when the claim is first made. **Repeat visit:** a visit by a player who had already claimed another drop of the same shop.
- Both are day counts with no account on them, like every other number here. A load-test account adds nothing. Who visited is never told to the shop.

## 14. A shop's plan

A shop pays to keep its deal in the game: by the month, or by the year. A placement billed `plan` is served only while its shop's plan is live. A shop has one plan.

1. **Opening it.** An admin picks the shop, monthly or yearly, and, the first time, the email the shop wants receipts sent to (`POST /api/v1/staff/sponsor-plans`). Afterclass answers with two addresses, each shown once: a Stripe Checkout page where the shop pays by card, and the shop's own page. The billing address rule is §12's: once set, only the operator changes it. A shop whose plan is running is not opened a second one. An admin sees, reopens and makes a new address for only the plans opened at their own campus; the operator for any. A Stripe Price that does not recur every one month (or one year) is not sold.
2. **The price is a setting.** Two Stripe Prices, named by `STRIPE_PRICE_SHOP_MONTHLY` and `STRIPE_PRICE_SHOP_YEARLY` (`PAYMENTS.md` §14). Every price a shop sees on Afterclass is read from Stripe, so it is the amount charged. With neither set, plans are not sold and the desk says why. The yearly price is the owner's to set; it is meant to already leave the quiet months out, and a yearly plan does not pause.
3. **The deal follows payment.** A plan is stored only as Stripe has it, after a signed event (`PAYMENTS.md` §5) or the answer to one of our own calls. The deal is on until the end of the last period whose invoice Stripe says is paid (`live_until`). A renewal moves that date only once its invoice is paid. Returning from Stripe's page marks nothing.
4. **A failed renewal** (`past_due`) keeps the deal on for three more days (`PLAN_GRACE_DAYS`) while Stripe retries the card, then turns it off. When a retry goes through, it is back on for the period paid. A running plan that is not behind gets only the six hours Stripe can take to settle a renewal's invoice (`PLAN_SETTLE_HOURS`), so a plan coming back from a pause gets no days it did not pay for.
5. **Pausing is staff's to set.** The shop's page does not offer a pause: a monthly shop that wants the quiet months off cancels and comes back, or takes the year. A shop that asks us for one gets it from an admin at its campus (`POST …/pause`, 1 to 4 months, `PLAN_PAUSE_MONTHS_MAX`, with a reason on the staff record). Stripe stops charging (`pause_collection`, invoices in between are voided) and starts again by itself on the date shown. The month already paid runs out, then the deal is off until a payment is made again. The shop's page shows the pause and lets the shop start again early; an admin can too.
6. **Cancelling.** The shop cancels on its own page in two taps: once to ask, once to confirm what happens. The plan ends when the paid period ends, the deal stays on until then, and it can be taken back before that. Nothing is refunded and nothing more is charged. When the renewal has already failed there is nothing paid left, so cancelling ends the plan at once and Stripe stops trying the card.
7. **The shop's own page** (`/partners/plan/<token>`). A shop has no account. The address holds 32 random bytes and only their SHA-256 is stored, so it cannot be read back out of the database or the desk; an admin can make a new one, which kills the old. Whoever holds the address can pay, cancel, take a cancellation back, open Stripe's page for the card and receipts, and connect or disconnect the shop's register (§19), and nothing else. The page is not indexed and sends no referrer. Each route has a per-address rate limit.
8. **Renewal terms are on the page**, next to the price and the buttons (`PLAN_TERMS`): it renews at the price shown until cancelled; cancel there at any time; cancelling a yearly plan does not refund the part of the year that is left.
9. **Ending one from our side.** Only the operator, with a reason on the staff record (`POST …/end`): cancelled at Stripe now, deal off at once, any refund made in Stripe.
10. **A second subscription** naming a plan that already has one (a shop that paid twice) is never bound to it, even when both arrive at once; the webhook logs a warning for the owner to refund it in Stripe.
11. **A plan is what was bought.** Monthly or yearly is read from Stripe's subscription when it is bound, so an older payment link paid after the plan was reopened at the other interval gives the plan the interval that was paid for. If Stripe cannot make the shop a customer, nothing is opened and no address is handed out.

Sales tax is §12's setting: until `STRIPE_SPONSOR_INVOICE_TAX` is decided, no plan is sold.

What is stored: `sponsor_plans` (the shop, monthly or yearly, the status, Stripe's subscription id, the amount and currency Stripe renews at, the period end, `live_until`, whether it is set to end, `paused_until`, the hash of the shop's address, who opened it and when). Status changes are on the staff record as `sponsor.plan.*`. The shop's email and card are at Stripe only.

**The free spring spots.** A `free` placement still exists: it is a spot the owner gives. Giving a shop's *deal* away free is the one thing that cuts across this section, because the deal is what the plan sells. The first three spring shops' deals are free placements the owner chose to give; each is moved to `plan` by ending it and making a new one when its free time is up.

- **`SPONSOR-INV-10`** A placement on a shop's plan is served only while Stripe's own word says the plan's period is paid (or within three days of a failed renewal); no route marks a plan paid; the price shown is the price Stripe charges; a shop can cancel or pause without writing to anyone. Tested (`platform-sponsor-plans.integration.test.ts`, `sponsors.test.ts`, `shop-plan.test.tsx`, `partners.test.tsx`).

## 15. A shop's own look

A shop is drawn the same way everywhere it shows: on its sponsored card in the feed (§11), on the stub of its offer under a drop (`DROPS.md`), on its own plan page (§14) and on the staff desk. The drawing is one shopfront in the feed's hand (`apps/web/src/platform/shop-art.tsx`), and four things make it that shop's:

1. **What it sells** (`art_kind`): the food its keeper holds up. One of `SHOP_ART_KINDS` in `@quad/core`: a shopping bag for any shop, pancakes, pizza, a fat sandwich, a burger, tacos, a bagel, coffee, bubble tea, ice cream. A new kind is a drawing added in code.
2. **Its color** (`art_color`, `#rrggbb`): the awning and the keeper's apron.
3. **Its name**, on the sign over the awning (on the feed card the name is the backdrop instead).
4. **Its logo** (`logo_url`), as the roundel on the awning, once the shop has agreed to it. Only a file of ours under `/sponsors/` (§3), added by a PR: nothing is loaded from a shop's site. A shop is never drawn with a logo or photo it has not given us. The partners page's sample shop (§8) wears a made-up mark of ours, `/sponsors/sample-shop.svg`, to show where a logo goes. On the feed card a placement's own image stands in when the shop has no logo.

An admin sets these on the Sponsors desk (`POST /api/v1/staff/sponsors/{id}/look`, on the staff record). Until they do, the shop is a shopping-bag shop in a color picked from `SHOP_COLORS` by its name (`shopLook`), so every shop is drawn finished from the day it is added and two shops rarely look the same. The desk's drawing follows the fields as they are edited, the logo included, and shows what was stored once it is saved. A value that is not a kind we draw, a color, or a file of ours is refused at the route and ignored when read.

On the shop's plan page the shop is open while its deal is on and has its shutter down while it is off.

- **`SPONSOR-INV-11`** A shop's drawing loads nothing from outside Afterclass, and a shop's logo is shown only from a file of ours.

## 16. The month a shop is told

Once a month is over and has settled (four days, `PROOF_SETTLE_DAYS`), the timed pass writes one row per shop and campus in `shop_proofs`: the month's counters (§4) less the acts that were not a customer's (ADR-0041). That row is what the shop is told, and it never changes.

| Left out | When |
| --- | --- |
| Staff accounts | The account is a moderator, an admin or the operator at any campus |
| Banned accounts | Banned at any campus |
| A second account of the same person | Two accounts of one mailbox at the same drop or offer: the first counts, however often either activates the deal, also when the first came in an earlier month |
| Two shops in the same minute | One account scans printed codes at two shops under 60 seconds apart: the first counts. A tap on a tag or a rotating code is made at the counter and is never the one left out |
| Accounts made only to scan | Four or more accounts invited by one player claim the same thing within 30 minutes, and none of them ever plays more than an hour before or after. A deal they took is left out whenever it is activated, also in a later month |

- **A month is read with what came before it.** Every earlier act still stored at the drops and offers the month saw is judged with it and never counted, so a farm or a second account does not become a customer on the first of the month.
- **Missing is not guilty.** An account with no known mailbox, inviter or play is counted. A person who signed up at the counter, scanned once and never came back is a visit.
- **Counts are only lowered.** What was left out is taken off the counter. An account deleted since still visited, so the count is never rebuilt from the claims that are left.
- **Each activation is one.** A student who activates the deal in two weeks is counted twice under activated and once under taken. It is read from `sponsor_deal_uses`, and it is called activated here too: nobody at the counter confirms it (§9.1). A deal left out is one in the reasons, however often it was activated.
- **What it cannot see.** A photo of a printed code sent to a friend looks like a visit. The desk shows how many visits were taps, which cannot be made from a photo. Views and taps on a card are day counts with no account on them (§4), so nothing is left out of those.
- **Who sees what.** The shop's own page (§14) shows its last written month: deals activated (a zero included), and deals taken, scans and views when there were any. The Sponsors desk (`GET /api/v1/staff/sponsor-proof`) shows the same months in words to send, with what was left out and why. Neither names a player. No dollars are given: nobody measures what a customer spent.
- **Money is not billed from it.** A shop pays for its plan or its invoice (§12, §14), whatever the count. The counters report (§10) stays as it was, for staff.
- The same three facts (staff, banned, a second account) keep an account out of what the brain learns from (`honestPlayer`, ADR-0045).

- **`SPONSOR-INV-12`** A month a shop is told is written once, is never more than was counted, and names nobody; a fact that is missing never leaves anyone out. Tested (`proof-rules.test.ts` with a planted set of 60 fakes among 240 honest acts, `platform-proof.integration.test.ts`).

## 17. The least a plan can cost

The operator gives what running Afterclass costs a month, from real bills, on the Sponsors desk (ADR-0042): server, power and internet; domain, email and other services; tags, stickers and printing; paid help; taxes, insurance and legal. With them go Stripe's part of a payment and how much to keep over cost. The desk then shows the least a plan can cost.

- **The sum.** For so many shops: the month's costs plus what to keep, shared between them, plus Stripe's part. A year carries twelve months of costs, because the server runs in the summer when nobody is on campus.
- **Nothing is assumed.** A box left blank is refused by name. With no costs given there is no floor, only a line that says so. Nothing is typed in for the operator, Stripe's part included: it is read off a real payment or Stripe's pricing page.
- **Shops carry all of it.** Money from Afterclass+ and the store is not taken off the costs, so the floor is on the high side while those bring anything in.
- **Beside the price.** Each price read from Stripe (§14) says how many shops cover the costs at it, and whether it is under the floor with the shops paying now. While no shop pays it says only the first.
- **It decides nothing.** No price is changed and no sale is stopped. A price under the floor can be right while the first shops are being won; what it may not be is a surprise.
- **Who sees it.** The operator only. The staff log says the costs changed and not what they are.

- **`SPONSOR-INV-13`** The floor is the least that covers the costs given, to the cent; it is never shown when a cost is missing, and only the operator sees it. Tested (`floor-rules.test.ts`, `platform-sponsor-plans.integration.test.ts`, `desk-sponsors.test.tsx`).

## 18. The slot book

A campus week has only so many sponsored cards in it (§11). While few shops pay there is room for all of them. From eight paying shops (`SLOT_BOOK_SHOPS`) the Sponsors desk can sell extra feed shares for the next week to the shops that bid the most for them (ADR-0043).

- **A week.** An admin puts next week on sale once: how many shares, and the least one can go for. Bids are written down until the week begins on the campus clock, Monday at midnight.
- **Who gets them.** The best bid first; between equal bids, the one that was there first. The last shop filled may get fewer than it asked for. A bid under the least is refused.
- **What it pays.** Its own bid, for the shares it got and no others. A shop is told both before it bids.
- **Changing a bid.** Fewer shares at the same price keeps the shop's place. Any other change goes to the back of the line at its price. No shares takes it back.
- **What a share is.** The same share as in §11: a part of the draw for each sponsored slot, beside every other share on the campus. It adds no card to anyone's feed, and one shop is still shown to one player at most twice a day.
- **The record.** `slot_log` holds the sale and every bid in order and cannot be changed, so who won and what they owe can be worked out again at any time. Nothing else is stored.
- **What it does not do.** It shows no card and bills nobody. A winner's placement is made as any other, with that many shares, a second admin's approval, and an invoice for what the book says it pays (§2, §12).
- **What a shop is told of the others.** Staff see every bid. A shop may be told the least that would win now, never whose bid it is, and never that there is a bid when there is none.

- **`SPONSOR-INV-14`** A week's shares go by price and then by time, never past what was on sale, each at its own bid. Tested against 200 weeks run through Quant Systems Lab's C++ order book (`slot-book-rules.test.ts`) and end to end (`platform-slots.integration.test.ts`).

## 19. What the register sold

An activation says a student was about to pay (§9.1). The shop's own register says what was paid. So a shop has two numbers, side by side on its page and in the monthly report, and they are never mixed: **deals activated**, and **sales at the register** with the Afterclass discount, in orders and dollars. Neither says which student bought what, because neither knows. Once a month has settled, its activated number here is the one in §16, so the page never gives two answers for one month.

Code: `packages/core/src/platform/registers.ts`, `packages/db/src/platform/registers.ts`, `apps/api/src/platform/registers.ts` (routes and the timed read), `apps/api/src/platform/square.ts` (the only file that talks to Square), `apps/web/src/platform/shop-sales.tsx` + `shop-sales.css` (the shop's page), `apps/web/src/platform/desk-register-total.tsx` (the desk).

1. **The owner connects it once.** On its page (§14.7) a shop with a running plan presses **Connect Square** and says yes on Square's own page. We ask to read three things and to change nothing: orders, the discount list and the locations (`ORDERS_READ`, `ITEMS_READ`, `MERCHANT_PROFILE_READ`). The answer is taken only from the browser that asked, which holds a random value in a cookie, so nobody can put another shop's register on this page with a link. One Square account counts for one shop: a second shop that signs in with it is told so and nothing is connected, since an order does not say which of the two it was for.
2. **One discount marks our sales.** The shop keeps one discount in its Square named **Afterclass** and the cashier taps it for each deal. Until there is one the page says so, and it is found by itself at the next read. One that is deleted and made again under the same name counts on: every discount it has had is remembered.
3. **Then it counts itself.** Every 15 minutes the API reads the orders that changed since the last read, one hour over (`REGISTER_OVERLAP_MS`), and keeps each finished one that carries the discount, once however often it is seen. Its dollars are after the discount and before tax and tip. A return takes its dollars off, in the month of the order it belongs to, and an order that came back whole is no sale. A return read before its order, which happens while a gap is being filled, waits for it. A day is the campus's calendar day (§4).
4. **We ask; we do not wait to be told.** There is no webhook, so nothing sent to us can make a sale up. While Square does not answer nothing is lost: the next read starts where the last good one ended.
5. **Signing out.** The owner disconnects on the same page; we end the access at Square and delete the sign-in. The same happens by itself once the plan is over: the register is read up to the plan's end and an hour past it, for orders that show up late, nothing sold after the end is counted, and the sign-in is deleted. If Square does not answer, that last read is tried for a week. If the owner takes the access back at Square, the page asks to connect again, and the same account coming back fills the gap. Sales already counted stay.
6. **On another register** the shop's own discount report has the same number. An admin types a month's orders and dollars in on the Sponsors desk (`POST /api/v1/staff/sponsors/{id}/register-total`), and typing it again replaces it. It is marked as the shop's own count wherever staff see it, and a month a connected register counts cannot be typed over. A month the register was read for and sold nothing in is a counted nought, and stands in place of a total typed in before.
7. **Only Square is connected.** `RegisterReader` in `square.ts` is what a register has to answer; another one is another reader behind it, a new `REGISTER_KINDS` entry and the same tests. Toast needs its written consent and Clover an approved app before a third party reads anything, so neither is written.

**Off until it is set up.** Without `SQUARE_APP_ID`, `SQUARE_APP_SECRET`, `SQUARE_ENVIRONMENT` and a keyring (`DEPLOYMENT.md` §10) no shop is offered the button, and typed-in totals still work.

What is stored: `sponsor_registers` (the shop's id at Square, the two tokens, encrypted, `SECURITY.md` §17a, the discount ids and how far it has read), `sponsor_register_sales` (an order number, its campus day and its cents), `sponsor_register_returns`, `sponsor_register_months` (the months it was read for) and `sponsor_register_totals`. No customer, card, item or cashier is read out of an order, and an order without the discount is not kept. A return is kept as its order's number and its cents; one of an order that is not ours is deleted as soon as the reads have caught up.

- **`SPONSOR-INV-15`** A register sale is a finished order that carries the shop's Afterclass discount, counted once, less what was returned; it names no student, marks no activation, and is read with access that can change nothing. Tested (`platform-registers.integration.test.ts`, against a pretend Square; `square.test.ts`, `shop-sales.test.tsx`).
