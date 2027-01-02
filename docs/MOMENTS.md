# Playable Moments (what a finished game leaves for the next player)

A game that ends leaves something behind that another player can play: a score to beat, a hand to meet, a match to pick up from where it turned, ground to take. Nobody publishes anything. The game commits its own result, then hands over the numbers it measured; the feed (`FEED.md` §7.14) does the rest. The decision is ADR-0035.

## 1. The words

| Word | Meaning |
|---|---|
| **Moment** | One thing left by one player's finished play: a game, a type, an owner, what it was about, the facts and when it ends |
| **Facts** | The numbers the game measured. A closed list: `score`, `tries`, `streak`, `behind`, `margin`, `held`. Whole numbers from zero up; nothing else is stored |
| **Play** | What a card needs to offer the play (which part of the canvas, how many throws are left). It is sent to every reader, so it never holds what the reader has to find out |
| **Try** | One player's one go at one moment. It ends `beat`, `missed` or `level`; until then it is `open` |
| **Hook** | The one line a card leads with, worked out from the facts, the tries and how the reader knows the owner (§3) |

Four types, and every game picks from them:

| Type | The reader | Decided |
|---|---|---|
| `beat` | Plays the game itself and does better | When their own play commits |
| `ghost` | Meets the owner's stored play, in the card | At once |
| `replay` | Takes a seat in a finished match from a stored point, in the card | At once |
| `turf` | Takes ground the owner holds | By what they do in the game in the next 24 hours |

## 2. What is stored

`moments` holds one row per game, type, owner and what it was about, so offering twice is one moment. `moment_tries` holds one row per player and moment: the outcome and when. A moment lives 14 days at most. Tries still open when it ends are closed as missed by the timed pass, except where a try has its own time to run (§5.4, §5.5): those are looked at by their game when that time is up. Both tables are deleted 90 days after the moment ended, and with the account: a deleted account's moments go with every try at them, and so do its own tries (`ERASE_PLAN`, `PRIVACY.md` §6).

Making a moment is best-effort: a failure is logged and never undoes the play it is about. A draft that is not well formed is refused, never repaired. A load-test account's play makes none.

## 3. The hook

A game never writes a line. `moments.hookFor` in `@quad/core` takes the first rule that holds:

1. The reader passed the owner (§4).
2. Two or more of the reader's friends tried it and none beat it. Never said when a friend did beat it, and never about one friend alone, which would name them.
3. Three or more tried it and nobody beat it.
4. Twenty or more tried it and at most one in ten beat it.
5. The owner is on a run of three wins or more.
6. It took the owner five tries or more.
7. The owner was behind and won.
8. The owner lost by one.
9. None of these: the card says what there is to beat and no more.

Every number in the line is on the card. **A claim about who beat it is only about players who tried this moment**, and says so ("7 tried this. Nobody beat it."): somebody may have done better without opening it, and no line pretends to know. A player is always "@handle"; the app does not know anyone's pronouns and does not guess. No invented scarcity and no countdown (ADR-0015).

**The order.** Someone the reader knows first, then the stronger hook, then the newer; then the games take turns, so three scores of one game never sit in a row while another game has something waiting. The same moments give the same order. The newest 30 of each game are read, so a game everyone finishes never crowds out the others.

## 4. Who is shown what

Decided in one read (`repo.moments.open`) for every game, for the feed and for a try sent by id alike. A reader is never shown:

- their own moment, one they have tried, or one that ended;
- a moment of another campus;
- a moment of a player who turned on "Hide me from the feed", said they are under 18, is not active, has no handle, or is a load-test account;
- a moment of a player with a block between them, in either direction.

Turning the switch on takes every moment of that player off every feed at the next read. There is no second switch: a moment is news about a player, and that switch already says whether there is any.

**"You passed @ana."** Another feature can tell the read about a relation (`registerMomentRelation`). Passing is the one there is. It is one card a day at most, only for a pass whose bell has rung ([PASSING.md](PASSING.md)), is gone at the next read once either player turns passing off, says no place, no day and no time, and is never told to a reader who said they are under 18, so it cannot be used to list who somebody walked past.

## 5. The games that make moments

### 5.1 The daily game: `beat`

Finishing the day's five leaves the score, until midnight on the campus clock. A visitor's finished game leaves it when an account claims it. Only for a reader who has not finished theirs. Their try is decided when they finish, against the provisional score both were given at the end of the game, not the settled one: the settled count can move a score by a few points the next day and does not reopen a try. A try stored just as they finish in another tab is decided there and then. A score of 0 leaves nothing.

### 5.2 Quick matches: `ghost`

A player who wins three quick matches in a row leaves the hand they last locked. The try is a real quick match against that hand: it uses one of the reader's hands for the day, is stored and counted like any other, and what the other hand was arrives only with the result. The moment ends when the streak does, or when the player locks a new hand. Two matches against one player can finish together, so the run is read again after its moment is written: one that broke never comes back.

### 5.3 Brackets: `replay`

A finished bracket match leaves its turning point: the last time the winner was behind and the other player was one round from winning. The reader takes the winner's seat at that score and throws against the throws the other player really made. At most seven throws, and never a round somebody missed. The replay changes nothing about the match.

### 5.4 Quad: `turf`

