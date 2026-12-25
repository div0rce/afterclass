# ADR-0032: Sittings: What a Signed-in Visit Reached, Did and Ended On

- **Status:** **Accepted** · **Date:** 2026-12 · **Deciders:** Product owner (ledger M24, "session length, first-session quit point and last action"; the commercial intelligence build, 2026-12-24) · **Linked docs:** ADR-0015, ADR-0021, ADR-0024, `docs/ANALYTICS.md` §13.9, `docs/PRIVACY.md`, `docs/API.md`, `docs/DATABASE.md`

## 1. Context

Afterclass counts pages shown (`surface_view`, ADR-0024) and counts plays by day (`game_days`), and each feature keeps its own records. Nothing joins them into a visit. So three questions have no answer: how long a visit runs, where it goes before it ends, and which page it ends on. M24 asked for them, and every later piece of the decision work (a choice at each exit point, scored by what the player did next) reads them. The feed, the daily, the room, drops, the bracket and the arcade were all built after the last measurement work and are in no visit at all.

Two limits shape the answer. Production Postgres is on one spinning disk, so a row per page view or per tap is not acceptable. And some players are 13 to 17, so a per-person record of an under-18's visits is not kept.

## 2. Decision

1. **A sitting** is one signed-in player's unbroken time on Afterclass: it opens on their first signal and is over once 30 minutes pass with none (`SITTING_IDLE_MS`). Signed-out visitors have none.
2. **Signals are read from requests that already happen.** A root `onResponse` hook reads each finished request: a page or card shown (`POST /api/v1/views`, 204), a thing done (a route on the fixed list `DID_ROUTES` in `@quad/core` that answered 2xx: a pixel, a daily answer, a feed card, a room placement, a drop claim, a vote, a throw, a checkout started, a share), and how long a page was in front (`POST /api/v1/views/left`, new, sent by the page when it is hidden or left). A refused request is no signal. A new feature joins by adding its route to the list; a test fails if a listed route does not exist.
3. **Open sittings live in memory, not in the database.** The API process holds them in a map. Nothing is written while a player is active.
4. **One insert per pass.** The timed pass (every 30 seconds) writes the sittings that ended since the last one in a single `createMany` (chunks of 1,000), and once an hour deletes rows older than 30 days. A sitting is one row: start, end, milliseconds in front, counts of pages and things done, the set of pages reached, the set of pages where something was done, the first and last page, the last thing done. No path, no order beyond first and last, no address, no device.
5. **On shutdown the open sittings are written**, so a deploy loses none. A crash loses the sittings open at that moment.
6. **Bounded.** At most 20,000 open and 20,000 waiting to be written; past that new ones are dropped and counted in a log line.
7. **Who is left out.** A load-test account's sittings are dropped. An account that said it is under 18 has its sittings stored with no account on them: counted, nobody's. Rows go with the account (cascade) and after 30 days.
8. **The staff read** is `GET /api/v1/staff/sittings` (admin, own campus; the operator: all): totals with 95% ranges, per page how many sittings reached it, did something there and ended there. Never a person. It is on the staff desk as Visits.

## 3. Consequences

+ Visit length, where a visit goes and where it ends are known for every feature, old and new, from one list.
+ No write on the request path and one insert per 30 seconds at most, whatever the traffic.
+ Later work can read "what did this player do in the visit after we showed X" without each feature logging its own.
− Held in one process: with more than one API node a player's signals would split across nodes and count as two sittings. Production runs one node; a second node needs the map moved to Redis first.
− A crash loses open sittings (bounded by 30 minutes of activity).
− Time in front depends on the page reporting it; a browser that never fires `pagehide` reports none, and the report says how many sittings were timed.

## 4. Alternatives Considered

- **A row per signal (an event log):** rejected; writes on every view and tap, on a spinning disk, to answer questions a summary answers.
- **Sessions in Redis:** more moving parts for one node; revisit with a second node.
- **Use the sign-in session as the visit:** rejected; a session lasts 30 days and says nothing about when the player was here.
- **Per-person rows for under-18 accounts:** rejected; the counts are enough and the profile is not needed.

## 5. Affected Docs / Contracts

New `@quad/core` module `platform/sittings` (`DID_ROUTES`, `advanceSitting`, `sittingsReport`, `StaffSittingsResponse`). New table `sittings` (migration `20270129090000_sittings`, additive) and repository `sittings`. New routes `POST /api/v1/views/left` and `GET /api/v1/staff/sittings`. `SurfaceView` reports time in front. Staff desk room Visits. `ANALYTICS.md` §13.9, `PRIVACY.md` and `/privacy`, `API.md`, `DATABASE.md`.

## 6. When to Revisit

- A second API node, or the map's cap being reached.
- A known under-18 rule that asks for less than counts.

## Document Control

- **Path:** `docs/adr/0032-sittings.md` · **Acceptance:** ☑ no write while a sitting is open ☑ one insert per pass ☑ stored on shutdown ☑ load-test accounts dropped, under-18 unnamed ☑ deleted with the account and after 30 days ☑ staff read with ranges ☑ tests in `apps/api/src/platform/sittings-rules.test.ts` and `apps/api/src/__tests__/platform-sittings.integration.test.ts`.
