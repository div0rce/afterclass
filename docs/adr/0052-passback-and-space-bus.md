# ADR-0052: Pass It Back and Space Bus: Secrets on Phones in the Open, and One Sky over Many

- **Status:** **Accepted** · **Date:** 2027-01 · **Deciders:** Product owner (2027-01-01: an exam to cheat on with secret roles, and a spaceship that flies from one phone to the next) · **Linked docs:** ADR-0015, ADR-0051, `docs/PASSBACK.md`, `docs/SPACEBUS.md`, `docs/PARTY.md`

## 1. Context

The owner asked for two games for phones lying together on a table. One has secret roles, and the phones it is played on lie face up where everyone can see them. The other moves all the time, and ADR-0051 says that a game which steers many times a second needs a faster path than one write for each move.

## 2. Decision

1. **A role is kept by the server and by the screen.** A phone is sent its own role and nobody else's. Its page shows it only under a held finger, and every other pixel is the same for every role.
2. **Accusing is part of the game, and only of the game.** A vote names a seat for 25 seconds. Nothing of it is kept after the room closes.
3. **Nobody is out of the game.** A caught player still passes things on; a bus is back in five seconds.
4. **Space Bus is the same arithmetic on both sides.** The sky is a pure function in whole numbers in `@quad/core`. The server runs it on every move and every second; a page runs it between two pictures. A page sends a turn, never a place.
5. **No faster path yet.** A page sends at most one turn each 150 ms and only the newest. Eight phones steering at once stay well inside the room's lock (measured in the integration test), so the room keeps one way to change.
6. **A seat nobody has is flown by a Computer that says so** (ADR-0047).
7. **Both ship switched off,** each with its own switch.

## 3. Consequences

+ A glance at the next phone gives nothing away, and a test holds the page to it.
+ Any number of steers, late or lost, leaves one sky, the server's.
− On a slow connection another player's bus can jump a little when a picture corrects the guess.
− A player who reads the traffic of their own phone in Space Bus learns nothing they cannot see on the table. In Pass It Back they learn only their own role.

## 4. Alternatives considered

- **The pages agree among themselves where a bus is.** Rejected: a page could then say it was not hit.
- **Show the role on the first screen.** Rejected: the phones are being laid side by side at that moment.
- **A role is read on one shared screen with eyes closed.** Rejected: slow, and one person has to run it.
