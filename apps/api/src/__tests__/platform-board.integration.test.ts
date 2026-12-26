// The money board and "ask the machine why", end to end (ADR-0040, docs/PAYMENTS.md §17): each fact is
// counted from the rows it names and from nobody it must leave out, an admin is kept to their campus and
// from the tests' numbers, and a question is answered only by a model that cites the board. The model here
// is a stand-in: nothing reaches a sidecar or Stripe.
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { platform } from '@quad/core';
import type { Payments } from '../platform/platform.js';
import type { StripeClient } from '../platform/stripe.js';
import { UCompute } from '../services/ucompute.js';
import { TENANT_ID, call, makeWorld, policyId, prisma, promote, reset, seedWorld, signIn, type Player, type World } from './harness.js';

const NOW = '2027-04-19T15:00:00.000Z';
const DAY = 86_400_000;
const at = (days: number): Date => new Date(Date.parse(NOW) + days * DAY);
const stripe = { getPrice: async () => ({ amountCents: 499, currency: 'usd', interval: 'month' }) } as unknown as StripeClient;
const payments: Payments = { stripe, priceId: 'price_plus_monthly', webhookSecret: 'whsec_test', prices: {} };

let world: World;
let boss: Player;
let n = 0;
/** What the stand-in model was last sent, and what it says. */
let asked = '';
let answers: () => Promise<string> | string = () => '{"lines":[]}';
const model = (): UCompute =>
  new UCompute({ url: 'http://127.0.0.1:8192', chatModel: 'chat-m', fetch: (async (_url: string, init: RequestInit) => {
    asked = (JSON.parse(String(init.body)) as { messages: Array<{ content: string }> }).messages[1]?.content ?? '';
    return new Response(JSON.stringify({ choices: [{ message: { content: await answers() } }] }));
  }) as unknown as typeof fetch });

async function start(over: Partial<Parameters<typeof makeWorld>[0]> = {}): Promise<void> {
  await world?.app.close();
  world = await makeWorld({ at: NOW, payments, ...over });
  boss = await signIn(world, `boss${++n}`);
  await promote(boss, 'operator');
}
async function member(over: { isSynthetic?: boolean } = {}): Promise<string> {
  const id = `bd${++n}`;
  await prisma.user.create({ data: { id, email: `${id}@rutgers.edu`, status: 'active', ...over, memberships: { create: { tenantId: TENANT_ID, role: 'player', status: 'active' } } } });
  return id;
}
const played = (userId: string, days: number) => prisma.activeDay.create({ data: { tenantId: TENANT_ID, userId, day: new Date(at(days).toISOString().slice(0, 10)), firstAt: at(days), lastAt: at(days) } });
const visit = (userId: string | null, days: number, reached: string[]) => prisma.sitting.create({ data: { tenantId: TENANT_ID, userId, startedAt: at(days), endedAt: at(days), reached, firstSurface: reached[0]!, lastSurface: reached[0]! } });
const pay = (userId: string | null, days: number, cents: number, over: { kind?: string; source?: string; currency?: string; action?: string } = {}) =>
  prisma.moneyEvent.create({ data: { id: `bme_${++n}`, source: over.source ?? 'plus', kind: over.kind ?? 'paid', ref: `r${n}`, amountCents: cents, currency: over.currency ?? 'usd', at: at(days), tenantId: TENANT_ID, userId, decisionAction: over.action ?? null, postedAt: at(days) } });
const card = async (userId: string, days: number, action: string, over: { acted?: boolean; thought?: object } = {}) =>
  prisma.decision.create({ data: {
    tenantId: TENANT_ID, userId, surface: 'home', policy: 'baseline-1', policyVersions: [await policyId('next-baseline')], action, candidates: [], createdAt: at(days), outcome: over.acted ? 'acted' : 'none', outcomeAt: at(days), ...(over.thought ? { thought: over.thought } : {}),
  } });
const move = (action: string, today: number, later: number, dropped: string | null = null) => ({ action, dropped, today, later, spread: 0, score: today + later });
const thought = (action: string, over: object = {}) => ({ policy: 'brain-1', action, situation: 'quiet', explored: false, choices: 2, moves: [move('plus_offer', 2, 6), move('none', 0, 7), move('store_offer', 50, 50, 'paid in the last week')], arm: 'brain', live: false, ...over });

