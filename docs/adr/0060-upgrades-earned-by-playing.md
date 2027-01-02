# ADR-0060: Upgrades Are Earned by Playing, and Ranked Runs Bring None

- **Status:** **Accepted** · **Date:** 2027-01 · **Deciders:** Product owner (the games should give reasons to come back, and Last Bus should work like "learn to fly you keep doing the same thing but upgrading", 2027-01-01) · **Linked docs:** ADR-0015, ADR-0044, ADR-0047, ADR-0048, `docs/RUNS.md` §8, `docs/HOOKS.md`, `docs/NON_GOALS.md`

## 1. Context

Solo runs start from the same place every time, and the owner found them repetitive. Progress that lasts from one run to the next, and changes how the next one plays, gives a reason to go again. No Afterclass game had that before.

It breaks two things unless they are settled first. A score made with upgrades says nothing against one made without. And the server believes a score because it replays the run (ADR-0048), which it can do only if it knows what the player brought.

`NG-UNEQUAL-POWER` is about Quad, where one student's strength is taken from another's canvas. A solo game has no other player in it. The rule that carries over is that nothing bought changes how well anybody plays.

## 2. Decision

1. **Upgrades are earned in the game they are used in.** Never with tickets, money, an ad or an invite, and never at random.
2. **Two kinds of run.** A plain run brings nothing, and everybody on a campus is dealt the same one that day. A kit run brings the player's upgrades and earns more.
3. **Only plain runs are ranked.** Boards, today's five and the feed's "beat this" cards come from them alone.
4. **The server keeps the kit on the run when it deals it**, and replays with that copy.
5. **No balance is stored.** It is what was earned less the price of what is held.
6. **A kit run pays even when it is lost.** The worst run is still a step, and the result names the next upgrade with its real price.
7. **No clock and no decay.** Upgrades do not expire, nothing refills by the hour, and a day away costs nothing.

## 3. Consequences

+ Everybody starts level where it is compared, and one day's run can be talked about because everybody had the same one.
+ A game adds upgrades with a list of prices and two functions.
− A player's best kit run is theirs alone. Nobody else sees it.
− A day's plain run can be learned by playing it again. Everybody can do that, so it is part of the game.

## 4. Alternatives Considered

- **Boards by tier of upgrades:** rejected. It splits one campus's players over several boards, and a player would leave a board by getting better.
- **Taking points off for upgrades:** rejected. No number for it is fair, and nobody could check one.
- **Upgrades for tickets:** rejected. Tickets come with Afterclass+, which makes that bought power.

## 5. Each game's upgrades

### Last Bus

`docs/LAST_BUS.md` §3.

### Eyes Down

`docs/EYES_DOWN.md` §5. Credits buy a harder year that pays more, a quicker camera, friends who block the view, a cough and a steadier face. Today's exam brings the same one cough and one favor for everybody.

### Squirrels

Not upgrades: cards. Two players meet in it, so what playing earns is another choice and never more strength. Eight of the twelve cards are there from the first match. The other four come after 2, 5, 9 and 14 finished matches, won or lost, ranked or against the computer. A deck is always six cards, and every card costs acorns earned inside the match. There are no card levels, and a card once earned stays. The server checks a deck against the matches a player has finished and deals the starter deck in place of one that holds a card not earned yet. Only the rank moves back: each calendar month it keeps half of what it has over its start. `docs/SQUIRRELS.md`.

### Common Ground

None. What is built in a run ends with it, and only the player's best number follows them into the next (ADR-0053 §2a).

## 6. Affected Docs / Contracts

New columns `solo_runs.kind` and `solo_runs.kit`, new table `solo_progress` (migration `20270316090000_solo_progress`, additive). New route `POST /api/v1/runs/:game/gear`; `RunHome`, `RunDeal` and `RunDone` say more. New hooks `fixed.gear` and `fixed.today`. `RUNS.md`, `API.md`, `DATABASE.md`, `HOOKS.md`, `PRIVACY.md` and `/privacy`.

## 7. When to Revisit

- Anybody proposes selling something that touches a run.
- Anything earned in a game with two players that makes one of them stronger than the other.

## Document Control

- **Path:** `docs/adr/0060-upgrades-earned-by-playing.md` · **Acceptance:** ☑ a kit run is on no board and leaves no card ☑ a run is replayed with the kit it was dealt ☑ a run pays once ☑ nothing but a finished run adds to what a player has ☑ tests in `apps/api/src/platform/runs-rules.test.ts` and `apps/api/src/__tests__/platform-gear.integration.test.ts`.
