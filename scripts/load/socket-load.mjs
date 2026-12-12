#!/usr/bin/env node
// Socket load harness (docs/PERFORMANCE.md "Socket load runs", docs/TESTING.md "Synthetic accounts").
// Signs in N load-test accounts on one game host, opens one live-updates socket for each, places
// pixels at a fixed total rate from those accounts, and reports:
//   - connect success (sockets that reached CanvasSubscribed out of N)
//   - placement acknowledgement latency p50/p95/p99 (the POST's own answer, accepted placements)
//   - placement-to-delta latency p50/p95/p99 (each socket's PixelPlaced against the POST it answers)
//   - server errors (5xx, network failures, socket Error frames, unexpected closes) and refusals (4xx)
//   - server memory before and after, when the target serves /metrics
//
// It refuses every host that is not local (localhost, *.localhost, 127.0.0.1, ::1) or under a
// `staging` label, so it can never be pointed at afterclass.lol. The API refuses load-test sign-in
// on production hosts too. Do not run it against production.
//
//   LOAD_SYNTHETIC_SECRET=... node scripts/load/socket-load.mjs --target https://quad.staging.afterclass.lol \
//     --clients 200 --rate 20 --duration 60
//
// --metrics <url> reads server memory from somewhere other than <target>/metrics (the public edge
// does not serve /metrics; use the API's own port over a tunnel).
// --local sends every connection to 127.0.0.1 whatever the host name says (the Host header and the
// cookie domain still follow --target). --dry-run checks the target and prints the plan, nothing more.
import { createRequire } from 'node:module';
import http from 'node:http';
import https from 'node:https';
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';

const WebSocket = createRequire(new URL('../../apps/api/package.json', import.meta.url))('ws');

/** Why a target is refused, or null when the harness may run against it. */
export function refuseTarget(raw) {
  let url;
  try {
    url = new URL(raw);
  } catch {
    return `not a URL: ${raw}`;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return `not http(s): ${raw}`;
  const host = url.hostname.toLowerCase().replace(/\.$/, '');
  if (host === 'localhost' || host.endsWith('.localhost') || host === '127.0.0.1' || host === '[::1]') return null;
  if (host.split('.').includes('staging')) return null;
  return `${host} is neither local nor a staging host; load runs never touch production`;
}

/** The value at quantile q of sorted numbers (nearest rank), or null for none. */
export function quantile(sorted, q) {
  if (sorted.length === 0) return null;
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(sorted.length * q) - 1))];
}

function client(local) {
  // ponytail: --local resolves every name to IPv4 loopback; a real target uses the system resolver.
  const lookup = local ? (_host, opts, cb) => (opts?.all ? cb(null, [{ address: '127.0.0.1', family: 4 }]) : cb(null, '127.0.0.1', 4)) : undefined;

  function request(method, url, { headers = {}, body } = {}) {
    const u = new URL(url);
    const payload = body === undefined ? undefined : JSON.stringify(body);
    return new Promise((resolve) => {
      const req = (u.protocol === 'https:' ? https : http).request(
        u,
        { method, lookup, timeout: 15_000, headers: { ...headers, ...(payload ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(payload) } : {}) } },
        (res) => {
          let text = '';
          res.setEncoding('utf8');
          res.on('data', (chunk) => (text += chunk));
          res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, text }));
        },
      );
      req.on('timeout', () => req.destroy(new Error('timeout')));
      req.on('error', (error) => resolve({ status: 0, headers: {}, text: String(error.message) }));
      if (payload) req.write(payload);
      req.end();
    });
  }

  const socket = (url, headers) => new WebSocket(url, { headers, lookup, handshakeTimeout: 15_000 });
  return { request, socket };
}

const json = (text) => {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
};

async function memory(request, url) {
  const res = await request('GET', url);
  const m = res.status === 200 ? /^process_resident_memory_bytes (\d+)$/m.exec(res.text) : null;
  return m ? Number(m[1]) : null;
}

/** Run `fn` over `items` with at most `limit` in flight. */
async function pool(items, limit, fn) {
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) await fn(items[next++]);
  }));
}

/**
 * One load run. `target` is a game host's origin. Returns the report; throws only when the target
 * is refused or has no canvas. `log` receives progress lines.
 */
