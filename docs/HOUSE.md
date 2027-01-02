# Not on the List

There is a party and you are not on the list. Pick a house and get from the street to the basement without being caught. At each of five spots the house watches one of three ways by, and you take one.

Off until an operator enables it in the games file (`{ "list": { "enabled": true } }`): the page says so and every route answers 404. Who a house is, and how a real one gets its door, is `CLUBS.md`. The choices behind this game are in [ADR-0056](adr/0056-houses-clubs-and-the-hall-race.md).

Code:
- `packages/core/src/house/index.ts`: the rules, every number and word here, and what each side may be sent. Pure.
- `apps/api/src/platform/house.ts`: the clock, the door and the routes.
- `packages/db/src/platform/houses.ts`: storage.
- `apps/web/src/platform/house.tsx`, `house-play.ts`, `house-art.tsx`, `house.css`: the page.

## 1. A try

| Spot | The three ways | Talks you past the house here |
| --- | --- | --- |
| Street | Just walk up · Carry a pizza · Carry a speaker | |
| Yard | Side gate · Over the fence (not with your hands full) · Through the hedge | |
| Door | Front door · Kitchen door · "I'm with him" | the speaker |
| Stairs | Down the middle · Hug the rail · Back stairs | the pizza |
| Basement | Into the crowd · Along the wall · Behind the booth | the friend from the door |

Watched the way you took: caught, and the try is over. What you picked up earlier talks you past once, at its own spot, and is then gone. A pizza or a speaker fills your hands, so the fence is shut to you.

100 points a spot and 500 more for getting in, so 1,000 at most. Your tries at a house count up until you get in, then start again from one.

## 2. Who knows what

At each spot, in this order:

1. The house picks the way it watches.
2. You are shown a way it may be watching, and take one.
3. The house is told a way you may have taken. It may move its guard there, once in the whole visit.
4. Both sides see all of it.

A hint is true two times out of three. When it is not, it points at another way that is open. The house gets one as shaky as yours.

The house is never sent the pick. `houseView` has no field for it, `walkerView` has none for where the house is watching, and the seed is in neither. The server alone decides: a page sends one tap, for one spot, and is told what happened. A tap for a spot that has passed, a second tap and a way that is shut are refused.

## 3. The clock

You have 10 seconds to take a way, and the spot is lost if you do not ("Stood too long"). A member has 4 seconds to choose where to watch and 4 to move. A tap may land 600 ms late. A page is told how long is left, never an hour, so a phone whose clock is wrong still draws it right. The bar that shows it is blue and is not a countdown to anything you can lose but the try.

## 4. Who has the door

Three houses are made up and always have the Computer on the door: Kappa Lambda Something, Theta Nu Couch and Lambda Ramen Pi, who change their minds more often in that order.

A real house is a crew that staff marked as one and whose own officers turned its door on. When somebody walks up to it, members with the page open see "Someone's at the door." for 6 seconds, and the first to tap has it. With nobody there, or nobody quick enough, the Computer takes it. Nobody is ever sent a push about a door. A member who lets a spot go by hands the door to the Computer for the rest of the visit.

Neither side is told who the other is. The visitor sees "Member on the door" or "Computer on the door", and the Computer is always called that (ADR-0047). It plays by the hint a member gets and never reads the pick. A member cannot try their own door, and two players with a block between them never meet at one.

## 5. The page

`/list` is a street: each house whole, its name, how many it kept out this campus week, and one key. A house's count is its own and names nobody. Members see their own door first.

In a try the screen is the spot, the eyes of whoever is at the door, and three ways. A try, and a turn at the door, are in play until they end ([FRONTEND.md](FRONTEND.md) §9h): a cross in the header is the way out, and it asks first: "This try ends here.", or at the door "The Computer takes your door." A visitor who walks away is off that try on this page for good: an answer that was still on its way, to a pick or to the look the page takes when a clock runs out, does not bring it back (`heard` in `house-play.ts`). The server is not told. The try ends when its clock does, as one stood at too long (§3), and a visitor who walks up to a house before that is given it back, as anybody is who comes back to one. The eyes look at the way the hint names. The first try says "Eyes are right 2 times in 3." and no more. Arrow keys and Enter, or 1, 2 and 3, play the whole game. The end says where it ended and what the house watched, with Again under the thumb. Nothing on it leads to a shop.

With reduced motion on, people stand where they end up and nothing slides.

## 6. What is kept out of it

No drinking, no hazing, no real address, and no real house unless its own officers turned its door on. Nobody is told that a friend was caught.

## 7. What it leaves behind

Getting in, or getting as far as the stairs, leaves one card in the feed for seven days, which another player answers by trying the same house (`MOMENTS.md` §5.6). Every finished try counts as a play of the game.

`house_runs` holds a try while it lasts and for 30 days after; `house_marks` holds your tries and best at each house. Both go with your account. A try you guarded keeps its score and loses your name.

Who has the page open is in the API's memory, like a live match: the API is one process (`DUELS.md` §9).

## 8. Tests

- `apps/api/src/platform/house-rules.test.ts`: every number here, the same seed giving the same visit, how often a hint is true, and that neither view holds the other side's secret.
- `apps/api/src/__tests__/platform-list.integration.test.ts`: a whole visit, every refusal, the door and who may have it, blocks, the weekly count, the feed's card, deletion and the switch.
- `apps/web/src/platform/house-page.test.tsx`: what the page draws for each state.
- `apps/web/src/platform/house-tries.test.ts`: the tries a page keeps. An answer that lands after the visitor walked away, or began another try, changes nothing; a try the server gives back is on again; a door that was left stays off.
- `scripts/e2e-house.mjs`: a visit by keyboard, and two browsers at one door, reading everything the member's page was sent. Part of `pnpm test:e2e:platform`.
- The look check has the street, four moments of a try and three of a door (`scripts/look/flows.mjs`).
