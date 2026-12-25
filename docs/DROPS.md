# Drops

A drop is a code on a sticker. Scanning it opens a page; a signed-in account of that campus claims the drop once while it is open and gets its item. The item is one that is only ever earned, and the page shows the day the drop opened, so the item says "I was there that week".

A drop is reached in one of three ways: a printed QR code (§1 to §7, the launch codes), an NFC tag that signs every tap, or a code that rotates on a staff phone (§8). Drops open together are a season with a bonus for the set (§9), a claim may roll a rare colour (§10), and a season that is the week's game is The Hunt (§11). All of them end in the same claim.

Code:
- `packages/core/src/drops/index.ts`: the rules and the API types. It is pure.
- `apps/api/src/platform/drops.ts`: routes.
- `packages/db/src/platform/drops.ts`: storage (`drops`, `drop_claims`).
- `apps/web/src/platform/drop.tsx`: the page at `/d/<code>`.
- `apps/web/src/platform/desk-drops.tsx`: the staff desk at `/admin/drops`, and the sticker.
- `apps/web/src/platform/qr.tsx`: the QR code, drawn in the page.
- `apps/api/src/platform/drop-tags.ts`: what proves a tap, and the rotating code. It reads no clock, database or environment.
- `apps/api/src/bin/drop-tag.ts`: prints what to write to one tag.
- `apps/web/src/platform/hunt.tsx`: The Hunt at `/hunt` and the season at `/drops`.

## 1. A code

A code is 12 characters from `0123456789abcdefghjkmnpqrstvwxyz` (no i, l, o or u), 60 random bits. It is read the same however it is typed: case, spaces and dashes are ignored, `i` and `l` read as `1`, `o` as `0`, `u` as `v`. A code that is not a code, or names no drop, is the same `404`, so a guess learns nothing.

Sixty bits and the read limit (120 a minute per address) mean codes cannot be found by trying. A code is not a secret from the people at the sticker: anyone who sees it may claim, once.

## 2. A claim

1. The page is readable signed out. It shows the item, the place, the day it opened and how many accounts have claimed, and asks for a sign-in.
2. A signed-in account of the drop's campus claims with one press while the drop is live. The claim row and the item are written in one transaction.
3. One claim per account and drop, by the table's primary key. Scanning again, pressing twice or two requests at once all end with one claim and one item; the second answer is `200`, not an error.
4. Before the window opens and after it closes (or staff end it) a claim is refused with `409`. A claim already made stands for good.
5. An account of another campus cannot claim (`404`), and is told the drop is for the other campus.

A claim costs nothing and pays no tickets. The item cannot be bought: a drop refuses an item that has a price (ADR-0015: no paid loot, and the date on a dated item stays true).

## 3. The count

"N claimed" is the number of claim rows for the drop from real accounts. Load-test accounts are left out (`TESTING.md`, "Synthetic accounts"). Nothing is shown when the count is 0, so the page never shows a made-up or padded number. There is no "only N left": a drop has no stock.

Each claim also adds one to the day's `drops` / `claimed` counter (`ANALYTICS.md`). A drop that names a shop also adds one `drop_visit` for the shop, and one `drop_repeat` when the player had already claimed another drop of that shop (`SPONSORS.md` §13). Neither holds the account.

A sticker's address carries `utm_source=qr&utm_medium=sticker&utm_campaign=<code>`. The visit counter counts it like any tagged link, so Growth shows how many new visitors each sticker brought, and the page takes the tags off the address. That number is visitors without an account in this browser; it is not the number of scans.

## 4. Staff

`/admin/drops`. A moderator can read and print. An admin makes and ends.

- **Make.** A name (60 characters), a place (80), an earned-only collectible of this campus or the shared catalog, and a window of at most 120 days. A drop may name the **shop** it sits in (a sponsor on record), so its claims are counted as that shop's visits. An optional sponsor placement of that shop may be attached, one with a coupon or a feed card: a coupon's offer then shows under the drop as a ticket, labelled Sponsored and "Presented by", with the shop drawn in its own look on the stub (`SPONSORS.md` §15), only while that placement is approved, paid for if it is billed, and live (`SPONSORS.md`); a feed card shows the drop's item and where it is waiting. A drop that names the shop and no placement shows on any of that shop's feed cards at its campus.
- **Make, beyond a printed code.** How it is claimed (printed code, NFC tag or rotating code, §8), the season it belongs to (§9), a rare colour with its odds (§10) and a hint for the feed (§11) are optional. An NFC tag shows the link to write to it and its tap count in place of a sticker; a rotating drop has **Show the code**. Seasons are listed and made in the same room.
- **Print.** A sheet of four stickers on Letter paper. A sticker shows the QR code (black on white, error correction M, a four-module quiet zone), the name, the day it opens, and the code in letters for a phone that will not scan.
- **End.** Asks first, because it cannot be undone. Stickers stop working at once; every claim made stays.