const board = (p: Player | null = boss, q = '') => call<platform.StaffBoardResponse>(world, p, 'GET', `/api/v1/staff/board${q}`);
const facts = async (q = ''): Promise<Map<string, platform.BoardFact>> => {
  const res = await board(boss, q);
  expect(res.status).toBe(200);
  return new Map(res.body.facts.map((f) => [f.id, f]));
};
const ask = (question: unknown, p: Player | null = boss) => call<platform.StaffAskResponse>(world, p, 'POST', '/api/v1/staff/board/ask', { question });

beforeEach(async () => {
  await reset();
  await seedWorld();
  await start();
});
afterAll(async () => {
  await world?.app.close();
  await reset();
  await prisma.$disconnect();
});

describe('the facts', () => {
  it('counts money in, per player who played, and why it moved against the days before', async () => {
    const [a, b, c, bot] = [await member(), await member(), await member(), await member({ isSynthetic: true })];
    for (const [who, day] of [[a, -1], [a, -2], [b, -29], [c, -31], [bot, -1]] as const) await played(who, day);
    await pay(a, -1, 499);
    await pay(b, -3, 499);
    await pay(b, -2, -499, { kind: 'reversed' });
    await pay(c, -40, 499);
    await pay(null, -5, 4900, { source: 'shop_plan' });
    await pay(a, -5, 700, { currency: 'eur' });
    await pay(a, -61, 9900); // before both windows
    const f = await facts();
    expect(f.get('money.total')?.value).toBe('$53.99');
    expect(f.get('money.plus')).toMatchObject({ value: '$4.99', state: 'live', says: '2 payments worth $9.98, and $4.99 taken back.' });
    expect(f.get('money.plus.eur')?.value).toBe('7.00 EUR');
    expect(f.get('money.player')?.value).toBe('$2.50'); // $4.99 over the two who played: no shop money, no bot
    expect(f.get('money.payers')?.value).toBe('2');
    expect(f.get('why.plus')).toMatchObject({ value: '$0.00', says: expect.stringContaining('+$4.99 from more payments (1 to 2), -$4.99 from more taken back') as string });
    expect(f.get('why.shop_plan')?.value).toBe('+$49.00');
  });

  it('puts what players paid beside each feature they opened, once each, and hides a feature few opened', async () => {
    const ids = await Promise.all(Array.from({ length: 10 }, () => member()));
    for (const id of ids) {
      await visit(id, -2, ['canvas', 'daily']);
      await visit(id, -1, ['canvas']);
    }
    await visit(ids[0]!, -1, ['room', 'room.visit']);
    await visit(null, -1, ['daily']); // a player under 18: nobody's
    await visit(await member({ isSynthetic: true }), -1, ['daily']);
    await visit(await member(), -29, ['daily']); // past the 28 days
    await pay(ids[0]!, -3, 1000);
    await pay(ids[1]!, -29, 9000);
    const f = await facts('?days=90');
    expect(f.get('feature.quad')).toMatchObject({ value: '$1.00 a player', says: expect.stringContaining('10 players opened it in the last 28 days, and 1 of them paid $10.00') as string });
    expect(f.get('feature.daily')?.says).toContain('10 players opened it');
    expect(f.has('feature.room')).toBe(false);
    expect(f.get('feature.thin')?.says).toContain('Rooms');
  });

  it('counts each offer in player-days with the payments that followed it', async () => {
    const [a, b] = [await member(), await member()];
    await card(a, -1, 'plus_offer');
    await card(a, -1.01, 'plus_offer', { acted: true });
    await card(b, -1, 'plus_offer');
    await card(b, -2, 'sponsor_offer', { acted: true });
    await pay(a, -0.9, 499, { action: 'plus_offer' });
    const f = await facts();
    expect(f.get('offer.plus_offer')).toMatchObject({ value: '$4.99', says: expect.stringContaining('Shown on 2 player-days over the last 30 days and followed on 1. 1 payment') as string });
    expect(f.get('offer.sponsor_offer')).toMatchObject({ value: null, state: 'unmeasured' });
  });

  it('says what the brain picked in the last day and what it expected, against its next best allowed move', async () => {
    const a = await member();
    await card(a, -0.1, 'none', { thought: thought('plus_offer') });
    await card(a, -0.2, 'plus_offer', { acted: true, thought: thought('plus_offer') });
    await card(a, -0.3, 'none', { thought: thought('none', { explored: true }) });
    await card(a, -0.4, 'none', { thought: thought('none', { choices: 1 }) }); // no choice to make
    await card(a, -1.5, 'none', { thought: thought('none') }); // yesterday
    const f = await facts();
    expect(f.get('brain.plus_offer')).toMatchObject({ value: '2 of 3', says: expect.stringContaining('Players saw that pick on 1 and followed 1. It only watches') as string });
    expect(f.get('brain.plus_offer.why')).toMatchObject({ value: '8.0 cents', state: 'guess', says: expect.stringContaining('2.0 cents today and 6.0 cents from later visits, against 7.0 cents') as string });
    expect(f.get('brain.none')?.says).toContain('1 at random');
    expect(f.has('brain.none.why')).toBe(false);
  });

  it('says test mode when Stripe is in it', async () => {
    await start({ payments: { ...payments, test: true } });
    await pay(await member(), -1, 499);
    expect((await facts()).get('money.plus')?.state).toBe('test');
  });
});

