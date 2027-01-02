# Head-to-Head Games

A duel is a match between two players that lasts a minute or two: find someone, play, see the result, go again. This doc covers what every such game shares: who meets whom, the live match, ratings and lobbies, the computer opponent, and what is stored. Each game's own rules have a doc of their own (`SQUIRRELS.md`).

Each game stays behind its game registry entry (`cadence: 'duel'` in `packages/config/src/platform.ts`). The entries have no `enabled`, so a game is off until the games file turns it on: `{ "squirrels": { "enabled": true } }` in `AFTERCLASS_GAMES_FILE`. While it is off its page says so and its socket refuses.

Code:
- `packages/core/src/duel/index.ts`: ratings, lobbies, matching, the computer's level, the messages. Pure.
- `packages/core/src/<game>/index.ts`: one game's rules, as `duel.Rules`. Pure.
- `apps/api/src/platform/duel.ts`: the queue, live matches, routes.
- `packages/db/src/platform/duels.ts`: storage.
- `apps/web/src/platform/duel-client.ts`: a page's side of a match.

## 1. A match is a log

A game's rules are one pure machine: a seed, two loadouts and a list of timed commands always give the same match. The server and both pages fold the same log through the same code, so nothing about the match is sent except what the players did. Every time is a whole number of milliseconds from the start.

A game supplies: its loadout (what a player brings) and how to check one, `start`, `advance`, `apply`, `outcome`, how a command is read off the wire, giving up, what a player has left, and how the computer plays.

## 2. Finding a match

1. A page asks to play. It waits in a queue held in memory.
2. Two waiting players meet when both ratings are within reach. Reach is 80 points and grows by 60 for each second waited, each player's by their own wait. The nearest rating wins; on a tie, whoever has waited longer.
3. Only players of the same campus meet. A block in either direction keeps two players apart. Load-test accounts meet only each other.
4. After 6 seconds with nobody to meet, the computer takes the other seat. A player can also ask for it straight away.
5. A page that has said nothing for 5 seconds (`SILENT_MS`, §5) is given no match, against a student or the computer: a phone put away with the queue still open would come back to a match already lost. It keeps its place, and is seated the moment it is heard again.

5. A player asks for a ranked or a casual match. Each meets their own kind first, and the other kind once both have waited 3 seconds. Then each keeps their own terms: the ranked player's rating moves and the casual one's does not.

A second page for the same player takes over from the first. The first page then shows nothing of the match, and its "Play here" takes the seat back.

## 3. Ratings and lobbies

Everyone starts at 1000 and never drops under 100. A result moves a rating by Elo: at most 32 points between two students, at most 16 against the computer.

| Lobby | From |
| --- | --- |
| Freshman | 0 |
| Sophomore | 1100 |
| Junior | 1250 |
| Senior | 1400 |
| Super Senior | 1600 |

A casual match counts as a match played, won or lost, and leaves the rating alone.

A match of 20 seconds or more also counts as a play (`GAMEPLAY.md`): profiles, boards, the streak. A shorter one is rated and nothing else, so giving up over and over earns nothing.

### 3a. Seasons

A season is a calendar month on the campus's clock. A new one takes half of whatever a rating has over 1000, so the top is climbed again and nobody starts from nothing; a rating at or under 1000 stays. It happens once, the next time the player is seen, however many months went by. The lobby shows the best lobby of the last month played in. Reaching Junior, Senior or Super Senior gives a badge once, and it is kept (`ACHIEVEMENTS.md`).

### 3b. Going again

After a result the same two can press "Rematch" for 20 seconds. It starts when both have; the computer always will. The matches make a set, and the first to win two takes it. A player who leaves, queues or is blocked ends it, and the other is told. A match somebody gave up offers none.

## 4. The computer

The computer is always shown as the computer: "CPU" and "Computer" where a username would be, with no card and no invented name (ADR-0047).

Its level runs from 0.06 to 0.97 and is worked out from the player's own record:

- A first match is at 0.12, slow enough to learn the rules by playing.
- After that it plays at the level of the player's rating.
- Two losses in a row to it make it easier by 0.10, and each loss after that by 0.05 more, down to 0.25 easier.
- Three wins in a row make it harder by 0.06, and each win after that by 0.02 more, up to 0.12 harder.
- During a match it eases off when it is ahead and bears down when it is behind, by up to half a level, so matches stay close.

It plays under the player's rules: the same squirrels, the same acorns, one tap at a time, and its mistakes are drawn from the match's seed.

**None of this touches a match between two students.** That match has no level, no help and no thumb on the scale: the log of what the two did decides it, and the stored match can be replayed to check. A result is never decided before the match, against anyone.

**A loss never leads to an offer.** The result screen has "Rematch", "New match" and "Done", and no link to the shop, the store or Afterclass+.

## 5. The live match

`GET /api/v1/duels/:game/ws` (`WEBSOCKETS.md` §29). The server's clock is the match's clock; a page works out the difference from pings, and until the first one is answered it goes by the time that came with the match.

