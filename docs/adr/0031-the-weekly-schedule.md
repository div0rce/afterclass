# ADR-0031: A Weekly Runs Monday to Friday, and a Game Can Come Back

- **Status:** **Accepted** · **Date:** 2026-12 · **Deciders:** Product owner (spring plan approved 2026-12-20, "The weekly game" and decision 17) · **Linked docs:** ADR-0018, `docs/MULTI_TENANCY.md` §12a, `docs/LIVEOPS.md` §3, `docs/ANALYTICS.md` §13, `docs/FRONTEND.md`

## 1. Context

ADR-0018 released one game every 7 days from Week 01, at the hour of the launch, each game running one week and never again. The spring plan asks for something else:

- "A weekly runs Monday to Friday and builds across the week", ending in a Friday result.
- Launch day is the first day of classes, a Tuesday (Jan 19, 2027), and the next weeks open on Mondays: Jan 25, Feb 1, Feb 8, Feb 15.
- The lineup is Quad, RPS brackets, the campus bracket, a re-run of whichever of the first three brought most players back, then The Hunt. After that the best game returns every other week.
- The registry still listed four games that were never built (Six Degrees, Outbreak, Hitman, The Button) and showed their covers and dates on the homepage.

## 2. Decision

1. **Week 01 opens at `AFTERCLASS_WEEK1_AT`, whatever day that is. Every later week opens at midnight on a Monday** on the launch campus's clock (`weekSlots` in `@quad/config/games`).
2. **A week closes when its Friday ends** (midnight starting Saturday on the campus clock). A launch on a Saturday or Sunday runs through the following Friday.
3. **Breaks are still skipped, not filled** (ADR-0018 §2.1 stands): a Monday in a quiet phase of the launch campus is not a week, and the lineup waits for the first Monday back. With a Jan 19, 2027 launch the weeks open on Jan 19, Jan 25, Feb 1, Feb 8, Feb 15, Feb 22, Mar 1, Mar 8 and Mar 22; Mar 15 is spring recess.
4. **A game can run more than one week.** Each game keeps the week it first runs in (`week` in the registry). A week in `RERUN_WEEKS` (week 4) brings a game back, and an operator names it in `AFTERCLASS_GAMES_FILE` under one key that is not a game: `{ "schedule": { "4": "rps" } }`. The same key adds weeks past the registry (`"6": "quad"`). Only a registered weekly game is accepted, and an entry never replaces a game's own first week. Until it is named, the week is shown as a week that brings one back, with no game promised.
5. **A game is live in every week it runs and ended between and after them**, and stays open to play once it has been out (`withStatus`). A page that asks "is this game released" (RPS, the bracket) gets the same answer as before.
6. **The lineup is the plan's.** The registry holds Quad (week 1), RPS (week 2), and the campus bracket (week 3, `/bracket`) as weekly games. The Hunt (`/hunt`) is a staged game: staff open it (docs/DROPS.md §11), so it has no release date of its own, and its registry entry names week 5 as its planned week (`plannedWeek`), which is where the arcade lists it. The four unbuilt games (Six Degrees, Outbreak, Hitman, The Button) are out of the registry, so they have no week, date or page. Their covers stay on the arcade under "Later" with no day named, at the owner's ask (Dec 24, 2026). A game that is not enabled is never linked.
7. **One release alert per game, as before** (ADR-0018 §2.5): a re-run sends none. Its week is on the arcade and in the feed.
8. **Weekly return is counted per week of the lineup**, re-run weeks included (`loadWeeks`), from one week's opening to the next.

## 3. Consequences

+ The arcade, the release alerts, RPS, the bracket and the Growth report read one schedule that matches the dates in the plan.
+ Bringing a game back is a line in the games file and a restart, not a release.
+ The homepage no longer shows games that do not exist.
− A pinned `releaseAt` with no pinned `endsAt` now ends five days later, not seven.
− Week boundaries moved from the launch hour to campus midnight on Monday, so weekly return for weeks already counted under the old boundaries would differ. Launch is not set in production, so no week has been counted.
− A weekly is over on Saturday and Sunday. The arcade then features the game that just ended, still open, and counts down to Monday.

## 4. Alternatives Considered

- **Keep 7-day steps from the launch hour.** Rejected: weeks would open on Tuesdays at 5 pm and a "Friday result" would land mid-week.
- **Move launch to Monday Jan 18.** Rejected: it is the day before classes, inside winter break, when no release is allowed (ADR-0018).
- **Give a re-run its own registry entry** (`rps2`). Rejected: scores, plays and achievements key on the game id, and a second id would split them.
- **Pick the re-run in code from the return numbers.** Rejected for now: the plan reads the numbers on Feb 15 with the owner, and the choice is one line. The Growth report already shows weekly return per week.

## 5. Affected Docs / Contracts

`MULTI_TENANCY.md` §12a, `LIVEOPS.md` §3, `ANALYTICS.md` §13.6, `FRONTEND.md` (the arcade), `PLATFORM.md` §1, ADR-0018 (§2.1 "every 7 days … at the same hour" is replaced by §2.1 to §2.3 here).

## 6. Migration / Rollout Notes

No data changes. Set `AFTERCLASS_WEEK1_AT` to the launch instant as before (for Jan 19 at campus midnight: `2027-01-19T05:00:00Z`). Name week 4's game in the games file once the first three weeks have run.

## 7. Follow-Up Actions

A second campus with its own calendar and clock: decide whether its weeks follow its own Mondays (ADR-0018 §7).

## Document Control
- **Path:** `docs/adr/0031-the-weekly-schedule.md` · **Acceptance:** ☑ Monday to Friday ☑ breaks skipped ☑ re-run weeks named by an operator ☑ tests in `apps/web/src/platform/games.test.ts` and `apps/api/src/platform/activity.test.ts`.
