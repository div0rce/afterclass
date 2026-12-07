# ADR-0018: A Break-Aware Release Schedule, and One Alert per Release

- **Status:** **Accepted** · **Date:** 2026-12 · **Deciders:** Product owner (plan approved 2026-12-06, milestone M4) · **Linked docs:** `docs/LIVEOPS.md`, `docs/NOTIFICATIONS.md` §13, `docs/MULTI_TENANCY.md` §12a, `docs/PRIVACY.md`, ADR-0015

## 1. Context

The Afterclass lineup releases one game a week from Week 01 (`AFTERCLASS_WEEK1_AT`, default Tue Dec 1 2026, 5 pm New York). Counted straight, Weeks 05 and 06 landed on Dec 29 and Jan 5: Rutgers winter break, when students are away and every rival or promotional push is already held (`LIVEOPS.md` §3, `promoPushesAllowed`). A release nobody is told about, to a campus that is not there, wastes a game's one launch. The only way round it was an operator pinning dates in `AFTERCLASS_GAMES_FILE`, and nothing recorded the decision.

Players can also ask to hear when a new game comes out (`consents.releaseEmail`, unticked by default, in first run and settings), or turn on the "Weekly release" text switch. Nothing sent anything on a release.

## 2. Decision

1. **Breaks are skipped, not filled.** The weekly release slots still fall every 7 days from Week 01, at the same hour. A slot whose instant is in a LiveOps quiet phase of the launch campus (`promoPushesAllowed(undefined, at)` is false: winter break, Thanksgiving and spring recess) is skipped. The release is not pulled earlier or moved to an odd day: the lineup waits, and the next game takes the next weekly slot after the break. With the default Week 01: Dec 1, 8, 15, 22, then Jan 19 and 26 (Dec 29, Jan 5 and Jan 12 are skipped).
2. **The dates come from the calendar already in the code.** The window is the Rutgers–New Brunswick 2026–27 calendar in `@quad/config` (`RUTGERS_NB_2026_27`, from the Rutgers Office of Scheduling, in gradpath's term shape; added in #122). Winter break there runs from the day after the last fall final (Dec 22) to the day before spring classes (Jan 19). No new dates were added.
3. **One schedule for web and API.** The schedule moves from `apps/web` to `@quad/config/games` (a server-only subpath: it reads the games file), so the landing page and the API's release alerts read the same dates.
4. **An operator's pinned date wins.** A `releaseAt` set in `AFTERCLASS_GAMES_FILE` is used as given, even inside a break. Release alerts are promotional, so a release pinned inside a break goes out without any alert.
5. **One alert per release per player, only to those who asked.** When an enabled game comes out, each real, active player with `consents.releaseEmail` on gets one inbox line (`release.out`) and, where mail can go, one email with a one-click unsubscribe. The opt-in stays off by default. Players who did not opt in, and load-test accounts (`User.isSynthetic`), get nothing. A `release_alerts` row (game, player) is inserted with the inbox line in one transaction before the email is sent, so a second pass or a second server sends nothing twice. The email is sent at most once: a failed send is logged and the inbox line stands. Without a signing key (`AFTERCLASS_HASH_SECRET`) no email goes, because it could not carry an unsubscribe link. Alerts go out only in the 24 hours after a release.
6. **The release text has its own opt-in.** Players with the existing `release` text switch ("Weekly release") get one `weeklyRelease` text per game through the text service, keyed `release:<game id>`, whether or not they ticked the release-alert box. The two opt-ins stay separate because text consent is recorded on its own terms (`NOTIFICATIONS.md` §1).

## 3. Consequences

+ No game launches into an empty campus, and the break is free for development and for preparing the launches after it.
+ The landing page, the countdown and the alerts cannot disagree about a date.
+ A player who asked hears about a release once, in the app and by email, and can stop it from either the email or settings.
− The season runs longer by the length of each break.
− The release-alert opt-in now covers the inbox line too, not only the email. Its wording changes in first run and settings to match ("Tell me when a new game comes out").
− Breaks at other campuses do not move the schedule: it follows the launch campus, as the platform host's time zone does.

## 4. Alternatives Considered

- **Move each release out of the break to the last day before it or the first day after it.** Rejected: it breaks the fixed weekly hour players learn, and crowds releases together at the edges of the break.
- **Keep releasing through the break and hold the alerts.** Rejected: a game would launch with nobody told and nobody there.
- **Pin the dates in the games file.** Rejected as the default: it repeats every season and leaves no record. It stays available for one-off changes.
- **In-app alerts for everyone, email opt-in.** Rejected: the owner asked for alerts to opted-in players; one switch is simpler to explain.

## 5. Affected Docs / Contracts

`LIVEOPS.md` §3, `NOTIFICATIONS.md` §13, `MULTI_TENANCY.md` §12a, `DATABASE.md` (`release_alerts`), `PRIVACY.md` and `/privacy`, `API.md` (unsubscribe kind `release`), `FRONTEND.md` §9b.

## 6. Migration / Rollout Notes

One additive table (`release_alerts`). The API now reads `AFTERCLASS_WEEK1_AT` and `AFTERCLASS_GAMES_FILE` too; on the home host both apps share `quad.env`, and in Compose the API gets the same variables and mount as the web app.

## 7. Follow-Up Actions

When a second campus with its own calendar launches, decide whether the lineup follows each campus's breaks separately.

## Document Control
- **Path:** `docs/adr/0018-break-aware-release-schedule.md` · **Acceptance:** ☑ break rule ☑ skipped, not moved ☑ calendar source named ☑ alert opt-in and idempotency ☑ tests named in `NOTIFICATIONS.md` §13.
