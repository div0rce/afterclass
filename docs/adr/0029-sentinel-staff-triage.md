# ADR-0029: Sentinel, Staff Triage on Versioned Policies, Measured against Staff Alone

- **Status:** **Accepted** · **Date:** 2026-12 · **Deciders:** Product owner · **Linked docs:** `SENTINEL.md`, ADR-0009, ADR-0021, ADR-0023, ADR-0025, `UCOMPUTE.md`, `EXPERIMENTS.md` (S-01), `PRIVACY.md`, `API.md` §12.5

## 1. Context

Milestone M18 asks that every decision the platform makes (the M11 decision contract, ADR-0021) and every moderation suggestion link to the policy version and the evidence behind it, using the [Sentinel](https://github.com/div0rce/sentinel) repository's provenance model and UCompute from M17, and that staff agreement on Sentinel-flagged items beat staff alone on a labelled sample, with every decision shown in the staff desk resolving to a policy version.

Before M18 a decision stored a policy *name* (`baseline-1`, `baseline-1+o01-bandit`) that said nothing about the scores, the offers bandit's numbers or Quad Pulse's thresholds in force at the time; the pre-screen's verdicts were counted but not stored; and the staff desk showed reports with no suggestion at all. Sentinel (Python, MIT) gets provenance from four rules: a rule-set version folded into a deterministic SHA-256 key, content-hash identity, a model id and citations on each suggestion, and an append-only log with no update or delete path.

## 2. Decision

1. **Port, do not depend.** The four rules are ported into `apps/api/src/platform/policies.ts` with an attribution comment. Sentinel is a Python service with its own database; taking it on as a runtime dependency would add a process, a network hop and a second store for a few dozen lines of logic.
2. **Policy versions are immutable, content-hashed records.** Six policies: the name rules, the pre-screen (its prompt, categories, fixed refusals, budget and model), the what-next baseline, the offers policy, Quad Pulse and Sentinel's triage. A version's id is `<name>@<first 12 hex of SHA-256>` over canonical JSON (keys sorted); policies in a `@quad` package hash their compiled code with their numbers, so a logic change is a new version without a manual bump. A server writes each version the first time it runs it (that moment is its effective-from) into `policy_versions`, which refuses UPDATE, DELETE and TRUNCATE.
3. **Decisions record their versions.** `decisions.policy_versions` lists the baseline always, the offers policy when an offer was eligible, and Pulse when the card carries its regions. A trigger refuses an insert with none or with an unknown id. Decisions stored before M18 get one legacy version (pinned in the migration and in code); it is also the column's default, so an app rolled back past M18 keeps writing resolvable decisions, and the trigger accepts it only on the four policies it names.
4. **Suggestions record their version and evidence pointers.** `moderation_suggestions` (no UPDATE, DELETE or TRUNCATE) stores each pre-screen flag and refusal, and each Sentinel triage of a report, with a NOT NULL foreign key to its version and evidence as ids and fixed names only: the name rule broken and the names version, the pre-screen flag's suggestion id, category and version, and the ids of the open and upheld reports about the same thing. Never a name or a note.
5. **Sentinel suggests, staff decide.** On each open report the desk lists, Sentinel triages the evidence with a pure policy in `@quad/core` (flag on a broken name rule, a pre-screen flag, at least three open reports or an upheld earlier one; otherwise clear) and stores the suggestion before showing it, again only when the version or the evidence changed. It has no button and closes nothing.
6. **The test is S-01, on real staff decisions.** Half of reports show Sentinel's verdict and half hold it back (a fixed hash of the report id; the held half shows the version only). An admin's blind second look on decided reports is the adjudicated label: never their own decision, never a report they saw on the open desk, shown as staff judged it (recorded at the decision, without status), without the decision or the suggestion; closed lists show the version only. Every staff decision, on the report or by a guild or item action, is stored with the suggestion (made at the decision if the desk never triaged the report), its version, the arm and whether the decider saw it; a report decided without one shows a pinned legacy version. `EXPERIMENTS.md` S-01 fixes the metric, threshold, minimum and read dates. The synthetic labelled sample in the M18 PR grades the plumbing only (E0) and is reported as it came out.

## 3. Consequences

+ Every decision and suggestion names exactly which rules produced it, and that record cannot change afterwards; a dispute about a past decision can be answered from the database.
+ The staff desk can say why Sentinel suggests something, in ids staff can follow, without copying player text into a new table.
+ Whether Sentinel helps is decided by real staff decisions against a blind label, with a rule for removing it.
− Three new tables kept permanently (with the moderation record) and one array column on decisions; the desk writes a suggestion when a report's evidence changes and notes who saw each open report. The decision record copies the thing as judged (name, tag, description, card or item), as guild actions already copy a guild's name.
− The held-back half of reports gets no help during S-01, by design.
− Arms are per report, not per staff member, so staff who learn from shown flags may judge held reports differently: this biases S-01 toward no difference, which is the conservative direction.
− A version's effective-from is when a server first ran it, not when the code merged.

## 4. Alternatives Considered

- **Sentinel as a service** (call its API for triage and audit): rejected, see §2.1.
- **A manual revision number per policy:** rejected; a logic change without a bump would silently reuse a version. Hashing the code makes that impossible for the `@quad` policies; the pre-screen is hashed as data (its prompt and model), since its parser lives in the app.
- **A foreign key per decision version** (a join table): rejected for an array checked by a trigger; decisions are written on every signed-in homepage view and the trigger holds the same guarantee with one row.
- **A simulated reviewer as the milestone's test:** kept only as the E0 synthetic sample. Its result is fixed by its assumed error rates, so it cannot show Sentinel helps real staff.

## 5. Affected Docs / Contracts

New `docs/SENTINEL.md`. New tables `policy_versions`, `moderation_suggestions`, `report_views`, column `decisions.policy_versions` (migration `20261230090000_sentinel`, additive). `StaffReport.sentinel` (`SentinelView`), `NextCardStat.policies`; routes `GET /api/v1/staff/second-look`, `POST /api/v1/staff/second-look/{id}` (`API.md` §12.5). `EXPERIMENTS.md` S-01. `PRIVACY.md` and `/privacy`. The null review (`sentinel` integration). `MODERATION.md`.

## 6. When to Revisit

- S-01's second read date: met, or Sentinel's suggestions leave the desk (the Cherry Null rule for an integration). Policy versions and suggestion records stay either way: they are the audit trail.
- A second staff surface makes decisions (a recommender, a ranking): it adds a policy name and records its versions the same way.

## Document Control

- **Path:** `docs/adr/0029-sentinel-staff-triage.md` · **Acceptance:** ☑ policy versions immutable and content-hashed ☑ every decision and suggestion resolves to one (integration-tested, mutation-checked) ☑ evidence as ids ☑ staff desk shows version and evidence ☑ S-01 registered with its logging ☑ synthetic sample reported honestly ☑ additive migration ☑ privacy.
