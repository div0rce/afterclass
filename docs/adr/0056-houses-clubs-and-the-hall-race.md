# ADR-0056: Houses, Clubs and the Hall Race: Nobody Listed, and a House That Never Sees Your Pick

- **Status:** **Accepted** · **Date:** 2027-01 · **Deciders:** Product owner (campus games, 2026-12-31) · **Linked docs:** ADR-0015, ADR-0037, ADR-0047, `docs/HOUSE.md`, `docs/CLUBS.md`, `docs/ROOM.md`, `docs/PRIVACY.md`

## 1. Context

The owner asked for a game about talking your way into a house's party, for clubs and houses to have a place to say what they have on, for each campus to have its own arcade, and for halls to compete.

Three things in that need a decision. The plan said that each side of a door gets a hint about the other's choice before making its own, which cannot be true of both. ADR-0037 §2.5 said that no answer counts who lives in a hall, and §6 that a hall leaderboard would be a new decision. And a page where anyone can call themselves a fraternity is a page where someone will call themselves somebody else's.

## 2. Decision

1. **The house goes first.** It posts its guard; the visitor gets a hint and picks; the house gets a hint and may move its guard, once a visit. Both hints are right two times in three.
2. **The house is never sent the pick** until the spot is settled, in any field of any answer, and the visitor is never sent the guard. What each side may be sent is built in one file.
3. **The Computer plays fair and is called Computer.** It uses the hint a member would get.
4. **A real house opens its own door.** Made-up houses are always there. A real one is a crew staff checked, whose own officers turned its door on. Neither side learns who the other is.
5. **A club is a crew with a mark from staff,** not a new kind of group. Renaming it drops the mark.
6. **Going is a number.** No list of who is going exists in any answer, to the club, to staff or to friends, and the replies are deleted after 30 days.
7. **Halls may race, in the first week of a semester only,** and this is the one exception to ADR-0037 §2.5. Each player turns it on for themselves. A hall is named once ten people count, and only as a total and a number of people. A player's own place is theirs alone. The hall a player picked is still on no profile, list or card.
8. **Only tickets won by playing count** in the race: nothing bought, traded, given or refunded, so money never moves a hall.
9. **Somewhere else is a hall.** A player whose building we have not drawn picks it, gets a plain house round their room, and races with everyone else who did.
10. **Four switches, all off.** Each part is turned on by itself, and turned off it is gone.

## 3. Consequences

+ The game can be played the minute it is on, by one person, and gets better when a house shows up.
+ A hall race needs nobody's address, and a small hall cannot be read off the board.
+ Nobody can use an event to learn where a particular student will be.
− Staff have a new queue: every club and house is checked by a person.
− One crew per player stays the rule, so a player in two clubs is reminded of one club's events. What's on shows them both.
− Ten is a guess at what hides a person in a hall. It is one number in one file.

## 4. Alternatives Considered

- **Both sides choose at once, with no hints:** rejected. It is a one in three guess five times over, with nothing to read.
- **Tell the house a pick was made and let it guess:** rejected. That is the same guess, for the other side.
- **Let any crew post events:** rejected, for the third reason in §1.
- **Show friends who are going:** rejected. It is the useful version, and it is also a list of where people will be at 11 at night.
- **Count every player in a hall for the race:** rejected. A hall is where somebody sleeps; they decide whether it is counted.
- **A board that runs all year:** rejected. It would be won by the biggest hall by October.

## 5. Affected Docs / Contracts

New `@quad/core` modules `house` and `clubs`. Migration `20270314090000_houses_clubs`, additive: columns on `guilds`, and tables `house_runs`, `house_marks`, `club_events`, `club_replies`, `hall_counts`. New routes under `/api/v1/list`, `/api/v1/clubs`, `/api/v1/whats-on`, `/api/v1/halls/count`, `/api/v1/arcade/top` and `/api/v1/staff`. A new report target, `club_event`, and a new feed card, `club`. `HOUSE.md`, `CLUBS.md`, `API.md`, `DATABASE.md`, `FRONTEND.md`, `FEED.md`, `MOMENTS.md`, `MODERATION.md`, `ROOM.md`, `IOS.md`, `PRIVACY.md` and `/privacy`.

## 6. When to Revisit

- A second API process: who has a door's page open is in one process's memory.
- More clubs asking than staff can check.
- A campus where ten people in a hall is most of the hall.

## Document Control

- **Path:** `docs/adr/0056-houses-clubs-and-the-hall-race.md` · **Acceptance:** ☑ a house's page is never sent the pick before it has chosen (`platform-list.integration.test.ts`, `scripts/e2e-house.mjs`) ☑ a hall with nine people counting is in no answer ☑ no answer lists who is going or who counted ☑ every part is off by default and answers 404 (`platform-clubs.integration.test.ts`).
