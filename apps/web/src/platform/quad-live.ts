// apps/web — read Quad's REAL current canvas for the platform landing page (server-only).
// The API resolves tenants by Host, so this calls the API origin directly with the game's own host
// header (node:http/https, since fetch forbids setting Host). Nothing here is invented: if the API is down
// or has no current canvas, the caller gets null and the page shows no numbers.
import http from 'node:http';
import https from 'node:https';
import type { dto } from '@quad/core';

export interface QuadLive {
  readonly width: number;
  readonly height: number;
  readonly palette: string;
  /** Cells that currently hold a color. */
  readonly painted: number;
  readonly cells: dto.CanvasSnapshotResponse['cells'];
}

function getJson<T>(origin: string, host: string, path: string): Promise<T | null> {
  return new Promise((resolve) => {
    let req: http.ClientRequest;
    try {
      const url = new URL(path, origin);
      const get = url.protocol === 'https:' ? https.get : http.get;
      req = get(url, { headers: { host, accept: 'application/json' }, timeout: 3000 }, (res) => {
        if (res.statusCode !== 200) {
          res.resume();
          resolve(null);
          return;
        }
        let body = '';
        res.setEncoding('utf8');
        res.on('data', (chunk: string) => (body += chunk));
        res.on('end', () => {
          try {
            resolve(JSON.parse(body) as T);
          } catch {
            resolve(null);
          }
        });
      });
    } catch {
      resolve(null); // a malformed origin or unsupported protocol: never fail the page render
      return;
    }
    req.on('timeout', () => req.destroy());
    req.on('error', () => resolve(null));
  });
}

/** Live Quad data from `gameUrl`'s tenant, or null when unavailable (never a fabricated fallback). */
export async function fetchQuadLive(gameUrl: string, env: Record<string, string | undefined> = process.env): Promise<QuadLive | null> {
  const origin = env['AFTERCLASS_API_ORIGIN'];
  if (!origin) return null;
  const host = new URL(gameUrl).host;
  const [meta, snap] = await Promise.all([
    getJson<dto.CanvasMetaResponse>(origin, host, '/api/v1/canvas/current'),
    getJson<dto.CanvasSnapshotResponse>(origin, host, '/api/v1/canvas/current/snapshot'),
  ]);
  if (!meta || !snap) return null;
  return {
    width: snap.width,
    height: snap.height,
    palette: meta.palette,
    painted: snap.cells.length,
    cells: snap.cells,
  };
}
