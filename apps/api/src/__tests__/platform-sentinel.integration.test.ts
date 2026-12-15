// Sentinel against a real Postgres and the real app (docs/SENTINEL.md, ADR-0029): every decision and every
// moderation suggestion the staff desk returns resolves to a stored policy version; the database refuses one
// without; pre-screen verdicts are stored with their version and ids, never the name; S-01's arm, the staff
// decision and the second look are recorded, and the read counts them.
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { platform as contracts } from '@quad/core';
import { UCompute } from '../services/ucompute.js';
import { LEGACY_REPORTS } from '../platform/policies.js';
import { call, give, makeWorld, platformRepo, policyId, prisma, promote, reset, seedWorld, signIn, TENANT_ID, useGameHost, type Player, type World } from './harness.js';

useGameHost();

let world: World;
let admin: Player;
let dean: Player;
let mod: Player;

/** Flags any name with "zzflag", refuses "zzbad", allows the rest. */
const fakeFetch = (async (_url: string, init: RequestInit) => {
  const text = (JSON.parse(String(init.body)) as { messages: Array<{ content: string }> }).messages[1]?.content ?? '';
  const verdict = text.includes('zzbad') ? '{"verdict":"refuse","category":"harassment"}' : text.includes('zzflag') ? '{"verdict":"flag","category":"spam"}' : '{"verdict":"allow"}';
  return new Response(JSON.stringify({ choices: [{ message: { content: verdict } }] }));
}) as unknown as typeof fetch;

beforeEach(async () => {
  await world?.app.close();
  await reset();
  await seedWorld();
  world = await makeWorld({ ucompute: new UCompute({ url: 'http://127.0.0.1:8192', chatModel: 'chat-m', fetch: fakeFetch, holdoutPercent: 0 }) });
  admin = await signIn(world, 'ada');
  dean = await signIn(world, 'dean');
  mod = await signIn(world, 'moe');
  await promote(admin, 'admin');
  await promote(dean, 'admin');
  await promote(mod, 'moderator');
});
afterAll(async () => {
  await world?.app.close();
  await prisma.$disconnect();
});

const reports = async (p: Player, status = 'open') => {
  const res = await call<contracts.StaffReportsResponse>(world, p, 'GET', `/api/v1/staff/reports?status=${status}`);
  expect(res.status, res.raw).toBe(200);
  return res.body.reports;
};
const report = (p: Player, targetType: string, target: string, reason = 'abuse') => call(world, p, 'POST', '/api/v1/reports/content', { targetType, target, reason });

/** Every version id the desk showed, and the ones among them that are not stored. */
async function unresolved(ids: readonly string[]): Promise<string[]> {
  const stored = await platformRepo.sentinel.exist(ids);
  return ids.filter((id) => !stored.has(id));
}
const versionsIn = (list: readonly contracts.StaffReport[]): string[] =>
  list.flatMap((r) => [
    ...(r.sentinel ? [r.sentinel.policy] : []),
    ...(r.sentinel?.evidence?.rule ? [r.sentinel.evidence.rule.version] : []),
    ...(r.sentinel?.evidence?.ucompute ? [r.sentinel.evidence.ucompute.version] : []),
  ]);

/** Reports from fresh players about fresh players until both S-01 arms are on the desk (each report is one hash; 12 tries miss an arm about once in 2,000). */
async function bothArms(): Promise<{ shown: contracts.StaffReport; held: contracts.StaffReport }> {
  for (let i = 0; i < 12; i++) {
    const target = await signIn(world, `target${i}`);
    const reporters = await Promise.all(['r1', 'r2', 'r3'].map((r) => signIn(world, `${r}x${i}`)));
    // Three open reports about one player: a flag on its own (SENTINEL_REPORTS).
    for (const r of reporters) expect((await report(r, 'player', target.handle)).status).toBe(202);
    const list = await reports(mod);
    const shown = list.find((r) => r.sentinel?.shown);
    const held = list.find((r) => r.sentinel && !r.sentinel.shown);
    if (shown && held) return { shown, held };
  }
  throw new Error('no report landed in one of the arms');
}

