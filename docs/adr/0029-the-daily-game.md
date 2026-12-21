# ADR-0029: The Daily Game Counts as One Play, Keeps Its Own Scores, and Lets Guests Try It

- **Status:** **Accepted** · **Date:** 2026-12 · **Deciders:** Product owner · **Linked docs:** `DAILY.md`, `ECONOMY.md` §2, `RETENTION.md`, `PRIVACY.md` §1, ADR-0015, ADR-0018

## 1. Context

The spring plan adds a daily game beside the weekly ones: five prompts, scored by how rare each answer is, settled at the campus's midnight. Three choices had to be made that the plan leaves to the build, and each one touches a rule the platform already has.

## 2. Decision

1. **A finished game is one play.** The platform is told about a finished game once, with a score of 1. The streak, the day's tasks and the active-player counts treat the daily game like any other game played that day. The game's own points (up to 500) are not sent: season points and guild scores add up plays across games, and 500 a day from one game would swamp them.
2. **The game's boards are read from its stored games.** A day's standings come from the settled scores in `daily_runs`, not from the shared scores table. A score is provisional until the day settles, and the shared table has no notion of a score that changes at midnight.
3. **It is a daily game, not a weekly one.** The registry entry carries `cadence: 'daily'` and no week. It takes no slot in the weekly release schedule and is switched on by its own `enabled` flag in the games file.
4. **Pay is split.** 30 tickets when the game is finished, and up to 20 more for the score when the day settles. Both are in the reward table. Each is keyed to the day, so it is paid once.
5. **Guests may play, and are counted nowhere.** A visitor can play today's five at a campus named in the link. The game is kept under a hash of a token only their browser holds, is in no count, rank or board, earns nothing, and is deleted at the settle unless a campus account claims it that day.
6. **Every number shown is read from stored games** (ADR-0015, rule 1): the players so far, the count behind an answer, the rank and the top percent. A provisional score is labelled as not final.

## 3. Consequences

+ The streak and the active counts need no change to carry a second kind of game.
+ A share link can be played by someone with no account, which is how the game spreads.
− A guest sees the day's prompts. An account holder can open the link signed out, read the prompts, and then play a ranked game prepared. Twenty seconds a prompt limits what that buys, and it does not help with rarity, which depends on what others answer. If it shows up in the scores, guest play can be limited to yesterday's prompts without changing what is stored.
− The daily game has its own boards beside the shared ones, so a board rule changed in one place must be changed in the other. Both use the same visibility read.

## 4. Alternatives Considered

- **Send the game's points to the shared scores.** Rejected: see 2.1.
- **No guest play.** Rejected by the plan's recommendation: the share link is the main way a new player meets the game.
- **Pay everything at the finish from the provisional score.** Rejected: the provisional score is an estimate, and a payment must not be.
