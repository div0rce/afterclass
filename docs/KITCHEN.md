# Order Up

One dining hall kitchen at closing time, played in a party room ([PARTY.md](PARTY.md)) by 2 to 8 people sitting together. Every phone is a station. Food crosses from phone to phone with a flick, and an order lands on a phone that cannot make it, so the only way through is to shout.

Code: the rules in `packages/core/src/party/kitchen.ts`, the seats and the throw in `packages/core/src/party/table.ts`, the screen in `apps/web/src/platform/kitchen.tsx` with its drawings in `kitchen-art.tsx` and its sheet `kitchen.css` (`kt-*`).

It has a switch of its own: `{ "party": { "enabled": true }, "kitchen": { "enabled": true } }` in `AFTERCLASS_GAMES_FILE`. Both are off by default.

## 1. A night

1. Five rounds of two minutes. Before each, four seconds with your station's name; after each, seven with how many were served and what goes wrong next.
2. Everyone shares one score. A plate is 100 points, 150 when it goes out in the first half of the order's patience.
3. An order nobody serves in time walks out. The third walkout of the night closes the kitchen.
4. Each later round adds one problem and keeps the ones before it: **2** something catches fire (at 0:30), **3** the lights go out for 12 seconds (0:52), **4** two stations trade places (1:14), **5** a whole team walks in, three orders at once (1:32).
5. Orders wait 60, 56, 52, 48 and 45 seconds by round, and come every 17, 15.5, 14, 13 and 12 seconds with four cooks. More cooks get more orders (`gapFor`). None comes in a round's last 15 seconds.

## 2. Stations

| Station | Makes | By hand |
|---|---|---|
| Grill (2 at once) | patty, toast | take it between 3 and 6 seconds |
| Fryer (2) | fries, tenders | take it between 3.5 and 6.5 seconds |
| Board | lettuce, tomato | five taps |
| Freezer (`cold`) | ice cream | three taps |
| Drinks | soda | stop it between 1.2 and 2.6 seconds |
| Window | the plate | put the parts on, ring the bell |

Two cooks are a grill, and a board with the window. Each further cook adds the next of: fryer, drinks, freezer, a second board, a second grill (three cooks split the board from the window). There is only ever one window. An order is only for dishes this kitchen can make, and round one keeps to dishes of two parts.

Raw parts come out of crates, and a crate is never on the phone that can make its part ready. An order never lands on the window.

## 3. The counter and the throw

1. A counter holds five things. A full one catches nothing, and nothing can be taken off a station onto it.
2. A flick sends a thing to the phone past that edge: to either side around the table, and straight across when the table is even ([PARTY.md](PARTY.md) §6a). It slides in within a third of a second.
3. **A thing is on exactly one phone at any moment.** Thrown at a full or a sleeping phone it comes back to the one who threw it.
4. Left too long on the grill, the fryer or under the tap it is ruined, and only the bin takes it.
5. A fire ruins what is on that station and stops it. Ten taps put it out, in no less than a second.

## 4. When somebody drops

A phone that locks is drawn asleep and has 20 seconds to come back to its own station ([PARTY.md](PARTY.md) §4). After that the line closes up: the stations the smaller kitchen needs are on the phones that are left, and what lay on the lost phone goes to the nearest counter with room. Below two cooks the night ends.

## 5. Who decides

The server does, all of it. The page sends one of `grab`, `put`, `take`, `throw`, `plate`, `unplate`, `ring`, `bin`, `douse`, and each is checked against the server's own clock: food taken too early, chopped faster than a hand can, or thrown from a phone it is not on is refused (409 `bad_move`) and changes nothing. A phone is never sent an order that landed on another.

## 6. The screen

1. Top to bottom: score, walkouts and clock; the orders on this phone; the station, with who is past each edge; the counter; the crates and the bin, nearest the thumb. One thumb, upright, from 320 px wide.
2. No rules page. In round one a single short line sits on the edge of the thing to touch; after that a line shows only when something is wrong (`hintFor`).
3. Raw, ready and ruined food differ in shape, not only in color. Right and too late are marked on the gauge by place.
4. A tap does the next thing (start it, plate it) or picks it up; then a tap on an edge or the bin sends it. That is the whole game without a flick.
5. With a keyboard: Tab to a thing, Enter does the next thing, the arrow keys throw, Delete bins.
6. In the dark there is one light, where the thumb or the focus is.
7. Sound and buzz follow the one switch (`feed-juice.ts`), which is also in the room's menu. With reduced motion nothing slides, flickers or turns.
8. Somebody who came in late sees the score, the clock and the last plate that went out, and is told they are in the next one.
9. The lobby afterward shows the score and the orders that walked out. It leads to another game and to nothing for sale.

## 7. Tests

- Every number above, the refusals, one seed giving one night, and computer crews of 2 to 8 who can get through: `apps/api/src/platform/kitchen-rules.test.ts`. A thing on exactly one phone, a drop-out included: there and in `party-table.test.ts`.
- Through the real routes, Postgres and live streams, one client per cook: `apps/api/src/__tests__/platform-kitchen.integration.test.ts`.
- The page's own rules (a flick's aim, the counter's places, the lines and their length, the drawings): `apps/web/src/platform/kitchen.test.tsx`.
- In real browsers, one per player and one watching: `scripts/e2e-party.mjs`, called by `pnpm test:e2e:platform`. It cooks an order by hand, puts a phone to sleep, strikes each problem, and holds every screen to 320, 390 and 1280 px.
- How each screen looks beside `main`: `scripts/look/party.mjs`, in the look check.
