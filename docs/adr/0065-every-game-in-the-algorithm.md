# ADR-0065: Every Game in the Algorithm

- **Status:** **Accepted** · **Date:** 2027-01 · **Deciders:** Product owner (interface overhaul, 2027-01-01) · **Linked docs:** ADR-0015, ADR-0021, ADR-0035, ADR-0045, ADR-0059, `docs/FEED.md` §7, `docs/EXPERIMENTS.md`

## 1. Context

The games were reworked at once: runs of the day, upgrades, a ladder of cooks, nights, a rule of the day, camps that wait for a turn. The feed knew none of it. It learned which *kind* of card a campus taps, so every game on a kind shared one number, and a good game and a dull one could not be told apart. The "what next" card knew Quad and offers. What to play after a round was nobody's job. A new game had to be added by hand in each place, and nothing noticed when it was not.

The owner asked that the algorithm be updated for all of these games too.

## 2. Decision

1. **One list, built from the registry.** A player's own next step in every open game (`turns.ts`). The feed, "what next" and the end of a round choose from it. A game switched on tomorrow is on it with no code.
2. **A game is offered three ways or says why not:** in the mix, as a moment, as what comes next. A test goes through the registry and fails for a silent gap.
3. **The mix learns in two steps:** which kind, as before, then which game, from counts of its own.
4. **A new game is given showings, not favor.** Until its own card has been shown 40 times on a campus it takes every other game card. After that its numbers decide.
5. **No game takes over.** At most two cards in any six are about one game, and never two in a row.
6. **A card says only what a stored number says** (ADR-0015). No line is written for a day that is over, an upgrade out of reach is given as what is missing, and a computer is never called somebody who waits.
7. **The next game is one line under the result.** It does not open by itself, is not in front of the round's own keys, and is never for sale.
8. **The running tests keep what they measure.** The new action ranks under every old one and has its own policy name; the brain has a new name; M-01 had not started (`EXPERIMENTS.md`, 2027-01-02).

## 3. Consequences

+ Adding a game is its rules and its page. Its place in the feed follows.
+ Within a campus's first weeks the feed can say which games its players want.
− One more read for each open game when a mix or a "what next" card is made. They are keyed reads, run side by side, and one that fails costs a line and not the list.
− Forty showings of a dull game are forty showings of a dull game.

## 4. Alternatives

- **A kind of card for each game.** Rejected: some twenty kinds with nothing to start from, a table edited for every game, and M-01's metric changed.
- **Opening the next game by itself.** Rejected: a round ends where the player decides (ADR-0064), and a page that starts a game nobody asked for is the thing ADR-0015 rules out.
- **Staff pick the order.** Rejected: it goes stale, and it hides which games are wanted.

## 5. Migration

`20270320090000_feed_games`, additive: one nullable column on `feed_shows`, one table of campus counts with no account on it, and one more allowed value for `decisions.action`.

## 6. Revisit when

- M-01 is read.
- A campus has more than about fifteen open games, when the floor alone would fill the game cards for weeks.
