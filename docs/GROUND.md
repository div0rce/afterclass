# Common Ground

You promise first. You find out what you can do second.

Two students share one camp in the woods. Every day each gathers for twenty seconds, is asked for something, answers, and only then sees the two things they can actually do tonight. How many days can you last?

The reasons behind the rules are in [ADR-0053](adr/0053-common-ground.md). The game is off until an operator turns it on (`ground` in the games file).

Code:
- `packages/core/src/ground/index.ts`: the rules, every number here, and what a page is sent (`viewOf`). Pure.
- `packages/core/src/ground/days.ts`: what makes one day unlike the last: skies, visitors, wolves, what gets built, a player's word. Pure.
- `packages/core/src/ground/clearing.ts`: the twenty seconds in the clearing, in four places. Pure, whole numbers only.
- `packages/db/src/platform/ground.ts`, `apps/api/src/platform/ground.ts`: matching, one act at a time, the sweep.
- `apps/web/src/platform/ground.tsx`, `ground-scene.ts`, `ground-words.ts`, `ground.css`: the page.

## 1. A day

A day is a turn of about a minute. It is never a date: nothing moves until both players have taken theirs, however long that is, and missing a real day costs nothing.

1. **Morning.** What the other one said and what they did, and what the night cost.
2. **Gather.** Pick a place, then twenty seconds in it (§3). Whoever is at the fire can be dealt with any time before the last step.
3. **They ask.** "I need 6 wood." Okay, No, or Say nothing. It locks, and they are told at once.
4. **You find out.** Two options, drawn by the server the moment the answer locks (§4). Pick one.
5. **You ask.** Wood or food, 1 to 12. The evening before the wolves there is one thing to ask for, and it is asked for you.
6. **Night.** It falls once both are done. Live through it and the day counts.

What is asked at the end of one day is answered on the next. On the first day the asks are fixed: 3 wood one way, 2 food the other.

## 2. The numbers

| | |
| --- | --- |
| Start | 6 wood, 6 food, 10 health |
| A night | 3 wood and 2 food each; 1 more wood after every ten days |
| A storm | every 7th day, double; the page says so the day before |
| Running short | 3 health for wood, 3 for food |
| A night with enough | 1 health back |
| A kept promise | 1 health to both |
| Silence | no promise, so nothing to keep and no health |
| One evening alone | brings back about 80% of what the night costs, and 4% less after every ten days |

Costs and storms go by each player's own day, so two people who met midway can have different nights.

## 2a. No two days alike

A long run used to be one day over and over. Four things change it, and a plain day still comes up often enough that they stay news.

**Places.** Each is the same thumb and another problem.

| Place | Opens on your day | What it asks |
| --- | --- | --- |
| The woods | 1 | nothing |
| The river | 3 | it pushes you along and slows you by 35%; the fish in it swim |
| The bear's den | 5 | the most to take. Taking what lies near the bear wakes it; if it reaches you it keeps what you hold. It never comes to the fire |
| The deep woods | 10 | dark from the first step |

Two are offered each day, with what there is most of in each. A new place is always one of them on the day it opens. Day 20 opens the watchtower.

**The day itself.** At most one thing out of the ordinary at a time:

| | How often | |
| --- | --- | --- |
| Wolves | every 4th night together | One has to keep watch, or they take 4 from each of you (2 with a dog). Alone costs 2 health, or none from a tower. Both watching gives 1 each |
| A storm | every 7th day of a run | the night costs double |
| Fog, wind, a cold snap, plenty | half of the plain days from day 2, never the same twice running | fog hides what lies there and there is a fifth more; wind pushes; a cold snap takes 2 more wood each; plenty is half as much again |
| A trader, or a stray dog | three in ten of the plain days | one swap each, always worth more than it costs, and never with what one of the evening's two choices needs once they are drawn; or 2 food for the dog, which then stays |

**What you build stays.** Huts, and from the day given: a sled (4 wood, day 3; a full load slows you 30%, not 60%), a lit path (4, day 5; 4 more seconds of light), a smokehouse (6, day 10; 1 less food a night) and a watchtower (8, day 20). They belong to the camp, and go with whoever stays when the other one leaves.

