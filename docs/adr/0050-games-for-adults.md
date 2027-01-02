# ADR-0050: Games for Adults: Shown to Nobody Who Hasn't Said 18 or Over

- **Status:** **Accepted**, amended by ADR-0059 (an account past the 18 and over line counts as having said so, unless it said "under 18") · **Date:** 2027-01 · **Deciders:** Product owner (the campus games, 2027-01-01) · **Linked docs:** ADR-0015, ADR-0047, ADR-0048, `docs/DEADLINE.md`, `docs/PRIVACY.md`, `docs/IOS.md`

## 1. Context

Drunk Deadline is a game about being a mess at midnight. Players of Afterclass can be under 18, and the App Store rejects apps that encourage minors to drink (guideline 1.4.3). Valentine already asks for 18 or over at its door, but its name is on the arcade for everyone. Here the name itself is the thing to keep back.

## 2. Decision

1. **The registry marks the game** (`adults: true`), and that one mark is what every list and route asks about.
2. **Only an account that has said 18 or over is told it exists.** Nobody else is sent its name, art, scores, rounds or code, from any route.
3. **The server decides, on every request**, from the answer the account already holds. A round dealt before the answer changed cannot be finished after.
4. **The public arcade leaves it out**, because that page is the same for everyone. Its cover is asked for separately (`GET /api/v1/arcade/adults`), and the answer is an empty list, with no reason, for anyone who may not see it.
5. **Its own address is a door.** It asks an account that never said, turns away one that said under 18, and names nothing.
6. **The iPhone app has no such game** until its App Store age answers declare it. *(Amended by ADR-0062: and until the switch of its own, `app`, is on. It is called Deadline there.)*
7. **The game shows no drink, bottle or party**, and drinking is never the way to win.

## 3. Consequences

+ A new game for adults is one word in the registry. Its rounds, board, feed cards, profile line and cover follow.
+ The public arcade can still be cached and shared, and says nothing.
− A link to the game sent to a friend unfurls as nothing and opens on a door.
− An answer is taken at its word, as it is for Valentine. We ask for no document.
− The registry's list of names is part of the site's own code, as it is for every game that is not out yet.

## 4. Alternatives Considered

- **A door on the page only, as Valentine has:** rejected. The name would still be on the arcade, the boards and the feed.
- **Hide it in the page:** rejected. What is sent can be read.
- **Rename the game and show it to everyone:** not ours to choose; the owner named it.

## 5. Affected Docs / Contracts

`GameSeed.adults`, `forAdults`, `adultCovers`. New route `GET /api/v1/arcade/adults`. `RunHome.standing`. 403 `reason` `age` or `minor` from the solo run routes. `DEADLINE.md`, `RUNS.md`, `API.md`, `FRONTEND.md`, `LEADERBOARDS.md`, `MOMENTS.md`, `PRIVACY.md` and `/privacy`. No table and no migration.

## 6. When to Revisit

- ~~The iPhone app's age answers are changed to declare alcohol references.~~ Revisited in ADR-0062.
- A way to confirm an age that asks for less than a document.

## Document Control

- **Path:** `docs/adr/0050-games-for-adults.md` · **Acceptance:** ☑ an account that hasn't said 18 or over never gets the page or a round ☑ no other route names the game to it ☑ the iPhone app is refused ☑ tests in `apps/api/src/__tests__/platform-deadline.integration.test.ts`, `apps/web/src/platform/deadline.test.tsx` and `scripts/e2e-deadline.mjs`.
