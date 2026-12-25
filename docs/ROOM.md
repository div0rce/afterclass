# Room

Every player has a dorm room. They furnish it with pieces they own, friends come by and leave a stamp, and the window shows the real season and hour. It is the part of Afterclass a player keeps: each piece remembers the day it was got and how.

The model is a decorating game, not a builder. Nothing in a room takes time to finish, nothing is sped up with money, and a room is never ranked or scored. What changes a room is what its owner did on campus and when: the term, the season, the drops they were at.

Code:
- `packages/core/src/room/index.ts`: the rules and the API types. It is pure.
- `apps/api/src/platform/room.ts`: routes. `apps/api/src/platform/catalog-room.ts`: the pieces. `apps/api/src/platform/iso.ts`: how furniture is drawn.
- `packages/db/src/platform/rooms.ts`: storage (`rooms`, `room_placements`, `room_stamps`, `room_visits`, `room_loans`, `room_floors`).
- `apps/web/src/platform/room.tsx`, `room-scene.tsx`, `room.css`: the pages at `/room` and `/room/<handle>`. `room-outside.tsx`: the building round the room (§2a). `room-hall.tsx`: picking where you live.
- `packages/core/src/hall/index.ts`: what a hall is, as data. `packages/config/src/halls/`: every hall of a campus. `apps/web/src/platform/world/`: the drawing of a hall, its block and the sky (§2b).
- `packages/core/src/room/sky.ts`: the sun, moon and light. `apps/api/src/platform/weather.ts`: the weather.

## 1. A room

A player has one room per term, named by the term (`S27`, shown as "Spring 2027"). The current room is the newest. It is made the first time its owner opens `/room`, with the starter set standing (§4). Rooms of past terms stay stored; showing them is later work (§10).

A room is not a place. It has no real floor, number or address. A player may say which hall they live in, and then the building round the room is drawn as that hall (§2b); nobody has to, and nothing closer than the hall is ever asked for or stored. Which floor a room is on is made up and is the viewer's own (§2a): a friend's room has a floor in your drawing and another in everyone else's, and neither is a fact about them. There is no map of rooms, no list of who lives in a hall and no list of who is in a room now. ADR-0035 says why a hall may be known and who may know it; the rest of this rule does not bend.

## 2. The drawing

The room is drawn corner-on, in 2.5D: you look at it from the front corner, the way you would look at a cube from one of its edges. The floor is a diamond, and two walls meet at the back. There is one angle and it does not turn.

A tile is 16 art cells a side. On the floor it is drawn as a diamond 32 cells wide and 16 high. A tile `x` across and `y` deep, `z` cells up, is drawn at `((x - y) * 16, (x + y) * 8 - z)` from the back corner (`project` in `room-scene.tsx`).

| Part | Size | What goes there |
| --- | --- | --- |
| Long wall | 8 wide, 3 tall | Wall pieces. The window (2 by 2) and the corkboard (2 by 2) are part of the room and cannot be moved or covered |
| Short wall | 5 wide, 3 tall | The stamps visitors leave (§8). Nothing is placed here |
| Floor | 8 across, 5 deep | Furniture. With the nook, 7 deep |
| Loft | 2 across, 5 deep | A deck along the short wall, two tiles up, once the room has one. Furniture stands on it and under it |
| Corkboard | 6 pins | Collectibles: the dated items from drops and events |

A piece of furniture stands on a footprint of floor tiles, across and deep, which its drawing names (`foot`). A wall piece holds the whole rectangle it is drawn in. Two pieces never hold the same floor or wall, a piece never hangs off the room, and the server checks both on every move (`spotProblem`).

**Steps.** On the floor and the loft a piece stands on quarters of a tile (`STEPS`), so a bed can stand exactly between two tiles. A quarter is the finest step that is still a whole number of art cells on the screen (4 across, 2 down), which keeps every piece sharp wherever it stands; halves are on it, and so is a two-tile piece turned about its middle. Pieces on the wall and pins on the corkboard keep to whole tiles. The database keeps the whole tile in `x` and `y`, as it always has, and how many quarters past it in `sub_x` and `sub_y`; a room furnished before there were steps is where it was.

