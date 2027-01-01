# ADR-0057: Seven Pregame Games: Secrets Stay on the Phone They Belong To, and a Game That Lasts All Night

- **Status:** **Accepted** · **Date:** 2027-01 · **Deciders:** Product owner (pregame games, 2026-12-25 and 2027-01-01) · **Linked docs:** ADR-0015, ADR-0051, ADR-0052, `docs/PARTY.md`, `docs/READ_THE_ROOM.md`, `docs/DUE.md`, `docs/SNITCH.md`, `docs/FIRE_ALARM.md`, `docs/ON_TRIAL.md`, `docs/WRONG_STOP.md`, `docs/NOISE_COMPLAINT.md`

## 1. Context

The owner asked for games a group plays before going out, on everybody's phones at once, and picked seven. The party room (ADR-0051) and its first three games are built.

Four things in the seven need a decision. Snitch runs for hours with phones in pockets, and a room drops a phone that has been dark for 20 seconds. Its missions have to reach a locked phone, and web push is held to one a day. Most of the seven turn on a secret, and a secret that is in the page's data is not one. And they are games for a pregame, at a school where many players are under 21.

## 2. Decision

1. **What a player should not know is never sent.** Who the faker is, when the alarm blows, whose battery is going, where somebody put themselves, how the jury stands: each is left out of `view` until it is time, and a test looks for it in what every other phone is sent.
2. **Snitch's two secrets are kept for good.** Whose a mission was and who saw it are in no answer, not even at the end. A point for both says it happened, and only the one who tapped knows more.
3. **A game can say it is a night game** (`night`). A dark phone is then never dropped. Leaving the room still is leaving.
4. **A night's buzzes are held by the phone.** The page hands the app every moment at once; the app holds local notifications that say the same on every phone. The one push a day stays one a day. In a browser there is no buzz: the notes are there when somebody looks.
5. **No drinks, and nothing to dare anybody to.** No game mentions alcohol, counts drinks, or asks for a touch, a photo or a message to somebody outside the room. A test reads every list of words for it.
6. **All words are ours.** Nobody types anything (ADR-0051). The lists are about habits, never bodies, sex, money or a real person.
7. **A campus names its own bus.** The game is Wrong Stop, and a campus can call it something better in its own record. No campus is named in code.
8. **The seven share one kit** for the clock, the faces to throw at and the end, and nothing else. Each looks like itself.
9. **Seven switches, all off.**

## 3. Consequences

+ A group can lock their phones for four hours and still be in the same game.
+ Looking at the page's data gives a player nothing.
+ Each game can be turned on, or off, by itself.
− Snitch is a better game in the iPhone app than in a browser, because only there does the phone buzz.
− A night game keeps somebody who went home without leaving. Their mission stays unseen, and a mission watched by them goes uncaught.
− A list of words runs out. Snitch's 60 outlast the longest night with no repeat for anybody; the others cover a few games.

## 4. Alternatives Considered

- **Send the secret and hide it on the page:** rejected. Anybody who can open a page's tools can read it.
- **Say who did what at the end of Snitch:** rejected by the owner: anonymous both ways.
- **Use web push for the missions:** rejected. It breaks the one a day rule, and would need the server to keep every phone's address against a room.
- **Let players write their own charges and lines:** rejected. It is chat (NG-CHAT), and the worst version of it.
- **One switch for all seven:** rejected. One bad game would take the other six down.

## 5. When to Look Again

- Anyone asks to have Snitch say who did what, or for a game with typed words in it.
- Real push (APNs) lands in the app: a night's buzzes could then come from the server.

## Document Control

- **Path:** `docs/adr/0057-seven-pregame-games.md` · **Acceptance:** ☑ no phone is sent another's secret, the room's deadline included (`platform-pregame.integration.test.ts`, each game's rules test) ☑ a night of four hours with every phone locked drops nobody and is not closed as quiet ☑ each game has a switch of its own, off by default ☑ no word about drinking in any list ☐ a night of Snitch on real iPhones.
