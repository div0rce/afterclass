// apps/ops-mcp against a real, migrated Postgres, connected as the ops login role that
// deploy/sql/ops-readonly-role.sql creates: each tool's numbers, that nothing returned names a
// person, that load-test accounts are left out, and that the role can read the views and nothing else.
//
// Run against a throwaway database only (docs/OPERATIONS.md §9b has the commands). The test creates
// a uniquely named copy of the role, and drops it afterwards.
import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createPlatformRepository, createPrismaClient, type PrismaClient } from '@quad/db';
import { handle } from './server.js';
import { TOOLS, type ToolDeps } from './tools.js';

const DATABASE_URL = process.env['DATABASE_URL'] ?? 'postgresql://quad:quad@127.0.0.1:5432/quad';
const NOW = new Date('2026-12-06T12:00:00Z'); // a Sunday
const ROLE = `ops_test_${randomBytes(4).toString('hex')}`;
const PASSWORD = randomBytes(12).toString('hex');

const owner = createPrismaClient({ connectionString: DATABASE_URL });
let ops: PrismaClient;
let deps: ToolDeps;
let addedSynthetic = false;

/** Every identifier the seed creates. None may appear in any tool's output. */
const secrets: string[] = [];

async function account(tenantId: string, name: string, createdAt: string, extra: { source?: string; campaign?: string } = {}) {
  const user = await owner.user.create({
    data: {
      email: `${name}@example.edu`, publicHandle: `${name}_handle`, handleKey: `${name}_handle`, referralCode: `${name.toUpperCase()}C0DE1`,
      status: 'active', createdAt: new Date(createdAt), signupSource: extra.source ?? null, signupCampaign: extra.campaign ?? null,
    },
  });
  await owner.membership.create({ data: { tenantId, userId: user.id, role: 'player', status: 'active', createdAt: new Date(createdAt) } });
  secrets.push(user.id, user.email, `${name}_handle`, `${name.toUpperCase()}C0DE1`);
  return user.id;
}

async function play(userId: string, tenantId: string, firstAt: string, days: string[]) {
  await owner.$executeRaw`INSERT INTO game_participation (user_id, game_id, instance_id, tenant_id, first_at, last_at) VALUES (${userId}, 'quad', 'c1', ${tenantId}, ${new Date(firstAt)}, ${new Date(firstAt)})`;
  for (const day of days) await owner.$executeRaw`INSERT INTO game_days (user_id, game_id, day, tenant_id) VALUES (${userId}, 'quad', ${day}::date, ${tenantId})`;
}

const call = async (name: string, args: Record<string, unknown> = {}) => {
  const res = (await handle(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }), TOOLS, deps)) as {
    result: { content: Array<{ text: string }>; isError: boolean };
  };
  expect(res.result.isError).toBe(false);
  return { raw: res.result.content[0]!.text, json: JSON.parse(res.result.content[0]!.text) as Record<string, any> }; // eslint-disable-line @typescript-eslint/no-explicit-any
};
const share = (r: { k: number; n: number }) => [r.k, r.n];

