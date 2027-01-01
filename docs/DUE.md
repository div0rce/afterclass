# Due at 11:59

A group project with two minutes left. Everyone owns one part, the pieces of it are on other people's phones, and somebody's battery is always dying. One grade for everybody. For 3 to 8 people in a party room ([PARTY.md](PARTY.md)).

Code: the rules in `packages/core/src/party/due.ts` (`party.project`), the screen in `apps/web/src/platform/due.tsx`, its sheet `due.css` (`du-*`), on the kit all seven pregame games share ([PARTY.md](PARTY.md) §6b). Why it is the way it is: [ADR-0057](adr/0057-seven-pregame-games.md).

It has a switch of its own: `{ "party": { "enabled": true }, "due": { "enabled": true } }` in `AFTERCLASS_GAMES_FILE`. Off by default.

## 1. An assignment

1. There are five in a semester, with 120, 100, 85, 70 and 60 seconds. Each is due at 11:59, and the clock on the wall says so.
2. Every player owns one part and needs its 3 pieces. Nobody starts with a piece of their own. A phone holds 4 pieces at most.
3. Drag a piece to a face to throw it at them. At its owner it goes into their part. At a phone that is full or dark it bounces back.
4. **Which part is whose is only on the owner's phone.** The way to find out is to shout.
5. Five seconds in, a battery goes red, and it has 16 seconds. There is one charger, on one phone, and never on the phone that is dying. Throw it to them in time and it is over; if not, that phone is dark for 10 seconds and can neither throw nor catch. Then 5 seconds' rest and the next one. **Whose battery it is, is only on that phone.**
6. With every piece in, everybody has one key, Submit. All of them have to be pressed inside 1.2 seconds. Out of step, one piece falls out of the paper and lands on somebody's phone.

## 2. The grade

By how much of the clock was left: half or more is an A, 35% a B+, 20% a B, 10% a C, less a D. Not handed in is an F. The five together are a GPA out of 4.

## 3. When somebody drops

Their part and its pieces go with them, so what is left can always be finished ([PARTY.md](PARTY.md) §4). A phone that is only dark does not count toward Submit.

## 4. Tests

- Every number above, a piece in exactly one place at every step, and a semester that can always be finished: `apps/api/src/platform/due-rules.test.ts`.
- Through the real routes and database, its switch and what each phone is sent included: `apps/api/src/__tests__/platform-pregame.integration.test.ts`.
- The page: `apps/web/src/platform/pregame.test.tsx`.
- Three browsers throwing, charging and submitting together: `scripts/e2e-pregame.mjs`, called by `pnpm test:e2e:platform`.
- How each state looks: `scripts/look/pregame.mjs`, in the look check.