The canvas is split in nine. A player with the most cells in a ninth, six at least and nobody level, holds it. The reader takes it by painting over one of the holder's cells there within 24 hours. Quad's write path is not touched: the canvas is read when a feed asks, at most every five minutes for a campus. When the ground changes hands the old holder's moment ends, but a try already taken keeps its own 24 hours: paint put down in that time counts even if the player never opens the feed again, and paint after it does not.

### 5.5 Squirrels: `beat`

Winning a match leaves the fries that were left on the winner's tray, for seven days or until that player wins again: the newest win replaces the one before it. The card says when the win was against the computer (ADR-0047) and never names a student who lost. A match has no shared subject the way today's five have, so a try is decided by the reader's next match, against anyone, that began after they took it: a win with more fries left beats it, the same number is level, and anything else misses. A try keeps its own 24 hours, so the owner winning again does not cost a reader the match they are in. The computer plays each player at about their own level, so the same number of fries is about as hard for everyone.

A win because the other side left is not a win to beat, and decides nothing. Leaving a match is a loss like any other.

### 5.6 Solo games: `beat`

A finished run that scored leaves its score for seven days. A run as good as the player's best that day replaces the one before it; a worse one does not, so a poor run never takes a good score off the feed (`RUNS.md` §4). A try is decided by the first run the reader was dealt after they took it: more points beats it, the same is level, fewer misses. Every solo game gets this from `soloBeat` in `moments-games.ts`; it brings only its words.

A card of a game for adults (Drunk Deadline) is dealt to, and can be tried by, only a reader who counts as 18 or over (ADR-0050). Its words carry the clock the assignment went in at, which the server takes from its own replay.

Fat Sandwich's words name the cook when one was beaten, which is also read off the server's replay (`SANDWICH.md` §4).

The rest of the head-to-head games (`DUELS.md`) need only their words and their judge: what a player has left is part of every game's rules (`duel.Rules.left`), and the match server hands it over for all of them.

### 5.6 Common Ground: `beat`

Every tenth day two players last together, a betrayal from day 5 on, and the end of a run of ten days or more leave the number of days of the one it is about, for fourteen days or until that player's next one. The card names its owner, never the other one, and says when it was with the computer. A try is decided by the reader's own run: the night they live past the number beats it, and a run that ends first misses. A try stays open fourteen days, because a run is played when there is a minute and not in one go (`GROUND.md` §6).

### 5.6 Not on the List: `beat`

Getting into a house, or as far as its stairs, leaves the score for seven days or until that player does it again. The reader answers by trying the same house (`HOUSE.md`): a try that began after they took it up and gets further beats it, as far is level, and less misses. Nobody scores more than getting in, so getting in always beats it. Left alone for 24 hours it is missed. A real house that has shut its door since is not offered. The card names the house, which its members switched on themselves, and never who had the door.

## 6. Adding a game

1. **Commit first, then offer.** After the game's own transaction: `offerMoment(platform, { tenantId, game, type, ownerId, about, facts, play, expiresAt })` (`apps/api/src/platform/moments.ts`). A game with a score calls `scored` instead, which also decides the player's own open tries.
2. **Words.** One entry in `GAMES` in `packages/core/src/moments`: the plain line, the key and the poster word. A game without an entry is refused.
3. **A judge.** One `MomentGame` in `apps/api/src/platform/moments-games.ts`: whether this reader can play it now, what a well-formed try is, and how it went. What the reader has to find out is read there, never put in `play`.
4. **The card.** `apps/web/src/platform/feed-moment.tsx` draws the owner and the number, and either throws or a key into the game. A game with another kind of play adds its body there, and its address in `momentHref`. The iPhone app draws the same card from what `momentScene` and `momentTold` in `packages/core/src/feed/reel.ts` send it ([FEED.md](FEED.md) §12); throws and a key into a game need nothing in the app.
5. **Its own next step.** A game with a page and a switch is offered by the feed, by "what next" and under other games' results the day it is on, with its tagline ([FEED.md](FEED.md) §7.15). A reader in `READS` in `apps/api/src/platform/turns.ts` lets it say more. A game that is not offered one of these ways says why in `ELSEWHERE`, or `turns.test.ts` fails.
6. **The next game.** `<NextGame after="<id>" />` under its result.
7. **Tests.** A row in each of the four files in §8, and a result in `platform-turns.integration.test.ts`.

A live room game leaves a moment only when its result means something to one player alone, later.

## 7. The catch-up's two cards

- `held`: "4 players went for yours. 1 beat it.", for the owner. Everyone is counted; only players the feed may name are named.
- `tried`: "You beat @ana.", for a try that was open and has been decided since the reader last caught up.

## 8. Tests

`apps/api/src/platform/moments-rules.test.ts` (the facts a game may send, every hook and its line, the order, the turning point and the replay, who holds what), `apps/api/src/__tests__/platform-moments.integration.test.ts` (each game's moment from the play that makes it to the try that ends it, one try each, who is never shown, what is never on a card, the two catch-up cards, the sweep), `apps/api/src/platform/duel-hub.test.ts` and `platform-duels.integration.test.ts` (the same for a head-to-head win), `apps/web/src/platform/feed-moment.test.tsx` (every card as drawn, and what each asks for) and `scripts/e2e-platform.mjs` (a player ends another player's streak in the reel, on a phone and on a desktop, and takes a Squirrels win into a match that decides it).