beforeAll(async () => {
  // The cascade reaches the append-only pixel log; its guard triggers are lifted for the wipe only.
  await owner.$executeRawUnsafe('ALTER TABLE "pixel_events" DISABLE TRIGGER USER');
  await owner.$executeRawUnsafe('ALTER TABLE "moderation_actions" DISABLE TRIGGER USER');
  await owner.$executeRawUnsafe('TRUNCATE TABLE "User", "Tenant", "daily_counters" CASCADE');
  await owner.$executeRawUnsafe('ALTER TABLE "pixel_events" ENABLE TRIGGER USER');
  await owner.$executeRawUnsafe('ALTER TABLE "moderation_actions" ENABLE TRIGGER USER');
  // Load-test accounts (docs/TESTING.md) carry "isSynthetic". On a schema from before that migration
  // the test adds the column for itself and takes it away after, so the migration still applies later.
  const [has] = await owner.$queryRaw<Array<{ n: number }>>`
    SELECT count(*)::int AS n FROM information_schema.columns WHERE table_name = 'User' AND column_name = 'isSynthetic'`;
  addedSynthetic = has?.n === 0;
  if (addedSynthetic) await owner.$executeRawUnsafe('ALTER TABLE "User" ADD COLUMN "isSynthetic" BOOLEAN NOT NULL DEFAULT false');
  await owner.tenant.createMany({ data: [{ id: 'ten_a', slug: 'alpha', publicTitle: 'Alpha U', status: 'active' }, { id: 'ten_b', slug: 'beta', publicTitle: 'Beta U', status: 'active' }] });

  const ana = await account('ten_a', 'ana', '2026-11-10T09:00:00Z', { source: 'instagram', campaign: 'launch' });
  await play(ana, 'ten_a', '2026-11-10T10:00:00Z', ['2026-11-11', '2026-11-17']); // back on day 1 and day 7
  const ben = await account('ten_a', 'ben', '2026-11-20T09:00:00Z');
  await owner.$executeRaw`INSERT INTO platform_referrals (id, referrer_user_id, referred_user_id) VALUES ('ref1', ${ana}, ${ben})`;
  secrets.push('ref1');
  await play(ben, 'ten_a', '2026-11-20T10:00:00Z', ['2026-11-27']); // back on day 7
  await account('ten_b', 'cal', '2026-12-01T09:00:00Z'); // signed up, never played; day 7 not over yet
  const syn = await account('ten_a', 'loadbot', '2026-11-20T09:00:00Z', { source: 'instagram' });
  await play(syn, 'ten_a', '2026-11-20T10:00:00Z', ['2026-11-21', '2026-11-27']);
  await owner.$executeRaw`UPDATE "User" SET "isSynthetic" = true WHERE id = ${syn}`;
  await account('ten_a', 'old', '2026-10-01T09:00:00Z'); // before a 4-week window

  await owner.dailyCounter.createMany({
    data: [
      { day: new Date('2026-11-10'), tenantId: '', metric: 'visit', key: 'instagram/social/launch', n: 5 },
      { day: new Date('2026-11-20'), tenantId: '', metric: 'visit', key: 'direct', n: 3 },
      { day: new Date('2026-11-20'), tenantId: 'ten_a', metric: 'invite_open', key: 'ANAC0DE1', n: 4 },
      { day: new Date('2026-11-20'), tenantId: 'ten_a', metric: 'invite_open', key: 'BENC0DE1', n: 2 },
    ],
  });

  // The role exactly as the operator makes it, under a name of its own.
  const script = await readFile(fileURLToPath(new URL('../../../deploy/sql/ops-readonly-role.sql', import.meta.url)), 'utf8');
  const admin = new pg.Client({ connectionString: DATABASE_URL });
  await admin.connect();
  await admin.query(script.replaceAll('afterclass_ops', ROLE)); // one simple-protocol query, as psql -f sends it
  await admin.end();
  await owner.$executeRawUnsafe(`ALTER ROLE ${ROLE} PASSWORD '${PASSWORD}'`);
  const url = new URL(DATABASE_URL);
  url.username = ROLE;
  url.password = PASSWORD;
  ops = createPrismaClient({ connectionString: url.toString() });

  deps = {
    growth: createPlatformRepository(ops).growth,
    fetch,
    now: () => NOW,
    experimentsPath: fileURLToPath(new URL('../../../docs/EXPERIMENTS.md', import.meta.url)),
    readyzUrl: 'http://127.0.0.1:9/readyz',
    statusUrl: 'http://127.0.0.1:9/json',
  };
});

afterAll(async () => {
  if (ops) {
    await ops.$disconnect();
    await owner.$executeRawUnsafe(`DROP OWNED BY ${ROLE}`);
    await owner.$executeRawUnsafe(`DROP ROLE IF EXISTS ${ROLE}`);
  }
  if (addedSynthetic) await owner.$executeRawUnsafe('ALTER TABLE "User" DROP COLUMN "isSynthetic"');
  await owner.$disconnect();
});