**Your word.** Every okay hangs over your fire as a lantern: lit when kept, half lit when kept in part, dark when broken, small and green when made good later. Both of you see the last twelve, five of them drawn. An okay you did not keep is owed. Paying it back can come up as an option, heals you both, and turns the lantern green. After three kept in a row, keeping the next heals one more.

The woods thin by 4% for every ten days, down to 40%, so a run gets harder and ends. Two who keep their word last some seventy days; two who do not, nine (simulated, half of them longer and half shorter).

**Coming back.** In the next minute there is the next place to pick and the lanterns over the other fire. Tomorrow there is the bell: one line when the other one took their turn and the night fell, sent only to somebody who had gone, never two unread, no push and no email ([HOOKS.md](HOOKS.md), `fixed.camp`). Over a month there is the next place, the tower and your own best, one of them named under the day. Missing a day costs nothing.

## 3. The clearing

The whole clearing is on the screen. Drag anywhere to walk, or use the arrow keys or WASD. Walking over a pile picks it up; the more you hold, the slower you walk, down to 40% of full speed (70% with a sled). Coming back to the fire puts everything down, safe. At twenty seconds it is dark, and whoever is not at the fire drops half of what they hold.

The page plays the evening with the same rules the server has and sends the walk, never the haul: when it turned, and when it ended. The server walks it again from its own layout. A walk that could not have been finished yet is refused, and one that arrives more than 15 seconds after dark has to be walked again in the same clearing.

## 4. The options

From two of three kinds, drawn from what is possible tonight. From day 5 together the fourth can take the place of one:

| | Option | What it does |
| --- | --- | --- |
| Trust | Send | what they asked for, part of it, or the other good, out of your own store |
| | Pay back | what you still owe from a promise you did not keep |
| | Keep watch | on the wolves' night, four times in five |
| Dependence | Sleep at their fire | burns their wood, not yours |
| | Rest | 2 health |
| | Look for more wood | tomorrow's clearing is nearly all wood |
| Common ground | Build a hut | 5 wood; each of up to three takes 1 wood off both nights, and stays when somebody leaves |
| | Build something | the sled, the path, the smokehouse, the tower (§2a) |
| | Share one fire | 85% of two fires, half from each |
| Betrayal | Take everything and go | from day 5 together, about once in five days |

The thing that was promised may not be there. That is the game.

**Nothing here reaches the phone early.** Until the answer is locked the options do not exist: they are rolled when it locks, with the server's own randomness, and the page is sent `null` before that. Wood is taken out of a store once, in the same database transaction that records the pick, so asking twice, or from two phones, spends it once.

## 5. Leaving

Whoever takes everything keeps their day count and up to 12 of what they can carry, and looks for somebody new. Huts stay with the one who was left, who plays on with what remains. A camp made later starts at each player's own day.

**A partner who stops.** Nothing happens to either camp. After a day without a turn the other may move on, and that is not a betrayal. The computer sits down in the empty seat, so a player who comes back still has a run to finish.

**The end.** When a run or a camp ends both players are shown every day of it: what the other one said, both options they had, and the one they picked. "Said okay to 6 wood. Never had it."

## 6. Who you meet

The next player looking on your campus. After eight seconds, the computer, which the page calls the computer everywhere. While you wait there is a fire and a clearing to walk around, so a player is moving within five seconds of Play.

Partners see a username, a character and how the last promises made in this camp turned out, and nothing else. Nobody can type anything. Block and Report are on the partner's card; people who have blocked each other never meet, and a block mid-run parts them.

The campus hears about a pair at every tenth day they last, about a betrayal from day 5 on, and about a run of ten days or more that ended. The card names its owner and never the other one ([MOMENTS.md](MOMENTS.md) §5.6).

## 7. What is kept

- `ground_lives`: one row for each player: whether they are looking, which camp they are in, how the last run ended, and the best number of days.
- `ground_camps`: a camp, with its state.
- `ground_days`: one finished day of a camp: what each asked, answered, was offered and picked.

