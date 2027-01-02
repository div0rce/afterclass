# ADR-0067: The Whole of Valentine Is a Dating Sim

- **Status:** **Accepted** · **Date:** 2027-01 · **Deciders:** Product owner (2027-01-02: the whole thing is a dating simulator, not one day of it) · **Linked docs:** `VALENTINE.md` §3, ADR-0036, ADR-0015 · **Supersedes:** ADR-0054

## 1. Context

Valentine was thirteen days of short card games, one day that was a date on the campus bus (ADR-0054), and a short survey for whoever came late. The owner had asked for a dating sim that finds your match by how you play it, with no questionnaire anywhere. What was built was mostly questionnaires with a theme.

## 2. Decision

1. **One story, fourteen scenes.** The cards, their four pictures and the survey are gone. Every question the matcher needs is something that happens with one person over two weeks: a ride, a text, a fight, a sick day, an offer far away.
2. **The engine does not change.** Each moment is a card of the bank and each choice an option of it, so a pool is paired exactly as before. The first moment of each day is the one the old survey asked, with its id and the places of its options kept.
3. **What ADR-0054 settled for one ride holds for all of it:** a choice is a meaning said for each of two sides, which side a player gets is not about them, a scene is stored whole and once, nobody real is in it, no clock answers for a player, nothing of it reaches the feed.
4. **The player picks who it is with**, out of nine drawn adults, three for each answer to who they are into. The pick is stored so the story is with the same person on every phone. It is never compared and never shown: who somebody finds good-looking in a drawing says something about them, and a match was not told it would be.
5. **Coming late is a shorter story, not a form.** The short version is the fourteen key moments in a row, in their own places, with what comes of each.
6. **Hearts only fill.** They show how much of the story reached out. A player who keeps their distance has fewer and is told nothing is wrong with that; the match is with somebody who played alike.
7. **The match is the last scene.** On the fourteenth the seat beside the player holds their real match's character, not a diagram of a heart.

## 3. Consequences

+ A player meets one thing, learns it once, and is never asked to fill anything in until they choose to join.
+ Every day can be played again from the other side at no cost to the server.
− `BANK_VERSION` is 3. A trial season that was open across this change keeps its key answers and drops the rest, which the engine passes over.
− The words are most of the game, and they are written for one campus life: changing one that is a choice is changing what an answer means.
− A day left halfway was never sent, so it starts over. The page says so before it lets go.

## 4. Alternatives Considered

- **Keep the cards and add more dates:** rejected. It is what the owner had just said no to.
- **Branch the plot on what was done:** rejected for now. Two players have to have met the same moments to be compared. Earlier choices change how later moments open and end instead.
- **Match on who was picked from the cast:** rejected (rule 4).