describe('the staff desk', () => {
  it('returns every report with a Sentinel suggestion whose policy version is stored, and holds the verdict back in S-01\'s held arm', async () => {
    const { shown, held } = await bothArms();
    const list = await reports(mod);
    expect(list.length).toBeGreaterThan(0);
    // The milestone's test: every suggestion the desk returns resolves to an existing policy version.
    expect(list.every((r) => r.sentinel !== undefined)).toBe(true);
    expect(await unresolved(versionsIn(list))).toEqual([]);
    expect(shown.sentinel?.policy).toMatch(/^sentinel@[0-9a-f]{12}$/);
    for (const r of list) expect(r.sentinel?.shown).toBe(contracts.sentinelArm(r.id) === 'shown');

    // Shown: the verdict, why, and evidence as ids (the three open reports about the same player).
    expect(shown.sentinel).toMatchObject({ verdict: 'flag', why: ['3 open reports about it.'], evidence: { rule: null, ucompute: null, upheld: [] } });
    expect(shown.sentinel?.evidence?.reports).toHaveLength(3);
    expect(shown.sentinel?.evidence?.reports).toContain(shown.id);
    // Held back: the version only.
    expect(held.sentinel).toEqual({ id: held.sentinel?.id, policy: shown.sentinel?.policy, shown: false });

    // Each suggestion is stored once per evidence: reading the desk again adds nothing.
    const before = await prisma.moderationSuggestion.count();
    await reports(mod);
    expect(await prisma.moderationSuggestion.count()).toBe(before);
  });

  it('records the Sentinel suggestion and the arm with the staff decision, and a closed report keeps its stored suggestion', async () => {
    const { shown } = await bothArms();
    expect((await call(world, mod, 'POST', `/api/v1/staff/reports/${shown.id}`, { status: 'resolved' })).status).toBe(200);
    const action = await prisma.staffAction.findFirstOrThrow({ where: { action: 'report.resolve', targetId: shown.id } });
    expect((action.details as { sentinel: unknown }).sentinel).toEqual({ suggestion: shown.sentinel?.id, policy: shown.sentinel?.policy, verdict: 'flag', shown: true, seen: true });
    // The thing as the moderator judged it goes on the record too, without its status.
    expect((action.details as { judged: unknown }).judged).toEqual({ target: shown.target, label: shown.label, card: shown.card });

    // A closed report shows its suggestion's version only: no list shows a decided report's verdict.
    const closed = await reports(mod, 'resolved');
    expect(closed.find((r) => r.id === shown.id)?.sentinel).toEqual({ id: shown.sentinel?.id, policy: shown.sentinel?.policy, shown: false });
    expect(await unresolved(versionsIn(closed))).toEqual([]);
    // The other open reports about that player now point at an upheld one.
    const open = (await reports(mod)).find((r) => r.target === shown.target && r.sentinel?.shown);
    if (open) expect(open.sentinel?.evidence?.upheld).toEqual([shown.id]);
  });

  it('points at the pre-screen flag by its stored suggestion and version, and the rule a renamed thing breaks', async () => {
    const ana = await signIn(world, 'ana');
    expect((await call(world, ana, 'PATCH', '/api/v1/account', { handle: 'zzflag_ana' })).status).toBe(200);
    const flag = await prisma.moderationSuggestion.findFirstOrThrow({ where: { source: 'ucompute' } });
    expect(flag).toMatchObject({ verdict: 'flag', subjectType: 'player', subjectId: ana.userId, evidence: { category: 'spam' }, shown: null });
    expect(flag.policyVersion).toMatch(/^prescreen@[0-9a-f]{12}$/);
    expect(flag.reportId).not.toBeNull();
    // No name anywhere in what is stored.
    expect(JSON.stringify(flag)).not.toContain('zzflag');

    const [auto] = await reports(mod);
    expect(auto?.id).toBe(flag.reportId);
    const stored = await prisma.moderationSuggestion.findFirstOrThrow({ where: { source: 'sentinel', reportId: flag.reportId } });
    expect(stored.verdict).toBe('flag');
    expect(stored.evidence).toMatchObject({ ucompute: { suggestion: flag.id, category: 'spam', version: flag.policyVersion }, rule: null });
    expect(await unresolved(versionsIn([auto as contracts.StaffReport]))).toEqual([]);

    // A rule added after a name was saved: the current name breaks it now (here, written straight in, as an old row would be).
    await prisma.user.update({ where: { id: ana.userId }, data: { publicHandle: 'staff', handleKey: 'staff' } });
    await reports(mod);
    // The evidence changed, so a new suggestion is stored beside the old one, which stays as it was.
    const rows = await prisma.moderationSuggestion.findMany({ where: { source: 'sentinel', reportId: flag.reportId } });
    expect(rows.map((r) => (r.evidence as { rule: unknown }).rule)).toEqual(expect.arrayContaining([null, { id: 'reserved', version: await policyId('names') }]));
    expect(rows).toHaveLength(2);
  });

  it('stores a pre-screen refusal with its version and no subject, and never the name', async () => {
    const ana = await signIn(world, 'ana');
    expect((await call(world, ana, 'PATCH', '/api/v1/account', { handle: 'zzbad_ana' })).status).toBe(422);
    const refusal = await prisma.moderationSuggestion.findFirstOrThrow({ where: { source: 'ucompute', verdict: 'refuse' } });
    expect(refusal).toMatchObject({ subjectType: null, subjectId: null, reportId: null, evidence: { kind: 'handle', category: 'harassment' } });
    expect(await unresolved([refusal.policyVersion])).toEqual([]);
    expect(JSON.stringify(refusal)).not.toContain('zzbad');
  });
});