**Turns.** A piece of furniture faces one of four ways (`turn`, 0 to 3, counter-clockwise seen from above). On a quarter or three-quarter turn its across and deep change places. The room itself does not turn, and neither do wall pieces.

What is nearer the front is drawn over what is behind it. Pieces are sorted back to front by which of two stands wholly past the other along either side (`backToFront` in `room-scene.tsx`), not by one number, because a long piece and a short one beside it have no single depth. A flat piece, such as a rug, is drawn under everything. The loft, its posts and what stands on it are one layer over everything beneath the deck.

**Under the loft.** From this angle the deck covers what stands beneath it: all of a piece against the short wall and half of the next one out. So the deck, its edges and everything on it are one layer (`.rm-loft`) that can go see-through, and while it is, taps pass through it to what is underneath. It goes see-through from the eye key at the side of the board, from a tap on the deck itself, and by itself whenever the piece or the tile in hand is under the deck (`looksUnder`). The tiles of the deck stay lit and can still be chosen while a piece is being carried. Visitors get the same key.

The floor and the wallpaper are patterns laid over the whole surface, one of each at a time, or none. The wallpaper covers both walls.

**The window** shows the sky over the campus, the same one that is outside the room (§2b): its season, its light, its weather.

**The owner** stands in the room as the character they made (`CHARACTER.md`), on a free tile at the front, drawn in the room's own pixels with their own small shadow.

## 2a. Outside the room

Around the room is the rest of its building: the room is the top corner with the roof and the two near walls cut away, the roof runs on behind the walls, and the storeys below go down to the street. How the building, the block and the sky look is §2b. This part is who is in it.

Each player's building is their own drawing. A floor is not a place, and which floor a friend gets says nothing about where anyone lives (§1).

**A floor for each friend.** Your room is the top corner of your building, and each friend has one floor under it: up to 24 friends (`FLOORS`) who have a room that is not shut to everyone, with no block either way. Floor 1 is the one under yours. A friend is given the highest free floor the first time they are seen there, in the order you became friends, and keeps it for as long as you are friends (`floorPlan`, stored in `room_floors`): nothing that happens later moves a room, not who played today and not who else came or went. A friend whose door is shut for now has no lit floor but still holds it. Friends who end it, either way or by a block, give up their floors in each other's buildings at once, and the next friend to arrive takes the gap. The ending takes both buildings' turns (the lock every room write takes) before the friendship goes, so a building being read at that moment cannot leave a floor behind: either its floor is already stored and is deleted, or the friendship is already gone when it looks. A 25th friend has no floor until one is free. Their door is still a door: the profile, the friends list and the feed's room card (`repo.rooms.doors`, every friend with an open door, read without giving anybody a floor) all lead to it.

All the windows of a friend's floor are theirs, with their head in the middle one. They are where the hall has its windows, warm when the friend played today on the campus clock and dim when they have not, and the whole floor is the door to their room. A friend who asked not to be named in the feed (`FEED.md`) is never shown as having played. Floors nobody has stay dark; no resident is invented.

**Visiting.** A friend's room is drawn where it is: on its floor of *your* building, from the same angle. Nothing is moved to make it easy to see. The storeys from that floor up to your own room go see-through instead (`Above`): their walls are left as lines, the friends who live on them as rims of light, and your own room stays at the top as a faint still picture of how it stands. None of it takes a tap, so the friend's room underneath is used as if nothing were over it. The floors below are solid and are still doors. Going from one room to another, the board glides between the two floors, at most two storeys of travel however far apart they are, and not at all with reduced motion.

The building in a visit is the visitor's, never the owner's: it holds the visitor's friends and the visitor's room. A friend's room never says who their friends are. A room that has no floor in your building (a campus door, the room of the week, a look by staff, a 25th friend) is drawn alone, with nobody at the windows.

## 2b. The hall, the block and the sky

**The halls.** The building is drawn as the hall its player lives in: every residence hall of the campus, and the large student buildings near it. A hall is data (`HallLook`): how many storeys, the wall and its color, the shape and beat of the windows, the wings, the roof, and what it stands on (a lawn, a street, a corner in town, the river, the woods). It is a cartoon made from what the building looks like from outside: sizes are the room's, not measured, and nothing on it is a sign, a logo or a word. A building off campus is there because students live in it, not as a partner. Halls belong to their campus's configuration (`packages/config/src/halls/`), so a campus without any uses the made-up building (`world/plain.ts`).

