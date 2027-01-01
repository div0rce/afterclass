# Snitch

It runs under the whole night. Everyone has a secret thing to get away with, and for each one somebody else in the room knows what it is, but not who has it. For 4 to 12 people in a party room ([PARTY.md](PARTY.md)).

Code: the rules in `packages/core/src/party/snitch.ts` (`party.secret`), the screen in `apps/web/src/platform/snitch.tsx`, its sheet `snitch.css` (`sn-*`), on the kit all seven pregame games share ([PARTY.md](PARTY.md) §6b). Why it is the way it is: [ADR-0057](adr/0057-seven-pregame-games.md).

It has a switch of its own: `{ "party": { "enabled": true }, "snitch": { "enabled": true } }` in `AFTERCLASS_GAMES_FILE`. Off by default.

## 1. A night

1. Whoever has been in the room longest picks how long it is: 30 minutes, 1, 2 or 4 hours.
2. At the start, and then every 6 to 12 minutes, **everybody gets a new mission at the same moment**, and somebody else's to look out for. None comes in the last 4 minutes. What was not done by then is gone.
3. Do your mission. Nothing has to be tapped.
4. See somebody do the one you are looking out for? Tap it, then tap their face. That is a point for each of you.
5. Tap the wrong person and the mission goes to somebody else to look out for. Nobody who was wrong about it gets it back. So somebody can end up with three or more to look out for: the page shows two at a time, and "1 more" brings up the rest.

## 2. Two secrets, one each way

1. **Nobody is ever told whose a mission was,** and the one who did it is never told who saw. Their phone says only that somebody did.
2. A wrong tap is told to nobody else, and not to the person it named.
3. The end shows each player's two totals, what they got away with and what they caught, and no more. It cannot say who caught whom.
4. Every phone buzzes at the same moment, whatever is on it, so a buzz says nothing about anybody.

## 3. Phones in pockets

This is a **night game** ([PARTY.md](PARTY.md) §4): a locked phone is not dropped for being locked, however long it is. A mission is under a card that has to be held to be read, so a phone on a table shows nothing.

## 4. The buzz

1. Web push goes out once a day at most ([NOTIFICATIONS.md](NOTIFICATIONS.md)), so a night does not use it.
2. In the iPhone app, a page hands the phone every moment of the night at once (`holdBuzzes`), and iOS holds them as local notifications. They need no signal and no server. iOS is asked for permission by a tap on "Buzz me when it's locked", never by itself.
3. They all say "Something new in the room." The app holds 60 at most.
4. They are cleared when the night ends, when the player leaves it, and when a new night is handed over. Picking who it was is still the night: nothing is let go of there. Calls are worked through in the order they came (`InTurn.swift`), so a night still being put away cannot add to what leaving has cleared.
5. In a browser there is no buzz. The new notes are there when somebody looks.

## 5. The missions

60 of them, in `party.secret.MISSIONS`. Nothing to drink, nothing to break, nobody to touch, nothing that leaves the building. Nobody gets the same one twice until they have had them all.

## 6. Tests

- Every number above, that no view names a doer or a watcher, and where a mission goes after a wrong tap: `apps/api/src/platform/snitch-rules.test.ts`.
- Through the real routes and database, its switch and what each phone is sent included: `apps/api/src/__tests__/platform-pregame.integration.test.ts`.
- The page: `apps/web/src/platform/pregame.test.tsx`.
- Four browsers through a night: `scripts/e2e-pregame.mjs`, called by `pnpm test:e2e:platform`.
- How each state looks: `scripts/look/pregame.mjs`, in the look check.
- Four hours with every phone locked, which is longer than a quiet room stays open: the same integration test.
- The buzzes: `apps/ios/Checks/BuzzChecks.swift`, and the page's half in `pregame.test.tsx`.
- Not tested by machine: a real iPhone buzzing in a pocket.
