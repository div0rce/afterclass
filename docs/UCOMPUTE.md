# UCompute sidecar

> Milestone 30. [UCompute](https://github.com/div0rce/ucompute-dev) is an Apache-2.0 local inference
> daemon with an OpenAI-compatible API. It runs on the same host as the API (`deploy/host`), and the API
> calls it for two jobs (a third, catalog embeddings, was removed: §4). It is **off unless `UCOMPUTE_URL` is set**, and with it off every behaviour is
> exactly what it was before.

## 1. Rules

| Rule | Where it is enforced |
| --- | --- |
| **Loopback only.** `UCOMPUTE_URL` must be `http://127.0.0.1`, `http://[::1]` or `http://localhost` (any port). Anything else leaves the client off and the API logs why. | `ucomputeFromEnv` and the `UCompute` constructor in `apps/api/src/services/ucompute.ts` |
| **No player text leaves the host.** Every chat call sends `target: "local"`, so UCompute never forwards it to a paired device. The unit starts UCompute without `--network` or `--serve-peers`. | `ucompute.ts`, `deploy/host/systemd/quad-ucompute.service` |
| **Hard 300 ms budget per call** (the constant `UCOMPUTE_TIMEOUT_MS`, not configurable). A timeout, a refused connection, a non-2xx answer or an answer we cannot read is a **fallback**. | `UCompute.#post` |
| **Counted, never logged.** `ucompute_events_total{event,op}` on `/metrics`: `calls`, `timeouts`, `fallbacks` and, for screening, `verdict_allow`, `verdict_flag`, `verdict_refuse`, per job (`screen`, `blurb`, `embed`). No counter, log line or report note holds the text. | `UCompute.metrics`, `MetricsRegistry.addSection` |
| **Model output never reaches a player.** A refusal shows one of six fixed sentences, picked by category. | `REFUSALS` in `ucompute.ts` |
| **Text only.** UCompute generates no art (`NG-MACHINE-ART`). | — |

## 2. Pre-screening names

Usernames (`PATCH /api/v1/account`, only when the handle changes), guild names (`POST /api/v1/guilds`, `PATCH /api/v1/guilds/:slug`, only when the name changes, so re-saving a guild never reopens a report staff closed) and Workshop titles (`POST /api/v1/workshop`) are screened **after** the existing rules (`isValidHandle`, `rejectName`, reserved slugs). The rules still decide alone whether a name is allowed; UCompute can only add to that:

| UCompute says | What happens |
| --- | --- |
| `allow`, or nothing within 300 ms, or anything unreadable | Saved on the rules alone. |
| `flag` | Saved unchanged, and a report goes into the existing staff queue (`GET /api/v1/staff/reports`): filed under the player who chose the name, reason `other`, note `Automatic pre-screen (UCompute) flagged this name: <category>. No player reported it.` Staff act on it like any report. If staff already closed that report and a later name (a new handle, a guild renamed) is flagged too, the same report opens again with the new note; the earlier decision stays in the audit log. |
| `refuse` | 422 with a fixed reason (for example *That name targets someone.*). Nothing is saved. |

UCompute never renames anything. The prompt asks for `{"verdict","category"}` JSON; an unknown verdict is treated as no answer, an unknown category as `other`.

## 2a. Pre-screen against the human-only queue (U-01)

M17's test asks whether the pre-screen beats the human-only moderation queue on time-to-decision with no rise in wrong approvals. It is registered as `EXPERIMENTS.md` U-01; nothing has been read yet, and nothing here claims a result.

- **Arms.** While UCompute is on, usernames and guild names are split by the player who chooses them: a fixed FNV-1a hash of `prescreen-1:<user id>`, 50% each (`prescreenArm` in `prescreen.ts`). The **prescreen** arm gets §2 as written. The **human** arm gets the rules alone and no UCompute call: a bad name reaches staff only when a player reports it, as before UCompute. Nobody chooses or changes their arm. Workshop titles are outside U-01 and always screened: every title already waits for a staff review before it is live, so there is no human-only gap to measure.
- **Exposures.** Each new name in either arm stores one row in `experiment_exposures` (`experiment = 'prescreen-1'`, the arm, campus, player, when, and the report target the name would be filed under: `player` and the user id, or `guild` and the guild id). A refused name stores its row with no target id. Rows are deleted after 90 days with every other exposure, and with the account.
- **Decision timestamps** already exist: a report's `created_at` and `resolved_at` (`content_reports`, written when staff resolve or dismiss).
- **The read** is `experiments.prescreenRead` (`packages/db/src/platform/experiments.ts`): per arm, names saved, names refused, names that drew any report within 30 days (or until the same player or guild was renamed), how many staff decided, the median hours from the name being saved to the first decision, and wrong approvals (a saved name a player reported in that window, unless staff had already acted on the automatic flag), with how many of those staff upheld. Only names saved at least 30 days before the read count. Its integration test checks each column on hand-built rows.

**Off unless the owner turns it on.** U-01 runs only where UCompute screens names. To start it in production the owner sets, in the API's environment on the host (`OPERATIONS.md` §9d): `UCOMPUTE_URL=http://127.0.0.1:8192`, `UCOMPUTE_CHAT_MODEL` to a pulled chat model, and `UCOMPUTE_API_KEY` if the daemon is started with one; and starts `quad-ucompute.service`. Then records the deploy date in the next Cherry Null review: U-01's read dates count from it.

## 3. Drafting blurbs

`POST /api/v1/staff/ucompute/blurb` with `{ itemId }` (admins). It returns `{ draft, saved: false }`: one sentence of at most 140 characters from the item's kind, name, rarity and notes. **Nothing is saved or published.** Staff edit the draft and put it in the catalog themselves (`apps/api/src/platform/catalog.ts`), where it goes through review like any change. With UCompute off or slow the route answers 503 and staff write it by hand.

## 4. Embeddings: removed

The first Cherry Null review (`docs/meta/null/2026-12-13.json`, ADR-0025) removed catalog embeddings. `POST /api/v1/staff/ucompute/embeddings` stored a vector per catalog item, but nothing read them: no route, job or page called the similarity code, only its own tests did. The route, `UCompute.embed`, `cosine`, `nearest`, the `embeddings` repository and `UCOMPUTE_EMBED_MODEL` are gone. The `embeddings` table stays, unused, so no migration ships with the removal; dropping it is a follow-up migration. They come back together with their first reader (a recommender), measured against a baseline registered in `EXPERIMENTS.md`, never ahead of it.

## 5. Configuration

| Variable | Meaning |
| --- | --- |
| `UCOMPUTE_URL` | `http://127.0.0.1:8192`. Unset: the client is off. |
| `UCOMPUTE_CHAT_MODEL` | Catalog or store id of the chat model. Unset: screening and blurbs make no call. |
| `UCOMPUTE_API_KEY` | Optional bearer key, when UCompute is started with `--api-key`. |

Running it on the host: `OPERATIONS.md` §9d.

## 6. Tests

- `apps/api/src/services/ucompute.test.ts`: off when `UCOMPUTE_URL` is unset or not loopback; the 300 ms timeout falls back to allow and is counted; refusal gives the fixed reason; errors, non-2xx and unreadable answers fall back; `target: "local"` is sent; counters hold no text; a blurb is trimmed to 140 characters.
- `apps/api/src/__tests__/platform-ucompute.integration.test.ts`: a refused username keeps the old one; a flagged guild is saved unrenamed and filed for staff without its name in the note; a Workshop title saves on the rules alone when UCompute hangs; with UCompute off the same names save and the staff tool answers 503; the embeddings route is gone (404); a blurb is returned and not saved.
- Same file, **M17's acceptance test** (`PERFORMANCE.md` §21e): a real stub sidecar process, up, answering past the budget, hung and killed, while one player places pixels and reads the snapshot and others change usernames. Gameplay never calls the sidecar (the client's call counter rises only by the name checks), gameplay p95 stays within twice the sidecar-up p95 plus 50 ms, each name check answers within the 300 ms budget plus the request's own work, and no gameplay module imports the client. Mutation-checked: removing the timeout, or awaiting the sidecar before a placement, fails it.
- Same file, **U-01**: the split is about half and half and fixed; the human arm makes no UCompute call and stores its exposures; a refusal is stored with no target and a flagged guild with its id; Workshop titles store none; the read gives the expected time-to-decision and wrong approvals per arm, and leaves out names younger than 30 days.

## Document control

- **Grounded in:** `apps/api/src/services/ucompute.ts`, `apps/api/src/platform/prescreen.ts`, `sidecar.ts`, `packages/db/src/platform/experiments.ts` (`prescreenRead`), migrations `20261219140000_ucompute_embeddings` (the table, now unused) and `20261228090000_prescreen_experiment`; UCompute's own `crates/ucompute-api/src/openai.rs` (request shapes, `target`).
- **Related:** ADR-0027 (where ranking runs: not here), `EXPERIMENTS.md` U-01, `PERFORMANCE.md` §21e, `PRIVACY.md` §2-3, `OPERATIONS.md` §9d, `MODERATION.md`, `WORKSHOP.md`, `NON_GOALS.md` (`NG-MACHINE-ART`).
