# Sponsor and House Slots

Labelled "Presented by" sponsorship on Afterclass (ADR-0013 §2 item 5, ADR-0015). A slot is one line on a page. While a sponsor's approved placement is in its window the line says **Sponsored · Presented by &lt;sponsor&gt;**. Otherwise it is a **From Afterclass** house line that points at one of our own pages. A slot is never empty and never unlabelled.

Code: `packages/core/src/platform/sponsors.ts` (slots, categories, the banned list, window states, house lines, contracts), `packages/db/src/platform/sponsors.ts` (storage and counts), `apps/api/src/platform/sponsors.ts` (routes), `apps/web/src/platform/sponsor-line.tsx` + `sponsor.css` (the line), `apps/web/src/platform/desk-sponsors.tsx` (the staff room at `/admin/sponsors`: placements, redeeming codes, the monthly report). Tests: `apps/api/src/platform/sponsors.test.ts`, `apps/api/src/__tests__/platform-sponsors.integration.test.ts`, `apps/api/src/__tests__/platform-coupons.integration.test.ts`, `apps/web/src/platform/sponsor-line.test.tsx`. The public partners page and media kit (§8): `apps/web/src/platform/partners.tsx` + `partners.css`, tested by `apps/web/src/platform/partners.test.tsx` and `apps/api/src/__tests__/platform-partners.integration.test.ts`.

## 1. Slots

| Slot | Where | Who can see a sponsor in it |
| --- | --- | --- |
| `game` | The weekly game card (the homepage hero), under PLAY NOW | Signed out: placements for every campus. Signed in: those plus their own campus's |
| `event` | One event's page, under its crumbs. A placement names the event by its address (`/events/<slug>`) | Signed-in players at that event's campus (events are campus-only) |

The page asks for its line in the browser (`POST /api/v1/slots/{slot}`, `{event}` for an event). The server picks a live placement for that slot and viewer, or the day's house line. Two placements live in the same slot at once share it, one picked at random per view. Nothing about the viewer other than their campus decides which line they get.

## 2. The pipeline

Clean-room, after the owner's ops pattern: nothing is published until a review status says approved, set by someone other than its author.

| Stored status | Shown as | Meaning |
| --- | --- | --- |
| `draft` | Draft | Written by one admin. Shows nowhere. |
| `approved` | Scheduled / Live / Ended | A **second** admin approved it. Live while `starts_at <= now < ends_at`; scheduled before, ended after. No job flips it: the window is read at every request. |
| `ended` | Ended | Pulled early by an admin, with a reason, or a draft thrown away. Cannot come back; its counts are kept. |

- **Two-person rule.** Whoever made a placement can never approve it: the API answers `409`, and the database refuses it (`sponsor_placements_reviewer_check`). Approval is an admin of the placement's campus; a placement for every campus is the operator's to make and approve.
- Admins only (`requireStaff(…, 'admin')`); moderators get `403`. An admin places on their own campus; the operator may name a campus or leave it empty for every campus. An event placement needs a campus, and the event must exist there.
- A placement cannot be edited. To change one, end it and write a new draft, which needs its own approval.
- Every create, approve and end is on the staff record (`sponsor.create`, `sponsor.placement.create`, `sponsor.placement.approve`, `sponsor.placement.end`).

## 3. What we accept

- **A required category** from a fixed list (`SPONSOR_CATEGORIES`): food and drink (no alcohol), retail, tech, education, campus clubs, local services, entertainment, fitness, jobs, other.
- **Never:** alcohol; gambling, betting and real-money wagering; crypto and NFTs; paid loot boxes and paid random rewards. A banned category is refused by name, by the API (`422`) and by the database (`sponsors_category_check`, which lists only the allowed ones). The sponsor's name, notes, the line and the link are also checked for words that point at a banned category ("brewery", "casino", "sportsbook", "bitcoin", …), at creation and again at approval.
- **The line:** 3 to 140 characters, after "Presented by &lt;name&gt;".
- **A coupon offer (optional):** 3 to 80 characters, like "Free syrup with any stack". Checked for banned words like the line, and approved with it (§9).
- **The link:** an `https` address on a named host, no credentials in it.
- **An image (optional):** only a file of ours under `/sponsors/` (`apps/web/public/sponsors/<name>.png|jpg|webp|svg`, added by a PR). A third-party image URL is refused, so a sponsor's server never sees who looked.
- No contact details are stored for a sponsor: a business name, its category and staff notes only.

## 4. Counts

True counts, aggregate only, in the growth day counters (`daily_counters`, `ANALYTICS.md` §13):

