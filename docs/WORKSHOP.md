# Workshop

Players draw cosmetics, staff review them, and the shop sells the approved ones on the Community shelf. The creator earns a share of each sale in tickets.

Code: `apps/api/src/platform/workshop.ts` (validation and routes), `packages/db/src/platform/workshop.ts` (storage, the pending limit, staff decisions), `packages/core/src/art/index.ts` (the art format and its validator), `apps/web/src/platform/workshop.tsx` (the `/workshop` room), `apps/web/src/platform/editor.ts` (the editor's operations, pure). Tests: `apps/api/src/__tests__/platform-workshop.integration.test.ts`, `apps/api/src/platform/workshop.test.ts`, `apps/web/src/platform/editor.test.ts`.

## 1. No uploads

A submission is a small piece of JSON, never a file.

- The only art a player can submit is the pixel format the platform already draws: `{ "type": "pixels", "palette": ["#rrggbb", ...], "rows": ["01.0", ...] }`. Each character of a row is a palette index in base 36, or `.` for clear.
- The server accepts exactly those three fields. Any other field (`url`, `src`, `svg`, `html`, anything) refuses the whole submission; it is not silently dropped.
- The drawing must weigh at most 1,024 bytes as JSON (the largest valid one is under 600) and pass the shared validator `validateArt`: a grid no larger than the kind allows, 1 to 16 colours that are each `#rrggbb`, every row the same width, every index inside the palette, at least one cell painted.
- What is stored is the validator's own normalized copy, not what was sent.
- The API has no multipart or binary parser. A request that is not JSON is answered `415`; one larger than the body limit `413`.
- The web renders a drawing as SVG rectangles it builds itself from the palette and rows. Nothing a player typed is ever used as markup, a link, an image address or a style.

Kinds a player can draw, and their largest grid:

| Kind | Grid |
| --- | --- |
| `avatar` | 16 x 16 |
| `collectible` | 16 x 16 |
| `emblem` | 12 x 12 |
| `banner` | 32 x 10 |

Frames, titles and reticles are not drawn in pixels and cannot be submitted.

## 2. Text rules

- **Name:** 3 to 32 letters, numbers, spaces and `' & . ! -`; the same shape as a guild name. Reserved words and blocked terms are refused (`rejectName`, `@quad/config`), exactly as for guild names.
- **Description:** optional, plain words, at most 140 characters. Control characters are dropped. Markup (`<`, `>`), web addresses and blocked terms are refused.
- **Price:** a whole number of tickets from `creator.minPrice` to `creator.maxPrice` (50 to 2,000 by default, `apps/api/src/platform/rewards.ts`).

The name filter is a floor, not moderation. Everything subtler is what review and reports are for (`CONTENT_POLICY.md`).

## 3. Submitting

`POST /api/v1/workshop` creates an item with source `community` and status `pending`. It is not in the shop, cannot be bought and is visible only to its creator and to staff.

- A creator may have at most `creator.maxPending` (3) submissions waiting. The count is taken under a lock on the creator, so parallel requests cannot pass it. One more answers `409` (`too_many_pending`).
- Submissions are rate limited per account.
- Drafts are not stored on the server. The editor keeps the drawing in the browser until it is submitted.

## 4. Review

Moderators and admins of the creator's university (`/admin/workshop`). Nobody reviews their own submission.

| Decision | From | To | Effect |
| --- | --- | --- | --- |
| Approve | `pending` | `active` | On the Community shelf, with the creator's username. The creator is given a copy (source `creator`). Counts toward the `shop.published` achievement. |
| Reject, with a note | `pending` | `rejected` | Never listed. The creator reads the note on their dashboard and in their inbox. |
| Remove, with a note | `active` | `retired` | Leaves the shop. Players who own it keep it and can still wear it. |
| Remove and hide (`hide: true`) | `active`, `retired` | `removed` | Also stops being drawn anywhere. Inventories are untouched. |
| Remove and refund (`refund: true`, admins only) | as above | as above | Each buyer is refunded through the ordinary refund (`ECONOMY.md` §7), in the same transaction as the take-down, wallets in id order: the item leaves their inventory and they get back what they paid. The `staff_actions` line records `refunded`, the number of purchases refunded. Sending it again (a retry, or a refund asked for after a plain take-down) is not an error: it refunds only purchases still standing, and writes a line only when it refunded any. The creator keeps their copy and the shares already paid; taking those back is a separate adjustment. |

Each decision is one transaction: the item changes status, the creator gets an inbox line (`workshop.approve`, `workshop.reject`, `workshop.remove`, with the note), and a line goes to `staff_actions`. A second decision on a submission that is already decided answers `409`, except a remove-and-refund, as above.

## 5. Reports

Any player can report a shop item (`POST /api/v1/reports/content`, target `item`) for `abuse`, `impersonation`, `copyright`, `spam` or `other`. Reports land in the staff queue (`/admin/reports`) with the item itself shown: its drawing, name, description, status and creator. A copyright report is handled like any other: staff look at the drawing and remove the item, with or without refunds, or dismiss the report. Removing an item closes every open report about it.

## 6. Sales and earnings

A community item is bought like any other item (`ECONOMY.md` §5). In the same transaction the creator is paid `creator.shareBps` of the price (70% by default, rounded down) as a `creator.sale` ledger entry keyed `sale:<item>:<buyer>`.

- A retried purchase is the same purchase: the creator is paid once.
- A creator buying their own item is refused as already owned (they hold the copy given on approval). If they somehow do not hold it, the purchase goes through and pays no share.
- The rest of the price leaves circulation.

The dashboard on `/workshop` lists the creator's submissions with status and review note, and for each item the units sold and tickets earned. Both numbers are read from the `creator.sale` lines of the ledger; there is no separate counter.

## 7. Known limits

- A creator cannot edit or withdraw a submission; a rejected one is redrawn and sent again.
- Review is by people. There is no automatic image check.
- Removing with refund pays buyers back from nowhere (tickets are minted) and leaves the creator's shares in place.
