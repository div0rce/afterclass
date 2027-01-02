# Sentinel: staff triage on versioned policies

> Milestone M18, ADR-0034. Every M11 decision and every moderation suggestion names the policy version that produced it and points at its evidence. On the staff desk, Sentinel suggests whether a report probably breaks the rules; staff decide. Whether that helps is `EXPERIMENTS.md` S-01, read on real staff decisions. Nothing here claims it does yet.

## 1. Where it comes from

[Sentinel](https://github.com/div0rce/sentinel) (MIT) is a governed document-intelligence service in Python. Its provenance model is ported, not called (ADR-0034 §2.1), into `apps/api/src/platform/policies.ts`, with an attribution comment:

| Sentinel | Here |
| --- | --- |
| `ROUTING_VERSION` folded into a SHA-256 idempotency key (`backend/app/workflow.py`) | a policy version id: the policy's name and the start of a SHA-256 of its content |
| content-hash identity (`documents.hash`) | `policy_versions.hash`, unique with the name |
| a model id and per-field citations on each suggestion (`Extraction.model_name`, `field_citations`) | the pre-screen's model in its version; evidence pointers (ids) on each suggestion |
| an append-only audit log with no update or delete path (`audit_events`) | `policy_versions` and `moderation_suggestions` refuse UPDATE, DELETE and TRUNCATE in the database |

## 2. Policy versions

A version is `{ id, name, hash, content, effective_from }` in `policy_versions`. `hash` is SHA-256 over canonical JSON of `{ name, content }` (keys sorted at every depth); `id` is `<name>@<first 12 hex>`. A server writes each version the first time it runs with it (insert, skipping one already there), so `effective_from` is when that content first ran. The table refuses UPDATE, DELETE and TRUNCATE.

| Policy | Content | Used by |
| --- | --- | --- |
| `names` | the reserved names, the blocked fragments, the username pattern, and a hash of the code of `rejectName`, `foldName` (the look-alike folding) and `isValidHandle` (`@quad/config`) | Sentinel's evidence (the rule a current name breaks) |
| `prescreen` | the prompt, categories, fixed refusals, temperature and token cap (`SCREEN_POLICY`), the answer budget the instance actually runs with (300 ms unless a setting overrides it), the chat model id, U-01's held-out share, and a hash of the code of the `UCompute` client and `parseScreen`. Only while UCompute is on | the pre-screen's flags and refusals (`UCOMPUTE.md` §2) |
| `next-baseline` | `baseline-1`, the action order, the 24-hour window, the no-action candidate, and a hash of the code of `generateCandidates`, `evaluate`, `decide`, `nextActionRank` and `offerPolicyName` (the scores live there) | every what-next decision (ADR-0021) |
| `offers` | O-01's experiment, rotation share, exploration rate, the offer actions, and a hash of the rotation and bandit code, the seeded random source (`seeded`), `offerPolicyName` and `fnv1a` | decisions where an offer was eligible (ADR-0023) |
| `pulse` | P-01's experiment and holdout, the join distance, the regions shown, and a hash of `pulseRegions`, `pulseArm` and `fnv1a` | decisions whose card carries Pulse regions (ADR-0022) |
| `brain` | `brain-2` (`brain-1` until 2027-01, before it could choose a game other than Quad): the dials, the starting guesses, the days, worlds, risk charge, exploration share and rest rules, and a hash of its arithmetic, its random source and what it reads (`brainStore` in `@quad/db`) | decisions the brain thought about, whether it chose or only watched (ADR-0045) |
| `sentinel` | S-01's experiment and held share, the report count that flags, and a hash of `triage`, `sentinelArm`, `fnv1a`, the evidence gathering in the app (`triageNow`, `sentinelViews`, `prepareClose`) and Sentinel's storage in `@quad/db` (`sentinelStore`, which holds `reportsAbout` and `latestFlags`) | Sentinel's suggestions (§4). One more version, `sentinel@5f55eae6647f` (`LEGACY_REPORTS`), written by the migration, marks reports staff decided without a suggestion |

Hashing the compiled code of each policy's functions means changing the logic, not only a number, is a new version with nobody remembering to bump one. The hash covers the listed functions' own source text, not what they import: each policy lists every function of its own logic (module-private helpers are exported for this), and a change in a stdlib or Prisma is not a new version. Recompiling with another TypeScript version can also give a new version of unchanged rules: harmless, just a new row.

**Decisions** (`decisions.policy_versions`, text array): the baseline always, `offers` when an offer candidate was eligible, `pulse` when the card carries regions. A trigger refuses an insert with no version or an id not in `policy_versions`, and versions are never deleted, so every stored decision resolves. Decisions stored before M18 carry one legacy version, `next-baseline@3bda3a1f2cfd` (content: the four policy names they could carry and the commit their code is at), written by the migration and pinned by `policies.test.ts`. It is also the column's default, so an app rolled back past M18 keeps storing decisions that resolve. The trigger accepts the legacy version only on a decision by one of the four policies it names: a decision by any other policy that arrives without versions is refused, not filed under the legacy one. (A new write path for `baseline-1` that forgot the column would still get the legacy version; the app's one write path always sends its versions and is tested.)

