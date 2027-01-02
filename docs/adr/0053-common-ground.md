# ADR-0053: Common Ground: the Promise Comes before the Options, and a Day Is a Turn

- **Status:** **Accepted** · **Date:** 2027-01, amended the same month (§2a) · **Deciders:** Product owner (Common Ground, 2026-12-31) · **Linked docs:** ADR-0015, ADR-0047, `docs/GROUND.md`, `docs/PRIVACY.md`

## 1. Context

Common Ground is a survival game for two strangers: gather, promise, find out what you can really do, get through the night. What makes it different is the order. A player answers the other one before seeing their options, so a broken promise may be a lie or may be bad luck, and only the end of the run tells which.

An order like that is worth nothing if a page can look ahead. A first idea tied each day to a real day, which makes missing one a loss and a notification a nag.

## 2. Decision

1. **The options do not exist until the answer is locked.** The server rolls them then, with its own randomness, in the transaction that stores the answer. A page that asks earlier is sent `null`, and so is anyone reading its traffic.
2. **A day is a turn, never a date.** The night falls when both have finished. No streak, no push, nothing lost by staying away.
3. **Silence is an answer and is shown as one.** It breaks nothing and earns nothing.
4. **Betrayal is part of the game, and it stays in the game.** It can come up from day 5 together. The one who was left keeps the huts and plays on. The campus card never names who left.
5. **At the end both are shown what the other was really offered.** It is the payoff, and it is what makes an honest player out of the next run.
6. **Partners exchange no words.** A username, a character, and the three answers. No chat, no contact details, and Block and Report on the card.
7. **The computer is the computer** (ADR-0047 §2.2), also when it finishes a run for somebody who left.
8. **The server replays the walk.** The page sends when it turned, never what it gathered.
9. **Stored under the player's own row, one act at a time.** A camp is one document changed under a row lock, so the same wood is never spent twice.

### 2a. Amendment: days that differ

The product owner found the loop dull for anybody who stays with it: every day was the same twenty seconds and the same question. Added, all inside a run and none of it carried to the next:

1. **Four places to gather,** opened by the day of a run. Skill and risk, by the same thumb and the same server replay.
2. **One thing out of the ordinary at a time.** Wolves and storms come on days that can be counted to; skies and visitors are rolled by the server.
3. **The wolves' night is a promise with no goods in it.** What is asked for is the watch, so the one good that cannot be stored is trust.
4. **A word is visible.** Each okay and what became of it, to the two in the camp only, and a broken one can be paid back. It is never a score outside the camp.
5. **What is built stays with whoever stays.** Leaving was already worth a full pack; now it also costs a home.
6. **The woods thin,** so a run that goes well still ends.
7. **One bell line when a night falls without somebody.** It says what the other player did, which is the one thing worth knowing. Never two unread, no push, no email. §2.2 stands: nothing is lost by not reading it.

Nothing is for sale in it and nothing follows a player from run to run but the best number.

## 3. Consequences

+ A promise is a real one for the player who makes it.
+ A run can be played at any pace, in any gap between classes.
− A partner can leave you waiting. After a day you may move on without it counting against you, and the computer takes the seat.
− The server does a little more work for each evening: it walks 400 steps.

## 4. Alternatives Considered

- **Send the options with the ask and hide them on the page:** rejected. Anyone can read what a page was sent.
- **One calendar day a turn:** rejected for now. It makes the game a duty. It stays easy to change (`GROUND.md` §9).
- **Upgrades that follow a player into the next run:** rejected for this game. Two strangers meet as equals, and a pack from the last run would decide who leans on whom.
- **More numbers on the same day** (colder nights, bigger asks): rejected. It makes a dull day a harder dull day.
- **Chat between partners:** rejected. It is a second product with its own safety problem, and the three answers are the game.
- **Letting the page say what was gathered:** rejected, for the same reason as a score sent by a page.

## 5. Affected Docs / Contracts

New `@quad/core` module `ground`. New tables `ground_lives`, `ground_camps` and `ground_days` (migration `20270311090000_common_ground`, additive). New routes under `/api/v1/ground`. New registry cadence `pair`: a game for two that is open at any hour and belongs to no week. New moment `ground.beat`. New visit action `ground.day`. `API.md`, `DATABASE.md`, `FRONTEND.md`, `MOMENTS.md`, `ANALYTICS.md`, `PRIVACY.md` and `/privacy`.

## 6. When to Revisit

- The product owner decides a day should be a real day.
- Most camps turn out to have a computer in them.

## Document Control

- **Path:** `docs/adr/0053-common-ground.md` · **Acceptance:** ☑ no response carries options before the answer ☑ one store is spent once under concurrent requests ☑ nothing in the rules reads a clock to move a camp on ☑ the computer is labelled on every screen ☑ tests in `apps/api/src/platform/ground-rules.test.ts`, `apps/api/src/__tests__/platform-ground.integration.test.ts` and `scripts/e2e-ground.mjs`.
