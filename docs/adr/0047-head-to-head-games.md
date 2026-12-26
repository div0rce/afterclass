# ADR-0047: Head-to-Head Games: a Computer That Matches You and Says So, and No Fixed Results

- **Status:** **Accepted** · **Date:** 2026-12 · **Deciders:** Product owner (1v1 games, 2026-12-24) · **Linked docs:** ADR-0015, ADR-0032, `docs/DUELS.md`, `docs/SQUIRRELS.md`, `docs/PRIVACY.md`

## 1. Context

Afterclass is getting games two players play against each other live, Squirrels first. At launch there will often be nobody else in the queue, so a computer has to take the other seat, and it has to be a fair fight for a first-timer and for someone on a long run.

The same means could do more than that. A server that knows a player's record could decide who wins before the match starts, hand out a win to keep someone playing, or a loss before showing them something to buy. That was raised and is ruled out here. A result fixed in advance makes the rating a lie, and it costs the other student a match they earned. Doing it to sell something to players who may be 13 is a dark pattern of the kind ADR-0015 already refuses.

## 2. Decision

1. **The computer adapts, in the open.** It plays at the level of the player's own rating, easier after losses in a row, harder after wins in a row, and it leans toward a close match while one is played. The numbers are in `DUELS.md` §4.
2. **It is always labelled.** Where a username would be, the page says "Computer". It never has a name, a card or a made-up school.
3. **A match between two students is never adjusted.** No level, no help, no lean. Its result is what the log of commands says.
4. **No result is decided before a match**, against anyone. The computer can always be beaten and can always win.
5. **A loss never leads to an offer to buy.** The result screen links to nothing that sells.
6. **A match against the computer moves a rating half as far** as one against a student, so a lobby is mostly earned against people.
7. **The server decides.** Pages show their own taps at once; the server's log is the match.

## 3. Consequences

+ There is always someone to play, and a new player's first match is winnable.
+ Ratings between students mean something, and a disputed result can be replayed from its stored log.
− Some players will notice the computer goes easier on them after losses. The rule is written down, so the answer is yes.
− Matching by campus, rating and blocks thins a small queue; the computer covers the gap.

## 4. Alternatives Considered

- **Fix wins and losses by record, to keep players:** rejected, for the reasons in §1.
- **A computer that passes for a student:** rejected. It is a lie to the player, and every later match with a real student is doubted.
- **A few fixed levels to choose from:** rejected; it asks a new player to rate themselves before they have played.
- **Lockstep turns sent through the server:** rejected; every tap would wait for a round trip.

## 5. Affected Docs / Contracts

New `@quad/core` modules `duel` and `squirrels`. New tables `duel_ratings` and `duel_matches` (migration `20270223090000_duels`, additive). New routes `GET /api/v1/duels/:game` and its socket. New visit action `duel.play`. `API.md`, `WEBSOCKETS.md`, `DATABASE.md`, `FRONTEND.md`, `ANALYTICS.md`, `PRIVACY.md` and `/privacy`.

## 6. When to Revisit

- A second API process (`DUELS.md` §9).
- Enough players that the computer is rarely needed.

## Document Control

- **Path:** `docs/adr/0047-head-to-head-games.md` · **Acceptance:** ☑ the computer is labelled on every screen ☑ no level exists in a match between two students ☑ the result screen has no link that sells ☑ tests in `apps/api/src/platform/duel-rules.test.ts`, `duel-hub.test.ts`, `squirrels-rules.test.ts` and `apps/web/src/platform/duel-client.test.ts`.
