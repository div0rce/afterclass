# Campus ambassadors

How a player becomes a campus ambassador for a term, what is counted for them and how, what they earn,
the campus board and the certificate. Master plan milestone 15; the engagement line is ADR-0015.

Code: `apps/api/src/platform/ambassadors.ts` (routes), `packages/db/src/platform/ambassadors.ts` (storage,
the counting rule, the bonus), `packages/core/src/platform/ambassadors.ts` (terms, the rules text, the
resume line), `apps/web/src/platform/ambassadors.tsx` (`/ambassadors` and the certificate page),
`apps/web/src/app/(platform)/ambassadors/certificate/[term]/image/route.tsx` (the PNG), the desk room in
`apps/web/src/platform/desk.tsx`. Tests: `apps/api/src/__tests__/platform-ambassadors.integration.test.ts`,
`apps/api/src/platform/ambassadors.test.ts`.

## 1. What it is, and is not

An ambassador is a **player** whose application staff approved for one term at their campus. They share
their link and earn tickets and a cosmetic when students they bring play. It was chosen over unpaid
internships.

- **Not a job.** No money, no hours, no duties, no quota. Nothing happens to an ambassador who shares
  nothing. The page and the Terms say so in those words.
- **No second link.** An ambassador's link is their ordinary invite link, `/r/CODE` (`INVITES.md`). Being
  an ambassador changes what is counted and paid for that link during the term; it never records a
  different kind of invite.
- **Only true numbers.** Every count shown (the dashboard, the board, the desk, the certificate) is read
  from the invite records by one SQL definition (§4). Nothing is estimated, rounded up or seeded.

## 2. Terms

