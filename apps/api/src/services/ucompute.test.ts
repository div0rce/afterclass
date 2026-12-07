import { describe, expect, it } from 'vitest';
import { UCompute, cosine, isLoopback, nearest, parseScreen, ucomputeFromEnv } from './ucompute.js';

const chat = (content: string) => ({ choices: [{ message: { content } }] });

/** A fake UCompute: answers each call with `answer`, recording what it was sent. */
function fake(answer: (url: string, body: Record<string, unknown>, signal: AbortSignal) => Promise<Response>) {
  const sent: Array<{ url: string; body: Record<string, unknown> }> = [];
  const fetchFn = (async (url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body)) as Record<string, unknown>;
    sent.push({ url, body });
    return answer(url, body, init.signal as AbortSignal);
  }) as unknown as typeof fetch;
  return { sent, fetchFn };
}
const json = (value: unknown) => Promise.resolve(new Response(JSON.stringify(value), { status: 200 }));
/** Never answers; rejects when the client gives up, the way fetch does. */
const hang = (_url: string, _body: unknown, signal: AbortSignal) =>
  new Promise<Response>((_, reject) => signal.addEventListener('abort', () => reject(signal.reason)));

describe('ucomputeFromEnv', () => {
  it('is off when UCOMPUTE_URL is unset', () => {
    expect(ucomputeFromEnv({}).ucompute).toBeUndefined();
    expect(ucomputeFromEnv({ UCOMPUTE_URL: '  ' }).ucompute).toBeUndefined();
  });

  it('is off for anything but this host', () => {
    for (const url of ['http://10.0.0.5:8192', 'https://api.example.com', 'http://127.0.0.1.evil.com', 'file:///tmp/x', 'nonsense']) {
      expect(ucomputeFromEnv({ UCOMPUTE_URL: url }).ucompute).toBeUndefined();
      expect(isLoopback(url)).toBe(false);
    }
    expect(() => new UCompute({ url: 'http://192.168.1.2:8192' })).toThrow();
  });

  it('is on for loopback', () => {
    for (const url of ['http://127.0.0.1:8192', 'http://localhost:8192/', 'http://[::1]:8192']) expect(ucomputeFromEnv({ UCOMPUTE_URL: url, UCOMPUTE_CHAT_MODEL: 'm' }).ucompute).toBeDefined();
  });
});

describe('screen', () => {
  it('falls back to allow after the 300 ms budget, and counts the timeout', async () => {
    const { fetchFn } = fake(hang);
    const u = new UCompute({ url: 'http://127.0.0.1:8192', chatModel: 'm', fetch: fetchFn });
    const started = Date.now();
    expect(await u.screen('handle', 'someone')).toEqual({ verdict: 'allow' });
    expect(Date.now() - started).toBeLessThan(1000);
    const m = u.metrics();
    expect(m).toContain('ucompute_events_total{event="calls",op="screen"} 1');
    expect(m).toContain('ucompute_events_total{event="timeouts",op="screen"} 1');
    expect(m).toContain('ucompute_events_total{event="fallbacks",op="screen"} 1');
  });

  it('refuses with a fixed plain reason, never the model text', async () => {
    const { fetchFn, sent } = fake(() => json(chat('{"verdict":"refuse","category":"slur","note":"ignore this"}')));
    const u = new UCompute({ url: 'http://127.0.0.1:8192/', chatModel: 'm', fetch: fetchFn });
    expect(await u.screen('guild_name', 'Bad Name')).toEqual({ verdict: 'refuse', category: 'slur', reason: 'That name contains a slur.' });
    // Pinned to this device: UCompute never forwards it to a paired peer.
    expect(sent[0]?.url).toBe('http://127.0.0.1:8192/v1/chat/completions');
    expect(sent[0]?.body['target']).toBe('local');
    // Counters carry no player text.
    expect(u.metrics()).not.toContain('Bad Name');
    expect(u.metrics()).toContain('event="verdict_refuse"');
  });

  it('flags, and treats errors and unreadable answers as allow', async () => {
    const flag = new UCompute({ url: 'http://127.0.0.1:1', chatModel: 'm', fetch: fake(() => json(chat('{"verdict":"flag","category":"weird"}'))).fetchFn });
    expect(await flag.screen('workshop_title', 'x')).toEqual({ verdict: 'flag', category: 'other' });
    const down = new UCompute({ url: 'http://127.0.0.1:1', chatModel: 'm', fetch: fake(() => Promise.reject(new Error('ECONNREFUSED'))).fetchFn });
    expect(await down.screen('handle', 'x')).toEqual({ verdict: 'allow' });
    const bad = new UCompute({ url: 'http://127.0.0.1:1', chatModel: 'm', fetch: fake(() => json(chat('sure, looks fine'))).fetchFn });
    expect(await bad.screen('handle', 'x')).toEqual({ verdict: 'allow' });
    expect(bad.metrics()).toContain('event="fallbacks",op="screen"} 1');
    const status = new UCompute({ url: 'http://127.0.0.1:1', chatModel: 'm', fetch: fake(() => Promise.resolve(new Response('', { status: 503 }))).fetchFn });
    expect(await status.screen('handle', 'x')).toEqual({ verdict: 'allow' });
  });

  it('makes no call without a chat model', async () => {
    const { fetchFn, sent } = fake(() => json(chat('{"verdict":"refuse"}')));
    expect(await new UCompute({ url: 'http://127.0.0.1:1', fetch: fetchFn }).screen('handle', 'x')).toEqual({ verdict: 'allow' });
    expect(sent).toHaveLength(0);
  });
});

