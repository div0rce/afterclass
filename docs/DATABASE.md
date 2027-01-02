# Quad: Database & Persistence Architecture

> **This document defines the physical data model and persistence architecture: PostgreSQL's role, the logical domains and their tables, the ERD, event-store and projection storage, transactions/consistency, tenant isolation, indexing, partitioning, the Redis↔Postgres boundary, and data-classification mapping.** It conforms to [`PRODUCT.md`](PRODUCT.md), [`PRINCIPLES.md`](PRINCIPLES.md), [`ARCHITECTURE.md`](ARCHITECTURE.md), [`SYSTEM_CONTEXT.md`](SYSTEM_CONTEXT.md), and [`BACKEND.md`](BACKEND.md); IDs cited (`P-*`, `PRIN-*`, `ARCH-INV-*`, `BE-INV-*`, `CTX-INV-*`, `DC*`, `B*`).
>
> **⚠️ Dependency-order note.** The manifest lists `EVENT_SOURCING.md` as a dependency of this doc, but **`DATABASE.md` is authored first.** Therefore this document owns the **physical storage model**, table responsibilities, ERD, indexing, partitioning, repository boundaries, and consistency *requirements*. **Event *semantics*, the event catalog, ordering rules, replay derivation, event versioning, and projection-rebuild semantics, are deferred to [`EVENT_SOURCING.md`](EVENT_SOURCING.md).** Here, `pixel_events` is described as a *table*; what its rows *mean* is `EVENT_SOURCING.md`'s job.
>
> **Altitude:** architecture-level. Tables/fields are described conceptually. **No** `schema.prisma`, migrations, seeds, or repository code. **No** REST DTOs / WS payloads (owned by `API.md`/`@quad/core`). **No** versions (see [`TECH_BASELINE.md`](TECH_BASELINE.md)). **No** app code/package files.
>
> **Naming:** platform = **Quad**; **Rutgers Quad** = tenant #1 (example/seed data only). No tenant literal in the schema (`PRIN-CONFIG-OVER-CODE`, `DB-INV-11`).

---

## 1. Purpose & Scope

Persistence is where Quad's two deepest principles meet the disk: **permanence** (the event log is the source of truth, never lost) and **tenant isolation** (each university's data is fully separate). This document defines *how data is physically organized* to uphold those, while staying fast on the canvas hot path.

**In scope:** PostgreSQL/Prisma roles, ownership rules, logical domains + table responsibility catalog, ERD, event-store + projection storage strategy, transactions/consistency, tenant isolation in the DB, indexing, partitioning/volume, archive↔object-storage relationship, Redis↔Postgres boundary, `DC*` mapping, privacy/security, migration discipline, backup/rebuild posture, performance, testing, invariants.

**Out of scope (owned elsewhere):** event meaning/ordering/replay derivation/catalog (`EVENT_SOURCING.md`), DTOs (`API.md`/`@quad/core`), cooldown algorithm/state mechanics (`COOLDOWN.md`), moderation action semantics (`MODERATION.md`), concrete Prisma/migrations (implementation at `START IMPLEMENTATION`).

---

## 2. Persistence Responsibilities vs. Non-Responsibilities