| Metric | When | Row |
| --- | --- | --- |
| `sponsor_view` | The server returned a line to a page (`POST /slots/{slot}`), one per request | The viewer's campus (`''` signed out), key = the placement id, or `house.<id>` for a house line |
| `sponsor_click` | `GET /api/v1/slots/go/{id}`, counted, then `302` to the sponsor's link (or the house line's page) | The same |
| `coupon_claim` | A player claimed a new code (§9); asking again for the code they hold is not another | The player's campus, key = the placement id |
| `coupon_redeem` | An admin marked a code redeemed, the one time it worked (§9) | The campus of the player who claimed it, key = the placement id |

- **Which day.** Each count is filed under the calendar day at the campus of its row, in that campus's time zone (`timeZone` in `packages/config/src/tenants.ts`; a campus that names none, and a signed-out view, use UTC). So 23:30 on 31 December in New Brunswick is December's, though it is already January in UTC. Counts written before coupons shipped used the UTC day for every row.

- Who saw or clicked is never stored: no account, IP or device id. A signed-in load-test account (`isSynthetic`) is shown the line but adds nothing.
- A click outside the placement's window (a page left open) goes home, uncounted. A draft's link is `404`.
- The redirect sends `Referrer-Policy: no-referrer`; the link carries `rel="sponsored noopener noreferrer"`. The sponsor learns nothing about the player or the page.
- 300 views and 60 clicks an hour per address (`slot-views`, `slot-clicks`); past that, it is a script.
- Staff see each placement's total views, clicks, codes claimed and codes redeemed, and each house line's views and clicks, in the Sponsors room. A sponsor may be told its totals (§10).
- A view is the line arriving in the browser, not a guarantee it was looked at; a blocked script is none.

## 5. Sponsorships are not ads

Afterclass+ subscribers will see **no ads** (ADR-0013). A "Presented by" line is a **sponsorship**, not an ad: one labelled line naming who pays for the game card or event, with no tracking, no third-party code and no data about the player. So the default is that subscribers still see it.

The owner can change that in one place: `SPONSOR_LINES_FOR_SUBSCRIBERS` in `packages/core/src/platform/sponsors.ts` (`'show'` today; `'hide'` hides sponsor lines from subscribers, who then get the house line). The API passes `subscriber: false` for everyone until Afterclass+ exists; the route marks where the entitlement is read when it ships. Rewarded ads and interstitials are milestone 27, not this.

## 6. Rules every change keeps (ADR-0015)

- **`SPONSOR-INV-1`** Every sponsor line says "Sponsored" and "Presented by &lt;name&gt;" where it appears; every house line says "From Afterclass". Neither is styled as game content (its own dashed strip and tag). Tested by rendering.
- **`SPONSOR-INV-2`** Nothing reaches players without approval by a second staff member, inside its window. Tested.
- **`SPONSOR-INV-3`** No banned category, at either layer. Tested.
- **`SPONSOR-INV-4`** Every view and click count is read from `daily_counters` and moves when a view or click happens; none names a person, and a load-test account adds nothing. Tested.
- **`SPONSOR-INV-5`** A sponsorship changes no rule of play, prize, ranking or event benefit (`NG-PURCHASE-POWER`). Game code never reads placements. A coupon is the sponsor's offer, honoured by the sponsor: it pays no tickets and changes nothing in a game.
- **`SPONSOR-INV-6`** A code is unique everywhere, one per player per offer, and redeemed at most once, by the database (a unique index each, and a conditional update). Tested with 50 redemptions racing.
- **`SPONSOR-INV-7`** The monthly report is exactly the sum of the day counters for each month; it holds no other number. Tested across a month boundary in campus time.

## 7. The money gate (M6, ADR-0020)

Sponsor placements go live only while the `sponsors` money gate is approved (`ECONOMY.md` §10). With it
closed, every slot shows its house line, a sponsor placement's click link answers `404` (as a draft's
does), and nothing is counted for a sponsor. Staff can still write and approve placements; none serves until
the gate opens, and each still needs its own second-admin approval (`SPONSOR-INV-2`). The M6 migration
records the gate as approved (`pre-gate launch`, `live before M6`), so deploying it changes nothing; an
admin can revoke it from the staff desk (Money gates) at once.

## 8. Terms and privacy

`TERMS.md` §8 (Sponsored lines, offers) and `PRIVACY.md` §1, §2, §3, §5 and §6 (aggregate counts, sponsors get no data, images served by us, coupon codes and how long they are kept) describe this, and change with it.

## 8. Selling it: the partners page and media kit

`/partners` on the platform host (linked from the site footer as "Sponsor us") is the sales page; `/partners/media-kit` is the same offer on one printable page (its print stylesheet drops the site around it). Both are public and read only real counts. The owner does the outreach and signs every agreement; the page only describes the offer and links to **hello@afterclass.lol**.

### 8.1 Tiers

