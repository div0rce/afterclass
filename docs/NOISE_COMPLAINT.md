# Noise Complaint

Every phone has the same beat to drum on the table, except one. Whoever has it is faking, and everybody listens for it. For 4 to 10 people in a party room ([PARTY.md](PARTY.md)).

Code: the rules in `packages/core/src/party/noise.ts` (`party.beat`), the screen in `apps/web/src/platform/noise.tsx`, its sheet `noise.css` (`nc-*`), on the kit all seven pregame games share ([PARTY.md](PARTY.md) §6b). Why it is the way it is: [ADR-0057](adr/0057-seven-pregame-games.md).

It has a switch of its own: `{ "party": { "enabled": true }, "noise": { "enabled": true } }` in `AFTERCLASS_GAMES_FILE`. Off by default.

## 1. A round

1. 5 seconds to get ready, then 15 of the beat, which starts at the same moment on every phone. It is eight steps long with 3 to 5 taps in it, and each round is a little faster.
2. **One phone has no beat.** Its drum is as busy as the others, and every phone's drum is turned its own way, so a different pattern is normal and a look across the table says nothing. It says so in words only its owner is close enough to read.
3. 15 seconds to vote. The faker is caught when more people name them than name anybody else.
4. A faker who is caught has 12 seconds to pick the real beat out of four.
5. Everybody fakes once.

## 2. Points

Getting away with it is 3. Caught, but knew the beat: 2. Naming the faker is 1. Caught and wrong: 1 to everybody else.

## 3. What a phone is sent

**The faker's phone is not sent the beat. No other phone is sent who the faker is** until the vote is in.

## 4. The screen

1. The steps light up in time on the server's clock, so phones side by side agree.
2. The page makes no sound while people drum: the table is the drum. Only the faker's four beats, after they are caught, can be played out loud.
3. With reduced motion the step that is on is still marked, without moving.

## 5. When somebody drops

If it was the faker the round is over and nobody gets anything ([PARTY.md](PARTY.md) §4).

## 6. Tests

- Every number above, four different beats, the count, and that no view gives the faker away: `apps/api/src/platform/noise-rules.test.ts`.
- Through the real routes and database, its switch and what each phone is sent included: `apps/api/src/__tests__/platform-pregame.integration.test.ts`.
- The page: `apps/web/src/platform/pregame.test.tsx`.
- Four browsers through a round: `scripts/e2e-pregame.mjs`, called by `pnpm test:e2e:platform`.
- How each state looks: `scripts/look/pregame.mjs`, in the look check.
