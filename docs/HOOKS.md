# Hooks: What Afterclass Uses, and What It Never Will

Everything built to bring a player back or get somebody to pay, in one list, with what each one is (ADR-0044). The list is code (`packages/core/src/platform/hooks.ts`); a test fails when this page and the code differ.

## In use

The first word of a name says what picks it: `next` is the homepage card (the brain, the bandit and the fixed rules), `feed` is the feed's mix, `winback` is the one message sent as a payment is about to be lost, and `fixed` is anything that follows a plain rule and learns nothing.

| Hook | What it does | Asks for money | Depends on what the player did | Players under 18, or of unknown age | How it stops |
| --- | --- | --- | --- | --- | --- |
| `next.territory` | Says how many of your cells were painted over | No | Yes | Same as anyone | Pass it by |
| `next.play_quad` | Says you have not played Quad today | No | Yes | Same as anyone | Pass it by |
| `next.play_game` | Your own next step in a game, when there is nothing of yours on Quad and nothing on offer | No | Yes | Same as anyone | Pass it by |
| `next.sponsor_offer` | Shows a shop’s line | A shop paid, and it says so | Yes | In turn, never aimed | Pass it by |
| `next.plus_offer` | Says Afterclass+ is open | Yes | Yes | Never if under 18, never aimed if unknown | Pass it by |
| `next.store_offer` | Says the store is open | Yes | Yes | Never if under 18, never aimed if unknown | Pass it by |
| `next.none` | Shows nothing | No | No | Same as anyone | Pass it by |
| `feed.round` | Ten to thirty seconds of a game, in the card. There is always another | No | Yes | Same as anyone | Pass it by |
| `feed.said` | How the campus answered a day’s question, to vote on | No | Yes | Same as anyone | Pass it by |
| `feed.call` | Two answers to a day’s question: which did more players give | No | Yes | Same as anyone | Pass it by |
| `feed.match` | A quick match | No | Yes | Same as anyone | Pass it by |
| `feed.moment` | A game another player finished, to try yourself | No | Yes | Same as anyone | Pass it by |
| `feed.game` | Your own next step in a game: today’s run, the next cook, an upgrade in reach, your turn in a camp | No | Yes | Same as anyone | Pass it by |
| `feed.pixel` | One pixel to place | No | Yes | Same as anyone | Pass it by |
| `feed.room` | A friend’s room to visit | No | Yes | Same as anyone | Pass it by |
| `feed.board` | Where you stand on a board | No | Yes | Same as anyone | Pass it by |
| `feed.earlier` | Older news, up to two weeks back | No | Yes | Same as anyone | Pass it by |
| `feed.crew` | A crew with a free seat, or an event coming up | No | Yes | Same as anyone | Pass it by |
| `feed.hint` | Where a drop may be | No | Yes | Same as anyone | Pass it by |
| `winback.leaving` | One message to a member who cancelled, before it ends | Yes | Yes | Never if under 18, never aimed if unknown | Settings, or the link in it |
| `winback.unpaid` | One message about a membership left at checkout | Yes | Yes | Never if under 18, never aimed if unknown | Settings, or the link in it |
| `winback.store_unpaid` | One message about a store item left at checkout | Yes | Yes | Never if under 18, never aimed if unknown | Settings, or the link in it |
| `winback.ended` | One message after a membership ended | Yes | Yes | Never if under 18, never aimed if unknown | Settings, or the link in it |
| `fixed.streak` | Counts days played in a row, with freezes to protect it | No | Yes | Same as anyone | Pass it by |
| `fixed.daily` | One game a day that ends at midnight, and a push when it settles | No | No | Same as anyone | Settings, or the link in it |
| `fixed.rival` | Tells you somebody passed you | No | Yes | Same as anyone | Settings, or the link in it |
| `fixed.chase` | After a round of Deadline, how many points behind the next player of today you are | No | Yes | Same as anyone | Pass it by |
| `fixed.night` | One thing wrong at the desk in Deadline each night, the same for the whole campus, and what is wrong tomorrow | No | No | Same as anyone | Pass it by |
| `fixed.nights` | Which of Deadline’s five nights you have handed one in on this month | No | Yes | Same as anyone | Pass it by |
| `fixed.crew` | A crew’s weekly challenge | No | No | Same as anyone | Pass it by |
| `fixed.gear` | Upgrades for a solo game, earned by playing it and never sold | No | Yes | Same as anyone | Pass it by |
| `fixed.today` | One run a day of a solo game, the same for the whole campus | No | No | Same as anyone | Pass it by |
| `fixed.invite` | Tickets for a friend who joins and plays | No | No | Same as anyone | Pass it by |
| `fixed.drop` | A limited item to scan at a place, with the stock that is left | No | No | Same as anyone | Pass it by |
| `fixed.ladder` | Fat Sandwich’s cooks: beat one to meet the next, and start over each month | No | Yes | Same as anyone | Pass it by |
| `fixed.special` | Fat Sandwich’s special: one rule that is different each day, for everybody | No | No | Same as anyone | Pass it by |
| `fixed.chain` | After a round, your next step in another game. Never anything for sale | No | Yes | Same as anyone | Pass it by |
| `fixed.text` | A text, only to a player who asked for texts | No | Yes | Same as anyone | Settings, or the link in it |
| `fixed.release` | An email when a new game is out | No | No | Same as anyone | Settings, or the link in it |
| `fixed.school` | One email when a school somebody asked for opens | No | No | Same as anyone | Settings, or the link in it |
| `fixed.rematch` | Squirrels: the same two again, best of three, for twenty seconds after a match | No | Yes | Same as anyone | Pass it by |
| `fixed.twist` | Squirrels: one rule is different each day, the same for everyone | No | No | Same as anyone | Pass it by |
| `fixed.cards` | Squirrels: four more cards to choose from, each after a number of finished matches, won or lost | No | Yes | Same as anyone | Pass it by |
| `fixed.season` | Squirrels: a rank that is climbed again each month, with a badge for a lobby reached | No | Yes | Same as anyone | Pass it by |
| `fixed.plus` | Afterclass+, which renews until it is cancelled, and a notice when a card fails | Yes | No | Same as anyone | Cancel |
| `fixed.camp` | One bell line when the other player in your camp has taken their turn and the night fell, never two unread | No | Yes | Same as anyone | Pass it by |
| `fixed.store` | The starter pack, the season pass and limited items | Yes | No | Same as anyone | Pass it by |
| `fixed.sponsor` | A shop’s card in the feed or line on a page, drawn by the shares it bought | A shop paid, and it says so | No | Same as anyone | Pass it by |

