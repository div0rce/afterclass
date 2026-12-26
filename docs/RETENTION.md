# Afterclass: Streaks, Freezes, Dailies and the Comeback Bonus

Why a player comes back tomorrow, built to ADR-0015: real counts, real deadlines, every rule said
before it can act on a player, nothing paid for with money. Tickets move only through the ledger
(`ECONOMY.md`). Endpoints are in `API.md` §12.1.

## 1. The campus day

Everything here counts **campus-local calendar days**: midnight to midnight on the university's clock
(`timeZone` in `packages/config/src/tenants.ts`; Rutgers is `America/New_York`; a tenant with none runs
on UTC). A play at 11:30 pm and one at 12:30 am are two days, though both fall on one UTC day. Days are
compared as calendar dates, so a 23- or 25-hour day at a DST change is still one day, and the countdown
to midnight reads the clock's offset at midnight itself (`nextMidnight` in
`packages/core/src/platform/streaks.ts`).

This is a different day from the one the score tables use: `game_days` and the play reward cap count
UTC days. A UTC-day tally cannot say which campus day a play fell on, so the streak keeps its own
campus-day state (§6) instead of reading `game_days`. Both are written by the same play follow-up.

## 2. The streak

- It grows by one for each campus day with at least one play of any Afterclass game: a play is what a
  game reports through `recordPlay` (`apps/api/src/platform/play.ts`), so every game counts the day it
  is wired in. A second play the same day changes the count by nothing.
- `best` is the longest streak the player has had since this shipped.
- A play reported late, for a day before the last one counted, changes nothing.
- Who is counted: only plays that reach the platform follow-ups. A campus that does not offer a game
  records nothing from it. Load-test accounts are stopped before every follow-up by the synthetic gate
  in `recordPlay` (`TESTING.md`, synthetic accounts), the streak included.

## 3. Freezes

| Rule | Value (reward table key) |
| --- | --- |
| Most a player can hold | 2 (`retention.maxFreezes`) |
| Earned | One each time the streak reaches a multiple of 7 days, if under the most (`retention.freezeEvery`) |
| Bought | In the shop for 200 tickets (`retention.freezePrice`), `POST /api/v1/streak/freezes` with an `Idempotency-Key` and the `expectedPrice` the player confirmed (a different price is refused, `409 price_changed`, before any charge). Tickets only; no money path exists |
| Spent | Automatically, on the next play after one or more missed days, one per missed day, if the player holds enough |
| Not enough held | The streak restarts at 1 on that play and **no freeze is spent**: a freeze is used only when it saves the streak |

The You card carries no sentences: the count, the freezes as blocks of ice stacked beside it, and
today's dailies. The spending rule is taught once in the streak tutorial, which opens by itself the
first time there is a streak to keep and again from the card's "?" key (`FRONTEND.md` §9b-2), and it is printed in the shop beside the price, which the ice on the card opens. A freeze the next play will spend blinks on the card (and is filled, still, under
reduced motion), and its label says how many will be used, so a freeze never goes unannounced. When freezes are spent or earned the player gets a notification saying how many and
what is left (`streak.freeze`, `streak.earned`). A freeze protects a streak count and nothing else: it
changes no rule of play, score or reward.

A purchase is refused with `409 full` before any charge when the player already holds the most, and
`409 insufficient` (with balance and price) when they cannot afford it. A retried request with the same
key charges once and answers with the first balance.

## 4. Dailies

- Each campus day draws up to three tasks (`retention.dailiesPerDay`) from a pool
  (`retention.dailies`): "Play any Afterclass game" or "Score N points today on any game", each with its
  own ticket amount. The draw is a hash of the university and the day, so every player on a campus sees
  the same tasks, they change at campus midnight, and a page reload never re-rolls them.
- Progress is the player's points on the campus day across games (Quad: one pixel is one point). The
  card shows progress against the goal and a countdown to the true end of the day.
- A task pays once, automatically, on the play that reaches it, keyed `daily:<day>:<goal>`. There is
  nothing to claim, so a reached task can never be lost to the deadline. An unreached task expires with
  the day and pays nothing.
