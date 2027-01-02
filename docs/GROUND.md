# Common Ground

You promise first. You find out what you can do second.

Two students share one camp in the woods. Every day each gathers for twenty seconds, is asked for something, answers, and only then sees the two things they can actually do tonight. How many days can you last?

The reasons behind the rules are in [ADR-0053](adr/0053-common-ground.md). The game is off until an operator turns it on (`ground` in the games file).

Code:
- `packages/core/src/ground/index.ts`: the rules, every number here, and what a page is sent (`viewOf`). Pure.
- `packages/core/src/ground/clearing.ts`: the twenty seconds in the clearing. Pure, whole numbers only.
- `packages/db/src/platform/ground.ts`, `apps/api/src/platform/ground.ts`: matching, one act at a time, the sweep.
- `apps/web/src/platform/ground.tsx`, `ground-scene.ts`, `ground-words.ts`, `ground.css`: the page.

## 1. A day

A day is a turn of about a minute. It is never a date: nothing moves until both players have taken theirs, however long that is, and missing a real day costs nothing.

1. **Morning.** What the other one said and what they did, and what the night cost.
2. **Gather.** Twenty seconds in the clearing (§3).
3. **They ask.** "I need 6 wood." Okay, No, or Say nothing. It locks, and they are told at once.
4. **You find out.** Two options, drawn by the server the moment the answer locks (§4). Pick one.
5. **You ask.** Wood or food, 1 to 12.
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
| One evening alone | brings back about 80% of what the night costs |

Costs and storms go by each player's own day, so two people who met midway can have different nights.

## 3. The clearing

The whole clearing is on the screen. Drag anywhere to walk, or use the arrow keys or WASD. Walking over a pile picks it up; the more you hold, the slower you walk, down to 40% of full speed. Coming back to the fire puts everything down, safe. At twenty seconds it is dark, and whoever is not at the fire drops half of what they hold.

The page plays the evening with the same rules the server has and sends the walk, never the haul: when it turned, and when it ended. The server walks it again from its own layout. A walk that could not have been finished yet is refused, and one that arrives more than 15 seconds after dark has to be walked again in the same clearing.

## 4. The options

From two of three kinds, drawn from what is possible tonight. From day 5 together the fourth can take the place of one:

| | Option | What it does |
| --- | --- | --- |
| Trust | Send | what they asked for, part of it, or the other good, out of your own store |
| Dependence | Sleep at their fire | burns their wood, not yours |
| | Rest | 2 health |
| | Look for more wood | tomorrow's clearing is nearly all wood |
| Common ground | Build a hut | 5 wood; each of up to three takes 1 wood off both nights, and stays when somebody leaves |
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

Partners see a username and a character and nothing else. Nobody can type anything. Block and Report are on the partner's card; people who have blocked each other never meet, and a block mid-run parts them.

The campus hears about a pair at every tenth day they last, about a betrayal from day 5 on, and about a run of ten days or more that ended. The card names its owner and never the other one ([MOMENTS.md](MOMENTS.md) §5.6).

## 7. What is kept

- `ground_lives`: one row for each player: whether they are looking, which camp they are in, how the last run ended, and the best number of days.
- `ground_camps`: a camp, with its state.
- `ground_days`: one finished day of a camp: what each asked, answered, was offered and picked.

A run is kept while it goes on and for 30 days after; then the hourly sweep deletes it. The best number stays. Deleting an account deletes its row and empties its seat in every camp.

## 8. The page

The lobby is a camp at night and one key. Playing takes the whole screen, with one way out at the top left. On the evening that counts it is a round in play ([FRONTEND.md](FRONTEND.md) §9h): the chevron is named "Stop", asks first and says "Tonight's walk starts over."

Everything is drawn on one canvas of square cells, the same cells the characters are made of, always a whole number of device pixels wide. The dark is a layer over the picture with a hole in it round each fire. The camp keeps its place while the plate under it changes from step to step.

No rules are read before playing. One short line stands beside the thing to touch the first time it matters. Daylight is a bar that drains, and it is never red. With reduced motion, or quiet mode, the fires, the rain and the people hold still; the player still walks, because that is the game. Losing leads to a new run and never to a shop.

On a phone held sideways the plate stands at the right and the wood has the rest.

## 9. Changing it

Every number is a constant at the top of `ground/index.ts` or `clearing.ts`; the page and the API read the same ones. Whether a day should be a real day is open: a turn is a day because nothing in the rules reads a clock to move a camp on. A rule that ties days to dates would go in `nightfall` and nowhere else.

## 10. Tests

- `apps/api/src/platform/ground-rules.test.ts`: every number above, a hundred random evenings that come out the same on both sides, nothing hidden behind a tree, refused walks, and that a view carries no options before the answer and nothing of the other seat's.
- `apps/api/src/__tests__/platform-ground.integration.test.ts`: two players against a real database: the same wood asked for many times at once and spent once, matching, blocks, betrayal, a partner who stops, deletion, the sweep.
- `apps/web/src/platform/ground.test.tsx`: each state of the page, and every sentence it can put together.
- `scripts/e2e-ground.mjs`: a day played in two browsers, one by thumb and one by keyboard alone, a loss and a new run, every state checked for fit on small phones and a desk.
- `scripts/look/`: the states compared with `main` on every pull request.