A drop is never edited after it is made: its name and date are what the claimed item means. To change one, end it and make another.

## 5. The page

`/d/<code>` follows `DESIGN.md`: the item on its plinth is the page, with the date stamped above it, the name under it and one key. Each state is finished:

| State | What shows |
| --- | --- |
| Live, signed out | The item, "Sign in with your campus email to claim it", a sign-in key that comes back to this page |
| Live, signed in | "One per account. Free." and Claim |
| Claimed | A "Yours" stamp on the item, the day it was claimed, a key to the locker |
| Not open yet, or ended | The item in grey, the day it opens or that it has ended, and a way on |
| Not a drop | "Scan the sticker again", and a way on |

A long name shrinks before a word has to break.

## 6. Privacy

A claim stores the drop, the account, the campus, the time and whether it rolled the rare colour. It does not store where the phone was: a drop's place is the words staff typed. A tap stores the tag's own id and counter on the drop, and a hold stores a hash of a random token and, once spent, the account that spent it; holds are cleared a day after they run out, on the next tap or code anywhere, the next spot staff end, or the next read of The Hunt or its result. A full set stores the season, the account and the time. Claims are deleted with the account (`PRIVACY.md`). Nobody sees who claimed a drop; the page shows only the count.

## 7. Tests

- `apps/api/src/platform/drops-rules.test.ts`: codes, the window, the sticker address.
- `apps/api/src/__tests__/platform-drops.integration.test.ts`: every route against the database, campus isolation, load-test accounts, account deletion.
- `apps/web/src/platform/drop.test.ts`, `qr.test.ts`: the page's words and dates, and the QR path.
- `apps/api/src/platform/drop-tags.test.ts`: the tag's signature against NXP's published example and the CMAC standard's examples, a tap signed for one drop refused by another, and the rotating code's half minute.
- `apps/api/src/__tests__/platform-drops-tags.integration.test.ts`: a forwarded tap refused, holds running out and spent once, rotating codes, the rare roll giving exactly one colour, the set bonus paid once, a hunt's week and its settled result.
- `apps/web/src/platform/hunt.test.ts`: The Hunt's words in every state.
- `scripts/e2e-platform.mjs`: in a browser, a signed tap claimed, the same link refused for a second account, the set row and The Hunt's page.

## 8. A tap, and a rotating code

A printed code proves only that someone has seen it, so a photo of it claims as well as the sticker does. Two kinds of drop prove more. Both end in a **hold**: the server's word, good for 15 minutes, that this browser was at the spot. A claim of such a drop spends one hold.

### 8.1 An NFC tag

The tag is an NTAG 424 DNA. It holds one link, `/d/<code>?e=…&c=…`, and rewrites `e` and `c` itself each time a phone reads it (NXP AN12196, "Secure Unique NFC message"):

- `e` is the tag's own 7-byte id and its read counter, encrypted with the tag's first key.
- `c` is a signature over that id and counter, made with the tag's second key.

The server (`POST /api/v1/drops/{code}/tap`):

1. Derives the drop's two keys from `AFTERCLASS_HASH_SECRET` and the drop's code. Every tag has its own pair; they are never stored and never sent to a browser.
2. Decrypts `e` and checks `c`. A link the tag did not write is refused (`403`).
3. Takes the tap only if its counter is **above every counter taken before** for that drop, in one statement. A link that was already opened, an older one, or a forwarded one is refused (`409`). The tag's id is kept from its first tap, and a tap from any other tag is refused.
4. Answers with a hold.

So a tap link works once. Sending it to a friend sends a dead link; sending the page that follows it sends a hold that makes one claim, which is the sender's own.

Without `AFTERCLASS_HASH_SECRET` the server can only make printed codes. The secret is set once and kept (`DEPLOYMENT.md` §10): changing it changes every tag's keys, and every tag already written would have to be written again.

**Writing a tag.** On the server, `AFTERCLASS_HASH_SECRET=… pnpm --filter api drop:tag https://afterclass.lol <code>` prints the link, where the tag's two fields go in it, and the two keys. Write them with an NFC writing app that sets up Secure Dynamic Messaging on NTAG 424 DNA. Add `--tap <tag id> <counter>` to print a signed link as that tag would send it, for trying a drop before its tag exists. The staff desk shows the link and the tag's counter, never a key.

