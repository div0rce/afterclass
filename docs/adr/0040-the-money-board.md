# ADR-0040: The Money Board: Facts With Their Kind, and Answers That Cite Them

- **Status:** **Accepted** · **Date:** 2026-12 · **Deciders:** Product owner (the commercial intelligence build, 2026-12-24) · **Linked docs:** ADR-0033, ADR-0034, ADR-0045, ADR-0046, ADR-0038, `PAYMENTS.md` §17, `UCOMPUTE.md` §3a, `API.md`

## 1. Context

The ledger, the leak finder, the brain and the judge each have a staff read, and none has a page. To learn why income moved, somebody would have to open five answers and add them up by hand. Worse, those answers mix counts with forecasts: a dollar that was paid and a dollar the brain hopes for look the same in JSON.

The rule for a written answer comes from Sentinel (div0rce/sentinel): a claim without a pointer to its evidence is not shown.

## 2. Decision

1. **One shape: a fact.** Every number on the board is one sentence with an id, its value, the table it was read from and its kind: `live` (counted), `test` (Stripe is in test mode, nobody paid), `guess` (a forecast) or `unmeasured` (nobody knows, and why). A fact has a number exactly when it is not `unmeasured`. The page draws facts and nothing else, so it cannot show a number without its kind.
2. **Counted and guessed never share a line.** What the brain picked is one fact; what it expects from the pick is another.
3. **Why money moved is arithmetic.** Each source's change is split into more or fewer payments, a higher or lower average payment, and money taken back. The parts add up to the change, to the cent.
4. **Money by feature is association.** It says what the players who opened a feature paid, for anything. The sentence says it is not what made them pay. A feature fewer than 10 players opened shows no money.
5. **No peeking.** A running test shows its read date and no number, so nobody ends a test on an early look.
6. **Ask the machine why.** Staff type a question. The model on this host gets the facts and the question, and must answer in lines that each cite fact ids. The server refuses the whole answer if a line cites nothing, cites something not on the board, or holds a number its cited facts do not. Refused means "nothing on this board answers that". The cited facts are always drawn under the answer.
7. **Off until there is a model.** It uses the UCompute sidecar (loopback only), so no number leaves the host. With no sidecar the box is not drawn.

## 3. Consequences

+ One page says what came in, what earned it, what nearly came in, what the brain picked and what every test found.
+ The gaps are listed, so a missing number is not read as zero.
− The check on an answer covers its numbers and its pointers, not its reasoning: a line can cite the right facts and still draw a poor conclusion. That is why the facts sit under it.
− A question shares the model that screens names. One question is answered at a time, and a name that cannot be screened in 300 ms while it runs falls back to the rules, as it always has.
− The board is about a dozen reads. An answer is used again for a minute.

## 4. Alternatives considered

- **Let the model query the database.** Rejected: an answer could rest on rows nobody can check, and a query could name a person.
- **A hosted model.** Rejected: it would send the business's income to another company.
- **Show a running test's numbers with a warning.** Rejected: a warning does not stop anyone from acting on them.

## 5. Affected docs and contracts

`GET /api/v1/staff/board`, `POST /api/v1/staff/board/ask`, `/admin/board`. No migration, no setting. `PAYMENTS.md` §17, `UCOMPUTE.md`, `FRONTEND.md`, `API.md`.

## 6. When to revisit

- What a player costs to serve is on record: the board can show profit.
- Sponsor cards are paid per card: the shop offer gets dollars.
