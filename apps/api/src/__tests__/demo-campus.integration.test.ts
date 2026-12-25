// The made-up campus of the private test site (scripts/demo-campus.mjs), against a real database: the
// script fills every room over the API, a second run adds nothing twice, and one after a run that
// stopped halfway adds what is missing.
import { execFile } from 'node:child_process';
import { appendFileSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CATALOG } from '../platform/catalog.js';
import { makeWorld, PLATFORM_HOST, platformRepo, prisma, reset, seedWorld, signIn, TENANT_ID, useGameHost, type Player, type World } from './harness.js';

const SCRIPT = fileURLToPath(new URL('../../../../scripts/demo-campus.mjs', import.meta.url));
const dir = mkdtempSync(path.join(tmpdir(), 'demo-'));
const log = path.join(dir, 'api.log');
const games = path.join(dir, 'games.json');
const prompts = path.join(dir, 'prompts.json');
const oneMore = path.join(dir, 'one-more.json');
const draft = (n: number): { kind: string; text: string; answers: Array<{ label: string }> } => ({
  kind: n === 4 ? 'opinion' : 'fact', text: `Name thing number ${n}`, answers: Array.from({ length: 12 }, (_, i) => ({ label: `thing ${String.fromCharCode(97 + n)}${String.fromCharCode(97 + i)}` })),
});

let world: World;
let you: Player;
let base = '';

const run = (...args: string[]): Promise<{ code: number; out: string }> =>
  new Promise((resolve) => {
    execFile(process.execPath, [SCRIPT, ...args], (err, stdout, stderr) => resolve({ code: err ? Number(err.code ?? 1) : 0, out: `${stdout}${stderr}` }));
  });
const demo = (...args: string[]): ReturnType<typeof run> => run('--api', base, '--host', PLATFORM_HOST, '--log', log, ...args);

/** What is in the rooms: one number for each thing a player would find there. */
async function rooms(): Promise<Record<string, number>> {
  const [players, crews, members, friends, prompted, played, tournaments, seats, seasons, spots, claims, events, entries, pixels] = await Promise.all([
    prisma.user.count({ where: { email: { startsWith: 'demo-' } } }), prisma.guild.count(), prisma.guildMember.count(), prisma.friendship.count(), prisma.dailyPrompt.count({ where: { status: 'approved' } }), prisma.dailyRun.count({ where: { finishedAt: { not: null } } }),
    prisma.rpsTournament.count(), prisma.rpsEntry.count(), prisma.dropSeason.count(), prisma.drop.count(), prisma.dropClaim.count(), prisma.event.count({ where: { status: 'published' } }), prisma.eventEntry.count(), prisma.pixel.count(),
  ]);
  return { players, crews, members, friends, prompted, played, tournaments, seats, seasons, spots, claims, events, entries, pixels };
}

/** An API as `testsite.sh demo` starts one: it writes its sign-in tokens to the log. */
async function open(): Promise<void> {
  // No text provider, as on the test site: first run then asks for no phone.
  world = await makeWorld({ texts: 'not_configured' });
  const { mail } = world;
  const send = mail.sendVerificationLink.bind(mail);
  mail.sendVerificationLink = (email, token, code) => {
    appendFileSync(log, `[auth] verification link issued (token ${token})\n`);
    return send(email, token, code);
  };
  await world.app.listen({ port: 0, host: '127.0.0.1' });
  const address = world.app.server.address();
  base = `http://127.0.0.1:${typeof address === 'object' && address ? address.port : 0}`;
}

beforeAll(async () => {
  useGameHost();
  process.env['AFTERCLASS_GAMES_FILE'] = games;
  writeFileSync(games, JSON.stringify({ quad: { enabled: true }, rps: { enabled: true }, daily: { enabled: true } }));
  // Enough for one day: four facts and an opinion, as short as a bank may be.
  writeFileSync(prompts, JSON.stringify({ prompts: [0, 1, 2, 3, 4].map(draft) }));
  writeFileSync(oneMore, JSON.stringify({ prompts: [draft(5)] }));
  writeFileSync(log, '');
  await reset();
  await seedWorld();
  await platformRepo.economy.syncCatalog(CATALOG);
  await open();
  you = await signIn(world, 'lookinground');
});

afterAll(async () => {
  delete process.env['AFTERCLASS_GAMES_FILE'];
  await world?.app.close();
  await prisma.$disconnect();
});

