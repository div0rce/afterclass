# Squirrels

You have a tray of fries on the College Ave lawn and squirrels keep coming for it. Tap one before it gets there and it drops an acorn. Spend acorns to send squirrels at the other player. The first empty tray loses.

It is the first head-to-head game. Finding a match, ratings, the computer and storage are in `DUELS.md`; this doc is the game itself.

Code:
- `packages/core/src/squirrels/index.ts`: the rules and every number here. Pure.
- `apps/web/src/platform/squirrels.tsx`, `squirrels.css`: the page.
- `apps/web/src/platform/squirrels-scene.ts`: the lawn, in three.js.

## 1. A match

Each tray holds 20 fries. A match runs 90 seconds. If both trays still have fries, the fuller one wins; if they are level, play goes on until one is ahead, and at 120 seconds it is a draw.

Squirrels come on their own the whole match, the same squirrel from the same side on both lawns, up to 350 ms apart. They come every 1.5 seconds at the start and every 0.56 by the end, and run about a quarter faster by then. Sprinters join them from 22 seconds, fat ones from 55.

## 2. The squirrels

| Squirrel | Taps | Fries it takes | Acorns it drops | What it does |
| --- | --- | --- | --- | --- |
| Gray | 1 | 1 | 1 | Comes on its own. Cannot be sent |
| Sprinter | 1 | 1 | 2 | Crosses the lawn in a second |
| Chonk | 5 | 4 | 3 | Slow and fat |
| Hoodie | none | 0 | 0 | A student in the campus's color. Walks over, takes nothing, leaves. Tapping it costs you 2 fries |
| Baby | 1 | 1 | 1 | Only comes as a gang of four |
| Mustard | 2 | 1 | 2 | If it gets there it squirts mustard over the screen for 5 seconds |
| Digger | 1 | 2 | 2 | Comes up out of a hole beside the tray |

## 3. Sending

A player brings four of the six they can send. The first four in the table are the ones a new player starts with.

| Send | Acorns |
| --- | --- |
| Sprinter | 6 |
| Chonk | 18 |
| Hoodie | 6 |
| Gang | 16 |
| Mustard | 9 |
| Digger | 8 |

A sent squirrel takes 1.8 seconds to cross the walk, in sight of both players. Sends are at least 300 ms apart.

## 4. Acorns

- One comes by itself every 3 seconds. Every third send raises that by one, up to 4, for the rest of the match: sending early pays later.
- From 60 seconds what comes by itself doubles.
- Every fifth squirrel tapped in a row without losing a fry pays extra: 1 acorn, then 2, then 3 from there on.

## 5. The page

The lobby is the lawn, the six sends with their prices, and Play. A tap on a send says what it does in a few words. The deck is kept in the browser (`ac.squirrels.deck`) and goes to the server only with a request to play.

A match is the lawn and one row of four keys. It is in play from the moment one is looked for ([FRONTEND.md](FRONTEND.md) §9h): while looking, Back presses Cancel; in the match the way out is "Give up", which asks first and says "This match counts as a loss." (in practice, "Practice. It counts nowhere."). In a player's first seconds one line says "Tap squirrels before they reach your fries", until the first tap, and then "Spend acorns to send one", until the first send. The first time a player opens the lobby, three picture cards say what the game is; after that they are behind the "?" on the lawn ([FRONTEND.md](FRONTEND.md) §9b-3).

Keys, for a desktop: Space taps the squirrel nearest the tray, 1 to 4 send.

With reduced motion on, the lobby's lawn is one held moment, the camera does not drift and nothing shakes. In a match the squirrels still run, because that is the game.

## 6. What the computer does with it

Each value is at the lowest level, then the highest. It notices a squirrel after 900 to 240 ms, taps every 520 to 250 ms, never goes for 14 to 1.5 percent of squirrels, and taps 45 to 3 percent of hoodies. It saves for one send at a time, from a deck drawn for that match. How its level is set is in `DUELS.md` §4.

## 7. The lawn

Everything is built in code from plain shapes: no model files, no textures, no photographs. Flat color in three bands, an ink outline, one hard shadow. The place is College Avenue as a student would sketch it; the banners and the hoodie take the campus's own color.

The scene draws a match's state and decides nothing.