A term is a stretch of the campus calendar (`termOf` in core): **Spring** January to May, **Summer** June to
August, **Fall** September to December. Labels are `S27`, `U27`, `F26`, the same shape as a Quad canvas's
term label. A term starts and ends at midnight on the campus clock (`campusZone`, the tenant's time zone):
Fall 2026 at Rutgers ends at 2027-01-01 05:00 UTC. The instants are stored on the row when the player
applies, so a later change to the calendar never moves a term already applied for.

## 3. Applying and deciding

1. A signed-in player opens `/ambassadors`, reads the rules (`AMBASSADOR_RULES`) and applies with a reason
   of 10 to 500 characters. One record per player per campus per term (unique `(tenant_id, user_id,
   term)`): a second application for the same term is `409`, whatever happened to the first. A load-test
   account cannot apply (`403`). Five applications an hour per player at most.
2. An **admin** of that university (or the operator) opens the desk's Ambassadors room
   (`/admin/ambassadors`), reads the reason and approves or declines. Moderators cannot (`403`), and an
   admin cannot reach another university's application (`404`). The room lists one term at a time, the current one
   first, with a picker for every term that has an application, so past terms never push this term's
   ambassadors out of the list.
3. **Approve** sets `active` and stamps `approved_at`: counting starts at that instant. An application for a
   term that is over can only be declined.
4. **Decline** (`pending` to `declined`) and **remove** (`active` to `removed`) need a reason, kept on the
   staff record (`staff_actions`, `ambassador.decline` / `ambassador.remove`) and never shown to the player.
   A removed ambassador loses the badge, the board, further bonuses and the certificate for that term, and
   their numbers stop at the instant of removal: a student who signs up through the link afterwards is an
   ordinary invite, not counted for the program. The tickets and item they already earned stay theirs.

Every decision commits in one transaction with its staff record and a notification to the player
(`ambassador.approved`, `ambassador.declined`, `ambassador.removed`; each has a line in the inbox, and none is
emailed). A double click acts once: the second
finds the row no longer in the state it needs and answers `404`.

## 4. What is counted

For one ambassadorship, between `approved_at` and the end of the term:

| Number | Definition |
| --- | --- |
| **Link opens** | The `invite_open` daily counts for their code at their campus (`ANALYTICS.md` §13), summed over whole UTC days from the day of approval to the day the term ends. No visitor is recorded. |
| **Sign-ups** | `platform_referrals` with them as inviter, created in the window, whose account is not a load-test account. |
| **Played** (a *real sign-up*) | Of those, the ones whose invite **qualified** (the account played, `INVITES.md` §3) before the term ended. |

So a real sign-up is: referred through their link while they were an ambassador, not synthetic, played at
least once before the term ended. Everything the invite rules already refuse is refused here too, because
it never becomes a qualified referral: inviting yourself (any address of yours), an account that already
existed, a code from another university, an inviter not in good standing. A sign-up from before approval
counts for invites as always but not for the program. An account later found to be a load-test account
stops counting at once (the filter is applied when read).

## 5. The reward

Paid in the same transaction that qualifies the invite (`qualifyPlatform` → `payAmbassador`), after the
inviter's wallet is locked, on top of the ordinary invite payment (`referral.referrer`):

| What | Default | Reward table | Ledger |
| --- | --- | --- | --- |
| Tickets for each real sign-up | 100 | `ambassador.tickets` | kind `ambassador.signup`, key `ambassador:signup:<invited user id>` |
| The **Ambassador** frame (`frm_ambassador`, earned only, never sold), with the first real sign-up | once per player | `ambassador.itemId` | inventory row, source `reward` |
| Cap | 50 paid real sign-ups per ambassador per term | `ambassador.termCap` | past it the count goes on; the payments stop |

Each is paid at most once per invited account: the referral row flips from `pending` exactly once, and the
ledger key is unique per player, so a replay, a retry or five first plays racing pay once (tested). The
cap counts bonuses already paid on the ambassadorship (its `ambassador.signup` ledger rows), under the wallet
lock, so it is exact: a paid account later marked as a load-test account leaves the shown count but frees no
payment slot (tested). The bonus is never paid for a load-test account on
either side, for a sign-up from before approval, for one that plays after the term ended, or to a removed
ambassador. The daily invite ceiling (`INVITES_PER_DAY`, 30 a day per inviter) applies first, as for every
invite. The ambassador is notified (`ambassador.signup`).

## 6. Badge, board and certificate

- **Badge.** While an ambassadorship is active and its term is running, the player's profile carries
  `ambassador: {term}` and shows an "Ambassador" sticker beside the title. It goes when the term ends or
  staff remove it. It is not an item: nothing to equip, nothing kept.
- **Campus board.** `/ambassadors` ranks the campus's active ambassadors for the current term by real
  sign-ups (ties: the earlier approval), up to 50. Pending, declined, removed and load-test ambassadors
  are never on it, nor anyone from another campus (tested). It passes the same gate as every scoreboard
  (`LEADERBOARDS.md`): an active member with a username, not taken off the Invites board or all boards
  by staff, and not blocked by or blocking the viewer (tested).
- **Certificate.** Issued only for an **ended** term, to an ambassador **still active** at its end, with
  **at least one** real sign-up. `GET /api/v1/ambassadors/certificate/{term}` answers only the caller's own;
  anything else is `404`. `/ambassadors/certificate/{term}` shows it, printable (the print stylesheet keeps
  only the certificate), with the resume line to copy: "Campus Ambassador, Afterclass — brought N students
  who played", where N is the true count. The same page links a PNG (US Letter, landscape) drawn by
  `certificateCard` in `apps/web/src/og/cards.tsx`, fetched with the player's own session and sent
  `private, no-store`. Numbers on it are frozen at the end of the term, because a sign-up must have played
  before then to count.

## 7. What is stored

| Where | What |
| --- | --- |
| `ambassadors` | campus, player, term label and its start and end instants, status (`pending`, `active`, `declined`, `removed`), the reason the player wrote, when they applied, when it was approved, when and by whom it was last decided. |
| `ledger_entries`, `inventory_items`, `notifications`, `staff_actions` | The bonus, the frame, the messages and the staff decisions above. |

The reason and the status are new account data: `PRIVACY.md` §1 and §5 and `/privacy` say who sees them.
Migration `20261217143100_ambassadors` creates the table; it is additive.

## 8. Measuring it

Experiment G-04 (`EXPERIMENTS.md`) reads the share of an ambassador's sign-ups that played. Both numbers
are on the desk room for each active ambassador, from the definition in §4.
