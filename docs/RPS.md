# RPS

Rock, paper, scissors in single-elimination brackets. Players who are knocked out stay and watch, and anyone can make free predictions on matches. RPS stays behind its game registry entry (`rps` in `packages/config/src/platform.ts`). The entry has no `enabled`, so the game is off in production. While it is off, every RPS route answers as if it were not there.

Code:
- `packages/core/src/rps/index.ts`: the match machine, the bracket helpers and the API types. It is pure.
- `packages/core/src/platform/bracket.ts`: the bracket math, shared with events.
- `apps/api/src/platform/rps.ts`: routes, the live stream and the sweep.
- `apps/api/src/platform/rps-bots.ts`: the synthetic players.
- `packages/db/src/platform/rps.ts`: storage.
- `apps/web/src/platform/rps.tsx`: the `/rps` room.

## 1. Release

- **Turning it on.** RPS is open on a campus only when `withStatus(loadGames(), now)` reports `rps` as released and the campus offers it. An operator turns it on with the registry entry or the `AFTERCLASS_GAMES_FILE` override. Release schedule dates are not changed for it.
- **Where it is played.** RPS is a page on the platform root, `/rps`, not a subdomain. Its registry entry has `path: '/rps'`, so the arcade's Play now link and the release alert both point there.
- **While it is closed:**
  - `GET /api/v1/rps` answers `{ open: false }`;
  - every other RPS route, `GET /api/v1/rps/predictions` included, answers `404` with `reason: "not_released"`;
  - the sweep does nothing.

## 2. A match

A match is a pure state machine: `rps.apply(state, command, digest)`. `rps.replay(id, config, startedAt, log, digest)` folds a match's stored log back into the same state.

**Format.** Best of N, with N one of 1, 3, 5, 7 or 9. The first player to `ceil(N / 2)` round wins takes the match.

**Each round has two phases:**
- **commit**, 20 s: each player sends a hash of their move;
- **reveal**, 10 s: each player sends the move and its salt.

**Commands.** Every command carries the time it arrived. The four commands are `commit`, `reveal`, `forfeit` and `tick`.

**How a round closes:**
- When both players reveal, the round is played: the winner takes it, or it is a draw.
- If one player misses a deadline, the round goes to the other player and the player who missed it gets a strike.
- If both players miss it, the round is void and both get a strike.

**How a match ends.** The checks run in this order:
1. A player reaches the wins needed.
2. A player reaches 2 strikes and loses. If both reach it, nobody advances.
3. The round cap of `3 × N` is reached. The player with more wins takes the match; on equal wins, the one with fewer strikes; if that is also equal, seat 0.

A forfeit ends the match for the other player. On the page it is the "Give up" key of a match in play, which asks first and says "This match goes to the other player." ([FRONTEND.md](FRONTEND.md) §9h).

**Deadlines are part of the state.** A command first settles every deadline at or before its own time, so a deadline that has been reached has passed. Time never runs backwards inside a match: a command is applied at the later of its own time and the match clock.

**What the log holds.** The machine returns an accepted command with its clamped time, and a `tick` for a refused command that still moved a deadline. The API stores only accepted commands and the sweep's ticks, so replaying the stored log gives exactly the stored result. A refused command stores nothing, so a late move can never close a round ahead of an on-time move still waiting for the lock.

**Verdicts.** A command is answered with one of:
- `ok`;
- `idle`;
- `done`, if the match is over;
- `phase`, if it was sent in the wrong phase;
- `stale`, if it names the wrong round;
- `already`;
- `bad_commit`;
- `bad_reveal`.

## 3. Commit-reveal

The commitment is `sha256("rps:" + matchId + ":" + round + ":" + seat + ":" + move + ":" + salt)`, as 64 hex characters.

- The salt is 16 to 128 URL-safe characters, picked at random by the browser. The browser keeps it in `sessionStorage` until the reveal.
- The commitment binds the match, the round and the seat. A player who copies the opponent's commitment therefore cannot open it.
- The server stores only commitments until both players have committed.
- A player sees the opponent's move only after the round closes. Your own move is shown back to you.
- Core takes the hash function as an argument, so the same code runs in the API (`node:crypto`) and in the browser (`crypto.subtle`).

## 4. Tournaments and brackets

1. Staff open a tournament with a best-of. Players join and leave while it is `open`.
2. Starting the tournament:
   - draws the seed order at random (`drawOrder`);
   - builds a single-elimination bracket with byes (`buildBracket`, the same math as events);
   - opens every first-round match that is ready.