export async function runLoad({ target, clients = 10, rate = 5, durationSec = 10, secret, prefix = 'load', local = false, metricsUrl, log = () => {} }) {
  const refusal = refuseTarget(target);
  if (refusal) throw new Error(`Refusing to run: ${refusal}.`);
  if (!secret) throw new Error('LOAD_SYNTHETIC_SECRET is required (the target\'s SYNTHETIC_SIGNIN_SECRET).');
  const base = new URL(target).origin;
  const { request, socket } = client(local);

  const canvas = json((await request('GET', `${base}/api/v1/canvas/current`)).text);
  if (!canvas?.id) throw new Error(`No current canvas at ${base}.`);
  const metrics = metricsUrl ?? `${base}/metrics`;
  const memoryBefore = await memory(request, metrics);

  const errors = { signIn: 0, http5xx: 0, network: 0, socketError: 0, socketClosed: 0 };
  const refused = {};

  // Sign in: one load-test account per socket.
  const cookies = new Array(clients).fill(null);
  await pool([...cookies.keys()], 20, async (i) => {
    const res = await request('POST', `${base}/api/v1/auth/synthetic`, { headers: { 'x-synthetic-secret': secret }, body: { name: `${prefix}-${i}` } });
    const set = [res.headers['set-cookie'] ?? []].flat().find((c) => c.startsWith('ac_session='));
    if (res.status === 200 && set) cookies[i] = set.split(';')[0];
    else errors.signIn++;
  });
  log(`signed in ${cookies.filter(Boolean).length}/${clients}`);

  // Connect and subscribe. Every PixelPlaced a socket sees is stamped with its arrival time by seq.
  const arrivals = new Map(); // seq -> arrival times (ms, performance.now())
  const sockets = [];
  let subscribed = 0;
  let closing = false;
  const wsUrl = `${base.replace(/^http/, 'ws')}/api/v1/canvas/current/ws`;
  await pool([...cookies.keys()].filter((i) => cookies[i]), 50, (i) => new Promise((resolve) => {
    const ws = socket(wsUrl, { cookie: cookies[i], origin: base });
    let done = false;
    let live = false;
    const finish = (ok) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      if (ok) {
        live = true;
        subscribed++;
        sockets.push({ i, ws, readyAt: 0 });
      } else {
        // Not kept, so the final cleanup would never close it: a stalled subscribe must not leave a
        // live socket (and the server's pings) holding the run open.
        if (typeof ws.terminate === 'function') ws.terminate();
        else ws.close();
      }
      resolve();
    };
    const timer = setTimeout(() => finish(false), 15_000);
    ws.on('open', () => ws.send(JSON.stringify({ type: 'SubscribeCanvas', canvasId: canvas.id })));
    ws.on('message', (raw) => {
      const msg = json(String(raw));
      if (msg?.type === 'CanvasSubscribed') {
        finish(true);
      } else if (msg?.type === 'PixelPlaced') {
        const at = performance.now();
        const list = arrivals.get(msg.seq);
        if (list) list.push(at);
        else arrivals.set(msg.seq, [at]);
      } else if (msg?.type === 'Error') errors.socketError++;
    });
    ws.on('error', () => finish(false));
    ws.on('close', () => {
      if (live && !closing) errors.socketClosed++;
      finish(false);
    });
  }));
  log(`subscribed ${subscribed}/${clients}`);

  // Place at `rate` per second in total, each time from a socket whose cooldown has run out.
  const sent = new Map(); // seq -> send time
  const acks = []; // accepted POSTs: response time minus send time (B06e)
  let placements = 0;
  let accepted = 0;
  const inFlight = [];
  const end = performance.now() + durationSec * 1000;
  const gap = 1000 / Math.max(rate, 0.001);
  let n = 0;
  for (let due = performance.now(); due < end && sockets.length > 0; due += gap) {
    const wait = due - performance.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    const now = performance.now();
    const ready = sockets.filter((s) => s.readyAt <= now);
    if (ready.length === 0) continue;
    const s = ready[n++ % ready.length];
    s.readyAt = Number.POSITIVE_INFINITY; // one placement in flight per account
    placements++;
    const t0 = performance.now();
    inFlight.push(
      request('POST', `${base}/api/v1/canvas/current/pixels`, {
        headers: { cookie: cookies[s.i], origin: base, 'idempotency-key': `${prefix}-${s.i}-${n}-${Date.now()}` },
        body: { at: { x: Math.floor(Math.random() * canvas.width), y: Math.floor(Math.random() * canvas.height) }, color: Math.floor(Math.random() * 8) },
      }).then((res) => {
        const body = json(res.text);
        if (res.status === 201 && typeof body?.seq === 'number') {
          accepted++;
          acks.push(performance.now() - t0);
          sent.set(body.seq, t0);
          s.readyAt = performance.now() + (body.cooldownMs ?? 0);
        } else {
          if (res.status === 0) errors.network++;
          else if (res.status >= 500) errors.http5xx++;
          else refused[res.status] = (refused[res.status] ?? 0) + 1;
          // Refused (cooldown, battery, rate limit): rest this account a few seconds.
          s.readyAt = performance.now() + 5_000;
        }
      }),
    );
  }
  await Promise.all(inFlight);
  await new Promise((r) => setTimeout(r, 1_000)); // let the last deltas arrive

  const latencies = [];
  let missing = 0;
  for (const [seq, t0] of sent) {
    const got = arrivals.get(seq) ?? [];
    missing += subscribed - got.length;
    for (const at of got) latencies.push(at - t0);
  }
  latencies.sort((a, b) => a - b);
  acks.sort((a, b) => a - b);
  closing = true;
  for (const s of sockets) s.ws.close();
  const memoryAfter = await memory(request, metrics);

  const ms = (v) => (v === null ? null : Number(v.toFixed(1)));
  return {
    target: base,
    clients,
    rate,
    durationSec,
    connect: { subscribed, successRate: clients ? Number((subscribed / clients).toFixed(4)) : 0 },
    placements: { sent: placements, accepted, refused },
    acks: { samples: acks.length, p50ms: ms(quantile(acks, 0.5)), p95ms: ms(quantile(acks, 0.95)), p99ms: ms(quantile(acks, 0.99)) },
    deltas: { samples: latencies.length, missing, p50ms: ms(quantile(latencies, 0.5)), p95ms: ms(quantile(latencies, 0.95)), p99ms: ms(quantile(latencies, 0.99)) },
    errors,
    serverErrors: errors.http5xx + errors.network + errors.socketError + errors.socketClosed,
    memory: { rssBefore: memoryBefore, rssAfter: memoryAfter },
  };
}

