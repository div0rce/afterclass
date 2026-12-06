# Quad: Arcade Rules

> **This document owns how a pixel gets placed once the arcade rules are on:** the battery, power-ups, shields, events, the game director, Rally, the admin controls and the off switches. The decision behind them is ADR-0012. The cooldown value itself (how load becomes minutes) is `COOLDOWN.md`; the endpoints are in `API.md` §12–13; the tables are in `DATABASE.md` §7.
>
> Every number here is a default from one rules object (`packages/core/src/gameplay/rules.ts`). An admin can change each one within the bounds listed in §9. No handler hard-codes a rule number.

## 1. What the rules are for

The arcade rules exist to keep a canvas from settling. They start fights over territory, reward coordinated attack and defense, and give a campus reasons to be on the canvas at the same moment. Painting over existing art is the game. An established canvas is not something the rules protect; it is what they contest.

Three things do not change:

- **The server decides everything.** Charges, return times, power-ups, shields, events and the director are computed and stored by the server. The client shows what it was told.
- **Nothing bought changes power.** Tickets, items, achievements, guilds and prizes do nothing to any rule here.
- **Everyone has the same rules and the same access.** Events are for every player at once. What differs between two players is what they did.

## 2. The battery

A player banks placements. The default bank is 3 charges; a new player starts full.

- With a charge available, a placement is accepted at once. There is no wait between two placements while charges remain.
- Each accepted placement spends one charge.
- **Each spent charge gets its own return time**, set at that moment: the instant it was spent plus the cooldown in force then (§3). The pair is stored and never recomputed.
- Charges return **independently and side by side**. Three charges spent in one second are all back about one cooldown later, not one after another.
- A player is refused only when no charge is available. The refusal carries the time until the soonest return.

Available charges are the bank size minus the charges still on their way back. That is the whole accounting: a list of return times that grows by spending and shrinks by time passing or a Second Wind.

What follows from it:

| Change | Effect on charges already banked | Effect on return times already set |
| --- | --- | --- |
| The cooldown rises (busier canvas) | none | none |
| The cooldown falls (quieter canvas) | none; no charge is created | none |
| A refill event starts or ends | none | none |
| The bank grows (Rally, an admin change) | the extra charge is available at once | none |
| The bank shrinks | fewer are available until enough return | none |

The battery is one row per player and canvas (`quad_player_state`). It is read and written inside the placement transaction, under the canvas lock, so concurrent requests can never spend more than was banked. It does not live in a session or in memory: a disconnect, a new device or a server restart finds the same charges and the same return times.

## 3. The cooldown is the price of a charge

The load-based cooldown (`COOLDOWN.md`) stays on. Under the arcade rules it is how long a charge spent **now** takes to come back.

- Every accepted placement counts as activity, free ones included.
- So a run of placements raises the cooldown as it goes: the second charge of a burst of three usually takes longer to return than the first.
- A charge's return time is: the cooldown in force, times the Rally factor if the player has Rally (§7), times the factor of the strongest refill event running at that moment (§6). Refill events never bring it below `battery.minRefillSec` (default 2 minutes), or below the player's own cooldown when that is already shorter. Rally always applies.

## 4. Power-ups

Every 10th placement a player makes earns one power-up, drawn by the server: Second Wind (weight 50), Burst (30) or Shield (20). A player holds at most 2; one earned with a full hand is lost. Land Rush placements do not count toward the next power-up (§6). A client cannot name the power-up it wants or use one it does not hold.

| Power-up | What it does | Limits |
| --- | --- | --- |
| **Second Wind** | One charge back at once: the return time furthest off is removed. | Refused when the battery is full; the power-up is kept. |
| **Burst** | Paints the 3x3 block around the chosen cell in one color. Each cell is its own placement event. | Costs one charge, always, during any event. Shielded cells are skipped; refused if every cell is shielded. One play everywhere a play is counted (below). |
| **Shield** | Closes an 8x8 block to everyone, the owner included, for 10 minutes. | Cannot overlap another shield. The same cells cannot be shielded again for 30 minutes after it ends. At most 5% of the canvas is shielded at once. |

A shield has a hard maximum duration (30 minutes) and a mandatory reopening time, so no territory is ever permanently immune.