To add a hall: write it in the campus's file from the parts in `build.ts`, with the corner of one wing at 0, 0 (the room is cut into it), and run its test. Look at it from the picker and with the step-back key before it ships.

**Storeys.** A building has as many storeys as the real hall, 12 at most, and more when its player has friends on more floors than that: nobody loses their floor.

**The drawing** (`world/draw.ts`) is made in the page, in the room's own art cells, corner-on like the room and lit from the upper left. It is one picture made 256 cells at a time, only where the screen looks, a few milliseconds at a go, so the room can be used while it is drawn. The same hall, season, hour and weather give the same picture every time.

**The sky** is the one over the campus now (`skyAt`), from its place on the map: the sun crosses from its real sunrise to its real sunset, the moon rises, sets and wanes with the real one, and there are stars after dusk. Dawn runs from half an hour before sunrise to 45 minutes after it, dusk the other way about. The season is the campus's month: winter from December, spring from March, summer from June, fall from September. A visit has the same sky, since both rooms are on one campus. A kept room has the evening of its last day (§9c).

**The weather** is the last report of the public weather station nearest the campus, from the US National Weather Service: clear, cloud, rain or snow. The API asks at most every 15 minutes and a room never waits for the answer. An open room asks for its sky again after 20 seconds, then every five minutes and when the player comes back to it, so dusk falls and rain starts while it is open. A report over three hours old is not used, and with none the sky is clear. Snow stays on the ground until it is over 3 °C or a day has gone. Nothing about any player is sent. `WEATHER` holds one weather still for tests (`DEPLOYMENT.md`).

**Stepping back.** The key with a house on it, at the side of the board, moves the view out until the whole hall is on the screen with its block and the sky. A tap on the room, or the key again, goes back in.

**Where you live.** The owner picks their hall from a list by part of campus, each with a small picture of its own corner. They are asked by one key over the room until they answer; "Rather not say" is an answer, is remembered, and keeps the made-up building. It can be changed or taken back in the Door sheet at any time.

**Who sees it.** The owner. And a friend who visits, once the owner has said they are 18 or over: the sheet says which of the two holds. Everyone else (a campus visitor, the room of the week, staff, a friend of a player who has not given their age) sees their own hall round the room, or the made-up one, and nothing says that a hall was left out. A hall is on no profile, list, card, count or search, and no page or answer says how many live in one.

## 3. The pieces

Four kinds of item belong to the room: `furniture`, `wall`, `floor` and `wallpaper`. They are items like any other (`ECONOMY.md`): bought in the shop for tickets, held in the locker, shown with real prices. The shelf is 20 pieces of furniture, 9 wall pieces, 4 floors and 4 wallpapers, all drawn as data in `catalog-room.ts`.

Furniture is drawn by one function. A piece is written as a few boxes on its tiles, and `iso` (`apps/api/src/platform/iso.ts`) paints what shows of them: the top, the left face and the right face, each in its own shade, with an ink line round the whole. It does so four times, turning the boxes a quarter each time, so a turned desk shows its real back, with the light still from the top left, and no side is another one flipped. The result is ordinary pixel art, at most 64 by 64 cells and 16 colors a side, `(across + deep) * 16` cells wide, with the other three sides in `turns`. `validateArt` refuses furniture that names no footprint, is not as wide as its footprint, or carries sides that do not stand on the same tiles turned with it. Wall pieces are drawn flat, on whole tiles, and the page leans them onto the wall.

All four sides are sent to one reader: the owner, in their own room, the only place a piece can be turned. A visitor, the shop, the locker, the market and a kept room get the one side that shows (`oneSide`).

Room pieces are not worn and have no slot. A piece that is listed on the market is put away first, and cannot be placed while listed.

Every piece in a room tells its owner when it was got and how: bought, earned, came with the room, or from a named drop and its place. Visitors see the piece and its name, not its history.

## 4. The starter set

A new room is given a bed, a desk, a chair, a whiteboard and a fern, free. The first four are standing; the fern is in the tray so the first thing a player does is place something. The grant is made once per account (`room:starter`).

