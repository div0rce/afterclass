# ADR-0037: The Hall a Player Lives In

- **Status:** **Accepted** · **Date:** 2026-12 · **Deciders:** Product owner · **Linked docs:** `ROOM.md` §1, §2a, §2b, `PRIVACY.md`, `PROFILES.md`, `DEPLOYMENT.md`, ADR-0015

## 1. Context

A room was drawn in one made-up building, and `ROOM.md` §1 said nothing in the product ties a room to where a player lives. The product owner asked for the opposite of the drawing: a player who lives in a hall should see that hall, off-campus buildings included, on its block, under the campus's real sky, for themselves and when they visit friends.

Where a student lives is the most sensitive fact this product could hold: with a name it helps a stranger find a person. The picture is worth having. The risk has to be bounded by what is stored and who is told, not by a promise.

## 2. Decision

1. **The hall is chosen, never worked out.** The player picks it from a list. Nothing is read from their address, network, location or class schedule. "Rather not say" is on the list, is remembered, and nothing is worse for choosing it.
2. **Nothing closer than the hall.** No floor, wing, room number, roommate or street address is asked for, and there is no field to put one in. The floors in the drawing stay made up and differ for every viewer (`ROOM.md` §2a).
3. **Told to the owner, and to friends of an owner who said they are 18 or over.** A friendship takes both sides, and the age rule is the one the Instagram handle has (`PROFILES.md`). The server leaves the hall out of every other answer.
4. **Leaving it out does not show.** Any other viewer sees the hall they picked themselves, or the made-up building. The room looks whole, and nothing says that its owner has a hall.
5. **It is only ever a picture round a room.** Not on a profile, card, feed, search, leaderboard, count or staff page. No answer lists or counts who lives in a hall.
6. **It goes with the account,** and can be changed or taken back at any time.
7. **Buildings are cartoons with no marks on them.** They are drawn from what a building looks like from the street. Its name is used to say which one it is. No logo, sign or slogan is drawn, and nothing suggests that a building or its owner takes part.
8. **The drawing is made in the page from data.** Fifty-seven halls in four seasons, four lights and four weathers would be thousands of pictures. A hall is under 2 KB of data and one renderer draws them all, so another campus is another file, not another artist's year.
9. **The weather is the server's to ask.** The API reads one public station per campus. A browser asking the weather service itself would tell it who is awake in a dorm.

## 3. Consequences

+ A room looks like where its player lives, and visiting a friend looks like going there.
+ The rule that rooms have no map and no list stands, and is now tested against answers that carry a hall.
− A friend an adult accepted without knowing them learns the hall. The sheet says so in a line where it is picked, and it can be taken back.
− Halls get renamed, built and pulled down: the list is data someone has to keep. A stored id that is no longer on the list is drawn as the made-up building.
− The API calls one more outside service. It is asked every 15 minutes at most, never waited for, and the sky is clear without it.

## 4. Alternatives Considered

- **Show the hall to anyone who may enter the room:** rejected. A door open to the campus, or a week as room of the week, would tell a whole school where a person lives.
- **Only ever show a player their own hall:** the safest, and rejected as the default because visiting was half of what was asked for. Any player gets it by not picking, and under-18s and players who have not given an age get it whatever they pick.
- **Say "hall hidden" to a visitor:** rejected. It tells them there is something to ask about.
- **Drawings as image files:** rejected for size and because friends' windows, the room's cut and the hour have to line up with the room to the cell.
- **Tracing photographs:** rejected. The photographs belong to whoever took them, and traced halls would not look like one set.

## 5. Affected Docs / Contracts

`ROOM.md` §1, §2, §2a, §2b (new), §12, §13. `PRIVACY.md` and `/privacy`. `API.md` §12.3e (`GET /api/v1/room/halls`, `PUT /api/v1/room/hall`, `RoomView.hall`, `RoomView.sky`, `own.hall`, `own.hallSeenBy`). `FRONTEND.md`, `DEPLOYMENT.md` and `.env.example` (`WEATHER`). Column `User.hall` (migration `20270217090000_player_hall`, additive).

## 6. When to Revisit

- A second campus turns on rooms: its halls, place and weather station are its tenant's data.
- Anyone asks for a feature that groups players by hall (a hall leaderboard, "people in your building"). That is a new decision, not a use of this one. ADR-0056 is that decision for the hall race: one week a semester, each player choosing to count.
- A building asks for a paid placement: that is a sponsor (`SPONSORS.md`), labeled as one, and separate from where a player says they live.

## Document Control

- **Path:** `docs/adr/0037-the-hall-a-player-lives-in.md` · **Acceptance:** ☑ chosen, optional and removable ☑ hall and nothing closer ☑ friends of an adult only, integration-tested against every other viewer ☑ omission not visible ☑ deleted with the account ☑ no marks in the art, tested ☑ additive migration ☑ privacy policy and page.