describe('who may read it', () => {
  it('is for admins, who see their own campus and no test numbers whatever they ask for', async () => {
    const [player, mod, admin] = [await signIn(world, 'pat'), await signIn(world, 'moe'), await signIn(world, 'ada')];
    await promote(mod, 'moderator');
    await promote(admin, 'admin');
    expect((await board(null)).status).toBe(401);
    expect((await board(player)).status).toBe(403);
    expect((await board(mod)).status).toBe(403);
    expect((await ask('Why?', mod)).status).toBe(403);
    const mine = await board(admin, '?campus=elsewhere');
    expect(mine.body.campus).toBe(TENANT_ID);
    expect(mine.body.facts.filter((f) => f.section === 'tests').map((f) => f.id)).toEqual(['test.none']);
    const all = await board();
    expect(all.body.campus).toBeNull();
    expect(all.body.facts.filter((f) => f.section === 'tests').map((f) => f.id)).toEqual(platform.JUDGED.map((id) => `test.${id}`));
  });

  it('names nobody', async () => {
    const id = await member();
    await played(id, -1);
    await pay(id, -1, 499);
    await visit(id, -1, ['canvas']);
    expect(JSON.stringify((await board()).body)).not.toContain(id);
  });
});

describe('ask the machine why', () => {
  it('is off, and says so on the board, until the server has a model', async () => {
    expect((await board()).body.ask).toBe(false);
    expect((await ask('Why did it move?')).status).toBe(503);
  });

  it('answers by citing the board, and hands over every fact it cites', async () => {
    await start({ ucompute: model() });
    await pay(await member(), -1, 499);
    answers = () => '{"lines":[{"text":"Afterclass+ rose +$4.99.","cites":["why.plus"]}]}';
    const res = await ask('  Why did it move? ');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ answer: 'cited', lines: [{ text: 'Afterclass+ rose +$4.99.', cites: ['why.plus'] }], model: 'chat-m' });
    expect(res.body.facts.map((f) => f.id)).toEqual(['why.plus']);
    expect((await board()).body.ask).toBe(true);
    expect(asked).toContain('Question: Why did it move?');
  });

  it('says nothing when the model makes a number up, cites nothing real, or does not answer', async () => {
    await start({ ucompute: model() });
    for (const said of ['{"lines":[{"text":"It rose $900.00.","cites":["money.total"]}]}', '{"lines":[{"text":"It rose.","cites":["the feed"]}]}', 'Because of the feed.']) {
      answers = () => said;
      expect((await ask('Why?')).body).toMatchObject({ answer: 'unsure', lines: [], facts: [] });
    }
    answers = () => Promise.reject(new Error('down'));
    expect((await ask('Why?')).body.answer).toBe('unsure');
    expect((await ask('   ')).status).toBe(422);
    expect((await ask(7)).status).toBe(422);
  });

  it('answers one question at a time, so names are still screened', async () => {
    await start({ ucompute: model() });
    let finish: (s: string) => void = () => undefined;
    let begun: () => void = () => undefined;
    const reached = new Promise<void>((r) => (begun = r));
    answers = () => new Promise<string>((r) => { finish = r; begun(); });
    const first = ask('Why?');
    await reached;
    expect((await ask('And why?')).status).toBe(409);
    finish('{"lines":[]}');
    expect((await first).status).toBe(200);
    answers = () => '{"lines":[]}';
    expect((await ask('And why?')).status).toBe(200);
  });
});
