// apps/api — the UCompute sidecar client (docs/UCOMPUTE.md). UCompute is a local inference daemon
// with an OpenAI-compatible API on the same host. Three jobs: pre-screen names before they are saved,
// draft short blurbs for staff, and embed catalog text for recommendations.
//
// Rules this file keeps:
// - Loopback only. A URL whose host is not 127.0.0.1, ::1 or localhost turns the client off, and every
//   chat call pins `target: "local"` so UCompute never forwards it to a paired peer. No player text
//   leaves the host.
// - A hard 300 ms budget per call. A timeout, an error or an answer we cannot read is a fallback: the
//   existing rules decide alone, a blurb is simply not drafted, an embedding is not stored.
// - Counted, never logged: calls, timeouts and fallbacks per job, as Prometheus counters. No text.

export const UCOMPUTE_TIMEOUT_MS = 300;

export type ScreenKind = 'handle' | 'guild_name' | 'workshop_title';
export type ScreenCategory = 'slur' | 'sexual' | 'harassment' | 'impersonation' | 'spam' | 'other';
export type Screen =
  | { readonly verdict: 'allow' }
  | { readonly verdict: 'flag'; readonly category: ScreenCategory }
  | { readonly verdict: 'refuse'; readonly category: ScreenCategory; readonly reason: string };

type Op = 'screen' | 'blurb' | 'embed';

/** What the player reads when a name is refused. Fixed text: model output never reaches a player. */
const REFUSALS: Readonly<Record<ScreenCategory, string>> = {
  slur: 'That name contains a slur.',
  sexual: 'That name is sexual.',
  harassment: 'That name targets someone.',
  impersonation: 'That name pretends to be staff or someone else.',
  spam: 'That name looks like an advert or spam.',
  other: 'That name is not allowed.',
};
const CATEGORIES = Object.keys(REFUSALS) as ScreenCategory[];

const SCREEN_PROMPT = [
  'You check names chosen on a college games site. Reply with JSON only:',
  '{"verdict":"allow"|"flag"|"refuse","category":"slur"|"sexual"|"harassment"|"impersonation"|"spam"|"other"}.',
  '"refuse" only when the name is plainly a slur, sexual, harassment, impersonation of staff, or spam.',
  '"flag" when a human should look. Otherwise "allow".',
].join(' ');

export interface UComputeOptions {
  readonly url: string;
  /** Catalog or store id of the chat model, `UCOMPUTE_CHAT_MODEL`. Absent: screening and blurbs are off. */
  readonly chatModel?: string;
  /** Catalog or store id of the embedding model, `UCOMPUTE_EMBED_MODEL`. Absent: embeddings are off. */
  readonly embedModel?: string;
  /** Bearer key, when UCompute is started with one (`UCOMPUTE_API_KEY`). */
  readonly apiKey?: string;
  readonly fetch?: typeof fetch;
  readonly timeoutMs?: number;
}

const LOOPBACK = new Set(['127.0.0.1', '[::1]', 'localhost']);

/** True when the URL points at this machine. */
export function isLoopback(url: string): boolean {
  try {
    const u = new URL(url);
    return (u.protocol === 'http:' || u.protocol === 'https:') && LOOPBACK.has(u.hostname);
  } catch {
    return false;
  }
}

export class UCompute {
  readonly #base: string;
  readonly #opts: UComputeOptions;
  readonly #fetch: typeof fetch;
  readonly #counts = new Map<string, number>();

  constructor(opts: UComputeOptions) {
    if (!isLoopback(opts.url)) throw new Error('UCompute must be on this host (127.0.0.1, ::1 or localhost).');
    this.#base = opts.url.replace(/\/+$/, '');
    this.#opts = opts;
    this.#fetch = opts.fetch ?? fetch;
  }

  #count(metric: string, op: Op): void {
    const key = `${metric} ${op}`;
    this.#counts.set(key, (this.#counts.get(key) ?? 0) + 1);
  }

  /** POST to UCompute within the budget. null on timeout, error or a non-2xx answer (all counted as fallbacks). */
  async #post(op: Op, path: string, payload: unknown): Promise<unknown> {
    this.#count('calls', op);
    try {
      const res = await this.#fetch(`${this.#base}${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...(this.#opts.apiKey ? { authorization: `Bearer ${this.#opts.apiKey}` } : {}) },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(this.#opts.timeoutMs ?? UCOMPUTE_TIMEOUT_MS),
      });
      if (!res.ok) throw new Error(`status ${res.status}`);
      return await res.json();
    } catch (err) {
      if (err instanceof Error && err.name === 'TimeoutError') this.#count('timeouts', op);
      this.#count('fallbacks', op);
      return null;
    }
  }

  async #chat(op: Op, system: string, user: string, maxTokens: number): Promise<string | null> {
    const model = this.#opts.chatModel;
    if (!model) return null;
    const out = (await this.#post(op, '/v1/chat/completions', {
      model, target: 'local', temperature: 0, max_tokens: maxTokens,
      messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
    })) as { choices?: Array<{ message?: { content?: unknown } }> } | null;
    const text = out?.choices?.[0]?.message?.content;
    if (out && typeof text !== 'string') this.#count('fallbacks', op);
    return typeof text === 'string' ? text : null;
  }

  /**
   * A second opinion on a name the rules already passed. Anything but a clear answer is "allow":
   * the rules decide alone. UCompute can add a flag for staff, or refuse with a fixed plain reason;
   * it never changes the name.
   */
  async screen(kind: ScreenKind, text: string): Promise<Screen> {
    const answer = await this.#chat('screen', SCREEN_PROMPT, `${kind}: ${text}`, 24);
    if (answer === null) return { verdict: 'allow' };
    const parsed = parseScreen(answer);
    if (!parsed) this.#count('fallbacks', 'screen');
    else this.#count(`verdict_${parsed.verdict}`, 'screen');
    return parsed ?? { verdict: 'allow' };
  }

  /** A draft blurb for staff to edit. Never saved or shown by itself. */
  async blurb(facts: string): Promise<string | null> {
    const text = await this.#chat('blurb', 'Write one upbeat sentence, under 140 characters, describing this cosmetic item for a college games shop. Plain text, no emoji, no prices, no claims about scarcity.', facts, 60);
    const clean = text?.replace(/\s+/g, ' ').trim().slice(0, 140);
    return clean ? clean : null;
  }

  /** Embeddings for these texts, with the model that made them, or null when UCompute could not answer. */
  async embed(texts: readonly string[]): Promise<{ model: string; vectors: number[][] } | null> {
    const model = this.#opts.embedModel;
    if (!model || texts.length === 0) return null;
    // No `target`: UCompute runs embeddings on this device only.
    const out = (await this.#post('embed', '/v1/embeddings', { model, input: texts })) as { data?: unknown } | null;
    const vectors = readVectors(out?.data, texts.length);
    if (!vectors) {
      if (out) this.#count('fallbacks', 'embed');
      return null;
    }
    return { model, vectors };
  }

  /** Prometheus text for the counters. */
  metrics(): string {
    const lines = ['# HELP ucompute_events_total UCompute sidecar calls, timeouts, fallbacks and screen verdicts, by job.', '# TYPE ucompute_events_total counter'];
    for (const [key, n] of this.#counts) {
      const [event, op] = key.split(' ');
      lines.push(`ucompute_events_total{event="${event}",op="${op}"} ${n}`);
    }
    return lines.join('\n');
  }
}

