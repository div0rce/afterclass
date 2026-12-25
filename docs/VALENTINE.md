# Valentine

A seasonal game: fourteen days of small games before February 14, then one match from the player's own campus. The games ask the questions a long survey would; what a player picks is what they are matched on.

**What is on and what is not.** The whole game is built and switched off. Until an operator turns it on, players see only the announcement (§2), every player route but leaving answers 404, nothing is stored and nobody is paired.

Code: rules in `packages/core/src/valentine/` (`index.ts` for the cards, the season and what a screen is sent, `matching.ts` for the engine); the season on a campus's clock in `packages/config/src/games.ts` (`valentineStatus`); routes and the pairing pass in `apps/api/src/platform/valentine.ts`, storage in `packages/db/src/platform/valentine.ts`; the page in `apps/web/src/platform/valentine.tsx`, the room in `valentine-room.tsx`, the art in `valentine-art.tsx`, the staff desk in `desk-valentine.tsx`. Why it is built this way: ADR-0036.

## 1. The season

1. Valentine is a registry entry (`valentine` in `@quad/config` `GAMES`) with the cadence `seasonal`: it has no week in the lineup, is never the week's game, and is not part of `loadGames`.
2. Its days are the calendar's and the same on every campus: a game a day from **January 31 to February 13**, matches on **February 14 at ten in the morning** campus time, open **through February 28**. A day is the campus's own, midnight to midnight.
3. **A season is named by its first day** (`20270131`), and everything stored carries that name. Left alone, a day belongs to the season of its own February; from December on, to next February's.
4. `phaseOf` names where a campus is: `soon` from December 1, `open` on the fourteen game days, `matching` from the end of the last game day until matches come out, `revealed` while a match can be opened, `away` the rest of the year.
5. **An operator may move the season to any dates** by pinning its first game day (`{ "valentine": { "firstDay": "2026-12-20" } }` in `AFTERCLASS_GAMES_FILE`): fourteen days of games from there, matches the morning after at ten, shown for the same fifteen days. That is how the whole game is tried on a test site before January. Once a moved season has ended the calendar's own comes back. The moment matches come out can be pinned too (`"revealAt": "2027-02-12T22:00:00Z"`). A first day that is not a date is ignored, and so is a reveal before the games end: a match cannot come out while the games are still being played.
6. The game is off until an operator turns it on (`{ "valentine": { "enabled": true } }`) and an active campus offers it. Turning it on sets no date.

## 2. What is announced

1. From December 1 until its games open, and until February 14 while it is switched off, the arcade's shelf holds one more cover, after the weeks ahead and before the games for later: Valentine's cover, "Coming soon" and its tagline, on the launch campus's clock (`announced` in `apps/web/src/platform/games.ts`). It has no day, no countdown and no link (`FRONTEND.md` §3, the arcade row).
2. Switched on, the same cover is a link to `/valentine` from the first game day until the season ends, and its line says where the season stands: "Out now", "Matches soon", then "Matches are out".
3. `/valentine` is the room's address. Switched off it is the heart, the name and one line: "Coming soon." while it is announced, "Closed for now." the rest of the year. It asks for nothing and shows nothing about a player. Once the fourteenth has come with the game off, nothing says it is coming.
4. The art is one picture (`valentine-art.tsx`): a heart in two halves. The left half is the player's, cut into fourteen bands, one for each day's game. The right half is the match's: a dashed outline with a question mark, casting no shadow, because it is not there yet. In the room the player's half starts as blank paper: a day's band is inked when every card of that day is answered, and colored in lighter when only its survey card is. A match closes the second half against the first, and the two players' characters (`CHARACTER.md`) stand on the counter in front of it, both glad, the player's own on the left; no match leaves one half. On the shelf the dashed half leans in to meet the other, the cover's one move. A pasted link to `/valentine` shows the same heart (`valentineCard` in `src/og/cards.tsx`).

## 3. The cards

