// Afterclass status page: a Cloudflare Worker served at status.afterclass.lol.
// It runs on Cloudflare, not on the home host, so it keeps answering when the host is down.
// Each visit checks the public sites live (cached 30 s so a crowd of visitors is one probe).

export const CHECKS = [
  { name: 'Afterclass', what: 'afterclass.lol', url: 'https://afterclass.lol/' },
  { name: 'Quad', what: 'the canvas page', url: 'https://quad.afterclass.lol/canvas' },
  // /readyz checks the database and Redis, which every signed-in placement needs; it answers 503 when either is out.
  { name: 'Game server', what: 'placements and live updates', url: 'https://quad.afterclass.lol/readyz' },
];
const TIMEOUT_MS = 5000;
const SLOW_MS = 2000;
const CACHE_SECONDS = 30;

/** Up, slow or down, from what a probe saw. Exported for the test. */
export function verdict(result) {
  if (!result.ok) return 'down';
  return result.ms > SLOW_MS ? 'slow' : 'up';
}

export function overall(results) {
  const v = results.map(verdict);
  if (v.every((x) => x === 'up')) return { word: 'All systems running', tone: 'up' };
  if (v.some((x) => x === 'down')) return { word: 'Something is down', tone: 'down' };
  return { word: 'Running slowly', tone: 'slow' };
}

async function probe(check, fetchImpl, now) {
  const started = now();
  try {
    const res = await fetchImpl(check.url, { method: 'GET', redirect: 'manual', signal: AbortSignal.timeout(TIMEOUT_MS), headers: { 'user-agent': 'afterclass-status' } });
    return { ...check, ok: res.status >= 200 && res.status < 400, status: res.status, ms: now() - started };
  } catch {
    return { ...check, ok: false, status: 0, ms: now() - started };
  }
}

export async function runChecks(fetchImpl = fetch, now = Date.now) {
  return Promise.all(CHECKS.map((c) => probe(c, fetchImpl, now)));
}

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const TONE = { up: '#3ddc84', slow: '#ffd635', down: '#ff4d8f' };
const LABEL = { up: 'Up', slow: 'Slow', down: 'Down' };

export function page(results, at) {
  const top = overall(results);
  const rows = results
    .map((r) => {
      const v = verdict(r);
      return `<li><span class="dot" style="background:${TONE[v]}"></span><span class="name">${esc(r.name)}<small>${esc(r.what)}</small></span><span class="state" style="color:${TONE[v]}">${LABEL[v]}${r.ok ? ` · ${r.ms} ms` : ''}</span></li>`;
    })
    .join('');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(top.word)} · Afterclass status</title><meta name="description" content="Live status of afterclass.lol and its games.">
<meta http-equiv="refresh" content="60">
<style>
:root{color-scheme:dark}*{box-sizing:border-box}body{margin:0;background:#0b0e24;color:#f7f4ea;font:16px/1.5 Figtree,Helvetica,Arial,sans-serif;min-height:100vh;display:flex;justify-content:center;padding:48px 20px}
main{width:100%;max-width:560px}.mark{font:900 22px/1 'Arial Black',Impact,Helvetica,sans-serif;letter-spacing:.02em;color:#f7f4ea;text-decoration:none}
h1{font:900 clamp(30px,8vw,44px)/1.05 'Arial Black',Impact,Helvetica,sans-serif;margin:36px 0 8px;color:${TONE[top.tone]}}
p{color:#a3a8c8;margin:0 0 28px}ul{list-style:none;margin:0;padding:0;border:1px solid #2a3070;border-radius:14px;background:#141838}
li{display:flex;align-items:center;gap:14px;padding:16px 18px}li+li{border-top:1px solid #2a3070}.dot{width:12px;height:12px;border-radius:50%;flex:none}
.name{flex:1;font-weight:700}.name small{display:block;font-weight:400;color:#a3a8c8;font-size:14px}.state{font-weight:700;white-space:nowrap}
footer{margin-top:28px;color:#a3a8c8;font-size:14px}a{color:#51e9f4}
</style></head><body><main>
<a class="mark" href="https://afterclass.lol">AFTERCLASS</a>
<h1>${esc(top.word)}</h1><p>Checked ${esc(at)} UTC. This page refreshes every minute.</p>
<ul>${rows}</ul>
<footer>This page runs separately from Afterclass, so it stays up when the games are down. Questions: <a href="mailto:hello@afterclass.lol">hello@afterclass.lol</a></footer>
</main></body></html>`;
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const cache = caches.default;
    const key = new Request(`${url.origin}${url.pathname === '/json' ? '/json' : '/'}`);
    const hit = await cache.match(key);
    if (hit) return hit;
    const results = await runChecks();
    const at = new Date().toISOString().slice(0, 19).replace('T', ' ');
    const headers = { 'cache-control': `public, max-age=${CACHE_SECONDS}` };
    const res =
      url.pathname === '/json'
        ? new Response(JSON.stringify({ at, overall: overall(results).tone, checks: results.map((r) => ({ name: r.name, state: verdict(r), status: r.status, ms: r.ms })) }), { headers: { ...headers, 'content-type': 'application/json' } })
        : new Response(page(results, at), { headers: { ...headers, 'content-type': 'text/html; charset=utf-8' } });
    ctx.waitUntil(cache.put(key, res.clone()));
    return res;
  },
};