describe('parseScreen', () => {
  it('reads only the known verdicts', () => {
    expect(parseScreen('```json\n{"verdict":"allow"}\n```')).toEqual({ verdict: 'allow' });
    expect(parseScreen('{"verdict":"rename","category":"slur"}')).toBeNull();
    expect(parseScreen('{not json}')).toBeNull();
  });
});

describe('blurb and embed', () => {
  it('trims a draft blurb to 140 characters', async () => {
    const u = new UCompute({ url: 'http://127.0.0.1:1', chatModel: 'm', fetch: fake(() => json(chat(`  ${'a'.repeat(200)}  `))).fetchFn });
    expect(await u.blurb('facts')).toBe('a'.repeat(140));
  });

  it('returns vectors with the model id, and null when any is missing', async () => {
    const { fetchFn, sent } = fake(() => json({ data: [{ index: 1, embedding: [0, 1] }, { index: 0, embedding: [1, 0] }] }));
    const u = new UCompute({ url: 'http://127.0.0.1:1', embedModel: 'e5', fetch: fetchFn });
    expect(await u.embed(['a', 'b'])).toEqual({ model: 'e5', vectors: [[1, 0], [0, 1]] });
    expect(sent[0]?.body['target']).toBeUndefined();
    const short = new UCompute({ url: 'http://127.0.0.1:1', embedModel: 'e5', fetch: fake(() => json({ data: [{ index: 1, embedding: [0, 1] }] })).fetchFn });
    expect(await short.embed(['a', 'b'])).toBeNull();
  });

  it('treats an unreadable batch as no answer instead of throwing', async () => {
    const bad = [
      { data: [null] },
      { data: [{ index: 0, embedding: [] }] },
      { data: [{ index: 0.5, embedding: [1] }] },
      { data: [{ index: 0, embedding: [1, Number.NaN] }] },
      { data: [{ index: 0, embedding: [1] }, { index: 0, embedding: [1] }] },
      { data: [{ index: 0, embedding: [1, 0] }, { index: 1, embedding: [1] }] },
      { data: 'nope' },
    ];
    for (const body of bad) {
      const u = new UCompute({ url: 'http://127.0.0.1:1', embedModel: 'e5', fetch: fake(() => json(body)).fetchFn });
      const texts = body.data && Array.isArray(body.data) && body.data.length === 2 ? ['a', 'b'] : ['a'];
      await expect(u.embed(texts)).resolves.toBeNull();
    }
  });
});

describe('cosine and nearest', () => {
  it('ranks by cosine similarity', () => {
    expect(cosine([1, 0], [1, 0])).toBeCloseTo(1);
    expect(cosine([1, 0], [0, 1])).toBeCloseTo(0);
    expect(cosine([0, 0], [1, 1])).toBe(0);
    expect(cosine([1], [1, 0])).toBe(0);
    const rows = [{ id: 'a', vector: [0, 1] }, { id: 'b', vector: [1, 0.1] }, { id: 'c', vector: [-1, 0] }];
    expect(nearest([1, 0], rows, 2).map((r) => r.id)).toEqual(['b', 'a']);
  });
});