**A Burst is one play.** Every count of placements counts commands, not painted cells: tickets, scores and their recount, "pixels placed" on a profile and the "Place N pixels" achievements, guild credit, an archive's totals and top placers, event participation, the director's activity, and the load behind the cooldown (§3). The Burst's other cells are still `PixelPlaced` events of their own, and they carry `burst_of` (the seq of the command's first cell; `DATABASE.md` §7), so counts leave them out. What is about cells stays about cells: the canvas, replay, cell history, a profile's recent placements and surviving pixels.

## 5. One command, one result

A placement, a Second Wind and a Shield each carry an `Idempotency-Key`. The same request sent again returns the first result and spends nothing. The same key for a different command is refused. A power-up raced by several requests is spent once.

## 6. Events

An event is for every player on the canvas, is announced on the game screen, and ends by the server's clock. Two events never run at once, except the Frenzy that closes a Finale.

| Event | While it runs | Default | Started by |
| --- | --- | --- | --- |
| **Power Hour** | Charges spent return in half the time. | Daily at 21:00 campus time, 60 minutes | The calendar; an admin |
| **Finale** | Charges spent return in half the time; the last 10 minutes are a Frenzy. | The last 60 minutes before the season's end | The season's end date |
| **Frenzy** | Each player gets one free placement every 30 seconds, anywhere, on their own clock. | 2 minutes, announced 1 minute ahead | The director; an admin |
| **Supply Drop** | Each player's next placement comes with a power-up, once. | 5 minutes | The director; an admin |
| **Land Rush** | Every placement inside the marked zone is free. | 5 minutes, a 32x32 zone | The director; an admin |

A free placement spends no charge and sets no return time. The battery is left exactly as stored.

### Land Rush

Land Rush is unrestricted territorial warfare inside a time window.

- **No quota, no pace, no charge, no cooldown.** A player places as many pixels in the zone as they can for as long as the event runs.
- **Any canvas.** It starts on an empty, partly painted, nearly full or completely full canvas. The zone is the whole aligned zone with the most empty cells; when every zone is full they tie and one is picked. Occupancy never cancels or shrinks the event.
- **Existing art can be painted over.** That is the point.
- **Batteries are untouched.** Charges and return times are the same after the event as before it. Placements outside the zone follow the ordinary rules throughout.
- **Rush placements do not count toward the next power-up**, so an event with no limit cannot be turned into a power-up tap. They do count as placements for scores, and for tickets up to the ordinary daily cap.
- **The ordinary rules are back the instant it ends**, by the server's clock. Nothing has to tick and no client has to be told.
- **Shields still hold.** A shielded cell in the zone cannot be painted. A Burst in the zone is still a Burst and costs its charge.

What bounds a Land Rush is infrastructure, not a rule of the game: the per-account request limit on placements (240 a minute by default, answered with `429 RATE_LIMITED`, which is not `COOLDOWN_ACTIVE`), the canvas lock that takes placements one at a time, idempotency keys, and the university's own canvas. A placement that waits too long for the lock is answered `503` with `Retry-After` and writes nothing; resending it with the same key is safe.

## 7. Rally

A player whose three invited friends play on a canvas gets Rally for that canvas (`INVITES.md`): one more charge in the bank and charges that return 10% sooner. The extra charge is available at once. Charges already on their way back keep their return times. Rally can be switched off, is worth at most one charge and at most a 25% faster return, and cannot be bought.

## 8. The game director

The director starts events on its own. Once a minute, for each canvas, exactly one server node decides (a stored row per minute makes it once, however many nodes run), and the decision is recorded with its inputs and its reason.

It starts nothing when: the rules or the director are off; a Finale is running; an event is announced or running; it is the quiet hours (01:00 to 08:00 campus time); no player is connected; six director events already ran today; or the last one started less than 90 minutes ago, plus up to 30 random minutes so events are not on a clock.

Otherwise it compares the last 10 minutes with the hour's average. At 30% or more below, it starts a Frenzy or a Supply Drop. At 50% or more above, it starts a Land Rush. In between it does nothing. Players cannot trigger the director and there is no route by which anyone but an admin starts an event.

