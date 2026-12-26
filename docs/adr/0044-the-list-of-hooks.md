# ADR-0044: The List of Hooks, and the Check Behind It

- **Status:** **Accepted** · **Date:** 2026-12 · **Deciders:** Product owner (the commercial intelligence build, 2026-12-24) · **Linked docs:** ADR-0015, ADR-0023, ADR-0045, ADR-0046, `HOOKS.md`

## 1. Context

Three things now choose what a player sees by what it earned: the brain, the feed's mix and the judge that moves everyone to a winner. ADR-0015 says what is never built, and until now it was held by review. A machine that is good at finding what pays will find a banned pattern as soon as somebody hands it one.

## 2. Decision

1. **One typed list** of every hook, saying of each what the bans ask about. A picker's moves are keys of the list, so an unlisted one does not compile.
2. **The bans are functions over an entry,** run on the whole list on every pull request.
3. **The brain asks again** when it picks, before any score.
4. **Nothing for sale is offered to a player who said they are under 18.** Writing the list showed that the fixed turn still offered them Afterclass+ and the store, which they cannot buy. Those two offers now stay away from them; a shop's labelled line still comes round.

## 3. Consequences

+ What is used on players can be read in one table, and so can what is not.
+ Adding a hook starts with saying what it is.
− An entry is a claim. A careless one passes until its test or a reviewer catches it.
− Hooks drawn only in a page, with no picker and no message behind them, are listed by hand.

## 4. Alternatives considered

- **Read the bans out of the wording.** Kept as well (`pnpm check:copy`), but words do not show that a reward is random or a price personal.
- **A table staff can edit.** Rejected: a ban that can be switched off from a page is a setting.

## 5. Affected docs and contracts

No table and no route. `HOOKS.md` (new), ADR-0023 §2.4 (offers to players under 18), `API.md`.

## 6. When to revisit

- Something new picks for players: it gets its own part of the list.