Per month, billed by invoice. Nothing is sold through Stripe and no card is taken on the site. Each tier is built only from the two slots in §1 and is staffed through the normal pipeline (§2): a tier buys placements, never a number of views. The list lives in `SPONSOR_TIERS` (`@quad/core`); the page reads it.

| Tier | A month | What it is, in placements |
| --- | --- | --- |
| Event | $99 | One `event` placement at one campus for the event's run. Name, line, link. Totals when it ends |
| Campus | $249 | A `game` placement at one campus for the month, plus up to two `event` placements there. Optional image (§3). Totals every month |
| Founding | $499 | A `game` placement for every campus (the operator's to make, and a second operator account's to approve under the two-person rule, §2) for the month, so signed-out visitors see it too, plus an `event` placement on every event at the sponsor's campus. Optional image. Totals every month |

When two placements share a slot, each view picks one at random (§1); the page says so, and a sponsor's totals are its own placement's.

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

## 9. Coupons

A placement may carry a **coupon offer**, written into the draft and approved with it by the second admin, like the rest of the placement. It cannot be added later: end the placement and write a new one.

- **Claim.** While the placement is live, its line shows the offer and a **Get my code** button. A signed-in player at a campus the placement is shown at gets a code (`POST /api/v1/slots/coupon/{id}`). Asking again returns the same code: **one per player per offer**, held by a unique index on (placement, player), so two taps at once still make one. A signed-out player is asked to sign in. Codes are listed under You (`GET /api/v1/coupons`). With the `sponsors` money gate closed (`ECONOMY.md` §10), no new code is handed out (`404`); codes already claimed stay listed and can still be redeemed.
- **The code.** `XXXXX-XXXXX`, ten characters drawn with `node:crypto`'s `randomInt` from 30 letters and digits with no `0`/`O`, `1`/`I`/`L` or `U`, so it reads aloud and types without mix-ups (about 49 random bits). **Never the same code twice**, across every player and offer: a unique index on the code, and a draw that collides is drawn again. The database also checks its shape.
- **Redeem.** The player shows the code to the sponsor. An **admin of the player's campus** (or the operator) marks it used in the Sponsors room, or with `POST /api/v1/staff/coupons/redeem {code}` and an `Idempotency-Key` header. **Single use is the database's**: one `UPDATE … WHERE redeemed_at IS NULL` sets the time, the key and the admin together, so of any number of attempts racing exactly one wins, and only that one adds a `coupon_redeem`. A CHECK keeps the three set together. A retry with the winning key gets the same answer; any other is `409` with when it was used.
  - *Why staff, not a sponsor endpoint:* a public endpoint would need a credential per sponsor (issued, stored, rotated, revoked), and anyone holding a code could mark it used and inflate the count a sponsor is shown. The staff desk already has accounts, campus scoping and rate limits, so it is the simpler secure choice. A sponsor's counter staff either have an Afterclass admin redeem codes for them, or send a list. A sponsor-facing redeem page is a later decision for the owner.
- **Until when.** A code can be redeemed until **14 days** after its placement's window ends (`COUPON_REDEEM_DAYS`), shown to the player as "Show it by". Ending a placement early does not cancel codes already claimed.
- **Kept.** A code names a player, so it is personal data (`PRIVACY.md` §1, §5). Codes are deleted **104 days** after the placement's booked end (14 to redeem, `COUPON_KEEP_DAYS` = 90 more for queries), by the API's timed pass (with the event steps, every 30 seconds), and with the player's account (`ON DELETE CASCADE`). The day counts stay; they name nobody.
- A load-test account can claim (so a load run exercises it) but adds no `coupon_claim` or `coupon_redeem`.
- No cap on codes per offer and no "codes left" count: nothing is scarce that is not, and no number is shown that is not counted (ADR-0015).

## 10. The monthly sponsor report

`GET /api/v1/staff/sponsor-report` (admins; `?months=1..36`, default 12) and the **Monthly report** in the Sponsors room, with a **Download CSV** link (`&format=csv`, the same rows). One row per sponsor per month: views, clicks, codes claimed, codes redeemed.

- Built from `daily_counters` and nothing else: the four metrics above, joined to the placement (the key) and its sponsor, summed by the month of each counter's day. Since that day is already the campus day (§4), the month is the campus's month.
- Integer sums, ordered newest month first, then sponsor name, then sponsor id, so the same data gives the same rows every time. A month with nothing counted for a sponsor has no row.
- A campus admin sees placements at their campus and for every campus (as in the room); for an every-campus placement that includes other campuses' counts. The operator sees all.
- House lines are not in it: they are ours, not a sponsor's.
- The CSV quotes names with commas or quotes, and a name starting `=`, `+`, `-` or `@` is prefixed with `'` so a spreadsheet does not run it.