### 8.2 A rotating code

For a club table. The drop's page on the staff desk has **Show the code**: a full-screen QR code that changes every 30 seconds. The code is six characters derived from the secret, the drop and the half minute; the server takes this half minute's and the one before, so a scan at the turn still works. Everyone in the room can scan the same screen. A photo of it is dead within a minute. A moderator may show the code; it is never stored.

### 8.3 The page

A tap or scan lands on the same page as a printed code. The page hands the proof to the server at once and replaces it in the address with the hold, so a reload never sends a tap twice and the sign-in link comes back with the hold.

| State | What shows |
| --- | --- |
| Opened with no tap | "To claim it, tap the tag." (or "scan the code on the screen"), no Claim key |
| Tap held, signed out | "Got it. Sign in with your campus email in the next 15 minutes." and the sign-in key |
| Tap held, signed in | Claim |
| Hold ran out or was used | "That ran out. Tap the tag again." |
| Tap refused | The reason, and the same way back |

An account that has already claimed sees its claim, tap or no tap, and spends no hold.

## 9. Seasons and the set

A season is a set of up to 12 spots that are open together, for at most 60 days, and one item for finding all of them. An admin makes the season, then makes each spot with the season picked; a spot's window sits inside its season's.

- A spot's page shows the set **as the items themselves**: one small item per spot, in colour once the viewer holds it and a plain shape until then, with the bonus item last in a ring. There is no bar and no percentage. The same row in words is its label for a screen reader.
- The claim that completes the set writes one row (`drop_set_claims`) and gives the bonus item in the same transaction. Claims, a spot being ended and a spot being added take one lock per season, so two claims at the same moment still pay the bonus, and the 12-spot limit and "no new spot once someone holds the set" hold however many requests arrive at once. One row per account and season, so the bonus is given once.
- A spot staff end early (a tag went missing) leaves the set, and every account that then holds the rest is given the bonus at that moment. Only while the season is open: once its window has closed (or its hunt is settled) a spot can no longer be ended (`409`), so the set and its counts stay as they closed.
- Once any account holds the set, the season takes no new spot.
- `/drops` shows the campus's season now, the next one, or the last one.

## 10. The rare colour

A drop may name a second item, the rare colour, and odds from 1 in 2 to 1 in 1000. Each new claim rolls once on the server (`crypto.randomInt`) and gets either the usual item or the rare one, never both. The roll is stored on the claim and never made again.

The page shows the rare item and "1 in N claims gets this colour." N is the stored number the roll uses, so the odds shown are the odds played (ADR-0015). The roll is free and cannot be bought, retried or improved: one claim per account, and neither item has a price. Either colour counts toward the set. The staff desk shows how many claims have rolled it.

## 11. The Hunt

The Hunt is a weekly game: a season marked as a hunt, open Monday to Friday on the campus clock. A campus has one hunt at a time, checked and stored under one lock so two requests cannot both open the same week. The page shows its days on the campus clock, whatever zone the phone is in. Its game id is `hunt`, and its week is whichever one an admin opens it for.

- **The page** (`/hunt`) is the street: a plinth per spot with its item on it and the place under it as the hint, and the bonus at the end. There is nothing to press; a spot is claimed by going to it.
- **A find is a play.** Each new claim in a hunt is reported to the platform like any game's move (`recordPlay`), so the streak, the day's active count and profiles follow.
- **Crews.** The page ranks crews (guilds) by the finds of their members, most first; between equals, the crew whose last find came first. The table is live, so it is shown only while the week is open: once the hunt is settled the page shows the stored result and no table, and a member leaving a crew later changes nothing a player sees.
- **Friday.** The first read of The Hunt or of its result after the week ends settles it once, along with any other hunt of the campus that is due, so a hunt is settled even when the next one was staged before it ended: accounts that found a spot, finds in all, accounts with the whole set, and the top crew are counted and stored on the season with the time. The stored result never changes after, whoever joins or leaves a crew. `repo.drops.huntResult(tenantId, now)` is what the feed's Friday card reads.
- **Hints.** A drop may carry one line staff wrote for the feed's hint card: what to look for, never where. `repo.drops.liveHints(tenantId, now, exceptUserId?)` returns the hints of drops that can be found now.

Load-test accounts are in none of these counts.

The first-party catalog holds a Spring 2027 set to run a hunt with: six items, a gold colour of each, and the item for the set (`col_s27_*`).
