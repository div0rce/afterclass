# Valentine

A seasonal game: one dating sim, a scene a day for the fourteen days before February 14, then one match from the player's own campus. There is no questionnaire: how a player plays the story is what they are matched on.

**What is on and what is not.** The whole game is built and switched off. Until an operator turns it on, players see only the announcement (§2), every player route but leaving answers 404, nothing is stored and nobody is paired.

Code: rules in `packages/core/src/valentine/` (`story.ts` for the story, `index.ts` for the season and what a screen is sent, `matching.ts` for the engine); the season on a campus's clock in `packages/config/src/games.ts` (`valentineStatus`); routes and the pairing pass in `apps/api/src/platform/valentine.ts`, storage in `packages/db/src/platform/valentine.ts`; the page in `apps/web/src/platform/valentine.tsx`, the room in `valentine-room.tsx`, the story in `valentine-story.tsx`, its pictures in `valentine-story-art.tsx`, its first play in `valentine-lesson.ts`, the heart in `valentine-art.tsx`, the staff desk in `desk-valentine.tsx`. Why it is built this way: ADR-0036, and ADR-0067 for the story.

## 1. The season

1. Valentine is a registry entry (`valentine` in `@quad/config` `GAMES`) with the cadence `seasonal`: it has no week in the lineup, is never the week's game, and is not part of `loadGames`.
2. Its days are the calendar's and the same on every campus: a scene a day from **January 31 to February 13**, matches on **February 14 at ten in the morning** campus time, open **through February 28**. A day is the campus's own, midnight to midnight.
3. **A season is named by its first day** (`20270131`), and everything stored carries that name. Left alone, a day belongs to the season of its own February; from December on, to next February's.
4. `phaseOf` names where a campus is: `soon` from December 1, `open` on the fourteen days, `matching` from the end of the last day until matches come out, `revealed` while a match can be opened, `away` the rest of the year.
5. **An operator may move the season to any dates** by pinning its first day (`{ "valentine": { "firstDay": "2026-12-20" } }` in `AFTERCLASS_GAMES_FILE`): fourteen days of the story from there, matches the morning after at ten, shown for the same fifteen days. That is how the whole game is tried on a test site before January. Once a moved season has ended the calendar's own comes back. The moment matches come out can be pinned too (`"revealAt": "2027-02-12T22:00:00Z"`). A first day that is not a date is ignored, and so is a reveal before the days end: a match cannot come out while the story is still being played.
6. The game is off until an operator turns it on (`{ "valentine": { "enabled": true } }`) and an active campus offers it. Turning it on sets no date.

## 2. What is announced

1. From December 1 until its days open, and until February 14 while it is switched off, the arcade's shelf holds one more cover, after the weeks ahead and before the games for later: Valentine's cover, "Coming soon" and its tagline, on the launch campus's clock (`announced` in `apps/web/src/platform/games.ts`). It has no day, no countdown and no link (`FRONTEND.md` §3, the arcade row).
2. Switched on, the same cover is a link to `/valentine` from the first day until the season ends, and its line says where the season stands: "Out now", "Matches soon", then "Matches are out".
3. `/valentine` is the room's address. Switched off it is the heart, the name and one line: "Coming soon." while it is announced, "Closed for now." the rest of the year. It asks for nothing and shows nothing about a player. Once the fourteenth has come with the game off, nothing says it is coming.
4. The art is one picture (`valentine-art.tsx`): a heart in two halves. The left half is the player's, cut into fourteen bands, one for each day. The right half is the match's: a dashed outline with a question mark, casting no shadow, because it is not there yet. In the room it stands for the states with no picture of their own: a day's band is inked when that day is played, and colored in lighter when only its key moment is. A match is not a heart but a person in the seat beside you (§8); no match leaves one half. On the shelf the dashed half leans in to meet the other, the cover's one move. A pasted link to `/valentine` shows the same heart (`valentineCard` in `src/og/cards.tsx`).

## 3. The story

One dating sim, fourteen days long. You look up on the campus bus and someone is looking back; two weeks later you are on the same seats. What you do in it is what you are matched on. `story.ts` holds every word, every meaning and how each day ends; the page plays it and the server checks it, from the same file.

