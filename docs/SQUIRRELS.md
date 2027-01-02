# Squirrels

You have a tray of fries on the College Ave lawn and squirrels keep coming for it. Tap one before it gets there and it drops an acorn. Every acorn is a choice: bury it and earn faster, put a guard on your own lawn, or send squirrels at the other player. The first empty tray loses.

It is the first head-to-head game. Finding a match, ratings, seasons, rematches, the computer and storage are in `DUELS.md`; this doc is the game itself.

Code:
- `packages/core/src/squirrels/index.ts`: the rules and every number here. Pure.
- `apps/web/src/platform/squirrels.tsx`, `squirrels.css`: the page.
- `apps/web/src/platform/squirrels-lesson.ts`: the practice round that teaches it (§9).
- `apps/web/src/platform/squirrels-scene.ts`: the lawn, in three.js.

## 1. A match

Each tray holds 20 fries. A match runs 90 seconds. If both trays still have fries, the fuller one wins; if they are level, play goes on until one is ahead, and at 120 seconds it is a draw.

Squirrels come on their own the whole match, the same squirrel from the same side on both lawns, up to 350 ms apart. They come every 1.5 seconds at the start and quicker all the way, and run faster too. Sprinters join them from 22 seconds, fat ones from 55.

**The rush** is from 60 seconds: squirrels come closer together and run faster, a tapped one drops double, and so does everything a sent one brings home.

## 2. The cards

A player brings six cards of the twelve. Four are in hand and the next one is shown. A played card goes to the back of the six and the next comes up in its place, so a strong card cannot be played again at once. Plays are at least 300 ms apart.

### Sent at the other lawn

A sent squirrel takes 1.8 seconds to cross the walk, in sight of both players. What it takes pays whoever sent it: 2 acorns a fry, and 6 for a stash dug up.

| Card | Acorns | Taps | Fries it takes | What it does |
| --- | --- | --- | --- | --- |
| Sprinter | 4 | 1 | 1 | Crosses the lawn in a second |
| Chonk | 22 | 5 | 4 | Slow and fat |
| Hoodie | 6 | none | 0 | A student in the campus's color. Walks over, takes nothing, leaves. Tapping it costs 2 fries |
| Gang | 15 | 1 each | 1 each | Four babies |
| Mustard | 9 | 2 | 1 | If it gets there it squirts mustard over the screen for 5 seconds |
| Digger | 6 | 1 | 2 | Comes up out of a hole beside the tray. Goes for a buried stash first, and then leaves the fries |
| Balloon | 6 | 1 | 2 | Slow, and over every guard's head |
| Trench coat | 12 | 1 | 3 | Tap it and three babies fall out where it stood. A guard does the same |
| Goose | 12 | 3 | 1 | Left standing at the edge for 1.3 seconds, it honks and the nearest guard runs off |

The gray squirrel (1 tap, 1 fry) only comes on its own.

### Put on your own lawn

A guard goes on one of five places, one to a place.

| Card | Acorns | Stays | What it does |
| --- | --- | --- | --- |
| Beagle | 12 | 20 s | Chases off one squirrel at a time, then rests 1.6 seconds. Takes one tap's worth off a tougher one |
| Sprinkler | 7 | 25 s | Every squirrel it wets stops for 1.5 seconds to shake dry, once |
| Bagel | 8 | 40 s | Squirrels that pass eat it in place of the fries: four bites |

A squirrel a guard deals with drops no acorns. Guards leave hoodies, balloons and geese alone.

### What is unlocked when

Eight cards are there from the first match. Sprinkler comes after 2 finished matches, Balloon after 5, Trench coat after 9 and Goose after 14, won or lost, against anyone. Cards are never bought, drawn by chance or leveled (ADR-0060). The server checks a deck against the player's own count; one it refuses becomes the starter deck. The computer plays only cards its player has.

## 3. Burying

A stash costs 12 acorns, then 18, then 24. Each pays one more acorn every 3 seconds for the rest of the match, unless a digger gets it.

One acorn comes in by itself every 3 seconds. Every second send raises that by one, up to 3, so attacking pays as well. Every fifth squirrel tapped in a row without losing a fry pays extra: 1 acorn, then 2, then 3 from there on.

**No one plan wins.** `squirrels-rules.test.ts` plays a side that buries everything first against one that attacks at once, a hundred matches, and fails when either wins more than 65 of them.

## 4. Today's twist

One rule is different each day, the same for both players and the whole campus, in a fixed turn of seven:

