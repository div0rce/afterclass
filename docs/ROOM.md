# Room

Every player has a dorm room. They furnish it with pieces they own, friends come by and leave a stamp, and the window shows the real season and hour. It is the part of Afterclass a player keeps: each piece remembers the day it was got and how.

The model is a decorating game, not a builder. Nothing in a room takes time to finish, nothing is sped up with money, and a room is never ranked or scored. What changes a room is what its owner did on campus and when: the term, the season, the drops they were at.

Code:
- `packages/core/src/room/index.ts`: the rules and the API types. It is pure.
- `apps/api/src/platform/room.ts`: routes. `apps/api/src/platform/catalog-room.ts`: the pieces. `apps/api/src/platform/iso.ts`: how furniture is drawn.
- `packages/db/src/platform/rooms.ts`: storage (`rooms`, `room_placements`, `room_stamps`, `room_visits`, `room_loans`).
- `apps/web/src/platform/room.tsx`, `room-scene.tsx`, `room.css`: the pages at `/room` and `/room/<handle>`. `room-outside.tsx`: the building round the room (§2a).

## 1. A room

A player has one room per term, named by the term (`S27`, shown as "Spring 2027"). The current room is the newest. It is made the first time its owner opens `/room`, with the starter set standing (§4). Rooms of past terms stay stored; showing them is later work (§10).

A room is not a place. It has no building, floor, number or address, and nothing in the product ties it to where a player lives. There is no map of rooms and no list of who is in one now. This is a privacy rule and it does not bend.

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

A piece of furniture stands on a footprint of floor tiles, across and deep, which its drawing names (`foot`). It holds every tile of that footprint. A wall piece holds the whole rectangle it is drawn in. Two pieces never hold the same tile, a piece never hangs off the room, and the server checks both on every move (`spotProblem`). Pieces snap to the grid and do not turn.

What is nearer the front corner is drawn over what is behind it: a piece's layer comes from the front corner of its footprint. A flat piece, such as a rug, is drawn under everything. A piece on the loft is drawn over everything beneath the deck.

The floor and the wallpaper are patterns laid over the whole surface, one of each at a time, or none. The wallpaper covers both walls.

**The window** shows the campus clock, not the reader's: winter in December to February, spring to May, summer to August, fall after; dawn from 5, day from 7, dusk for two hours from 4 pm in winter, 6 in spring, 7 in summer and 5 in fall, then night (`skyAt`).

**The owner** stands in the room as a small figure with their avatar for a head, on a free tile at the front.

## 2a. Outside the room

Around the room is the rest of a dorm building, drawn dark: the room is its top corner with the roof and the two near walls cut away, the roof of the floor runs on behind the walls, and the storeys below go down past the screen. Behind it is the sky for the hour on the campus clock, kept low so the room is the brightest thing on the screen, with stars after dusk. In winter the roof is paler.

The building is made up and is the same for everyone. It is not a real hall, a window is not a place, and which window a friend gets says nothing about where anyone lives (§1).

In your own room, the windows nearest the room belong to friends: up to 24 friends who have a room that is not shut to everyone, with no block either way. A friend's window is warm when they played today on the campus clock and dim when they have not, and it is a door to their room. A friend who asked not to be named in the feed (`FEED.md`) is never shown as having played. Windows nobody has stay dark; no resident is invented. In someone else's room every window is dark: their friends are theirs to see.

The backdrop is one component (`Outside`) and takes nothing from the room's rules, so it can be replaced whole.

## 3. The pieces

Four kinds of item belong to the room: `furniture`, `wall`, `floor` and `wallpaper`. They are items like any other (`ECONOMY.md`): bought in the shop for tickets, held in the locker, shown with real prices. The shelf is 20 pieces of furniture, 9 wall pieces, 4 floors and 4 wallpapers, all drawn as data in `catalog-room.ts`.

Furniture is drawn from one angle by one function. A piece is written as a few boxes on its tiles, and `iso` (`apps/api/src/platform/iso.ts`) paints what shows of them: the top, the left face and the right face, each in its own shade, with an ink line round the whole. The result is ordinary pixel art, at most 64 by 64 cells and 16 colors, `(across + deep) * 16` cells wide. `validateArt` refuses furniture that names no footprint or is not as wide as its footprint. Wall pieces are drawn flat, on whole tiles, and the page leans them onto the wall.

Room pieces are not worn and have no slot. A piece that is listed on the market is put away first, and cannot be placed while listed.

