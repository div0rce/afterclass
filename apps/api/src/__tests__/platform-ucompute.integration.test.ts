// The UCompute sidecar against a real Postgres and the real app, with a fake UCompute on the other
// end of fetch: a refusal stops a save with a fixed reason, a flag files a staff report, a timeout
// leaves the rules to decide alone, and catalog embeddings are stored under their model id.
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { CATALOG } from '../platform/catalog.js';
import { UCompute } from '../services/ucompute.js';
import { call, give, makeWorld, platformRepo, prisma, promote, reset, seedWorld, signIn, useGameHost, type Player, type World } from './harness.js';

useGameHost();

let world: World;

/** Refuses names with "zzbad", flags "zzflag", never answers for "zzslow", allows the rest. */
const fakeFetch = (async (url: string, init: RequestInit) => {
  const body = JSON.parse(String(init.body)) as { messages?: Array<{ content: string }>; input?: string[] };
  if (url.endsWith('/v1/embeddings')) {
    return new Response(JSON.stringify({ data: (body.input ?? []).map((_, index) => ({ index, embedding: [index + 1, 1, 0] })) }));
  }
  const text = body.messages?.[1]?.content ?? '';
  if (text.includes('zzslow')) return new Promise<Response>((_, reject) => init.signal?.addEventListener('abort', () => reject(init.signal?.reason)));
  const verdict = text.includes('zzbad') ? '{"verdict":"refuse","category":"harassment"}' : text.includes('zzflag') ? '{"verdict":"flag","category":"spam"}' : text.startsWith('handle') || text.startsWith('guild') || text.startsWith('workshop') ? '{"verdict":"allow"}' : 'A sunny hat for sunny days.';
  return new Response(JSON.stringify({ choices: [{ message: { content: verdict } }] }));
}) as unknown as typeof fetch;

const sidecar = () => new UCompute({ url: 'http://127.0.0.1:8192', chatModel: 'chat-m', embedModel: 'embed-m', fetch: fakeFetch });

async function start(withSidecar: boolean): Promise<{ ana: Player; admin: Player }> {
  await world?.app.close();
  await reset();
  await seedWorld();
  world = await makeWorld(withSidecar ? { ucompute: sidecar() } : {});
  const admin = await signIn(world, 'ada');
  await promote(admin, 'admin');
  return { ana: await signIn(world, 'ana'), admin };
}

afterAll(async () => {
  await world?.app.close();
  await prisma.$disconnect();
});

const DRAWING = { type: 'pixels', palette: ['#ffd635', '#0b0e1a'], rows: ['0110', '1001', '1001', '0110'] };
type Err = { error?: { message: string } };