## 3. Moderation suggestions and evidence

`moderation_suggestions` holds one row per suggestion, refusing UPDATE, DELETE and TRUNCATE: a changed suggestion is a new row.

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

`triage` (`@quad/core`, pure) flags when the current name breaks a rule, the pre-screen flagged it, at least 3 reports about it are open (`SENTINEL_REPORTS`), or staff upheld an earlier one; otherwise clear; `why` says which in plain words. The suggestion is stored before it is shown, and again only when the version, verdict or evidence changed. A closed report (the resolved and dismissed lists) shows only the version of its suggestion and its id, never the verdict, so no list shows a decided report's verdict to an admin who may give it a second look. A report staff decided without any suggestion (before M18, or by an app rolled back past it) shows the legacy version `sentinel@5f55eae6647f`. So every report on every list resolves to a stored version.

Each listing of the open queue notes, in `report_views`, which staff member saw which report (first time only).

S-01 splits reports by a fixed hash of `sentinel-1:<report id>`: half show the verdict, `why` and the evidence; the other half show "held back" and the version only (the API does not send the verdict). The desk shows the version and evidence under "Evidence and policy". Sentinel has no button: staff still choose Handled or Nothing wrong. **Every way of closing a report records the decision the same way**, one `report.resolve` or `report.dismiss` staff action per report: closing it on the desk, suspending or disbanding the guild it is about, or taking down the item it is about (those add `via`: `guild.suspend`, `guild.disband`, `workshop.remove`). The record holds `sentinel` (the suggestion id, its version, verdict, S-01 arm as `shown`, and `seen`: whether this decider had the report listed on the open desk) and `judged`: the reported thing as the decider judged it (the label, and the player card, guild name, tag and description, or item), taken before any guild or item action changes it, without its status. A report the desk never triaged is triaged at the decision, so every decision has a suggestion.

The Growth room's "What next card" panel lists, per action, the policy versions behind its decisions (`NextCardStat.policies`).

**Second look (admins).** The Reports room has a "Second look" pile for admins: decided reports at their campus, in a fixed order (a hash of the id) so nobody picks the sample. Each is shown from its decision record's `judged`, as staff judged it, not as it is now (an upheld name is usually renamed), and without its status (a suspended guild or a removed item would give the decision away), the decision, who decided or Sentinel. Never one the admin decided, and never one the admin saw on the open desk, in either arm: they may have seen Sentinel's verdict or formed a view with the moderator, which would tie the label to the thing it judges. "Breaks the rules" or "Fine" is recorded once per report on the staff record (`report.second_look`; two admins answering at once are serialised by a lock on the report, and the second is told it is done) and changes nothing on the report: it is S-01's adjudicated label. Admins can still learn of a decision elsewhere (the activity list names a guild action; a suspended guild is hidden in the app): that leak is not closed, and it is the same for both arms.

Screenshots at 375 and 1280 px are in the M18 PR.

## 5. The synthetic labelled sample (E0)

`apps/api/src/platform/sentinel.test.ts` builds 600 deterministic synthetic report items (seed 18001) with ground-truth labels and runs the real `triage` and the real name rules on them. **It is synthetic and every rate is an assumption**, so it grades the plumbing and arithmetic, not Sentinel's value to real staff:

- the mix reaching the queue: 60% harmless names reported once (5% get a second report), 5% harmless names piled on by 3 or 4 reporters, 30% bad names the rules miss (1 to 4 reporters), 5% names saved before a fragment joined the blocked list, of which 70% really break the rules and 30% are harmless names the fragment also catches;
- the pre-screen flags 60% of bad names and 5% of harmless ones; an earlier upheld report exists for 15% of bad and 2% of harmless;
- a reviewer alone is right 80% of the time; shown a flag, they follow it half the time and otherwise judge alone; shown a clear, they judge alone. Both arms share the same draws per item.

Result (the test pins these counts):

| Case | Staff alone agrees | Staff with flags agrees | Flags | Flags right (precision) | Bad items flagged (recall) |
| --- | --- | --- | --- | --- | --- |
| reviewer 80%, follows flags half the time | 476 of 600 (0.793) | 476 of 600 (0.793) | 219 | 160 (0.731) | 160 of 197 (0.812) |
| reviewer 80%, follows flags 90% of the time | 476 (0.793) | 469 (0.782) | 219 | 160 | 160 |
| reviewer 70%, follows half the time | 413 (0.688) | 426 (0.710) | 219 | 160 | 160 |
| a policy that flags everything | 476 (0.793) | 343 (0.572) | 600 | 197 (0.328) | 197 of 197 |