## 5. Moving things

**Choosing.** The owner's pieces are one row along the bottom of the screen, low enough that the whole floor stays in view over it. A piece of furniture chosen from the row stands in the room at once, picked: with its middle on the tile that was tapped, or in the middle of the floor when none was, or as near as it fits (`landing`). When the floor is full it goes up on the loft, in a room that has one. A piece is never refused for its length at an edge: against a wall it is held to the wall, so the rightmost column and the front row take a two-tile piece like any other. In a room with no space for it the row closes and the line says so.

**Picked.** A picked piece is lit, its footprint is lit under it and the quarter steps show on the floor round it. Then:

- Pressed and dragged, it slides over the floor a step at a time and the room under it stays still. Its footprint turns red where it does not fit, and let go there it settles on the nearest step where it does, or goes back.
- Four small keys move it one step each way, as the arrow keys do.
- **Turn** faces it the next way, about its own middle, moving it off a wall if it has to. A way it cannot face where it stands is skipped, and the line says so. The R key does the same.
- **Loft** or **Floor**, in a room with a loft, lifts it onto the deck or brings it down.
- **Put away** takes it out of the room. It is still owned.
- **Lock** sets it down. So does a tap on the piece, or on the floor beside it.

A tap on a piece that is standing picks it up again. A piece that is not picked cannot be dragged: a drag that starts on it moves the room, so a room is never changed by looking round it.

**On the wall.** A wall piece hangs on whole tiles, so it is carried instead: the spots it fits light up and a tap hangs it. Its picked keys are **Move**, **Put away** and **Lock**. A collectible chosen from the row goes to the corkboard.

"Clear the room", at the end of the row, puts everything away and asks first.

Every move is one request and the server decides: the piece is owned, is a room kind, fits the surface, stands on a step, is inside the room and shares no floor with another. The page shows a slide, a step or a turn before the answer comes, sends them one at a time in the order they were made (a run of moves of one piece goes as its last), and undoes a move that is refused with those after it. While a piece is being put away nothing can be moved, so a late slide never brings it back. Two moves at once on one room are taken in turn (a lock per room).


## 6. More room: a loan

A room grows twice: a loft (600 tickets), a deck along the short wall that doubles those ten tiles, then a nook that makes the floor two rows deeper (1,200). The amounts are in the rewards file (`room.loft`, `room.nook`).

Growing is a loan, not a purchase:

1. The room grows at once. Nothing is paid up front.
2. While the loan is open, half of the tickets earned by playing go to it, rounded down. Playing means placing in Quad, the day's first placement, the daily game and its score, and streak days. Tickets that were bought, gifted, refunded or won in an event are never taken.
3. The owner gets the other half, and the page shows the real amount paid and owed.
4. There is no interest, no deadline and no penalty. A loan cannot be paid with bought tickets, so more room cannot be bought with money.
5. One loan at a time, and the loft comes first.

Each payment is a ledger row of kind `room.loan` next to the earning that paid it, so a balance always adds up (`ECONOMY.md`).

## 7. Who can come in

The owner chooses: **Friends** (the default), **Campus** (anyone signed in at their school) or **Nobody**.

- A player who may not come in sees a shut door with the owner's card and nothing of the room.
- A player the owner blocked, or who blocked the owner, gets the same `404` as a username that does not exist.
- Signed out, a room asks for a sign-in. Rooms are never public on the web, and the pages are `noindex`.
- Staff of the school may look into any room to moderate it. That look is not a visit and staff cannot stamp.

The plate on the door carries the owner's Instagram username as a link when they gave one and said they are 18 or over (`PROFILES.md` "Details"), to whoever may see their full profile, which a door open to the campus does not widen; a kept room shows none.

A room is reached by its owner's username: `/room/<handle>`. The doors to it are a player's profile (a Room key beside the friend button), each row of the friends list, a friend's floor in the building (§2a) and a stamp on your wall. Every door leads to the same page, which shows the room or a shut door. There is no directory of rooms; the one room of the week (§9b) is the only room shown to players who are not its owner's friends, and only by its owner's choice.

## 8. Visits and stamps

A visit is recorded once per visitor and room, with the first and last time. Only the owner sees the list ("Stopped by"), newest first. A visitor is told nothing about who else came.

