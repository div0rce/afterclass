# ADR-0054: The Date on the Bus: One Story, Two Seats, and Only the First Ride Counts

- **Status:** **Superseded by ADR-0067** (the whole game is the story now; rules 2, 3, 4, 6, 7 and 8 carry over to it) · **Date:** 2027-01 · **Deciders:** Product owner (asked for the game, 2026-12-31) · **Linked docs:** `VALENTINE.md` §3a, ADR-0036, ADR-0015

## 1. Context

The owner asked for one of Valentine's games to be a dating sim: you look up on the campus bus, someone stunning is across from you, and how you play it is matched with how the other person played the same ride from their side. The matcher compares cards answered the same way and knows nothing of stories or sides. Players will also want to see the other endings.

## 2. Decision

1. **The ride is eight cards of the bank**, in place of day 10's five. The day's survey card stays and is the first moment, so the short survey still asks fourteen things and the engine is not touched.
2. **A choice is a meaning, said once for each seat.** Both seats are columns of one table, so neither can have a choice the other lacks, and the stored answer carries no trace of the seat.
3. **Which seat a player gets is not about them.** It comes from a hash of the account and the season, never from gender or who they are into.
4. **A ride is stored whole, once.** One request carries all eight choices. The first finished ride stands, and later ones are not sent. Storing it a moment at a time would let a player mix two rides, or see an ending before deciding what counts.
5. **Who a visitor to the ride is into stays on the page**, unless they joined and said so there. It picks a drawing and nothing else.
6. **Nobody real is in it.** The six people are drawn for it. No player, character or name of a player is ever the person across.
7. **No clock answers for a player.** These answers pick a match, so a pause never becomes one.
8. **Nothing about it reaches the feed.** Other games make a story for it; a ride would say who is playing Valentine (ADR-0036, rule 5).
9. **It has no switch of its own.** It is one of Valentine's days and is on when Valentine is. A bank with the day missing would leave the survey a card short.

## 3. Consequences

+ A player who rides and one who only did the survey are compared as before, on what both answered.
+ A replay costs the server nothing.
− `BANK_VERSION` is 2: four cards of day 10 (hobbies, texting, how it starts, the wedding) are gone. A trial season that was open across this change keeps any answers to them, and the engine passes over them.
− A ride lost to a closed tab was never sent, so it has to be ridden again.
− How a ride ends shows nothing about a match, and the page does not pretend it does.

## 4. Alternatives Considered

- **A matching of its own for the ride:** rejected. Two scores would have to be weighed against each other, and the engine already rewards steady agreement over more cards.
- **One seat for men and one for women:** rejected. It leaves out everyone it does not describe, and it would tell the engine nothing.
- **Count the best or the last ride:** rejected. By then a player is choosing endings, not answering.
- **A player's own character across the aisle:** rejected. It would put someone in a romance they did not agree to.
