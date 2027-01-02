# Room

Every player has a dorm room. They furnish it with pieces they own, friends come by and leave a stamp, and the window shows the real season and hour. It is the part of Afterclass a player keeps: each piece remembers the day it was got and how.

The model is a decorating game, not a builder. Nothing in a room takes time to finish, nothing is sped up with money, and a room is never ranked or scored. What changes a room is what its owner did on campus and when: the term, the season, the drops they were at.

Code:
- `packages/core/src/room/index.ts`: the rules and the API types. It is pure.
- `apps/api/src/platform/room.ts`: routes. `apps/api/src/platform/catalog-room.ts`: the pieces, as the shop has them. `iso.ts`: how furniture is drawn; `room-furniture.ts` and `room-walls.ts`: every drawing.
- `packages/db/src/platform/rooms.ts`: storage (`rooms`, `room_placements`, `room_stamps`, `room_visits`, `room_loans`, `room_floors`).
- `apps/web/src/platform/room.tsx`, `room-scene.tsx`, `room-keys.tsx`, `room.css`: the pages at `/room` and `/room/<handle>`, the drawing, and the keys along the bottom. `room-outside.tsx`: the building round the room (§2a). `room-hall.tsx`: picking where you live. `room-light.tsx`: shadows, the window's light, the hour and lamps (§2c). `room-fixed.ts`: the window and the corkboard. `room-doors.ts`, `room-places.tsx`, `room-laptop.ts`: what opens from the room (§13).
- `packages/core/src/hall/index.ts`: what a hall is, as data. `packages/config/src/halls/`: every hall of a campus, and the block each stands on (`block.ts`, `rutgers-blocks.ts`). `apps/web/src/platform/world/`: the drawing of a hall, its block and the sky (§2b).
- `packages/core/src/room/sky.ts`: the sun, moon and light. `apps/api/src/platform/weather.ts`: the weather.

## 1. A room

A player has one room per term, named by the term (`S27`, shown as "Spring 2027"). The current room is the newest. It is made the first time its owner opens `/room`, with the starter set standing (§4). Rooms of past terms stay stored; showing them is later work (§10).

A room is not a place. It has no real floor, number or address. A player may say which hall they live in, and then the building round the room is drawn as that hall (§2b); nobody has to, and nothing closer than the hall is ever asked for or stored. Which floor a room is on is made up and is the viewer's own (§2a): a friend's room has a floor in your drawing and another in everyone else's, and neither is a fact about them. There is no map of rooms, no list of who lives in a hall and no list of who is in a room now. ADR-0037 says why a hall may be known and who may know it; the rest of this rule does not bend.

## 2. The drawing

The room is drawn corner-on, in 2.5D: you look at it from the front corner, the way you would look at a cube from one of its edges. The floor is a diamond, and two walls meet at the back. There is one angle and it does not turn.

A tile is 16 cells a side. On the floor it is drawn as a diamond 32 cells wide and 16 high. A tile `x` across and `y` deep, `z` cells up, is drawn at `((x - y) * 16, (x + y) * 8 - z)` from the back corner (`project` in `room-scene.tsx`). What stands and hangs in the room is drawn twice as fine as that, two cells of a drawing to one of the room each way (`fine`), so furniture has the detail a small thing needs beside a person; `sizeOf` gives a drawing's size in cells of the room.

| Part | Size | What goes there |
| --- | --- | --- |
| Long wall | 8 wide, 3 tall | Wall pieces. The window (2 by 2) and the corkboard (2 by 2) are part of the room and cannot be moved or covered |
| Short wall | 5 wide, 3 tall | The stamps visitors leave (§8). Nothing is placed here |
| Floor | 8 across, 5 deep | Furniture. With the nook, 7 deep |
| Loft | 2 across, 5 deep | A deck along the short wall, two tiles up, once the room has one. Furniture stands on it and under it |
| Corkboard | 6 pins | Collectibles: the dated items from drops and events |

A piece of furniture stands on a footprint of floor tiles, across and deep, which its drawing names (`foot`). A wall piece holds the whole rectangle it is drawn in. Two pieces never hold the same floor or wall, a piece never hangs off the room, and the server checks both on every move (`spotProblem`).

**Steps.** A piece stands on the floor or the loft, or hangs on the wall, on quarters of a tile (`STEPS`), so a bed can stand exactly between two tiles and a poster exactly over it. A quarter is the finest step that is still a whole number of art cells on the screen (4 across, 2 down), which keeps every piece sharp wherever it stands; halves are on it, and so is a two-tile piece turned about its middle. A pin on the corkboard takes a whole slot. The database keeps the whole tile in `x` and `y`, as it always has, and how many quarters past it in `sub_x` and `sub_y`; a room furnished before there were steps is where it was.

