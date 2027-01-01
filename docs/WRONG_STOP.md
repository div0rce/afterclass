# Wrong Stop

One bus, and every phone is one job on it. What you need to know is always on somebody else's phone. Everybody wins or nobody does. For 3 to 8 people in a party room ([PARTY.md](PARTY.md)).

A campus can call it by a name of its own (`words.wrongStop` in its record, [MULTI_TENANCY.md](MULTI_TENANCY.md)). Without one it is Wrong Stop.

Code: the rules in `packages/core/src/party/wrongstop.ts` (`party.stops`), the screen in `apps/web/src/platform/wrongstop.tsx`, its sheet `wrongstop.css` (`rs-*`), on the kit all seven pregame games share ([PARTY.md](PARTY.md) §6b). Why it is the way it is: [ADR-0057](adr/0057-seven-pregame-games.md).

It has a switch of its own: `{ "party": { "enabled": true }, "wrongstop": { "enabled": true } }` in `AFTERCLASS_GAMES_FILE`. Off by default.

## 1. A stretch of road

1. Three stops go by. Somebody wants to get off at one of them, by one of two doors.
2. **Near and far** see what is in the road: a closed lane, or a goose. **The wheel** has three lanes and no view. **The horn** clears a goose, if it is pressed in the 3 seconds before the bus gets there.
3. **Who** sees which rider wants off and **where** sees the stop. **The cord** sees who stands by which door, and stops the bus at the next sign. **The doors** see the signs go by, and open the front or the back.
4. The road is 19 seconds long at first and 0.9 shorter each time, down to 11. The doors wait 6 seconds at first, down to 3.5.
5. Then 4.5 seconds, and **everybody has somebody else's job.**

## 2. Losing

The wrong stop, no stop, or the wrong door is a strike. Two crashes are a strike. Three strikes and it is over. The score is the stops you made; 30 is the end of the line.

## 3. Who has what

A small crew has several jobs to a phone (`CREWS`). **No phone ever holds a job and the answer to it,** and each is sent only what its own jobs can see.

## 4. When somebody drops

The jobs are dealt again and the stretch starts over, at no cost ([PARTY.md](PARTY.md) §4).

## 5. Names and places

The stops are kinds of places, not a campus's own, and the riders are things (a tuba, a cone). No real person, route or building is in it.

## 6. Tests

- Every number above, every crew size, that each phone is sent its own jobs alone, and a road that can always be driven: `apps/api/src/platform/wrongstop-rules.test.ts`.
- Through the real routes and database, its switch and what each phone is sent included: `apps/api/src/__tests__/platform-pregame.integration.test.ts`.
- The page: `apps/web/src/platform/pregame.test.tsx`.
- Three browsers driving past a stop: `scripts/e2e-pregame.mjs`, called by `pnpm test:e2e:platform`.
- How each state looks: `scripts/look/pregame.mjs`, in the look check.