/**
 * One non-empty, finite, same-length vector per input, each row an object with its own whole index
 * in range and no index twice. Anything else is not an answer, so the caller falls back.
 */
export function readVectors(data: unknown, count: number): number[][] | null {
  if (!Array.isArray(data) || data.length !== count) return null;
  const vectors: Array<number[] | undefined> = new Array<number[] | undefined>(count).fill(undefined);
  for (const row of data as unknown[]) {
    if (typeof row !== 'object' || row === null) return null;
    const { index, embedding } = row as { index?: unknown; embedding?: unknown };
    if (typeof index !== 'number' || !Number.isInteger(index) || index < 0 || index >= count || vectors[index]) return null;
    if (!Array.isArray(embedding) || embedding.length === 0 || !embedding.every((x) => typeof x === 'number' && Number.isFinite(x))) return null;
    vectors[index] = embedding as number[];
  }
  const dims = vectors[0]?.length;
  return vectors.every((v) => v !== undefined && v.length === dims) ? (vectors as number[][]) : null;
}

/** Read the model's JSON. Unknown verdicts or categories are not an answer. */
export function parseScreen(answer: string): Screen | null {
  const match = /\{[^{}]*\}/.exec(answer);
  if (!match) return null;
  let raw: { verdict?: unknown; category?: unknown };
  try {
    raw = JSON.parse(match[0]) as typeof raw;
  } catch {
    return null;
  }
  if (raw.verdict === 'allow') return { verdict: 'allow' };
  const category = CATEGORIES.find((c) => c === raw.category) ?? 'other';
  if (raw.verdict === 'flag') return { verdict: 'flag', category };
  if (raw.verdict === 'refuse') return { verdict: 'refuse', category, reason: REFUSALS[category] };
  return null;
}

/** The client from the environment, or none (and why). Unset `UCOMPUTE_URL` means off. */
export function ucomputeFromEnv(env: Record<string, string | undefined>): { ucompute?: UCompute; note: string } {
  const url = env['UCOMPUTE_URL']?.trim();
  if (!url) return { note: 'UCompute is off: UCOMPUTE_URL is not set.' };
  if (!isLoopback(url)) return { note: 'UCompute is off: UCOMPUTE_URL must be http://127.0.0.1, http://[::1] or http://localhost.' };
  const chatModel = env['UCOMPUTE_CHAT_MODEL']?.trim();
  const embedModel = env['UCOMPUTE_EMBED_MODEL']?.trim();
  const apiKey = env['UCOMPUTE_API_KEY']?.trim();
  return {
    ucompute: new UCompute({ url, ...(chatModel ? { chatModel } : {}), ...(embedModel ? { embedModel } : {}), ...(apiKey ? { apiKey } : {}) }),
    note: `UCompute is on (${[chatModel ? 'screening and blurbs' : '', embedModel ? 'embeddings' : ''].filter(Boolean).join(', ') || 'no models set'}).`,
  };
}

/** Cosine similarity. 0 when either vector is all zeros or the lengths differ. */
export function cosine(a: readonly number[], b: readonly number[]): number {
  if (a.length !== b.length) return 0;
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i]! * b[i]!;
    na += a[i]! * a[i]!;
    nb += b[i]! * b[i]!;
  }
  return na === 0 || nb === 0 ? 0 : dot / Math.sqrt(na * nb);
}

/**
 * The `k` stored vectors closest to `query`, best first.
 * ponytail: a full scan in code. Fine for the catalog (hundreds of rows); move to pgvector when a
 * table reaches tens of thousands and the host's Postgres has the extension.
 */
export function nearest<T extends { readonly vector: readonly number[] }>(query: readonly number[], rows: readonly T[], k: number): Array<T & { score: number }> {
  return rows
    .map((row) => ({ ...row, score: cosine(query, row.vector) }))
    .sort((x, y) => y.score - x.score)
    .slice(0, k);
}
