# Clubs, What's On, the Hall Race and Top Played

Four parts of a campus's own arcade. Each has its own switch in the games file and all are off until an operator enables them: `clubs`, `halls`, `top`, and `list` for a house's door (`HOUSE.md`). Off, a part's routes answer 404 and it is on no page. The choices are in [ADR-0056](adr/0056-houses-clubs-and-the-hall-race.md).

Code: `packages/core/src/clubs/index.ts` (the rules), `apps/api/src/platform/clubs.ts`, `packages/db/src/platform/clubs.ts`, `apps/web/src/platform/clubs.tsx`, `club-art.tsx`, `top-played.tsx`, `clubs.css`.

## 1. A club is a crew staff checked

There is no second kind of group. A crew's owner or officer asks to be marked as a club or a house, from the crew's page or `/whats-on`. Staff see who asked on the desk (`/admin/clubs`), check it is what it says, and mark it with a line on how they checked, which goes in the audit log. They can take a mark off the same way, and that takes its events off the page and shuts its door.

A marked crew that changes its name loses its mark, and its door shuts, until staff have checked it again. Otherwise a crew checked as a chess club could become anybody's house.

## 2. What's on

`/whats-on` is the whole campus, today first. An owner or officer of a marked crew posts a title, a place, a day and time on the campus's clock, and one of our eight pictures. There are no uploads.

- Titles and places are 60 characters at most and go through the filter a crew's own text does.
- Five events in any one campus week, 90 days ahead at most. One that staff took down still counts.
- An event stays up for three hours after it starts.
- **Going** is one tap and shows a number. Nobody is ever listed. Who said it is deleted 30 days after the event.
- Members of the club see the event in their feed the day before and on the day, two at most (`FEED.md` §3a). Nobody else is told, and there is no push.
- Anyone can report an event (`MODERATION.md` §6). Staff take it down from the report; the club's officers can take down their own.

## 3. The hall race

In the first week of a semester the residence halls race for the most tickets their people win by playing. Counting can be turned on from two weeks before, and the result stays up a week after.

- It is off for every player until they turn it on, and off again the moment they say so. It needs a hall, picked as in `ROOM.md` §2b. "Somewhere else" races as one hall, so a building we have not drawn does not leave anyone out, and so do the houses off campus, all kinds of them together (`placeOf`): "Houses".
- The board says a hall's name, its total and how many people are counting. Never who.
- A hall is on the board once ten people there count. Until then no page or answer names it.
- Your own place in your hall is sent to you alone, and only once the hall is on the board.
- What counts is tickets from placing on Quad, the Daily and its score, and a streak (`RACE_KINDS`). Nothing bought, traded, given or refunded.

Who counted is deleted once the result comes down. The hall is read from the account when the board is added up and is never copied.

## 4. Top played this week

A row on the arcade: the campus's games by how many different people played them this campus week. It appears once three games have had twenty people each, and is not there before that. It counts people and not plays, names nobody, and only holds games that campus can play. A game for adults is never on it, since everybody is sent the same row ([ADR-0050](adr/0050-games-for-adults.md)). The iPhone app draws the same row ([IOS.md](IOS.md) §1j).

Each campus has its own games and its own words for its buses and dining halls (`TenantConfig.words` in `packages/config/src/tenants.ts`).

## 5. What is stored

`guilds` gains its mark, the one asked for and whether its door is on. `club_events`, `club_replies` and `hall_counts` are new (`DATABASE.md` §7). Deleting an account deletes its replies and its count; an event it posted stays the club's, by a nameless account.

## 6. Tests

- `apps/api/src/platform/club-rules.test.ts`: every number here, the order of days and of halls, when a reminder shows.
- `apps/api/src/__tests__/platform-clubs.integration.test.ts`: who may ask, mark, post, take down and open a door; the limits; the filter; reports; the race with nine people and with ten; that no answer holds a name; deletion and the switches.
- `apps/web/src/platform/clubs.test.tsx`: what each page draws.
- `scripts/e2e-house.mjs`: a club from asking to an event taken down, in browsers.
- `apps/ios/Checks/ArcadeChecks.swift`: the app's Top played row.
- The look check has `/whats-on`, posting an event and the race before and during it, which are answered by the check itself because the race is a week of the calendar.
