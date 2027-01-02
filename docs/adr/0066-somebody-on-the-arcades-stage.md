# ADR-0066: Somebody Is Always on the Arcade's Stage: the Player's Own Character, Whatever Is Said

- **Status:** **Accepted** · **Date:** 2027-01 · **Deciders:** Product owner (interface overhaul, 2027-01-01) · **Linked docs:** ADR-0021, ADR-0022, ADR-0023, ADR-0061, `docs/FRONTEND.md` §4 (the arcade) and §9i, `docs/IOS.md` §1j, `docs/TESTING.md` §5.2, `docs/SPONSORS.md`

## 1. Context

The owner asked that the arcade's hero always show the player's character: it did with Quad on the stage, and then not always.

What was there. On the site the character was a face at the end of a band over the games, and only while the server had something to say (ADR-0021). In the iPhone app the whole of them stood on the panel's edge when Quad was on the stage and the note was about Quad; for any other game, and for an offer, they were a face in a band under the panel. With nothing to say there was nobody, on either. A visitor never saw a character at all.

One rule was already there and stays: "NO_ACTION renders as nothing: no card, no placeholder, no prompt" (ADR-0021, decision 2). A character who is always on the stage must not become the prompt that rule forbids.

## 2. Decision

1. **Somebody stands on the stage whenever a game is on it.** A signed-in player's own character, whole. A visitor gets a grey stand-in, the outline first run already draws for somebody not known yet. They stand at the near end of the game's card (the panel, in the app) with their soles behind its top edge.
2. **The figure is not the decision's card.** With NO_ACTION they say nothing: no bubble, no key, no room kept for one. They idle, and blink unless less motion was asked for. ADR-0021's rule stands as written. A figure with nothing to say is not a link, and a figure with something to say is never a second stop for a keyboard or a screen reader: the bubble is.
3. **What the server says is said from the stage, for any game on it.** One bubble beside the character, and the bubble is the key. Quad's notes are said only where there is a Quad to send the player to, as before. A next step in another game (ADR-0065) is one of these notes and needs no Quad: the game's name stands small over its line, and the bubble leads to where the server says the step is played. A stand-in says nothing, ever.
4. **An offer (ADR-0023) says who it is for on a strip in its room's color**, from one edge of the stage to the other, under its bubble. Its words are unchanged.
5. **Quad Pulse's places (ADR-0022) stand off the stage.** The character says the line and it has no key. Each place is a key of its own: under the game on a phone and a tablet, in a row across the page on a laptop, in the panel in the app.
6. **A sponsor's line is never put in the character's mouth.** It keeps its labelled ticket over the games ([SPONSORS.md](../SPONSORS.md)).
7. **While the page loads, a returning player is never shown a stranger.** A request that came with a session (in the app: a phone somebody has been through first run on) keeps their place on the stage, empty, until the account is read, and nothing on the stage moves when they take it. A request with no session draws the stand-in at once.
8. **The art makes room.** Quad's mural is behind them and gives nothing up. A drawn scene, or a cover propped up, moves over by the character's column, so they never stand on the art. What is said never lies over a scene either: on the site it has a row of its own between the art and the card; in the app, where the stage is one picture, the scene or cover stands on what is said and the stage grows only by what is missing to keep it under the bar's keys (`StageFit`, `Rules/Lineup.swift`), while Quad's board runs on behind the bubble. They also stay clear of the line in the mural's corner that names a real war (ADR-0061).
9. **No stage, nobody.** In a week with no game on a stage there is nothing to stand on, and the note keeps its band over the games.
10. **One rule, two drawings.** Who stands, what is said and what stays off the stage is one pure function on the site (`stand()`, `apps/web/src/platform/on-stage.ts`) and its mirror in the app (`StageStand`, `Rules/Lineup.swift`), held together by cases written from the site's code and worked out again in Swift.

## 3. Consequences

+ The player's character is on the arcade every time it opens, and it is the same drawing on the site and in the app.
+ The game's key stays where it was yesterday. A note no longer opens a band over the games and pushes them down: it is said inside the stage, and Quad's stage, whose mural is behind everything, keeps its height for it on every phone from 360px wide.
+ A visitor sees, before being asked for anything, that an account comes with somebody.
+ One place says everything the stage can say, so the site and the app cannot drift apart without a test failing.
− A character with nothing to say is still the player looking out of the page. It must never grow into a nudge: no idle lines, no counts, no asking face. The tests hold the idle figure to a drawing and nothing else.
− On a phone a scene that is not Quad's is narrower by the character's column, and so shorter.
− An offer makes the stage taller than its game's scene by a strip and a bubble.
− A next step in another game is a sentence where our own notes are three words: on a phone its bubble is up to four lines under the game's name. In the app a stage with a scene on it grows by what is said, so on a short phone a long line moves the panel down while it is said.
− A returning player whose session has ended sees an empty place for a moment, and then the stand-in.
− The figure stands on the card's top edge, so it moves with it. The card grows by its live line when that arrives after the page, as it did before; now somebody is standing on the edge that moves.

## 4. Alternatives Considered

- **Keep the band and add an idle figure to the stage:** rejected. The player would be on one screen twice, and the band would still push the games down.
- **A mascot instead of the player:** rejected. The ask was for the player's own character, and a house mascot saying the note would be the house talking where ADR-0021 has the player's own side speaking.
- **Draw a returning player from a copy of their look kept in the browser:** rejected. It is one more place a player's data is kept, and it is wrong the moment they change their look on another device. The kept place costs a moment instead.
- **Greetings or tips while idle:** rejected by ADR-0021, decision 2. A line with no decision behind it is a prompt.
- **A stand-in that asks a visitor to sign in:** rejected. The bar already has that key, and a figure that talks to a stranger is a prompt too.
- **The sponsor's line in the bubble:** rejected. An ad is labelled and is never said in the player's voice.
- **The figure as its own key beside the bubble:** rejected. Two stops for one destination; a pointer may still press the figure.
