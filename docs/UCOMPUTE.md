# UCompute sidecar

> Milestone 30. [UCompute](https://github.com/div0rce/ucompute-dev) is an Apache-2.0 local inference
> daemon with an OpenAI-compatible API. It runs on the same host as the API (`deploy/host`), and the API
> calls it for a few small jobs (a third, catalog embeddings, was removed: §4). It is **off unless `UCOMPUTE_URL` is set**, and with it off every behaviour is
> exactly what it was before.

## 1. Rules

| Rule | Where it is enforced |
| --- | --- |
| **Loopback only.** `UCOMPUTE_URL` must be `http://127.0.0.1`, `http://[::1]` or `http://localhost` (any port). Anything else leaves the client off and the API logs why. | `ucomputeFromEnv` and the `UCompute` constructor in `apps/api/src/services/ucompute.ts` |
| **No player text leaves the host.** Every chat call sends `target: "local"`, so UCompute never forwards it to a paired device. The unit starts UCompute without `--network` or `--serve-peers`. | `ucompute.ts`, `deploy/host/systemd/quad-ucompute.service` |
| **Hard 300 ms budget per call** (the constant `UCOMPUTE_TIMEOUT_MS`, not configurable). Staff asking the money board why wait up to 20 s (§3a), and a chore photo is looked at for up to 20 s after the page has answered (§3b); no player waits on either. A timeout, a refused connection, a non-2xx answer or an answer we cannot read is a **fallback**. | `UCompute.#post` |
| **Counted, never logged.** `ucompute_events_total{event,op}` on `/metrics`: `calls`, `timeouts`, `fallbacks` and, for screening, `verdict_allow`, `verdict_flag`, `verdict_refuse`, per job (`screen`, `blurb`, `why`, `look`). No counter, log line or report note holds the text. | `UCompute.metrics`, `MetricsRegistry.addSection` |
| **Model output never reaches a player.** A refusal shows one of six fixed sentences, picked by category. | `REFUSALS` in `ucompute.ts` |
| **Text only.** UCompute generates no art (`NG-MACHINE-ART`). | — |

## 2. Pre-screening names

Usernames (`PATCH /api/v1/account`, only when the handle changes), guild names (`POST /api/v1/guilds`, `PATCH /api/v1/guilds/:slug`, only when the name changes, so re-saving a guild never reopens a report staff closed) and Workshop titles (`POST /api/v1/workshop`) are screened **after** the existing rules (`isValidHandle`, `rejectName`, reserved slugs). The rules still decide alone whether a name is allowed; UCompute can only add to that:

| UCompute says | What happens |
| --- | --- |
| `allow`, or nothing within 300 ms, or anything unreadable | Saved on the rules alone. |
| `flag` | Saved unchanged, and a report goes into the existing staff queue (`GET /api/v1/staff/reports`): filed under the player who chose the name, reason `name`, note `Automatic pre-screen (UCompute) flagged this name: <category>. No player reported it.` Staff act on it like any report. If that report is still open when a later name (a new handle, a guild renamed) is flagged, it moves to the new name (new note and time). If staff already decided it, it stays exactly as decided and the new name gets a report of its own (a new `round`), so each name keeps its own report and decision time. |
| `refuse` | 422 with a fixed reason (for example *That name targets someone.*). Nothing is saved. |

UCompute never renames anything. The prompt asks for `{"verdict","category"}` JSON; an unknown verdict is treated as no answer, an unknown category as `other`.

## 2a. Pre-screen against the human-only queue (U-01)

M17's test asks whether the pre-screen beats the human-only moderation queue on time-to-decision with no rise in wrong approvals. It is registered as `EXPERIMENTS.md` U-01; nothing has been read yet, and nothing here claims a result.

- **Arms.** While UCompute is on, usernames and guild names are split by the player who chooses them: a fixed FNV-1a hash of `prescreen-1:<user id>`, 50% each (`prescreenArm` in `prescreen.ts`). The **prescreen** arm gets §2 as written. The **human** arm gets the rules alone and no UCompute call: a bad name reaches staff only when a player reports it, as before UCompute. Nobody chooses or changes their arm. Workshop titles are outside U-01 and always screened: every title already waits for a staff review before it is live, so there is no human-only gap to measure.
- **Only with a chat model.** Without `UCOMPUTE_CHAT_MODEL` there is no client at all (`ucomputeFromEnv`), so no name is enrolled in an arm that gets no check.
- **Exposures.** Each new name in either arm stores one row in `experiment_exposures` (`experiment = 'prescreen-1'`, the arm, campus, player, when, the report target the name would be filed under: `player` and the user id, or `guild` and the guild id, and `fell_back`: true when the pre-screen gave no usable answer, so the rules decided alone; null in the human arm). A refused name stores its row with no target id. Rows are deleted after 90 days with every other exposure, and with the account.
- **Decision timestamps.** A report's `created_at` and `resolved_at` (`content_reports`, written when staff resolve or dismiss). A decided report is never rewritten: a later automatic flag or a player's new report about the same target is a new `round` (migration `20261229090000_prescreen_experiment`), so a rename cannot erase an earlier name's report or decision.
- **Which reports count.** Only reports about the name: the automatic flag, and players' reports with reason `name` ("Their name" in the report dialog for a player or a guild). A report about what someone did (`abuse`, `spam` and the rest) is not about their name and is left out of both arms.
- **The read** is `experiments.prescreenRead` (`packages/db/src/platform/experiments.ts`), and `scripts/ucompute/u01-read.mjs` runs it against a database and applies the registered gate (`EXPERIMENTS.md` U-01). Per arm, over names saved at least 30 days before the read, each with a window of 30 days or until the same player or guild was renamed: names saved, refused, fallen back, queued (any report about the name), upheld (staff resolved a report about the name), the median hours from saved to the first upheld report, names flagged and flags dismissed, and wrong approvals (a player reported the name before staff had upheld its automatic flag, if any), with how many of those staff upheld. A dismissed flag is not a decision on a bad name, so it is not in the median: a pre-screen that flags many harmless names, dismissed fast, cannot meet the gate that way; its dismissed flags are a guardrail instead. Its integration test checks each column on hand-built rows.
- **What the guardrails can and cannot see.** The pre-screen runs after the rules and can only refuse or flag, so it cannot let through a name the rules would have stopped: its wrong-approval share can exceed the human arm's only by chance. Its real costs are harmless names refused (invisible to staff, so capped by the refusal share) and staff time spent on flags for nothing (the dismissed share).

**Off unless the owner turns it on.** U-01 runs only where UCompute screens names. To start it in production the owner sets, in the API's environment on the host (`OPERATIONS.md` §9d): `UCOMPUTE_URL=http://127.0.0.1:8192`, `UCOMPUTE_CHAT_MODEL` to a pulled chat model, and `UCOMPUTE_API_KEY` if the daemon is started with one; and starts `quad-ucompute.service`. Then records the deploy date in the next Cherry Null review: U-01's read dates count from it.

## 3. Drafting blurbs

`POST /api/v1/staff/ucompute/blurb` with `{ itemId }` (admins). It returns `{ draft, saved: false }`: one sentence of at most 140 characters from the item's kind, name, rarity and notes. **Nothing is saved or published.** Staff edit the draft and put it in the catalog themselves (`apps/api/src/platform/catalog.ts`), where it goes through review like any change. With UCompute off or slow the route answers 503 and staff write it by hand.

## 3a. Asking the money board why

`POST /api/v1/staff/board/ask` (admins, ADR-0040) sends the model the board's facts and one question, with a budget of 20 seconds because a staff member is waiting on it. The facts are totals: no name, handle or player text is in them. The answer is shown only if every line cites facts on the board and holds no number those facts do not (`readAnswer` in `@quad/core`); one bad line refuses all of it. One question is answered at a time, so the model stays free to screen names. It is counted under the job `why`.

## 3b. Looking at a chore photo

A roommate can put a photo on a household chore ([HOUSEHOLD.md](HOUSEHOLD.md) §4). With `UCOMPUTE_VISION_MODEL` set, `looksClean` sends the picture, already without its metadata, and the chore's name, quoted as data, to that model on this host, and reads back one word. Yes and no each have a fixed line. The chore is paid before anyone looks and nothing changes it. Without the variable no photo is ever sent to a model. No model that reads pictures runs on the host today.

## 4. Embeddings: removed

The first Cherry Null review (`docs/meta/null/2026-12-13.json`, ADR-0025) removed catalog embeddings. `POST /api/v1/staff/ucompute/embeddings` stored a vector per catalog item, but nothing read them: no route, job or page called the similarity code, only its own tests did. The route, `UCompute.embed`, `cosine`, `nearest`, the `embeddings` repository and `UCOMPUTE_EMBED_MODEL` are gone. The `embeddings` table stays, unused, so no migration ships with the removal; dropping it is a follow-up migration. They come back together with their first reader (a recommender), measured against a baseline registered in `EXPERIMENTS.md`, never ahead of it.

## 5. Configuration

| Variable | Meaning |
| --- | --- |
| `UCOMPUTE_URL` | `http://127.0.0.1:8192`. Unset: the client is off. |
| `UCOMPUTE_CHAT_MODEL` | Catalog or store id of the chat model. Unset: the client is off (no screening, no blurbs, no questions to the money board, no U-01). |
| `UCOMPUTE_VISION_MODEL` | Catalog or store id of a model that reads pictures (§3b). Unset: no chore photo is looked at. |
| `UCOMPUTE_API_KEY` | Optional bearer key, when UCompute is started with `--api-key`. |

Running it on the host: `OPERATIONS.md` §9d.

## 6. Tests

- `apps/api/src/services/ucompute.test.ts`: off when `UCOMPUTE_URL` is unset or not loopback, or `UCOMPUTE_CHAT_MODEL` is unset; the budget is 300 ms (pinned as that number, and passed to the abort timer), a hung call waits at least that long and then falls back to allow, marked as a fallback and counted; refusal gives the fixed reason; errors, non-2xx and unreadable answers fall back; `target: "local"` is sent; counters hold no text; a chore photo is sent only with a vision model, to this host, and only a plain yes or no is read; a blurb is trimmed to 140 characters.
- `apps/api/src/__tests__/platform-ucompute.integration.test.ts`: a refused username keeps the old one; a flagged guild is saved unrenamed and filed for staff without its name in the note; a Workshop title saves on the rules alone when UCompute hangs; with UCompute off the same names save and the staff tool answers 503; the embeddings route is gone (404); a blurb is returned and not saved.
- Same file, **M17's acceptance test** (`PERFORMANCE.md` §21e): a real stub sidecar process, up, answering past the budget, hung and killed, while one player places pixels and reads the snapshot and others change usernames. Gameplay never calls the sidecar (the client's call counter and the stub's own request count rise only by the name checks), gameplay p95 stays within 1.5 times the sidecar-up p95 plus 25 ms, each sidecar call on a slow or hung sidecar lasts at least 295 ms and less than 300 + 150 ms plus however long the test process itself stalled in that phase, every fallback is stored on its U-01 exposure, and no gameplay module reaches the client through any relative import. Mutation-checked (`PERFORMANCE.md` §21e).
- Same file, **U-01**: the split is about half and half and fixed; the human arm makes no UCompute call and stores its exposures; a refusal is stored with no target and a flagged guild with its id; Workshop titles store none; the read gives the expected columns per arm: dismissed flags out of the median, a player report filed before the flag was upheld is a wrong approval and one after is not, reports about behaviour left out, a renamed player's earlier decision kept, names younger than 30 days left out. Reports: a new flagged name after a decided flag files a new round and leaves the decided one untouched; a player can report again only once their last report is decided. Mutation-checked: counting dismissals in the median, judging a wrong approval at the time of the read instead of the player's report, counting reports of every reason, and rewriting a decided automatic report each fail it; so does building a client without a chat model (unit test).
- `scripts/ucompute/u01-read.test.mjs`: the registered gate (met, not met on each condition, unreadable when underpowered or mostly fallen back).

## Document control

- **Grounded in:** `apps/api/src/services/ucompute.ts`, `apps/api/src/platform/prescreen.ts`, `sidecar.ts`, `packages/db/src/platform/experiments.ts` (`prescreenRead`), `packages/db/src/platform/staff.ts` (report rounds), `scripts/ucompute/u01-read.mjs`, migrations `20261219140000_ucompute_embeddings` (the table, now unused) and `20261229090000_prescreen_experiment`; UCompute's own `crates/ucompute-api/src/openai.rs` (request shapes, `target`).
- **Related:** ADR-0028 (where ranking runs: not here), `EXPERIMENTS.md` U-01, `PERFORMANCE.md` §21e, `PRIVACY.md` §2-3, `OPERATIONS.md` §9d, `MODERATION.md`, `WORKSHOP.md`, `NON_GOALS.md` (`NG-MACHINE-ART`).
