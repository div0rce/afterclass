# ADR-0059: Afterclass Is for People 18 or Older: One Line, Not a Question

- **Status:** **Accepted** · **Date:** 2027-01 · **Deciders:** Product owner (the overhaul, 2027-01-01) · **Amends:** ADR-0023 §2.4, ADR-0045 §7, ADR-0050 · **Linked docs:** ADR-0044, `docs/TERMS.md` §2, `docs/PRIVACY.md` §8, `docs/PROFILES.md` §5a, `docs/FRONTEND.md` §9b, `docs/API.md`

## 1. Context

First run asked everybody "18 or older, or under 18?" between their class and their character. The owner asked for the question to go and for the rule to be said instead: by using Afterclass you are 18 or older.

Three things hang on the old answer. A player who said they are under 18 is not named in the feed, is shown no game for adults, and is offered nothing to buy. A player who never said is kept out of the games for adults. And offers chosen from what players tap (O-01, the brain) are tried only on players who said they are adults.

## 2. Decision

1. **Afterclass is for people 18 or older, and says so once.** The line is where the Terms are agreed to, under the email in first run: "By going on you confirm you're 18 or older and agree to the Terms and Privacy Policy." There is no question and no birthday. Going on records `User.ageLineAt`.
2. **Everybody already here passes the line once.** An account from before it is taken to one screen the next time it opens Afterclass, on the site or in the app, before anything else (`unfinished`, `setup.ts`). It keeps its name, class, room and everything it has.
3. **"Under 18" stands.** An account that told us so is told that Afterclass is now 18 and over, and that its account stays as it is. Going on records that it saw the line and changes nothing else: it is still treated as under 18 everywhere. Only the player can change the answer, in Settings, where the question is now shown to nobody else. Nothing is deleted and no under-18 code path is removed.
4. **The line is enough to play, and not enough to sell.** An account past it, which never said "under 18", may see and play what is for adults (ADR-0050, Valentine, Passing) and show an Instagram handle. Afterclass+ and the store still ask for a box to be ticked at every checkout (`PAYMENTS.md` §4). Nobody is enrolled in an offers test, thought about by the brain, or sent a membership message on the strength of the line: that still takes what a player said themselves, at a checkout or in the old question.
5. **The server decides.** `ageOf` and `ADULT` (`packages/db/src/platform/accounts.ts`) are the one rule, in code and as a query. `PATCH /api/v1/account` takes `ageLine: true` and nothing else for it: there is no taking it back.
6. **An app from before the line still works.** Its age question is still an answer the server takes.

## 3. Consequences

+ One screen of first run asks one thing less, and the rule is in the Terms, the Privacy Policy and at the door in the same words.
+ A player who never answered is no longer turned away from a game for adults with a question.
− A line that is passed by going on is a weaker statement than an answer. That is why it opens no offer and no payment.
− A player under 18 who signs up from now on and passes the line is treated as an adult for play. We do not check ages, and say so in the Terms.
− The App Store's own age rating, its age signals, and state laws on app stores are a separate matter for the owner. Nothing here reads a signal from Apple.

## 4. Alternatives Considered

- **Keep the question and turn away whoever says "under 18":** rejected. It teaches people which answer works, and would lock out players who told the truth.
- **Treat everybody past the line as an adult, old answers included:** rejected. Somebody told us they are under 18; a line they pass later is not a reason to forget it.
- **Delete accounts that said "under 18":** rejected. Nobody asked for it, and it cannot be undone.
- **Let the line count at checkout too:** rejected. Money keeps its own box, every time.

## 5. When to Look Again

- A law or the App Store requires a check of age, or an age signal to be honored.
- Counsel advises that accounts that said "under 18" be closed.

## 6. What Changes

Migration `20270319090000_age_line` (one column, null for everybody). `AccountDetails.ageLine`, `SessionResponse.ageLine`, `PATCH /api/v1/account` `{ageLine: true}`. First run's `line` step, and no age keys on the class step, on the site and in Swift. `TERMS.md`, `PRIVACY.md`, `/terms`, `/privacy`.

## Document Control

- **Path:** `docs/adr/0059-eighteen-and-over.md` · **Acceptance:** ☑ an account that said "under 18" stays so past the line (`platform-details.integration.test.ts`) ☑ the line opens what is for adults and no offers test ☑ no first run ends without the line or an older answer ☑ an account from before is taken to it from any page (`setup.test.ts`, `game-bar.test.tsx`) ☑ the Terms and the Privacy Policy say it on the page and in the doc alike (`legal.test.ts`) ☐ counsel has read the line.