describe('every report on every list of the staff desk', () => {
  it('resolves to a stored policy version: closed before any desk read, closed by a guild action, and decided before Sentinel', async () => {
    const reporter = await signIn(world, 'rita');
    const target = await signIn(world, 'tom');
    // Closed before the desk ever listed it: Sentinel triages it at the decision.
    expect((await report(reporter, 'player', target.handle)).status).toBe(202);
    const early = await prisma.contentReport.findFirstOrThrow({ where: { targetId: target.userId } });
    expect((await call(world, mod, 'POST', `/api/v1/staff/reports/${early.id}`, { status: 'dismissed' })).status).toBe(200);
    const record = await prisma.staffAction.findFirstOrThrow({ where: { action: 'report.dismiss', targetId: early.id } });
    expect(record.details).toMatchObject({ sentinel: { policy: await policyId('sentinel'), shown: contracts.sentinelArm(early.id) === 'shown', seen: false } });

    // Closed by suspending the guild it is about: one decision record per report, the guild as it was.
    const owner = await signIn(world, 'olga');
    await give(owner, 100);
    const guild = await call<{ slug: string }>(world, owner, 'POST', '/api/v1/guilds', { name: 'Night Owls', tag: 'OWL' });
    expect(guild.status, guild.raw).toBe(201);
    expect((await report(reporter, 'guild', guild.body.slug)).status).toBe(202);
    const aboutGuild = await prisma.contentReport.findFirstOrThrow({ where: { targetType: 'guild' } });
    expect((await call(world, mod, 'POST', `/api/v1/staff/guilds/${guild.body.slug}/suspend`, { reason: 'Under review.' })).status).toBe(200);
    const byGuild = await prisma.staffAction.findFirstOrThrow({ where: { action: 'report.resolve', targetId: aboutGuild.id } });
    expect(byGuild.details).toMatchObject({ via: 'guild.suspend', sentinel: { policy: await policyId('sentinel'), seen: false }, judged: { label: 'Night Owls', guild: { name: 'Night Owls', tag: 'OWL' } } });
    expect((byGuild.details as { judged: { guild: object } }).judged.guild).not.toHaveProperty('status');

    // Decided before Sentinel existed (written straight in, as an old row is): the legacy version.
    const old = await prisma.contentReport.create({
      data: { tenantId: TENANT_ID, reporterUserId: reporter.userId, targetType: 'player', targetId: owner.userId, reason: 'spam', status: 'resolved', resolvedByUserId: mod.userId, resolvedAt: new Date() },
    });

    const lists = [...(await reports(mod)), ...(await reports(mod, 'resolved')), ...(await reports(mod, 'dismissed'))];
    expect(lists.map((r) => r.id)).toEqual(expect.arrayContaining([early.id, aboutGuild.id, old.id]));
    // The milestone's test, on every list: each report carries a version, and every one is stored.
    for (const r of lists) expect(r.sentinel?.policy, r.id).toBeTruthy();
    expect(await unresolved(versionsIn(lists))).toEqual([]);
    expect(lists.find((r) => r.id === old.id)?.sentinel).toEqual({ policy: LEGACY_REPORTS.id, shown: false });
    expect(lists.find((r) => r.id === early.id)?.sentinel?.policy).toBe(await policyId('sentinel'));
    expect(lists.find((r) => r.id === aboutGuild.id)?.sentinel?.policy).toBe(await policyId('sentinel'));
  });
});

