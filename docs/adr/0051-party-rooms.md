# ADR-0051: Party Rooms: Several Phones Join One Room by Its Code

- **Status:** **Accepted** · **Date:** 2026-12 · **Deciders:** Product owner (2026-12-25: games several phones in one room play together) · **Linked docs:** ADR-0015, ADR-0026, `docs/PARTY.md`, `docs/NON_GOALS.md` (`NG-CHAT`), `docs/API.md`, `docs/DATABASE.md`, `docs/PRIVACY.md`

## 1. Context

The owner asked for games that a group in one room plays together, each on their own phone. Every game on Afterclass so far is played alone or against one opponent, and each keeps its own state. A group game needs something none of them has: a set of phones that agree on who is present and see the same thing within a moment.

Three facts shape the answer. A web page on an iPhone cannot find nearby phones (Safari has no Web Bluetooth), so a page cannot join by nearness. `NG-CHAT` forbids chat and names "live room" as a backdoor to it. And some players are under 21, and some under 18.

## 2. Decision

1. **A room is joined by a four-letter code or a QR of its address.** No nearness is read. The iPhone app may later find rooms nearby in native code; the code stays the way in on the web.
2. **One room model for every group game.** A room is a small state machine in `@quad/core` (`party.apply`), stored as one row and changed only under its lock. A game plugs in through one interface (`PartyGame`) and is pure. The room, not the game, owns who is present, who is host and when things are sent.
3. **Each phone is sent its own picture** over server-sent events after every change. A game decides per player what is shown, so a secret stays on the server.
4. **Nothing typed crosses a room.** A room carries taps, votes and moves a game defines, and one fixed wave. It carries no text a player wrote, so it is not chat and `NG-CHAT` is not amended. A game that needs free text needs its own ADR.
5. **Usernames and avatars only**, players of one campus only, signed in only. A block between two players hides the room from the one arriving. The host can remove a player.
6. **A new cadence, `open`,** in the games registry: on every day with no week, round or daily reset. Rooms are off until an operator enables them.
7. **Nothing is kept.** A closed room and its member rows are deleted a day after it closed.
8. **Each game has a switch of its own.** The first is Order Up (`docs/KITCHEN.md`); it and the room ship switched off. The room's tests play a test-only game through the real routes.
8a. **A phone that goes dark keeps its seat for 20 seconds**, then the game goes on without it. Things that cross phones name the one phone they are on, and a throw is one step on the server, so none is ever lost or doubled.
9. **No alcohol in the product.** The games a room carries are written to need none.

## 3. Consequences

+ Every group game gets joining, presence, a host, removal, deadlines and live sync from one tested place.
+ A join shows on the other phones in tens of milliseconds on one node (measured in the integration test).
+ No new moderation surface: there is nothing to report in a room but a username, which already has its own rules.
− The streams are held in one API process. A second node needs the fan-out moved to Redis.
− A code can be guessed: 160,000 codes, 30 tries a minute per account, same campus only. A guesser reaches a door that shows a host's username and a count, and can sit down; the host can remove them.
− Every move is one write under the room's lock. That suits games of taps and throws; a game that steers many times a second needs a faster path.

## 4. Alternatives considered

- **WebSockets on the Quad socket.** Rejected: that socket is per canvas and broadcast-only, and a room needs a different picture per player.
- **Peer-to-peer between phones (WebRTC).** Rejected: the server could not decide a result, and it fails on many campus networks.
- **Nearness by Bluetooth or the same Wi-Fi.** Not possible from a web page on an iPhone; left to the app.
