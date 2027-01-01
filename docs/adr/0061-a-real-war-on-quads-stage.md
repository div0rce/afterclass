# ADR-0061: A Real War on Quad's Stage: Painters Who Wait Their Turn, or the Campus's Own Placements

- **Status:** **Accepted** · **Date:** 2027-01 · **Deciders:** Product owner (Quad's art, 2027-01-01) · **Linked docs:** ADR-0015, `docs/FRONTEND.md` §4a, `docs/IOS.md` §1i, `docs/GAMEPLAY.md`

## 1. Context

The art on the arcade's stage was a collage: whole drawings appeared on an empty board and were sometimes drawn over. The owner asked for "a real pixel war". `docs/FRONTEND.md` §4a held the stage to a simulation that is never canvas data, because a picture that looks like the campus's board and is not would be a claim the product cannot keep.

Two things can be shown honestly: a war fought by the game's own rules that claims to be nobody's, and the campus's own board.

## 2. Decision

1. **Where the campus's own board has enough on it, the stage plays its last placements again.** Enough is six cells in ten painted and 400 placements; at most the newest 3,000 are played, in half a minute, and then the finished board stands a moment.
2. **It says so, and only then.** "Your campus: the last 2,900 pixels", with the real number. The made-up war has no such line, no count, no names, and is never called live.
3. **The server decides** (`GET /quad/war`). It sends cells and colors: nobody's name, and no times. It is the reader's own campus or none: a visitor whose campus is not known gets the made-up war.
4. **What a moderator took off the board is not shown again.** A cell that was ever rolled back stands still, as it is today, and a rollback makes a new replay at once.
5. **The made-up war is played by Quad's rules.** 1,500 painters, one pixel at a time, none sooner than the shortest cooldown, in Quad's own colors. Every painter is on a side that builds, defends or raids. Nothing is ever put up whole, and the board is hours old and full when the page opens. Nothing on it is a pattern nobody drew: there are drawings and a swarm that paints black, and the ground between drawings is what older ones and the fights over them left.
6. **One war to a visit.** Nothing is put up until it is known which it is, for two seconds at most, so a made-up war never turns into a real one in front of somebody.
7. **The site and the iPhone app fight the same war**, held to each other pixel for pixel.

## 3. Consequences

+ The art is the game: what a visitor sees is what Quad looks like in use.
+ A busy campus sees itself. A quiet one is not made to look busy.
− A board is shown a few minutes late, since a replay is kept for five.
− The rules live twice, in TypeScript and in Swift. A test fails when they part.
− The opening costs a browser about a third of a second of work, done in pieces between frames.

## 4. Alternatives Considered

- **Keep the collage and add more drawings:** rejected by the owner. Whole drawings are what made it look fake.
- **Always show the real board:** rejected. A new campus's board is empty, and an empty stage is the worst first look at the game.
- **Show another campus's board to a visitor:** rejected. It is theirs, and the page would have to say whose.
- **Mix made-up pixels into a real board:** rejected. Nobody could say which were real (ADR-0015).
- **A video of a war:** rejected. It is the same every time, and weighs more than the code.

## 5. When to Look Again

- Boards much larger than 256 cells a side, where a replay is no longer a small answer.
- A player asks for their pixels to be left out of the replay.

## Document Control

- **Path:** `docs/adr/0061-a-real-war-on-quads-stage.md` · **Acceptance:** ☑ no painter places twice inside the cooldown (`pixel-timelapse.test.ts`) ☑ the replay ends on the board as it stands and names nobody (`quad-war.integration.test.ts`) ☑ a rolled back cell is never in it ☑ the app's wars match the site's (`apps/ios/Checks/MuralChecks.swift`) ☐ the real board on a real iPhone.