- Dailies are not counted against the play cap (`ECONOMY.md` §2).

## 5. The comeback bonus

A play 7 or more campus days after the last one (`retention.comebackAfterDays`; last played on a Monday,
back on the next Monday or later) pays 150 tickets (`retention.comeback`), once for that absence, keyed `comeback:<last day played>`. Bonuses are at least
30 days apart (`retention.comebackCooldownDays`): the row keeps the day the last one was paid. The card
says "Welcome back" with the amount before the play that earns it, and only when the next play would.

## 6. How it is kept

- **Storage:** one row per player in `streaks` (`DATABASE.md` §7): current, best, last campus day
  played and the points that day, freezes held, the day of the last comeback bonus. Migration
  `20261216180000_streaks` adds the table and touches nothing else.
- **Rules:** pure functions in `packages/core/src/platform/streaks.ts` (`onPlay`, `viewStreak`,
  `dailiesFor`, `localDay`, `nextMidnight`, `streakRules`). The rule text the page shows is generated
  there from the same numbers the server applies.
- **Writes:** `trackStreak` in `apps/api/src/platform/streaks.ts`, a follow-up to every play, after
  the play is paid and before invites and achievements. In one transaction it locks the streak row,
  applies the rules, writes the row and pays any daily or comeback bonus through `applyLedger`. The
  streak row is always locked before the wallet, in every path, so a play and a freeze purchase cannot
  deadlock, and plays reported at once cannot both extend the streak or both pay a task.
- **Reads:** `GET /api/v1/streak` answers the view for the caller's own account: the count as it stands
  (0 once broken), freezes, whether today is played, the freezes a play today would spend, whether a
  comeback is due, today's dailies, the end of the day, the rules, and one line on where the streak
  stands (`standing`), which a screen reader hears on the card on the site and in the iPhone app. Every
  number a rule names is also sent bare (`maxFreezes`, `freezePrice`, `freezeEvery`, `comebackTickets`,
  `comebackAfterDays`, `comebackCooldownDays`), so a picture can be drawn from the same table the sentences are
  written from: the streak how-to is (`FRONTEND.md` §9b-2).
- **A play reported twice:** its points count twice toward the day's progress, as they do in
  `game_days`. No ticket is paid twice: every payment is keyed.

## 7. Privacy

The streak row is account data, private to its player: never on a profile or a board. It is listed in
`PRIVACY.md` §1 and on `/privacy`, and kept with the account (§5 there).

## 8. Tests

- `apps/api/src/platform/streaks.test.ts`: campus day versus UTC, midnight across both DST changes,
  calendar-day gaps, growth, freezes earned, capped, spent and kept, late reports, comeback spacing,
  the daily draw and one-time completion, the reward-table bounds.
- `apps/api/src/__tests__/platform-streaks.integration.test.ts`: real placements on Quad at 11:30 pm and
  12:30 am campus time, the fall DST day, concurrent plays, a freeze earned and spent with its
  notification, freeze purchases racing on one key and on three keys, a refused purchase charging
  nothing, a daily paid once under concurrent plays and a twice-reported play, expiry at campus
  midnight, and the comeback bonus paid once.
- `apps/web/src/platform/howto.test.tsx`: the how-to is five cards, one for each rule; every number on
  them is the server's and changes with it; it says a freeze is spent by itself; it opens unasked once,
  only when there is a streak to keep or a freeze to spend, and never where the browser cannot remember.
- `apps/web/src/platform/streak.test.tsx`: the card and strip show the server's numbers and the
  deadline; the card prints no rule or explanation, marks a freeze about to be spent, and draws
  the dailies as one bar cut where each pays.
- `apps/web/src/platform/shopfront.test.tsx`: the freeze in the shop shows the server's price and what
  is held, and is not sold past the most.

## Document Control

- **Path:** `docs/RETENTION.md`
- **Purpose:** Streaks, freezes, dailies and the comeback bonus as built.
- **Dependencies:** `ECONOMY.md`, `API.md`, `DATABASE.md`, `FRONTEND.md` §9d, `PRIVACY.md`, ADR-0011, ADR-0015.