3. A tournament holds from 2 to 64 players.
4. Every step runs under the tournament's row lock (`SELECT … FOR UPDATE`), in one transaction. This covers a move, a sweep tick and the start.
5. When a match finishes:
   - its winner advances;
   - any match that is now ready opens;
   - the predictions on the finished match are settled;
   - when the bracket is done, the tournament is marked `done`.
6. Each finished match counts as one play of RPS for each player. Synthetic accounts are skipped, as for every game.
7. Each accepted move moves deadlines forward with the time it arrived. A sweep every second ticks every unfinished match, so an absent player loses on the clock. The sweep ticks 2 seconds behind the clock (`SWEEP_GRACE_MS`). A move is stamped when it arrives and then waits for the lock, so a move sent before its deadline has 2 seconds to reach the lock before the sweep can close its round. A timeout is still dated at the deadline itself.

**The room** (`/rps`). While a tournament is open or live, the list comes first. When none is, the page is the quick match (`FEED.md` §7.6): the feed's own card, three throws against another player's stored hand, one hand after another until the day's hands are used, and then a key to the arcade. Finished tournaments and the caller's record of calls sit under it once there are any. The quick match is on by its own setting (`quick.perDay`), so it is there on a campus where tournaments are not released yet.

## 5. Spectating and the live stream

`GET /api/v1/rps/tournaments/{id}/stream` is a Server-Sent Events stream. It sends these frames:
- **`hello`**: your standing, sent when you connect;
- **`match`**: a live match, sent whenever it moves (a player in the match gets their own seat's view);
- **`bracket`**: the bracket, sent after every step;
- **`spectate`**: every match still being played, sent the moment you are knocked out. It is also sent when you connect if you are already out.

A heartbeat comment keeps the connection open every 25 s. Each player can hold 4 streams. If the stream fails, the web room falls back to polling every 3 s.

**Latency.** The integration test measures the time from the reveal that eliminates a player to that player's first `spectate` frame, over a real socket. It measured 11 to 14 ms in 5 runs; the limit is 1 s.

The stream hub lives in the process. With more than one API instance, a stream only sees steps that ran on its own instance. A shared pub/sub would remove that limit.

## 6. Predictions

- Any player at the campus can call the winner of a live match they are not playing in. A call is allowed only until the match's first round closes.
- Each player gets one call per match. A call cannot be changed.
- When the match ends, the call is settled as right or wrong. A match with no winner leaves the call unsettled.
- `GET /api/v1/rps/predictions` returns the caller's record: points, right calls, settled calls, and a per-tournament history.
- The owner sees the same record on their own profile. Nobody else does.

## 7. Prediction points have no value (ADR-0027)

A point is a right call, counted from the predictions themselves.
- No balance is stored anywhere.
- No route, service or repository function moves points between accounts, credits them from a payment, or turns them into tickets, money or items.

`apps/api/src/platform/rps-points.test.ts` proves this from the shipped source, the schema and the migrations. It checks that:
1. Only the listed RPS routes exist.
2. The prediction table holds a pick and a result, and nothing points at it.
3. The only writes to it are inserting your own pick and settling it.
4. No code that touches predictions also touches tickets, ledger, items or payments, in one file or through an exported API function called from another.
5. RPS has no pay entry, invite reward, achievement or ledger kind of its own, and no achievement counts predictions.

The same test plants each of 15 forbidden paths and requires the check to fail on every one.

A finished match is a play of RPS like any other game's. The platform-wide rules for playing (the daily streak, invites qualifying on a first play, achievements such as "Double major") apply to it, as ADR-0027 §2.3 records. They reward the players of the match, never the predictors.

## 8. Synthetic players

`apps/api/src/platform/rps-bots.ts` has four kinds of bot:
- `random`;
- `rocky`, which plays rock half the time;
- `cycler`;
- `adaptive`, which learns with the AdaptiveMobs contextual bandit (`platform.banditPick`, epsilon 0.1). Its context is the opponent's last move, and a won round is its reward.

**The balance run** (`rps-bots.test.ts`) plays 200 seeded 64-bot brackets, best of 3, through the real machine and bracket math. Over 12,600 matches:
- moves: rock 28.0%, paper 47.6%, scissors 24.4%;
- rounds per match: mean 3.92, longest 9;
- every kind wins 48% to 51% of its matches.

The learners lean to paper. They break ties in sorted order, so an untried context starts on paper, and paper keeps beating the rock-heavy bots.

**The load run** (`platform-rps.integration.test.ts`) plays a 64-account synthetic bracket through the API: 63 matches and about 1,000 move requests. Synthetic accounts are flagged `isSynthetic`, so they record no plays, no game days and no board entries.
