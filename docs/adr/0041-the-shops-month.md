# ADR-0041: The Shop's Month: Counted, Cleaned, Written Once

- **Status:** **Accepted** · **Date:** 2026-12 · **Deciders:** Product owner (the commercial intelligence build, 2026-12-24) · **Linked docs:** ADR-0015, ADR-0033, ADR-0045, `SPONSORS.md` §16, `API.md`

## 1. Context

A shop keeps paying when it can see what it got. The monthly report (`SPONSORS.md` §10) adds up day counters, and a counter cannot tell a customer from the admin who tested the sticker, a second account, or four accounts made to collect a pin. A shop that finds one of those in its number stops believing the rest.

The rules come from FIRST (div0rce/first, `first-integrity`): plain rules a person can read before any model, evidence that is missing is not evidence against anyone, and a number being good never argues a flagged act back in.

## 2. Decision

1. **Five rules** (`SPONSORS.md` §16) decide what is left out of a month. Each act has one reason. They are read over every shop at once, because one account at two counters only shows across shops, and with every earlier act at the month's drops and offers, because a farm shows when it takes a deal and not when it activates it, and a second account may come months after the first. Those are judged and never counted.
2. **Taken off, never rebuilt.** The month is the counters less what was left out.
3. **Written once.** Deals taken are deleted 104 days after their placement and accounts come and go, so the same month read later would give another number. The month is written when it settles and is then what the shop was told.
4. **The shop sees counts, staff see reasons.** The shop's page has no reasons on it and nobody is named anywhere.
5. **The machine learns from the same people.** The brain leaves out staff, banned accounts and second accounts.

## 3. Consequences

+ A shop is told one number for a month, and it holds up when the shop asks about it.
+ A planted set (60 fakes among 240 honest acts, made up, from a fixed seed) is a test: at least nine in ten fakes found, no honest act left out.
− It counts low. A staff member who really bought a slice is not in the number, and a real group of four that signed up together and never played again is not either.
− A photo of a printed code passed around is still a visit. Tags and rotating codes are the answer to that, and the desk says how many visits were one of those.
− The planted set is ours. Until real fakes are found, how many get past is not known.

## 4. Alternatives considered

- **Score each account and cut at a threshold.** Rejected: nobody could tell a shop, or a player, why.
- **Refuse the claim when it looks fake.** Rejected: a player who is wrongly suspected would lose an item. Leaving a claim out of a count costs them nothing.
- **Work it out on every read.** Rejected: the number would move as old rows are deleted.
- **Have a model write the shop's note.** Rejected: the sentence is counts with words between them, and a template cannot invent one.

## 5. Affected docs and contracts

Table `shop_proofs` (migration `shop_proofs`), `GET /api/v1/staff/sponsor-proof`, `proof` on `ShopPlanResponse`. `SPONSORS.md` §10, §13, §16, `API.md`, `FRONTEND.md`, `DATABASE.md`, `PRIVACY.md`.

## 6. When to revisit

- Someone is found to have faked visits in a way these rules missed: it joins the planted set first.
- Shops are billed by the visit.
