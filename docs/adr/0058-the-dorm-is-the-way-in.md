# ADR-0058: The Dorm Is the Way In: Things in the Room Open the Rest, and a Block Stands Round the Hall

- **Status:** **Accepted** · **Date:** 2027-01 · **Deciders:** Product owner (the overhaul, 2027-01-01) · **Linked docs:** ADR-0015, ADR-0037, `docs/ROOM.md` §2b, §2d, §9, §13, `docs/FRONTEND.md` §9c, §9d-3, `docs/PROFILES.md` §5b, `docs/IOS.md` §1a, §1f, §1g

## 1. Context

Everything that is not the feed or a game stood on one page, You, as a wall of 17 keys. The owner asked for the clutter to become something the dorm does, for the shop to be easy to find, for a profile that looks like one, and for the block outside to look like somewhere people live, a house off campus included.

`ROOM.md` §9 said what a room is not: no timers, no score, no chat, no presence. A room full of doors could break each of those by accident: a badge that nags, a count made up to look busy, a street of fake residents.

## 2. Decision

1. **What opens things is already there.** The laptop on the desk, the corkboard, the window and the player's own figure. No new furniture, no buttons over the room. Out on the street the bus stop opens the arcade and the campus board opens What's on.
2. **They are part of the room.** None can be sold or lost. A player who puts the desk away has the laptop on the floor.
3. **One list of doors** (`room-doors.ts`). The page, the iPhone app, the way back from each screen and the tests are all written from it.
4. **No dead doors.** A door whose feature is off for the campus is not drawn, and the server says which are on.
5. **A count is a stored number or nothing.** Unread mail on the laptop, friend requests at the window. Nothing else wears one, and nothing counts down.
6. **Found without being taught.** Each thing catches the light in turn, one small glint at a time and none for a player who asked for less motion. One key, "What's here", lists every door by name, for anyone who would sooner read.
7. **Only your own room opens anything.** In a friend's, the same things are only things. A kept room opens nothing.
8. **Addresses do not change.** Every page is where it was, every link still works, and no bus is taken for a door: what a tap opens is there at once.
9. **Purse, flame and bell stay in the top bar.** They are looked at, not gone to.
10. **You is your profile,** the page everybody else sees, room on top, edited where it stands. Settings, the staff desk and signing out are behind one gear.
11. **One shop.** What tickets buy, what money buys, resale, the workshop, Afterclass+ and the locker are counters in one row, each at its own address.
12. **The block is drawn from the same parts as the hall.** Each hall stands with the halls of its own group and a few campus buildings over the road. It is a sketch and not a map, and it has no names, signs or logos.
13. **People on the street are nobody.** A few drawn students walk by and a bus comes round. They are never a player, and how many there are says nothing about who is here.
14. **A house is a hall.** A player who lives off campus picks one of a few kinds of house. In the hall race all houses count as one place, so a kind of house is never a small group.

## 3. Consequences

+ A new feature needs a place in the room and one line in a list, not a new key on a wall.
+ The room is a reason to open the app on a day with nothing new to play.
− Tapping the desk no longer picks it up. Its row has a Move key for that.
− A player needs two taps from the room for most things, as from You before.
− Every hall's picture has more in it to draw. It is still made a slice at a time.

## 4. Alternatives Considered

- **A floor of its own under the room, with a vending machine, lockers and a trophy case:** built, shown to the owner and taken out the same day. It put a made-up place between the player and their friends' floors.
- **Friends at windows of their own design:** rejected by the owner. A friend's face is in the building's own window.
- **Buttons floating over the room:** rejected. It is the wall of keys again, on top of a nicer picture.
- **Chat or a guest book on the corkboard:** rejected. `ROOM.md` §9 stands.
- **A real map of each block:** rejected. It would say where somebody sleeps more closely than a hall does (ADR-0037), and need somebody else's map.