**Turns.** A piece of furniture faces one of four ways (`turn`, 0 to 3, counter-clockwise seen from above). On a quarter or three-quarter turn its across and deep change places. The room itself does not turn, and neither do wall pieces.

What is nearer the front is drawn over what is behind it. Pieces are sorted back to front by which of two stands wholly past the other along either side (`backToFront` in `room-scene.tsx`), not by one number, because a long piece and a short one beside it have no single depth. A flat piece, such as a rug, is drawn under everything. The loft, its posts and what stands on it are one layer over everything beneath the deck.

**Under the loft.** From this angle the deck covers what stands beneath it: all of a piece against the short wall and half of the next one out. So the deck, its edges and everything on it are one layer (`.rm-loft`) that can go see-through, and while it is, taps pass through it to what is underneath. It goes see-through from the eye key at the side of the board, from a tap on the deck itself, and by itself whenever the piece or the tile in hand is under the deck (`looksUnder`). Visitors get the same key.

The floor and the wallpaper are patterns laid over the whole surface, one of each at a time, or none. The wallpaper covers both walls.

**The window** shows the sky over the campus, the same one that is outside the room (§2b): its season, its light, its weather.

**The owner** stands in the room as the character they made (`CHARACTER.md`), on a free tile at the front, drawn in the room's own pixels, with a shadow like everything else.

## 2a. Outside the room

Around the room is the rest of its building: the room is the top corner with the roof and the two near walls cut away, the roof runs on behind the walls, and the storeys below go down to the street. How the building, the block and the sky look is §2b. This part is who is in it.

Each player's building is their own drawing. A floor is not a place, and which floor a friend gets says nothing about where anyone lives (§1).

**A floor for each friend.** Your room is the top corner of your building, and each friend has one floor under it: up to 24 friends (`FLOORS`) who have a room that is not shut to everyone, with no block either way. Floor 1 is the one under yours. A friend is given the highest free floor the first time they are seen there, in the order you became friends, and keeps it for as long as you are friends (`floorPlan`, stored in `room_floors`): nothing that happens later moves a room, not who played today and not who else came or went. A friend whose door is shut for now has no lit floor but still holds it. Friends who end it, either way or by a block, give up their floors in each other's buildings at once, and the next friend to arrive takes the gap. The ending takes both buildings' turns (the lock every room write takes) before the friendship goes, so a building being read at that moment cannot leave a floor behind: either its floor is already stored and is deleted, or the friendship is already gone when it looks. A 25th friend has no floor until one is free. Their door is still a door: the profile, the friends list and the feed's room card (`repo.rooms.doors`, every friend with an open door, read without giving anybody a floor) all lead to it.

A friend's floor looks like every other floor of the hall. Their face is in one of the building's own windows (`homeWindow`), with that window's light on: themselves when they played today on the campus clock, a dark shape when they have not. The whole floor is the door to their room. A friend who asked not to be named in the feed (`FEED.md`) is never shown as having played. Floors nobody has stay dark; no resident is invented.

**Visiting.** A friend's room is drawn where it is: on its floor of *your* building, from the same angle. Nothing is moved to make it easy to see. The storeys from that floor up to your own room go see-through instead (`Above`): their walls are left as lines, the friends who live on them as rims of light, and your own room stays at the top as a faint still picture of how it stands. None of it takes a tap, so the friend's room underneath is used as if nothing were over it. The floors below are solid and are still doors. Going from one room to another, the board glides between the two floors, at most two storeys of travel however far apart they are, and not at all with reduced motion.

The building in a visit is the visitor's, never the owner's: it holds the visitor's friends and the visitor's room. A friend's room never says who their friends are. A room that has no floor in your building (a campus door, the room of the week, a look by staff, a 25th friend) is drawn alone, with nobody at the windows.

## 2b. The hall, the block and the sky

The iPhone app draws the same thing in Swift from the same data, and a check holds the two equal cell for cell ([IOS.md](IOS.md) §1f).

**The halls.** The building is drawn as the hall its player lives in: every residence hall of the campus, and the large student buildings near it. A hall is data (`HallLook`): how many storeys, the wall and its color, the shape and beat of the windows, the wings, the roof, and what it stands on (a lawn, a street, a corner in town, the river, the woods). It is a cartoon made from what the building looks like from outside: sizes are the room's, not measured, and nothing on it is a sign, a logo or a word. A building off campus is there because students live in it, not as a partner. Halls belong to their campus's configuration (`packages/config/src/halls/`), so a campus without any uses the made-up building (`world/plain.ts`).

