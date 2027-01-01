# Space Bus

Two teams of campus buses shooting at each other in space, in a party room ([PARTY.md](PARTY.md)) of 2 to 8 people. The phones lie in two rows and each is a window on one sky: fly off the edge of yours and you are on the phone beside it.

Code: the rules in `packages/core/src/party/spacebus.ts`, the screen in `apps/web/src/platform/spacebus.tsx`, the painting in `spacebus-scene.ts`, its sheet `spacebus.css` (`spb-*`). Why it is the way it is: [ADR-0052](adr/0052-passback-and-space-bus.md).

It has a switch of its own: `{ "party": { "enabled": true }, "spacebus": { "enabled": true } }` in `AFTERCLASS_GAMES_FILE`. Off by default.

## 1. A flight

1. Four seconds to lay the phones in two rows, then 90 seconds. The front row is one team, the back row the other. An odd count gives the back row a **Computer**, named as one.
2. Drag anywhere to fly; let go to stop. The bus shoots by itself at whoever is ahead of it and near.
3. Three hits knock a bus out. That is a point for the other team, and the bus is back in the middle of its own phone after 5 seconds, safe for 1.5.
4. More points wins. Equal points is a tie.

## 2. The sky

1. A window is 1000 by 1500, two by three, on every phone whatever its shape. The sky is as many windows as there are phones, and its outer edges are walls. A missing corner (an odd count) is a wall too.
2. It moves in steps of 50 ms with whole numbers and 32 headings. A bus goes 30 a step and turns two headings a step; a shot goes 70 for 0.8 seconds.
3. Boxes: the first after 6 seconds, then one every 8, two at most. **Shield** takes two hits, **triple shot** lasts 6 seconds, **tow cable** pulls the nearest enemy for 2.5.
4. The Computer goes for whoever is nearest and shoots less than half as often as a player.

## 3. One sky, many phones

1. **The server's sky is the sky.** The page sends only `steer` with a heading, or `stop`. It cannot say where a bus is, who was hit or what the score is.
2. Between two pictures a page runs the same steps the server does (`space.advance`), so a bus moves at the phone's own frame rate and turns under the thumb at once. The next picture replaces the guess.
3. Turns go one at a time, 150 ms apart at the least, and only the newest waits. Letting go is always sent.
4. Nothing in the sky is secret, so every phone is sent all of it.

## 4. When somebody drops

Their bus becomes a Computer and their window stays in the sky ([PARTY.md](PARTY.md) §4). While the phone is only dark the bus stops where it is.

## 5. The screen

1. Two scores with the clock between, the window, one line. Your team's score is underlined.
2. Buses are seen from above, in one of two team colors, with the route letters of the player's own campus on the roof, from the campus's own record. A campus with no routes gets numbers.
3. When your bus is on another phone, the tab at that edge lights up and the line says whose phone it is on.
4. Planets, stars and bus stops are placed in the whole sky, so what one phone cuts off at its edge the next goes on with.
5. With a keyboard: the arrow keys or WASD fly.
6. With reduced motion nothing twinkles or wobbles. Nothing ever shakes or flashes the screen.

## 6. Tests

- Every number above, the same sky on page and server over a hundred random flights, even teams at every size: `apps/api/src/platform/spacebus-rules.test.ts`.
- Through the real routes with eight phones steering at once: `apps/api/src/__tests__/platform-spacebus.integration.test.ts`.
- The page's own rules (where your bus is, the line of turns, the signs): `apps/web/src/platform/spacebus.test.tsx`.
- Five browsers under one sky: `scripts/e2e-phones.mjs`, called by `pnpm test:e2e:platform`.
- How each state looks: `scripts/look/phones.mjs`, in the look check.
