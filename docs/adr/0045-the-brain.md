# ADR-0045: The Brain: Every Homepage Move Scored in Cents over Thirty Days

- **Status:** **Accepted** · **Date:** 2026-12 · **Deciders:** Product owner (the commercial intelligence build, 2026-12-24) · **Linked docs:** ADR-0015, ADR-0021, ADR-0023, ADR-0032, ADR-0033, `EXPERIMENTS.md` (C-01), `SENTINEL.md` §2, `PRIVACY.md`, `API.md`

## 1. Context

The homepage card picks by fixed scores (territory 3, play 2, an offer 1). Nobody measured those numbers, and they cannot learn. O-01's bandit learns, but only which offer is tapped most: a tap is not a payment, and a payment is not worth having if it costs the player. Since ADR-0032 and ADR-0033 the platform records whether a player came back and what they paid after which offer, so a choice can be scored in money over time.

The shape comes from Cherry (div0rce/cherry, `lib/engine`): list the moves, drop the ones that break a hard rule, run each forward over an uncertain future, charge for risk, pick the best and keep the reasons. Cherry's horizon module is generic, but it is built for card payments and pulls in its state types, so the idea is ported in one file and nothing is imported.

## 2. Decision

1. **One pure module**, `packages/core/src/platform/brain.ts`. `think()` takes the options the rules already weighed (ADR-0021's candidates), the campus's counts, four facts about the player and a seed, and returns a move with every move's worth in cents.
2. **Hard rules come before any score.** A move the gates made ineligible is dropped. An offer is dropped whenever the player has a game of their own to go to (ADR-0023 §2.2 stands). Every offer is dropped for a player who passed offers over on three days in the last week, or who paid for anything in the last week. NO_ACTION can never be dropped.
3. **A move's worth** is the mean over 400 possible worlds. In each, the move's rates (comes back tomorrow, follows, pays) are drawn from what the counts allow, starting from guesses that count as 40 player-days (200 for a payment). The world then runs 30 days: today's money, plus each later visit times what a visit is worth. A nudge to tomorrow's visit fades by a fifth each day. A tenth of the spread is taken off as the charge for not being sure. Every move meets the same worlds, so two moves differ by what is known and not by luck.
4. **The dials** (`BRAIN_DIALS`) are choices, not measurements: a cent now 1, a cent later 1, a visit 5 cents beyond what is spent on it, a followed sponsor line 10 cents (shops pay by the month, so no payment follows a tap).
5. **Before a campus has counts it chooses what the rules choose** between territory, play and an offer. Only counts move it from there. A test holds this.
6. **What it learns from:** closed player-days of the last 28, per move, kept apart by whether there was a game to play. A player-day counts once, only when there was something to choose (for a card the brain chose, by its own rules too), and only once the next day is over. A payment belongs to the last matching offer in the 24 hours before it (ADR-0033); one taken back does not count. A visit is a day on any page, and money counts at the campus the ledger booked it to. The counts are per campus and held for an hour.
7. **Adults only.** *(Amended by ADR-0059: going past the line that Afterclass is 18 and over is not a confirmation here. It still takes a checkout's box or an answer to the old question.)* It is asked only about players who confirmed 18 or older (a player who said they are under 18 stays under 18 whatever box they tick at checkout, here and in O-01), and learns only from cards shown after they did (a stored thought says so, since only a known adult is thought about; the day on the account is written again by every checkout). Load-test accounts teach it nothing. This is ADR-0023 §2.4, unchanged.
8. **What it knows about a player** is four facts (`BrainPlayer`): days here of the last 28, how many days they could have been, days this week they passed offers over, and whether they paid this week. The last two only ever stop offers. It is never told what a player has spent in all, and it never sets a price: prices are the same for everyone.
9. **It watches first.** Its thought is stored beside the decision (`decisions.thought`), the rules' choice is shown, and `GET /api/v1/staff/brain` says where the two differ. `brain.liveFrom` in the reward table is the campus day it starts choosing, for half of these players by a fixed hash, mixed so its halves cut across every other test's. It is 0 (no day) by default: the judge (ADR-0046) starts it when O-01 is over, because both draw from the same players and going live early would halve O-01's sample. While live, one player-day in ten takes an allowed move at random, so moves it does not favour keep being measured.
10. **Going live is C-01** (`EXPERIMENTS.md`). It keeps its half only if that half earns more per player with no drop in visits.
11. **One name, one set of rules.** The brain is a stored policy version (`SENTINEL.md` §2), and a test freezes its answers under the name `brain-1`: changing what it would choose means a new name. *(It is `brain-2` since [ADR-0065](0065-every-game-in-the-algorithm.md), which gave it one more thing to choose.)*
12. **The core is held pure.** `apps/api/src/core-pure.test.ts` reads every file of `@quad/core` and fails on a clock, chance, a time zone or language taken from the machine, or anything from outside. These are Cherry's engine checks. They found four existing slips (three orderings that followed the machine's language, one weekday that followed its time zone), fixed in the same change.

## 3. Consequences

+ A choice is argued in cents, and the argument is stored: "why did it show this" has an answer for 90 days.
+ It improves by itself inside fixed limits: new counts move the choice within the hour, and no count can move a hard rule.
+ If a read fails, the thought is left out and the card comes as before.
− With few adult players it stays near its guesses for a long time. It says so through a wide spread, not through a wrong certainty.
− While it only watches it learns from what the rules showed. The rules show nothing only when nothing is eligible, so "show nothing instead of an offer" stays a guess until it is live and trying it.
− "Came back" is a visit the next UTC day, from any cause. Between halves picked by a hash that evens out; within one campus's counts it is an association.
− Two or three more reads for each adult homepage view (the player's facts), one heavier read per campus per hour, and about a kilobyte more on the decision's row. No extra write.
− The dials are opinions. Changing one is a new policy name.

## 4. Alternatives considered

- **Let it choose from the first day.** Rejected: it would break O-01, and nobody could say what it would have done.
- **A trained model.** Rejected for now: there are not enough closed player-days to train on, and it could not say why.
- **A model per player.** Rejected: it is the profiling ADR-0023 leaves to an attorney, and one player has too few days to learn from.
- **Score by taps.** Rejected: that is O-01's bandit, and it cannot tell a tap that pays from one that drives a player off.

## 5. Affected docs and contracts

Migration `20270215100000_brain` (one nullable column, additive). `GET /api/v1/staff/brain`. `brain.liveFrom` in the reward table. `EXPERIMENTS.md` C-01, `GAMEPLAY.md` §14, `SENTINEL.md` §2, `DATABASE.md`, `API.md`, `PRIVACY.md` and `/privacy`.

## 6. When to revisit

- C-01 is read.
- An attorney determination on under-18 players is recorded.
- A second screen asks the brain: it brings its own moves and its own hard rules.
