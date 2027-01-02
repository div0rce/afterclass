# ADR-0064: A Round in Play: Never Left by Accident, Always Left on Purpose

- **Status:** **Accepted** · **Date:** 2027-01 · **Deciders:** Product owner (interface overhaul, 2027-01-01) · **Linked docs:** ADR-0015, ADR-0044, `docs/HOOKS.md`, `docs/FRONTEND.md` §9h, `docs/IOS.md` §1a, `docs/DUELS.md` §5

## 1. Context

The owner left a match of Squirrels in the middle of it without meaning to, and asked whether it was only Squirrels. It was not. On the site every game kept the top bar, the tab bar and the browser's Back live through a round. In the iPhone app the tab bar was away only on the pages that take the whole screen for reasons of their own (Quad's board, Common Ground, a party game), so in every other game a tap on a tab, a second tap on the lit one, or a swipe from the edge ended a round the player was in the middle of. Each game also had a quit of its own: a key that turned into "Sure?", or no key at all (a match of RPS and a try at Not on the List could not be given up).

Two rules were already there. A live match whose page has been gone for ten seconds is given up (`DUELS.md` §5). And nothing is built that a player cannot make stop (the `no-way-out` ban in `HOOKS.md`, from ADR-0015 rules 3 and 4).

## 2. Decision

1. **The page says it, the shell does it.** A game's page says when a round is in play, with one flag. The shell has no list of games and no code for any one of them, on the site or in the app.
2. **While it is said, nothing the shell draws leads out.** The site's bars are put away, Back does not leave and a link is not followed. The app's tab bar, its back key and both swipes are off.
3. **Leaving is one key away, and that key asks once.** A page in play shows exactly one way out. It says what leaving costs in one true sentence of at most eight words, and the answer that keeps the player in comes first. There is no second question.
4. **The lock is for accidents only.** A player who wants out is out in two presses at any moment of any round. A call, the home bar and closing the tab are never blocked. The most a page does there is the browser's own question, and the most the app does is what iOS offers any game: it asks that the first swipe up from the bottom edge bring up the system's bar and the second go home.
5. **The app believes a page only while the page keeps saying so.** In play is said again every two seconds and believed for six. A page that hangs, crashes or loses its signal holds nobody.
6. **A request on its way never holds a page.** The flag follows what is on the screen, so an answer that never comes cannot trap a player.
7. **One question for every game.** The games' own "Sure?" keys are gone. It is the shell's dialog on the site and iOS's own alert on a Swift screen, with the same words.
8. **What has nothing to lose is not locked:** a lobby, a result, first run (which already keeps Back inside itself), the character maker (which keeps its draft) and a game with no round.
9. **When the page goes away anyway, the player is told the truth both times.** A live match goes on without its player, and its seat is held ten seconds ([DUELS.md](../DUELS.md) §5). A page that stops talking without hanging up, a phone put away or a signal lost, is gone since its last word, so the ten seconds are the same however it went. While the connection is being got back the page shows the seconds left, counted from the last thing the server is known to have heard, so a phone that slept through a call does not wake to ten seconds it does not have. A player back in time is in the match. A player back too late is told once, on the lobby, what became of it, in the result's own words; the server keeps that for the next page they open.

## 3. Consequences

+ A round ends because it was won, lost or given up, and not because of where a thumb landed.
+ A new game gets the whole lock with two lines, and a test fails when a page has a round and no way out.
+ What leaving costs is said before it is paid, in every game.
− The way back is gone from a screen where a player may look for it. The quit key has to be easy to find in each game's own look, which is a matter of drawing and not of rule.
− During a round the browser's Back asks instead of going back. A player who wanted out that way needs one more press.
− A browser decides for itself whether a page may keep Back. Chrome and Firefox skip a page that adds to the history without having been touched, so the page adds one entry for a round and never another, and answers a press of Back by stepping forward onto it. A round on a page nobody has touched can still be left by Back with no question; a round begins with a press, so that is rare, and the ten second rule is what covers it.
− The page is trusted to say when a round is over. The app's timing covers a page that has died, not one that is alive and wrong: that one keeps the bars away until it is left. The test on the list of pages and the walk through every game are what hold it.

## 4. Alternatives Considered

- **A list of game addresses in the shell:** rejected. Every new game, and every new kind of round in an old one, would mean changing the shell on two platforms.
- **Bars away on every game page, round or not:** rejected. A lobby and a result are where a player means to go somewhere else.
- **Back and links blocked with no question:** rejected by the `no-way-out` ban. A way out that is missing is worse than one pressed by mistake.
- **Each game keeps its own quit:** rejected. Two had none, and the others said nothing of what leaving costs.
- **Believe the first "in play" until the page says "over":** rejected. A page that hangs would leave a player with no bar and no back key.
- **A live match waits while the question is up:** rejected. The other player is real and is not made to wait. A solo run does stand still, since nobody else is in it.

## 5. When to Look Again

- Players say they cannot find the way out of a game, or press it by mistake: then the key's place is wrong in that game.
- A round appears that lasts for hours (a night game played with phones in pockets is not a round in play for this reason: `PARTY.md` §4).
- iOS gives an app a way to take the home bar's swipe away altogether: it would still be left with the player, by item 4.
- The second swipe home turns out to annoy on a phone more than it saves: nobody has held one yet (`IOS.md` §1a), and it is one line to take out.

## Document Control

- **Path:** `docs/adr/0064-a-round-in-play.md` · **Acceptance:** ☑ every rule of the page's guard is tried without a browser (`in-play-guard.test.ts`) ☑ every page with a round shows a way out and says its cost in eight words or fewer (`in-play.test.tsx`) ☑ the app takes its bar, back key and swipes away on the page's word, and lets go when the page goes quiet, is replaced, crashes or is lost (`native-shell.test.ts`, `apps/ios/Checks/InPlayChecks.swift`) ☑ every way out of every game in the registry is tried in a browser, and a game with no entry fails (`scripts/e2e-in-play.mjs`, one file a game in `scripts/in-play/`) ☑ a player back too late is told what became of the match, once, and whose ten seconds ran out; a page that went quiet without hanging up is gone since its last word, on both sides of the socket; the count runs from the last answered ping (`duel-hub.test.ts`, `duel-client.test.ts`, `duel-away.test.tsx`, `platform-duels.integration.test.ts`) ☑ a head-to-head game's connection is taken from under its page in a browser: closed for three seconds, left silent as a phone put away leaves it, and closed for longer than ten seconds with the page open and with it gone; a head-to-head game without that walk fails the suite (`rejoin` in `scripts/in-play/squirrels.mjs`) ☑ the line with the seconds and the lobby of a player back too late are in the look check, on a phone and a laptop, and a head-to-head game without them fails (`scripts/look/in-play.mjs`, `in-play.test.tsx`) ☑ the iPhone picture walk asks the app itself: the bar is up at a game's door, off in a round, and back when the round is over (`scripts/ios/pictures.mjs`, `Rehearsal.sayBar`; run on GitHub's Mac on January 2, 2027) ☑ a game that follows a thumb tells its own round when the question opens, before the clock is held (`deadline-hands.test.ts`) ☑ a page drops what is said of a round after the player left it (`house-tries.test.ts`) ☐ the second swipe home, held on a phone
