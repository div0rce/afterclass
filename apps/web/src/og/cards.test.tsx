// The link-preview images and icons, rendered for real: each route answers a PNG of the size it
// declares, on each kind of host. OG_PREVIEW_DIR=<folder> also writes every PNG there to look at.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { dto } from '@quad/core';

const state = vi.hoisted(() => ({ host: 'afterclass.localhost', api: new Map<string, unknown>(), asked: [] as string[] }));
vi.mock('next/headers', () => ({ headers: async () => new Headers({ host: state.host }) }));
vi.mock('@/lib/server-api', () => ({ getJsonAs: async (host: string, path: string) => (state.asked.push(`${host} ${path}`), state.api.get(path) ?? null), serverApiOrigin: () => '' }));

const PLATFORM = 'afterclass.localhost';
const QUAD = 'rutgers.localhost';

async function png(res: Response, name: string): Promise<{ width: number; height: number; type: string | null }> {
  const bytes = Buffer.from(await res.arrayBuffer());
  const dir = process.env['OG_PREVIEW_DIR'];
  if (dir) {
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, `${name}.png`), bytes);
  }
  expect(bytes.subarray(1, 4).toString('ascii')).toBe('PNG');
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20), type: res.headers.get('content-type') };
}

/** A painted corner of a 256x256 canvas: stripes, a block and a scatter of single pixels. */
function paintedSnapshot(): dto.CanvasSnapshotResponse {
  const cells: { x: number; y: number; color: number }[] = [];
  for (let y = 0; y < 40; y++) for (let x = 0; x < 52; x++) if ((x * 7 + y * 13) % 5 !== 0 || y < 8) cells.push({ x: 90 + x, y: 100 + y, color: [2, 15, 4, 21, 26, 10][Math.floor(y / 7)] ?? 0 });
  for (let y = 12; y < 30; y++) for (let x = 10; x < 24; x++) cells.push({ x: 90 + x, y: 100 + y, color: 0 });
  return { width: 256, height: 256, seq: cells.length, cells } as unknown as dto.CanvasSnapshotResponse;
}

beforeEach(() => {
  state.api.clear();
  state.asked = [];
  vi.resetModules();
});

describe('link previews', () => {
  it('the platform root answers the Afterclass card', async () => {
    state.host = PLATFORM;
    const { default: image, size } = await import('@/app/opengraph-image');
    expect(await png(await image(), 'home')).toEqual({ ...size, type: 'image/png' });
    expect(state.asked).toEqual([]);
  });

  it('the daily game answers its own card, drawn without asking the API', async () => {
    state.host = PLATFORM;
    const { default: image, size } = await import('@/app/(platform)/daily/opengraph-image');
    expect(await png(await image(), 'daily')).toEqual({ ...size, type: 'image/png' });
    expect(state.asked).toEqual([]);
  });

  it('a game host answers Quad with its live canvas', async () => {
    state.host = QUAD;
    state.api.set('/api/v1/canvas/current', { id: 'cv', term: 'Pilot', status: 'active', width: 256, height: 256, palette: 'default' });
    state.api.set('/api/v1/canvas/current/snapshot', paintedSnapshot());
    const { default: image } = await import('@/app/opengraph-image');
    expect(await png(await image(), 'quad-live')).toEqual({ width: 1200, height: 630, type: 'image/png' });
    expect(state.asked).toContain(`${QUAD} /api/v1/canvas/current/snapshot`);
  });

  it('a game host still answers a card when the API is down', async () => {
    state.host = QUAD;
    const { default: image } = await import('@/app/twitter-image');
    expect(await png(await image(), 'quad-fallback')).toEqual({ width: 1200, height: 630, type: 'image/png' });
  });

  it('an invite and a school have their own cards', async () => {
    state.host = PLATFORM;
    const invite = await import('@/app/(platform)/invite/card/route');
    expect(await png(await invite.GET(), 'invite')).toEqual({ width: 1200, height: 630, type: 'image/png' });
    const school = await import('@/app/(platform)/schools/[slug]/opengraph-image');
    expect(await png(await school.default({ params: Promise.resolve({ slug: 'njit' }) }), 'school')).toEqual({ width: 1200, height: 630, type: 'image/png' });
    expect(await png(await school.default({ params: Promise.resolve({ slug: 'rutgers' }) }), 'school-short')).toMatchObject({ width: 1200 });
  });
});

describe('page head', () => {
  it('each host gets absolute preview URLs, its own title and a large card', async () => {
    vi.stubEnv('AFTERCLASS_PLATFORM_HOST', 'afterclass.lol');
    vi.stubEnv('QUAD_TENANT_HOSTS', 'rutgers=quad.afterclass.lol');
    try {
      const { siteMetadata } = await import('./site-metadata');
      const platform = siteMetadata('afterclass.lol', 'http');
      expect(platform.metadataBase?.href).toBe('https://afterclass.lol/');
      expect(platform.openGraph).toMatchObject({ siteName: 'Afterclass', title: 'Afterclass · New game every week' });
      expect(platform.twitter).toMatchObject({ card: 'summary_large_image' });
      const quad = siteMetadata('quad.afterclass.lol', null);
      expect(quad.metadataBase?.href).toBe('https://quad.afterclass.lol/');
      expect(quad.openGraph).toMatchObject({ siteName: 'Afterclass', title: 'Quad · Afterclass' });
      expect(JSON.stringify([platform, quad])).not.toContain('multi-tenant');
      // A forged Host header never becomes the base of a link in the page.
      expect(siteMetadata('evil.example', 'https').metadataBase).toBeUndefined();
      expect(siteMetadata('quad.afterclass.lol:1@evil.example', 'https').metadataBase).toBeUndefined();
    } finally {
      vi.unstubAllEnvs();
    }
  });
});

describe('a page that sets its own openGraph', () => {
  it('names the card again, since its openGraph replaces the root one', async () => {
    const { metadata } = await import('@/app/(platform)/schools/page');
    expect(metadata.openGraph?.images).toBe('/opengraph-image');
    expect(metadata.twitter?.images).toBe('/twitter-image');
  });
});

describe('the live canvas', () => {
  it('shows the cover until something is drawn', async () => {
    const { paintedSquarePng } = await import('./canvas-art');
    const stray = { width: 256, height: 256, seq: 1, cells: [{ x: 255, y: 255, color: 3 }] } as unknown as dto.CanvasSnapshotResponse;
    expect(paintedSquarePng(stray, 'default', 440)).toBeNull();
    expect(paintedSquarePng(paintedSnapshot(), 'default', 440)).not.toBeNull();
  });
});

describe('icons', () => {
  it.each([
    [PLATFORM, 'afterclass'],
    [QUAD, 'quad'],
  ])('%s answers 32px and 192px icons and a 180px Apple icon', async (host, name) => {
    state.host = host;
    const icon = await import('@/app/icon');
    expect(icon.generateImageMetadata().map((m) => m.size.width)).toEqual([32, 192]);
    for (const px of [32, 192]) {
      expect(await png(await icon.default({ id: Promise.resolve(String(px)) }), `icon-${name}-${px}`)).toEqual({ width: px, height: px, type: 'image/png' });
    }
    const apple = await import('@/app/apple-icon');
    expect(await png(await apple.default(), `apple-icon-${name}`)).toEqual({ width: 180, height: 180, type: 'image/png' });
  });
});
