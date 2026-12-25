# The Campus Bracket

A field of campus things, voted down to one. The third weekly game of the spring plan (ADR-0031): it runs Monday to Friday, a round a day, and the last round stamps the week's result. It is built on the bracket math events and RPS already use (`packages/core/src/platform/bracket.ts`); what is new is that a round is decided by votes, not by a match.

Code: rules in `packages/core/src/vote/`, routes and the closing pass in `apps/api/src/platform/campus-bracket.ts`, storage in `packages/db/src/platform/bracket.ts`, the page in `apps/web/src/platform/bracket.tsx`, the staff desk in `apps/web/src/platform/desk-bracket.tsx`.

The whole game sits behind its registry entry (`bracket` in `@quad/config` `GAMES`): until an operator enables it (`{ "bracket": { "enabled": true } }` in `AFTERCLASS_GAMES_FILE`) and the campus offers it, every player route answers 404 and the closing pass does nothing.

## 1. The field

1. Staff write the field at `/admin/bracket`: a name, a first day and the entries in seed order (the first line is seed 1). **Nothing about a campus is in code.** An entry is a name of at most 32 characters and a colour; with no colour given it takes the next of eight palette colours.
2. A field is 4, 8, 16 or 32 entries, so every round is full and nobody gets a bye. Names in one field are distinct.
3. A round a day has to fit Monday to Friday of one week, so a field of 32 starts on a Monday. The server refuses a first day that does not fit.
4. A new field is a draft and nobody sees it. An admin puts it on. A campus runs one bracket at a time. A draft can be deleted; a bracket that is on can be taken down until its first day starts, and never after.
5. The draw is the standard one: seed 1 meets the last seed, seed 2 the one before it, and the top two can meet only in the final.

## 2. A round

1. Round 1 is open on the first campus day, round 2 on the next, and so on. A day is the campus's own (its time zone), midnight to midnight.
2. A signed-in player of the campus votes once on each of the day's matchups. **A vote cannot be changed or taken back.**
3. Before voting on a matchup, a player sees no count for it. After, they see how it is splitting, as whole percents. A visitor sees no open split.
4. A vote is checked on the server under the bracket's lock: the bracket is on, the round is today's, the matchup is still open and the entry is in it. A vote and the closing pass can never cross.

## 3. Closing a round

1. A pass runs each minute. For each bracket that is on, every round whose day has ended is closed in order: the side with more votes goes through.
2. **A tie, or a matchup nobody voted on, goes to the better seed.**
3. A late pass is harmless: a round closes from its stored votes whenever the pass runs, and a pass that missed several days closes them all.
4. When the final is closed the bracket is done: the winner, the number of counted votes and the number of players who cast them are stamped with the time. `repo.bracket.result(tenantId)` returns that stamp (`id`, `title`, `winner`, `votes`, `voters`, `settledAt`) for the feed's result card (`FEED.md` §3a, `bracket`): what won, with those two counts, told once to everyone on the campus in the catch-up that follows the final, and not at all when nobody voted or the bracket is off at that campus. The bracket writes no feed event of its own.

## 4. What a vote is worth

1. **Nothing.** A vote pays no tickets and has no value (ADR-0027, ADR-0015): there is no path in the code that pays, grants or converts anything for one.
2. A vote is also a call. The page counts the calls that turned out right ("You called 9 of 16") from the stored votes. The count is shown to the player only.
3. The first vote of a campus day is one play (score 1), like one finished daily game: it counts for the streak, the active day and the boards.

## 5. What is counted

1. Votes of load-test accounts are stored and never tallied (`counted = false`).
2. The totals on the result are real: counted votes, and distinct players who cast at least one.

## 6. Staff

| Who | Can |
|---|---|
| Moderator | Read the brackets of their campus |
| Admin | Write a draft, put it on, delete a draft, take a bracket down before its first day |

## 7. Campus isolation and deletion

Every bracket, entry and vote belongs to one campus, and every route reads the caller's own (a visitor's link names one by slug). A player's votes are deleted with their account; the closed counts stay, with nothing that names anyone.

## The page

`/bracket` (docs/DESIGN.md): a stage in the game's gold on an ink counter. While there is a matchup to vote on, the stage is that matchup: two slabs in the entries' colours, press one. After the press each slab is a meter of the split, and one key moves on. With nothing left to vote on, and before and after the week, the stage is the whole field drawn as a tree that fills in toward the cup in the middle. When the bracket is done the winner's slab stands above the tree with the real totals and a Share key. Below the stage every round is listed, newest first.

Before the week, between weeks and where it is not open, a key opens the arcade.

States: not open on this campus, no bracket, published and not started, voting (signed in, signed out), all of today's votes in, done, loading, error.
