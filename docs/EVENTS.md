# Events

Free competitions inside one university: staff define them, players or guilds enter, scores come from real play, and prizes are tickets and catalog items. Nothing is charged and nothing is paid in money.

Code: `apps/api/src/platform/events.ts` (rules, routes, timed steps), `apps/api/src/security/access-codes.ts` (invite-only access codes), `apps/api/src/platform/bracket.ts` (single-elimination math, pure; it lives in `packages/core/src/platform/bracket.ts`, shared with RPS), `packages/db/src/platform/events.ts` (storage; every change runs under the event's row lock), `apps/web/src/platform/events.tsx` (the `/events` room), `apps/web/src/platform/desk-events.tsx` (the staff screens). Tests: `apps/api/src/__tests__/platform-events.integration.test.ts`, `apps/api/src/__tests__/platform-event-codes.integration.test.ts`, `apps/api/src/platform/events.test.ts`, `apps/api/src/platform/bracket.test.ts`.

## 1. Events are free

`entry_fee_cents` and `cash_prize_cents` exist on the `events` table and are always 0.

- `PAID_EVENTS_ENABLED` in `apps/api/src/platform/events.ts` is a constant set to `false`. No request, setting or environment variable changes it, and no code reads it to take or pay money, because there is no payment code path. It is reported to staff as `paidEventsEnabled` so the desk can say so.
- Creating or editing an event with `entryFeeCents` or `cashPrizeCents` set to anything but `0` is refused: `422`, `error.details.reason: "paid_events_disabled"`.
- The database refuses the columns too: `CHECK events_no_money (entry_fee_cents = 0 AND cash_prize_cents = 0)`.
- There are no withdrawals. Tickets have no cash value (`ECONOMY.md` §1).

Turning any of this on is a legal and compliance decision first (`PLATFORM_MANIFEST.md`, known blockers, K3) and would need new code, a migration that drops the constraint, and review. It cannot happen by configuration.

For cash prizes the legal decision is a checked gate: `CASH_PRIZES_CLEARED` in `packages/config/src/legal.ts` stays `false` until the repo holds a dated attorney determination and an ADR amending ADR-0011 §2.7 that cites it, and `PAID_EVENTS_ENABLED` cannot be `true` while it is `false` (`docs/legal/README.md`). Clearing the gate is necessary, not sufficient.

## 2. Where an event stands

The stored `status` is one of `draft`, `published`, `cancelled`, `completed`. Everything between "published" and "completed" is a matter of time, and is worked out on the server from the stored times and the server's clock (`eventState`). A client never says what state an event is in.

| State | When |
| --- | --- |
| `draft` | Staff are still writing it. Only staff can see it. |
| `upcoming` | Published; registration has not opened. |
| `registration` | `registrationOpensAt` ≤ now < `registrationClosesAt`. Entering and withdrawing happen here and nowhere else. |
| `closed` | Registration is over; the event has not started. A bracket is drawn here. |
| `live` | `startsAt` ≤ now < `endsAt`. |
| `ended` | Past `endsAt`, results not yet made final. |
| `completed` | Staff made the results final. Ranks are frozen and prizes paid. |
| `cancelled` | Staff cancelled it. Nothing is paid. A draft cancelled before it was ever published stays hidden from players, like a draft (`published_at` is empty). |

Times must be in order: registration opens, then closes, then (at the same moment or later) the event starts, then it ends. An event runs at most 60 days.

Completed and cancelled events stay readable at their address for good, except a draft cancelled before it was published: only staff ever see that.

## 3. Entering

An event is `solo` or `guild` (`entryKind`).

- **Solo:** a player enters themselves. One entry per player.
- **Guild:** the guild's owner or an officer enters the guild; only they can withdraw it. One entry per guild. A suspended or disbanded guild cannot enter.

Rules, checked in this order, first refusal wins (`entryRefusal`; the reason is returned in `error.details.reason` and shown on the page):

| Reason | Meaning |
| --- | --- |
| `not_open` | Registration is not open. |
| `entered` | Already in. An entry staff removed (forfeit, disqualified) cannot be entered again. |
| `no_guild`, `not_officer` | Guild events only. |
| `too_new` | The account is younger than `eligibility.minAccountAgeDays`. |
| `not_played` | `eligibility.mustHavePlayed` and the player has never played the event's game. |
| `full` | Entries that stand have reached `capacity`. An event with no capacity given holds the most it can: 5,000 for a leaderboard, 256 for a bracket. |
| `code_required` | Invite-only events only: no access code was given (§3a). |
| `code_invalid`, `code_expired`, `code_used_up` | The code given does not open this event (wrong, or revoked), has expired, or has been used as many times as it allows. |

Everything that can change between two requests (state, the player's entry, their guild role, how many are in) is read again inside one transaction that first locks the event's row. Capacity cannot be oversold however many requests arrive together, and a player cannot hold two entries. Account age and "has played" are read just before the lock; neither can go backwards.

Once a bracket is drawn nobody enters or withdraws, whatever the clock of the server answering says (`not_open`): the draw is checked under the same lock.

A player may withdraw until registration closes, and may enter again while it is still open. After that an entry leaves only by a staff forfeit or disqualification, which is on the record.

A solo entry counts toward the entrant's `event.enter` achievement; a guild entry counts for every member on the guild's roster by registration close (`ACHIEVEMENTS.md` §3).

**A guild entry's roster** is stored when registration closes (`event_entry_members`): the first timed pass after the close writes, under the event's lock and in one transaction with a bracket's draw, every member who joined by then, and marks the event `rostered_at`. Score, prizes, notices and achievements read that stored roster from then on, so a member who leaves, is removed, or leaves and joins again after the close stays in the event, and anyone who joins later is not. Until it is stored, the guild's members who joined by the close stand in for it. Once it is stored the event takes no new entry, whatever the entering server's clock says. Finalizing or cancelling after the close stores it too, in case no pass has run since; before the close nothing is stored, so a refused early finalize leaves registration open.

### 3a. Invite-only events

Staff tick **Invite only** when they define an event (`inviteOnly`, a draft only, like the rest of the definition). Everyone at the school still sees the event; entering takes an access code. The page shows a code box instead of the Enter button.

**Codes.** A moderator or admin makes them on the event's desk page: `POST /api/v1/staff/events/{slug}/codes` with `maxUses` (1 for one person, up to 5,000 to hand one code to a group; in a guild event one use lets one guild in) and `expiresAt` (in the future). An event has at most 200 codes. Codes can be made for a draft, and not once an event is completed or cancelled.

- A code is 12 characters of `0-9 A-Z` without `I L O U` (60 random bits), shown as `ABCD-EFGH-JKMN`. Players may type it in any case, with or without dashes or spaces, and an `O` is read as `0`, an `I` or `L` as `1`.
- **Only the SHA-256 of the code is stored** (`event_access_codes.code_hash`). The code itself is in one response only, the one that made it; the desk says so and offers to copy it. The list (`GET .../codes`) and the staff record (`event.code.create`, `event.code.revoke`) name a code by its id.
- `POST .../codes/{id}/revoke` stops a code at once. A revoked code answers `code_invalid`, the same as a code that never existed. Players already in stay in.

**Redeeming.** `POST /api/v1/events/{slug}/enter` with `{ "code": "ABCD-EFGH-JKMN" }`. Under the event's row lock, with everything else in §3:

1. The code is checked last, after every other rule, so a code is never spent on an entry another rule refuses.
2. Entering counts one use (`uses + 1`, only while `uses < max_uses`, not expired, not revoked; the table's `CHECK` refuses more uses than allowed whatever the code does), and the entry keeps which code it came in with (`event_entries.access_code_id`).
3. A player (or guild) who withdraws and enters again while registration is open needs no code and uses nothing: their entry already came in with one. A use is never given back.

Because every redemption runs under the same lock, many players racing for the last use of a code get exactly as many entries as it allows.

**Guessing.** On top of the entry budget (30 a minute), a request that carries a code counts against `event-code`: 10 a player per 10 minutes, then `429`. With 2^60 possible codes, guessing one is out of reach. Codes are random and long, so a fast hash is enough; a slow one (as continuitykit used for codes people choose) would add nothing.

## 4. Leaderboard events

The score is real activity and nothing else: the event's game, the days the event spans, the same per-day tally the scoreboards read (`game_days`, `LEADERBOARDS.md`). There is no second way of counting.

- **Window.** Plays are tallied per UTC day, so an event counts whole UTC days: from the day of `startsAt` through the day of the last instant before `endsAt`. Start and end an event at midnight UTC for an exact window. The page shows the days counted.
- **Solo score:** the entrant's tally for the game over the window.
- **Guild score:** the guild rule from the guild board (`rewards.guild.scoreTop` best members, each capped at `rewards.guild.scoreMemberCap`), over the window, counting only members who were on the roster when registration closed. Joining a guild after that adds nothing.
- **Removed players.** A player staff removed from every board, or from a board of the event's game, has no score in the event (and adds nothing to their guild).
- **Ranks.** Highest score first; ties share a rank and the next rank is skipped (1, 1, 3). An entrant with no score has no rank and wins nothing.

Standings are computed on each read while the event is live or ended, and frozen on the entries when results are made final.

A leaderboard event needs a game that has a plays board.

## 5. Bracket events

Single elimination. Results are reported by staff, match by match.

- **Draw.** When registration closes, the entries that stand are put in an order fixed by a hash of the event and each entry (nothing anyone chose), and that order is stored as each entry's `seed`. Seed 1 meets the lowest seed, and so on; the top two can only meet in the final.
- **Byes.** A field that is not a power of two leaves the top seeds without a first opponent. They go straight to round two. Two byes never meet.
- **Reporting.** Staff name the winner of a match that is ready (and scores, if kept). The winner moves to the next match. A result can be corrected until the next match its winner went to has itself been reported.
- **Forfeit and disqualification.** The entry is out: its opponent in any match not yet reported goes through without playing. A reported result stands.
- **Places.** The winner of the final is 1st, the loser 2nd, both losing semi-finalists 3rd, the four losing quarter-finalists 5th, then 9th, 17th, 33rd. An entry that is out has no place. A field of one wins unopposed. A bracket's prize table may name only these places (1, 2, 3, 5, 9, 17, 33); any other is refused with `422` when the event is defined.

A bracket holds at most 256 entries (it is recomputed and rewritten as a whole on each change).

## 6. Making results final

`POST /api/v1/staff/events/{slug}/finalize`, once the event has ended (leaderboard), or once it has started and every match is decided (bracket). Under the event's lock, in one transaction:

1. Each entry that stands gets its final `score` and `rank`. A leaderboard's standings are read inside this same transaction, so the ranks paid are those of the entries locked here.
2. The event becomes `completed`.
3. Prizes are paid by place from the event's prize table. Every prize item is locked first (key share, what a grant takes), then every wallet a prize goes to, each in id order. That is the order a purchase and a workshop take-down's refunds use too, so a payout cannot deadlock with another payout, a purchase, or a take-down refunding a prize item. Tickets go through the ledger (`applyLedger`, kind `event.prize`, key `event:<event>:<entry>` per player, so a second attempt writes nothing). Items are granted with `grantItem` (source `reward`); a player who already owns the item keeps the one they have. An item removed from the catalog since the event was defined is not handed out and nothing replaces it; that place's tickets are still paid. The item is no longer shown on the event's prize table. An event cannot be defined with a removed item.
4. Every player in the event gets an inbox line with their result, and each winner another with their prize.
5. One `event.finalize` line is written to `staff_actions`.

Sending the request again finds the event completed and changes nothing (`already: true`). Two staff sending it at once: one does the work, the other waits for the lock and then finds it done.

- A tie for a place pays each of the tied entries that place's prize.
- A guild's prize is paid to each member who was on the roster when registration closed, except, in a leaderboard event, a member removed from the game's boards or from the `guilds` board (who also added nothing to the guild's score).
- Forfeited, disqualified and withdrawn entries are ranked nowhere and paid nothing.
- A cancelled event cannot be made final and pays nothing.
- First place counts toward `event.win` for the solo winner, or for every member of the winning guild's roster at registration close. Everyone handed a prize item is checked too, so an item that completes a collection unlocks `shop.collector` there and then.

Prizes are at most 8 places, each tickets (up to 100,000 per player), a catalog item, or both. Prize tickets are minted (`ECONOMY.md` §3), which is why only admins define events.

## 7. What staff can do

| Action | Role | Record in `staff_actions` |
| --- | --- | --- |
| Create a draft, edit a draft | admin | `event.create`, `event.update` |
| Publish (while registration is not yet over) | admin | `event.publish` |
| Cancel, with a reason (any time before results are final) | admin | `event.cancel` |
| Disqualify or forfeit an entry, with a note; put one back (before a bracket is drawn) | moderator | `event.disqualify`, `event.forfeit`, `event.reinstate` |
| Report a bracket match | moderator | `event.report` |
| Make or revoke an access code of an invite-only event | moderator | `event.code.create`, `event.code.revoke` |
| Make results final | moderator | `event.finalize` |

A staff member who is in an event, themselves, through their guild, or on a guild roster it stored (leaving the guild afterwards does not change that), cannot disqualify, forfeit or put back its entries, report its matches or make its results final (`403`). Another staff member does it. Putting an entry back is refused (`409`) when the event is full.

A published event cannot be edited: it is what players signed up for. To change one, cancel it and publish another.

The note on a removed entry is shown to staff and to the player (or guild members) it concerns, not to anyone else.

## 8. Telling players

Inbox lines (`/notifications`): `event.started` when an event they are in starts, `event.results` when results are final, `event.prize` for each prize, `event.cancelled` if it is cancelled.

Text messages: only an event staff marked **major**, only to players who are in it, once, within the 15 minutes before it starts (a bracket drawn earlier, at registration close, waits for that window), through `platform.texts.request` with the `eventStarting` message (category `event`). The text service still applies all its own rules: the player must have turned event texts on, allowed hours, the budget (`NOTIFICATIONS.md`). An event that is not major never asks for a text.

Timed steps (storing rosters and drawing a bracket, the reminder, the start notice) are each taken once, so several servers or readers noticing at the same moment do the step once. They run from a 30-second timer in the API process and whenever events are read. A step is marked taken (`reminded_at`, `started_at`) only in the transaction that wrote what it sends: the start notices are inserted in that transaction, and the reminder's text requests (one per player per key, so asking again is a no-op) are all recorded before it commits. A pass that fails partway leaves the step open, and the next pass sends each notice and text exactly once. The mark is made only while the event is still published: a cancel that commits while a pass runs rolls that pass's notices back (texts already requested stay requested). A pass that finds another one working on the step skips it rather than waiting.

## 9. Known limits

- The window of a leaderboard event is whole UTC days (§4).
- Entries are ranked in memory on each read; an event holds at most 5,000 entries, a bracket 256.
- A guild's roster is stored by the first pass after registration closes (the 30-second timer, or the next read of events): a member who leaves in that gap is not on it. The pass compares join times with the close, so anyone who joined after the close is never on it.
