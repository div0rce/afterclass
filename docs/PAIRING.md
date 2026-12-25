# Pairing: guild recruiting and the duo queue

Milestone 33. Two ways Afterclass puts players together, both on how people play and never on who they are.

Code: `packages/core/src/platform/pairing.ts` (the scoring, the ranking, the pairing algorithm and the contracts), `packages/db/src/platform/pairing.ts` (the flag, the candidate queries, the play signals and the queue), `apps/api/src/platform/pairing.ts` (routes), the guild invite rule in `packages/db/src/platform/guilds.ts`, and the screens in `apps/web/src/app/(platform)/guilds/` (`FRONTEND.md` §9f). Migration `20261219143300_pairing` (tables `guild_seekers`, `duo_queue`, `duo_pairs`). Tests: `apps/api/src/platform/pairing.test.ts` (unit), `apps/api/src/__tests__/platform-pairing.integration.test.ts`.

## 1. Signals

The only inputs are the platform's per-day score rollup, `game_days`, at the player's university, over the last **28 days** (`PAIRING_LOOKBACK_DAYS`):

- **Play days**: the UTC days a player has a row.
- **Games**: the games they have a row for.

`affinity(a, b)` is three parts shared days and one part shared games, each counted as overlap over the union (0 to 1). A guild's schedule is the union of its members'. Lists sort by that score, then by more shared days, then by id, so the same data always gives the same order. Pages show only the two counts, "N shared play days" and "N shared games", which are the server's numbers from stored rows (the integration tests check them against the rows they insert).

Never an input: anything from a profile, age, gender, or any other trait. **Same university is a filter, not a score**: nothing crosses universities.

## 2. Guild recruiting

- **Opting in.** `PUT /api/v1/pairing/guild {on: true}` on `/guilds` ("Let guilds find me"). Off by default. One row in `guild_seekers` per player, at the university they turned it on from. Refused (409) while the player is in a guild.
- **Opting out** deletes the row, and the player is off every list on the next read. Joining a guild (any way in) or founding one deletes it too. Leaving a guild later does not turn it back on.
- **What the player sees** (`GET /api/v1/pairing/guild`): up to `pairing.suggestions` (10) guilds at their university that are active, listed (public or ask-to-join; invite-only guilds stay unlisted) and have an open seat (guilds are read a page at a time until enough with a seat are found, so older full guilds never hide newer open ones), whose owner has no block with them, best schedule match first.
- **What a guild sees** (`GET /api/v1/guilds/{slug}/recruits`): for the owner and officers allowed to invite, while the guild has an open seat, up to 10 players at the university who are looking, are real active players under a username they picked (nameless older accounts are read past a page at a time, so they never hide the players behind them), are not in a guild, have no block with that officer or the guild's owner, have no invitation from this guild waiting, and have not declined one from it since turning the flag on.
- **Inviting** goes through the guild's own invite flow (`POST /api/v1/guilds/{slug}/invites`), with its permission check, limits, notification and log line. That flow used to accept only friends; it now also accepts a player at this university who is looking, because they asked to be found. A block still wins, and turning the flag off closes that door again at once. A player who declines a guild's invitation is not offered to that guild again, and that guild cannot invite them through the flag, until they turn it off and on again (a friend's invitation is unaffected).
- **Load-test accounts** (`User.isSynthetic`) are never listed.

## 3. The duo queue

A primitive for a future duo mode. **No game uses it, and it is off**: `pairing.duo` in the reward table (`apps/api/src/platform/rewards.ts`, overridable by the `AFTERCLASS_REWARDS_FILE` JSON) is `0`. While off, `GET /api/v1/pairing/duo` answers `{state: 'off'}` and the other two answer 404. Set `pairing.duo` to `1` to open it.

| Setting | Default | Meaning |
| --- | --- | --- |
| `pairing.duo` | 0 | 0 off, 1 on |
| `pairing.duoWaitSeconds` | 120 (at least 10) | How long a place in the queue lasts, and how long a new pair is shown |
| `pairing.duoRepeatHours` | 24 | Two players are not paired again within this |
| `pairing.suggestions` | 10 (at most 50) | Longest guild suggestion list |

- `POST /api/v1/pairing/duo {mode}` (`mode` is a game id) puts the player in the queue, replacing any earlier place, then pairs everyone waiting for that mode who can be paired. The answer is the player's state: `waiting` (with `expiresAt`) or `paired` (with the partner's card).
- `GET` reads the state. A place older than the wait time answers `idle` with `timedOut: true` once, and is deleted (or `idle` alone if the timed pass below deleted it first). A pair shows as `paired` for one wait time after it is made: that is when a duo game would pick it up.
- `DELETE` leaves the queue.
- **One player, one pair.** Every join runs in a transaction under one Postgres advisory lock (one for every university, so a player signed in at two universities cannot hold a place under two locks at once). A player already paired gets that pair back instead of a new place (a double tap or a second tab cannot put them in two pairs), and a pair is written in the same transaction that deletes both places. The integration test joins eight players twice each at the same instant and checks four pairs, each player in exactly one.
- **Who may meet.** Only players whose membership at the university is active (one suspended or banned after joining is never paired, and moderation deletes their place at once), never two players with a block between them, never the same two within `duoRepeatHours`, and a load-test account only with another load-test account.
- **How pairs are chosen** (`pairUp`): the person with the fewest possible partners is settled first and gets their best-scoring available partner; ties go to the partner with fewer options, then by id. This keeps a hard-to-place player from being stranded by a flexible one taking their only match.
- **Retention.** A timed pass in the listener (`runPairingSweep`, every minute) deletes every place older than the wait time and every pair record older than the larger of `duoRepeatHours` and the wait time, at every university, so a player who never comes back leaves nothing behind. Each join also deletes that university's old pair records. A pair is never deleted while it still shows as `paired`, even with `duoRepeatHours` at 0.

## 4. Credit

The pairing algorithm follows the idea of the owner's `one-knight-stand` matcher (`src/lib/matching.ts`): greedy, deterministic, most constrained first. That repository has no license, so no code was copied: `pairUp` was written fresh from the idea, and everything specific to that project (its dating use, its survey, its preference rules) is excluded.

## 5. Privacy

The flag, who sees it, the signals read and the queue records are in `PRIVACY.md` §1 and §5 and on `/privacy`. Account deletion removes the flag and any place in the queue.
