import { describe, expect, it, vi } from 'vitest';
import { UCOMPUTE_TIMEOUT_MS, UCompute, isLoopback, parseScreen, ucomputeFromEnv } from './ucompute.js';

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
    expect(() => new UCompute({ url: 'http://192.168.1.2:8192', chatModel: 'm' })).toThrow();
  });

  it('is on for loopback', () => {
    for (const url of ['http://127.0.0.1:8192', 'http://localhost:8192/', 'http://[::1]:8192']) expect(ucomputeFromEnv({ UCOMPUTE_URL: url, UCOMPUTE_CHAT_MODEL: 'm' }).ucompute).toBeDefined();
  });

  it('is off without a chat model, so nothing is enrolled that nobody screens', () => {
    const off = ucomputeFromEnv({ UCOMPUTE_URL: 'http://127.0.0.1:8192', UCOMPUTE_CHAT_MODEL: ' ' });
    expect(off.ucompute).toBeUndefined();
    expect(off.note).toContain('UCOMPUTE_CHAT_MODEL');
  });
});

describe('screen', () => {
  it('falls back to allow after the 300 ms budget, and counts the timeout', async () => {
    // The budget is M17's stated figure: pinned here as a number, not read back from the constant.
    expect(UCOMPUTE_TIMEOUT_MS).toBe(300);
    const timeout = vi.spyOn(AbortSignal, 'timeout');
    const { fetchFn } = fake(hang);
    const u = new UCompute({ url: 'http://127.0.0.1:8192', chatModel: 'm', fetch: fetchFn });
    const started = performance.now();
    expect(await u.screen('handle', 'someone')).toEqual({ verdict: 'allow', fallback: true });
    const waited = performance.now() - started;
    expect(timeout).toHaveBeenCalledWith(300);
    timeout.mockRestore();
    // It waited for the budget, not less, and gave up then, not on the sidecar.
    expect(waited).toBeGreaterThanOrEqual(295);
    expect(waited).toBeLessThan(1000);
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
    const ok = new UCompute({ url: 'http://127.0.0.1:1', chatModel: 'm', fetch: fake(() => json(chat('{"verdict":"allow"}'))).fetchFn });
    expect(await ok.screen('handle', 'x')).toEqual({ verdict: 'allow' }); // an answer, not a fallback
    const down = new UCompute({ url: 'http://127.0.0.1:1', chatModel: 'm', fetch: fake(() => Promise.reject(new Error('ECONNREFUSED'))).fetchFn });
    expect(await down.screen('handle', 'x')).toEqual({ verdict: 'allow', fallback: true });
    const bad = new UCompute({ url: 'http://127.0.0.1:1', chatModel: 'm', fetch: fake(() => json(chat('sure, looks fine'))).fetchFn });
    expect(await bad.screen('handle', 'x')).toEqual({ verdict: 'allow', fallback: true });
    expect(bad.metrics()).toContain('event="fallbacks",op="screen"} 1');
    const status = new UCompute({ url: 'http://127.0.0.1:1', chatModel: 'm', fetch: fake(() => Promise.resolve(new Response('', { status: 503 }))).fetchFn });
    expect(await status.screen('handle', 'x')).toEqual({ verdict: 'allow', fallback: true });
  });
});

describe('parseScreen', () => {
  it('reads only the known verdicts', () => {
    expect(parseScreen('```json\n{"verdict":"allow"}\n```')).toEqual({ verdict: 'allow' });
    expect(parseScreen('{"verdict":"rename","category":"slur"}')).toBeNull();
    expect(parseScreen('{not json}')).toBeNull();
  });
});

describe('blurb', () => {
  it('trims a draft blurb to 140 characters', async () => {
    const u = new UCompute({ url: 'http://127.0.0.1:1', chatModel: 'm', fetch: fake(() => json(chat(`  ${'a'.repeat(200)}  `))).fetchFn });
    expect(await u.blurb('facts')).toBe('a'.repeat(140));
  });
});
