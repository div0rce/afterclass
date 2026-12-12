// apps/ops-mcp — the MCP protocol surface, argument checks, the register parser and the health probe,
// with no database (the database side is ops.integration.test.ts).
import { readFileSync } from 'node:fs';
import { PassThrough } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { parseExperiments } from './experiments.js';
import { PROTOCOL_VERSIONS, handle, serve } from './server.js';
import { TOOLS, type ToolDeps } from './tools.js';

const NOW = new Date('2026-12-06T12:00:00Z');
const asked: unknown[][] = [];
const deps: ToolDeps = {
  growth: {
    signups: async (...a) => (asked.push(['signups', ...a]), []),
    counters: async () => [],
    daily: async () => {
      throw new Error('connect ECONNREFUSED postgresql://ops:hunter2@db/quad');
    },
    campuses: async () => [],
  },
  fetch: async (url) =>
    String(url).endsWith('/readyz')
      ? new Response(JSON.stringify({ ready: true, checks: { database: { status: 'ok' } } }), { status: 200 })
      : new Response('<html>', { status: 503 }),
  now: () => NOW,
  experimentsPath: fileURLToPath(new URL('../../../docs/EXPERIMENTS.md', import.meta.url)),
  readyzUrl: 'https://api.test/readyz',
  statusUrl: 'https://status.test/json',
};

const rpc = (method: string, params?: object) => handle(JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }), TOOLS, deps);
const callTool = async (name: string, args: object = {}) =>
  ((await rpc('tools/call', { name, arguments: args })) as { result: { content: Array<{ text: string }>; isError: boolean } }).result;

describe('the MCP handshake and listing', () => {
  it('answers initialize with the asked version when it knows it, else its newest', async () => {
    expect(await rpc('initialize', { protocolVersion: '2025-06-18' })).toMatchObject({ id: 1, result: { protocolVersion: '2025-06-18', capabilities: { tools: {} } } });
    expect(await rpc('initialize', { protocolVersion: '1999-01-01' })).toMatchObject({ result: { protocolVersion: PROTOCOL_VERSIONS[0] } });
  });

  it('lists every tool as read-only, and ignores notifications', async () => {
    const res = (await rpc('tools/list')) as { result: { tools: Array<{ name: string; annotations: { readOnlyHint: boolean } }> } };
    expect(res.result.tools.map((t) => t.name)).toEqual(['campuses', 'growth_funnel', 'growth_sources', 'invite_performance', 'daily_counters', 'experiments', 'live_health']);
    expect(res.result.tools.every((t) => t.annotations.readOnlyHint)).toBe(true);
    expect(await handle('{"jsonrpc":"2.0","method":"notifications/initialized"}', TOOLS, deps)).toBeNull();
  });

  it('returns JSON-RPC errors for bad input', async () => {
    expect(await handle('{not json', TOOLS, deps)).toMatchObject({ error: { code: -32700 } });
    expect(await handle('5', TOOLS, deps)).toMatchObject({ error: { code: -32600 } });
    expect(await handle('null', TOOLS, deps)).toMatchObject({ error: { code: -32600 } });
    expect(await rpc('resources/list')).toMatchObject({ error: { code: -32601 } });
    expect(await rpc('tools/call', { name: 'drop_tables' })).toMatchObject({ error: { code: -32602 } });
    for (const params of ['null', '[]', '"x"']) {
      for (const method of ['initialize', 'tools/call']) {
        const raw = `{"jsonrpc":"2.0","id":7,"method":"${method}","params":${params}}`;
        expect(await handle(raw, TOOLS, deps)).toMatchObject({ id: 7, error: { code: -32602 } });
      }
    }
  });

  it('serves newline-delimited messages over a stream, writing only responses', async () => {
    const input = new PassThrough();
    const output = new PassThrough();
    const done = serve(input, output, TOOLS, deps, () => {});
    input.end(`${JSON.stringify({ jsonrpc: '2.0', id: 7, method: 'ping' })}\n${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })}\n`);
    await done;
    expect(output.read().toString()).toBe('{"jsonrpc":"2.0","id":7,"result":{}}\n');
  });
});

describe('tool arguments', () => {
  it('refuses a window or campus outside the rules before any query', async () => {
    asked.length = 0;
    expect(await callTool('growth_funnel', { weeks: 0 })).toMatchObject({ isError: true, content: [{ text: 'weeks must be a whole number from 1 to 52' }] });
    expect(await callTool('growth_funnel', { campus: "x' OR 1=1 --" })).toMatchObject({ isError: true });
    expect(asked).toEqual([]);
    await callTool('growth_funnel', {});
    expect(asked).toEqual([['signups', '2026-09-14', null]]); // 12 weeks from a Monday by default
  });

  it('hides a database error from the client and logs it instead', async () => {
    const logged: string[] = [];
    const res = (await handle(JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'daily_counters' } }), TOOLS, deps, (m) => logged.push(m))) as {
      result: { content: Array<{ text: string }>; isError: boolean };
    };
    expect(res.result).toEqual({ content: [{ type: 'text', text: 'daily_counters failed; the server log has the detail' }], isError: true });
    expect(logged[0]).toContain('ECONNREFUSED');
  });
});

describe('live_health', () => {
  it('reports each check with its status and JSON body', async () => {
    const out = JSON.parse((await callTool('live_health')).content[0]!.text);
    expect(out.readyz).toMatchObject({ url: 'https://api.test/readyz', status: 200, ok: true, body: { ready: true } });
    expect(out.status).toMatchObject({ status: 503, ok: false, body: null });
  });
});

describe('the experiment register', () => {
  it('reads every row of docs/EXPERIMENTS.md', async () => {
    const all = JSON.parse((await callTool('experiments')).content[0]!.text) as Array<{ id: string; grade: string; status: string }>;
    const md = readFileSync(new URL('../../../docs/EXPERIMENTS.md', import.meta.url), 'utf8');
    const ids = [...md.matchAll(/^\| ([A-Z]-\d+) \|/gm)].map((m) => m[1]);
    expect(ids.length).toBeGreaterThanOrEqual(5);
    expect(all.map((e) => e.id)).toEqual(ids);
    expect(all[0]).toMatchObject({ grade: 'E2' });
  });

  it('refuses a table whose columns changed rather than guess', () => {
    expect(() => parseExperiments('## Register\n\n| id | Hypothesis |\n|---|---|\n| G-01 | x |\n')).toThrow(/columns changed/);
    expect(parseExperiments('## Register\n\n| id | Hypothesis | Metric, threshold | Method | Read | Status | Grade |\n|---|---|---|---|---|---|---|\n| G-09 | h | m | me | r | s | E0 |\n')).toEqual([
      { id: 'G-09', hypothesis: 'h', metric: 'm', method: 'me', read: 'r', status: 's', grade: 'E0' },
    ]);
  });
});