A visitor may leave one stamp per room, chosen from six drawings (star, heart, bolt, crown, flame, snow). A stamp is a picture, not words, so there is nothing to moderate. The stamps are stuck to the short wall. The wall has eight places, four over a loft; when there are more stamps than places the last place counts the rest and opens the whole list. Everyone who can enter sees them, and a tap says who left each. The owner can take any stamp down, and can visit back from it. New stamps are also told to the owner in the feed: "3 people stamped your wall" (`FEED.md` §3a, `stamped`).

## 9. What a room is not

- Not drawn by players: the Workshop does not take room kinds yet, because furniture must be drawn from the room's one angle.
- No timers, no energy, no builders, no levels, no score, no "most visited" board.
- No chat and no comments.
- No live presence: nobody is shown as being in a room. A friend's lit floor (§2a) says they played today, not that they are here now.

## 9a. A campus party

One party a month, a few whole campus days long (`PARTIES` in `packages/core/src/room`; the first is Snow Day, February 12 to 14, 2027).

- Every player who opens their own room on a party day is handed the party's favor, once, free. It arrives in their pieces to place where they like, and its history reads as the party's favor. Nothing is won and nothing is drawn by chance: everyone gets the same piece.
- The party's other pieces are on the shop's shelves only while it runs (`availableFrom` and `availableUntil` on the item). The shelves say so plainly, the dates are the real ones, and a piece bought then is kept for good. They do not come back (ADR-0015: a real window, never a made-up one).
- While a party is on, the owner's room shows its name under the term as a key to the shop. A visitor is told nothing about it.
- The six launch pins (`col_pin_*`) are never sold: a drop hands one over, and it goes on the corkboard.

## 9b. Room of the week

Off until the owner turns it on in the Door sheet ("Put mine up"); they can take it down at any time.

- Once a week, on the first ask after Monday begins on the campus clock, one room is picked for the campus among those put up for it: at least six pieces standing, an owner in good standing who has a username and has not said they are under 18, and not last week's room when there is another. The order is a hash of the week and the room. Nothing about it can be bought, and nobody is ranked.
- For that week the picked room is open to everyone signed in at its school, whatever its door says, and they may stamp it. A block still shuts it. The owner takes it down and the door is their own setting again at once.
- Each player's Door sheet shows the week's room as a key to visit it. A player with a block against its owner is shown none. The pick is stored as `room_weeks` (campus, week, room). The feed tells it once a week as a card (`FEED.md` §3a, `roomweek`), from the same pick and the same checks.
- There is still no directory of rooms: one room, for one week, by its owner's own choice.

## 9c. The kept room

On the last day of classes the room is kept as it stands, under the term's name: for spring 2027 that is May 3 (`KEEP_DAYS`; a term not listed is kept on its last day).

- It is kept the first time its owner opens the room on or after that day. A room nobody opened is kept by the timed pass that follows, as it stands then. Either way once: `room_snapshots` holds one row per player and term and it is never rewritten.
- What is kept: the layout, the floor and wallpaper, each standing piece with its drawing as it was, and who stamped the wall, as rows by account (`room_snapshot_stamps`) that are deleted with the visitor's account as the live stamp is. Names are looked up when it is shown, so a block made since is off the wall, and a piece staff removed since is not drawn.
- Only the owner can look at it. The term on the room's plate becomes a key; the kept room is drawn in the evening light of that day with nothing in it to move, and a key back to now.
- It goes when the room does, which is when the account does.

## 10. Later

The spring plan's later parts, not built yet: a picture of the room to share, moving day each fall, and the room's cards in the feed.

## 11. Counting

The day's `room` counters (`ANALYTICS.md`): `opened` (a room was made), `placed` (a piece was set down), `visited` (a visitor came in, once per visitor and campus day), `setup` (below), `stamped`, `loan.loft` and `loan.nook`. Where and what, never who. Load-test accounts add nothing.

`setup` is the hit bar's "room setup" (`LAUNCH.md`): the owner stood a third piece of their own within seven days of joining. The starter pieces that go up with the room do not count; a piece put away and stood again does. It is written once per room (`rooms.setup_at`), on the campus day the player joined, so the bar reads it beside that day's new players.

