// apps/web — where this server reaches the API for a server-side read (a link preview, a school's
// name): API_PROXY_ORIGIN in development, the edge's upstream on the host. Empty when neither is set.
import http from 'node:http';
import https from 'node:https';

export function serverApiOrigin(env: Record<string, string | undefined> = process.env): string {
  const upstream = env['QUAD_API_UPSTREAM'];
  return (env['API_PROXY_ORIGIN'] || (upstream ? `http://${upstream}` : '')).replace(/\/+$/, '');
}

/**
 * GET an API path as `host` would: the API picks the tenant by the Host header, which fetch() will not
 * let us set, so this goes through node:http. Resolves null on any failure or timeout. `cookie` is
 * passed on only for a player's own read (their certificate), never for a public preview.
 */
export function getJsonAs(host: string, path: string, timeoutMs = 1500, cookie?: string): Promise<unknown> {
  const origin = serverApiOrigin();
  if (!origin) return Promise.resolve(null);
  return new Promise((resolve) => {
    const url = new URL(path, `${origin}/`);
    const req = (url.protocol === 'https:' ? https : http).get(url, { headers: { host, accept: 'application/json', ...(cookie ? { cookie } : {}) }, timeout: timeoutMs }, (res) => {
      if (res.statusCode !== 200) {
        res.resume();
        resolve(null);
        return;
      }
      const chunks: Buffer[] = [];
      res.on('data', (c: Buffer) => chunks.push(c));
      res.on('end', () => {
        try {
          resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
        } catch {
          resolve(null);
        }
      });
      res.on('error', () => resolve(null));
    });
    req.on('timeout', () => req.destroy());
    req.on('error', () => resolve(null));
  });
}
