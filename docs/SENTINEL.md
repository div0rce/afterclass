# Sentinel: staff triage on versioned policies

> Milestone M18, ADR-0029. Every M11 decision and every moderation suggestion names the policy version that produced it and points at its evidence. On the staff desk, Sentinel suggests whether a report probably breaks the rules; staff decide. Whether that helps is `EXPERIMENTS.md` S-01, read on real staff decisions. Nothing here claims it does yet.

## 1. Where it comes from

[Sentinel](https://github.com/div0rce/sentinel) (MIT) is a governed document-intelligence service in Python. Its provenance model is ported, not called (ADR-0029 §2.1), into `apps/api/src/platform/policies.ts`, with an attribution comment:

| Sentinel | Here |
| --- | --- |
| `ROUTING_VERSION` folded into a SHA-256 idempotency key (`backend/app/workflow.py`) | a policy version id: the policy's name and the start of a SHA-256 of its content |
| content-hash identity (`documents.hash`) | `policy_versions.hash`, unique with the name |
| a model id and per-field citations on each suggestion (`Extraction.model_name`, `field_citations`) | the pre-screen's model in its version; evidence pointers (ids) on each suggestion |
| an append-only audit log with no update or delete path (`audit_events`) | `policy_versions` and `moderation_suggestions` refuse UPDATE and DELETE in the database |

## 2. Policy versions

A version is `{ id, name, hash, content, effective_from }` in `policy_versions`. `hash` is SHA-256 over canonical JSON of `{ name, content }` (keys sorted at every depth); `id` is `<name>@<first 12 hex>`. A server writes each version the first time it runs with it (insert, skipping one already there), so `effective_from` is when that content first ran. The table refuses UPDATE, DELETE and TRUNCATE.

| Policy | Content | Used by |
| --- | --- | --- |
| `names` | the reserved names, the blocked fragments, the username pattern, and a hash of the code of `rejectName` and `isValidHandle` (`@quad/config`) | Sentinel's evidence (the rule a current name breaks) |
| `prescreen` | the prompt, categories, fixed refusals, the 300 ms budget, temperature and token cap (`SCREEN_POLICY`), the chat model id and U-01's held-out share. Only while UCompute is on | the pre-screen's flags and refusals (`UCOMPUTE.md` §2) |
| `next-baseline` | `baseline-1`, the action order, the 24-hour window, and a hash of the code of `generateCandidates`, `evaluate` and `decide` (the scores live there) | every what-next decision (ADR-0021) |
| `offers` | O-01's experiment, rotation share, exploration rate, the offer actions, and a hash of the rotation and bandit code | decisions where an offer was eligible (ADR-0023) |
| `pulse` | P-01's experiment and holdout, the join distance, the regions shown, and a hash of `pulseRegions` and `pulseArm` | decisions whose card carries Pulse regions (ADR-0022) |
| `sentinel` | S-01's experiment and held share, the report count that flags, and a hash of `triage` and `sentinelArm` | Sentinel's suggestions (§4) |

Hashing the compiled code of the `@quad` policies means changing the logic, not only a number, is a new version with nobody remembering to bump one. Recompiling with another TypeScript version can also give a new version of unchanged rules: harmless, just a new row. The pre-screen is hashed as data: its parser is in the app.

**Decisions** (`decisions.policy_versions`, text array): the baseline always, `offers` when an offer candidate was eligible, `pulse` when the card carries regions. A trigger refuses an insert with no version or an id not in `policy_versions`, and versions are never deleted, so every stored decision resolves. Decisions stored before M18 carry one legacy version, `next-baseline@3bda3a1f2cfd` (content: the four policy names they could carry and the commit their code is at), written by the migration and pinned by `policies.test.ts`. It is also the column's default, so an app rolled back past M18 keeps storing decisions that resolve.

## 3. Moderation suggestions and evidence

`moderation_suggestions` holds one row per suggestion, refusing UPDATE and DELETE: a changed suggestion is a new row.

| Source | Verdict | Subject | Report | Evidence |
| --- | --- | --- | --- | --- |
| `ucompute` (the pre-screen) | `flag` | the player or guild the name belongs to | the automatic report it filed | `{ category }` |
| `ucompute` | `refuse` | none: a refused name is never saved | none | `{ kind, category }` |
| `sentinel` | `flag` or `clear` | the reported thing | the report | `{ rule, ucompute, reports, upheld }` (§4) |

`policy_version` is NOT NULL with a foreign key to `policy_versions`: a suggestion without a version, or with one that is not stored, is refused by the database. Evidence holds ids and fixed names only, never a name, a note or other player text: the name itself stays where it already was (the account, the guild, the report).

The name rules' own refusals (`rejectName` at save) are not stored as suggestions: they are a floor that runs on every keystroke-sized save and nothing waits on staff. A current name that breaks a rule shows up as evidence (§4).

## 4. On the staff desk

`GET /api/v1/staff/reports` returns each report with `sentinel` (`SentinelView`): the suggestion id, its policy version, and whether it is shown. For each open report, Sentinel gathers:

- **rule:** the name rule (`reserved`, `blocked`) the thing's *current* name breaks, with the `names` version; null when none (a name saved before a rule was added).
- **ucompute:** the latest pre-screen flag on the thing: its suggestion id, category and `prescreen` version.
- **reports:** the ids of the open reports about the same thing, this one included.
- **upheld:** the ids of earlier reports about it that staff upheld.

`triage` (`@quad/core`, pure) flags when the current name breaks a rule, the pre-screen flagged it, at least 3 reports about it are open (`SENTINEL_REPORTS`), or staff upheld an earlier one; otherwise clear; `why` says which in plain words. The suggestion is stored before it is shown, and again only when the version, verdict or evidence changed. A closed report shows the last suggestion stored, the one staff saw.

S-01 splits reports by a fixed hash of `sentinel-1:<report id>`: half show the verdict, `why` and the evidence; the other half show "held back" and the version only (the API does not send the verdict). The desk shows the version and evidence under "Evidence and policy". Sentinel has no button: staff still choose Handled or Nothing wrong, and closing a report records on its staff action the suggestion id, version, verdict and whether it was shown.

The Growth room's "What next card" panel lists, per action, the policy versions behind its decisions (`NextCardStat.policies`).

**Second look (admins).** The Reports room has a "Second look" pile for admins: decided reports at their campus, in a fixed order (a hash of the id) so nobody picks the sample, shown as staff saw them without the decision, who decided or Sentinel. Never one the admin decided. "Breaks the rules" or "Fine" is recorded once per report on the staff record (`report.second_look`) and changes nothing on the report: it is S-01's adjudicated label.

Screenshots at 375 and 1280 px are in the M18 PR.

## 5. The synthetic labelled sample (E0)

`apps/api/src/platform/sentinel.test.ts` builds 600 deterministic synthetic report items (seed 18001) with ground-truth labels and runs the real `triage` and the real name rules on them. **It is synthetic and every rate is an assumption**, so it grades the plumbing and arithmetic, not Sentinel's value to real staff:

- the mix reaching the queue: 60% harmless names reported once (5% get a second report), 5% harmless names piled on by 3 or 4 reporters, 30% bad names the rules miss (1 to 4 reporters), 5% names saved before a fragment joined the blocked list;
- the pre-screen flags 60% of bad names and 5% of harmless ones; an earlier upheld report exists for 15% of bad and 2% of harmless;
- a reviewer alone is right 80% of the time; shown a flag, they follow it half the time and otherwise judge alone; shown a clear, they judge alone. Both arms share the same draws per item.

Result, as it came out with the assumptions above written first (the test pins these counts):

| Case | Staff alone agrees | Staff with flags agrees | Flags | Flags right (precision) | Bad items flagged (recall) |
| --- | --- | --- | --- | --- | --- |
| reviewer 80%, follows flags half the time | 480 of 600 (0.800) | 480 of 600 (0.800) | 240 | 191 (0.796) | 191 of 240 (0.796) |
| reviewer 80%, follows flags 90% of the time | 480 (0.800) | 486 (0.810) | 240 | 191 | 191 |
| reviewer 70%, follows half the time | 424 (0.707) | 435 (0.725) | 240 | 191 | 191 |
| a policy that flags everything | 480 (0.800) | 354 (0.590) | 600 | 240 (0.400) | 240 of 240 |

**Not met on the sample as first written:** at a reviewer accuracy of 80%, staff with flags agree exactly as often as staff alone, because Sentinel's flags (precision 0.796) are no more often right than the reviewer. The flags help only a reviewer less accurate than they are (70%: +11 of 600). The pile-ons (harmless names with 3 or 4 reports) and the pre-screen's false flags are most of the wrong flags. The last row shows the comparison can go against Sentinel: flagging everything costs 126 agreements. None of this is evidence about real staff; the assumptions are not tuned after the fact. Grade: E0.

## 6. S-01: the real test

The milestone's test needs real staff decisions: `EXPERIMENTS.md` S-01. Arms by report (above); metric: agreement of the staff decision (upheld = breaks the rules, dismissed = fine) with the admin's blind second look; the read is `sentinel.read` in `packages/db/src/platform/sentinel.ts` (per arm: adjudicated, agreements, and on reports Sentinel cleared or flagged), with an integration test on hand-built rows. A report decided without the desk ever listing it has no arm and is left out; reports filed by load-test accounts are left out.

## 7. Tests

- `apps/api/src/platform/policies.test.ts`: a version is its name and the start of a SHA-256 of canonical content; key order is not content, array order is; the same content under another name is another version; the pre-screen only with UCompute on and its model in it; every `@quad` policy hashes its code; the legacy version's id, hash and content match the migration, and it is the column default.
- `apps/api/src/platform/sentinel.test.ts`: the triage cases and their reasons; S-01's split is fixed and about half; the labelled sample (§5) is deterministic, pinned, and can fail.
- `apps/api/src/__tests__/platform-sentinel.integration.test.ts`: every report the staff desk returns has a suggestion whose version, and every version in its evidence, is stored (open and closed lists); shown and held arms follow the hash and the held one carries the version only; re-reading stores nothing new; the staff decision records the suggestion, version, verdict and arm; a pre-screen flag and a refusal are stored with their version and ids, never the name; a current name that breaks a rule is evidence, as a new suggestion beside the old one; the database refuses a suggestion with no or an unknown version, a decision with no or an unknown version, and any change to a version or suggestion; a what-next decision stores its versions and the Growth panel shows only stored ones; the second look is admin-only, never on one's own decision, once, blind, and the read counts agreement per arm.
- **Mutation checks** (each was applied, the named test failed, and it was reverted): the desk returning a policy id that is not stored; a Sentinel suggestion stored with an empty version (the foreign key refuses it); the what-next route recording a decision with no version (the trigger refuses it); the decisions trigger dropped; the suggestions' foreign key to `policy_versions` dropped; the held arm sending its verdict; closing a report without recording the suggestion; a second look allowed on the admin's own decision; the legacy hash in the migration changed by one character (`policies.test.ts`). The synthetic sample's own check: a policy that flags everything loses to staff alone.

## Document control

- **Grounded in:** `apps/api/src/platform/policies.ts`, `sentinel.ts`, `staff.ts`, `next.ts`, `prescreen.ts`; `packages/core/src/platform/sentinel.ts`; `packages/db/src/platform/sentinel.ts`; migration `20261230090000_sentinel`; Sentinel's `backend/app/workflow.py`, `models.py`, `audit.py`, `repositories/audit_events.py`.
- **Related:** ADR-0029, ADR-0009, ADR-0021, `UCOMPUTE.md`, `MODERATION.md`, `EXPERIMENTS.md` S-01, `PRIVACY.md`, `API.md` §12.5.