To add a hall: write it in the campus's file from the parts in `build.ts`, with the corner of one wing at 0, 0 (the room is cut into it), and run its test. Look at it from the picker and with the step-back key before it ships.

**Storeys.** A building has as many storeys as the real hall, 12 at most, and more when its player has friends on more floors than that: nobody loses their floor.

**The drawing** (`world/draw.ts`) is made in the page, in the room's own art cells, corner-on like the room and lit from the upper left. It is one picture made 256 cells at a time, only where the screen looks, a few milliseconds at a go, so the room can be used while it is drawn. The same hall, season, hour and weather give the same picture every time.

**The sky** is the one over the campus now (`skyAt`), from its place on the map: the sun crosses from its real sunrise to its real sunset, the moon rises, sets and wanes with the real one, and there are stars after dusk. Dawn runs from half an hour before sunrise to 45 minutes after it, dusk the other way about. The season is the campus's month: winter from December, spring from March, summer from June, fall from September. A visit has the same sky, since both rooms are on one campus. A kept room has the evening of its last day (§9c).

**The weather** is the last report of the public weather station nearest the campus, from the US National Weather Service: clear, cloud, rain or snow. The API asks at most every 15 minutes and a room never waits for the answer. An open room asks for its sky again after 20 seconds, then every five minutes and when the player comes back to it, so dusk falls and rain starts while it is open. A report over three hours old is not used, and with none the sky is clear. Snow stays on the ground until it is over 3 °C or a day has gone. Nothing about any player is sent. `WEATHER` holds one weather still for tests (`DEPLOYMENT.md`).

**Stepping back.** The key with a house on it, at the side of the board, moves the view out until the whole hall is on the screen with its block and the sky. A tap on the room, or the key again, goes back in. Once what shows is drawn, the page draws what a step back would show in its spare time, so the block is there when it is asked for and never fills in square by square.

**Where you live.** The owner picks their hall from a list by part of campus, each with a small picture of its own corner. They are asked by one key over the room until they answer; Off campus starts with the houses: four looks (a plain one, brick, yellow, three floors), for a player whose building is just a house. Only the look is kept, never a street or a number. Every part of campus ends with "Somewhere else", a plain house, for a building we have not drawn. "Rather not say" is an answer, is remembered, and keeps the made-up building. It can be changed or taken back at any time, by the **Hall** key in the Door row, which is as small as the doors beside it so that all four are whole on a phone.

**Who sees it.** The owner. And a friend who visits, once the owner has said they are 18 or over: the sheet says which of the two holds. Everyone else (a campus visitor, the room of the week, staff, a friend of a player who has not given their age) sees their own hall round the room, or the made-up one, and nothing says that a hall was left out. A hall is on no profile, list, card, count or search, and no page or answer says how many live in one. The one exception is the hall race (`CLUBS.md` §3, ADR-0056): in the first week of a semester a hall where ten or more players chose to count shows its total and how many of them there are.

**The block** (`HallLook.around`, §2d) stands round every hall that has one.

## 2c. The light

Everything in the room is lit alike, and that is what makes any twenty pieces one room: **the light comes from the upper left**. A top is bright, a face to the left is lit, a face to the right is in shade, and what stands between something and the light throws a shadow on it. Whatever is added to the room is drawn to the same light, the owner's figure included.