## Never built

| Ban | What it is | Whose rule |
| --- | --- | --- |
| `paid-chance` | A random reward paid for with money | ADR-0015 rule 7 |
| `made-up-number` | A count, deadline, stock or price that is not read from stored data | ADR-0015 rule 1 |
| `hidden-ad` | A paid placement that does not say so | ADR-0015 rule 6 |
| `aimed-at-minors` | Something for sale, aimed by behaviour at a player under 18 or of unknown age | ADR-0023 §2.4 |
| `bought-power` | Money that changes how well a player plays | NG-PURCHASE-POWER |
| `cash-prize` | A prize worth money | NG-PAYMENTS |
| `no-way-out` | Something a player cannot make stop | ADR-0015 rules 3 and 4 |

A cancel that is harder than the sign-up, a charge the buyer was not shown and wording that pressures are held elsewhere: `platform-plus.integration.test.ts`, `platform-store.integration.test.ts` and `pnpm check:copy` (ADR-0015).

## How it holds

- **Nothing can be picked that is not listed.** Each picker's moves are a closed list in the types, and every one needs an entry here before the code compiles. A new file that sends an email, a push or a text fails a test until it is given one.
- **Nothing listed breaks a ban.** `hooks-rules.test.ts` runs with `pnpm check` on every pull request, and for each ban it also breaks a good hook on purpose and sees it caught.
- **The brain asks again as it picks.** A move whose hook breaks a ban is dropped before any score, whatever it is worth.
- **Every screen the brain can meet is tried**, with counts that make each offer look worth a fortune. It never sells over a game, to somebody who paid this week, or to somebody who passed on offers three days running.
- **What an entry says is a claim, and each names the test that holds it.** The list cannot tell that a `stored` number is made up; the named test and the review can. Change what a hook does and its entry changes in the same pull request.

## Adding one

Write its entry first. If a ban catches it, it is not built: changing a ban takes a decision record the product owner signs (`NON_GOALS.md`).

## Document Control

- **Path:** `docs/HOOKS.md` · **Owner:** product owner · **Linked:** ADR-0015, ADR-0023, ADR-0045, ADR-0046, ADR-0039, ADR-0044, ADR-0060, `NON_GOALS.md`