| Persistence **is** responsible for | It is **not** responsible for |
| --- | --- |
| Durable storage of the **append-only event log** (truth) | Defining what events *mean*/order (`EVENT_SOURCING.md`) |
| Storing **projections** (current canvas, stats, leaderboards) | Computing business decisions (that's `apps/api` + `@quad/core`) |
| Enforcing **tenant scoping** + unique constraints at the data layer | Tenant *resolution* (`MULTI_TENANCY.md`) |
| Durable **moderation/audit** records (`DC4`) | Moderation action *semantics* (`MODERATION.md`) |
| **Idempotency** records for duplicate-safe writes | The idempotency *key strategy* shape (shared with `EVENT_SOURCING.md`) |
| **Archive metadata** + pointers to blobs | Storing large blobs (object storage owns those) |
| Holding **durable** state (truth) | Holding **ephemeral** live cooldown/presence (Redis owns those) |

---

## 3. PostgreSQL's Role in Quad

PostgreSQL is the **durable system of record**. It holds the immutable **event log** *and* the derived **projections**, in one ACID database, because:

- **ACID guarantees protect event-sourcing invariants**: an event and its projection update commit together or not at all (`BE-INV-4`).
- **Rich indexing/partitioning** suit pixel-event volume and the canvas/history/leaderboard query shapes.
- **Strong relational modeling** expresses tenant scoping and referential integrity directly.

Postgres is the truth tier; everything fast-but-ephemeral lives in Redis (`§16`).

---

## 4. Prisma's Role & Boundaries

- Prisma is the **ORM + migration system** used inside `@quad/db` (baseline in `TECH_BASELINE.md`). It provides type-safe access and an auditable, declarative migration workflow (no ad-hoc DDL).
- Prisma types **complement, never replace,** the canonical `@quad/core` domain types, repositories translate persistence rows into domain types at the boundary (`ARCH-INV-6`).
- Prisma is an **implementation detail of `@quad/db`**; nothing above the repository layer imports Prisma. The concrete `schema.prisma` and migrations are authored at `START IMPLEMENTATION`, conforming to this document.

---

## 5. Database Ownership Rules

- **Only `@quad/db` performs database I/O** (`ARCH-INV-10`, `BE-INV-9`, `DB-INV-5`).
- **`apps/api` talks to the DB only through repositories/services** exposed by `@quad/db`: never raw SQL/Prisma in routes, handlers, or jobs.
- **Every session runs in UTC**: the time columns carry no zone and are read as UTC, so `createPrismaClient` pins the session's `TimeZone`. Without it, a server installed in another zone fills `created_at` with its own local time, and everything that counts recent placements reads the wrong hours. A time the server fills in outside the client (a `psql` session) needs `SET timezone TO 'UTC'` first.
- **No direct DB writes anywhere else**: not from `apps/web`, not from scripts that bypass repositories. The canvas/event invariants are only enforceable if there is a single, narrow write path.
- Repositories expose **domain-typed** operations (append event, upsert projection cell, read history, write audit, record idempotency).

---

## 6. Logical Domains

The data divides into these domains (tables catalogued in §7):

- **Tenants / universities**: the tenant registry (mirrors `@quad/config` at runtime; persisted for relational integrity).
- **Users / accounts**: identities (`DC3` email + `DC2` public handle).
- **Memberships**: which user belongs to which tenant, with what role.
- **Terms / canvases**: one official canvas per term per tenant, with lifecycle state.
- **Palette / config snapshots**: the palette/config *as used by a canvas*, snapshotted for faithful history.
- **Current pixel projection**: the live canvas read model.
- **Pixel events / event log**: the append-only truth.
- **Cooldown**: *ephemeral live state in Redis*; optional durable **cooldown history** in Postgres for analytics/replay (see §16).
- **Reports**: user-submitted reports.
- **Moderation actions / audit log**: append-only record of moderation/admin actions (`DC4`).
- **Bans / suspensions**: enforcement state, backed by audit.
- **Profiles / stat projections**: per-user derived stats.
- **Leaderboards / stat projections**: ranked derived stats.
- **Archives / final artifacts / replay metadata**: DB metadata pointing to object-storage blobs.
- **Idempotency records**: duplicate-safe command application.

---

## 7. Table Responsibility Catalog (Architecture Level)

Conceptual tables (illustrative key fields; not a schema). **T?** = tenant-scoped. **Kind** = `truth` (source of truth) or `proj` (derivable projection) or `state`.

| Table | Responsibility | Illustrative key fields | T? | DC | Kind |
| --- | --- | --- | --- | --- | --- |
| `tenants` | Tenant registry | id, slug, public_title, domains[], theme_ref, status | n/a | DC1 | truth |
| `users` | Account identity | id, email *(DC3)*, public_handle *(DC2)*, display_name, status, created_at | scoped via membership | DC3/DC2 | truth |
| `memberships` | User↔tenant binding + role | user_id, tenant_id, role, status, verified_at | ✅ | DC3(assoc) | truth |
| `canvases` | One canvas per term per tenant | id, tenant_id, term_label, width, height, status, palette_snapshot_id, starts_at, ends_at | ✅ | DC1 | truth |
| `palette_snapshots` | Palette/config as used by a canvas | id, tenant_id, canvas_id, colors[], captured_at | ✅ | DC1 | truth |
| `pixel_events` | **Append-only event log** | id/seq, tenant_id, canvas_id, user_id, x, y, prev_color, new_color, type, payload, burst_of? (a Burst's other cells: the seq of the command's first cell), idempotency_key, created_at | ✅ | DC1 | **truth** |
| `pixels` | **Current canvas projection** | tenant_id, canvas_id, x, y, color, owner_user_id, placed_at, last_event_id | ✅ | DC1 | proj |
| `reports` | User reports | id, tenant_id, canvas_id, reporter_user_id, target_ref, reason, status, created_at | ✅ | DC4 | truth |
| `moderation_actions` | Moderation/admin actions (audit) | id, tenant_id, actor_user_id, action_type, target_ref, reason, related_event_id, created_at | ✅ | DC4 | **truth (append-only)** |
| `audit_log` | Broader append-only audit | id, tenant_id, actor_id, action, target_ref, reason, created_at | ✅ | DC4 | **truth (append-only)** |
| `bans` | Bans/suspensions enforcement state | id, tenant_id, user_id, type, reason, starts_at, ends_at, actor_id | ✅ | DC4 | truth |
| `user_stats` | Profile stat projection | tenant_id, user_id, canvas_id?, pixels_placed, surviving, favorite_color, longest_surviving, streak, scope | ✅ | DC2 | proj |
| `leaderboard_exclusions` | Accounts staff keep off the scoreboards (`LEADERBOARDS.md`). Scores themselves are not stored: each board is read from `game_days` and `game_participation` | id, tenant_id, user_id, board_id, reason, created_by_user_id, created_at, lifted_at?, lifted_by_user_id?, lift_reason? | ✅ | DC4 | truth |
| `guild_weeks` | One closed week of a guild on the guild board, written once by the timed pass; rewritten only after a score correction flags it (`LEADERBOARDS.md` §13). Only guilds that scored get a row | tenant_id, guild_id, week_start (Monday, date), score, active_members, rank, challenge_met, recount (flag set by a staff removal or lift, a moderation standing change or a tally recount), created_at; primary key (guild_id, week_start), index (tenant_id, week_start) | ✅ | DC1 | truth |
| `streaks` | One player's streak (`RETENTION.md`): days are campus-local dates. Locked `FOR UPDATE` before the wallet on every change, so concurrent plays cannot both extend it and a freeze purchase cannot deadlock with a play | user_id (primary key), current, best, last_day?, day_score, freezes, comeback_day?, updated_at; `CHECK` freezes ≥ 0 and best ≥ current ≥ 0 | — (per account) | DC2 | truth |
| `rival_notices` | One rival push or weekly campus email per player per period (`NOTIFICATIONS.md` §12). Inserted before anything is sent, so it is sent once; `emailed_at` stamped when the provider accepts the email | user_id, kind (`daily` \| `weekly`), period (date) (primary key), tenant_id, data (the numbers sent), emailed_at?, created_at | — (per account) | DC2 | truth |
| `winbacks` | One save or win back message a player was due (`NOTIFICATIONS.md` §15, ADR-0039), written before anything is sent. `ref` names what was lost, so each loss counts once; `arm` `held` is the half that gets nothing (a CHECK refuses `emailed_at` on one). Deleted after a year and with the account | kind, ref (primary key), user_id, tenant_id, arm, at, emailed_at? | yes | DC2 | truth |
| `shop_proofs` | What a shop is told of one settled month at one campus (`SPONSORS.md` §16, ADR-0041), written once by the timed pass. Counts only; `set_aside` is how many were left out, by reason. CHECKs hold the month's shape and keep `repeats` and `tapped` within `visits` | sponsor_id, tenant_id (`''`: every campus), month (primary key), views, clicks, claimed, redeemed, visits, repeats, tapped, set_aside, at | yes | DC1 | truth |
| `shop_costs` | What running Afterclass costs a month, as the operator gave it (`SPONSORS.md` §17, ADR-0042). A row each time it changes, the newest in use. No default on any amount: a cost is given or there is no row | id, server, services, tags, help, dues, fee_bps, fee_cents, margin_bps, at | yes | DC2 | truth |
| `slot_log` | The slot book's log (`SPONSORS.md` §18, ADR-0043): a row with no shop puts a campus week on sale (one a week, by a partial unique index), every other row is a shop's bid as it then stood. Append-only by trigger. A row a bid, written by staff | seq (primary key), tenant_id, week, sponsor_id, shares, cents, by_user_id, at | yes | DC2 | truth |
| `release_alerts` | One release alert per player per game (`NOTIFICATIONS.md` §13, ADR-0018). Inserted with the inbox line before the email is sent, so it is sent once; `emailed_at` stamped when the provider accepts the email | game_id, user_id (primary key), release_at, emailed_at?, created_at | — (per account) | DC2 | truth |
| `rival_runs` | A rival pass that finished for one campus-day (or for every campus, weekly), so later passes skip counting it | kind, scope (tenant id or `*`), period (primary key), finished | — | DC1 | derived |
| `analytics_aggregates` | Heatmap/analytics projection | tenant_id, canvas_id, metric, bucket, value | ✅ | DC1 | proj |
| `archives` | Archive metadata + blob pointers | id, tenant_id, canvas_id, final_image_ref, stats_ref, replay_ref, sealed_at | ✅ | DC1 | truth |
| `cooldown_samples` *(optional)* | Durable history of global cooldown values | tenant_id, canvas_id, value, sampled_at | ✅ | DC5/DC1 | proj |
| `idempotency_records` | Duplicate-safe command application | tenant_id, key, command_type, result_ref, created_at | ✅ | — | state |
| `schools` | A university students asked for (`MULTI_TENANCY.md` §14a). Not a tenant: no host, user or canvas hangs off it | id, slug, aliases[], name, name_key, status, verified, domains[], threshold?, launch_games[], merged_into_id?, launch_notified_at? | n/a (platform) | DC1 | truth |
| `school_interests` | One row per address that asked for a school; counted once confirmed | id, school_id, email_hash *(keyed hash, unique)*, verified_at?, token_hash?, token_expires_at?, sends, notify_email? *(DC3, only with consent)*, notify_consent_at?, notified_at? | n/a (platform) | DC3 | truth |
| `quad_rules` | A university's overrides of the arcade rules (`GAMEPLAY.md` §9); absent means the defaults | tenant_id, overrides (JSON), updated_at | ✅ | DC1 | truth |
| `quad_player_state` | A player's battery and hand on one canvas (`GAMEPLAY.md` §2) | tenant_id, canvas_id, user_id, refills (JSON: one `[from, until]` pair per charge on its way back), spent_at, placements, powerups, free_at, supply_event_id | ✅ | DC4 | truth |
| `quad_shields` | Shields raised, with when each ends | id, tenant_id, canvas_id, user_id, x, y, w, h, starts_at, ends_at | ✅ | DC2 | truth |
| `quad_powerup_uses` | One row per Second Wind or Shield spent; carries the command's idempotency key | id, tenant_id, canvas_id, user_id, kind, idempotency_key, detail | ✅ | DC4 | truth |
| `event_entry_members` | A guild entry's roster as it stood when registration closed, written once by the timed pass under the event's lock (`events.rostered_at` marks it done); results, prizes, notices and achievements read it (`EVENTS.md`) | entry_id, user_id; primary key (entry_id, user_id), index (user_id) | ✅ | DC1 | truth |
| `quad_events` | Events announced, running, ended or cancelled | id, tenant_id, canvas_id, kind, source (admin, director), announced_at, starts_at, ends_at, cancelled_at, zone, params, major | ✅ | DC1 | truth |
| `quad_director_decisions` | What the director decided each minute, and why; the row is also what makes it decide once | canvas_id, minute, fired, reason, inputs | ✅ | DC1 | truth |
| `staff_actions` | What staff did: at one university (`tenant_id`), or platform-wide school work (`tenant_id` null) | id, tenant_id, actor_id, action, target_type, target_id, details, created_at; index (tenant_id, created_at) for the staff desk's activity list | `tenant_id` (nullable) | DC4 | **truth (append-only)** |

> `moderation_actions` vs `audit_log`: moderation actions are a typed, first-class part of the audit story; an implementation may unify them or keep `moderation_actions` as a typed view over `audit_log`. Either way, **both are append-only** (`DB-INV-6`). Decision deferred to `MODERATION.md`/implementation.

> **Plays and cells.** A Burst writes one `PixelPlaced` row per painted cell; every row after the command's first carries `burst_of`, written in the same insert (and copied from `payload.g.burstOf` by an insert trigger, so a build that predates the column, such as one brought back by `release.sh rollback`, still marks its rows). A count of plays (profiles, achievements, guild credit, archive totals, scores and their recount, participation, the director's activity, the cooldown's load) filters `burst_of IS NULL`, so one Burst is one play (`GAMEPLAY.md` §4). Rows written before the column existed were backfilled from `payload.g.burstOf` by migration `20261213090000_pixel_events_burst_of`, the one time the append-only guard was set aside, inside that migration's transaction and for that statement only.

> **Sittings.** `sittings` holds one row per finished signed-in visit (ADR-0032): campus, account (null for an account that said it is under 18), start, end, milliseconds in front, counts, the pages reached and acted on, first and last page, last thing done. Rows are written in batches by the timed pass, never on a request, and deleted after 30 days or with the account. Indexed by campus and start, account and start, and start.
>
> **Thoughts.** `decisions.thought` is what the brain made of the same options (ADR-0045): its move, each move's worth in cents or the rule that dropped it, its half and whether it was choosing. Null when it was not asked. It goes with the decision after 90 days.
>
> **Experiment runs and reads.** `experiment_runs` holds the plan each judged experiment started under, with its hash and start (ADR-0046). `experiment_reads` holds one row per date it was read: verdict, reason, numbers (totals only, no player) and the winning arm if that ended it. Both refuse `UPDATE`, `DELETE` and `TRUNCATE` by trigger; CHECKs refuse an early read and a weekly check that names a win, and a unique index refuses a second winner. Written by the timed pass, a few rows a month, kept.

> **The money ledger.** `money_events` holds one row per payment received or taken back (ADR-0033): source, kind, the record it came from (`ref`, with the period for a subscription), signed cents, currency, when, campus, the account or the shop, and the homepage offer the payer was last shown. Unique on `(source, kind, ref)`. Rows are written by the timed pass in one `INSERT ... SELECT`, never on a request, and are not deleted; the campus, account and shop are set to null if theirs is deleted.

> **Head-to-head games.** `duel_ratings` holds one player's standing in one game (primary key account and game): rating, matches played, won and lost, wins in a row, the run against the computer, and the month the rating belongs to with its best and the best of the last month played. `duel_matches` holds one finished match: both seats (the second null when the computer played, with its level in `computer_skill`), the seed, what each player brought, the command log, the result and its length. A live match is in the API's memory; one transaction writes the match and both standings when it ends. Matches are deleted after 30 days by an hourly pass, and with either player's account; a rating goes with its account (`DUELS.md` §7).

> **Solo runs.** `solo_runs` holds one row per run a player was dealt in a solo game (`RUNS.md`): the seed, the rules' version, when it was dealt and ended, the campus day, the score the server worked out and the touch log, and in a game with a ladder the rung it was played on and whether it was beaten (ADR-0063). Cascades from the account and the campus. An unfinished run is deleted after an hour and a log is set to null after seven days, by the timed pass; the scores stay, because the game's boards are read from them. `kind` says whether the player brought upgrades, and `kit` what they were when the run was dealt. `solo_progress` holds one row per player and game with a shop (ADR-0060): what they earned, the upgrades they hold and how far they got. What is left to spend is worked out from those, never stored. It goes with the account.

> **Common Ground.** `ground_lives` holds one player's standing (primary key account): idle, looking or in a camp, which camp and run, what they carry between camps, how the last run ended, and the best number of days. `ground_camps` holds a camp: its two seats (null for the computer, and after an account is deleted) and its state as one document, changed only under the row's lock: both stores, what stands there, the day's sky and visitor, where each can gather, and each player's last twelve promises and what they owe. One kept since before a field existed is read with the plain value in its place (`thaw`). `ground_days` holds one finished day of a camp. A camp that ended is deleted after 30 days, its days with it (`GROUND.md` §7).

> **Houses, clubs and the hall race.** `house_runs` holds one try at a house: the visitor, the house (a made-up one's id, or `crew:` and the crew's), the member who had the door if one did, the run as the rules keep it, when its phase ends by itself, and its result. A partial unique index allows a player one try at a time. Deleted 30 days after it ended; a guard's account being deleted blanks the guard only. `house_marks` holds a player's tries and best at each house. `guilds` carries `kind` (crew, club or house), what its officers asked for, and `door_open`. `club_events` holds what a club has on, `club_replies` who said Going (deleted 30 days after the event, and never sent in an answer), and `hall_counts` who chose to count in one semester's race (deleted once its result is down). A hall is never copied out of the account (`HOUSE.md` §7, `CLUBS.md` §5, ADR-0056).
>
> **Ride share.** `rides` holds one ride: its kind, place, spot, when it leaves, its seats, who can ask, the number its people match on and, for a student driver, the car. `ride_seats` holds who is in it or asked (`in`, `asked`, `refused`, `left`), when they said "I'm here" or late, and the number of the warning they said yes to. `ride_drivers` keeps each time a driver said yes to the list, by the number of its wording. `ride_reports` ties a player report to the ride it came from. Cars are deleted 30 days after the ride and rides after 180; deleting an account hands on or calls off a ride still to leave and then deletes the player's own (`RIDES.md` §7, ADR-0069).

> **Playable moments.** `moments` holds one row per game, type, owner and subject (unique): the measured facts and what a card needs, as JSON checked by `@quad/core` before it is written, and when it ends. `moment_tries` holds one row per moment and player (unique): the outcome, when it was tried and when it was decided. Both cascade from the account and the campus; tries cascade from the moment. Deleted 90 days after the moment ended by the timed pass. Indexed for the feed's read (campus, end), the owner's, and a player's own tries by time (`MOMENTS.md`, ADR-0035).

> **Passing.** `passing_prefs` (a row means on), `passing_codes` (player, 15-minute slot, random code; deleted two days after the slot) and `passes` (two players, lower id first, campus day, source, the bell it is shown at; deleted after 120 days). No place and no time is stored. `PASSING.md` §5.

> **Party rooms.** `party_rooms` holds one row per room (ADR-0051, `PARTY.md` §5): campus, four-letter code (unique among open rooms by a partial index), `seq`, the room's state as JSON, the next game deadline, when it was last changed and when it closed. `party_members` holds one row per player in an open room. A room is changed only under its row lock. A closed room and its member rows are deleted a day after it closed; member rows also go with the account.

> **The household.** `households` (when its list was made, the week last shared out, the buff), `household_members` (one row per player, so one household at a time), `household_invites` (a no stays 30 days), `household_chores`, `household_turns` (a chore on one day; unique per household, day and name), `household_helpers`, `household_photos` (the JPEG itself, metadata removed; deleted after seven days), `household_thumbs`, `household_groceries`, `household_costs` and `household_shares` (whole cents; unique per household and key), `household_jars` and `household_pieces` (what a player put in the shared room). All of it goes with the household, and a player's rows with their account. `HOUSEHOLD.md`, ADR-0055.

> **School requests.** `school_interests` never stores an address in the clear unless its owner asked for the launch notice: the row is keyed by `HMAC-SHA256(AFTERCLASS_HASH_SECRET, normalized address)`, which is what makes one address count once. `notify_email` exists only together with `notify_consent_at` (a CHECK constraint), and is deleted when the notice is sent, when its owner unsubscribes, when the campus opens before they confirm, or when an unconfirmed request's link expires. Confirmation tokens are stored as SHA-256 hashes. The public count is `count(*) WHERE verified_at IS NOT NULL` for the school, nothing more. Merging two schools moves the interest rows and leaves the merged school pointing at the kept one (`merged_into_id`), so old links still resolve. `staff_actions` rejects `UPDATE` and `DELETE` by trigger (`DB-INV-6`).

---

## 8. ERD

```mermaid
erDiagram
  TENANTS ||--o{ MEMBERSHIPS : has
  USERS ||--o{ MEMBERSHIPS : holds
  TENANTS ||--o{ CANVASES : owns
  CANVASES ||--|| PALETTE_SNAPSHOTS : "configured by"
  CANVASES ||--o{ PIXEL_EVENTS : records
  CANVASES ||--o{ PIXELS : projects
  USERS ||--o{ PIXEL_EVENTS : places
  TENANTS ||--o{ REPORTS : scopes
  USERS ||--o{ REPORTS : files
  TENANTS ||--o{ MODERATION_ACTIONS : scopes
  TENANTS ||--o{ AUDIT_LOG : scopes
  TENANTS ||--o{ BANS : scopes
  TENANTS ||--o{ USER_STATS : scopes
  TENANTS ||--o{ LEADERBOARD_EXCLUSIONS : scopes
  TENANTS ||--o{ ANALYTICS_AGGREGATES : scopes
  CANVASES ||--o| ARCHIVES : "sealed into"
  TENANTS ||--o{ IDEMPOTENCY_RECORDS : scopes

  TENANTS {
    uuid id PK
    string slug
    string public_title
    string[] domains
    string status
  }
  USERS {
    uuid id PK
    string email "DC3, minimized, not public"
    string public_handle "DC2"
    string display_name
    string status
  }
  CANVASES {
    uuid id PK
    uuid tenant_id FK
    string term_label
    int width
    int height
    string status "upcoming|active|frozen|archived"
  }
  PIXEL_EVENTS {
    bigint seq PK "append-only"
    uuid tenant_id FK
    uuid canvas_id FK
    uuid user_id FK
    int x
    int y
    string prev_color
    string new_color
    string type
    string idempotency_key
    timestamptz created_at
  }
  PIXELS {
    uuid canvas_id FK
    int x
    int y
    string color
    uuid owner_user_id FK
    bigint last_event_id
  }
  AUDIT_LOG {
    uuid id PK
    uuid tenant_id FK
    uuid actor_id FK
    string action
    string target_ref
    string reason
    timestamptz created_at
  }
  ARCHIVES {
    uuid id PK
    uuid tenant_id FK
    uuid canvas_id FK
    string final_image_ref
    string replay_ref
    timestamptz sealed_at
  }
```

(Attributes shown for the load-bearing tables only; the full catalog is §7. Relationship keys always include `tenant_id` per §12.)

---

## 9. Event-Store Storage Strategy (Database Level)

- `pixel_events` is the **append-only event log**: rows are **only ever inserted**, never updated or deleted (`DB-INV-1`). Moderation "rollbacks" are **new compensating events**, not edits (`PRIN-NO-INVISIBLE-LOSS`).
- Each event has a **monotonic ordering key** (`seq`) and a `created_at`; ordering *semantics* (per-canvas vs global, gap handling) are owned by `EVENT_SOURCING.md`.
- Events carry enough to derive any projection (coords, prev/new color, actor, type, time), but **what they mean and how they replay is `EVENT_SOURCING.md`'s** contract; this doc guarantees only that the storage is durable, ordered, and immutable.
- The log is the **crown-jewel data**: its integrity governs backup priority (§20) and partitioning (§14).

---

## 10. Projection Storage Strategy

Projections are derived read models, all **rebuildable** from `pixel_events` (`DB-INV-3`):

- **Current canvas projection (`pixels`)**: exactly **one row per `(canvas, x, y)`** (`DB-INV-10`), upserted on each placement; serves fast hover/snapshot reads. PK on `(canvas_id, x, y)`.
- **User/profile stats (`user_stats`)**: per-user counters (placed, surviving, streak, favorite color) per term and lifetime; updated incrementally as events append, rebuildable on demand.
- **Scoreboards**: no table of their own. Each board is one grouped read over `game_days` (per player, game and UTC day; weekly boards read its twin `campus_days`, keyed on the campus's own day) and `game_participation` (per player, game and season), which the placement path maintains and `scripts/recount-game-days.mjs` rebuilds from `pixel_events` (`LEADERBOARDS.md`).
- **Heatmap/analytics (`analytics_aggregates`)**: bucketed aggregates (contested areas, hourly activity, color usage, density).

Projections may be **maintained incrementally** in the placement transaction (for the hot `pixels` read model) or **recomputed by jobs** (for heavier analytics/leaderboards), the split is a performance choice; correctness rests on rebuildability.

---

## 11. Transaction & Consistency Strategy

This is the correctness boundary `BACKEND.md` deferred. Requirements (mechanism details → `EVENT_SOURCING.md`):

- **Event append + current-projection update are atomic**: committed in a **single transaction**, so `pixels` never reflects an event that wasn't durably appended, and never misses one (`BE-INV-4`, `DB-INV-4`).
- **Idempotency**: a placement's `idempotency_key` is checked/recorded **within the same transaction** (unique on `(tenant_id, key)`), so a retried/double-tapped command appends at most one event and charges cooldown once (`BE-INV-11`, `DB-INV-8`).
- **Moderation audit atomicity**: a moderation action's **effect (compensating event/ban) and its audit row commit together**; there is no state in which an action took effect without an audit entry (`BE-INV-8`, `DB-INV-6`).
- **Heavier projections** (leaderboards, analytics) may be **eventually consistent** (recomputed by jobs), they are not on the atomic placement path, and their staleness window is a product/performance tolerance, not a correctness risk.

---

## 12. Tenant Isolation in the Database

- **`tenant_id` is present on every tenant-scoped table** and is the leading column of tenant-scoped indexes (`§13`).
- **Unique constraints include tenant scope**: e.g., a public handle is unique *within a tenant*, a canvas term label is unique *within a tenant*; uniqueness never spans tenants (`DB-INV-2`).
- **No cross-tenant reads by default**: repository methods require a tenant context and filter by `tenant_id`; the only cross-tenant access is the platform-operator path under explicit controls (`B5`, `CTX-INV-2/7`).
- Isolation is **defense-in-depth**: enforced in repositories (always) and reinforceable at the DB layer (e.g., row-level security as a hardening option, decision deferred to `SECURITY.md`/implementation).

---

## 13. Indexing Strategy

Indexes are designed around the real query shapes (all tenant-scoped indexes lead with `tenant_id` or `canvas_id`):

| Query | Index target |
| --- | --- |
| **Current pixel lookup** (hover/snapshot) | PK on `pixels(canvas_id, x, y)` |
| **Pixel history** (per-cell story) | `pixel_events(canvas_id, x, y, seq)` |
| **Event replay scans** (whole canvas, ordered) | `pixel_events(canvas_id, seq)` (clustering/partition-aligned) |
| **Scoreboards** | `game_days(tenant_id, game_id, day)`; `campus_days(tenant_id, game_id, day)`; `game_participation(game_id, instance_id)` and `(tenant_id, game_id)` |
| **Moderation/report queues** | `reports(tenant_id, status, created_at)`; `audit_log(tenant_id, created_at)` |
| **Profiles** | `user_stats(tenant_id, user_id, scope)` |
| **Tenant isolation filters** | `tenant_id` as the leading column on tenant-scoped indexes |
| **Idempotency** | unique `idempotency_records(tenant_id, key)` |

Exact index list/types are finalized with the Prisma schema at implementation; this fixes the *strategy*.

---

## 14. Partitioning / Volume Strategy for Pixel Events

`pixel_events` is the highest-volume table (potentially millions of rows per active term).

- **Partition the event log by canvas** (and/or tenant), so each term's events live in their own partition. Because **each canvas is bounded to one term**, a frozen/archived canvas's partition becomes **read-only and cold-storable**: never rewritten (`DB-INV-1`).
- **Benefits:** partition pruning keeps current-canvas queries fast; archived partitions can be detached/cold-stored; tenant isolation aligns with partition boundaries.
- Time-based sub-partitioning within a canvas is an option for very large terms.
- The **exact partition mechanism** (declarative partitioning, `pg_partman`, detach-to-cold-storage policy) is deferred to implementation/`DEPLOYMENT.md`/`DISASTER_RECOVERY.md`; this fixes the *approach*: partition per canvas, archived partitions immutable.

---

## 15. Archive & Replay Storage Relationship

- **Database holds metadata; object storage holds blobs.** When a canvas is archived (`P-LIFE-5`), the `archives` row stores **pointers** (`final_image_ref`, `stats_ref`, `replay_ref`) to artifacts in object storage (`B7`), plus `sealed_at`.
- **Final images and replay/export assets are binary blobs** → object storage, not Postgres (keeps the DB lean and serves large files efficiently).
- **Replay data itself derives from `pixel_events`** (the ordered log); replay *generation* may pre-render assets to object storage, but the source of truth remains the event log (`REPLAY.md` owns derivation). The DB keeps the index/metadata that ties a term to its artifacts.
- Archived canvas partitions + archive metadata + object-storage blobs together form the **permanent, immutable** record (`P-ARCH-1`).

---

## 16. Redis vs. PostgreSQL Boundary

The rule: **anything whose loss would break permanence or fairness-*history* must be in Postgres; Redis holds only ephemeral, reconstructable state.**

| Redis (ephemeral, low-latency) | PostgreSQL (durable truth) |
| --- | --- |
| Current **global cooldown value** (live) | Event log (`pixel_events`) |
| Per-user **next-allowed** cooldown timestamp | All projections (`pixels`, stats, leaderboards) |
| **Presence / concurrency** counts | Accounts, memberships, canvases, palette snapshots |
| **Pub/sub** fan-out messages | Reports, moderation actions, **audit log**, bans |
| Transient rate-limit counters | Archive metadata, idempotency records |
| (optionally) hot caches of projections | (optionally) durable **cooldown history** (`cooldown_samples`) |

Notes:
- **Live cooldown state in Redis is acceptable as ephemeral**: losing it resets timers but **destroys no history or fairness record**: and the durable *value-over-time* (for analytics/replay/audit) can be sampled into Postgres (`cooldown_samples`). Cooldown *mechanics* are owned by `COOLDOWN.md`.
- Redis is a **cache/coordination layer, never a source of truth** (`ARCHITECTURE.md` §5).

---

## 17. Data Classification Mapping (`DC1…DC5`)

Mapping the `SYSTEM_CONTEXT.md` classes onto storage:

| Class | Where it lives |
| --- | --- |
| **`DC1` public canvas data** | `pixel_events` (content), `pixels`, `analytics_aggregates`, `archives`, palette snapshots |
| **`DC2` public handle / display identity** | `users.public_handle`/`display_name`; surfaced in `user_stats`, scoreboards, attribution reads |
| **`DC3` private account identity** | `users.email`, internal ids, `memberships.verified_at`/status, `school_interests.notify_email`; **never** in public projections |
| **`DC4` moderation / audit data** | `reports`, `moderation_actions`, `audit_log`, `bans`, `staff_actions` |
| **`DC5` operational telemetry** | **Not** in the app DB — flows to observability; `cooldown_samples` is operational/analytics-grade, scrubbed of `DC3` |

---

## 18. Privacy & Security Considerations

- **`DC3` minimization**: store the minimum identity needed (email + status); never copy email into projections, attribution, leaderboards, or analytics (`CTX-INV-3`, `DB-INV-7`).
- **No full email in public-facing queries**: repository methods that serve public/participant reads select **only `DC2`** (`P-ATTR-4`, `FE-INV-5`); `DC3` is reachable only via authorized paths.
- **Audit-log access is restricted**: `DC4` is readable only by authorized moderators/admins/operators (tenant-scoped), and is **append-only** (`P-MOD-4`).
- **Encryption at rest** is provided by the managed datastore (`B7`); secrets/credentials per `SECURITY.md`/`DEPLOYMENT.md`.
- **Email/PII handling** must respect the data-residency/FERPA posture set in `LAUNCH_PLAN.md` (`LG-9`).

---

## 19. Migration & Spec Discipline

- **No schema change without a migration spec** (`templates/database-migration-spec.md`), every change is reviewed, reversible-aware, and documented (`DB-INV-9`).
- **A schema change updates this doc + the relevant specs in the same PR** (the contract-and-doc-in-the-same-PR governance rule, `ARCHITECTURE.md`/`ENGINEERING_WORKFLOW.md`).
- Migrations run via Prisma's migration workflow; destructive migrations on the event log are **forbidden** (it is append-only).
- Adding a tenant is **data/config, not a migration** (`PRIN-CONFIG-OVER-CODE`); Rutgers Quad is seed/example data.

---

## 20. Backup / Restore & Projection-Rebuild Posture (High Level)

- **The event log is the highest backup priority.** Managed PostgreSQL backups + point-in-time recovery protect `pixel_events`; its integrity is paramount (`PRIN-PERMANENCE`).
- **Projections are rebuildable** from the log, so they tolerate looser RPO, but are still backed up for fast recovery (avoid a full multi-million-row replay on every restore).
- **Restore + rebuild drills** are a launch gate (`LG-8`) and are owned operationally by `DISASTER_RECOVERY.md`/`OPERATIONS.md`.
- **Archived partitions/blobs** are immutable and independently durable (object storage durability + DB metadata).

---

## 21. Performance Considerations (Database Level)

- **Hot path:** current-pixel read (PK lookup on `pixels`) and event append (sequential insert into the active canvas partition) must be fast; the placement transaction (append + `pixels` upsert + idempotency) is the latency-critical write.
- **Partition pruning** keeps active-canvas scans off archived data (`§14`).
- **Index discipline** per `§13`; avoid over-indexing the write-heavy `pixel_events`.
- **Connection pooling** (managed pooler/driver adapter) is required at scale, flagged in `TECH_BASELINE.md`, owned by `DEPLOYMENT.md`.
- Concrete latency/throughput **budgets are owned by `PERFORMANCE.md`**; the DB is accountable for its share under load.

---

## 22. Testing Expectations

Persistence test layers (against **real Postgres**, Dockerized; tooling → `TECH_BASELINE.md`, strategy → `TESTING.md`):

- **Repository tests**: each repository's domain-typed operations behave correctly and leak no persistence types.
- **Migration tests**: migrations apply cleanly forward; schema matches expectations; no destructive change to the event log.
- **Tenant isolation tests**: cross-tenant reads/writes are impossible through repositories; unique constraints are tenant-scoped (`P-AC-13`).
- **Event-append + projection consistency tests**: append and `pixels` update are atomic; failure leaves no partial state (`§11`).
- **Projection rebuild tests**: rebuilding projections from the log is **deterministic** and matches incrementally-maintained state (`DB-INV-3`).
- **Moderation audit atomicity tests**: every moderation effect commits with its audit row; no effect without audit (`DB-INV-6`).

---

## 23. Database Invariants (`DB-INV-*`)

- **`DB-INV-1`** `pixel_events` is append-only, no `UPDATE`/`DELETE`; rollbacks are new compensating events.
- **`DB-INV-2`** Every tenant-scoped row has `tenant_id`; unique constraints include tenant scope.
- **`DB-INV-3`** All projections are derivable (rebuildable) from the event log.
- **`DB-INV-4`** Event append and current-projection update are atomic (single transaction).
- **`DB-INV-5`** Only `@quad/db` performs DB I/O; no direct writes elsewhere.
- **`DB-INV-6`** Every moderation/admin action writes an append-only audit row atomically with its effect.
- **`DB-INV-7`** `DC3` (full email/internal ids) never appears in public-facing queries/projections; only `DC2` is exposed publicly.
- **`DB-INV-8`** Idempotency records make duplicate command application impossible (unique `(tenant_id, key)`).
- **`DB-INV-9`** No schema change without a migration spec + same-PR doc update.
- **`DB-INV-10`** The current canvas projection has exactly one row per `(canvas, coordinate)`.
- **`DB-INV-11`** No tenant literals in the schema; Rutgers Quad is seed/example data only.
- **`DB-INV-12`** Durable truth lives in Postgres; Redis holds only ephemeral, reconstructable state.

---

## 24. Decisions Deferred to Deeper Docs

| Open decision | Owner |
| --- | --- |
| Event catalog, meaning, ordering rules, replay derivation, event versioning, projection-rebuild semantics | `EVENT_SOURCING.md` |
| Concrete `schema.prisma`, migrations, exact indexes/constraints | implementation (`START IMPLEMENTATION`) |
| Partition mechanism + archived-partition cold-storage policy | implementation / `DEPLOYMENT.md` / `DISASTER_RECOVERY.md` |
| Whether `moderation_actions` is unified with `audit_log` | `MODERATION.md` / implementation |
| Cooldown live-state mechanics + whether `cooldown_samples` is kept | `COOLDOWN.md` |
| Row-level-security hardening for tenant isolation | `SECURITY.md` / implementation |
| Connection pooling / driver adapter | `DEPLOYMENT.md` (flagged in `TECH_BASELINE.md`) |
| Archive blob formats (final image, replay assets) | `ARCHIVES.md` / `REPLAY.md` |
| API-visible DTO shapes | `API.md` / `@quad/core` |

---

## 25. Document Control

Implementation note: PostgreSQL triggers now enforce `DB-INV-1` and the append-only portion of
`DB-INV-6` by rejecting update, delete, and truncate operations on `pixel_events` and
`moderation_actions`; lifecycle facts share the same per-canvas sequence using a nullable typed
payload for non-coordinate events. See `specs/database/0001-append-only-guards.md` and
`specs/database/0002-lifecycle-event-payload.md`.

- **Path:** `docs/DATABASE.md`
- **Purpose:** Define Quad's physical data model and persistence architecture, event store, projections, tables, ERD, consistency, tenant isolation, indexing, partitioning, and the Redis↔Postgres boundary, that `@quad/db` implements.
- **Dependencies:** `ARCHITECTURE.md`, `BACKEND.md`, `SYSTEM_CONTEXT.md`, `PRODUCT.md`, `PRINCIPLES.md`, `TECH_BASELINE.md`. **Forward dependency (deferred):** `EVENT_SOURCING.md` (event semantics, see dependency-order note). **Consumed by:** `EVENT_SOURCING.md`, `API.md`, `MODERATION.md`, `PROFILES.md`, `LEADERBOARDS.md`, `ANALYTICS.md`, `ARCHIVES.md`, `DISASTER_RECOVERY.md`.
- **Acceptance checklist:** ☑ all 25 parts present ☑ architecture altitude (no `schema.prisma`/migrations/seeds/repo code) ☑ dependency-order note (physical model here; event semantics → `EVENT_SOURCING`) ☑ table responsibility catalog + ERD ☑ event-store append-only + projection-rebuildable strategy ☑ atomic append+projection + idempotency + audit atomicity ☑ tenant isolation (`tenant_id`, tenant-scoped uniqueness) ☑ indexing + partitioning ☑ Redis↔Postgres boundary ☑ `DC1…DC5` mapping ☑ privacy (`DC3` minimization, no public email) ☑ migration discipline ☑ `DB-INV-1…12` ☑ versions referenced not declared ☑ tenant-neutral (Rutgers = seed data only) ☑ no app code/package files.
- **Open questions:** see §24 (event semantics, partition mechanism, RLS, audit unification, pooling).
- **Next recommended:** `docs/EVENT_SOURCING.md` (event catalog, ordering, append rules, projection-rebuild + replay derivation semantics).