describe('pre-screen with UCompute on', () => {
  let ana: Player;
  beforeEach(async () => ({ ana } = await start(true)));

  it('refuses a username with a plain reason and keeps the old one', async () => {
    const res = await call<Err>(world, ana, 'PATCH', '/api/v1/account', { handle: 'zzbad_name' });
    expect(res.status).toBe(422);
    expect(res.body.error?.message).toBe('That name targets someone.');
    expect((await prisma.user.findUniqueOrThrow({ where: { id: ana.userId } })).publicHandle).toBe('ana');
  });

  it('saves a flagged guild name and files it for staff, without the name in the note', async () => {
    await give(ana, 500);
    const res = await call<{ slug: string }>(world, ana, 'POST', '/api/v1/guilds', { name: 'zzflag Crew', tag: 'ZZF' });
    expect(res.status).toBe(201);
    const guild = await prisma.guild.findFirstOrThrow({ where: { slug: res.body.slug } });
    expect(guild.name).toBe('zzflag Crew'); // never renamed
    const reports = await prisma.contentReport.findMany({ where: { targetType: 'guild', targetId: guild.id } });
    expect(reports).toHaveLength(1);
    expect(reports[0]?.note).toContain('spam');
    expect(reports[0]?.note).not.toContain('zzflag');
  });

  it('opens the automatic report again when staff closed it and a new name is flagged', async () => {
    expect((await call(world, ana, 'PATCH', '/api/v1/account', { handle: 'zzflag_one' })).status).toBe(200);
    const where = { targetType: 'player', targetId: ana.userId };
    await prisma.contentReport.updateMany({ where, data: { status: 'dismissed', resolvedAt: new Date() } });
    expect((await call(world, ana, 'PATCH', '/api/v1/account', { handle: 'zzflag_two' })).status).toBe(200);
    const reports = await prisma.contentReport.findMany({ where });
    expect(reports).toHaveLength(1);
    expect(reports[0]?.status).toBe('open');
    expect(reports[0]?.resolvedAt).toBeNull();
  });

  it('does not screen a guild name again when it is saved unchanged', async () => {
    await give(ana, 500);
    const { body } = await call<{ slug: string }>(world, ana, 'POST', '/api/v1/guilds', { name: 'zzflag Crew', tag: 'ZZF' });
    const report = await prisma.contentReport.findFirstOrThrow({ where: { targetType: 'guild' } });
    await prisma.contentReport.update({ where: { id: report.id }, data: { status: 'dismissed' } });
    expect((await call(world, ana, 'PATCH', `/api/v1/guilds/${body.slug}`, { name: 'zzflag Crew', description: 'Hello' })).status).toBe(200);
    expect((await prisma.contentReport.findUniqueOrThrow({ where: { id: report.id } })).status).toBe('dismissed');
  });

  it('lets the rules decide alone when UCompute does not answer within 300 ms', async () => {
    const started = Date.now();
    const res = await call<{ status: string }>(world, ana, 'POST', '/api/v1/workshop', { kind: 'avatar', name: 'zzslow Hat', price: 120, art: DRAWING });
    expect(res.status).toBe(201);
    expect(res.body.status).toBe('pending');
    expect(Date.now() - started).toBeLessThan(2000);
    expect(await prisma.contentReport.count()).toBe(0);
    const metrics = await world.app.inject({ method: 'GET', url: '/metrics' });
    expect(metrics.body).toContain('ucompute_events_total{event="timeouts",op="screen"} 1');
    expect(metrics.body).not.toContain('zzslow');
  });
});

describe('pre-screen with UCompute off', () => {
  it('saves the same names on the rules alone', async () => {
    const { ana } = await start(false);
    expect((await call(world, ana, 'PATCH', '/api/v1/account', { handle: 'zzbad_name' })).status).toBe(200);
    await give(ana, 500);
    expect((await call(world, ana, 'POST', '/api/v1/guilds', { name: 'zzflag Crew', tag: 'ZZF' })).status).toBe(201);
    expect(await prisma.contentReport.count()).toBe(0);
  });

  it('answers 503 on the staff tools', async () => {
    const { admin } = await start(false);
    expect((await call(world, admin, 'POST', '/api/v1/staff/ucompute/embeddings', {})).status).toBe(503);
    expect((await call(world, admin, 'POST', '/api/v1/staff/ucompute/blurb', { itemId: CATALOG[0]!.id })).status).toBe(503);
  });
});

describe('staff tools', () => {
  it('stores catalog embeddings with the model id, admins only', async () => {
    const { ana, admin } = await start(true);
    expect((await call(world, ana, 'POST', '/api/v1/staff/ucompute/embeddings', {})).status).toBe(403);
    const res = await call<{ stored: number; skipped: number; model: string }>(world, admin, 'POST', '/api/v1/staff/ucompute/embeddings', {});
    expect(res.body).toEqual({ stored: CATALOG.length, skipped: 0, model: 'embed-m' });
    const rows = await platformRepo.embeddings.list('item', 'embed-m');
    expect(rows).toHaveLength(CATALOG.length);
    expect(rows[0]?.vector).toHaveLength(3);
    expect(await platformRepo.embeddings.list('item', 'other-model')).toHaveLength(0);
  });

  it('hands back a draft blurb without saving it', async () => {
    const { admin } = await start(true);
    await platformRepo.economy.syncCatalog(CATALOG);
    const item = CATALOG[0]!;
    const res = await call<{ draft: string; saved: boolean }>(world, admin, 'POST', '/api/v1/staff/ucompute/blurb', { itemId: item.id });
    expect(res.body).toEqual({ draft: 'A sunny hat for sunny days.', saved: false });
    expect((await prisma.item.findUniqueOrThrow({ where: { id: item.id } })).description).toBe(item.description ?? null);
  });
});
