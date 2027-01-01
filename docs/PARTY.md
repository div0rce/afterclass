# Party Rooms

Several phones in one room, on one table. One player opens a room and its code is on their screen; the others scan it or type it, and every phone shows the same table within a moment. A game played in a room plugs into it (§6). **No game ships with the room yet**: this is the part every such game needs first (ADR-0051).

Code: rules in `packages/core/src/party/`, routes, the live stream and the timed passes in `apps/api/src/platform/party.ts`, storage in `packages/db/src/platform/party.ts`, the pages in `apps/web/src/platform/party.tsx` (`/party`, `/party/[code]`).

Rooms sit behind their registry entry (`party` in `@quad/config` `GAMES`, cadence `open`: on every day, with no week and no round). Until an operator enables it (`{ "party": { "enabled": true } }` in `AFTERCLASS_GAMES_FILE`) every route answers 404 and the timed passes do nothing.

## 1. A room

1. A signed-in player opens a room and is its host. The room gets a **code of four letters** drawn from `BCDFGHJKLMNPQRSTVWXZ`: no vowels, so a code never spells a word, and no letter that reads as another across a room. Two open rooms never share a code; a closed room's code can be used again.
2. The room's address is `/party/CODE`. The host's screen shows the code and a QR of that address. A typed code is read whatever its case.
3. A room holds at most 12 players (`MAX_MEMBERS`).
4. **Only players of the host's campus** can find a room. To anyone else, and to a wrong code, the answer is the same 404.
5. Nothing in code names a campus.

## 2. Who is in it

1. A player who is signed in and not yet in the room sees its **door**: the code, the host's username, how many are in it and whether a game is on. No other player is named at the door.
2. Joining is one tap. A player in the room sees every member by **username and avatar only**: never a real name, an email, a phone number or an account id.
3. A player who blocked a member, or is blocked by one, is told the room does not exist.
4. The host can remove a player. A removed player cannot come back to that room and is told what a wrong code is told.
5. Anyone can leave. When the host leaves, the player who joined next is the host. When the last player leaves, the room closes.
6. A member whose account is deleted leaves the room with it: the host passes on, and a game in play drops them.
7. In the lobby a player can **wave**: a tap on their own phone that wiggles it on every screen. A wave is one fixed signal with no content. It is sent to the phones in the room and stored nowhere.

## 3. Closing

1. A room everyone left is closed at once.
2. A room nobody has changed for two hours (`IDLE_MS`) is closed by a pass that runs each minute. Looking at a room is not changing it.
3. **A closed room and who sat in it are deleted a day after it closed** (`KEEP_MS`), by the same pass. Nothing else records who was in a room together.

## 4. Staying in step

1. Every change to a room (a join, a leave, a move) is made under the room's row lock and adds one to its `seq`. Two moves at the same instant are applied one after the other, never lost.
2. A member holds one stream open (`GET /api/v1/party/rooms/{code}/stream`, server-sent events). After each change every phone is sent **its own picture** of the room (`RoomView`), because a game may show each player something different. A frame with an older `seq` than the page holds is dropped.
3. A phone whose stream drops reads the room again and reconnects. A member's phone is drawn lit while their stream is open and dark while it is not.
4. A game's deadline is stored on the room. A pass that runs each second settles every room whose deadline is due, so a round ends on time whether or not anyone taps.
5. The streams are held in the API process. Production runs one API node; a second node needs the fan-out moved to Redis first.

## 5. Storage

1. `party_rooms`: one row per room. Its campus, code, `seq`, the state (host, members in the order they joined, removed players, the game in play, how the last game ended), the next deadline, when it was last changed and when it closed.
2. `party_members`: one row per player in an open room, so "the rooms I am in" and "is a blocked player in here" are indexed reads. The rows go when the player leaves, with the room, and with the account.
3. Both tables empty themselves (§3.3).

## 6. Games

1. A game is one object that meets `PartyGame` (`packages/core/src/party/index.ts`): `start`, `move`, `tick`, `drop`, `deadline`, `view`, `results`. It is pure: no clock, no I/O, and anything random comes from the seed it is started with.
2. The host starts a game from the lobby when the room has as many players as the game needs. The players of a game are the members at that moment; a player who joins later watches until the next one.
3. **The server decides.** A move is checked by the game on the server; a refused move changes nothing. `view` decides what each player may see, so a secret never reaches a phone that should not hold it.
4. A game ends by its own rules, or when the host stops it. Its results (username, score, place) stay in the lobby until the next game starts.
5. A room game pays no tickets and has no entry price (ADR-0015).
6. The shipped table (`party.GAMES`) is empty. The tests play a test-only game (`apps/api/src/__tests__/party-game.ts`) through the real routes.

## 7. What a room never carries

1. **No typed text.** Nothing a player types is shown to another player: no chat, no names for rooms, no free answers (NG-CHAT stands; ADR-0051).
2. No real names, no location, no contact details.
3. No way to find a room except its code: there is no list of rooms and no search.

## 8. Limits

Per player: 10 rooms opened an hour; 30 looks at a door or joins a minute; 60 other changes a minute; 600 game moves a minute; 40 waves a minute; 30 streams opened a minute.

## 9. Tests

- Rules: `apps/api/src/platform/party-rules.test.ts` (codes, joining, leaving, removal, a game from start to results, secrets, deadlines, a dropped player).
- Routes, storage and the stream against Postgres: `apps/api/src/__tests__/platform-party.integration.test.ts`.
- Page helpers and the stream reader: `apps/web/src/platform/party.test.ts`.
- Two phones in a real browser: the party section of `scripts/e2e-platform.mjs`; both pages are walked for fit by `scripts/e2e-layout.mjs`.
