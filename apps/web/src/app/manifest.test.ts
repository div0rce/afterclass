// The web app manifest (docs/FRONTEND.md §9g): what a Home Screen installs. Every address in it is on
// the host it was asked on, so it can never install or name another site.
import { afterEach, describe, expect, it, vi } from 'vitest';

let host = 'afterclass.localhost';
vi.mock('next/headers', () => ({ headers: async () => new Headers({ host }) }));

afterEach(() => {
  host = 'afterclass.localhost';
  vi.unstubAllEnvs();
});

describe('the web app manifest', () => {
  it('installs Afterclass, full screen, in the night color, with icons a Home Screen can use', async () => {
    const { default: manifest } = await import('./manifest');
    const made = await manifest();
    expect(made).toMatchObject({ name: 'Afterclass', short_name: 'Afterclass', display: 'standalone', scope: '/', id: '/', background_color: '#0b0e24', theme_color: '#0b0e24' });
    expect(made.start_url).toBe('/?utm_source=app&utm_medium=homescreen');
    expect(made.icons?.map((i) => `${i.sizes} ${i.purpose}`)).toEqual(['192x192 any', '512x512 any', '512x512 maskable']);
  });

  it('names no other site: every address is a path', async () => {
    const { default: manifest } = await import('./manifest');
    const made = await manifest();
    for (const address of [made.start_url, made.scope, made.id, ...(made.icons ?? []).map((i) => i.src)]) expect(address).toMatch(/^\/(?!\/)/);
  });

  it('is Quad on a game host', async () => {
    vi.stubEnv('QUAD_TENANT_HOSTS', 'rutgers=quad.afterclass.localhost');
    vi.resetModules();
    host = 'quad.afterclass.localhost';
    const { default: manifest } = await import('./manifest');
    expect((await manifest()).short_name).toBe('Quad');
  });
});
