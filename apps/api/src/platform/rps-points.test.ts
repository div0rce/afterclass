// Prediction points have no value (ADR-0027, docs/RPS.md §7). This is the structural proof that the
// forbidden paths are absent: it reads the shipped source, the schema and the migrations, and fails if
// any of them gains a way to move points between accounts, credit them from a payment, or turn them
// into tickets, money or items. Points are not stored anywhere: they are the count of right calls.
//
// Each rule is mutation-checked below: the same check run on a copy of the source with one forbidden
// path planted must fail, so a rule that has quietly stopped matching anything cannot pass unnoticed.
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { code } from '../../../../scripts/check-meta.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..');
type Files = ReadonlyMap<string, string>;

/** Every shipped source file (apps/ and packages/, no tests, no generated client), the schema and the migrations. */
function repoFiles(): Map<string, string> {
  const out = new Map<string, string>();
  const walk = (dir: string): void => {
    for (const d of readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
      const rel = path.posix.join(dir, d.name);
      if (['node_modules', 'dist', '.next', 'generated', '__tests__'].includes(d.name)) continue;
      if (d.isDirectory()) walk(rel);
      else if (/\.(tsx?|sql|prisma)$/.test(d.name) && !/\.test\.tsx?$/.test(d.name)) out.set(rel, readFileSync(path.join(ROOT, rel), 'utf8'));
    }
  };
  walk('apps');
  walk('packages');
  return out;
}

const SCHEMA = 'packages/db/prisma/schema.prisma';
const PLAY = 'apps/api/src/platform/play.ts';
const INVITES = 'apps/api/src/platform/invites.ts';
const ACHIEVEMENTS = 'apps/api/src/platform/achievements.ts';

/** The only routes that touch RPS at all. A transfer, gift, purchase or redemption route is not one of them. */
export const RPS_ROUTES = [
  "get '/api/v1/rps'",
  "get '/api/v1/rps/predictions'",
  "get '/api/v1/rps/tournaments/:id'",
  'post `/api/v1/rps/tournaments/:id/${path}`',
  "post '/api/v1/rps/matches/:id/commit'",
  "post '/api/v1/rps/matches/:id/reveal'",
  "post '/api/v1/rps/matches/:id/forfeit'",
  "post '/api/v1/rps/matches/:id/predict'",
  "get '/api/v1/rps/tournaments/:id/stream'",
  "post '/api/v1/staff/rps/tournaments'",
  "post '/api/v1/staff/rps/tournaments/:id/start'",
];

/** The prediction model's columns: a pick and whether it came true. No amount of anything. */
const PREDICTION_FIELDS = ['matchId', 'userId', 'tenantId', 'pick', 'correct', 'createdAt', 'match', 'user'];

/** Every way shipped code may write a prediction row: insert your own pick, and settle it right or wrong. */
const WRITES_ALLOWED = [/^INSERT INTO rps_predictions \(match_id, user_id, tenant_id, pick\) VALUES/, /^UPDATE rps_predictions SET correct = \(pick = \$\{s\.winnerSeat\}\) WHERE match_id = \$\{s\.matchId\} AND correct IS NULL$/];

/** What turns something into tickets, money or items, or reads a payment. */
const VALUE = /\b(economy\.apply|applyLedger|grantItem|lockWallets|economy\.(?:purchase|grant|refund)|stripe|checkout|ledger_entries|ledgerEntry|LedgerInput|inventory|marketListing|redeem)\b/i;

/** Mentions of predictions or their points in code (comments removed). */
const PREDICTIONS = /\b(rps_predictions|rpsPrediction|PredictionRecord|rps\.record|repo\.rps\.(?:record|picks))\b/;

/**
 * Exported top-level API functions that read predictions, directly or through another such function:
 * name → file. The repository is reached as `repo.rps.*`, which PREDICTIONS already names, so its own
 * factory is not a wrapper (else everything that builds the repository would be one).
 */