describe('the database', () => {
  it('refuses a suggestion without a policy version, or with one that is not stored', async () => {
    const base = { tenantId: TENANT_ID, source: 'sentinel', verdict: 'clear', reportId: 'r', evidence: {}, shown: true, createdAt: new Date() };
    await expect(prisma.$executeRaw`INSERT INTO moderation_suggestions (id, tenant_id, source, verdict, report_id, evidence, shown, created_at) VALUES ('s1', ${TENANT_ID}, 'sentinel', 'clear', 'r', '{}', true, now())`).rejects.toThrow(/policy_version/);
    await expect(prisma.moderationSuggestion.create({ data: { ...base, policyVersion: 'sentinel@000000000000' } })).rejects.toThrow();
    await expect(prisma.moderationSuggestion.create({ data: { ...base, policyVersion: await policyId('sentinel') } })).resolves.toBeTruthy();
  });

  it('refuses a decision with no policy version or an unknown one', async () => {
    const ana = await signIn(world, 'ana');
    const row = { tenantId: TENANT_ID, userId: ana.userId, surface: 'home', policy: 'baseline-1', action: 'none', candidates: [], now: new Date() };
    await expect(platformRepo.decisions.record({ ...row, policyVersions: [] })).rejects.toThrow(/policy version/);
    await expect(platformRepo.decisions.record({ ...row, policyVersions: [await policyId('next-baseline'), 'pulse@000000000000'] })).rejects.toThrow(/policy version/);
    await expect(platformRepo.decisions.record({ ...row, policyVersions: [await policyId('next-baseline')] })).resolves.toBeTruthy();
    // Left out, the versions default to the legacy one, which covers only the policies it names.
    await expect(prisma.$executeRaw`INSERT INTO decisions (id, tenant_id, user_id, surface, policy, action, candidates, created_at) VALUES ('d9', ${TENANT_ID}, ${ana.userId}, 'home', 'baseline-9', 'none', '[]', now())`).rejects.toThrow(/legacy/);
    await expect(prisma.$executeRaw`INSERT INTO decisions (id, tenant_id, user_id, surface, policy, action, candidates, created_at) VALUES ('d1', ${TENANT_ID}, ${ana.userId}, 'home', 'baseline-1', 'none', '[]', now())`).resolves.toBe(1);
  });

  it('never changes or removes a policy version or a suggestion', async () => {
    const id = await policyId('pulse');
    await expect(prisma.policyVersion.update({ where: { id }, data: { content: {} } })).rejects.toThrow(/append-only/);
    await expect(prisma.policyVersion.delete({ where: { id } })).rejects.toThrow(/append-only/);
    await expect(prisma.$executeRawUnsafe('TRUNCATE "policy_versions" CASCADE')).rejects.toThrow(/append-only/);
    await bothArms();
    const s = await prisma.moderationSuggestion.findFirstOrThrow();
    await expect(prisma.moderationSuggestion.update({ where: { id: s.id }, data: { verdict: 'clear' } })).rejects.toThrow(/append-only/);
    await expect(prisma.moderationSuggestion.delete({ where: { id: s.id } })).rejects.toThrow(/append-only/);
    await expect(prisma.$executeRawUnsafe('TRUNCATE "moderation_suggestions"')).rejects.toThrow(/append-only/);
  });
});