describe('the made-up campus', () => {
  it('lists the addresses it signs in with, every one marked as a demo', async () => {
    const { code, out } = await run('--emails');
    expect(code).toBe(0);
    expect(out.trim().split(',')).toHaveLength(17);
    for (const email of out.trim().split(',')) expect(email).toMatch(/^demo-[a-z]+@rutgers\.edu$/);
  });

  it('refuses another machine and an API that could mail anyone, and does nothing without an admin', async () => {
    const away = await run('--api', 'https://afterclass.example', '--host', PLATFORM_HOST, '--log', log);
    expect(away.code).toBe(2);
    expect(away.out).toContain('an API on this machine');
    const mails = await demo();
    expect(mails.code).toBe(2);
    expect(mails.out).toContain('AFTERCLASS_MAIL_ONLY_TO');
    writeFileSync(log, 'mail goes to 17 named addresses only (AFTERCLASS_MAIL_ONLY_TO).\n');
    const early = await demo();
    expect(early.code).toBe(2);
    expect(early.out).toContain('frontdesk is not an admin yet');
    expect((await rooms())['players']).toBe(1);
  });

  it('fills every room, and a second run adds nothing twice', async () => {
    expect((await demo('--staff-only')).out.trim()).toBe('frontdesk');
    await prisma.membership.updateMany({ where: { tenantId: TENANT_ID, user: { handleKey: 'frontdesk' } }, data: { role: 'admin' } });

    const first = await demo('--prompts', prompts, '--friend', you.handle);
    expect(first.code, first.out).toBe(0);
    const full = await rooms();
    expect(full).toMatchObject({ players: 17, crews: 4, members: 16, prompted: 5, played: 16, tournaments: 2, seats: 15, seasons: 2, spots: 6, events: 1, entries: 11, pixels: 16 });
    expect(full['friends']).toBeGreaterThan(40);
    // The hunt is open Monday to Friday, so on a weekend only the season has been found.
    expect(full['claims']).toBeGreaterThan(10);
    // Sixteen different people: a look the server no longer takes would leave them with starting ones.
    const looks = await prisma.user.findMany({ where: { email: { startsWith: 'demo-' }, look: { not: null } }, select: { look: true } });
    expect(new Set(looks.map((p) => p.look)).size).toBe(16);
    // A prompt is approved by the made-up desk, never in a person's name.
    const desk = await prisma.user.findFirstOrThrow({ where: { handleKey: 'frontdesk' } });
    expect(await prisma.dailyPrompt.count({ where: { approvedBy: { not: desk.id } } })).toBe(0);
    // The person looking round has a request from each crew to answer.
    expect(first.out).toContain(`requests to ${you.handle}: 4 new`);

    const second = await demo('--prompts', prompts, '--friend', you.handle);
    expect(second.code, second.out).toBe(0);
    expect(await rooms()).toEqual(full);
  }, 120_000);

  it('adds what a run that stopped halfway left out', async () => {
    const full = await rooms();
    // Each thing as it stands when the script is stopped right after its first write.
    await prisma.guildMember.deleteMany({ where: { role: 'member' } });
    await prisma.dailyPrompt.create({ data: { tenantId: TENANT_ID, ...draft(5), answers: { create: draft(5).answers } } });
    await prisma.rpsEntry.deleteMany({ where: { tournament: { status: 'open' } } });
    await prisma.drop.deleteMany({ where: { place: { in: ['Gym stop', 'Library stop', 'The bridge'] } } });
    await prisma.eventEntry.deleteMany({});
    await prisma.event.updateMany({ data: { status: 'draft' } });
    const cut = await rooms();
    expect(cut).toMatchObject({ members: 4, prompted: 5, seats: 8, spots: 3, events: 0, entries: 0 });

    const again = await demo('--prompts', prompts, '--prompts', oneMore);
    expect(again.code, again.out).toBe(0);
    expect(await rooms()).toEqual({ ...full, prompted: 6 });
    expect([await prisma.event.count(), await prisma.dailyPrompt.count()]).toEqual([1, 6]);
  }, 120_000);

  it('adds no prompt when the bank is longer than it can compare with', async () => {
    await prisma.dailyPrompt.createMany({ data: Array.from({ length: 500 }, (_, i) => ({ tenantId: TENANT_ID, kind: 'fact', text: `An old one, number ${i}`, status: 'retired' })) });
    const before = await prisma.dailyPrompt.count();
    writeFileSync(oneMore, JSON.stringify({ prompts: [draft(6)] }));
    // The runs above have used up the minute's staff calls; a new API counts from none.
    await world.app.close();
    await open();
    const { code, out } = await demo('--prompts', oneMore);
    expect(code).toBe(1);
    expect(out).toContain('more than can be compared; none was added');
    expect(await prisma.dailyPrompt.count()).toBe(before);
  }, 120_000);
});