1. The season is fourteen rounds, one a day, of four kinds: **Red flag, green flag** (`flag`: one thing a person does, two answers), **This or that** (`either`: two ways to be), **Finish the text** (`text`: a text arrives, three replies) and **Plan the date** (`date`: one choice of four). `ROUNDS` holds them in the order they are played: 58 cards.
2. The first card of each round is its **anchor**. The fourteen anchors are the short survey: a player who has not been playing answers those and can be matched.
3. A player can be matched once every anchor is answered (`ready`). Every other card only sharpens the match.
4. An answer is the index of the option picked. A card's id never changes once a season has used it; `BANK_VERSION` goes up when a card's meaning does.
5. A split of how a campus answered a card is shown only once at least `SPLIT_MIN` (10) players answered it.
6. The tests hold the bank to its shape: fourteen rounds, ids used once, the right number of options for each kind, and lines short enough for a phone.

## 4. Pairing

The engine is the one from the owner's earlier matcher (`one-knight-stand`, `src/lib/matching.ts`), carried here with two faults fixed. `ENGINE_VERSION` names it: `v4-best-pair-first`.

1. **Who can be paired** (`eligible`): each is a gender the other said they are into, and their goals fit (`casual` never with `serious`; `open` fits either). Two players where either blocked the other are never paired.
2. **How alike two players are** (`compare`): over the cards both answered, agreement above what chance would give. A card with `n` options gives `1 - 1/n` for the same answer and takes `1/n` for a different one, so agreeing on one of four counts for more than agreeing on one of two. The sum is divided by the most it could have been plus `PRIOR` (3) cards' worth: a score from a few shared cards is pulled toward zero, and a lucky run over three cards never outranks steady agreement over fourteen. The arithmetic is in whole twelfths, so two scores compare exactly.
3. **A floor.** A pair scoring under `FLOOR` (0.1) is not made. Nobody is given a match that is no better than chance.
4. **Best pair first** (`pairUp`): every pair that can be made is ranked by score and taken from the top, skipping any pair with a player already taken. Equal scores go to the pair whose players have the fewest other good candidates, then by id, so the result is the same on every run.
5. **What that guarantees.** The two most alike players who can be paired always are. No two players are left who would both have done better with each other.
6. **The faults.** The old engine (`v2`) ranked a player's candidates best first and then took the last one: everyone got their least alike candidate. That was fixed in its own repository (`v3`). `v3` still let each player in turn grab their own best, fewest options first, so a third player with one option could take one of the two most alike players before they met. `v4` cannot. Both are tests here, written against the old rules.
7. **Fair between a daily player and a survey-only player.** Only cards both answered are compared, and every player who can be matched has answered the fourteen anchors, so any two players share at least those. More shared cards add evidence, not an advantage.
8. **Nobody is invented.** A player with no pair is told why (`unmatched`): `nobody` (no player on the campus fits who they are into), `low` (nobody close enough) or `taken` (their close candidates were each closer to someone else).

## 5. The rules the game is held to

Each is a decision (ADR-0036) and each has tests (§9).

1. **Adults only.** An account that has not said its age is asked first; one that says it is under 18 is told the game is not for them and is sent no card. The server checks it on every answer and every join, and again when it pairs.
2. **Joining is a choice.** Playing a game joins nobody, and the room says so beside the key. A player joins on their own screens, is told that their answers pick their match, and can leave at any time, before matches come out or after. **Leaving deletes what they gave**: their answers, who they are into and their contact. A player who only played can leave too. It works even when the game is switched off. Nothing comes back afterwards: an answer or a join sent from a page that loaded before they left says how much that page knew they had given (`had`), and is refused when the server holds less.
3. **Who they are into is asked directly**, never guessed from how they played, and is never shown to anyone.
4. **Answers are private, with one exception that is said out loud.** The two players of a match see how many cards they answered the same and up to three picks they both made. Nothing else a player answered is shown to anyone. Who a player is into and what they answered are never in the feed, a profile, a board, analytics, an ad or an offer, and are never used to choose one. Answering a card is not a play: it moves no streak, pays nothing and is on no board.
5. **What a match sees is chosen.** A player picks the one way to reach them (an Instagram, a Snapchat or a phone number, `cleanContact`) and is told plainly, on the screen that sends it, that it goes to their match. The server refuses an entry that does not say the player was told. It is shown to that one player and nobody else, with the username and character every player already sees.
6. **Block, report and leave are always there.** A pair is never made between two players where either blocked the other. A block, a suspension, a deleted account or a match who leaves takes the contact away at once, from the next read.
7. **No good match is said so**, with the reason from §4.8. A player who joined without finishing the survey, or played without joining, is told that instead.
8. **It ends.** Everything players gave (answers, entries, results) is deleted the day after the season's last day, and a player's own with their account whenever that is deleted. What stays is one line a campus: how many were in the pool, how many pairs were made, and how many went without, by reason.

