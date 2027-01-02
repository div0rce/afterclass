# ADR-0062: Drunk Deadline Is "Deadline" in the iPhone App, Behind a Switch of Its Own, and Has a New Trouble Each Night

- **Status:** **Accepted** · **Date:** 2027-01 · **Deciders:** Product owner (asked for the game in the app and picked its name there and the five nights, 2027-01-01) · **Amends:** ADR-0050 §2.6 and §6 · **Linked docs:** ADR-0044, ADR-0047, ADR-0048, ADR-0050, `docs/DEADLINE.md`, `docs/RUNS.md`, `docs/IOS.md`, `docs/HOOKS.md`

## 1. Context

ADR-0050 kept Drunk Deadline out of the iPhone app until the app's age answers declare alcohol references. The App Review Guidelines, read on 2027-01-01 (developer.apple.com/app-store/review/guidelines), ask for more than that:

- **4.3(b)** names "drinking games" among the apps that "do not add value to the App Store", and says repeated submissions may end in removal from the developer program.
- **1.4.3** does not permit apps that encourage "excessive amounts of alcohol", and makes no exception for an app rated 18+.
- **2.3.8** holds the name, icon and pictures in the store to a 4+ audience, whatever the app is rated.
- **4.7** and **4.7.5** hold games shown in a web view to the same rules, with a way to keep the young ones out of what they may not play.
- **2.3.1(a)** and **2.3.6** ask for new features to be named to the reviewer and for age questions to be answered honestly.

The game itself shows no drink, bottle or party, and never rewards drinking. Its name is what says "drinking game".

Separately, a round was the same every time: nothing brought a player back the next day.

## 2. Decision

1. **In the iPhone app the game is called Deadline.** The registry holds the second name (`appName`), and the server sends the right one for where it was asked from: the page, its cover, the boards, a profile and the tab title. On the site the name does not change.
2. **Nothing in the app says "drunk".** No Swift file, drawing or line, and no file the game's page is made of. A test reads them.
3. **A switch of its own.** `{ "deadline": { "enabled": true, "app": true } }` opens it in the app. Without `app`, the app has no such game, as before. Off by default.
4. **Who may see it does not change** (ADR-0050 §2): only an account that has said 18 or over, asked on every request.
5. **The switch is turned on only with honest age answers.** "Alcohol, tobacco, or drug use or references" is declared, because Apple's own examples include drunken behavior; the game is named in the notes to the reviewer; and it is in no store picture or description.
6. **One thing is wrong at the desk each night**, in turn: a cat on the keys, the power going out, a fan, tabs that trade places, a phone that rings. It is the same for the whole campus, read off the seed the server deals, so the server's replay needs nothing new and there is no migration.
7. **Three reasons to come back, each in the hook registry** (`docs/HOOKS.md`): how far the next player of today is ahead, what is wrong tomorrow, and which of the five nights were handed in this month. All three are read from stored runs. Nothing is sold by any of them, and none changes how a round plays.
8. **The first round is a practice one** that teaches by being played (`docs/DEADLINE.md` §4). It is never lost, sent or scored.

## 3. Consequences

+ The app can have the game without the word that most invites a refusal.
+ A player has something new each day, and everybody on campus has the same thing to talk about.
− **Apple may still refuse it.** These changes lower the risk and do not remove it. If it is refused, the switch takes the game out of the app with no new build.
− Two names for one game: a player who met it in the app finds "Drunk Deadline" on the site.
− Scores are set on nights that are not equally hard, so the best ever belongs to an easy night. Today's board compares one night with itself.
− Rules version 2: a round dealt before the change is refused once, with "Reload to play the new one".

## 4. Alternatives Considered

- **Keep the name and answer 18+:** rejected for the app. 4.3(b) is about the kind of app and has no age in it.
- **Rename it everywhere:** the owner named it; it is theirs to change.
- **A semester of harder classes to unlock:** longer to build, and newer players fall behind.
- **A friend's round played beside yours:** nothing to play against until a friend has played.

## 5. Affected Docs / Contracts

`GameSeed.appName`, `nameOf`, `titleOf`, `inAppToo`; `RunHome.name` and `RunHome.nights`; `RunRules.nights`, `runs.nightOf`, `runs.seedFor`; `deadline.RULES.version` 2. `DEADLINE.md`, `RUNS.md`, `API.md`, `IOS.md`, `FRONTEND.md`, `HOOKS.md`, `PRIVACY.md` and `/privacy`. No table and no migration.

## 6. When to Revisit

- Apple answers a submission, either way.
- The guidelines above change.
- Players stop coming back for the five nights: a sixth is one entry in `TROUBLES` and a drawing.

## Document Control

- **Path:** `docs/adr/0062-deadline-in-the-iphone-app.md` · **Acceptance:** ☑ the app has no such game until its switch is on ☑ switched on, it is called Deadline and no file of the app says "drunk" ☑ everybody on campus is dealt the same night ☑ a night is marked only by a round the server scored ☑ tests in `apps/api/src/platform/deadline-rules.test.ts`, `apps/api/src/__tests__/platform-deadline.integration.test.ts`, `apps/web/src/platform/deadline.test.tsx`, `apps/web/src/platform/games.test.ts` and `scripts/e2e-deadline.mjs`.
