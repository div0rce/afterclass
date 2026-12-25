# ADR-0036: Valentine Matches Only Those Who Join, Shows a Match What They Chose, and Is Deleted

- **Status:** **Accepted** · **Date:** 2026-12 · **Deciders:** Product owner · **Linked docs:** `VALENTINE.md`, `NON_GOALS.md` (`NG-DM`), `PRIVACY.md` §1, `SECURITY.md` §15a, ADR-0015

## 1. Context

The owner asked for a Valentine's matcher: daily themed games that ask what a long survey would, one short survey for a player who comes late, the pairing engine from an earlier project with its fault fixed, and a match who is handed a way to reach out. To do that the platform has to hold something it holds nowhere else: who a player is into. It also hands one player's contact to another, which nothing else here does.

## 2. Decision

1. **Playing and joining are two things.** A card answered is stored so it can count later, and enters nobody. A player joins on screens of their own, which ask who they are, who they are into and what their match may have, in those words. The server refuses an entry that does not carry the player's word that they were shown where the contact goes.
2. **Nothing about attraction is inferred.** It is asked, or it is not known.
3. **A match sees four things**: the username with the character it always comes with, the one contact the other player chose, how many cards both answered alike, and up to three picks both made. The room says so before joining. The contact is read fresh each time, so a block, a suspension or leaving takes it away at once.
4. **18 and over**, checked on the server at every step and once more when pairing.
5. **It is used for the match and nothing else.** No feed card, no push, no profile line, no board, no offer, no experiment, and no play recorded: the feed and the streak read plays, and a play would say who is in it.
6. **No match is a real answer.** The engine has a floor and the room gives the engine's own reason. Nobody is given a match that was not made (ADR-0015, rule 1).
7. **It is deleted.** Every answer, entry and pair goes the day after the season ends, by a pass that needs no one to remember it, and a player's own go at once when they leave or delete their account. The counts of a run stay and name nobody.
8. **Staff see counts only.** The desk's route returns no names, so a moderator cannot look up who joined.
9. **`NG-DM` stands.** No message passes through Afterclass and no player can choose who gets their contact or whose they get. The hand-over is between two players who both asked for it, once, and never from a profile.
10. **Off by default.** An operator turns it on, and can move the season to other dates to try it on a test site.

## 3. Consequences

+ A leak or a curious insider after February finds nothing: the rows are gone.
+ The daily games can be played by someone who wants no match.
− There is no "last year's match" and no way to answer a question about one after the season.
− A report about a match has the reporter's words and the handle, not what the match's room showed. A moderator who needs the contact has to ask for it.
− Deleted rows can stay in database backups for about three weeks, like everything else that is deleted (`PRIVACY.md`).
− Without a push, a player has to come back on the fourteenth to see their match.

## 4. Alternatives Considered

- **Enter everyone who plays.** Rejected: it would match people who never asked to be, on the most private thing the platform holds.
- **Show the match a profile, or open a chat.** Rejected: a chat is a product of its own to moderate, and the owner asked for a way to reach out.
- **Always give everyone somebody.** Rejected: it means telling a player that a poor match is a good one.
- **Keep the answers for next year.** Rejected: next year's cards can be asked next year.
