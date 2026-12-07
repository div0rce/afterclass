# UCompute sidecar

> Milestone 30. [UCompute](https://github.com/div0rce/ucompute-dev) is an Apache-2.0 local inference
> daemon with an OpenAI-compatible API. It runs on the same host as the API (`deploy/host`), and the API
> calls it for three jobs. It is **off unless `UCOMPUTE_URL` is set**, and with it off every behaviour is
> exactly what it was before.

## 1. Rules

| Rule | Where it is enforced |
| --- | --- |
| **Loopback only.** `UCOMPUTE_URL` must be `http://127.0.0.1`, `http://[::1]` or `http://localhost` (any port). Anything else leaves the client off and the API logs why. | `ucomputeFromEnv` and the `UCompute` constructor in `apps/api/src/services/ucompute.ts` |
| **No player text leaves the host.** Every chat call sends `target: "local"`, so UCompute never forwards it to a paired device. Embeddings run on the device only. The unit starts UCompute without `--network` or `--serve-peers`. | `ucompute.ts`, `deploy/host/systemd/quad-ucompute.service` |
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

## 3. Drafting blurbs

`POST /api/v1/staff/ucompute/blurb` with `{ itemId }` (admins). It returns `{ draft, saved: false }`: one sentence of at most 140 characters from the item's kind, name, rarity and notes. **Nothing is saved or published.** Staff edit the draft and put it in the catalog themselves (`apps/api/src/platform/catalog.ts`), where it goes through review like any change. With UCompute off or slow the route answers 503 and staff write it by hand.

## 4. Embeddings for recommendations

`POST /api/v1/staff/ucompute/embeddings` (admins) embeds the first-party catalog (name, description, rarity, kind; staff-written text only), 16 items per call, each call with the same 300 ms budget. It answers `{ stored, skipped, model }`; a batch that times out is skipped, so run it again.

Vectors live in `embeddings` (`subject_type`, `subject_id`, `model`, `vector`), one row per thing per model. **pgvector is not installed** on the host's Postgres (conda-forge `postgresql=17`), so `vector` is a plain `REAL[]` and similarity is cosine computed in code (`cosine` and `nearest` in `ucompute.ts`). Vectors from different models are never compared: every read names its model. A full scan is fine for a catalog of hundreds; move to pgvector when a table reaches tens of thousands of rows. Nothing reads these vectors for players yet: the recommender (Milestone 24) is their consumer.

## 5. Configuration

| Variable | Meaning |
| --- | --- |
| `UCOMPUTE_URL` | `http://127.0.0.1:8192`. Unset: the client is off. |
| `UCOMPUTE_CHAT_MODEL` | Catalog or store id of the chat model. Unset: screening and blurbs make no call. |
| `UCOMPUTE_EMBED_MODEL` | Catalog or store id of the embedding model. Unset: embeddings make no call. |
| `UCOMPUTE_API_KEY` | Optional bearer key, when UCompute is started with `--api-key`. |

Running it on the host: `OPERATIONS.md` §9d.

## 6. Tests

- `apps/api/src/services/ucompute.test.ts`: off when `UCOMPUTE_URL` is unset or not loopback; the 300 ms timeout falls back to allow and is counted; refusal gives the fixed reason; errors, non-2xx and unreadable answers fall back; `target: "local"` is sent; counters hold no text; embeddings need every vector; cosine and `nearest`.
- `apps/api/src/__tests__/platform-ucompute.integration.test.ts`: a refused username keeps the old one; a flagged guild is saved unrenamed and filed for staff without its name in the note; a Workshop title saves on the rules alone when UCompute hangs; with UCompute off the same names save and the staff tools answer 503; catalog embeddings are stored under their model id, admins only; a blurb is returned and not saved.

## Document control

- **Grounded in:** `apps/api/src/services/ucompute.ts`, `apps/api/src/platform/prescreen.ts`, `sidecar.ts`, `packages/db/src/platform/embeddings.ts`, migration `20261219140000_ucompute_embeddings`; UCompute's own `crates/ucompute-api/src/openai.rs` (request shapes, `target`, device-only embeddings).
- **Related:** `PRIVACY.md` §2-3, `OPERATIONS.md` §9d, `MODERATION.md`, `WORKSHOP.md`, `NON_GOALS.md` (`NG-MACHINE-ART`).
