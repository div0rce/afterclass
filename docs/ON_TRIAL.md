# On Trial

The phone accuses somebody in the room of something stupid. One person goes after them, one gets them off, out loud, and everybody else is the jury. For 4 to 12 people in a party room ([PARTY.md](PARTY.md)).

Code: the rules in `packages/core/src/party/ontrial.ts` (`party.trial`), the screen in `apps/web/src/platform/ontrial.tsx`, its sheet `ontrial.css` (`ot-*`), on the kit all seven pregame games share ([PARTY.md](PARTY.md) §6b). Why it is the way it is: [ADR-0057](adr/0057-seven-pregame-games.md).

It has a switch of its own: `{ "party": { "enabled": true }, "ontrial": { "enabled": true } }` in `AFTERCLASS_GAMES_FILE`. Off by default.

## 1. A case

1. 8 seconds to read the charge. The accused can ask for another one, once.
2. 20 seconds for the one who goes after them, then 20 for the one who defends. Either can rest early.
3. 12 seconds for the jury: guilty or not. **The count is shown to nobody until it is in,** only how many have voted.
4. 6 seconds for the verdict. It takes more guilty votes than not; a tie walks, and so does silence.
5. The winning side gets 2 points. The accused gets 1 for walking.
6. Everybody is accused once, up to 8 cases. The two after them in the order are the lawyers.

## 2. The charges

60 of them, in `party.trial.CHARGES`. Silly things everybody has done. Never a crime, a body, a relationship or anything that could be true enough to hurt. Nobody can type one, and nothing said out loud is recorded.

## 3. When somebody drops

A case that loses one of its three people is called again with the next person ([PARTY.md](PARTY.md) §4).

## 4. Tests

- Every number above, who can do what when, and that no view holds the count early: `apps/api/src/platform/ontrial-rules.test.ts`.
- Through the real routes and database, its switch and what each phone is sent included: `apps/api/src/__tests__/platform-pregame.integration.test.ts`.
- The page: `apps/web/src/platform/pregame.test.tsx`.
- Four browsers through a case: `scripts/e2e-pregame.mjs`, called by `pnpm test:e2e:platform`.
- How each state looks: `scripts/look/pregame.mjs`, in the look check.