Every piece in a room tells its owner when it was got and how: bought, earned, came with the room, or from a named drop and its place. Visitors see the piece and its name, not its history.

## 4. The starter set

A new room is given a bed, a desk, a chair, a whiteboard and a fern, free. The first four are standing; the fern is in the tray so the first thing a player does is place something. The grant is made once per account (`room:starter`).

## 5. Moving things

The owner taps an empty tile and picks a piece from the tray; it stands there if it fits. A piece picked from the tray first is carried instead: the tiles it fits on light up and a tap sets it down. A standing piece is tapped to see where it came from, and then moved or put away. A collectible is pinned by tapping the corkboard. "Clear room" puts everything away and asks first. Nothing is lost by any of these: a piece put away is still owned.

Every move is one request and the server decides: the piece is owned, is a room kind, fits the surface, is inside the room and lands on free tiles. Two moves at once on one room are taken in turn (a lock per room).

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

A room is reached by its owner's username: `/room/<handle>`. The doors to it are a player's profile (a Room key beside the friend button), each row of the friends list, a friend's window in the building (§2a) and a stamp on your wall. Every door leads to the same page, which shows the room or a shut door. There is no directory of rooms; the one room of the week (§9b) is the only room shown to players who are not its owner's friends, and only by its owner's choice.

## 8. Visits and stamps

A visit is recorded once per visitor and room, with the first and last time. Only the owner sees the list ("Stopped by"), newest first. A visitor is told nothing about who else came.

A visitor may leave one stamp per room, chosen from six drawings (star, heart, bolt, crown, flame, snow). A stamp is a picture, not words, so there is nothing to moderate. The stamps are stuck to the short wall. The wall has eight places, four over a loft; when there are more stamps than places the last place counts the rest and opens the whole list. Everyone who can enter sees them, and a tap says who left each. The owner can take any stamp down, and can visit back from it. New stamps are also told to the owner in the feed: "3 people stamped your wall" (`FEED.md` §3a, `stamped`).

## 9. What a room is not

- Not drawn by players: the Workshop does not take room kinds yet, because furniture must be drawn from the room's one angle.
- No timers, no energy, no builders, no levels, no score, no "most visited" board.
- No chat and no comments.
- No live presence: nobody is shown as being in a room. A friend's lit window (§2a) says they played today, not that they are here now.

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

`/room` and `/room/<handle>` follow `DESIGN.md`, and here the room is the whole screen. The page covers the Afterclass bar and tabs (`.rm-game`), the room is the board, and everything else floats over it. The board is dragged to look around and pinched to zoom (the wheel, or the + and - keys, with a mouse); it opens with the whole room in view and cannot be lost off the screen.

Over the board:

- Top: a way out, the owner's name plate with the term, and for the owner their tickets, which open the shop.
- Bottom: one line that says what to do next, and for the owner four keys. **Pieces** opens the tray, **Paint** the floors and wallpapers, **Door** who can visit and who stopped by, **Grow** the loan.
- A sheet opens over the bottom of the board and the room stays in view above it. The tray is one row that scrolls sideways.

| State | What shows |
| --- | --- |
| Loading | A still outline where the room will be |
| Signed out | A shut door and a sign-in key that comes back here |
| Your room | The room in its building, friends' windows lit or dim, your figure, the line, the four keys |
| A tile tapped | The tile is marked and the tray opens; a piece that fits stands there |
| Carrying a piece | The tiles it fits on are lit; "Never mind" puts it back |
| A piece tapped | Its card: name, the day it was got and how, Move and Put away |
| A friend's room | The room, its stamps on the short wall, and six stamp keys until you have left one |
| A shut room | A door, the owner's card and how the room is kept |
| No such player, or blocked | A shut door, "No such room" and a way on |
| The request failed | What went wrong in one line, and Try again |

With reduced motion the board does not ease between views.

## 13. Tests

- `apps/api/src/platform/room-rules.test.ts`: the grid and footprints, the window's clock, entry, loans, and every catalog piece against the art limits.
- `apps/api/src/platform/iso.test.ts`: the one angle furniture is drawn from.
- `apps/api/src/__tests__/platform-room.integration.test.ts`: the starter set, moves and their refusals, entry and blocks, visits, stamps, friends' windows, the loan from first earning to paid off.
- `apps/web/src/platform/room.test.ts`: what the page works out for itself: where a tile and a piece are drawn, what is in front, the camera's limits, the windows friends get, the tray and the line.
- `scripts/e2e-platform.mjs` walks the room in a browser; `scripts/e2e-layout.mjs` checks both pages for fit.