1. **A scene a day.** Day 1 is six moments and every other day five, about a minute each: the bus, the first text, lunch, a library at midnight, twenty dollars, the roommate, rain, the ex, the first fight, a bad day, a sick day, a party, an offer two thousand miles away, and the last bus. In every moment something happens, you do one of two to four things, and you see how they take it.
2. **Two sides, one story.** What one side does for the other, the other side has done for them: on one they get sick, on the other you do. Each thing to do is a **meaning** (`close`, `stay`) said once for each side, and its place in the moment is the option stored. The same choice is the same answer from either side, and the engine knows nothing of sides. Half the players have each (`seatOf`, from the account and the season, and nothing else about them).
3. **A moment is a card of the bank.** `ROUNDS` is the story as the engine and a match see it: 71 cards, worded so they are true of both sides. A card's id, and the place of each option in it, never change once a season has used them; `BANK_VERSION` goes up when a meaning does.
4. **The first moment of each day is its key moment** (`ANCHORS`). A player can be matched once all fourteen are answered (`ready`). Every other moment only sharpens the match.
5. **Only the first time through counts.** A day is sent once, whole, when it ends, and stored in one piece or not at all: a day left halfway gave nothing. The server keeps the first and answers a second with `counted: false`, changing nothing. Played again, a day is told from the other side, is for the ending only, and is never sent.
6. **The story remembers.** Some moments open by what was done days before (`after`): the song you shared, the glove you gave back, the look you held. An ending looks back too.
7. **Hearts** (`heartsOf`) are how much of the story so far reached out, out of ten. The first warm thing is the first heart, and a heart is never lost: nothing in the story punishes a player for how they are. They are not the match, and the page does not say they are.
8. **Endings.** Day 1 ends one of four ways (`endOf`): you get off together, you get a number, a wave through the window, or you miss your stop. The last moment asks for one. Waving and riding past are always granted; a number takes two earlier moments that reached out (`NUMBER_AT`) and getting off together four (`TOGETHER_AT`). Short of that it ends one step back, and the line says what happened. Day 14 ends one of four ways as well. The days between end on a line and a text from them.
9. **No clock answers for anyone.** "Ten seconds" is the story's; a phone put down is not an answer. A key that has just appeared ignores presses for a third of a second, so a double tap does not answer a moment nobody has read.
10. **A day under way is not left by accident.** From the first choice to the ending it is a round in play ([FRONTEND.md](FRONTEND.md) §9h): a cross at the top right, named "Leave", asks first and says "This day starts over.", which is all leaving costs (rule 5).
11. A split of how a campus played a key moment is shown only once at least `SPLIT_MIN` (10) players have.

## 3a. Who it is with

1. Before the first day a player picks who is across the aisle: one of three drawn people who fit who they are into, with a line about each. There are nine, three to an answer (`CAST`), and each of them texts in one of three ways (`loud`, `dry`, `soft`). None of them is a real student, and the page says so: "They're made up. Your match won't be."
2. Somebody who joined has said who they are into. Anyone else is asked on that screen; the answer picks who is shown, stays in the page and is sent nowhere.
3. The pick is kept (`who`, a row beside the answers) so the story is with the same person on every phone. It is not a card: the engine never compares it, a match never sees it, and it does not count as having played. Leaving deletes it with the rest.
4. The story says "they" throughout, so every answer gets the whole of it.

## 3b. The short version

A player who comes late plays the fourteen key moments in a row, each in its own day's place, each sent as it is answered (`/answer`; only these can be). Each answer stands from wherever it was given first, and a day played after it goes on from there.

## 3c. The pictures

Every moment is a picture on the characters' own pixels (`valentine-story-art.tsx`): thirteen places, the nine of the cast, and the player's own character beside them from the moment they sit together. `sceneOf` works out the whole picture from the story so far, so it never disagrees with the words. The window runs the width of the stage and the camera closes on their face at the first look, goes over with the turn, and moves to hold both of you once you sit together. The bus's sign and the first day's name show the campus's own weekday route (`transit` in the campus's config, sent as `route`); a campus without buses gets "On the bus". A few things in a picture can be touched in place of their key (their face, the empty seat, the pole, the glove). Every one of them has a key too.

## 3d. The first play

The first Play is a minute at the bus stop (`valentine-lesson.ts`, the kit of [FRONTEND.md](FRONTEND.md) §9b-4): two moments with somebody who is not in the story, on the story's own keys, with a coach who says to do what you would really do and that there are no wrong answers. Nothing of it is kept or sent. It can be skipped, and the "?" on the room's corner opens it again.

## 4. Pairing

The engine is the one from the owner's earlier matcher (`one-knight-stand`, `src/lib/matching.ts`), carried here with two faults fixed. `ENGINE_VERSION` names it: `v4-best-pair-first`.