## 6. A season, step by step

1. **A game a day.** The day's round opens at campus midnight and every earlier one stays open until the games end, so a missed day can be made up. A card is answered with one press and the first answer stands. The campus's split shows after the press, once ten players have answered it (§3.5). A page left open asks the server again at campus midnight, and again when matches come out.
2. **Joining** is five short screens: who I am, who I am into (more than one is fine), what I am looking for, which contact my match gets, and the contact itself. It then goes straight into the short survey if any of its fourteen cards are unanswered. What a player gave can be changed until the games end.
3. **The pool** at a campus is every player who joined, answered all fourteen anchors, says they are 18 or older and is active there. Load-test accounts are never in it.
4. **The pairing** runs once for each campus, on the first pass after matches come out (a pass runs every minute, under the season's lock). Late is harmless: it reads what was stored when the games closed. It never runs twice.
5. **After it**, each player's own room says what happened. There is no push and no mail: a match is not something to put on a lock screen.

## 7. What is stored

| Table | Holds | Until |
|---|---|---|
| `valentine_answers` | One row a card a player: which option, and when | The season's end, leaving, or the account's deletion |
| `valentine_entries` | Who joined: gender, who they are into, what they are looking for, the contact, and when they were told where it goes | The same |
| `valentine_results` | A pair (each player's row names the other), the cards they agreed on, or the reason there is none | The same; a partner who leaves is taken off the other's row |
| `valentine_runs` | One line a campus a season: when it ran, the engine, and the counts | Kept; it names nobody |

Every row belongs to one campus and one season, and no route reads across campuses.

## 8. The page and the staff desk

`/valentine` (`DESIGN.md`): one stage, phone first. The heart stands on an ink counter with one line and the keys; while a card is up, the card takes the heart's place. A card is one of four pictures: two flags to call, two slabs, a text to answer in bubbles, a night to plan. States: loading, closed, failed, coming, signed out, age asked, under 18, today's game, a day still open, done for today, a card, a card answered with and without a split, the short survey, the five joining screens, a refusal, in the pool, waiting for the reveal, pairing, matched, no match (three reasons), a match who left, and not in the pool.

Staff see counts at `/admin/valentine`: how many played, joined and can be matched, and how the pairing went. Who joined, what they answered and who was matched with whom are not on the desk, and the server does not send them to it.

## 9. Tests

1. `apps/api/src/platform/valentine-rules.test.ts`: the bank's shape, the season's days, phases, names, moved dates and deletion day, who can be paired, the two old faults, the highest-scoring pair first over seeded pools, no pair left that would both do better together, ties, evidence, the floor, the reasons for no match, a pinned result for the engine version, what counts as a contact and an entry, the split, and the picks a match is shown.
2. `apps/api/src/__tests__/platform-valentine.integration.test.ts`: the routes and the pairing against a real database: the switch, who may play, the day a card opens, joining, the pairing (alike first, once, never across a block or a campus, never someone who did not join or finish), exactly what a match is sent, leaving, blocks, suspensions, deletion after the season, a moved season, and the staff counts.
3. `apps/web/src/platform/valentine-room.test.tsx`: every state of the room as drawn. `valentine.test.tsx`: the art and the switched-off page. `desk-valentine.test.tsx`: the staff room. `games.test.ts` and `routing.test.tsx`: when the cover is announced, when it opens the room, and that the shelf stays two full rows with it. `legal.test.ts`: the privacy page and `PRIVACY.md` say the same about it.
4. `pnpm test:e2e:platform` walks it in a browser: two players through a day's game, joining, the survey and the match. `pnpm test:e2e:layout` walks `/valentine` and `/admin/valentine` and holds the arcade to its fit with the cover on it. `pnpm test:look` turns a season on and photographs the room in every state (`scripts/look/valentine.mjs`), so a change to one of them has to be said in `look/changes/`.