**Not met on the sample:** at a reviewer accuracy of 80%, staff with flags agree exactly as often as staff alone, because Sentinel's flags (precision 0.731) are less often right than the reviewer; a reviewer who follows them 90% of the time does worse than alone. The flags help only a reviewer less accurate than they are (70%: +13 of 600). The pile-ons, the pre-screen's false flags and the harmless names a blocked fragment catches are most of the wrong flags. The last row shows the comparison can go against Sentinel: flagging everything costs 133 agreements. None of this is evidence about real staff. Grade: E0.

**One change after review.** As first written (PR #165's first commit), every name a current rule caught was labelled as breaking the rules, by the same rule the triage flags on, so the flag was right on those items by construction (5% of the sample). The 70% share above replaced that after review; it was not tuned to the result. As first written the counts were 480 alone and 480 with flags (precision 0.796, 90% followers 486, 70% reviewer 424 against 435, flag everything 354): not met either way. A test now fails if the sample labels by the evidence the triage reads.

## 6. S-01: the real test

The milestone's test needs real staff decisions: `EXPERIMENTS.md` S-01. Arms by report (above); metric: agreement of the staff decision (upheld = breaks the rules, dismissed = fine) with the admin's blind second look; the read is `sentinel.read` in `packages/db/src/platform/sentinel.ts` (per arm: adjudicated, agreements, and on reports Sentinel cleared or flagged), with an integration test on hand-built rows. Every decided report has an arm: a report the desk never listed is triaged at the decision and keeps its hashed arm (intent to treat: the read is by assigned arm, whether or not the decider saw the suggestion; `seen` on the decision record allows a per-protocol look beside it). Reports decided before M18 have no suggestion and are left out; reports filed by load-test accounts are left out.

## 7. Tests

- `apps/api/src/platform/policies.test.ts`: a version is its name and the start of a SHA-256 of canonical content; key order is not content, array order is; the same content under another name is another version; the pre-screen only with UCompute on and its model in it; every `@quad` policy hashes its code; the legacy version's id, hash and content match the migration, and it is the column default.
- `apps/api/src/platform/sentinel.test.ts`: the triage cases and their reasons; S-01's split is fixed and about half; the labelled sample (§5) is deterministic, pinned, can fail, and does not label by the evidence the triage reads.
- `apps/api/src/__tests__/platform-sentinel.integration.test.ts`: every report on the open list has a suggestion whose version, and every version in its evidence, is stored; every report on every list (open, resolved, dismissed) carries a stored version, including one closed before the desk ever listed it, one closed by suspending its guild, and one decided before Sentinel (the legacy version); a closed report shows the version only; shown and held arms follow the hash and the held one carries the version only; re-reading stores nothing new; the staff decision records the suggestion, version, verdict, arm, whether the decider saw it, and the thing as judged without its status, and a guild action records one per report; a pre-screen flag and a refusal are stored with their version and ids, never the name; a current name that breaks a rule is evidence, as a new suggestion beside the old one; the database refuses a suggestion with no or an unknown version, a decision with no or an unknown version or with the legacy default under a policy it does not name, and any change to a version or suggestion, TRUNCATE included; a what-next decision stores its versions and the Growth panel shows only stored ones; the second look is admin-only, never on one's own decision or on a report the admin saw while open, once (two admins at the same moment: one 200, one 409), shown as judged with no status after the thing was suspended or renamed, and the read counts agreement per arm.
- **Mutation checks** (each was applied, the named test failed, and it was reverted): the desk returning a policy id that is not stored; a Sentinel suggestion stored with an empty version (the foreign key refuses it); the what-next route recording a decision with no version (the trigger refuses it); the decisions trigger dropped; the suggestions' foreign key to `policy_versions` dropped; the held arm sending its verdict; closing a report without recording the suggestion; a second look allowed on the admin's own decision; the legacy hash in the migration changed by one character (`policies.test.ts`). After review: the second look keeping the thing's status; the second look showing the thing as it is now; the open desk not noting viewers; the second-look queue or write not excluding them; the legacy fallback on closed lists removed; no triage at a decision; a guild action closing reports without per-report records; a closed list sending the verdict; the second-look lock replaced by a no-op (two looks recorded); the TRUNCATE guard on suggestions dropped; the legacy-policy check in the decisions trigger dropped; the pre-screen's real answer budget left out of its version; the legacy reports hash changed by one character; the sample labelling caught names by the rule again. The synthetic sample's own check: a policy that flags everything loses to staff alone.

## Document control

- **Grounded in:** `apps/api/src/platform/policies.ts`, `sentinel.ts`, `staff.ts`, `workshop.ts`, `next.ts`, `prescreen.ts`; `packages/core/src/platform/sentinel.ts`; `packages/db/src/platform/sentinel.ts`; migration `20270202090000_sentinel`; Sentinel's `backend/app/workflow.py`, `models.py`, `audit.py`, `repositories/audit_events.py`.
- **Related:** ADR-0034, ADR-0009, ADR-0021, `UCOMPUTE.md`, `MODERATION.md`, `EXPERIMENTS.md` S-01, `PRIVACY.md`, `API.md` §12.5.
