# ADR-0038: The Leak Finder: Money That Nearly Came In, Ranked in Cents

- **Status:** **Accepted** · **Date:** 2026-12 · **Deciders:** Product owner (the commercial intelligence build, 2026-12-24) · **Linked docs:** ADR-0015, ADR-0033, ADR-0046, `PAYMENTS.md` §16, `API.md`

## 1. Context

The money ledger (ADR-0033) says what was paid. Nothing said what nearly was: a card that is failing, a member who cancelled, a checkout left open, a shop's invoice past due. Each is on record in a different table, and nobody adds them up, so there is no way to say which one to work on first.

The ranking rule comes from FIRST (div0rce/first, `first-opportunity`): work on the largest expected gain, carry the uncertainty along, and hold anything with an unknown part instead of filling it in with a number somebody liked.

## 2. Decision

1. **Ten leaks**, counted from the records the Stripe webhook keeps (`PAYMENTS.md` §16). Each player or shop counts once in each kind, at the price on their own record.
2. **Two numbers, kept apart.** What is at stake is counted. What can be expected back is that amount times the low end of the 95% range of what came back before, and only where that is on record for at least 30 past losses. Otherwise it is null and says so.
3. **Measured before held.** Leaks with a known worth come first, most first. Held ones follow by what is at stake.
4. **It chases nobody.** It returns totals, names no player, and writes nothing. Load-test, deleted and banned accounts and players who said they are under 18 are not counted. Anything sent to a player because of it needs its own rules and its own test (ADR-0046).

## 3. Consequences

+ One list says where the most money is slipping today, at real prices.
+ As losses age, more of the list moves from held to measured by itself.
− Most of it is held at first. Whether a failing card recovers or a quiet member returns is not on any record yet; the piece that acts on a leak has to record what came of it.
− A quiet member is counted as a leak though they are paying today. It is there so the game wins them back, never as a reason to stay silent about the charge.
− Unsold sponsor cards are not in it: nothing records an empty slot, and with no price set there is no amount to give one.

## 4. Alternatives considered

- **Assume a usual recovery rate from other companies.** Rejected: it would rank the list by somebody else's numbers.
- **A stored nightly table.** Rejected: one read over a few hundred rows needs no copy that can go stale.

## 5. Affected docs and contracts

`GET /api/v1/staff/leaks`. No migration, no setting. `PAYMENTS.md` §16, `API.md`, `docs/meta/leakage.json` L-09.

## 6. When to revisit

- Something acts on a leak: it records the outcome, and its leak gets a measured share.
- Sponsor cards have a price.
