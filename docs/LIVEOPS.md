# Afterclass: the LiveOps calendar

What Afterclass does differently by the academic calendar: a nightly study-break hour during finals,
no rival or promotional pushes during breaks, and one shared answer to "this term". Built to ADR-0015:
every window and reason a player sees is true, and the calendar is the university's own.

## 1. The data

`packages/config/src/liveops.ts`, typed by `platform.CampusCalendar` in `@quad/core`.

- **Shape.** A campus calendar is a campus code, a title, an IANA time zone, a source and a list of
  terms. A term has the shape the owner's gradpath repo uses (`Term` in `backend/app/models.py`,
  `TermSeason` in `enums.py`): a term code (`2026FA`), a year, a season (`FALL`, `WINTER`, `SPRING`,
  `SUMMER`), a first and a last day. gradpath has no recess, reading-day or exam dates, so those are
  added from the source: `recesses`, `readingDays`, `finals`. Nothing else from gradpath is used.
- **Rutgers–New Brunswick 2026–27** (`RUTGERS_NB_2026_27`), from the Rutgers Office of Scheduling
  academic calendar (https://scheduling.rutgers.edu/academic-calendar/, read 2026-12-06):

  | Term | Dates |
  | --- | --- |
  | Fall 2026 (`2026FA`) | Classes Tue Sep 1 to Thu Dec 10; Thanksgiving recess Thu Nov 26 to Sun Nov 29; reading days Fri Dec 11 and Mon Dec 14; final exams Tue Dec 15 to Tue Dec 22 |
  | Winter session (`2026WI`) | Wed Dec 23 to Fri Jan 15 |
  | Spring 2027 (`2027SP`) | Classes Tue Jan 19 to Mon May 3; spring recess Sat Mar 13 to Sun Mar 21; reading days Tue May 4 and Wed May 5; final exams Thu May 6 to Wed May 12 |
  | Summer 2027 (`2027SU`) | Tue Jun 1 to Thu Aug 19 |

  The page covers New Brunswick only; it gives no separate term-end date, so a term ends on its last
  exam day. The weekend between the fall reading days is counted with them.
- **Which campus.** `campusCalendar(tenantId)`: Rutgers (`ten_rutgers`) has the calendar above; the
  platform host follows the launch campus, as it does its time zone. A campus with no calendar gets no
  LiveOps at all, which is exactly the behaviour before this existed.
- **A new year** is a new block of terms appended from the same source. Past the last date the phase is
  "outside the calendar" and LiveOps does nothing special, so a missing year degrades to today's
  behaviour rather than to a wrong one.

## 2. Phases

`platform.termPhase(calendar, now)` (pure, `packages/core/src/platform/liveops.ts`) answers the phase
of the campus-local calendar day `now` falls on:

| Phase | Days |
| --- | --- |
| `classes` | A fall or spring term day that is not a recess, reading day or exam day |
| `finals` | Reading days and exam days (label "Reading days" or "Finals week") |
| `break` | A recess, the winter session, and any gap between terms except after spring |
| `summer` | The summer session and the gap between spring finals and it |
| `null` | Outside the calendar's dates |

Days are campus wall-clock dates (`localDay`, the same as streaks in `RETENTION.md` §1), so a phase
changes at local midnight whatever the daylight-saving offset is: spring recess starts at 00:00 EST on
Sat Mar 13 2027 and ends at 00:00 EDT on Mon Mar 22, the day after clocks go forward.

`upcomingDates(calendar, now)` lists the phase starts ahead; `phaseChanges` the same over any range.

## 3. What LiveOps does

The rules are data (`LIVEOPS_RULES`), and the staff room reads the same rules:

- **Finals study break.** Every night of reading days and finals, 9 to 10 pm campus time, the games
  that have live windows (Quad) get a window with a reason: "Finals week study break".
  `platform.phaseWindow` finds the one running or next within a week; `GET /api/v1/games/live` sends
  whichever of it and the game's weekly window starts first (a tie goes to the calendar's, which has a
  reason), with `reason` and `reasonShort` on the window. The homepage says "Finals week study break,
  tonight 9–10 PM EST"; the game's LIVE light says "study break" during it (`GAMEPLAY.md` §11a,
  `FRONTEND.md` §9e). As with every window, nothing in the rules changes during it.
- **Quiet breaks.** During `break` no rival or promotional push goes out: email, in-app or text. The
  predicate is `promoPushesAllowed(tenantId, now)` in `@quad/config` (over `platform.pushesAllowed`).
  Every sender of a rival or promotional push calls it before queueing one and drops (not delays) what
  it refuses: a push about a rivalry is stale after a week away. Sign-in mail, receipts, verification
  codes and replies to something the player did are not pushes and never ask. Summer is not quiet:
  summer-session students are on campus. The rival pushes and the weekly campus email
  (`NOTIFICATIONS.md` §12) call it: a campus-day on a break is marked done unsent, and a campus on a
  break gets no weekly email while other campuses still do.
- **No releases on a break.** The weekly release schedule (`@quad/config/games`) skips every Monday that
  falls on a quiet phase of the launch campus; the lineup waits for the first Monday after the
  break (ADR-0018, ADR-0031). Release alerts (`NOTIFICATIONS.md` §13) also ask `promoPushesAllowed`, for a date an
  operator pinned inside a break.
- **No schedule before launch.** Until `AFTERCLASS_WEEK1_AT` is set to a real time, the lineup has no
  dates at all and nothing is released or announced (ADR-0018 §2.7). Quad stays playable as early access.
- **This term.** `currentAcademicTerm(tenantId, now)` (over `platform.academicTermAt`) is the one
  answer for anything that runs by term, such as a season or an ambassador's term: a fall or spring
  term from local midnight of its first day to local midnight of the next fall or spring term's first
  day, so the breaks and summer after a term belong to it and every instant in the calendar is in
  exactly one term. After the last fall or spring term it runs to the end of the calendar.

## 4. The staff room

`/admin/liveops` (every staff role; the data is the university's public calendar): today's phase, this
term, whether promotional pushes are held, and the next study break; then the whole calendar as
stretches (from, to, phase) with what LiveOps does on each, the current one marked. It reads
`@quad/config` directly, the same data and rules the API uses, so it cannot disagree with what players
see. Code: `apps/web/src/platform/desk-liveops.tsx`.

The same room holds **feed notes** (`FEED.md` §3a): an admin writes one line for every player on their
campus, with an optional page to open and how long it shows, and can take it down. Every staff role
sees the list; only an admin writes. Code: `apps/web/src/platform/desk-notes.tsx`.

## 5. Tests

- `packages/config/src/liveops.test.ts`: the data is ordered and nested; phase lookup at every kind of
  boundary in New York time (reading days, finals, winter break, the gaps, the calendar edges); across
  daylight saving (spring recess); upcoming dates; "this term" boundaries at local midnight in EDT and
  EST; study-break windows every night of finals, none after the last exam, EDT in May; the window
  choice; pushes held in every break and allowed in classes, finals, summer, outside the calendar and
  at a campus with no calendar.
- `apps/api/src/routes/live.test.ts`: on a reading day the live route sends the study break with its
  reason.
- `apps/web/src/platform/live.test.ts`: the words, before and during a reasoned window, with and
  without a count.
- `apps/web/src/platform/desk-liveops.test.ts`: the staff calendar covers every day once and states
  what LiveOps does from the rules.
