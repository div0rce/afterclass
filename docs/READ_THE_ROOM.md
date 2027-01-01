# Read the Room

One person puts themselves somewhere between two ends, "Returns the cart" and "Leaves it in a parking spot". Everyone else guesses where, and every guess drops on the line at once. For 3 to 12 people in a party room ([PARTY.md](PARTY.md)).

Code: the rules in `packages/core/src/party/readroom.ts` (`party.read`), the screen in `apps/web/src/platform/readroom.tsx`, its sheet `readroom.css` (`rr-*`), on the kit all seven pregame games share ([PARTY.md](PARTY.md) §6b). Why it is the way it is: [ADR-0057](adr/0057-seven-pregame-games.md).

It has a switch of its own: `{ "party": { "enabled": true }, "readroom": { "enabled": true } }` in `AFTERCLASS_GAMES_FILE`. Off by default.

## 1. A turn

1. Everybody is on the spot once, in an order of the seed's.
2. The one on the spot has 25 seconds to drag themselves to a place on the line. They can turn a line down twice. Somebody who never places themselves is passed over.
3. Everybody else has 15 seconds to guess. A guess locks as it is let go.
4. All guesses drop at once, for 7 seconds. The closest gets 3 points, and a guess within 12 of 100 gets 1. Two who are equally close both get 3.

## 2. What a phone is sent

Who has guessed is shown as it happens. **Where they guessed, and where the person on the spot put themselves, are sent to nobody else until every guess is in.**

## 3. The end

The table, and the two people who read each other best and worst: two who each guessed the other, by how far off they were on average.

## 4. The lines

48 of them, in `party.read.LINES`. About habits. Never bodies, sex, money, drinking or anything a person could be picked on for. Nobody can type one (NG-CHAT).

## 5. When somebody drops

Their turn is skipped, and their guesses go with them ([PARTY.md](PARTY.md) §4).

## 6. Tests

- Every number above, the points, and that no view holds a place early: `apps/api/src/platform/readroom-rules.test.ts`.
- Through the real routes and database, its switch and what each phone is sent included: `apps/api/src/__tests__/platform-pregame.integration.test.ts`.
- The page: `apps/web/src/platform/pregame.test.tsx`.
- Three browsers placing and guessing with a thumb: `scripts/e2e-pregame.mjs`, called by `pnpm test:e2e:platform`.
- How each state looks: `scripts/look/pregame.mjs`, in the look check.