describe('decisions', () => {
  it('store the versions that produced them, and the staff Growth panel shows only stored versions', async () => {
    const ana = await signIn(world, 'ana');
    const res = await call<contracts.NextResponse>(world, ana, 'POST', '/api/v1/next', {});
    expect(res.status, res.raw).toBe(200);
    const stored = await prisma.decision.findUniqueOrThrow({ where: { id: res.body.decisionId } });
    expect(stored.policyVersions).toEqual([await policyId('next-baseline')]);

    const growth = await call<contracts.StaffGrowthResponse>(world, admin, 'GET', '/api/v1/staff/growth');
    expect(growth.status, growth.raw).toBe(200);
    expect(growth.body.nextCard.length).toBeGreaterThan(0);
    for (const row of growth.body.nextCard) expect(row.policies.length, row.action).toBeGreaterThan(0);
    expect(await unresolved(growth.body.nextCard.flatMap((r) => r.policies))).toEqual([]);
    // Every decision in the table, whatever wrote it, resolves.
    const all = await prisma.decision.findMany({ select: { policyVersions: true } });
    expect(all.every((d) => d.policyVersions.length > 0)).toBe(true);
    expect(await unresolved(all.flatMap((d) => d.policyVersions))).toEqual([]);
  });
});

describe("S-01's second look and read", () => {
  it('lets an admin who did not decide a report label it once, blind, and the read counts agreement per arm', async () => {
    const { shown, held } = await bothArms();
    // Cleo, an admin, saw both while they were open.
    const cleo = await signIn(world, 'cleo');
    await promote(cleo, 'admin');
    await reports(cleo);
    // Staff uphold the shown one and dismiss the held one.
    expect((await call(world, mod, 'POST', `/api/v1/staff/reports/${shown.id}`, { status: 'resolved' })).status).toBe(200);
    expect((await call(world, admin, 'POST', `/api/v1/staff/reports/${held.id}`, { status: 'dismissed' })).status).toBe(200);

    // Cleo saw both while open: neither is in her queue, though both are in Ada's (who decided only the held one).
    const cleoQueue = await call<contracts.StaffReportsResponse>(world, cleo, 'GET', '/api/v1/staff/second-look');
    expect(cleoQueue.body.reports.map((r) => r.id)).not.toContain(shown.id);
    expect(cleoQueue.body.reports.map((r) => r.id)).not.toContain(held.id);
    // Moderators cannot give second looks.
    expect((await call(world, mod, 'GET', '/api/v1/staff/second-look')).status).toBe(403);
    const queue = await call<contracts.StaffReportsResponse>(world, admin, 'GET', '/api/v1/staff/second-look');
    expect(queue.status).toBe(200);
    const ids = queue.body.reports.map((r) => r.id);
    expect(ids).toContain(shown.id);
    // Never the admin's own decision, and blind: no Sentinel suggestion on it.
    expect(ids).not.toContain(held.id);
    expect(queue.body.reports.every((r) => r.sentinel === undefined)).toBe(true);

    expect((await call(world, admin, 'POST', `/api/v1/staff/second-look/${held.id}`, { look: 'fine' })).status).toBe(409);
    expect((await call(world, cleo, 'POST', `/api/v1/staff/second-look/${shown.id}`, { look: 'breaks' })).status).toBe(409);
    expect((await call(world, admin, 'POST', `/api/v1/staff/second-look/${shown.id}`, { look: 'maybe' })).status).toBe(422);
    expect((await call(world, admin, 'POST', `/api/v1/staff/second-look/${shown.id}`, { look: 'breaks' })).status).toBe(200);
    expect((await call(world, dean, 'POST', `/api/v1/staff/second-look/${shown.id}`, { look: 'fine' })).status).toBe(409);
    expect((await call(world, dean, 'POST', `/api/v1/staff/second-look/${held.id}`, { look: 'breaks' })).status).toBe(200);
    expect((await call(world, dean, 'POST', '/api/v1/staff/second-look/nope', { look: 'breaks' })).status).toBe(404);

    // Shown: staff upheld, second look says it breaks: agree. Held: staff dismissed, second look says it breaks: disagree.
    expect(await platformRepo.sentinel.read(TENANT_ID)).toEqual([
      { arm: 'held', adjudicated: 1, agree: 0, cleared: 0, agreeCleared: 0, flagged: 1, flagRight: 1 },
      { arm: 'shown', adjudicated: 1, agree: 1, cleared: 0, agreeCleared: 0, flagged: 1, flagRight: 1 },
    ]);
  });

  it('shows the thing as staff judged it, with no status, not what it became after the decision', async () => {
    const reporter = await signIn(world, 'rita');
    const owner = await signIn(world, 'olga');
    await give(owner, 100);
    const guild = await call<{ slug: string }>(world, owner, 'POST', '/api/v1/guilds', { name: 'Night Owls', tag: 'OWL' });
    expect(guild.status, guild.raw).toBe(201);
    expect((await report(reporter, 'guild', guild.body.slug, 'name')).status).toBe(202);
    const target = await signIn(world, 'tom');
    expect((await report(reporter, 'player', target.handle, 'name')).status).toBe(202);
    expect((await call(world, mod, 'POST', `/api/v1/staff/guilds/${guild.body.slug}/suspend`, { reason: 'Rename it.' })).status).toBe(200);
    const aboutPlayer = await prisma.contentReport.findFirstOrThrow({ where: { targetType: 'player', targetId: target.userId } });
    expect((await call(world, mod, 'POST', `/api/v1/staff/reports/${aboutPlayer.id}`, { status: 'resolved' })).status).toBe(200);
    // Upheld, the player renames.
    expect((await call(world, target, 'PATCH', '/api/v1/account', { handle: 'tom_renamed' })).status).toBe(200);

    const queue = await call<contracts.StaffReportsResponse>(world, admin, 'GET', '/api/v1/staff/second-look');
    expect(queue.status, queue.raw).toBe(200);
    const g = queue.body.reports.find((r) => r.targetType === 'guild');
    const p = queue.body.reports.find((r) => r.id === aboutPlayer.id);
    // The suspension does not show: no status anywhere.
    expect(g?.guild).toEqual({ name: 'Night Owls', tag: 'OWL' });
    expect(JSON.stringify(queue.body)).not.toContain('suspended');
    // The handle staff judged, not the new one.
    expect(p?.card?.handle).toBe(target.handle);
    expect(p?.label).toBe(`@${target.handle}`);
    expect(JSON.stringify(queue.body)).not.toContain('tom_renamed');
    expect(queue.body.reports.every((r) => r.sentinel === undefined)).toBe(true);
  });

  it('takes one second look per report when two admins answer at the same moment', async () => {
    const { shown } = await bothArms();
    expect((await call(world, mod, 'POST', `/api/v1/staff/reports/${shown.id}`, { status: 'resolved' })).status).toBe(200);
    const results = await Promise.all([admin, dean].map((a) => call(world, a, 'POST', `/api/v1/staff/second-look/${shown.id}`, { look: 'breaks' })));
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(await prisma.staffAction.count({ where: { action: 'report.second_look', targetId: shown.id } })).toBe(1);
  });
});