- **Shadows** are ink at one strength (30%) with a hard edge, never a blur, and fall to the right. A piece brings the one it throws on the floor in its drawing (`shadow`, one for each way it faces). The room lays all of a surface's shadows as one layer (`Shades`), so the floor is as dark where two cross as where one lies, and cuts them off where the floor or the deck ends. The loft shades the floor under it, the owner's figure has a shadow, and what hangs on the wall throws its own shape a cell and a half down and to the right.
- **The window** lays its light on the floor in four panes (`Beam`), in the color of the hour: pale gold by day, orange at dusk, moonlight at night. Under cloud, or on a night with no moon up, there is none.
- **The hour** is one color the whole room and everyone in it is multiplied by (`Hour`, `HOUR`): none by day, rose at dawn, deeper at dusk, violet at night. Dark stays dark and nothing goes milky. It covers the room only, never the bar or the world outside, which is already drawn in the colors of the hour.
- **Lamps.** A drawing can hold a lamp (`light`: where, how far it reaches, its color): the floor lamp, the string lights, a screen that is on. After dark the hour gives way round it in three hard rings, back to the true colors and a little of the lamp's own. A room with lamps is worth visiting at night.
- **Decorating, the light is on.** While the owner has a piece in hand, is trying something from the shop or has the row of Paint open, the hour is off their room, so a color is chosen as it is. A visitor always sees the hour.
- A room that is only a picture over another (your own above a friend's, §2a) brings no light: it would darken the one under it.

## 2d. The block

A hall does not stand in an empty field. `around` in its look is what is near it: one building beside it, two or three over the road, trees, lamps, hedges, and the road itself with its walks (`blockRound` in `packages/config/src/halls/block.ts`). Each hall at Rutgers stands with the halls of its own group, and a house stands among houses (`rutgers-blocks.ts`). Which is next to which is a sketch and not a map, and nothing in it has a name, a sign or a logo. The buildings are drawn by the same code as the hall, so they have its light, its hour, its weather and its season. They stay clear of the room and of the hall's own windows, and a small picture of a hall in the picker is of the hall alone.

**What moves** (`world/life.ts`): a red bus comes round, stops at the shelter and goes on, and a few people walk by. The people are drawn by hand and are nobody: never a player, and their number says nothing about who is here. A player who asked for less motion sees the bus at its stop and the people standing still.

The data is sent with the hall. A list of halls leaves `around` out, since a small picture does not use it.

## 3. The pieces

Four kinds of item belong to the room: `furniture`, `wall`, `floor` and `wallpaper`. They are items like any other (`ECONOMY.md`): bought in the shop for tickets, held in the locker, shown with real prices. The shelf is 20 pieces of furniture, 10 wall pieces, 4 floors and 4 wallpapers, with ten more for the party (§9a), listed in `catalog-room.ts`.

Furniture is drawn by one function. A piece is written as solids on its tiles, in sixteenths of a tile: boxes, with their edges rounded if they should be, cans, which may narrow or lie down, and balls. `iso` (`apps/api/src/platform/iso.ts`) looks at them from the room's angle, a ray to a cell, and paints what shows in one of five shades of its color: an edge that catches the light, a top, a lit side, a shaded side, a crease. A face can be painted a point at a time (`paint`: planks, a seam, a screen), and an ink line goes round the whole. It does so four times, the eye and the light going round the piece a quarter at a time, so a turned desk shows its real back, still lit from the upper left, and no side is another one flipped. Wall pieces are drawn flat, on whole tiles, in the same shades (`room-walls.ts`), and the page leans them onto the wall.

The result is ordinary pixel art: furniture is `(across + deep) * 16` cells of the room wide and at most 64 high, two of its own cells to each, in at most 36 colors a side (`FINE_PALETTE`, as many as one letter or digit can name; past that the rarest gives way to the one most like it), with the other three sides in `turns`. `validateArt` refuses furniture that names no footprint, is not as wide as its footprint, or carries sides that do not stand on the same tiles turned with it, and a shadow or a lamp out of bounds. Only `furniture` and `wall` may be finer than the room or bring a shadow or a lamp, and players cannot draw either (§9). A drawing kept or stored before there were fine ones is still drawn at a cell to a cell.

All four sides are sent to one reader: the owner, for their own room, the only place a piece can be turned, whether it is theirs or only being tried there (§5a). A visitor and a kept room get the one side that shows (`oneSide`); the shop, the locker and the market get the side it is sold with and nothing of what it does to a room (`onShelf`). A furnished room is some 300 KB of rows of cells, so the room's answers go out gzipped, about a tenth of that (`packed` in `http.ts`). On the page a drawing becomes one path to a color, worked out once however often it is drawn (`paths` in `pixels.tsx`).

Room pieces are not worn and have no slot. A piece that is listed on the market is put away first, and cannot be placed while listed.

Every piece in a room tells its owner when it was got and how: bought, earned, came with the room, or from a named drop and its place. Visitors see the piece and its name, not its history.

## 4. The starter set

A new room is given a bed, a desk, a chair, a whiteboard and a fern, free. The first four are standing; the fern is in the tray so the first thing a player does is place something. The grant is made once per account (`room:starter`).

## 5. Moving things

**Choosing.** The owner's pieces are one row along the bottom of the screen, low enough that the whole floor stays in view over it. A piece of furniture chosen from the row stands in the room at once, picked: with its middle on the tile that was tapped, or in the middle of the floor when none was, or as near as it fits (`landing`). When the floor is full it goes up on the loft, in a room that has one. A piece is never refused for its length at an edge: against a wall it is held to the wall, so the rightmost column and the front row take a two-tile piece like any other. A wall piece hangs over that tile, clear of the window and the corkboard, and a collectible takes the first free place on the corkboard. In a room with no space for it the row closes and the line says so.

**Picked.** A picked piece is lit, its footprint is lit under it and the quarter steps show on the floor round it. Then:

- Pressed and dragged, it slides over the floor a step at a time and the room under it stays still. Its footprint turns red where it does not fit, and let go there it settles on the nearest step where it does, or goes back.
- Four small keys move it one step each way, as the arrow keys do.
- **Turn** faces it the next way, about its own middle, moving it off a wall if it has to. A way it cannot face where it stands is skipped, and the line says so. The R key does the same.
- **Loft** or **Floor**, in a room with a loft, lifts it onto the deck or brings it down.
- **Put away** takes it out of the room. It is still owned.
- **Lock** sets it down. So does a tap on the piece, or on the floor beside it.

A wall piece is picked, slid and stepped the same way, along the wall and up and down it. It has no Turn.

A tap on a piece that is standing picks it up again. A piece that is not picked cannot be dragged: a drag that starts on it moves the room, so a room is never changed by looking round it.

The eraser, after the owner's pieces in the row, clears the room: it puts everything away and asks first.

Every move is one request and the server decides: the piece is owned, is a room kind, fits the surface, stands on a step, is inside the room and shares no floor with another. The page shows a slide, a step or a turn before the answer comes, sends them one at a time in the order they were made (a run of moves of one piece goes as its last), and undoes a move that is refused with those after it. While a piece is being put away nothing can be moved, so a late slide never brings it back. Two moves at once on one room are taken in turn (a lock per room).

## 5a. The shop, in the room

A piece is bought where it will stand. The row of Pieces goes on past a rule into what the shop has for a room and the player does not own, each with its price on a ticket, and so does the row of Paint. The ticket purse at the top opens the row there. The shop page still has everything (`FRONTEND.md` §9d-3); this is the same shelf, from inside the room.

- **What is on it** (`GET /api/v1/room/shop`, `forSale`): furniture, wall pieces, floors, wallpapers and collectibles that are for sale now. Not what is owned, sold out, only earned or only from a drop. What is about to leave the shop comes first, then the cheapest. A price the player cannot pay yet is dim.
- **Trying.** A tap stands the piece in the room as if it were theirs: it is slid, stepped, turned and lifted to the loft like any other. A floor or wallpaper is laid under the open row. Trying is the page's own. The server is told nothing, a visitor sees nothing, and leaving the room ends it. One thing is tried at a time, and it is never left standing: it is bought or put back.
- **Sent from the shop page** (`/room?try=<item>`, `arriving`). Something still for sale is tried where it would land. Something the player owns that is not standing is in hand there, with Lock, and is placed only when it is locked, so opening a link never moves anything. A piece that stands is picked. A paint opens its row, tried on when it is for sale. A name the room does not know opens the row of Pieces.
- **Buying.** Where a piece has Lock, one being tried has its price. Buying takes two presses unless it is free: the first asks and says what the player has and what is left after, and the key that spends is not where the first one was, so a double tap spends nothing. A price past what the player has is a key that does nothing, with how many tickets are missing in the line.
- The purchase is the shop's own (`POST /api/v1/shop/:id/buy`), charged at the shop's own price and refused when that is not the one shown, with one key per trial so a lost answer never charges twice. The piece is then placed where it was tried, as any move is. When the answer is lost and the room says the piece is theirs, it stays in hand where it was tried, with Lock in place of its price.
- The line says how many are left of a limited piece and the day a seasonal one leaves, because both are true (ADR-0015). Nothing in the room counts down, and nothing in it is sold for money.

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

A visitor's keys include the owner's Instagram as a link when they gave one and said they are 18 or over (`PROFILES.md` "Details"), to whoever may see their full profile, which a door open to the campus does not widen; a kept room shows none.

A room is reached by its owner's username: `/room/<handle>`. The doors to it are a player's profile (a Room key beside the friend button), each row of the friends list, a friend's floor in the building (§2a) and a stamp on your wall. Every door leads to the same page, which shows the room or a shut door. There is no directory of rooms; the one room of the week (§9b) is the only room shown to players who are not its owner's friends.

## 8. Visits and stamps

A visit is recorded once per visitor and room, with the first and last time. Only the owner sees the list ("Stopped by"), newest first. A visitor is told nothing about who else came.

A visitor may leave one stamp per room, chosen from six drawings (star, heart, bolt, crown, flame, snow). A stamp is a picture, not words, so there is nothing to moderate. The stamps are stuck to the short wall. The wall has eight places, four over a loft; when there are more stamps than places the last place counts the rest and opens the whole list. Everyone who can enter sees them, and a tap says who left each. The owner can take any stamp down, and can visit back from it. New stamps are also told to the owner in the feed: "3 people stamped your wall" (`FEED.md` §3a, `stamped`).

## 9. What a room is not

- Not drawn by players: the Workshop does not take room kinds yet, because furniture must be drawn from the room's one angle.
- No timers, no energy, no builders, no levels, no score, no "most visited" board.
- No chat and no comments.
- No live presence: nobody is shown as being in a room. A friend's face at a window (§2a) says they played today, not that they are here now, and the people on the street (§2d) are drawings.
- Not a page of buttons. What opens the rest of Afterclass is what was already in the room (§13), and a count on it is a stored number.

## 9a. A campus party

One party a month, a few whole campus days long (`PARTIES` in `packages/core/src/room`; the first is Snow Day, February 12 to 14, 2027).

- Every player who opens their own room on a party day is handed the party's favor, once, free. It arrives in their pieces to place where they like, and its history reads as the party's favor. Nothing is won and nothing is drawn by chance: everyone gets the same piece.
- The party's other pieces are on the shop's shelves only while it runs (`availableFrom` and `availableUntil` on the item). The shelves say so plainly, the dates are the real ones, and a piece bought then is kept for good. They do not come back (ADR-0015: a real window, never a made-up one).
- While a party is on, the owner's room has a snowflake key at its side that opens the row of pieces at what is for sale, the party's pieces first. A visitor is told nothing about it.
- The six launch pins (`col_pin_*`) are never sold: a drop hands one over, and it goes on the corkboard.

## 9b. Room of the week

Every room is up for it. There is nothing to sign up for and no switch.

- Once a week, on the first ask after Monday begins on the campus clock, one room is picked for the campus: at least six pieces standing, and not last week's room when there is another. The order is a hash of the week and the room. Nothing about it can be bought, and nobody is ranked.
- **The rooms left out** are those whose owner has already said no to being seen, or may not be shown: a door set to Nobody, a player who asked to stay out of other people's feeds, a player who said they are under 18, one with no username of their own yet, and one who is suspended (`mayBeWeek` in `packages/db/src/platform/rooms.ts`). `own.weekly` tells an owner's own page whether their room can be picked, so nobody is told their room may open when it will not.
- For that week the picked room is open to everyone signed in at its school, a friends-only door included, and they may stamp it. A block still shuts it, and it shows no Instagram a visitor could not already see on the owner's profile.
- The rule is asked again on every look, not only on Monday. An owner who sets the door to Nobody, leaves the feed or says they are under 18 takes the room out at once: its door is their own setting again, no card names it, and the week shows no other room in its place.
- Each player's Door row shows the week's room, with a star, as a key to visit it. A player with a block against its owner is shown none. The pick is stored as `room_weeks` (campus, week, room). The feed tells it once a week as a card (`FEED.md` §3a, `roomweek`), from the same pick and the same checks.
- There is still no directory of rooms: one room, for one week.

## 9c. The kept room

On the last day of classes the room is kept as it stands, under the term's name: for spring 2027 that is May 3 (`KEEP_DAYS`; a term not listed is kept on its last day).

- It is kept the first time its owner opens the room on or after that day. A room nobody opened is kept by the timed pass that follows, as it stands then. Either way once: `room_snapshots` holds one row per player and term and it is never rewritten.
- What is kept: the layout, the floor and wallpaper, each standing piece with its drawing as it was, and who stamped the wall, as rows by account (`room_snapshot_stamps`) that are deleted with the visitor's account as the live stamp is. Names are looked up when it is shown, so a block made since is off the wall, and a piece staff removed since is not drawn.
- Only the owner can look at it. A clock key at the side of the room opens the kept ones, by term; a kept room is drawn in the evening light of that day with its term at the top, nothing in it to move, and a key back to now.
- It goes when the room does, which is when the account does.

## 9d. A room shared by roommates

A household's room ([HOUSEHOLD.md](HOUSEHOLD.md) §5) is drawn by this room's scene and placed by its rules. `RoomPicture` (`room-scene.tsx`) draws any room still, inside a page; `standingTiles` stands up to eight people on free tiles, near the middle and apart. It changes nothing about a player's own room: a piece can stand in both, and it has no visits, stamps or loan.

## 10. Later

The spring plan's later parts, not built yet: a picture of the room to share, moving day each fall, and the room's cards in the feed.

## 11. Counting

The day's `room` counters (`ANALYTICS.md`): `opened` (a room was made), `placed` (a piece was set down), `visited` (a visitor came in, once per visitor and campus day), `setup` (below), `stamped`, `loan.loft` and `loan.nook`. Where and what, never who. Load-test accounts add nothing.

`setup` is the hit bar's "room setup" (`LAUNCH.md`): the owner stood a third piece of their own within seven days of joining. The starter pieces that go up with the room do not count; a piece put away and stood again does. It is written once per room (`rooms.setup_at`), on the campus day the player joined, so the bar reads it beside that day's new players.

## 12. The pages

`/room` and `/room/<handle>` follow `DESIGN.md`, and here the room is the whole screen. The iPhone app draws both itself, to the same rules ([IOS.md](IOS.md) §1g). The page covers the Afterclass bar and tabs (`.rm-game`), the room is the board, and everything else floats over it. The board is dragged to look around and pinched to zoom (the wheel, or the + and - keys, with a mouse); it opens with the whole room in view and cannot be lost off the screen. It can be dragged down to the lowest friend's floor and, in a visit, up to your own room.

Over the board:

- **Top**: for the owner, their tickets, which open the row of pieces at what is for sale (§5a). In a visit, whose room it is, which opens their profile. Nothing else: a room says the rest by being drawn.
- **Bottom**: a bar five places wide (`Dock` in `room-keys.tsx`). A key keeps its place when the keys beside it change. The owner's are **Leave**, **Grow**, **Door**, **Paint** and **Pieces**: the one used most in the right corner, the one used least beside the way out. The one key a bar is for (Lock, Buy, Stamp, Visit back) ends it on the right.
- **Leave** is always the first place, the bottom left corner, whichever way the tabs run, and goes back to the screen the room was opened from. A bar that puts something down (a piece in hand, or one being bought) has no Leave, and its first place is Turn or empty, so a second tap on Lock, Put away or Buy never walks out of the room.
- With a piece picked its own keys stand there (§5): Turn, Loft or Floor, Put away, Lock. Its name and history are in the line over them, and four step keys are above.
- A key opens one row in place of the bar, scrolled sideways, never a sheet: the room stays in view over it. The row of a thing in the room (§13) goes on to a second line instead of sideways, so none of its doors is out of sight. The one exception is the list of halls (§2b), too long for a row. The key at its right end closes it. **Pieces** has what is not in the room yet, the eraser, and the shop's; **Paint** the floors as they lie and the walls as they lean; **Door** the three doors, where you live, the room of the week and who stopped by; **Grow** the loan.
- One line over the bar, only when there is something a player needs told that the drawing cannot say (`roomLine`).
- **At the side**, under the top: the list key, "What's here" (§13), the eye key that looks under the loft, in a room that has one (§2), the kept rooms (§9c), a party (§9a), the key that steps back to see the whole hall (§2b), and the zoom keys.

| State | What shows |
| --- | --- |
| Loading | A still outline where the room will be, on the night sky, so going from room to room does not flash |
| Signed out | A shut door and a sign-in key that comes back here. A friend's link says whose room it is, with the mark the link's picture has, and says the same of a name nobody has. Every shut door stands in the hall that picture shows (`FRONTEND.md` link previews): the night's blue, the light under the door and the mat |
| Your room | The room at the top of its building, a floor under it for each friend, lit or dim, your figure, your tickets and the bar |
| A tile tapped | The tile is marked and the row of pieces opens; the piece chosen lands there |
| A piece picked | The piece and its footprint lit, the steps round it, four step keys, its name with the day it was got and how, and Turn, Loft, Put away and Lock |
| A piece under a finger | Its footprint follows a step at a time, red where it does not fit; the room does not move |
| A wall piece picked | The same, on the wall: the steps show round it and the four keys go along the wall, up and down |
| Trying a piece from the shop | It stands in the room picked, with Turn, Put back and its price; after the first press, what buying it leaves |
| The shop did not answer | The row starts with one key, Try again, and the line over it says why; what is theirs is still there to place |
| Trying a floor or wallpaper | It is laid, the row stays open, and its name and price stand on top of the row |
| No space for a piece | The line says to put one away first |
| A friend's room | The room on its floor of your building, each piece facing the way its owner turned it, the floors over it and your own room see-through above, its stamps on the short wall, and a bar with Leave, your own room, the owner's Instagram when they show it, and Stamp (six to choose from, once) |
| Looking under the loft | The deck and what stands on it see-through, the eye key lit, and what is underneath taking taps |
| A shut room | A door, the owner's card and how the room is kept |
| No such player, or blocked | A shut door, "No such room", a way on and Leave |
| The request failed | What went wrong in one line, and Try again |

With reduced motion the board does not ease between views.

## 13. What opens from the room

Your own room is the way into the rest of Afterclass (ADR-0058). Nothing is added to it: the things that were there open what they look like they would.

| Thing | What is behind it |
| --- | --- |
| The laptop, on the dorm desk | Shop, Daily, RPS, Mail. Wears the count of unread mail |
| The corkboard | Crews, Events, The Hunt, What's on, Drops, and the pins it holds. Each door is a flyer on it, in the places no pin has |
| The window | Friends, Passing, Invite, the shared room. Wears the count of friend requests |
| You | Locker, Character, Badges, Scores, Wrapped |
| The bus stop, on the street | The arcade |
| The campus board, by the stop | What's on |

- **One list** (`room-doors.ts`) says what is behind what. The page, the iPhone app (`Rules/Doors.swift`), the way back from those screens (`ways-back.ts`) and the tests read it. A feature that wants a place in the room adds a line there.
- **A tap opens a row** where the bar was, with the room in view over it. A thing with one door goes straight there. No bus is taken: the next page is there at once.
- **They cannot be lost.** With the desk put away the laptop stands on the floor (`room-laptop.ts`). Because the desk opens the laptop, its row ends with **Move**, which takes the desk in hand.
- **With a piece in hand** or one being tried, the things are only things, so decorating never opens anything.
- **No dead doors.** What's on and the shared room stand only where the server says they are on (`own.doors`).
- **Counts are stored numbers:** unread mail from the account, friend requests from `own.doors.requests`. Nothing else is counted.
- **Found by looking.** Every few seconds one of them catches the light, in turn. Not with less motion.
- **"What's here"**, the list key at the side, is every door by name. A screen reader gets the same from each thing's own label ("Laptop: Shop, Daily, RPS, Mail, 3 unread").
- A friend's room, a kept room and a room drawn over another open nothing.

The budget is a second and a half from the tap on a door to its page standing, on a phone-sized window in the browser suite.

## 14. Tests

- `apps/api/src/platform/room-rules.test.ts`: the grid, its quarter steps and footprints, turns (what a piece takes facing each way, turning about its middle, sliding to where it fits), what stands under the loft, the floors of a building (a friend who stays is never moved), the window's clock, entry, loans, what the shop has for a room, and every catalog piece against the art limits, furniture from all four sides, all at one fineness, each with its shadow, and lamps only in what gives light.
- `apps/api/src/platform/iso.test.ts`: the angle furniture is drawn from, its five shades and where each falls, round solids, painted faces, its four sides (each what the piece built a quarter round would be), the shadow and the lamp on every side, the limit on colors, and what a fine drawing, one that turns, one with a shadow and one with a lamp have to be.
- `apps/api/src/platform/http.test.ts`: a big answer packed for whoever takes gzip, and as it is for whoever does not.
- `apps/api/src/__tests__/platform-room.integration.test.ts`: the starter set, moves by quarters and turns and their refusals, who is sent every side of a piece, entry and blocks, visits, stamps, who is shown a hall and who is not, friends' floors (kept across days, shut doors, a friend leaving and a block, and an ending that waits its turn while a building gives a floor), the feed's room card for a friend past the last floor, a visit drawn in the visitor's own building, the shop inside the room (what is on it, bought once at the price shown, then placed), the loan from first earning to paid off.
- `apps/web/src/platform/room.test.ts`: what the page works out for itself: where a tile and a piece are drawn facing each way, what is in front, where a chosen piece lands, a slide under a finger on the floor and the wall, a move shown before the server answers, something from the shop being tried, what the room opens with when the shop page sent it, the camera's limits and reach, the storeys friends get and what goes see-through over a visit, the glide between floors, when the loft is looked under, the tray and the line.
- `apps/web/src/platform/room-places.test.tsx`: what each thing opens and says, its count, the flyers, the laptop on the floor, the list, and that nothing opens in a friend's room or with a piece in hand.
- `apps/web/src/platform/native-room.test.ts` with `apps/ios/Checks/Room*.swift`: the iPhone app's room against this one, rule by rule and line by line, an evening of decorating against a made-up server, fingers on the glass, and its finished pictures by number.
- `apps/web/src/platform/room-light.test.tsx`: a drawing's paths, shadows as one layer cut off at the floor's edge, the window's panes on the floor, the hour and the rings of a lamp, the light on while decorating and none from the room above a visit, the window and corkboard for every season and hour, and the owner's shadow under their soles.
- `apps/web/src/platform/room-door.test.tsx`: what a room's door says to someone who is not signed in.
- `apps/web/src/platform/room-keys.test.tsx`: where every key of the bar sits (Leave first, none beside a piece in hand, Spend never where Buy was) and what each row holds.
- `apps/api/src/platform/sky-rules.test.ts`: sunrise, sunset and the moon against published times, and the weather from a report, a silent station and an old report.
- `packages/config/src/halls.test.ts`: every hall against what the page can draw, the block round each, and the houses. `apps/web/src/platform/world/world.test.ts`: the drawing has no seams, differs by hall, season, hour and weather, and has a window for a friend on every storey; where the sun and moon stand; what falls.
- `scripts/e2e-platform.mjs` walks the room in a browser, a purchase and every door in it included; `scripts/e2e-layout.mjs` checks both pages for fit and that Leave is in reach; `scripts/look/flows.mjs` photographs the rows, a piece picked and a piece being tried.
