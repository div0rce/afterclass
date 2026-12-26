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

The game screen shows the battery as one pip per charge, each filling on its own timer, the power-ups in hand as picture keys beside Place (so nothing in hand ever covers the charges or their countdown; an empty battery is the Place key itself, filling, with the time to the next charge), a single banner for the event announced or running with its countdown, the Land Rush zone and every shield on the board. A rules sheet states the rules in force in the server's own numbers. Sounds can be muted and the choice is remembered. The first visit offers a practice round that runs the same rules on a private board.

Off the canvas, the Afterclass homepage tells a player when their cells were painted over since they last looked (ADR-0021). For half of players (Quad Pulse, ADR-0022; the other half are the holdout of `EXPERIMENTS.md` P-01) it lists up to three places where it happened, each with how many of their cells, how many players painted them and how long ago, ranked by a rule printed on the card (most of your cells first, then most painters, then newest). Each place links to the canvas opened on it (`/canvas?at=x,y,w,h`), outlined for 6 seconds. No painter is named.

Two texts exist for players who opted in (`NOTIFICATIONS.md`): the battery is full, once per fill and never while the player is in the game; and a major event is about to start. The director's events are never texted.

### 11a. Live counts and live windows

A game is better with people in it, so the homepage and the game say how many are here, and when nobody much is, when to come (ADR-0015: every number shown is a real one).

