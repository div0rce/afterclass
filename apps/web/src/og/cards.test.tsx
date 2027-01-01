// The link-preview images and icons, rendered for real: each route answers a PNG of the size it
// declares, on each kind of host. OG_PREVIEW_DIR=<folder> also writes every PNG there to look at.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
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

  it.each(['list', 'whats-on'] as const)('%s answers its own card, drawn without asking the API', async (page) => {
    state.host = PLATFORM;
    const { default: image, size } = page === 'list' ? await import('@/app/(platform)/list/opengraph-image') : await import('@/app/(platform)/whats-on/opengraph-image');
    const { default: twitter } = page === 'list' ? await import('@/app/(platform)/list/twitter-image') : await import('@/app/(platform)/whats-on/twitter-image');
    expect(await png(await image(), page)).toEqual({ ...size, type: 'image/png' });
    expect(twitter).toBe(image);
    expect(state.asked).toEqual([]);
  });

  it('Valentine answers its own card, drawn without asking the API', async () => {
    state.host = PLATFORM;
    const { default: image, size } = await import('@/app/(platform)/valentine/opengraph-image');
    const { default: twitter } = await import('@/app/(platform)/valentine/twitter-image');
    expect(await png(await image(), 'valentine')).toEqual({ ...size, type: 'image/png' });
    expect(twitter).toBe(image);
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

describe('links players paste to each other', () => {
  const at = (handle: string) => ({ params: Promise.resolve({ handle }) });
  // The longest username allowed, in the widest letter: the case that runs off a card first.
  const LONG = 'W'.repeat(24);

  it('a profile and a room answer cards drawn from the address alone', async () => {
    state.host = PLATFORM;
    const profile = await import('@/app/(platform)/u/[handle]/opengraph-image');
    const room = await import('@/app/(platform)/room/[handle]/opengraph-image');
    for (const [name, handle] of [['short', 'mous'], ['long', LONG]] as const) {
      expect(await png(await profile.default(at(handle)), `profile-${name}`)).toEqual({ width: 1200, height: 630, type: 'image/png' });
      expect(await png(await room.default(at(handle)), `room-${name}`)).toEqual({ width: 1200, height: 630, type: 'image/png' });
    }
    // Nothing about the player or the room is read: a private one gives nothing away.
    expect(state.asked).toEqual([]);
  });

  it('two players get two different cards, and the same player the same card', async () => {
    const profile = await import('@/app/(platform)/u/[handle]/opengraph-image');
    const bytes = async (handle: string) => Buffer.from(await (await profile.default(at(handle))).arrayBuffer());
    expect((await bytes('mous')).equals(await bytes('mous'))).toBe(true);
    expect((await bytes('mous')).equals(await bytes('scarlet'))).toBe(false);
  });

  it('an address that is not a username gets the Afterclass card and the root head', async () => {
    const { cardHandle } = await import('./cards');
    for (const bad of ['', 'a b', '<script>', 'x'.repeat(25), '../etc']) expect(cardHandle(bad)).toBe('');
    // Names no account may take: a branded card would vouch for whoever pasted the link.
    for (const taken of ['support', 'Admin', 'a_d_m_i_n']) expect(cardHandle(taken)).toBe('');
    expect(cardHandle('scarlet_knight.2029')).toBe('scarlet_knight.2029');
    const profile = await import('@/app/(platform)/u/[handle]/opengraph-image');
    const home = await import('@/app/opengraph-image');
    state.host = PLATFORM;
    expect(Buffer.from(await (await profile.default(at('<script>'))).arrayBuffer()).equals(Buffer.from(await (await home.default()).arrayBuffer()))).toBe(true);
    const layout = await import('@/app/(platform)/u/[handle]/layout');
    expect(await layout.generateMetadata(at('<script>'))).toEqual({});
  });

  it('their heads carry the username, the site once, and a large card', async () => {
    const profile = await import('@/app/(platform)/u/[handle]/layout');
    const room = await import('@/app/(platform)/room/[handle]/layout');
    expect(await profile.generateMetadata(at('mous'))).toMatchObject({ openGraph: { siteName: 'Afterclass', title: '@mous' }, twitter: { card: 'summary_large_image', title: '@mous' } });
    expect(await room.generateMetadata(at('mous'))).toMatchObject({ openGraph: { siteName: 'Afterclass', title: "@mous's room" }, twitter: { card: 'summary_large_image' } });
  });

  it('a crew, Rock Paper Scissors, the drops and one drop have their own cards', async () => {
    state.host = PLATFORM;
    for (const [name, load] of [
      ['crew', () => import('@/app/(platform)/guilds/[slug]/opengraph-image')],
      ['rps', () => import('@/app/(platform)/rps/opengraph-image')],
      ['drops', () => import('@/app/(platform)/drops/opengraph-image')],
      ['drop', () => import('@/app/(platform)/d/[code]/opengraph-image')],
      ['blackout', () => import('@/app/(platform)/blackout/opengraph-image')],
    ] as const) {
      expect(await png(await (await load()).default(), name)).toEqual({ width: 1200, height: 630, type: 'image/png' });
    }
    expect(state.asked).toEqual([]);
  });

  it('no shared title says the site twice', async () => {
    const titles = await Promise.all([
      import('@/app/(platform)/daily/page'), import('@/app/(platform)/feed/page'), import('@/app/(platform)/hunt/page'), import('@/app/(platform)/bracket/page'),
      import('@/app/(platform)/drops/page'), import('@/app/(platform)/wrapped/page'), import('@/app/(platform)/guilds/[slug]/layout'), import('@/app/(platform)/rps/layout'), import('@/app/(platform)/d/[code]/layout'),
      import('@/app/(platform)/valentine/page'), import('@/app/(platform)/blackout/page'),
    ]).then((pages) => pages.map((p) => String(p.metadata.openGraph?.title)));
    for (const title of titles) {
      expect(title).not.toMatch(/·|undefined/);
      expect(title).not.toMatch(/^Afterclass\b|\bAfterclass$/);
    }
  });
});

describe('page head', () => {
  it('each host gets absolute preview URLs, its own title and a large card', async () => {
    vi.stubEnv('AFTERCLASS_PLATFORM_HOST', 'afterclass.lol');
    vi.stubEnv('QUAD_TENANT_HOSTS', 'rutgers=quad.afterclass.lol');
    try {
      const { siteMetadata, HOME_TITLE } = await import('./site-metadata');
      const platform = siteMetadata('afterclass.lol', 'http');
      expect(platform.metadataBase?.href).toBe('https://afterclass.lol/');
      // The shared title is the page's own name: the site's goes out once, as og:site_name.
      expect(platform.openGraph).toMatchObject({ siteName: 'Afterclass', title: 'New game every week' });
      // No default name on Afterclass: it would sit in front of the <title> each room sets, and win.
      expect(HOME_TITLE).toBe('Afterclass · New game every week');
      expect(platform.title).toEqual({ default: '', template: '%s · Afterclass' });
      expect(platform.twitter).toMatchObject({ card: 'summary_large_image' });
      const quad = siteMetadata('quad.afterclass.lol', null);
      expect(quad.metadataBase?.href).toBe('https://quad.afterclass.lol/');
      expect(quad.openGraph).toMatchObject({ siteName: 'Afterclass', title: 'Quad' });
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

describe('a page with a card of its own', () => {
  // `shared()` replaces the front door's tags whole, picture included. Without a picture beside it the link is a gray box.
  it('has the pictures beside it', () => {
    const app = new URL('../app', import.meta.url).pathname;
    const own = readdirSync(app, { recursive: true, encoding: 'utf8' }).filter((f) => /(^|\/)(page|layout)\.tsx$/.test(f) && /\bshared\(/.test(readFileSync(join(app, f), 'utf8')));
    expect(own.length).toBeGreaterThan(4);
    const bare = own.filter((f) => !['opengraph-image.tsx', 'twitter-image.tsx'].every((image) => existsSync(join(app, f, '..', image))));
    expect(bare).toEqual([]);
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
    // The two addresses iOS and Messages try without being told, and the one every browser falls back to.
    const touch = await import('@/app/apple-touch-icon.png/route');
    const old = await import('@/app/apple-touch-icon-precomposed.png/route');
    expect(await png(await touch.GET(), `apple-touch-icon-${name}`)).toEqual({ width: 180, height: 180, type: 'image/png' });
    expect(await png(await old.GET(), `apple-touch-icon-precomposed-${name}`)).toEqual({ width: 180, height: 180, type: 'image/png' });
    const favicon = await import('@/app/favicon.ico/route');
    const res = await favicon.GET();
    const ico = Buffer.from(await res.arrayBuffer());
    expect(res.headers.get('content-type')).toBe('image/x-icon');
    // An ICO header for one 32px image, then the PNG itself where the header says it starts.
    expect([ico.readUInt16LE(0), ico.readUInt16LE(2), ico.readUInt16LE(4), ico[6], ico[7]]).toEqual([0, 1, 1, 32, 32]);
    expect(ico.readUInt32LE(14)).toBe(ico.length - 22);
    expect(ico.subarray(ico.readUInt32LE(18) + 1, ico.readUInt32LE(18) + 4).toString('ascii')).toBe('PNG');
  });
});
