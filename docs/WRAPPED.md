# Semester Wrapped

On the last day of classes each player gets their term back as a handful of cards. A card is one number and one picture, and the card is its own share image: the page shows a picture, and Share hands over that same picture. This is M31 of the spring plan. The room's end-of-term snapshot is a separate piece of work and is not described here.

Code:
- `packages/core/src/wrapped/index.ts`: the rules and the API types. It is pure.
- `packages/db/src/platform/wrapped.ts`: the counts, read from tables other features already keep. Wrapped has no table of its own.
- `apps/api/src/platform/wrapped.ts`: the route.
- `apps/web/src/og/wrapped.tsx`: a card as a picture, and the page's link preview.
- `apps/web/src/platform/wrapped-art.tsx`: the eight drawings.
- `apps/web/src/platform/wrapped.tsx`, `wrapped-share.ts`, `wrapped.css`: the page at `/wrapped`.
- `apps/web/src/app/(platform)/wrapped/card/[kind]/route.tsx`: one card as a PNG.

## 1. The term, and the day it opens

The campus calendar (`packages/config/src/liveops.ts`, `LIVEOPS.md`) decides everything about time. No date is written into Wrapped, and a campus without a calendar has no Wrapped.

1. Only fall and spring have one.
2. It opens at campus midnight on the **last day of classes**: the day before reading days, or before finals when a term lists no reading days, or the term's last day when it lists neither. For Rutgers–New Brunswick, spring 2027 opens on May 3.
3. Before that, from the first day of classes, the page says the day it opens and shows no numbers.
4. It stays open through finals and the break after, until the next fall or spring term starts.
5. A term that began before the campus's `WRAPPED_SINCE` day (`packages/config/src/liveops.ts`) has none. Rutgers is set to 2027-01-01, so the first Wrapped is spring 2027 and fall 2026 never shows. Changing that one value changes it.

## 2. What is counted

The span runs from campus midnight on the first day of classes up to the midnight Wrapped opens. The opening day itself is not counted. So every number but one is settled before anyone sees it, and its card reads the same on May 3 as it does in August. The one is `items`: it counts what is still in the locker, so selling or returning an item from the term afterwards lowers it, and can take the card away.

Every number is the signed-in player's own, at their own campus, read from stored rows when the page asks. Nothing is estimated, rounded or compared with anyone else (ADR-0015).

| Card | The number | Read from |
| --- | --- | --- |
| `days` | Campus days with a play on any game | `active_days` |
| `streak` | The longest run of those days in a row | `active_days` (freezes do not join two runs: a frozen day was not played) |
| `daily` | Daily games played to the end | `daily_runs` with `provisional` set (a run the settlement closed for a player who left has `finished_at` and no `provisional`, and is not counted) |
| `pixels` | Pixels placed on Quad; one Burst is one | `pixel_events` of type `PixelPlaced` with no `burst_of` |
| `matches` | Quick matches won, on either side | `feed_events` of kind `quick.won` where the player is the actor |
| `drops` | Drops claimed | `drop_claims` |
| `items` | Items that came into the locker in the term and are still in it, however they came. One sold or returned since is not counted: no row remembers it | `inventory_items` by `acquired_at` |
| `tickets` | Tickets that came in | `ledger_entries` with a positive `delta`, leaving out a kind that ends in `.refund` |

Two of these are read from somewhere that is not the obvious table, on purpose:

- **Quick matches** are counted from the feed's record of a win. The match rows are deleted after 90 days (`PRIVACY.md` §5) and a term is longer than that. A player who asked to be hidden from the feed is still recorded there, so their own count is whole. A win whose feed record failed to write is not counted: the feed record is best-effort (`FEED.md`).
- **Days** come from `active_days`, which holds one row per campus day with a play. It is the table DAU is counted from, so a "day you showed up" is the same day everywhere else in the product.

A card is shown only when its number is at least 1. A run of one day is not a run, so `streak` needs 2. A player who did nothing gets no cards and a screen that sends them to play. There is no card with a zero on it.

## 3. The cards as pictures

`GET /wrapped/card/<kind>` answers one card as a 1080 by 1920 PNG, the shape of a phone story: the term's stamp, the number, its picture standing on an ink counter, one line, and the campus's name. It is drawn by `next/og` with the site's own typefaces.

- The route asks the API with the session that asked it and draws only what the API answered. Nothing in the address can change a number.
- No session, a kind that is not a card, a Wrapped that is not open, or a card the player does not have: `404`.
- `Cache-Control: private, no-store`. No cache holds one, so a second player signing in on the same browser never gets the first player's picture.
- A card carries no handle and no name. What it says about a person is what that person chose to post.

There is no address that shows one player's Wrapped to another, and no public page per player. `/wrapped` has an ordinary link preview with no numbers on it.

## 4. The page

`/wrapped` is a signed-in room on the platform host, reached from You.

- The cards sit side by side, one to a screen. A swipe, the arrow keys or the two turn keys move between them, and a row of marks shows which one is up.
- Each card is the picture from §3, with the whole card as its alt text ("41 days you showed up, Spring 2027").
- **Share** gives the card's file to the phone's share sheet. The file for the card in view is fetched before the tap, because a browser opens the sheet only for a moment after one. The page is keyed by the signed-in player, so when the account changes the last player's cards go and the new player's are asked for. Where a browser cannot share a file, the file is saved instead and the key says "Saved".
- Signed out, before it opens, with nothing to show, and when the load fails, the page is one card of the same shape with a drawing, one line and one key.

### 4a. In the feed

The catch-up tells a player once that their Wrapped has opened (`FEED.md` §3a, `wrapped`): the term, the first of their own cards as one small line, and a key to this page. It is the same read as the page, so it shows nothing the page does not, and only to the player it is about. A reader who last caught up on or after the opening day is not told again, and a term they did nothing in is no card.

## 5. What is measured

- A finished share adds one to the day's `share` counter under the surface `wrapped` (`ANALYTICS.md` §13). A closed share sheet or a saved file is not a share.
- A page view is counted as surface `wrapped`, like every page.

Neither counter holds who.

## 6. Safety

- The API route needs a session, reads only the caller's rows and is limited to 60 a minute per account (`wrapped`).
- The page never computes a number. It shows pictures the server drew.
- Wrapped stores nothing, so there is nothing new to keep or delete.

## 7. Tests

- `apps/api/src/platform/wrapped-rules.test.ts`: the opening day, the span on the campus clock, the longest run, which cards show, and each line.
- `apps/api/src/__tests__/platform-wrapped.integration.test.ts`: each of the eight numbers against Postgres, with rows written the instant before the span, at its first instant, at its last and the instant after; another player's rows; another campus's rows; nothing counted after it opens.
- `apps/web/src/og/wrapped.test.tsx`: every card renders as a 1080 by 1920 PNG; the route answers nothing without a session, for a bad kind, before opening or for a card the player lacks.
- `apps/web/src/platform/wrapped.test.ts`: sharing (shared, closed, saved, failed), and where the page lives.
