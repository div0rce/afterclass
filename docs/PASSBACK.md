# Pass It Back

One exam, 4 to 8 people, one of whom may be telling the TAs. Played in a party room ([PARTY.md](PARTY.md)) with the phones laid on a table in two rows. Every phone is a desk. Answers cross from phone to phone as notes, a cheat sheet and a smuggled phone, and a TA who walks over your phone with any of it in the open gives you a strike.

Code: the rules in `packages/core/src/party/passback.ts`, the seats and the throw in `packages/core/src/party/table.ts`, the screen in `apps/web/src/platform/passback.tsx` with its sheet `passback.css` (`psb-*`) and its clock `passback-clock.ts`. Why it is the way it is: [ADR-0052](adr/0052-passback-and-space-bus.md).

It has a switch of its own: `{ "party": { "enabled": true }, "passback": { "enabled": true } }` in `AFTERCLASS_GAMES_FILE`. Off by default.

## 1. A game

1. Seven seconds to lay the phones down and see your brain and your role, then a three minute exam, then, when there is a snitch, a 25 second vote.
2. Everyone has the same ten questions. **Seven right passes.** The row passes when everyone who counts and is still in has seven; the exam ends the moment they do.
3. Questions are worth 1 to 6 in hardness: two at 2, 3, 4 and 5, one at 1, one at 6. A brain of 1 to 5 answers what is no harder than itself. Nobody can answer the last one alone. Brains by seat are 5, 1, 3, 4, 2, 1, 2, 3, shuffled, so each row has somebody to ask.

## 2. Getting an answer

| From | How | Time |
|---|---|---|
| Your own head | hold the question | 2.5 s |
| The cheat sheet (one, six answers) | have it in the open, hold the question | 1.5 s |
| The phone (one, all ten) | have it in the open, hold the question | 3.5 s |
| A note | tap it | at once, and the note is used up |

Tapping an answer you have writes it on a note. A desk holds four things. A flick sends a thing to the phone past that edge; thrown at a full desk or a phone that is off, it comes back.

## 3. The TAs

1. The first comes in after 6 seconds and another each minute. With eight players two come in at the start.
2. A TA stands on a phone for 5 seconds and walks to one beside it. Their shadow is at the edge before they step on.
3. Anything out in the open 0.9 seconds after they arrive is a strike: your notes are gone and the sheet or the phone goes under your paper. Then nobody looks at you for 4 seconds. **Hide it** slides everything under the paper.
4. Two strikes and you are out. What you held goes to a neighbor, and you can still pass things on. When half the row is out, rounded up, the exam is called off.

## 4. Roles

| From | Role | What they can do | Wins when |
|---|---|---|---|
| 5 players | The snitch | calls a TA to a seat, three times | the row fails |
| 6 | The good friend | fills in one player's paper from their own, once, unsigned | the row passes |
| 7 | The saboteur | every note they send turns into a wrong answer on the way | the row fails |

The snitch's and the saboteur's own papers do not count toward the row. After the bell everyone votes on who snitched. Points: 2 for your side, 1 for naming the snitch, 1 to a snitch the vote did not find.

## 5. Nobody finds out from a phone

**No phone is ever sent another player's role**, brain, paper or things until the lobby afterward. Phones lie in the open, so the page keeps the secret as well:

1. A role shows only while its owner holds a finger on **Hold to see who you are**. A screen reader, which can't hold, opens it with a click and shuts it with another; left open, it shuts after 8 seconds.
2. Every screen is drawn the same for every role. The seating plan is on everyone's phone, opens and closes the same way, and does something only for the snitch and the good friend.
3. A gift, a bad note and a called TA are not signed.

## 6. Who decides

The server does. The page sends one of `work`, `done`, `stop`, `note`, `copy`, `throw`, `hide`, `show`, `point`, `vote`, and each is checked against the server's clock: an answer finished too soon, read off a sheet on another desk or thrown from a phone it is not on is refused (409 `bad_move`) and changes nothing. Players are named by seat, never by an id.

## 7. When somebody drops

A phone that locks keeps its seat for 20 seconds ([PARTY.md](PARTY.md) §4). After that its things go to the neighbors, its seat closes up and it stops counting. Below four players the exam ends with nobody having won.

## 8. The screen

1. Top to bottom: clock and strikes, who is past each edge, the paper, one line, the desk, two keys. One thumb, from 320 px wide.
2. A question's color says what a hold would use: room green for your head, yellow for the sheet, blue for the phone, blank for none.
3. The line says the next thing to do, and for three seconds what just got you.
4. With a keyboard: Tab to a thing, hold Enter to answer, Enter copies a note, the arrow keys throw.
5. With reduced motion nothing slides or shakes.
6. Somebody who came in late watches the seats and the clock and is told they are in the next one.
7. The campus is never named and the questions are general.

## 9. Tests

- Every number above, refusals, the same seed giving the same exam, and rows of 4 to 8 computer players who can pass: `apps/api/src/platform/passback-rules.test.ts`.
- Through the real routes, one client per player, reading every byte each phone is sent: `apps/api/src/__tests__/platform-passback.integration.test.ts`.
- The page's own rules, one picture for every role included: `apps/web/src/platform/passback.test.tsx`.
- Five browsers in one room, start to finish: `scripts/e2e-phones.mjs`, called by `pnpm test:e2e:platform`.
- How each state looks: `scripts/look/phones.mjs`, in the look check.