1. **Who can be paired** (`eligible`): each is a gender the other said they are into, and their goals fit (`casual` never with `serious`; `open` fits either). Two players where either blocked the other are never paired.
2. **How alike two players are** (`compare`): over the moments both played, agreement above what chance would give. A card with `n` options gives `1 - 1/n` for the same answer and takes `1/n` for a different one, so agreeing on one of four counts for more than agreeing on one of two. The sum is divided by the most it could have been plus `PRIOR` (3) cards' worth: a score from a few shared moments is pulled toward zero, and a lucky run over three cards never outranks steady agreement over fourteen. The arithmetic is in whole twelfths, so two scores compare exactly.
3. **A floor.** A pair scoring under `FLOOR` (0.1) is not made. Nobody is given a match that is no better than chance.
4. **Best pair first** (`pairUp`): every pair that can be made is ranked by score and taken from the top, skipping any pair with a player already taken. Equal scores go to the pair whose players have the fewest other good candidates, then by id, so the result is the same on every run.
5. **What that guarantees.** The two most alike players who can be paired always are. No two players are left who would both have done better with each other.
6. **The faults.** The old engine (`v2`) ranked a player's candidates best first and then took the last one: everyone got their least alike candidate. That was fixed in its own repository (`v3`). `v3` still let each player in turn grab their own best, fewest options first, so a third player with one option could take one of the two most alike players before they met. `v4` cannot. Both are tests here, written against the old rules.
7. **Fair between a daily player and one who only played the short version.** Only moments both played are compared, and every player who can be matched has played the fourteen key ones, so any two players share at least those. More shared moments add evidence, not an advantage.
8. **Nobody is invented.** A player with no pair is told why (`unmatched`): `nobody` (no player on the campus fits who they are into), `low` (nobody close enough) or `taken` (their close candidates were each closer to someone else).

## 5. The rules the game is held to

Each is a decision (ADR-0036) and each has tests (§9).

1. **Adults only.** An account that is not past the 18 and over line (ADR-0059) is sent to it first; one that said it is under 18 is told the game is not for them and is sent nothing of it. The server checks it on every answer, every scene and every join, and again when it pairs.
2. **Joining is a choice.** Playing joins nobody, and the room says so under the key. A player joins on their own screens, is told that how they played picks their match, and can leave at any time, before matches come out or after. **Leaving deletes what they gave**: their story, who it was with, who they are into and their contact. A player who only played can leave too. It works even when the game is switched off. Nothing comes back afterwards: an answer, a scene or a join sent from a page that loaded before they left says how much that page knew they had given (`had`), and is refused when the server holds less.
3. **Who they are into is asked directly**, never guessed from how they played, and is never shown to anyone.
4. **How a player played is private, with one exception that is said out loud.** The two players of a match see how many moments they played the same way and up to three things they both did. Nothing else a player did is shown to anyone. Who a player is into and what they answered are never in the feed, a profile, a board, analytics, an ad or an offer, and are never used to choose one. A day of the story is not a play: it moves no streak, pays nothing and is on no board.
5. **What a match sees is chosen.** A player picks the one way to reach them (an Instagram, a Snapchat or a phone number, `cleanContact`) and is told plainly, on the screen that sends it, that it goes to their match. The server refuses an entry that does not say the player was told. It is shown to that one player and nobody else, with the username and character every player already sees.
6. **Block, report and leave are always there.** A pair is never made between two players where either blocked the other. A block, a suspension, a deleted account or a match who leaves takes the contact away at once, from the next read.
7. **No good match is said so**, with the reason from §4.8. A player who joined without playing every day, or played without joining, is told that instead.
8. **It ends.** Everything players gave (answers, entries, results) is deleted the day after the season's last day, and a player's own with their account whenever that is deleted. What stays is one line a campus: how many were in the pool, how many pairs were made, and how many went without, by reason.

## 6. A season, step by step

