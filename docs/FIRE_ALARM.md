# Fire Alarm

One alarm is going off in the room. Whoever has it does its job, throws it at somebody by name, and hopes. For 3 to 12 people in a party room ([PARTY.md](PARTY.md)).

Code: the rules in `packages/core/src/party/firealarm.ts` (`party.fire`), the screen in `apps/web/src/platform/firealarm.tsx`, its sheet `firealarm.css` (`fa-*`), on the kit all seven pregame games share ([PARTY.md](PARTY.md) §6b). Why it is the way it is: [ADR-0057](adr/0057-seven-pregame-games.md).

It has a switch of its own: `{ "party": { "enabled": true }, "firealarm": { "enabled": true } }` in `AFTERCLASS_GAMES_FILE`. Off by default.

## 1. A round

1. Four seconds, then the alarm is on somebody's phone. It blows after 10 to 25 seconds. Nobody is told when.
2. It wants a job done before it can be thrown: **switches** (turn off the ones that are on, of five), **cover** (a hand over the detector for 1.5 seconds) or **corners** (hold two corners for 1.2).
3. Then flick it at somebody's face. It cannot go straight back to whoever threw it, unless only two are left. On the next phone it is a new job.
4. Whoever has it when it blows loses a life. Everybody has 3, or 2 when seven or more play. The last one left wins.
5. Somebody who is out has one **cheap shot** a round: smoke on a phone of their choice for 4 seconds.

## 2. Nobody can count it

**When it blows is in nothing any phone is sent.** The beeping gets faster at four moments of the seed's choosing, and the room's own deadline is always a second away while the alarm is live, so neither gives it away.

## 3. When somebody drops

Leaving with the alarm leaves it behind: it lands on somebody else with a new job ([PARTY.md](PARTY.md) §4). It is never thrown at a dark phone.

## 4. The screen

1. The phone with the alarm is the alarm. The others see whose it is.
2. **Nothing flashes.** The heat is in the beep and in how the alarm shakes, and with reduced motion it does not shake.
3. With a keyboard, every job and every face is a key.

## 5. Tests

- Every number above, each job, and that no view or deadline gives the moment away: `apps/api/src/platform/firealarm-rules.test.ts`.
- Through the real routes and database, its switch and what each phone is sent included: `apps/api/src/__tests__/platform-pregame.integration.test.ts`.
- The page: `apps/web/src/platform/pregame.test.tsx`.
- Three browsers through the jobs and the throws: `scripts/e2e-pregame.mjs`, called by `pnpm test:e2e:platform`.
- How each state looks: `scripts/look/pregame.mjs`, in the look check.
