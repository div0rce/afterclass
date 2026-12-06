// apps/ops-mcp — the smallest MCP server that works over stdio: newline-delimited JSON-RPC 2.0 with
// initialize, ping, tools/list and tools/call. ponytail: hand-written because no MCP SDK is in the
// lockfile and these four methods are all a read-only tool server needs; take the SDK if we ever need
// resources, prompts or another transport.
import { createInterface } from 'node:readline';
import type { Readable, Writable } from 'node:stream';
import { ArgError, type Tool, type ToolDeps } from './tools.js';

/** Versions we answer with; a client asking for another gets the newest of these. */
export const PROTOCOL_VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'] as const;

interface Request {
  readonly jsonrpc?: unknown;
  readonly id?: string | number | null;
  readonly method?: unknown;
  readonly params?: unknown;
}

const reply = (id: Request['id'], result: unknown) => ({ jsonrpc: '2.0', id, result });
const fail = (id: Request['id'] | null, code: number, message: string) => ({ jsonrpc: '2.0', id, error: { code, message } });
const text = (value: unknown, isError = false) => ({ content: [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value, null, 2) }], isError });

/** One message in, one response out (null for a notification). Never throws. */
export async function handle(raw: string, tools: readonly Tool[], deps: ToolDeps, log: (msg: string) => void = () => {}): Promise<object | null> {
  let msg: Request;
  try {
    msg = JSON.parse(raw) as Request;
  } catch {
    return fail(null, -32700, 'Parse error');
  }
  if (typeof msg !== 'object' || msg === null) return fail(null, -32600, 'Invalid request');
  if (typeof msg.method !== 'string') return 'id' in msg ? fail(msg.id ?? null, -32600, 'Invalid request') : null;
  if (msg.id === undefined) return null; // a notification (notifications/initialized, cancelled): nothing to answer
  const { id, method } = msg;
  // `params` may be left out, but when present it must be an object: `null` or an array would make the reads below throw.
  if (msg.params !== undefined && (typeof msg.params !== 'object' || msg.params === null || Array.isArray(msg.params))) {
    return fail(id, -32602, 'Invalid params');
  }
  const params = (msg.params ?? {}) as Record<string, unknown>;

  switch (method) {
    case 'initialize': {
      const asked = params['protocolVersion'];
      const protocolVersion = PROTOCOL_VERSIONS.find((v) => v === asked) ?? PROTOCOL_VERSIONS[0];
      return reply(id, {
        protocolVersion,
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: 'afterclass-ops', version: '0.1.0' },
        instructions: 'Read-only Afterclass growth and health numbers. Counts and shares only: no person is ever named.',
      });
    }
    case 'ping':
      return reply(id, {});
    case 'tools/list':
      return reply(id, { tools: tools.map(({ name, description, inputSchema }) => ({ name, description, inputSchema, annotations: { readOnlyHint: true, openWorldHint: false } })) });
    case 'tools/call': {
      const tool = tools.find((t) => t.name === params['name']);
      if (!tool) return fail(id, -32602, `Unknown tool: ${String(params['name'])}`);
      const args = params['arguments'];
      try {
        return reply(id, text(await tool.run(args && typeof args === 'object' ? (args as Record<string, unknown>) : {}, deps)));
      } catch (err) {
        if (err instanceof ArgError) return reply(id, text(err.message, true));
        // The detail goes to stderr only: a database error can quote a connection string or a value.
        log(`${tool.name} failed: ${err instanceof Error ? err.message : String(err)}`);
        return reply(id, text(`${tool.name} failed; the server log has the detail`, true));
      }
    }
    default:
      return fail(id, -32601, `Method not found: ${method}`);
  }
}

/** Serve until stdin closes. Only MCP messages go to `out`; logs go to `log` (stderr). */
export function serve(input: Readable, out: Writable, tools: readonly Tool[], deps: ToolDeps, log: (msg: string) => void): Promise<void> {
  const lines = createInterface({ input, crlfDelay: Infinity });
  const pending = new Set<Promise<void>>();
  lines.on('line', (line) => {
    if (!line.trim()) return;
    const p = handle(line, tools, deps, log).then((res) => {
      if (res) out.write(`${JSON.stringify(res)}\n`);
    });
    pending.add(p);
    void p.finally(() => pending.delete(p));
  });
  return new Promise((resolve) => lines.once('close', () => void Promise.all(pending).then(() => resolve())));
}