1. **A scene a day.** The day's scene opens at campus midnight and every earlier one stays open until the days end, so a missed day can be made up. The room goes on from the first day not finished, and any open day can be played again from its row of numbers. How the campus played the day's key moment shows at its end, once ten players have (§3, rule 11). A page left open asks the server again at campus midnight, and again when matches come out.
2. **Joining** is five short screens: who I am, who I am into (more than one is fine), what I am looking for, which contact my match gets, and the contact itself. It then goes straight into the short version if any of the fourteen key moments are missing. What a player gave can be changed until the days end.
3. **The pool** at a campus is every player who joined, played all fourteen key moments, counts as 18 or older and is active there. Load-test accounts are never in it.
4. **The pairing** runs once for each campus, on the first pass after matches come out (a pass runs every minute, under the season's lock). Late is harmless: it reads what was stored when the days closed. It never runs twice.
5. **After it**, each player's own room says what happened. There is no push and no mail: a match is not something to put on a lock screen.

## 7. What is stored

| Table | Holds | Until |
|---|---|---|
| `valentine_answers` | One row a moment a player: which option, and when; and one for who the story is with | The season's end, leaving, or the account's deletion |
| `valentine_entries` | Who joined: gender, who they are into, what they are looking for, the contact, and when they were told where it goes | The same |
| `valentine_results` | A pair (each player's row names the other), the moments they agreed on, or the reason there is none | The same; a partner who leaves is taken off the other's row |
| `valentine_runs` | One line a campus a season: when it ran, the engine, and the counts | Kept; it names nobody |

Every row belongs to one campus and one season, and no route reads across campuses.

## 8. The page and the staff desk

`/valentine` (`DESIGN.md`): one stage, phone first, art on top, one line under it and the keys under that. The front of the room is the picture of where the two of you are next, with the hearts and the last thing they texted; before anyone is picked it is you on the bus beside a seat with a question mark. A match opens on the bus at night: the player's own character, the real one of their match, a heart over them, and "You look up. So do they."

States: loading, closed, failed, coming, signed out, age asked, under 18, the first open, a day to play, done for today, the minute at the stop, who it is with (asked who they are into, or not), each moment of each day and what came of it, how each day ends, a day that could not be saved, a day played again, the short version, the five joining screens, a refusal, in the pool, waiting for the reveal, pairing, matched, no match (three reasons), a match who left, and not in the pool.

Staff see counts at `/admin/valentine`: how many played, joined and can be matched, and how the pairing went. Who joined, what they answered and who was matched with whom are not on the desk, and the server does not send them to it.

## 9. Tests

1. `apps/api/src/platform/valentine-rules.test.ts`: the story's shape (fourteen days, both sides the same choices, something that comes of each, lines short enough for a phone, no "he" or "she", no moment that punishes), what each choice means pinned to its place for every card, every ending of the first day over every way to play it, hearts that only go up, the callbacks, which days are open, the cast, the two sides in even halves; and the season's days, phases, names, moved dates and deletion day, who can be paired, the two old faults, the highest-scoring pair first over seeded pools, no pair left that would both do better together, ties, evidence, the floor, the reasons for no match, a pinned result for the engine version, what counts as a contact and an entry, the split, and what a match is shown.
2. `apps/api/src/__tests__/platform-valentine.integration.test.ts`: the routes and the pairing against a real database: the switch, who may play, the day a scene opens, a scene stored whole and once (also when two arrive together), half a scene refused, a moment refused on its own, who it is with kept and never compared or shown, two players matched on the same choices made from different sides, joining, the pairing (alike first, once, never across a block or a campus, never someone who did not join or finish), exactly what a match is sent, leaving, blocks, suspensions, deletion after the season, a moved season, and the staff counts.
3. `apps/web/src/platform/valentine-story.test.tsx`: every moment of every day drawn from both sides, every ending's picture, a day not saved, the cast for every answer to who they are into, the short version, the minute at the stop. `valentine-room.test.tsx`: every state of the room as drawn. `valentine.test.tsx`: the art and the switched-off page. `desk-valentine.test.tsx`: the staff room. `first-play.test.ts`: the lesson can be played to its end. `games.test.ts` and `routing.test.tsx`: when the cover is announced, when it opens the room, and that the shelf stays two full rows with it. `legal.test.ts`: the privacy page and `PRIVACY.md` say the same about it.
4. `pnpm test:e2e:platform` walks it in a browser: from the arcade's cover through the minute at the stop, a day, joining, the short version and the match (`scripts/e2e-valentine.mjs`), and a whole day by two players, one on each side, by thumb and by keyboard, with the save refused once (`scripts/e2e-valentine-story.mjs`). `pnpm test:e2e:in-play` leaves a day under way. `pnpm test:e2e:layout` walks `/valentine` and `/admin/valentine` and holds the arcade to its fit with the cover on it. `pnpm test:look` turns a season on and photographs every moment of every day and the room in every state (`scripts/look/valentine.mjs`), so a change to one of them has to be said in `look/changes/`.
