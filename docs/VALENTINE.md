# Valentine

A seasonal game: fourteen days of small games before February 14, then one match from the player's own campus. The games ask the questions a long survey would; what a player picks is what they are matched on.

**What is built and what is not.** The rules, the cards, the season's days, the pairing engine and the announcement on the arcade are built and tested. The room a player plays in, joining, storage and the pairing run are not built yet: nothing here stores an answer, reads who a player is into or pairs anyone. §5 lists the rules that work will be held to.

Code: rules in `packages/core/src/valentine/` (`index.ts` for the cards and the season, `matching.ts` for the engine), tested in `apps/api/src/platform/valentine-rules.test.ts`; the season on a campus's clock in `packages/config/src/games.ts` (`valentineStatus`); the art in `apps/web/src/platform/valentine-art.tsx`; the page in `apps/web/src/platform/valentine.tsx`.

## 1. The season

1. Valentine is a registry entry (`valentine` in `@quad/config` `GAMES`) with the cadence `seasonal`: it has no week in the lineup, is never the week's game, and is not part of `loadGames`.
2. Its days are the calendar's and the same on every campus: a game a day from **January 31 to February 13**, matches on **February 14 at ten in the morning** campus time, open **through February 28**. A day is the campus's own, midnight to midnight.
3. The season a day belongs to is named by the year of its February; from December on, a day belongs to next February's.
4. `phaseOf` names where a campus is: `soon` from December 1, `open` on the fourteen game days, `matching` from the end of the last game day until matches come out, `revealed` while a match can be opened, `away` the rest of the year.
5. An operator may pin the first game day or the moment matches come out (`{ "valentine": { "firstDay": "2027-01-29", "revealAt": "2027-02-12T22:00:00Z" } }` in `AFTERCLASS_GAMES_FILE`). A first day that is not a day of the season's year is ignored. A reveal that falls before the games end is ignored: a match cannot come out while the games are still being played.
6. The game is off until an operator turns it on (`{ "valentine": { "enabled": true } }`) and an active campus offers it. Turning it on sets no date. **While the room is not built, turning it on changes nothing a player sees.**

## 2. What is announced

1. From December 1 until February 14 on the launch campus's clock (`valentineAnnounced` in `apps/web/src/platform/games.ts`), the arcade's shelf holds one more cover, after the weeks ahead and before the games for later: Valentine's cover, "Coming soon" and its tagline. It has no day, no countdown and no link (`FRONTEND.md` §3, the arcade row).
2. `/valentine` is the room's address. Today it is the heart, the name and one line: "Coming soon." while it is announced, "Closed for now." the rest of the year. It asks for nothing and shows nothing about a player.
3. Once the fourteenth has come without the room, nothing says it is coming.
4. The art is one picture (`valentine-art.tsx`): a heart in two halves. The left half is the player's, cut into fourteen bands, one for each day's game. The right half is the match's: a dashed outline with a question mark, casting no shadow, because it is not there yet. On the shelf it leans in to meet the other half, the cover's one move. A pasted link to `/valentine` shows the same heart (`valentineCard` in `src/og/cards.tsx`).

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

## 5. Rules the room is held to (not built)

These are decided. The room, its storage and its routes ship only with all of them, and with tests for each.

1. **Adults only.** A player takes part only with an age answer of 18 or over.
2. **Joining is a choice.** Playing a game joins nobody. A player joins by saying so, is told their answers are what they are matched on, and can leave until the games close; leaving deletes what they gave.
3. **Who they are into is asked directly**, never guessed, and is never shown to anyone.
4. **Answers are private.** Who a player is into and what they answered are never in the feed, a profile, a board, analytics, an ad or an offer, and are never used to choose one.
5. **What a match sees is chosen.** A player picks the one way to reach them that their match will be given (an Instagram, a Snapchat or a phone number, `cleanContact`) and is told plainly that it goes to their match. It is shown to that one player and nobody else.
6. **Block, report and leave are always there.** A blocked pair is never made.
7. **No good match is said so**, with the reason from §4.8.
8. **It ends.** Everything a player gave is deleted the day after the season's last day, and with the account whenever that is deleted.

## 6. Tests

1. `apps/api/src/platform/valentine-rules.test.ts`: the bank's shape, the season's days and phases, who can be paired, the two old faults, the highest-scoring pair first over seeded pools, no pair left that would both do better together, ties, evidence, the floor, the reasons for no match, a pinned result for the engine version, and what counts as a contact.
2. `apps/web/src/platform/games.test.ts`: when Valentine is announced, the season on a campus's clock, pins, and its place on the shelf. `routing.test.tsx`: the cover on the arcade says "Coming soon", is never a link, and the shelf stays two full rows with it. `valentine.test.tsx`: the art and the room.
3. `pnpm test:e2e:layout` walks `/valentine` and holds the arcade to its fit with the cover on it.
