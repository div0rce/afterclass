// Where to run the ranking model (ADR-0028): the same ranking, the what-next card's `decide` with
// O-01's bandit (ADR-0021, ADR-0023), timed three ways on one machine.
//   in-process  `decide(ctx)` in the API process, as today.
//   sidecar     the same `decide` behind a loopback HTTP call to another process, as a UCompute-hosted
//               ranker would be reached (UCompute's own model time is not included: this is the floor).
//   batch       a nightly job ranks every player once; the request reads its answer from a Map.
// Run: pnpm turbo run build --filter=@quad/core && node scripts/bench/ranking-placement.mjs
import { spawn } from 'node:child_process';
import { performance } from 'node:perf_hooks';

const core = new URL('../../packages/core/dist/index.js', import.meta.url).href;
const { platform } = await import(core);

const stats = [
  { action: 'sponsor_offer', closed: 120, acted: 9 },
  { action: 'plus_offer', closed: 80, acted: 7 },
  { action: 'store_offer', closed: 60, acted: 3 },
];
const ctxFor = (i) => ({
  quadPlayable: true, playedToday: i % 3 === 0, territoryChanged: i % 5 === 0 ? 4 : 0, sponsor: null, plus: true, store: true,
  offers: { arm: 'bandit', seed: i * 2654435761, stats },
});

const pct = (ms, p) => [...ms].sort((a, b) => a - b)[Math.ceil(ms.length * p) - 1];
const row = (name, ms) => `${name.padEnd(12)} n=${String(ms.length).padStart(6)}  p50 ${pct(ms, 0.5).toFixed(4)} ms  p95 ${pct(ms, 0.95).toFixed(4)} ms  p99 ${pct(ms, 0.99).toFixed(4)} ms`;

// 1. In-process.
for (let i = 0; i < 20_000; i++) platform.decide(ctxFor(i)); // warm
const inproc = [];
for (let i = 0; i < 100_000; i++) {
  const t = performance.now();
  platform.decide(ctxFor(i));
  inproc.push(performance.now() - t);
}

// 2. Loopback HTTP to a separate process running the same ranking.
const SERVER = `
const http = require('node:http');
import(${JSON.stringify(core)}).then(({ platform }) => {
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(platform.decide(JSON.parse(body)))));
  });
  server.listen(0, '127.0.0.1', () => process.stdout.write(server.address().port + '\\n'));
});`;
const child = spawn(process.execPath, ['-e', SERVER], { stdio: ['ignore', 'pipe', 'inherit'] });
const port = await new Promise((resolve) => child.stdout.once('data', (d) => resolve(d.toString().trim())));
const call = (i) => fetch(`http://127.0.0.1:${port}/rank`, { method: 'POST', body: JSON.stringify(ctxFor(i)), signal: AbortSignal.timeout(300) }).then((r) => r.json());
for (let i = 0; i < 500; i++) await call(i).catch(() => {}); // warm
// A call past the 300 ms budget is a fallback (counted, timed as the budget), as the API would treat it.
const sidecar = [];
let fallbacks = 0;
for (let i = 0; i < 5_000; i++) {
  const t = performance.now();
  try {
    await call(i);
  } catch {
    fallbacks++;
  }
  sidecar.push(performance.now() - t);
}
child.kill('SIGKILL');

// 3. Offline batch: rank 10,000 players once, then each request is a lookup.
const PLAYERS = 10_000;
const t0 = performance.now();
const ranked = new Map();
for (let i = 0; i < PLAYERS; i++) ranked.set(`user_${i}`, platform.decide(ctxFor(i)).action);
const batchMs = performance.now() - t0;
const lookup = [];
for (let i = 0; i < 100_000; i++) {
  const t = performance.now();
  ranked.get(`user_${i % PLAYERS}`);
  lookup.push(performance.now() - t);
}

console.log(`node ${process.version}, ${process.platform}/${process.arch}`);
console.log(row('in-process', inproc));
console.log(`${row('sidecar', sidecar)}  fallbacks ${fallbacks}`);
console.log(row('batch read', lookup));
console.log(`batch job    ${PLAYERS} players ranked in ${batchMs.toFixed(1)} ms`);