describe('the ops tools, as the ops role', () => {
  it('growth_funnel: the funnel and cohorts, leaving out load-test accounts', async () => {
    const { json } = await call('growth_funnel', { weeks: 4 });
    expect(json['since']).toBe('2026-11-09');
    const f = json['funnel'];
    expect(f.visits).toBe(8);
    expect(f.signups).toBe(3); // ana, ben, cal; not the load-test account, not the one before the window
    expect(share(f.played)).toEqual([2, 3]);
    expect(share(f.d1)).toEqual([1, 3]);
    expect(share(f.d7)).toEqual([2, 2]); // cal's day 7 has not ended
    expect(share(f.d30)).toEqual([0, 0]);
    expect(json['cohorts'].map((c: { week: string; signups: number }) => [c.week, c.signups])).toEqual([['2026-11-30', 1], ['2026-11-16', 1], ['2026-11-09', 1]]);
  });

  it('growth_funnel for one campus has no visits', async () => {
    const { json } = await call('growth_funnel', { weeks: 4, campus: 'ten_b' });
    expect(json['funnel']).toMatchObject({ visits: null, signups: 1 });
  });

  it('growth_sources: invite, campaign tags, else direct', async () => {
    const { json } = await call('growth_sources', { weeks: 4 });
    expect(json['sources'].map((s: { source: string; signups: number }) => [s.source, s.signups])).toEqual([['direct', 1], ['instagram / launch', 1], ['invite', 1]]);
  });

  it('invite_performance: opens summed over every link, sign-ups and play through a link', async () => {
    const { json } = await call('invite_performance', { weeks: 4 });
    expect(json['invites']).toMatchObject({ opens: 6, signups: 1 });
    expect(share(json['invites'].played)).toEqual([1, 1]);
    expect(share(json['invites'].referred.d7)).toEqual([1, 1]);
  });

  it('daily_counters: per day, invite opens with no code', async () => {
    const { json } = await call('daily_counters', { days: 30, campus: 'ten_a' });
    expect(json['rows']).toEqual([{ day: '2026-11-20', tenantId: 'ten_a', metric: 'invite_open', key: null, n: 6, links: 2 }]);
    const visits = await call('daily_counters', { days: 30, metric: 'visit' });
    expect(visits.json['rows'].map((r: { day: string; key: string; n: number }) => [r.day, r.key, r.n])).toEqual([['2026-11-20', 'direct', 3], ['2026-11-10', 'instagram/social/launch', 5]]);
  });

  it('campuses and experiments', async () => {
    expect((await call('campuses')).json).toEqual([{ id: 'ten_a', title: 'Alpha U' }, { id: 'ten_b', title: 'Beta U' }]);
    const g02 = (await call('experiments', { id: 'G-02' })).json as unknown as Array<{ id: string; grade: string }>;
    expect(g02).toHaveLength(1);
    expect(g02[0]!.grade).toBe('E2');
  });

  it('live_health reports an unreachable check as down instead of failing', async () => {
    const { json } = await call('live_health');
    expect(json['readyz']).toMatchObject({ ok: false, status: null });
    expect(json['status']).toMatchObject({ ok: false, status: null });
  });

  it('never returns an id, email, handle or invite code', async () => {
    const outputs = await Promise.all([
      call('campuses'), call('growth_funnel', { weeks: 52 }), call('growth_sources', { weeks: 52 }), call('invite_performance', { weeks: 52 }),
      call('daily_counters', { days: 366 }), call('growth_funnel', { weeks: 52, campus: 'ten_a' }),
    ]);
    const all = outputs.map((o) => o.raw).join('\n');
    expect(secrets.length).toBeGreaterThan(10);
    for (const s of secrets) expect(all).not.toContain(s);
    expect(all).not.toMatch(/@/);
  });
});

describe('the ops role', () => {
  it('reads the views, and no table', async () => {
    await expect(ops.$queryRawUnsafe('SELECT count(*) FROM ops_signups')).resolves.toBeDefined();
    for (const table of ['"User"', 'daily_counters', 'platform_referrals', '"Membership"', '"Tenant"']) {
      await expect(ops.$queryRawUnsafe(`SELECT 1 FROM ${table} LIMIT 1`)).rejects.toThrow(/permission denied/);
    }
  });

  it('cannot write, even to what it can read', async () => {
    await expect(ops.$executeRawUnsafe(`INSERT INTO daily_counters (day, metric) VALUES ('2026-12-06', 'visit')`)).rejects.toThrow(/read-only|permission denied/);
    await expect(ops.$executeRawUnsafe('CREATE TABLE ops_scratch (x int)')).rejects.toThrow(/read-only|permission denied/);
    expect(await ops.$queryRawUnsafe('SHOW default_transaction_read_only')).toEqual([{ default_transaction_read_only: 'on' }]);
  });

  it('the views have no column that could hold a person', async () => {
    const cols = await owner.$queryRaw<Array<{ table_name: string; column_name: string }>>`
      SELECT table_name, column_name FROM information_schema.columns WHERE table_name IN ('ops_signups', 'ops_daily_counters', 'ops_campuses') ORDER BY table_name, ordinal_position`;
    expect(cols.map((c) => `${c.table_name}.${c.column_name}`)).toEqual([
      'ops_campuses.id', 'ops_campuses.title',
      'ops_daily_counters.day', 'ops_daily_counters.tenant_id', 'ops_daily_counters.metric', 'ops_daily_counters.key', 'ops_daily_counters.n', 'ops_daily_counters.links',
      'ops_signups.tenant_id', 'ops_signups.created_at', 'ops_signups.source', 'ops_signups.campaign', 'ops_signups.referred', 'ops_signups.first_play_at', 'ops_signups.returned',
    ]);
  });
});