- **Who is counted.** Distinct signed-in accounts with the game open right now: a socket subscribed to the canvas (`SubscriptionRegistry.signedInUsers`). Two tabs are one person. Signed-out viewers are watching, not playing, and are never counted. Load-test accounts (`User.isSynthetic`) are removed by a database read before the number leaves the server. The label is "N here now", not "playing": being here is what is measured, not placing.
- **Where.** `GET /api/v1/games/live` (public, `LiveGamesResponse`). On a university host it is that campus; on the platform host it is every campus. The count is read at most once every 5 seconds per host whatever the traffic; the browser asks every 30 seconds while the page is visible.
- **The minimum.** Each game in `GAMES` (`@quad/config`) has `minPlayers` (Quad: 5). Below it the server sends no number at all (`here: null`); the page never shows 0, 1 or a rounded-up figure.
- **Live windows.** Each game may have `liveWindows`: weekly whole-hour ranges in campus time (Quad: 9 to 10 pm, Sunday to Thursday). Below the minimum the page shows the next one ("Live tonight 9–10 PM EST"); during one, the game's card is lit and says so. The server picks the window in the campus's time zone (`timeZone` of the tenant; the platform host uses America/New_York) with `platform.liveWindow`, so a window stays at 9 pm on the wall clock across daylight-saving changes. The browser shows it in the viewer's own time zone, or campus time when the browser gives none. A window is an invitation, not an event: nothing in the rules changes during it.
- **Calendar windows** (`LIVEOPS.md`). On a campus with a LiveOps calendar, every night of reading days and finals adds a 9 to 10 pm window with a reason ("Finals week study break"), from `platform.phaseWindow`. The route sends whichever of it and the weekly window starts first (a tie goes to the calendar's), with `reason` and `reasonShort` on the window; a weekly window has neither. The page then says why: "Finals week study break, tonight 9–10 PM EST", or during it "Finals week study break now, till 10 PM" (and after a count, "· Finals week study break"). A campus with no calendar gets only its weekly windows.
- **Limit.** Presence is held per API node, so with more than one node the count is low (never high) until it is summed through Redis.
- **Tests.** `apps/api/src/routes/live.test.ts` (the minimum, window selection across zones and daylight saving, the read cache, synthetic exclusion, the finals study break), `packages/config/src/liveops.test.ts` (calendar windows and phases), `apps/web/src/platform/live.test.ts` (the words, in several viewer zones), `packages/realtime/src/__tests__/subscription-registry.test.ts` (one count per person, viewers out) and `apps/api/src/__tests__/synthetic.integration.test.ts` "the live count" (real sockets: players, a second tab, load-test accounts and viewers).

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
- `apps/api/src/services/replay-check.test.ts`: the replay check (`TESTING.md` §5.1). Seeded random placements, Bursts, Shields, Second Winds and rollbacks through the rules and the replay fold, against a reference model of §2 and §4; failures are shrunk and printed with their seed. `pnpm check:replay` runs it longer.
- `apps/api/src/__tests__/quad-gameplay.integration.test.ts`: the same rules against Postgres under races, replays and refused roles; the battery under the load-based cooldown; Land Rush on every occupancy, past 180 placements, and at expiry; persistence across a new server instance.
- `apps/web/src/canvas/game.test.ts`, `quad-tutorial.test.tsx`: what the screen says.
- `scripts/e2e-quad-gameplay.mjs`: the screens in a real browser at four sizes.
- §14 names, for each rule that must never break, the tests that hold it; CI checks that they still exist.

Any simulation of how players will use these rules is an estimate. It is not evidence of real behavior, and the defaults above are starting points to be tuned from what a live canvas shows.

## 14. Invariant catalogue

Each rule above that must never break is listed here with the tests that hold it. `pnpm check:invariants` (`scripts/check-invariants.mjs`, run in CI's quality job) reads this table and fails when a named test file is gone or no longer has a running test by that name (a `.skip` or `.todo` does not count), so a rename or a deletion cannot silently drop a rule's cover. Rename a test here in the same change that renames it in the code.

Paths are from the repository root.

<!-- invariants:start -->
| Invariant | Tests |
| --- | --- |
| Banked charges are spendable at once, back to back, and no more than banked (§2) | `apps/api/src/services/gameplay-rules.test.ts`: `spends every banked charge back to back with no wait between them, and no fourth`<br>`apps/api/src/__tests__/quad-gameplay.integration.test.ts`: `starts full, places three back to back, and refuses the fourth with the time to wait`<br>`apps/api/src/__tests__/quad-gameplay.integration.test.ts`: `places every banked charge at once, each one taking the cooldown in force when it was spent` |
| Each spent charge regenerates on its own deadline, side by side (§2) | `apps/api/src/services/gameplay-rules.test.ts`: `starts full for a player with no row, and a placement gives the spent charge its own deadline`<br>`apps/api/src/services/gameplay-rules.test.ts`: `brings charges back side by side, not one after the other`<br>`apps/api/src/__tests__/quad-gameplay.integration.test.ts`: `brings every spent charge back one cooldown after it was spent, all of them side by side`<br>`apps/api/src/__tests__/quad-gameplay.integration.test.ts`: `counts each charge down from its own spend, not from the charge before it` |
| The dynamic cooldown prices a charge when it is spent; a later change never moves a deadline or creates or takes a charge (§2, §3) | `apps/api/src/services/gameplay-rules.test.ts`: `gives each charge the cooldown in force when it is spent: a busier canvas means a longer wait for the later ones`<br>`apps/api/src/services/gameplay-rules.test.ts`: `a quieter canvas later creates no charge early`<br>`apps/api/src/services/gameplay-rules.test.ts`: `a busier canvas later takes away no charge and moves no deadline`<br>`apps/api/src/services/gameplay-rules.test.ts`: `a refill event shortens the charges spent while it runs, and only those`<br>`apps/api/src/services/gameplay-rules.test.ts`: `a lowered cap leaves the stored deadlines alone`<br>`apps/api/src/__tests__/quad-gameplay.integration.test.ts`: `a quieter canvas creates no charge and shortens no deadline; only the next spend is quicker`<br>`apps/api/src/__tests__/quad-gameplay.integration.test.ts`: `a busier canvas takes no banked charge and moves no deadline; only the next spend is slower` |
| The battery is stored, not held in a session or in memory (§2) | `apps/api/src/__tests__/quad-gameplay.integration.test.ts`: `is kept in the database: another server instance and a new session find the same charges and deadlines` |
| Land Rush: unlimited, over existing art, no charge, no cooldown, ordinary rules back the instant it ends (§6) | `apps/api/src/services/gameplay-rules.test.ts`: `a Land Rush is free only inside its zone`<br>`apps/api/src/services/gameplay-rules.test.ts`: `a Land Rush has no placement limit and no pace, and leaves the battery exactly as it was`<br>`apps/api/src/services/gameplay-rules.test.ts`: `normal rules are back the instant a Land Rush ends`<br>`apps/api/src/__tests__/quad-gameplay.integration.test.ts`: `starts on %s, and every placement in the zone lands for free over whatever is there`<br>`apps/api/src/__tests__/quad-gameplay.integration.test.ts`: `has no placement limit: over 180 in one event, and the ordinary rules are back the moment it ends` |
| A Burst is the same nine cells live, in the event log and on replay, and one play for tickets and scores (§4) | `apps/api/src/__tests__/quad-gameplay.integration.test.ts`: `paints the 3x3 block in one command: nine events in order, one charge, one play`<br>`apps/api/src/__tests__/quad-gameplay.integration.test.ts`: `replays from the event log to exactly what was broadcast live and what the canvas shows` |
| Emergency behaviour is safe: the switch falls back to the plain cooldown, and a bad stored row never turns a thrown switch back on (§10) | `apps/api/src/services/gameplay-rules.test.ts`: `reduces to the plain cooldown when the emergency switch is off`<br>`apps/api/src/services/gameplay-rules.test.ts`: `reads a thrown emergency switch out of overrides without trusting the rest of them`<br>`apps/api/src/services/gameplay-rules.test.ts`: `falls back to the defaults on a stored row that is no longer valid, keeping a thrown emergency switch thrown`<br>`apps/api/src/__tests__/quad-gameplay.integration.test.ts`: `the emergency switch turns every modifier off at once and falls back to the plain cooldown` |
| No double spend: concurrent requests never overdraw the battery or spend a power-up twice (§12) | `apps/api/src/__tests__/quad-gameplay.integration.test.ts`: `never lets concurrent placements spend more than was banked`<br>`apps/api/src/__tests__/quad-gameplay.integration.test.ts`: `never lets concurrent placements overdraw the battery`<br>`apps/api/src/__tests__/quad-gameplay.integration.test.ts`: `cannot be spent twice by requests that race with different keys`<br>`apps/api/src/__tests__/quad-gameplay.integration.test.ts`: `cannot be spent twice, with different keys or the same one`<br>`apps/api/src/__tests__/quad-gameplay.integration.test.ts`: `cannot be spent twice, and a repeat of the same request returns the same shield` |
| A replayed placement or power-up is one command, one result (§5, §12) | `apps/api/src/__tests__/placement.integration.test.ts`: `idempotency replays the same intent and rejects key reuse with a different body`<br>`apps/api/src/__tests__/quad-gameplay.integration.test.ts`: `answers a repeated placement with the result it already gave, and spends nothing again`<br>`apps/api/src/__tests__/quad-gameplay.integration.test.ts`: `is applied once when the same request arrives many times at once` |
| No cross-university action: every row and session belongs to one university (§12) | `apps/api/src/auth/principal.test.ts`: `returns null when the session is for a different tenant`<br>`apps/api/src/__tests__/placement.integration.test.ts`: `enforces tenant isolation (cannot write another tenant)`<br>`apps/api/src/__tests__/placement.integration.test.ts`: `rejects a principal that does not match the resolved tenant`<br>`apps/api/src/__tests__/quad-gameplay.integration.test.ts`: `cannot be played by a student of another university: no placement, power-up or shield lands here`<br>`apps/api/src/__tests__/quad-gameplay.integration.test.ts`: `is one canvas's event: nothing of it reaches another university` |
| Nobody but an admin or the director starts an event (§8, §12) | `apps/api/src/__tests__/quad-gameplay.integration.test.ts`: `starts nothing when switched off, and cannot be triggered by a player`<br>`apps/api/src/__tests__/quad-gameplay.integration.test.ts`: `are closed to everyone but an admin, and a refused request changes nothing` |
| The director fires once per canvas and minute, however many nodes run (§8, §12) | `apps/api/src/__tests__/quad-gameplay.integration.test.ts`: `fires at most once when two nodes tick in the same minute` |
| Every instant is the database clock's, not a client's or a node's (§12) | `apps/api/src/__tests__/placement.integration.test.ts`: `uses the database clock for cooldown so API-node clock skew cannot bypass it` |
| A Land Rush is bounded by the request limiter, which is not a game rule (§6, §12) | `apps/api/src/__tests__/quad-gameplay.integration.test.ts`: `stays behind the request limiter, which is not a cooldown and never a quota of pixels` |
| A Land Rush cannot farm power-ups, and tickets stop at the daily cap (§6, §12) | `apps/api/src/__tests__/quad-gameplay.integration.test.ts`: `has no placement limit: over 180 in one event, and the ordinary rules are back the moment it ends`<br>`apps/api/src/__tests__/platform-economy.integration.test.ts`: `stops at the daily cap, exactly, and starts over the next day` |
| A Burst counts as one play everywhere: profile, guild, progress, director, archive and the cooldown's load, whichever build wrote it (§4) | `apps/api/src/__tests__/quad-gameplay.integration.test.ts`: `counts a Burst as one play everywhere: profile, guild, progress, director, load and archive`<br>`apps/api/src/__tests__/quad-gameplay.integration.test.ts`: `counts a Burst as one play on the rate counter too` |
| Quad degrades, never fails, when its rules or rate counter cannot be read: the plain cooldown and the database count stand in (§10) | `apps/api/src/services/game-facts.test.ts`: `fails closed when the stored rules cannot be read`<br>`apps/api/src/services/game-facts.test.ts`: `keeps a thrown emergency switch on an invalid row`<br>`apps/api/src/services/placement.test.ts`: `falls back to the database count, with a warning, when the rate counter cannot be read`<br>`apps/api/src/__tests__/quad-gameplay.integration.test.ts`: `keeps placing, reading and using power-ups on the database count when Redis cannot be read` |
| Replay is deterministic: the stored log replays to what was placed live, to what an independent model of these rules says, and to the same bytes every time; a rolled-back placement never shows in public replay (§2, §4, `REPLAY.md` §14) | `apps/api/src/services/replay-check.test.ts`: `replays every generated command sequence exactly as the reference model plays it, byte for byte`<br>`apps/api/src/services/replay-check.test.ts`: `shrinks a planted replay bug to a minimal reproduction and names its seed` |
| A batch of placements is observationally equivalent to placing them one at a time: same answers, event log, projection and player states, and replay at zero divergences, in one process or across several (`PERFORMANCE.md` §21c) | `apps/api/src/services/place-batch.test.ts`: `batches at random boundaries equal one placement at a time`<br>`apps/api/src/__tests__/place-batch.integration.test.ts`: `on seeded streams, with replay at zero divergences on both canvases`<br>`apps/api/src/__tests__/place-batch.integration.test.ts`: `keep seqs contiguous and unique, and the battery exact across them` |
| A batched placement is published only after its batch commits, and a process publishes in ascending seq (`PERFORMANCE.md` §21c) | `apps/api/src/__tests__/placement-batch.integration.test.ts`: `publishes 20 concurrent placements in strictly ascending seq (28)`<br>`apps/api/src/__tests__/placement-batch.integration.test.ts`: `acks only after the commit, and sheds a full queue as a retryable 503 (27, 31)`<br>`apps/api/src/services/placement-batcher.test.ts`: `never publishes before the transaction has settled` |
| The decision contract: NO_ACTION is always a candidate and always eligible, wins when every other candidate is ineligible, and renders as nothing (ADR-0021) | `apps/api/src/platform/decisions.test.ts`: `always include NO_ACTION, eligible, whatever the context`<br>`apps/api/src/platform/decisions.test.ts`: `chooses NO_ACTION when every other candidate is ineligible`<br>`apps/api/src/platform/decisions.test.ts`: `cannot be made to drop NO_ACTION or to pick an ineligible candidate`<br>`apps/api/src/__tests__/platform-next.integration.test.ts`: `chooses NO_ACTION, shows nothing and still carries an id, when every candidate is ineligible`<br>`apps/web/src/platform/next-card.test.tsx`: `renders nothing at all for NO_ACTION` |
| The decision contract: every delivered decision carries an id and reaches a terminal outcome, acted within 24 hours or an explicit no-outcome from the sweep, and only the player's own open decision at their campus can be attributed (ADR-0021) | `apps/api/src/__tests__/platform-next.integration.test.ts`: `100% of delivered recommendations carry a decision id and close as acted or an explicit no-outcome after the sweep at 24 hours`<br>`apps/api/src/__tests__/platform-next.integration.test.ts`: `never attributes another player's decision, a NO_ACTION one, or one at another campus` |
| Quad Pulse: the card's count and Pulse's regions come from one read, so the regions add up to the count's cells on the current canvas, and the regions are grouped and ranked by the stated rule alone, in any input order (ADR-0022) | `apps/api/src/__tests__/platform-pulse.integration.test.ts`: `lists where a Pulse player's cells changed, ranked, each with its true why, and the regions add up to the card's count`<br>`apps/api/src/platform/pulse.test.ts`: `joins cells up to PULSE_JOIN apart across and down, chained, and no further`<br>`apps/api/src/platform/pulse.test.ts`: `puts more of your cells first, then more painters, then the newest, then position`<br>`apps/api/src/platform/pulse.test.ts`: `is the same whatever order the cells arrive in` |
| Quad Pulse's holdout: a player's arm is fixed by their account, the holdout sees no regions, every territory card with a changed cell on the current canvas stores an exposure in the player's arm (and only those, so the Pulse arm's exposures all saw a region), and the read counts each real player once (ADR-0022, `EXPERIMENTS.md` P-01) | `apps/api/src/platform/pulse.test.ts`: `assigns a player the same arm every time, from their id and the experiment id alone`<br>`apps/api/src/__tests__/platform-pulse.integration.test.ts`: `is the plain count for a player in the holdout: no regions, the same card M11 shows`<br>`apps/api/src/__tests__/platform-pulse.integration.test.ts`: `stores an exposure for every territory card, in the player's arm, and none for any other card`<br>`apps/api/src/__tests__/platform-pulse.integration.test.ts`: `stores no exposure in either arm when only an archived canvas changed: the Pulse arm would see no region`<br>`apps/api/src/__tests__/platform-pulse.integration.test.ts`: `reads 24-hour return per arm: each real player once, back between 30 minutes and 24 hours, no-charge players apart` |
| Offers on the what-next card: an offer is eligible only while its money gate is open, NO_ACTION stays, and an offer never outranks territory or play Quad, and an offer is shown only when the page it links to would say it is open (ADR-0023) | `apps/api/src/__tests__/platform-offers.integration.test.ts`: `offers neither when its page would say it is not open: no Afterclass+ price from Stripe, nothing in the store to buy`<br>`apps/api/src/platform/store.test.ts`: `is not open when the starter is bought, the pass owned and every drop sold out or owned`<br>`apps/api/src/platform/offers.test.ts`: `makes an offer ineligible while its money gate is closed, and never picks it, even when the bandit favours it`<br>`apps/api/src/platform/offers.test.ts`: `keeps NO_ACTION among the candidates, eligible, under either offer policy`<br>`apps/api/src/platform/offers.test.ts`: `never lets an offer outrank territory or play Quad`<br>`apps/api/src/__tests__/platform-offers.integration.test.ts`: `offers Afterclass+ and the store only while their money gates are open, and nothing when every gate is closed`<br>`apps/api/src/__tests__/platform-offers.integration.test.ts`: `never offers Afterclass+ to a member` |
| Offers: a player under 18 or of unknown age gets fixed rotation only, never the bandit, and no exposure; an enrolled player's arm is fixed by their account (ADR-0023 §2.4, `EXPERIMENTS.md` O-01) | `apps/api/src/platform/offers.test.ts`: `never enrolls a player under 18 or of unknown age: rotation only, whatever their arm`<br>`apps/api/src/platform/offers.test.ts`: `assigns an enrolled player the same arm every time, from their id and the experiment id alone, about half each`<br>`apps/api/src/__tests__/platform-offers.integration.test.ts`: `gives a player not known to be 18 or older fixed rotation, never the bandit, and stores no exposure`<br>`apps/api/src/__tests__/platform-offers.integration.test.ts`: `enrolls a player who attested 18+ in their arm, with an exposure for each offer card and none for NO_ACTION` |
| Offers: the bandit is deterministic given its seed and learns only from real players' attributed outcomes of its own decisions at the campus; the bandit and the O-01 read count player-days, so one player's reloads cannot steer it or narrow the ranges; the O-01 read counts real players only (ADR-0023) | `apps/api/src/__tests__/platform-offers.integration.test.ts`: `counts one player-day however often that player reloads and taps, so one player cannot steer the campus`<br>`apps/api/src/platform/offers.test.ts`: `picks the same offer for the same seed, every time`<br>`apps/api/src/platform/offers.test.ts`: `exploits the highest followed share, acted over closed, an unseen offer counting as 0`<br>`apps/api/src/__tests__/platform-offers.integration.test.ts`: `counts only real players' closed decisions the bandit chose, at this campus`<br>`apps/api/src/__tests__/platform-offers.integration.test.ts`: `reads per arm the offers followed of those closed, and day 7 return from the first exposure, real players only` |
| The brain: an offer never outranks play, an ineligible move is never chosen, and a player under 18 or of unknown age is never put to it (ADR-0045 §2) | `apps/api/src/platform/brain-rules.test.ts`: `never puts an offer above play, whatever the offer is worth, even when it explores`; `apps/api/src/platform/brain-rules.test.ts`: `never chooses an option that is not eligible, whatever it is worth`; `apps/api/src/__tests__/platform-brain.integration.test.ts`: `is never asked about a player under 18 or of unknown age, even while it is live` |
| The shared rules are pure: no clock, chance, machine time zone or outside world in `@quad/core` (ADR-0045 §2.12) | `apps/api/src/core-pure.test.ts`: `reads no clock, takes no chance and reaches nothing outside itself, in any file` |
| RPS: a match is a pure machine; any stored match replays to its stored result, and agrees with an independent oracle (`RPS.md` §2) | `apps/api/src/platform/rps-match.test.ts`: `plays every generated match exactly as the oracle does, and its stored log replays to the same match`<br>`apps/api/src/platform/rps-match.test.ts`: `exercises what it claims to: every verdict, every way a round and a match end`<br>`apps/api/src/__tests__/platform-rps.integration.test.ts`: `runs from entry to champion through commit-reveal, and replays to what was played` |
| RPS: no move is stored or shown before both players commit, and a reveal must open its own commitment (`RPS.md` §3) | `apps/api/src/platform/rps-match.test.ts`: `holds nothing that names a move until both players have committed`<br>`apps/api/src/platform/rps-match.test.ts`: `refuses a reveal that does not match the commitment, and one copied from the other seat`<br>`apps/api/src/__tests__/platform-rps.integration.test.ts`: `never stores a move before both players commit, and refuses a reveal that does not match` |
| RPS: a move is judged by when it arrived, even when the sweep or a late move reached the match's lock first (`RPS.md` §4) | `apps/api/src/__tests__/platform-rps.integration.test.ts`: `judges a move by when it arrived, even when the sweep or a late move reached the lock first` |
| RPS: a knocked-out player gets the spectator stream within one second (`RPS.md` §5) | `apps/api/src/__tests__/platform-rps.integration.test.ts`: `sends a knocked-out player the live matches within one second` |
| RPS: prediction points have no transfer, purchase or redemption path (ADR-0027), and PRIVACY.md says how long RPS data is kept | `apps/api/src/platform/rps-points.test.ts`: `has no route, service or repository path that moves, buys, grants or redeems them`<br>`apps/api/src/platform/rps-points.test.ts`: `fails when any forbidden path is planted (mutation check)`<br>`apps/api/src/platform/rps-points.test.ts`: `names how long tournaments, match logs and predictions are kept, and what deleting an account does` |
| RPS: synthetic players count nowhere, and one campus never sees another's tournaments (`RPS.md` §4, §8) | `apps/api/src/__tests__/platform-rps.integration.test.ts`: `plays a full bracket of synthetic players through the API, and none of it is counted`<br>`apps/api/src/__tests__/platform-rps.integration.test.ts`: `never shows, opens or takes predictions on another campus tournament`<br>`apps/api/src/platform/rps-bots.test.ts`: `plays out to one champion in 63 matches, the same way for the same seed` |
| Daily game: answers are read the same way every time, and a typo never turns one listed answer into another (`DAILY.md` §2) | `apps/api/src/platform/daily-rules.test.ts`: `matches nothing when a typo is as close to two listed answers`<br>`apps/api/src/platform/daily-rules.test.ts`: `never forgives a number` |
| Drops: one claim and one item per account however often a code is scanned, only inside the window, never across campuses, and the count is real accounts (`DROPS.md` §2, §3) | `apps/api/src/__tests__/platform-drops.integration.test.ts`: `gives the item once per account, however often the code is scanned, and counts each account once`<br>`apps/api/src/__tests__/platform-drops.integration.test.ts`: `claims only inside the window, and a claim already made stands after it`<br>`apps/api/src/__tests__/platform-drops.integration.test.ts`: `never lets one campus claim, list or end another's drop`<br>`apps/api/src/__tests__/platform-drops.integration.test.ts`: `leaves a load-test account out of every count` |
| Feed: public to a campus by handle, a drop an hour late and never by place, and nobody named who is hidden, blocked, a load-test account or on another campus (`FEED.md` §1, §4, ADR-0030) | `apps/api/src/__tests__/platform-feed.integration.test.ts`: `names a claimed drop to the whole campus an hour later, by the drop's name and never its place`<br>`apps/api/src/__tests__/platform-feed.integration.test.ts`: `names nobody who is hidden, blocked either way, a load-test account or on another campus`<br>`apps/api/src/platform/feed-rules.test.ts`: `holds a claimed drop back for an hour, so a card never says where someone is now` |
| Feed mix: a slot is filled once and comes back the same, a seen card is not shown again, a player reports only on their own cards, and the same player, day and slot always give the same card (`FEED.md` §7) | `apps/api/src/__tests__/platform-feed-mix.integration.test.ts`: `fills a slot once: the same cards come back until they are seen, and a seen card is not shown again`<br>`apps/api/src/__tests__/platform-feed-mix.integration.test.ts`: `never lets a player report on a card that is not theirs`<br>`apps/api/src/platform/feed-mix-rules.test.ts`: `the same player, day and slot always give the same card` |
| Quick match: the other side is always another real player's stored hand or the hand waits, a stored hand is met once by each player, nobody hidden or blocked is met, and the hands a day hold (`FEED.md` §7.6, ADR-0015) | `apps/api/src/__tests__/platform-quick.integration.test.ts`: `a hand with nobody to meet waits, and the next player meets it`<br>`apps/api/src/__tests__/platform-quick.integration.test.ts`: `never meets the same stored hand twice`<br>`apps/api/src/__tests__/platform-quick.integration.test.ts`: `meets nobody who is hidden or blocked either way`<br>`apps/api/src/__tests__/platform-quick.integration.test.ts`: `holds the number of hands a day, and starts again on the next campus day`<br>`apps/api/src/platform/quick-rules.test.ts`: `no hand is better than another: each wins, draws and loses against as many` |
| Daily game: a day settles to exactly what an independent scorer gives, whatever order the plays are stored in, and through the database (`DAILY.md` §3) | `apps/api/src/platform/daily-settle.test.ts`: `gives every play the points an independent scorer gives, over every seeded day`<br>`apps/api/src/platform/daily-settle.test.ts`: `is the same whatever order the plays are stored in`<br>`apps/api/src/__tests__/platform-daily.integration.test.ts`: `scores every play as the independent scorer does, ranks the day, pays the score once and measures the prompts` |
| Daily game: the clock is the server's; a late answer is no answer and no prompt is sent twice or early (`DAILY.md` §1) | `apps/api/src/__tests__/platform-daily.integration.test.ts`: `sends one prompt at a time on the server clock, reads each answer, and finishes with a provisional score`<br>`apps/api/src/__tests__/platform-daily.integration.test.ts`: `counts an answer that arrives after the deadline as no answer, and moves on` |
| Daily game: playing is paid once and counts one play; guests and load-test accounts are counted nowhere and paid nothing (`DAILY.md` §4, §5, §8, ADR-0029) | `apps/api/src/__tests__/platform-daily.integration.test.ts`: `pays 30 tickets for playing once, counts one play toward the streak, and counts the steps`<br>`apps/api/src/__tests__/platform-daily.integration.test.ts`: `lets a guest play, counts them nowhere, and deletes the run at the settle`<br>`apps/api/src/__tests__/platform-daily.integration.test.ts`: `scores a load-test account against the real players, and counts and pays it nothing` |
| Daily game: off until released, and one campus never sees another's prompts, counts or boards (`DAILY.md` §9) | `apps/api/src/__tests__/platform-daily.integration.test.ts`: `answers 404 on every route and settles nothing while the game is off`<br>`apps/api/src/__tests__/platform-daily.integration.test.ts`: `keeps one campus's prompts, counts and boards from another's` |
<!-- invariants:end -->