## 9. Bounds

An admin changes rules from `/moderation/quad`. Every change is checked against these bounds on the server, takes effect at once, reaches open clients, and writes an audit entry. A change outside them is refused and stores nothing.

| Rule | Default | Allowed |
| --- | --- | --- |
| Charges banked | 3 | 1 to 5 |
| Shortest return under refill events | 120 s | 60 to 600 s |
| Placements per power-up | 10 | 5 to 50 |
| Power-ups held | 2 | 1 to 3 |
| Shield side, duration, reopening, share of canvas | 8, 600 s, 1800 s, 5% | 4 to 16, 60 to 1800 s, 600 s to 24 h, 1 to 10% |
| Refill factor of Power Hour and Finale | 0.5 | 0.25 to 1 |
| Frenzy length and pace | 120 s, one free pixel per 30 s | 30 to 600 s, 10 to 300 s |
| Land Rush length and zone side | 300 s, 32 | 60 to 900 s, 8 to 64 |
| Supply Drop length | 300 s | 60 to 900 s |
| Director gap, jitter, daily maximum | 90 min, 30 min, 6 | 30 to 720 min, 0 to 120 min, 0 to 12 |
| Rally extra charge and factor | 1, 0.9 | 0 to 1, 0.75 to 1 |

The reopening time of a shield is never shorter than its duration, and a Finale's Frenzy fits inside the Finale. Each ability and each event type has its own on/off switch. Land Rush has no placement count or pace to set.

An admin can also start, schedule (up to 14 days ahead) and cancel an event, mark one as major, set the season's end, and give a named player Rally. Each is audited. Admins place pixels under the same rules as everyone.

## 10. Off switches

- **The emergency switch** (`POST /api/v1/admin/quad/emergency`) turns every modifier off at once. Placement becomes the plain cooldown of `COOLDOWN.md`: one placement, then the cooldown in force now, counted from that placement. Nothing held is taken away; switching back restores it.
- **`QUAD_ARCADE=off`** does the same for a whole deployment and removes the admin screen.
- **If the stored rules cannot be read**, the server runs the plain cooldown, not the defaults. A switch that was off stays off through a storage error.

## 11. What players are told

The game screen shows the battery as one pip per charge, each filling on its own timer, the power-ups in hand, a single banner for the event announced or running with its countdown, the Land Rush zone and every shield on the board. A rules sheet states the rules in force in the server's own numbers. Sounds can be muted and the choice is remembered. The first visit offers a practice round that runs the same rules on a private board.

Two texts exist for players who opted in (`NOTIFICATIONS.md`): the battery is full, once per fill and never while the player is in the game; and a major event is about to start. The director's events are never texted.

## 12. Abuse and correctness

| Risk | What prevents it |
| --- | --- |
| Overdrawing the battery with concurrent requests | The canvas lock; the battery is read and written in the placement transaction |
| Replaying a placement or a power-up | Idempotency keys, unique per university |
| Spending a power-up twice | The same lock and transaction |
| Forging or self-starting an event | Events are rows only an admin route or the director writes |
| The director firing twice | One stored decision per canvas and minute |
| A client's clock | Every instant is the database clock's |
| Reaching another university's canvas | Every row carries its university and canvas; a session belongs to one university |
| Flooding during a Land Rush | The per-account request limit, which is not a game rule |
| Farming power-ups or tickets in a Land Rush | Rush placements earn no power-up progress; tickets stop at the daily cap |

## 13. Tests

- `apps/api/src/services/gameplay-rules.test.ts`: the rules as pure functions, including the battery, every event and the bounds.
- `apps/api/src/__tests__/quad-gameplay.integration.test.ts`: the same rules against Postgres under races, replays and refused roles; the battery under the load-based cooldown; Land Rush on every occupancy, past 180 placements, and at expiry; persistence across a new server instance.
- `apps/web/src/canvas/game.test.ts`, `quad-tutorial.test.tsx`: what the screen says.
- `scripts/e2e-quad-gameplay.mjs`: the screens in a real browser at four sizes.

Any simulation of how players will use these rules is an estimate. It is not evidence of real behavior, and the defaults above are starting points to be tuned from what a live canvas shows.