## 12. The pages

`/room` and `/room/<handle>` follow `DESIGN.md`, and here the room is the whole screen. The page covers the Afterclass bar and tabs (`.rm-game`), the room is the board, and everything else floats over it. The board is dragged to look around and pinched to zoom (the wheel, or the + and - keys, with a mouse); it opens with the whole room in view and cannot be lost off the screen. It can be dragged down to the lowest friend's floor and, in a visit, up to your own room.

Over the board:

- Top: a way out, the owner's name plate with the term, and for the owner their tickets, which open the shop.
- Bottom: one line that says what to do next, and for the owner four keys. **Pieces** opens the row of pieces, **Paint** the floors and wallpapers, **Door** who can visit and who stopped by, **Grow** the loan.
- At the side, under the top keys: the eye key that looks under the loft, in a room that has one (§2), the key that steps back to see the whole hall (§2b), and the zoom keys where there is a mouse.
- With a piece picked its own keys stand where those four were (§5), with its name and history in the line over them.
- A sheet opens over the bottom of the board and the room stays in view above it. Pieces has no sheet: it is one row that scrolls sideways, with the shop and Clear the room at its end.

| State | What shows |
| --- | --- |
| Loading | A still outline where the room will be, on the night sky, so going from room to room does not flash |
| Signed out | A shut door and a sign-in key that comes back here |
| Your room | The room at the top of its building, a floor under it for each friend, lit or dim, your figure, the line, the four keys |
| A tile tapped | The tile is marked and the row of pieces opens; the piece chosen lands there |
| A piece picked | The piece and its footprint lit, the steps round it, four step keys, its name with the day it was got and how, and Turn, Loft, Put away and Lock |
| A piece under a finger | Its footprint follows a step at a time, red where it does not fit; the room does not move |
| Carrying a wall piece | The spots it fits are lit; "Never mind" puts it back |
| No space for a piece | The line says to put one away first |
| A friend's room | The room on its floor of your building, each piece facing the way its owner turned it, the floors over it and your own room see-through above, its stamps on the short wall, and six stamp keys until you have left one |
| Looking under the loft | The deck and what stands on it see-through, the eye key lit, and what is underneath taking taps |
| A shut room | A door, the owner's card and how the room is kept |
| No such player, or blocked | A shut door, "No such room" and a way on |
| The request failed | What went wrong in one line, and Try again |

With reduced motion the board does not ease between views.

## 13. Tests

- `apps/api/src/platform/room-rules.test.ts`: the grid, its quarter steps and footprints, turns (what a piece takes facing each way, turning about its middle, sliding to where it fits), what stands under the loft, the floors of a building (a friend who stays is never moved), the window's clock, entry, loans, and every catalog piece against the art limits, furniture from all four sides.
- `apps/api/src/platform/iso.test.ts`: the angle furniture is drawn from, its four sides, and what a drawing that says it turns has to carry.
- `apps/api/src/__tests__/platform-room.integration.test.ts`: the starter set, moves by quarters and turns and their refusals, who is sent every side of a piece, entry and blocks, visits, stamps, who is shown a hall and who is not, friends' floors (kept across days, shut doors, a friend leaving and a block, and an ending that waits its turn while a building gives a floor), the feed's room card for a friend past the last floor, a visit drawn in the visitor's own building, the loan from first earning to paid off.
- `apps/web/src/platform/room.test.ts`: what the page works out for itself: where a tile and a piece are drawn facing each way, what is in front, where a chosen piece lands, a slide under a finger and a move shown before the server answers, the camera's limits and reach, the storeys friends get and what goes see-through over a visit, the glide between floors, when the loft is looked under, the tray and the line.
- `apps/api/src/platform/sky-rules.test.ts`: sunrise, sunset and the moon against published times, and the weather from a report, a silent station and an old report.
- `packages/config/src/halls.test.ts`: every hall against what the page can draw. `apps/web/src/platform/world/world.test.ts`: the drawing has no seams, differs by hall, season, hour and weather, and has a window for a friend on every storey; where the sun and moon stand; what falls.
- `scripts/e2e-platform.mjs` walks the room in a browser; `scripts/e2e-layout.mjs` checks both pages for fit.