| Twist | What changes |
| --- | --- |
| Head start | Both start with 15 acorns, not 5 |
| Big litter | A gang is six |
| Chonk day | Chonks come on their own from 8 seconds |
| Dog days | Guards stay twice as long |
| Soft ground | Burying costs half |
| Hot hands | Every third tap in a row pays extra, not every fifth |
| Early rush | The rush starts at 45 seconds |

The match's seed carries it, so a stored match replays the same later. A player's first match has none, and neither has one against a player in their first.

## 5. The page

The lobby is the lawn, the twelve cards, who to play (Ranked, Casual, Computer) and Play. A tap on a card says what it does in a few words; a card not yet unlocked is a silhouette and says how many more matches it takes. The six cards, who was asked for and the mute are kept in the browser (`ac.squirrels.deck`, `ac.squirrels.against`, `ac.squirrels.mute`).

A match is the lawn and one row of five keys: the hand, and Bury. A send goes at once. A guard is picked up by a tap and put down by a tap on a gold ring, or dragged there. One line says what to do next until it has been done once.

A player can say four things, by a key: "Nom nom nom.", "Skill issue.", "Wow." and "Good game.", 3 seconds apart. There is no typing (`NON_GOALS.md`, NG-CHAT), and the other side can be muted.

A match is in play from the moment one is looked for ([FRONTEND.md](FRONTEND.md) §9h), so it is not left by accident: the bars are away, and while one is looked for, Back presses Cancel. In the match the way out is "Give up", which asks first and says what it costs: "This match counts as a loss.", "You lose this one. Your rank stays." (casual) or "Practice. It counts nowhere."

The result says who won and by how many fries, then one thing to go for: the card just unlocked, or the nearest card, or the points to the next lobby. "Rematch" goes again with the same player (`DUELS.md` §3b).

Keys, for a desktop: 1 to 4 play a card, 5 buries, the arrows pick a squirrel and Space taps it. With a guard in hand the arrows pick its place, Space puts it down and Escape takes it back.

With reduced motion on, the lobby's lawn is one held moment, the camera does not drift and nothing shakes. In a match the squirrels still run, because that is the game.

## 6. What the computer does with it

Its level is set as in `DUELS.md` §4. At a higher level it notices sooner, taps quicker, misses fewer squirrels and taps fewer hoodies. It buries, guards and sends by what the match needs, from six cards drawn for that match, always one guard among them.

## 7. The lawn

Everything is built in code from plain shapes: no model files, no textures, no photographs. Flat color in three bands, an ink outline, one hard shadow. The place is College Avenue as a student would sketch it; the banners and the hoodie take the campus's own color.

The scene draws a match's state and decides nothing.

## 8. Why come back

| When | What | Hook (`HOOKS.md`) |
| --- | --- | --- |
| The next minute | Rematch, best of three; one thing to go for on the result | `fixed.rematch` |
| This week | Four cards to unlock | `fixed.cards` |
| Tomorrow | Another twist | `fixed.twist` |
| This month | The rank, which starts again, and a badge for Junior, Senior and Super Senior (`ACHIEVEMENTS.md`) | `fixed.season` |

None of it is sold, and nothing earned is taken away but the month's rank.

## 9. The first play

The first time anyone opens the game it starts on a practice round, labelled as practice against the computer. It teaches six things, each when it is needed: tap a squirrel, send one, watch it eat, leave the student alone, put a beagle down, bury. The clock stands still until the player has done the thing, so it cannot be lost. It takes about twenty seconds, counts nowhere and ends on a key that starts a real match. It can be skipped, and played again from the "?" key.

It runs on the game's own rules. Every squirrel in it is in the script, and it takes only the moves it has come to, so no acorn goes on something else with the clock held. `squirrels-lesson.test.ts` plays it through, slowly, wrongly and not at all.

## 10. What holds it

- `apps/api/src/platform/squirrels-rules.test.ts`: every card, guard, twist and unlock, that a log replays to the same match, and that neither burying first nor attacking first wins by itself.
- `apps/api/src/platform/duel-hub.test.ts` and `platform-duels.integration.test.ts`: casual and ranked, going again, seasons and badges, on the server.
- `apps/web/src/platform/squirrels-lesson.test.ts`: the first play.
- `scripts/e2e-squirrels.mjs`, walked by `scripts/e2e-platform.mjs`: the first play through to a real match, a match by keyboard with a guard and a stash, a rematch, a match for a rank and one for none, and two students meeting.
- The look check: the lobby, the first play and a result.