function predictionWrappers(files: Files): Map<string, string> {
  const chunks: Array<{ name: string; file: string; body: string }> = [];
  for (const [file, text] of files) {
    if (!/^apps\/api\/src\/.*\.ts$/.test(file)) continue;
    for (const body of code(text).split(/\n(?=export\s)/)) {
      const name = /^export\s+(?:default\s+)?(?:async\s+)?(?:function\*?|const|let)\s+(\w+)/.exec(body)?.[1];
      if (name && !/\bapp\.(get|post|put|patch|delete)\(|FastifyPluginAsync/.test(body)) chunks.push({ name, file, body });
    }
  }
  const found = new Map<string, string>();
  for (let grew = true; grew; ) {
    grew = false;
    for (const c of chunks) {
      if (found.has(c.name)) continue;
      if (PREDICTIONS.test(c.body) || [...found.keys()].some((n) => n !== c.name && new RegExp(`\\b${n}\\s*\\(`).test(c.body))) {
        found.set(c.name, c.file);
        grew = true;
      }
    }
  }
  return found;
}

export function violations(files: Files): string[] {
  const problems: string[] = [];
  // 1. No route outside the list touches RPS or predictions, and the list has no transfer, buy or redeem.
  for (const [file, text] of files) {
    if (!file.startsWith('apps/api/src/')) continue;
    for (const m of code(text).matchAll(/\bapp\.(get|post|put|patch|delete)\(\s*(['`])([^'`]+)\2/g)) {
      const route = `${m[1]} ${m[2]}${m[3]}${m[2]}`;
      if (/rps|predict|points/i.test(m[3] as string) && !RPS_ROUTES.includes(route)) problems.push(`${file}: route ${route} is not an allowed RPS route`);
    }
  }
  // 2. The prediction model holds a pick and a result, nothing that counts value, and nothing else points at it.
  const schema = files.get(SCHEMA) ?? '';
  const model = /model RpsPrediction \{([\s\S]*?)\n\}/.exec(schema)?.[1];
  if (!model) problems.push(`${SCHEMA}: no RpsPrediction model`);
  else {
    const fields = model.split('\n').map((l) => /^\s*(\w+)\s+\S/.exec(l)?.[1]).filter((f): f is string => !!f && !f.startsWith('@@'));
    for (const f of fields) if (!PREDICTION_FIELDS.includes(f)) problems.push(`${SCHEMA}: RpsPrediction has a field ${f}`);
  }
  for (const m of schema.matchAll(/^model (\w+) \{([\s\S]*?)\n\}/gm)) {
    if (!['User', 'RpsMatch', 'RpsPrediction'].includes(m[1] as string) && /\bRpsPrediction\b/.test(m[2] as string)) problems.push(`${SCHEMA}: ${m[1]} refers to RpsPrediction`);
  }
  for (const [file, text] of files) {
    if (!file.endsWith('.sql')) continue;
    for (const stmt of text.replace(/--.*$/gm, '').split(';')) {
      if (!/rps_predictions/i.test(stmt)) continue;
      if (/\b(amount|balance|points|value|price|cents|tickets)\b/i.test(stmt)) problems.push(`${file}: a migration gives predictions a value column`);
      if (/^\s*(INSERT|UPDATE|DELETE)\b|\bCREATE\s+(OR\s+REPLACE\s+)?TRIGGER\b/i.test(stmt)) problems.push(`${file}: a migration writes predictions`);
    }
  }
  // 3. Shipped code writes a prediction only by inserting your own pick or settling it. No update moves one,
  //    no upsert or bulk write makes one, and Prisma's writers on the model are not used at all.
  for (const [file, text] of files) {
    if (!/\.tsx?$/.test(file)) continue;
    const src = code(text);
    if (/\brpsPrediction\.(create|createMany|update|updateMany|upsert|delete|deleteMany)\b/.test(src)) problems.push(`${file}: writes predictions through the Prisma model`);
    for (const m of src.matchAll(/\b(INSERT\s+INTO|UPDATE|DELETE\s+FROM)\s+rps_predictions\b[^`]*/gi)) {
      const stmt = m[0].replace(/\s+/g, ' ').trim();
      if (!WRITES_ALLOWED.some((re) => re.test(stmt))) problems.push(`${file}: writes predictions with "${stmt.slice(0, 80)}"`);
    }
    // 4. Nothing that reads or writes predictions touches tickets, money, items or payments.
    if (PREDICTIONS.test(src) && VALUE.test(src)) problems.push(`${file}: reads or writes predictions and also touches ${VALUE.exec(src)?.[0]}`);
  }
  // 4b. Nor through a wrapper in another file: an exported function that reads predictions (or calls one
  //     that does), called from a file that touches value. Route plugins are where predictions are served,
  //     not wrappers, and are left out, or every composition root would count.
  const wrappers = predictionWrappers(files);
  for (const [file, text] of files) {
    if (!/\.tsx?$/.test(file)) continue;
    const src = code(text);
    if (!VALUE.test(src)) continue;
    for (const [name, from] of wrappers) if (from !== file && new RegExp(`\\b${name}\\s*\\(`).test(src)) problems.push(`${file}: calls ${name} (reads predictions, ${from}) and also touches ${VALUE.exec(src)?.[0]}`);
  }
  // 5. RPS has no reward of its own: no pay per play, no invite reward, no RPS achievement, and no ledger
  //    kind is RPS's. A finished match is a play like any other game's (ADR-0027 §2.3).
  const pay = /const PAY[\s\S]*?\n\};/.exec(code(files.get(PLAY) ?? ''))?.[0] ?? '';
  if (!pay) problems.push(`${PLAY}: no PAY table`);
  if (/\brps\s*:/.test(pay)) problems.push(`${PLAY}: RPS plays pay tickets`);
  const campaigns = /CAMPAIGNS[\s\S]*?\n\]\);/.exec(code(files.get(INVITES) ?? ''))?.[0] ?? '';
  if (!campaigns) problems.push(`${INVITES}: no CAMPAIGNS table`);
  if (/\[\s*['`]rps['`]/.test(campaigns)) problems.push(`${INVITES}: RPS has an invite reward`);
  const achievements = /const ACHIEVEMENTS[\s\S]*?\n\];/.exec(code(files.get(ACHIEVEMENTS) ?? ''))?.[0] ?? '';
  if (!achievements) problems.push(`${ACHIEVEMENTS}: no ACHIEVEMENTS table`);
  if (/(id|group):\s*['`]rps\b|\bstat:\s*['`](rps|prediction)/i.test(achievements)) problems.push(`${ACHIEVEMENTS}: an RPS or prediction achievement`);
  for (const [file, text] of files) if (/\.tsx?$/.test(file) && /kind:\s*['`]rps[.:]/.test(code(text))) problems.push(`${file}: a ledger kind for RPS`);
  return problems;
}

describe('prediction points have no value', () => {
  const files = repoFiles();

  it('has no route, service or repository path that moves, buys, grants or redeems them', () => {
    expect(files.has('apps/api/src/platform/rps.ts')).toBe(true);
    expect(files.has('packages/db/src/platform/rps.ts')).toBe(true);
    expect(violations(files)).toEqual([]);
  }, 30_000);

  it('fails when any forbidden path is planted (mutation check)', () => {
    const plantAll = (changes: ReadonlyArray<readonly [string, (text: string) => string]>): string[] => {
      const copy = new Map(files);
      for (const [file, change] of changes) {
        const before = copy.get(file);
        if (before === undefined) throw new Error(`no ${file}`);
        const after = change(before);
        if (after === before) throw new Error(`the plant changed nothing in ${file}`);
        copy.set(file, after);
      }
      return violations(copy);
    };
    const plant = (file: string, change: (text: string) => string): string[] => plantAll([[file, change]]);
    const api = 'apps/api/src/platform/rps.ts';
    const db = 'packages/db/src/platform/rps.ts';
    const routes = (extra: string): string => `    app.post('${extra}', writes, async () => undefined);\n`;
    const atRoutes = (t: string, add: string): string => t.replace("    app.get('/api/v1/rps', reads,", `${add}    app.get('/api/v1/rps', reads,`);
    const mutations: Record<string, string[]> = {
      'a transfer route': plant(api, (t) => atRoutes(t, routes('/api/v1/rps/predictions/transfer'))),
      'a route that buys points': plant('apps/api/src/platform/store.ts', (t) => t.replace(/(\n\s*app\.get\()/, `\n    app.post('/api/v1/store/points', async () => undefined);$1`)),
      'a redemption into tickets': plant(api, (t) => t.replace("      return reply.send(await repo.rps.record(account.userId));", "      await repo.economy.apply({ userId: account.userId, delta: (await repo.rps.record(account.userId)).points, kind: 'rps.redeem', idempotencyKey: 'x' });\n      return reply.send(await repo.rps.record(account.userId));")),
      'a points-for-item path': plant(db, (t) => t.replace('  async function record(', '  async function spend(userId: string): Promise<void> {\n    await db.$executeRaw`UPDATE rps_predictions SET correct = NULL WHERE user_id = ${userId}`;\n  }\n\n  async function record(')),
      'moving a prediction to another account': plant(db, (t) => t.replace('UPDATE rps_predictions SET correct = (pick = ${s.winnerSeat})', 'UPDATE rps_predictions SET user_id = ${s.matchId}, correct = (pick = ${s.winnerSeat})')),
      'a Prisma write on predictions': plant(db, (t) => t.replace('const rows = await db.rpsPrediction.findMany(', 'await db.rpsPrediction.updateMany({ data: { correct: true } });\n    const rows = await db.rpsPrediction.findMany(')),
      'a balance column': plant(SCHEMA, (t) => t.replace('  correct   Boolean?\n', '  correct   Boolean?\n  points    Int      @default(0)\n')),
      'a wallet that refers to predictions': plant(SCHEMA, (t) => t.replace('model RpsMatch {', 'model PointWallet {\n  id String @id\n  calls RpsPrediction[]\n}\n\nmodel RpsMatch {')),
      'a migration that hands out points': plant('packages/db/prisma/migrations/20261228090000_rps/migration.sql', (t) => `${t}\nUPDATE "rps_predictions" SET "correct" = true;\n`),
      'a migration that credits points': plant('packages/db/prisma/migrations/20261228090000_rps/migration.sql', (t) => `${t}\nALTER TABLE "rps_predictions" ADD COLUMN "points" INTEGER NOT NULL DEFAULT 0;\n`),
      'tickets for playing RPS': plant(PLAY, (t) => t.replace("  quad: { amounts: (rewards) => rewards.quad,", "  rps: { amounts: (rewards) => rewards.quad, way: 'Play RPS', memo: 'Played RPS', first: 'First RPS' },\n  quad: { amounts: (rewards) => rewards.quad,")),
      'an invite reward for RPS': plant(INVITES, (t) => t.replace("  // Quad: a season is a canvas.\n", "  ['rps', { season: async () => 'rps', reward: { kind: 'rally', value: 1, label: 'Rally' } }],\n  // Quad: a season is a canvas.\n")),
      'an RPS achievement': plant(ACHIEVEMENTS, (t) => t.replace("  { id: 'quad.first-pixel',", "  { id: 'rps.first-win', group: 'events', name: 'Rock solid', description: 'Win an RPS match.', stat: 'eventWins', need: 1, tickets: 50, points: 10 },\n  { id: 'quad.first-pixel',")),
      // PLAY reads predictions through a wrapper and has no value term itself; store.ts (payments) calls it.
      'a wrapper in one file, paid out in another': plantAll([
        [PLAY, (t) => `${t}\nexport const pointsOf = async (platform: Platform, userId: string): Promise<number> => (await platform.repo.rps.record(userId)).points;\n`],
        ['apps/api/src/platform/store.ts', (t) => `${t}\nexport const cashIn = async (platform: Platform, userId: string): Promise<number> => pointsOf(platform, userId);\n`],
      ]),
      'a prediction achievement': plant(ACHIEVEMENTS, (t) => t.replace("  { id: 'quad.first-pixel',", "  { id: 'platform.oracle', group: 'platform', name: 'Oracle', description: 'Call ten matches right.', stat: 'predictionsRight', need: 10, tickets: 50, points: 10 },\n  { id: 'quad.first-pixel',")),
    };
    for (const [name, found] of Object.entries(mutations)) expect(found, name).not.toEqual([]);
    // Each plant rescans the whole tree: give it room on a busy runner.
  }, 60_000);
});

// PRIVACY.md says how long each kind of RPS data is kept and what account deletion does with it.
export function privacyGaps(privacy: string): string[] {
  const keep = /## 5\. How long we keep it([\s\S]*?)\n## 6/.exec(privacy)?.[1] ?? '';
  const erase = /\*\*Delete your account:\*\*([\s\S]*?)\n- \*\*Questions/.exec(privacy)?.[1] ?? '';
  const gaps: string[] = [];
  for (const what of ['RPS tournaments', 'move log', 'RPS predictions']) if (!keep.includes(what)) gaps.push(`§5 has no retention rule for ${what}`);
  if (!/RPS predictions/.test(erase)) gaps.push('account deletion does not delete RPS predictions');
  if (!/RPS tournament results/.test(erase)) gaps.push('account deletion does not say RPS results stay');
  return gaps;
}

describe('RPS data has a retention rule', () => {
  const privacy = readFileSync(path.join(ROOT, 'docs', 'PRIVACY.md'), 'utf8');

  it('names how long tournaments, match logs and predictions are kept, and what deleting an account does', () => {
    expect(privacyGaps(privacy)).toEqual([]);
    // Mutation check: without the RPS line in §5, or the predictions in the deletion list, it fails.
    expect(privacyGaps(privacy.replace(/- \*\*RPS tournaments[\s\S]*?deleted with it\.\n/, ''))).not.toEqual([]);
    expect(privacyGaps(privacy.replace('your RPS predictions, ', ''))).not.toEqual([]);
  });
});
