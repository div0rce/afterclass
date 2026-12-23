# Drops

A drop is a code on a sticker. Scanning it opens a page; a signed-in account of that campus claims the drop once while it is open and gets its item. The item is one that is only ever earned, and the page shows the day the drop opened, so the item says "I was there that week".

This is the first part of the spring plan's drops (M28): a QR code. A tap (NFC) drop and a paid sponsor drop come later and reuse the same claim.

Code:
- `packages/core/src/drops/index.ts`: the rules and the API types. It is pure.
- `apps/api/src/platform/drops.ts`: routes.
- `packages/db/src/platform/drops.ts`: storage (`drops`, `drop_claims`).
- `apps/web/src/platform/drop.tsx`: the page at `/d/<code>`.
- `apps/web/src/platform/desk-drops.tsx`: the staff desk at `/admin/drops`, and the sticker.
- `apps/web/src/platform/qr.tsx`: the QR code, drawn in the page.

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

- **Make.** A name (60 characters), a place (80), an earned-only collectible of this campus or the shared catalog, and a window of at most 120 days. A drop may name the **shop** it sits in (a sponsor on record), so its claims are counted as that shop's visits. An optional sponsor placement of that shop may be attached, one with a coupon or a feed card: a coupon's offer then shows under the drop as a ticket, labelled Sponsored and "Presented by", only while that placement is approved, paid for if it is billed, and live (`SPONSORS.md`); a feed card shows the drop's item and where it is waiting. A drop that names the shop and no placement shows on any of that shop's feed cards at its campus.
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

A claim stores the drop, the account, the campus and the time. It does not store where the phone was: a drop's place is the words staff typed. Claims are deleted with the account (`PRIVACY.md`). Nobody sees who claimed a drop; the page shows only the count.

## 7. Tests

- `apps/api/src/platform/drops-rules.test.ts`: codes, the window, the sticker address.
- `apps/api/src/__tests__/platform-drops.integration.test.ts`: every route against the database, campus isolation, load-test accounts, account deletion.
- `apps/web/src/platform/drop.test.ts`, `qr.test.ts`: the page's words and dates, and the QR path.
