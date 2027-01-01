# ADR-0055: The Household: Roommates Who Said Yes, No Blame, No Money Moved

- **Status:** **Accepted** · **Date:** 2027-01 · **Deciders:** Product owner (campus games and roommate tools, 2027-01-01) · **Linked docs:** ADR-0011, ADR-0013, ADR-0015, `docs/HOUSEHOLD.md`, `docs/ROOM.md`, `docs/ECONOMY.md`, `docs/PRIVACY.md`

## 1. Context

Students who live together argue about dishes and money. Chore apps answer with a scoreboard of who did not do theirs, which starts the argument instead of ending it, and split-the-bill apps are one more account for everyone to make. Afterclass already has the people, a room to draw and tickets to pay with.

Three things could go wrong. A shared list can be used to shame one person. Photos taken at home are private. And an app that holds rent money is a payments company.

## 2. Decision

1. **A household is two to eight people who each said yes**, one at a time, and anyone leaves at once.
2. **The page never says who is behind.** A turn whose day went by is not sent to anyone. The shared room gathers dust, which names nobody.
3. **The reward is for the household.** Small tickets for each chore, three a day at most, and 10% more from playing for everyone after a whole week. Nothing is taken away for a week that was not whole.
4. **A photo is optional and stays in the home.** Only people who live there can open it, its metadata is dropped, it goes after seven days, and no other company is sent it. What a model on our own server thinks of it is a joke at most and never changes what was paid.
5. **Afterclass never moves the money.** It keeps the count of who paid what and says the fewest payments that settle it. No payment link, no stored bank detail.
6. **Off until an operator turns it on.**

## 3. Consequences

+ A second reason to open the app that needs nobody else on campus, only the people at home.
+ Every ticket it pays goes through the ledger with a key, so a chore pays each person once however often it is ticked.
− The list trusts people. Somebody can tick a chore nobody did. The prize is 30 tickets a day at most, and a roommate would know.
− Somebody who carries the house alone cannot point at it here. That talk is left to people.
− Seven-day photos mean nothing can be proved later.

## 4. Alternatives Considered

- **Show who did how much:** rejected. It is the scoreboard this is meant to replace.
- **Need a photo before a chore pays:** rejected. It turns a favor into surveillance at home, and there is no way to take part without a camera.
- **Send photos to a hosted model:** rejected. They are pictures of the inside of somebody's home.
- **Pay each other inside the app:** rejected. It needs licenses and identity checks, and other apps do it well.
- **Use the crew (`guilds`) as the household:** rejected. A crew is up to a whole floor and is public; a household is private and small.

## 5. Affected Docs / Contracts

New `@quad/core` module `household`. New tables `households` and twelve `household_*` (migration `20270313090000_households`, additive). New routes under `/api/v1/household`. New ledger kinds `household.chore` and `household.buff`. New bell kinds `household.invite`, `household.joined` and `household.whole`. New optional environment variable `UCOMPUTE_VISION_MODEL`. `API.md`, `DATABASE.md`, `FRONTEND.md`, `ECONOMY.md`, `UCOMPUTE.md`, `IOS.md`, `PRIVACY.md` and `/privacy`.

## 6. When to Revisit

- It is switched on and the counts in `HOUSEHOLD.md` §9 are read.
- A model that reads pictures runs on the server.

## Document Control

- **Path:** `docs/adr/0055-the-household.md` · **Acceptance:** ☑ a chore pays each person once ☑ only the household opens a photo ☑ no slipped turn is sent ☑ nothing moves money ☑ tests listed in `HOUSEHOLD.md` §10.