A run is kept while it goes on and for 30 days after; then the hourly sweep deletes it. The best number stays. Deleting an account deletes its row and empties its seat in every camp.

## 8. The page

The lobby is a camp at night and one key. Playing takes the whole screen, with one way out at the top left. An evening that counts is not left by one touch: the way out asks first and says what it costs, and so does the browser's back ([FRONTEND.md](FRONTEND.md) §9h). While a partner is looked for the way out is Cancel. A camp waits for as long as it takes, so leaving one costs nothing and asks nothing.

Everything is drawn on one canvas of square cells, the same cells the characters are made of, always a whole number of device pixels wide. The dark is a layer over the picture with a hole in it round each fire. The camp keeps its place while the plate under it changes from step to step.

No rules are read before playing: the first game is a practice day (§8a). After it, one short line stands beside the thing to touch the first time it matters. Daylight is a bar that drains, and it is never red. With reduced motion, or quiet mode, the fires, the rain and the people hold still; the player still walks, because that is the game. Losing leads to a new run and never to a shop.

On a phone held sideways the plate stands at the right and the wood has the rest.

## 8a. The practice day

The first press of Play, for somebody with no run going, plays one day beside the computer before the real one. The "?" on the lobby's picture plays it again. It is the shared first play ([FRONTEND.md](FRONTEND.md) §9b-4) with Common Ground's own day under it (`ground-practice.ts`), and its lines are in `ground-lesson.ts`:

1. Walk to the nearest wood.
2. Carry it back, which ends the evening.
3. Answer the computer, which needs 3 wood, before the options show.
4. Keep the word or break it.
5. Ask for something.
6. Wake to what the computer did: it kept its word, and the lanterns show it.

- The rules are `ground/index.ts` and `clearing.ts`, run on the page. Only what the dice would decide is fixed: one clearing, one ask, and "send what they asked for" always among the two options.
- It cannot be lost. Daylight stops at 60% gone, and every other step waits for the player.
- Nothing of it is sent to the server and nothing of it is kept, except that this browser has seen it.
- Skip is on every step. Its last key, Play, looks for a real partner.

## 9. Changing it

Every number is a constant in `ground/index.ts`, `days.ts` or `clearing.ts`; the page and the API read the same ones. Whether a day should be a real day is open: a turn is a day because nothing in the rules reads a clock to move a camp on. A rule that ties days to dates would go in `nightfall` and nowhere else.

## 10. Tests

- `apps/api/src/platform/ground-rules.test.ts`: every number above, a hundred random evenings in every place that come out the same on both sides, whole runs played by the computer so a change to a number that makes them endless or hopeless fails, nothing hidden behind a tree, refused walks, and that a view carries no options before the answer and nothing of the other seat's.
- `apps/api/src/__tests__/platform-ground.integration.test.ts`: two players against a real database: the same wood asked for many times at once and spent once, matching, blocks, betrayal, one swap for many taps, the place held once set out for, the wolves' night, the bell line (once, and only to somebody away), a partner who stops, deletion, the sweep.
- `apps/web/src/platform/ground.test.tsx`: each state of the page, and every sentence it can put together.
- `apps/web/src/platform/ground-practice.test.ts`: the practice day goes the same way every time, is lived through whatever is answered, picked and asked for, and never gets dark on somebody who stands still. `first-play.test.ts` plays its lesson as somebody who does what each line says.
- `scripts/e2e-ground.mjs`: the practice day from the first Play to a real game, with nothing sent on the way, and out of it by Skip and by the browser's back; a day played in two browsers, one by thumb and one by keyboard alone, the morning a place opens and the wolves are due, a loss and a new run, every state checked for fit on small phones and a desk.
- `scripts/in-play/ground.mjs`: the evening, the looking and the practice day, each tried by every way out (`scripts/e2e-in-play.mjs`).
- `scripts/look/ground.mjs`: every state above, an evening in each place and the practice day's first step, compared with `main` on every pull request.