- A tap shows the moment it lands: the page applies it, sends it with its time, and the server files it or refuses it. If the server's answer differs, the page folds the match again from the log.
- A command is filed at the time the page says, held to at most 400 ms behind the server's clock and never before the same seat's last one. So a slow connection does not turn a hit into a miss.
- The server calls the result 550 ms after it happens, so a command still on its way counts.
- Nothing is played during the count-in, the 3.5 seconds from "found" to the first frame: a command sent in it is refused. Giving up is the one thing taken then. It ends the match at its first moment, the result is called at once, and it is rated like any other loss, so the key that gives a match up is never a key that does nothing (`WALK_OFF_AT`).
- A player whose page is gone for 10 seconds gives the match up (`AWAY_MS`). A page that comes back sooner gets the match and everything in it.
- Gone is a socket that closed, or one that has said nothing for 5 seconds (`SILENT_MS`). A page asks the time every 2 seconds (`PING_MS`), which is how the server knows it is there: a phone put away or a signal lost hangs up on nobody, and would otherwise keep its seat until the match ran out. The route times that silence on the wall clock, and the seat is then empty since the page's last word, so the ten seconds are the same ten however the page went. The server lets the quiet socket go; a page that was only slow comes back on a new one and finds its seat. A seat is never empty from before its match was made, so a page that fell silent a moment before it was seated has the same ten seconds from then. Only a match is lost this way: a page in the lobby or the queue may sleep, and one asleep in the queue is given no match (§2).
- The page does the same for a server that stopped answering: a ping unanswered for `SILENT_MS` is a lost connection, hung up on and got back like one that closed. A timer that fired late, as in a tab in the background, is not, as long as its last ping was answered.
- While a page is getting its connection back the match stays on the screen with the seconds the seat is still held (`awayLeft`). They are counted from the last thing the server is known to have heard, an answered ping or the socket opening, and not from the moment the loss was noticed: a phone that slept through a call wakes to the truth, and the count never shows a second the seat does not have.
- A player back too late is told what became of the match, once: the server keeps the result for the player's next page (`missed`, for 30 minutes) and the lobby says it in a line, with the record already changed. A match that ends by itself while a player is away is told the same way, whoever won it.
- A match is a round in play ([FRONTEND.md](FRONTEND.md) §9h), so a stray tap on a bar, the browser's Back or a link does not take the page away in the first place; giving up is the game's own key, which asks first. The ten seconds are for what the page cannot stop: a call, the home bar, a lost signal.
- A page may send 40 messages a second, of 512 characters at most.

Live matches are held in one API process, 400 at most. A restart ends them with no result stored and no rating moved.

## 6. Practice

A visitor with no account can play the computer. That match runs in their browser alone: no socket, no rating, nothing stored. The page says it counts nowhere.

## 7. What is stored

- `duel_ratings`: one row for each player and game: rating, matches played, won and lost, wins in a row, the run against the computer, the month it belongs to, that month's best and the best of the last month played in.
- `duel_matches`: one row for each finished match: the seats, the seed, what each player brought, the log, the result, and the computer's level when it played.

A finished match is deleted after 30 days, by an hourly pass that runs whether or not the game is on. Both go with an account: a match is deleted when either player deletes theirs (`PRIVACY.md` §6).

## 8. Adding a game

1. Write its rules in `packages/core/src/<game>/` as a `duel.Rules`, with tests.
2. Add it to `GAMES` with `cadence: 'duel'` and a `path`, and to `DUEL_RULES` in `apps/api/src/platform/duel.ts`.
3. Build its page on `duel-client.ts`, and give it a cover in `covers.tsx`: the arcade's shelf shows it as "1v1" once it is on. The page shows the count while its connection is being got back and the line for a player back too late (`Away` and `missedLine` in `duel-away.tsx`, §5), and its own status line says `AWAY_SAID` meanwhile, so a screen reader is told once and not every second; `duel-away.test.tsx` fails a page that leaves any of them out.
4. Give it a file in `scripts/in-play/` with a way into a match and a `rejoin` that cuts the connection under the page (`FRONTEND.md` §9h). The browser suite fails a head-to-head game without one.
5. Add the page to `docs/meta/surfaces.json` and `packages/core/src/platform/surfaces.ts` under the game's own id, which is how a match counts in a visit (`ANALYTICS.md` §13.9).
6. Give a win its words and its judge, so it is there for others to beat (`MOMENTS.md` §5.5 and §6).

## 9. Limits to know about

- One process holds the queue and the matches. A second API process needs both moved to Redis, or players split by game.
- A page that goes quiet less than 5 seconds before it is seated is still given the match, since nothing tells it from a page that is there. Its seat is empty from the moment the match was made, so it has those ten seconds to come back. Closing that would take the page saying "here" before a match is made, which the socket does not ask for.
- The silence rule reads the page's pings. A browser that keeps a hidden tab's timers running, even slowed to one a second, keeps the seat; one that stops them for 10 seconds gives the match up, as a phone in a pocket does. Which browser does which has not been measured, and nothing of this has been tried on a phone yet.
- What became of a match nobody was at the page for is kept in that one process's memory, for 30 minutes and 2,000 players at most (`MISSED_KEPT_MS`, `MAX_MISSED`). A restart of the API, or a player back later than that, gets the lobby with the record changed and no line saying why.
- A tampered page can claim up to 400 ms of reaction time (`MAX_LAG_MS`), and can tap without a thumb. Nothing looks for that yet. The stored log is what a check would read.