async function main() {
  const { values } = parseArgs({
    options: {
      target: { type: 'string' },
      clients: { type: 'string', default: '10' },
      rate: { type: 'string', default: '5' },
      duration: { type: 'string', default: '10' },
      prefix: { type: 'string', default: 'load' },
      metrics: { type: 'string' },
      local: { type: 'boolean', default: false },
      'dry-run': { type: 'boolean', default: false },
      'min-connect': { type: 'string', default: '0.99' },
      'max-p99': { type: 'string' },
    },
  });
  const target = values.target ?? '';
  const refusal = refuseTarget(target);
  if (refusal) {
    console.error(`Refusing to run: ${refusal}.`);
    process.exit(2);
  }
  const plan = { target, clients: Number(values.clients), rate: Number(values.rate), durationSec: Number(values.duration), prefix: values.prefix, local: values.local, ...(values.metrics ? { metricsUrl: values.metrics } : {}) };
  if (values['dry-run']) {
    console.log(JSON.stringify({ dryRun: true, ...plan }, null, 2));
    return;
  }
  const report = await runLoad({ ...plan, secret: process.env.LOAD_SYNTHETIC_SECRET, log: (line) => console.error(line) });
  console.log(JSON.stringify(report, null, 2));
  const failures = [];
  if (report.connect.successRate < Number(values['min-connect'])) failures.push(`connect ${report.connect.successRate} < ${values['min-connect']}`);
  if (report.serverErrors > 0) failures.push(`${report.serverErrors} server errors`);
  if (values['max-p99'] && (report.deltas.p99ms ?? Infinity) > Number(values['max-p99'])) failures.push(`delta p99 ${report.deltas.p99ms}ms > ${values['max-p99']}ms`);
  if (failures.length) {
    console.error(`LOAD RUN FAILED: ${failures.join('; ')}`);
    process.exit(1);
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
}
