// Phone verification and the text service every game shares. A real Postgres, the real app, a
// provider that only remembers what it was asked to send, and numbers from the reserved 555-01xx
// range. Nothing in this file can reach a phone.
import { generateKeyPairSync, sign } from 'node:crypto';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { platform as contracts } from '@quad/core';
import { TENANT_ID, befriend, call, give, makeWorld, platformRepo, prisma, promote, reset, seedWorld, signIn, useGameHost, type Player, type World } from './harness.js';
import { STARTED, STOPPED, TEXTS_ON, batteryFull, eventStarting, weeklyRelease } from '../platform/texts/messages.js';
import { fitsOneSegment, inHoldout, type TextsConfig } from '../platform/texts/rules.js';
import type { TextRequest } from '../platform/texts/service.js';
import { TextSendError } from '../platform/texts/transport.js';

useGameHost();

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
/** Wednesday 2 December 2026, 15:00 in New York: inside the allowed hours, with four of them left. */
const START = '2026-12-02T20:00:00.000Z';
const PREFS = '/api/v1/notifications/preferences';
const VERSION = contracts.TEXT_DISCLOSURE.version;
const ALL = { game: true, event: true, social: true, release: true };
const NONE = { game: false, event: false, social: false, release: false };

const signer = generateKeyPairSync('ed25519');
const PUBLIC_KEY = signer.publicKey.export({ format: 'der', type: 'spki' }).subarray(-32).toString('base64');

let world: World;

async function start(texts: Partial<TextsConfig> | 'not_configured' = {}, logs?: string[]): Promise<void> {
  await world?.app.close();
  await reset();
  await seedWorld();
  world = await makeWorld({
    at: START,
    sessionTtlSeconds: 400 * 24 * 3600,
    texts: texts === 'not_configured' ? texts : { webhookPublicKey: PUBLIC_KEY, supportEmail: 'help@afterclass.example', ...texts },
    ...(logs ? { logs } : {}),
  });
}

beforeEach(() => start());
afterAll(async () => {
  await world?.app.close();
  await prisma.$disconnect();
});

// ---- Helpers -----------------------------------------------------------------------------------

type Prefs = contracts.NotificationPreferencesResponse & { error?: { code: string; message: string; details?: Record<string, unknown> } };

/** +1 201 555 0100 to 0199: numbers set aside for examples, which belong to nobody. */
const phoneOf = (n: number): string => `+1201555${String(100 + n).padStart(4, '0')}`;
const sendCode = (p: Player, phone: string) => call<Prefs>(world, p, 'POST', '/api/v1/account/phone', { phone });
const lastCode = (): string => /code: (\d{6})/.exec(world.sms.sent.at(-1)?.body ?? '')?.[1] ?? '';
const checkCode = (p: Player, code: string) => call<Prefs>(world, p, 'POST', '/api/v1/account/phone/verify', { code });
const prefs = async (p: Player) => (await call<Prefs>(world, p, 'GET', PREFS)).body;
const setTexts = (p: Player, texts: Record<string, unknown>, consent = true) =>
  call<Prefs>(world, p, 'PUT', PREFS, { texts, ...(consent ? { consent: true, disclosure: VERSION } : {}) });

/** A signed-in player with a verified number. */
async function verified(name: string, n: number): Promise<Player> {
  const player = await signIn(world, name);
  expect((await sendCode(player, phoneOf(n))).status).toBe(200);
  expect((await checkCode(player, lastCode())).status).toBe(200);
  return player;
}

/** A player who verified a number and turned these categories on. */
async function ready(name: string, n: number, on: Record<string, boolean> = ALL): Promise<Player> {
  const player = await verified(name, n);
  expect((await setTexts(player, on)).status).toBe(200);
  return player;
}

/** Forget the codes and confirmations sent so far and let time pass, so nobody counts as "in a game right now". */
function settle(ms = HOUR): void {
  world.sms.sent.length = 0;
  world.clock.now += ms;
}

const EVENT = eventStarting('Frenzy', 'Quad', 10, 'Everyone gets 5 placements.');
const SOCIAL = { category: 'social' as const, kind: 'friend_request', body: 'ben added you on Afterclass.', path: '/friends' };
const RELEASE = weeklyRelease('OUTBREAK', "Don't get infected.");

let keys = 0;
/** Ask for a text the way a game would. A battery reminder unless told otherwise. */
const ask = (p: Player, over: Partial<TextRequest> = {}) => world.texts.request({ userId: p.userId, ...batteryFull(3), dedupeKey: `key-${++keys}`, ...over });
const rows = (where: Record<string, unknown> = {}) =>
  prisma.textMessage.findMany({ where: { category: { in: ['game', 'event', 'social', 'release'] }, ...where }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
const onlyRow = async (where: Record<string, unknown> = {}) => {
  const found = await rows(where);
  expect(found).toHaveLength(1);
  return found[0]!;
};

let events = 0;
/** A provider event, signed the way the provider signs it. */
async function webhook(eventType: string, payload: unknown, opts: { id?: string; at?: number; tamper?: boolean; unsigned?: boolean; key?: typeof signer.privateKey } = {}) {
  const raw = JSON.stringify({ data: { id: opts.id ?? `evt_${++events}`, event_type: eventType, payload } });
  const timestamp = String(Math.floor((opts.at ?? world.clock.now) / 1000));
  const signature = sign(null, Buffer.from(`${timestamp}|${raw}`), opts.key ?? signer.privateKey).toString('base64');
  return world.app.inject({
    method: 'POST',
    url: '/api/v1/texts/webhook/telnyx',
    headers: { host: 'afterclass.localhost', 'content-type': 'application/json', ...(opts.unsigned ? {} : { 'telnyx-signature-ed25519': signature, 'telnyx-timestamp': timestamp }) },
    payload: opts.tamper ? raw.replace('"data"', '"data" ') : raw,
  });
}
/** A phone texts our number. */
const said = (phone: string, text: string, extra: Record<string, unknown> = {}, id?: string) =>
  webhook('message.received', { from: { phone_number: phone }, text, ...extra }, id ? { id } : {});
const receipt = (providerId: string, status: string, phone: string, code?: string) =>
  webhook('message.finalized', { id: providerId, to: [{ phone_number: phone, status }], ...(code ? { errors: [{ code }] } : {}) });

// ---- Phone verification ------------------------------------------------------------------------

describe('phone verification', () => {
  it('texts a six-digit code to a US number and verifies it, keeping only a hash of the code', async () => {
    const ana = await signIn(world, 'ana');
    const sent = await sendCode(ana, '(201) 555-0123');
    expect(sent.status).toBe(200);
    expect(sent.body).toMatchObject({ available: true, phone: { verified: false, pending: { masked: '•••• 0123' } }, texts: NONE });
    expect(world.sms.sent).toHaveLength(1);
    expect(world.sms.sent[0]?.to).toBe('+12015550123');
    expect(world.sms.sent[0]?.body).toMatch(/^Afterclass code: \d{6}\. It expires in 10 minutes\. Don't share it\.$/);

    const code = lastCode();
    const stored = await prisma.phoneVerification.findUniqueOrThrow({ where: { userId: ana.userId } });
    expect(stored.codeHash).toMatch(/^[0-9a-f]{64}$/);
    expect(stored.codeHash).not.toContain(code);

    const done = await checkCode(ana, code);
    expect(done.status).toBe(200);
    expect(done.body).toMatchObject({ phone: { verified: true, masked: '•••• 0123' }, rewarded: 50 });
    expect(done.body.phone.pending).toBeUndefined();
    // The send is on the delivery record; its words are not.
    expect(await prisma.textMessage.findFirstOrThrow({ where: { category: 'verify' } })).toMatchObject({ status: 'sent', kind: 'verify_code', body: null, costMicros: 9800 });
    expect(await prisma.phoneVerification.count()).toBe(0);
  });

  it('refuses a number that is not a US mobile-style number and sends nothing', async () => {
    const ana = await signIn(world, 'ana');
    for (const phone of ['', 'call me', '+442079460000', '8005550123', '4165550123', '201555012', 2015550123]) {
      expect((await call(world, ana, 'POST', '/api/v1/account/phone', { phone })).status, String(phone)).toBe(422);
    }
    expect((await call(world, null, 'POST', '/api/v1/account/phone', { phone: phoneOf(0) })).status).toBe(401);
    expect(world.sms.sent).toHaveLength(0);
    expect(await prisma.textMessage.count()).toBe(0);
  });

  it('counts a try at a number that replied STOP against the same limits, and sends nothing', async () => {
    const ana = await signIn(world, 'ana');
    expect((await said(phoneOf(9), 'STOP')).statusCode).toBe(200);
    const before = world.sms.sent.length;
    for (let i = 0; i < 3; i++) expect((await sendCode(ana, phoneOf(9))).status).toBe(409);
    expect((await sendCode(ana, phoneOf(9))).status).toBe(429);
    expect(world.sms.sent.length).toBe(before);
  });

  it('limits codes to three an hour and five a day for one account', async () => {
    const ana = await signIn(world, 'ana');
    for (const n of [0, 1, 2]) expect((await sendCode(ana, phoneOf(n))).status).toBe(200);
    expect((await sendCode(ana, phoneOf(3))).status).toBe(429);
    world.clock.now += HOUR + MINUTE;
    for (const n of [3, 4]) expect((await sendCode(ana, phoneOf(n))).status).toBe(200);
    expect((await sendCode(ana, phoneOf(5))).status).toBe(429);
    world.clock.now += HOUR + MINUTE;
    expect((await sendCode(ana, phoneOf(5))).status).toBe(429);
    expect(world.sms.sent).toHaveLength(5);
    world.clock.now += DAY;
    expect((await sendCode(ana, phoneOf(5))).status).toBe(200);
  });

  it('limits codes to three a day for one number, whichever accounts ask', async () => {
    const [ana, ben, cat, dee] = [await signIn(world, 'ana'), await signIn(world, 'ben'), await signIn(world, 'cat'), await signIn(world, 'dee')];
    for (const p of [ana, ben, cat]) expect((await sendCode(p, phoneOf(0))).status).toBe(200);
    const refused = await sendCode(dee, phoneOf(0));
    expect(refused.status).toBe(429);
    expect(refused.body.error?.message).toMatch(/too many codes today/);
    expect((await sendCode(dee, phoneOf(1))).status).toBe(200);
    expect(world.sms.sent.filter((m) => m.to === phoneOf(0))).toHaveLength(3);
  });

  it('limits codes per address, whoever is signed in', async () => {
    await start({ verifyPerIpHour: 2 });
    const [ana, ben, cat] = [await signIn(world, 'ana'), await signIn(world, 'ben'), await signIn(world, 'cat')];
    expect((await sendCode(ana, phoneOf(0))).status).toBe(200);
    expect((await sendCode(ben, phoneOf(1))).status).toBe(200);
    expect((await sendCode(cat, phoneOf(2))).status).toBe(429);
    expect(world.sms.sent).toHaveLength(2);
  });

  it('stops sending codes at the platform-wide daily cap', async () => {
    await start({ verifyDailyCap: 2 });
    const [ana, ben, cat] = [await signIn(world, 'ana'), await signIn(world, 'ben'), await signIn(world, 'cat')];
    expect((await sendCode(ana, phoneOf(0))).status).toBe(200);
    expect((await sendCode(ben, phoneOf(1))).status).toBe(200);
    expect((await sendCode(cat, phoneOf(2))).status).toBe(503);
    expect(world.sms.sent).toHaveLength(2);
    world.clock.now += 5 * HOUR; // past midnight UTC
    expect((await sendCode(cat, phoneOf(2))).status).toBe(200);
  });

  it('locks a code after five wrong tries, and a new code starts over', async () => {
    const ana = await signIn(world, 'ana');
    await sendCode(ana, phoneOf(0));
    const code = lastCode();
    const wrong = code === '000000' ? '000001' : '000000';
    // Not a code at all: refused without using up a try.
    for (const junk of ['12345', 'abcdef', '1234567']) expect((await checkCode(ana, junk)).status).toBe(422);
    for (const left of [4, 3, 2, 1, 0]) {
      const tried = await checkCode(ana, wrong);
      expect(tried.status).toBe(422);
      expect(tried.body.error?.details).toEqual({ attemptsLeft: left });
    }
    expect((await checkCode(ana, wrong)).status).toBe(429);
    expect((await checkCode(ana, code)).status).toBe(429);
    expect((await prefs(ana)).phone.verified).toBe(false);

    world.clock.now += MINUTE;
    expect((await sendCode(ana, phoneOf(0))).status).toBe(200);
    expect((await checkCode(ana, lastCode())).status).toBe(200);
  });

  it('a code expires after ten minutes', async () => {
    const ana = await signIn(world, 'ana');
    await sendCode(ana, phoneOf(0));
    const code = lastCode();
    world.clock.now += 10 * MINUTE + 1000;
    const late = await checkCode(ana, code);
    expect(late.status).toBe(422);
    expect(late.body.error?.message).toMatch(/expired/);
    expect((await prefs(ana)).phone).toEqual({ verified: false });
  });

  it('a number already on another account cannot be claimed, and nothing says whose it is', async () => {
    const ana = await verified('ana', 0);
    const ben = await signIn(world, 'ben');
    // Asking for the code does not reveal it either.
    expect((await sendCode(ben, phoneOf(0))).status).toBe(200);
    const taken = await checkCode(ben, lastCode());
    expect(taken.status).toBe(409);
    expect(taken.raw).not.toMatch(/ana/i);
    expect((await prefs(ben)).phone).toEqual({ verified: false });
    expect((await prefs(ana)).phone.verified).toBe(true);
    // Having a number, ana must remove it before adding another.
    expect((await sendCode(ana, phoneOf(1))).status).toBe(409);
  });

  it('pays the verification reward once per account, however often a number is added', async () => {
    const ana = await signIn(world, 'ana');
    const tickets = async () => (await call<{ tickets: number }>(world, ana, 'GET', '/api/v1/account')).body.tickets;
    const before = await tickets();
    await sendCode(ana, phoneOf(0));
    expect((await checkCode(ana, lastCode())).body.rewarded).toBe(50);
    expect(await tickets()).toBe(before + 50);

    expect((await call(world, ana, 'DELETE', '/api/v1/account/phone')).status).toBe(200);
    world.clock.now += MINUTE;
    await sendCode(ana, phoneOf(0));
    expect((await checkCode(ana, lastCode())).body.rewarded).toBe(0);
    expect(await tickets()).toBe(before + 50);
    expect(await prisma.ledgerEntry.count({ where: { userId: ana.userId, idempotencyKey: 'phone:verified' } })).toBe(1);
  });

  it('verifying a phone turns no category on and is not consent to anything', async () => {
    const ana = await verified('ana', 0);
    expect((await prefs(ana)).texts).toEqual(NONE);
    expect((await call(world, ana, 'GET', '/api/v1/account')).body).toMatchObject({ phoneVerified: true, consents: { smsMarketing: false } });
    expect(await prisma.textConsent.count()).toBe(0);
    expect(await prisma.textPreference.count()).toBe(0);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: ana.userId } })).smsMarketingConsentAt).toBeNull();
    // The code was the only text: no welcome, no promotion.
    expect(world.sms.sent).toHaveLength(1);
    expect(await ask(ana, RELEASE)).toEqual({ status: 'suppressed', reason: 'category_off' });
  });

  it('removing the number turns every switch off, on the record', async () => {
    const ana = await ready('ana', 0);
    const removed = await call<Prefs>(world, ana, 'DELETE', '/api/v1/account/phone');
    expect(removed.body).toMatchObject({ phone: { verified: false }, texts: NONE });
    expect(await prisma.user.findUniqueOrThrow({ where: { id: ana.userId } })).toMatchObject({ phoneE164: null, phoneVerifiedAt: null, smsMarketingConsentAt: null });
    const records = await prisma.textConsent.findMany({ where: { source: 'phone_removed' } });
    expect(records.map((r) => [r.category, r.granted]).sort()).toEqual([['event', false], ['game', false], ['release', false], ['social', false]]);
    // Adding it back starts from nothing on.
    world.clock.now += MINUTE;
    await sendCode(ana, phoneOf(0));
    expect((await checkCode(ana, lastCode())).body.texts).toEqual(NONE);
  });

  it('answers 503 and queues nothing when no provider is configured', async () => {
    await start('not_configured');
    const ana = await signIn(world, 'ana');
    expect((await prefs(ana)).available).toBe(false);
    const refused = await sendCode(ana, phoneOf(0));
    expect(refused.status).toBe(503);
    expect(refused.body.error?.message).toBe('Texts are not available yet.');
    expect(await ask(ana)).toEqual({ status: 'suppressed', reason: 'not_configured' });
    expect(await world.texts.tick()).toEqual({ sent: 0, failed: 0, expired: 0 });
    expect(await prisma.textMessage.count()).toBe(0);
    expect(await prisma.phoneVerification.count()).toBe(0);
  });
});

// ---- Consent -----------------------------------------------------------------------------------

describe('consent', () => {
  it('turning a category on needs a verified phone and an explicit yes to the disclosure shown', async () => {
    const ana = await signIn(world, 'ana');
    expect((await setTexts(ana, { game: true })).status).toBe(409);
    const ben = await verified('ben', 0);
    expect((await setTexts(ben, { game: true }, false)).status).toBe(422);
    expect((await call(world, ben, 'PUT', PREFS, { texts: { game: true }, consent: 'yes', disclosure: VERSION })).status).toBe(422);
    expect((await call(world, ben, 'PUT', PREFS, { texts: { game: true }, consent: true, disclosure: VERSION + 1 })).status).toBe(409);
    expect((await call(world, ben, 'PUT', PREFS, { texts: { everything: true }, consent: true, disclosure: VERSION })).status).toBe(422);
    expect((await call(world, ben, 'PUT', PREFS, { texts: { game: 'yes' }, consent: true, disclosure: VERSION })).status).toBe(422);
    expect((await call(world, ben, 'PUT', PREFS, { consent: true, disclosure: VERSION })).status).toBe(422);
    expect((await call(world, null, 'PUT', PREFS, { texts: { game: true }, consent: true, disclosure: VERSION })).status).toBe(401);
    expect((await prefs(ben)).texts).toEqual(NONE);
    expect(await prisma.textConsent.count()).toBe(0);
    expect((await setTexts(ben, { game: true })).body.texts).toEqual({ ...NONE, game: true });
  });

  it('each category is its own switch', async () => {
    const ana = await ready('ana', 0, { game: true });
    expect((await prefs(ana)).texts).toEqual({ ...NONE, game: true });
    expect((await setTexts(ana, { event: true })).body.texts).toEqual({ ...NONE, game: true, event: true });
    // Turning off needs no ceremony.
    expect((await setTexts(ana, { game: false }, false)).body.texts).toEqual({ ...NONE, event: true });
    settle();
    expect(await ask(ana)).toEqual({ status: 'suppressed', reason: 'category_off' });
    expect(await ask(ana, SOCIAL)).toEqual({ status: 'suppressed', reason: 'category_off' });
    expect(await ask(ana, RELEASE)).toEqual({ status: 'suppressed', reason: 'category_off' });
    expect(await ask(ana, EVENT)).toEqual({ status: 'queued' });
  });

  it('writes a consent record for every change and never lets one be altered', async () => {
    const ana = await verified('ana', 0);
    await setTexts(ana, { game: true, release: true });
    world.clock.now += MINUTE;
    await setTexts(ana, { game: false }, false);
    await setTexts(ana, { game: false }, false); // nothing changed: nothing recorded
    const records = await prisma.textConsent.findMany({ orderBy: [{ createdAt: 'asc' }, { category: 'asc' }] });
    expect(records.map((r) => [r.category, r.granted, r.source, r.disclosure, r.ip])).toEqual([
      ['game', true, 'settings', VERSION, '127.0.0.1'],
      ['release', true, 'settings', VERSION, '127.0.0.1'],
      ['game', false, 'settings', null, null],
    ]);
    expect(records.every((r) => r.userId === ana.userId)).toBe(true);
    await expect(prisma.$executeRawUnsafe('UPDATE text_consents SET granted = true')).rejects.toThrow();
    await expect(prisma.$executeRawUnsafe('DELETE FROM text_consents')).rejects.toThrow();
    expect(await prisma.textConsent.count()).toBe(3);
  });

  it('the first opt-in sends one confirmation, and later ones none', async () => {
    const ana = await verified('ana', 0);
    expect(world.sms.sent).toHaveLength(1);
    await setTexts(ana, { game: true });
    expect(world.sms.sent).toHaveLength(2);
    expect(world.sms.sent[1]).toMatchObject({ to: phoneOf(0), body: TEXTS_ON });
    expect(TEXTS_ON).toBe('Afterclass: texts are on. Msg & data rates may apply. Reply STOP to cancel, HELP for help.');
    await setTexts(ana, { event: true, social: true });
    await setTexts(ana, { game: false }, false);
    await setTexts(ana, { game: true });
    expect(world.sms.sent).toHaveLength(2);
    expect(await prisma.textMessage.findFirstOrThrow({ where: { kind: 'texts_on' } })).toMatchObject({ category: 'service', status: 'sent', body: TEXTS_ON });
  });

  it('release texts are the promotional consent, written in one place', async () => {
    const ana = await verified('ana', 0);
    const account = async () => (await call<{ consents: { smsMarketing: boolean } }>(world, ana, 'GET', '/api/v1/account')).body.consents.smsMarketing;
    // The account page cannot turn promotion on: only the screen with the disclosure can.
    expect((await call(world, ana, 'PATCH', '/api/v1/account', { consents: { smsMarketing: true } })).status).toBe(409);
    await setTexts(ana, { game: true });
    expect(await account()).toBe(false);
    await setTexts(ana, { release: true });
    expect(await account()).toBe(true);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: ana.userId } })).smsMarketingConsentAt).not.toBeNull();
    // Turning it off from the account page is the same switch.
    expect((await call(world, ana, 'PATCH', '/api/v1/account', { consents: { smsMarketing: false } })).status).toBe(200);
    expect((await prefs(ana)).texts).toEqual({ ...NONE, game: true });
    expect(await account()).toBe(false);
    expect(await prisma.textConsent.count({ where: { category: 'release', granted: false, source: 'settings' } })).toBe(1);
  });
});

// ---- The decision ------------------------------------------------------------------------------

describe('asking for a text: every reason it is not sent, in the documented order', () => {
  it('1. too_long: more than one segment, or a character a text cannot carry', async () => {
    const ana = await ready('ana', 0);
    const ben = await signIn(world, 'ben');
    settle();
    expect(await ask(ana, { body: 'x'.repeat(125) })).toEqual({ status: 'suppressed', reason: 'too_long' });
    expect(await ask(ana, { body: 'Your battery is full 🎉' })).toEqual({ status: 'suppressed', reason: 'too_long' });
    // Checked before anything about the player.
    expect(await ask(ben, { body: 'x'.repeat(125) })).toEqual({ status: 'suppressed', reason: 'too_long' });
    for (const row of await rows()) expect(row).toMatchObject({ status: 'suppressed', reason: 'too_long', body: null, dedupeKey: null, linkCode: null });
    expect(await world.texts.tick()).toMatchObject({ sent: 0 });
  });

  it('2. no_phone: the player never verified a number', async () => {
    const ben = await signIn(world, 'ben');
    expect(await ask(ben)).toEqual({ status: 'suppressed', reason: 'no_phone' });
    expect(await onlyRow()).toMatchObject({ userId: ben.userId, tenantId: TENANT_ID, status: 'suppressed', reason: 'no_phone', body: null });
  });

  it('3. stopped: the phone replied STOP, which outranks every switch', async () => {
    const ana = await ready('ana', 0);
    settle();
    expect((await said(phoneOf(0), 'STOP')).statusCode).toBe(200);
    expect(await ask(ana)).toEqual({ status: 'suppressed', reason: 'stopped' });
  });

  it('4. category_off: that kind of text was never turned on', async () => {
    const ana = await ready('ana', 0, { event: true });
    settle();
    expect(await ask(ana)).toEqual({ status: 'suppressed', reason: 'category_off' });
    expect(await onlyRow()).toMatchObject({ status: 'suppressed', reason: 'category_off', dedupeKey: null });
  });

  it('5. duplicate: one text per player per key, and a key refused earlier is not used up', async () => {
    const ana = await ready('ana', 0, { event: true });
    settle();
    expect(await ask(ana, { ...EVENT, dedupeKey: 'frenzy-1' })).toEqual({ status: 'queued' });
    expect(await ask(ana, { ...EVENT, dedupeKey: 'frenzy-1' })).toEqual({ status: 'suppressed', reason: 'duplicate' });
    expect(await rows()).toHaveLength(1);
    // Asked while the switch was off, then again once it is on: the second one counts.
    expect(await ask(ana, { ...SOCIAL, dedupeKey: 'ben-1' })).toEqual({ status: 'suppressed', reason: 'category_off' });
    await setTexts(ana, { social: true });
    expect(await ask(ana, { ...SOCIAL, dedupeKey: 'ben-1' })).toEqual({ status: 'queued' });
  });

  it('6. active: no reminder for a game they are in right now', async () => {
    const ana = await ready('ana', 0);
    world.clock.now += MINUTE; // she just used the site
    expect(await ask(ana)).toEqual({ status: 'suppressed', reason: 'active' });
    // Only reminders care: an event announcement still goes.
    expect(await ask(ana, EVENT)).toEqual({ status: 'queued' });
    world.clock.now += 11 * MINUTE;
    expect(await ask(ana)).toEqual({ status: 'queued' });
  });

  it('7. reminder_repeat: one reminder of a kind, then nothing until they have played again', async () => {
    const ana = await ready('ana', 0, { game: true });
    settle();
    expect(await ask(ana)).toEqual({ status: 'queued' });
    expect(await world.texts.tick()).toMatchObject({ sent: 1 });
    world.clock.now += 25 * HOUR;
    expect(await ask(ana)).toEqual({ status: 'suppressed', reason: 'reminder_repeat' });
    // She plays.
    const played = new Date(world.clock.now + HOUR);
    await prisma.gameParticipation.create({ data: { userId: ana.userId, gameId: 'quad', instanceId: 'f26', tenantId: TENANT_ID, firstAt: played, lastAt: played } });
    world.clock.now += 2 * HOUR;
    expect(await ask(ana)).toEqual({ status: 'queued' });
  });

  it('8. cap_category: one text per category a day', async () => {
    const ana = await ready('ana', 0);
    settle();
    expect(await ask(ana, EVENT)).toEqual({ status: 'queued' });
    expect(await ask(ana, EVENT)).toEqual({ status: 'suppressed', reason: 'cap_category' });
    expect(await world.texts.tick()).toMatchObject({ sent: 1 });
    // Sent counts the same as waiting.
    expect(await ask(ana, EVENT)).toEqual({ status: 'suppressed', reason: 'cap_category' });
    world.clock.now += DAY + MINUTE;
    expect(await ask(ana, EVENT)).toEqual({ status: 'queued' });
  });

  it('9. cap_day: two texts a day in all', async () => {
    const ana = await ready('ana', 0);
    settle();
    expect(await ask(ana, EVENT)).toEqual({ status: 'queued' });
    expect(await ask(ana, SOCIAL)).toEqual({ status: 'queued' });
    expect(await ask(ana, RELEASE)).toEqual({ status: 'suppressed', reason: 'cap_day' });
    expect(await world.texts.tick()).toMatchObject({ sent: 2 });
    world.clock.now += DAY + MINUTE;
    expect(await ask(ana, RELEASE)).toEqual({ status: 'queued' });
  });

  it('10. cap_week: six texts in seven days', async () => {
    const ana = await ready('ana', 0);
    settle();
    for (let day = 0; day < 3; day++) {
      expect(await ask(ana, EVENT)).toEqual({ status: 'queued' });
      expect(await ask(ana, SOCIAL)).toEqual({ status: 'queued' });
      expect(await world.texts.tick()).toMatchObject({ sent: 2 });
      world.clock.now += DAY + MINUTE;
    }
    expect(await ask(ana, EVENT)).toEqual({ status: 'suppressed', reason: 'cap_week' });
    expect(world.sms.sent).toHaveLength(6);
    // A week after the first two, there is room again.
    world.clock.now = Date.parse('2026-12-09T21:30:00.000Z');
    expect(await ask(ana, EVENT)).toEqual({ status: 'queued' });
  });

  it('11. budget: the daily limit suppresses instead of spending, with one warning a day', async () => {
    await start({ dailyBudgetCents: 2 }); // two texts at 0.98 cents
    const [ana, ben, cat] = [await ready('ana', 0), await ready('ben', 1), await ready('cat', 2)];
    settle(DAY);
    const warned = (): number => world.warnings.filter((w) => w.includes('budget is spent')).length;
    const before = warned();
    expect(await ask(ana, EVENT)).toEqual({ status: 'queued' });
    expect(await ask(ben, EVENT)).toEqual({ status: 'queued' }); // a waiting text is money already promised
    expect(await ask(cat, EVENT)).toEqual({ status: 'suppressed', reason: 'budget' });
    expect(await ask(cat, SOCIAL)).toEqual({ status: 'suppressed', reason: 'budget' });
    expect(warned()).toBe(before + 1);
    expect(await world.texts.tick()).toMatchObject({ sent: 2 });
    expect(await ask(cat, RELEASE)).toEqual({ status: 'suppressed', reason: 'budget' });
    expect(world.sms.sent).toHaveLength(2);
    world.clock.now += DAY;
    expect(await ask(cat, EVENT)).toEqual({ status: 'queued' });
  });

  it('11. budget: the monthly limit holds across days, is checked again at send time, and starts over next month', async () => {
    await start({ monthlyBudgetCents: 5, dailyBudgetCents: 1000 }); // room for five texts; the two opt-in confirmations are two of them
    const [ana, ben] = [await ready('ana', 0), await ready('ben', 1)];
    settle(DAY);
    expect(await ask(ana, EVENT)).toEqual({ status: 'queued' });
    expect(await ask(ben, EVENT)).toEqual({ status: 'queued' });
    expect(await world.texts.tick()).toMatchObject({ sent: 2 });
    world.clock.now += DAY;
    expect(await ask(ana, EVENT)).toEqual({ status: 'queued' }); // the fifth
    expect(await ask(ben, EVENT)).toEqual({ status: 'suppressed', reason: 'budget' });
    // Something else spends the last of it before the dispatcher gets there.
    await prisma.textMessage.create({ data: { category: 'service', kind: 'help_reply', status: 'sent', costMicros: 9800, sentAt: new Date(world.clock.now), createdAt: new Date(world.clock.now) } });
    expect(await world.texts.tick()).toMatchObject({ sent: 0 });
    expect(await rows({ userId: ana.userId, status: 'suppressed', reason: 'budget' })).toHaveLength(1);
    expect(world.sms.sent).toHaveLength(2);
    world.clock.now = Date.parse('2027-01-04T20:00:00.000Z');
    expect(await ask(ben, EVENT)).toEqual({ status: 'queued' });
  });

  it('11. budget: replies at the same moment with room for one send one, and a failed send gives its room back', async () => {
    await start({ dailyBudgetCents: 1 }); // one text at 0.98 cents
    world.sms.delayMs = 200; // every send is still on its way when the others check the budget
    world.sms.failures.push(new TextSendError('transient', 'timeout'));
    await said(phoneOf(10), 'HELP');
    expect(world.sms.sent).toHaveLength(0);
    expect(await prisma.textMessage.findFirstOrThrow({ where: { kind: 'help_reply' } })).toMatchObject({ status: 'failed', costMicros: 0 });
    await Promise.all([11, 12, 13, 14, 15].map((n) => said(phoneOf(n), 'HELP')));
    expect(world.sms.sent).toHaveLength(1);
    expect(await prisma.textMessage.count({ where: { kind: 'help_reply', status: 'sent' } })).toBe(1);
    expect(world.warnings.filter((w) => w.includes('budget is spent'))).toHaveLength(1);
  });

  it('11. budget: a reply and the dispatcher at the same moment with room for one send one', async () => {
    await start({ dailyBudgetCents: 1 });
    const ana = await ready('ana', 0);
    settle(DAY);
    expect(await ask(ana, EVENT)).toEqual({ status: 'queued' });
    world.sms.delayMs = 200;
    await Promise.all([world.texts.tick(), said(phoneOf(10), 'HELP')]);
    expect(world.sms.sent).toHaveLength(1);
  });

  it('12. quiet hours: a late text waits for 10:00, and one that would be stale by then is dropped', async () => {
    const [ana, ben] = [await ready('ana', 0), await ready('ben', 1)];
    settle();
    world.clock.now = Date.parse('2026-12-03T04:00:00.000Z'); // Wednesday 23:00 in New York
    expect(await ask(ana, EVENT)).toEqual({ status: 'queued' });
    expect(await ask(ana, { ...SOCIAL, expiresAt: new Date('2026-12-03T06:00:00.000Z') })).toEqual({ status: 'expired', reason: 'quiet_hours' });
    expect((await onlyRow({ status: 'queued' })).dueAt).toEqual(new Date('2026-12-03T15:00:00.000Z'));
    expect(await world.texts.tick()).toEqual({ sent: 0, failed: 0, expired: 0 });
    world.clock.now = Date.parse('2026-12-03T14:59:00.000Z');
    expect(await world.texts.tick()).toMatchObject({ sent: 0 });
    world.clock.now = Date.parse('2026-12-03T15:00:00.000Z');
    expect(await world.texts.tick()).toMatchObject({ sent: 1 });

    // A text still waiting when its moment passes is dropped, not sent late.
    expect(await ask(ben, { ...EVENT, expiresAt: new Date(world.clock.now + 10 * MINUTE) })).toEqual({ status: 'queued' });
    world.clock.now += 11 * MINUTE;
    expect(await world.texts.tick()).toEqual({ sent: 0, failed: 0, expired: 1 });
    expect(await rows({ userId: ben.userId })).toMatchObject([{ status: 'expired' }]);
    expect(world.sms.sent).toHaveLength(1);
  });

  it('12. quiet hours: nothing before noon on a Sunday', async () => {
    const ana = await ready('ana', 0);
    settle();
    world.clock.now = Date.parse('2026-12-06T15:30:00.000Z'); // Sunday 10:30
    expect(await ask(ana, EVENT)).toEqual({ status: 'queued' });
    expect((await onlyRow()).dueAt).toEqual(new Date('2026-12-06T17:00:00.000Z'));
    expect(await world.texts.tick()).toMatchObject({ sent: 0 });
    world.clock.now = Date.parse('2026-12-06T17:00:00.000Z');
    expect(await world.texts.tick()).toMatchObject({ sent: 1 });
  });

  it('13. holdout: a fixed share of players is not texted, the same ones every time, and it is written down', async () => {
    await start({ holdoutPercent: 50 });
    const players = [await ready('ana', 0), await ready('ben', 1), await ready('cat', 2), await ready('dee', 3), await ready('eve', 4), await ready('fay', 5)];
    settle();
    let held = 0;
    for (const p of players) {
      const out = inHoldout(p.userId, EVENT.kind, 50);
      if (out) held += 1;
      expect(await ask(p, EVENT)).toEqual(out ? { status: 'suppressed', reason: 'holdout' } : { status: 'queued' });
    }
    expect(await rows({ reason: 'holdout' })).toHaveLength(held);
    for (const row of await rows({ reason: 'holdout' })) expect(row).toMatchObject({ status: 'suppressed', body: null, dueAt: new Date(world.clock.now) });
    expect(await world.texts.tick()).toMatchObject({ sent: players.length - held });
    expect(world.sms.sent).toHaveLength(players.length - held);
  });

  it('13. holdout: a held-out text counts against the caps, so both groups live under the same rules', async () => {
    await start({ holdoutPercent: 100 });
    const ana = await ready('ana', 0);
    settle();
    expect(await ask(ana, EVENT)).toEqual({ status: 'suppressed', reason: 'holdout' });
    expect(await ask(ana, EVENT)).toEqual({ status: 'suppressed', reason: 'cap_category' });
    expect(await ask(ana)).toEqual({ status: 'suppressed', reason: 'holdout' });
    expect(await ask(ana, SOCIAL)).toEqual({ status: 'suppressed', reason: 'cap_day' });
    world.clock.now += 25 * HOUR;
    expect(await ask(ana)).toEqual({ status: 'suppressed', reason: 'reminder_repeat' });
    expect(await world.texts.tick()).toMatchObject({ sent: 0 });
    expect(world.sms.sent).toHaveLength(0);
  });

  it('a request that makes no sense is refused without a row, and never throws', async () => {
    const ana = await ready('ana', 0);
    settle();
    for (const bad of [{ path: 'https://evil.example/x' }, { path: '//evil.example' }, { kind: 'Not A Kind' }, { dedupeKey: '' }, { body: '   ' }, { category: 'everything' as never }]) {
      expect(await ask(ana, bad)).toEqual({ status: 'suppressed', reason: 'invalid' });
    }
    expect(await ask({ ...ana, userId: 'nobody' })).toEqual({ status: 'suppressed', reason: 'no_phone' });
    expect(await rows()).toHaveLength(0);
  });

  it('ten identical requests at the same instant leave one row', async () => {
    const ana = await ready('ana', 0);
    settle();
    const results = await Promise.all(Array.from({ length: 10 }, () => ask(ana, { ...EVENT, dedupeKey: 'frenzy-1' })));
    expect(results.filter((r) => r.status === 'queued')).toHaveLength(1);
    expect(results.filter((r) => r.reason === 'duplicate')).toHaveLength(9);
    expect(await rows()).toHaveLength(1);
    expect(await world.texts.tick()).toMatchObject({ sent: 1 });
  });
});

// ---- The dispatcher ----------------------------------------------------------------------------

describe('the dispatcher', () => {
  it('sends a waiting text once, in one segment, with its tracked link', async () => {
    const ana = await ready('ana', 0);
    settle();
    expect(await ask(ana)).toEqual({ status: 'queued' });
    expect(world.sms.sent).toHaveLength(0); // asking never sends
    expect(await world.texts.tick()).toEqual({ sent: 1, failed: 0, expired: 0 });
    expect(world.sms.sent).toHaveLength(1);
    const text = world.sms.sent[0]!;
    expect(text.to).toBe(phoneOf(0));
    // The first text in a while also says how to stop.
    expect(text.body).toMatch(/^Your Quad battery is full\. 3 pixels are waiting\. https:\/\/afterclass\.localhost\/t\/[0-9a-f]{10} Reply STOP to cancel\.$/);
    expect(fitsOneSegment(text.body)).toBe(true);
    expect(await onlyRow()).toMatchObject({ status: 'sent', providerId: text.providerId, costMicros: 9800, attempts: 1, sentAt: new Date(world.clock.now), body: text.body, path: '/canvas' });
    expect(await world.texts.tick()).toEqual({ sent: 0, failed: 0, expired: 0 });
    expect(world.sms.sent).toHaveLength(1);
    // The next one, a few minutes later, is just the words and the link.
    world.clock.now += 5 * MINUTE;
    await ask(ana, EVENT);
    await world.texts.tick();
    expect(world.sms.sent[1]?.body).toMatch(/^Frenzy hits Quad in 10 min\. Everyone gets 5 placements\. https:\/\/afterclass\.localhost\/t\/[0-9a-f]{10}$/);
  });

  it('retries a failed send after 1, 5 and 30 minutes, then gives up without blaming the player', async () => {
    const ana = await ready('ana', 0);
    settle();
    await ask(ana, EVENT);
    for (let i = 0; i < 4; i++) world.sms.failures.push(new TextSendError('transient', '40011'));
    expect(await world.texts.tick()).toMatchObject({ sent: 0, failed: 0 });
    expect(await onlyRow()).toMatchObject({ status: 'queued', attempts: 1, errorCode: '40011', dueAt: new Date(world.clock.now + MINUTE) });
    world.clock.now += 30_000;
    await world.texts.tick();
    expect((await onlyRow()).attempts).toBe(1); // not due yet
    world.clock.now += 30_000;
    await world.texts.tick();
    expect(await onlyRow()).toMatchObject({ status: 'queued', attempts: 2, dueAt: new Date(world.clock.now + 5 * MINUTE) });
    world.clock.now += 5 * MINUTE;
    await world.texts.tick();
    expect(await onlyRow()).toMatchObject({ status: 'queued', attempts: 3, dueAt: new Date(world.clock.now + 30 * MINUTE) });
    world.clock.now += 30 * MINUTE;
    expect(await world.texts.tick()).toMatchObject({ sent: 0, failed: 1 });
    expect(await onlyRow()).toMatchObject({ status: 'failed', reason: 'send_failed', attempts: 4, errorCode: '40011' });
    expect(world.sms.sent).toHaveLength(0);
    expect((await prefs(ana)).texts).toEqual(ALL);
    expect((await prisma.textPreference.findUniqueOrThrow({ where: { userId: ana.userId } })).failures).toBe(0);
  });

  it('a retry that works sends the text once', async () => {
    const ana = await ready('ana', 0);
    settle();
    await ask(ana, EVENT);
    world.sms.failures.push(new TextSendError('transient', 'network'));
    expect(await world.texts.tick()).toMatchObject({ sent: 0 });
    world.clock.now += MINUTE;
    expect(await world.texts.tick()).toMatchObject({ sent: 1 });
    expect(await onlyRow()).toMatchObject({ status: 'sent', attempts: 2, errorCode: null });
    expect(world.sms.sent).toHaveLength(1);
  });

  it('does not retry a permanent failure, and turns texts off after three in a row', async () => {
    const ana = await ready('ana', 0);
    settle();
    for (let i = 1; i <= 3; i++) {
      world.sms.failures.push(new TextSendError('permanent', '40008'));
      expect(await ask(ana, EVENT)).toEqual({ status: 'queued' });
      expect(await world.texts.tick()).toMatchObject({ sent: 0, failed: 1 });
      expect(await rows({ status: 'failed', attempts: 1, errorCode: '40008' })).toHaveLength(i);
      world.clock.now += MINUTE;
      expect(await world.texts.tick()).toMatchObject({ sent: 0, failed: 0 }); // never tried again
      expect((await prefs(ana)).texts).toEqual(i < 3 ? ALL : NONE);
    }
    expect(await prisma.textConsent.count({ where: { source: 'delivery_failed', granted: false } })).toBe(4);
    expect(await ask(ana, EVENT)).toEqual({ status: 'suppressed', reason: 'category_off' });
    expect(world.sms.sent).toHaveLength(0);
  });

  it('dispatchers running at the same moment never send a text twice', async () => {
    const players = [await ready('ana', 0), await ready('ben', 1), await ready('cat', 2), await ready('dee', 3), await ready('eve', 4)];
    settle();
    for (const p of players) expect(await ask(p, EVENT)).toEqual({ status: 'queued' });
    world.sms.delayMs = 40;
    const passes = await Promise.all([world.texts.tick(), world.texts.tick(), world.texts.tick()]);
    expect(passes.reduce((sum, p) => sum + p.sent, 0)).toBe(5);
    expect(world.sms.sent).toHaveLength(5);
    expect(new Set(world.sms.sent.map((m) => m.to)).size).toBe(5);
    expect(await rows({ status: 'sent', attempts: 1 })).toHaveLength(5);
  });

  it('only one process runs a pass at a time', async () => {
    let finish = (): void => undefined;
    const working = new Promise<void>((resolve) => (finish = resolve));
    const first = platformRepo.texts.asOnlyDispatcher(() => working);
    await new Promise((resolve) => setTimeout(resolve, 150));
    let ran = false;
    expect(await platformRepo.texts.asOnlyDispatcher(async () => void (ran = true))).toBe(false);
    expect(ran).toBe(false);
    finish();
    expect(await first).toBe(true);
    expect(await platformRepo.texts.asOnlyDispatcher(async () => void (ran = true))).toBe(true);
    expect(ran).toBe(true);
  });

  it('a text waiting when its switch goes off, or its number is removed, is not sent', async () => {
    const [ana, ben] = [await ready('ana', 0), await ready('ben', 1)];
    settle();
    await ask(ana, EVENT);
    await ask(ben, EVENT);
    await setTexts(ana, { event: false }, false);
    await call(world, ben, 'DELETE', '/api/v1/account/phone');
    expect(await world.texts.tick()).toMatchObject({ sent: 0 });
    expect(await rows({ userId: ana.userId })).toMatchObject([{ status: 'suppressed', reason: 'category_off' }]);
    expect(await rows({ userId: ben.userId })).toMatchObject([{ status: 'suppressed', reason: 'no_phone' }]);
    expect(world.sms.sent).toHaveLength(0);
  });

  it('a day later, writes down whether each player came back', async () => {
    const [ana, ben] = [await ready('ana', 0), await ready('ben', 1)];
    settle();
    await ask(ana, EVENT);
    await ask(ben, EVENT);
    expect(await world.texts.tick()).toMatchObject({ sent: 2 });
    const played = new Date(world.clock.now + 2 * HOUR);
    await prisma.gameParticipation.create({ data: { userId: ana.userId, gameId: 'quad', instanceId: 'f26', tenantId: TENANT_ID, firstAt: played, lastAt: played } });
    world.clock.now += 23 * HOUR;
    await world.texts.tick();
    expect((await rows()).map((r) => r.played)).toEqual([null, null]); // too soon to say
    world.clock.now += 2 * HOUR;
    await world.texts.tick();
    expect((await onlyRow({ userId: ana.userId })).played).toBe(true);
    expect((await onlyRow({ userId: ben.userId })).played).toBe(false);
  });

  it('forgets the words after 90 days and keeps every consent record', async () => {
    const ana = await ready('ana', 0);
    const ben = await signIn(world, 'ben');
    settle();
    await ask(ana, EVENT);
    await ask(ben, EVENT); // no phone: a row that only says so
    await world.texts.tick();
    const consents = await prisma.textConsent.count();
    expect((await onlyRow({ userId: ana.userId })).body).not.toBeNull();
    world.clock.now += 91 * DAY;
    await world.texts.tick();
    expect(await onlyRow({ userId: ana.userId })).toMatchObject({ status: 'sent', body: null });
    expect(await prisma.textMessage.count({ where: { body: { not: null } } })).toBe(0);
    expect(await rows({ userId: ben.userId })).toHaveLength(0);
    expect(await prisma.textConsent.count()).toBe(consents);
    expect(consents).toBe(4);
  });
});

// ---- Social texts ------------------------------------------------------------------------------

describe('texts about friends and guilds', () => {
  const befriendRequest = (from: Player, to: string) => call(world, from, 'POST', '/api/v1/friends/requests', { handle: to });

  it('a friend request to a player away two hours becomes one text, and requests close together share it', async () => {
    const ana = await ready('ana', 0, { social: true });
    const eve = await ready('eve', 1, { social: true });
    const [ben, cat, dee] = [await signIn(world, 'ben'), await signIn(world, 'cat'), await signIn(world, 'dee')];
    // eve was on the site a moment ago: the notification in the app is enough.
    expect((await befriendRequest(ben, 'eve')).status).toBe(201);
    expect(await rows({ userId: eve.userId })).toHaveLength(0);

    settle(3 * HOUR - 20 * MINUTE);
    expect((await befriendRequest(ben, 'ana')).status).toBe(201);
    const first = world.clock.now;
    world.clock.now += 5 * MINUTE;
    expect((await befriendRequest(cat, 'ana')).status).toBe(201);
    world.clock.now += 5 * MINUTE;
    expect((await befriendRequest(dee, 'ana')).status).toBe(201);
    expect(await onlyRow({ userId: ana.userId })).toMatchObject({ status: 'queued', kind: 'friend_request', names: ['ben', 'cat', 'dee'], dueAt: new Date(first + 15 * MINUTE) });
    expect(await world.texts.tick()).toMatchObject({ sent: 0 }); // still collecting
    world.clock.now += 5 * MINUTE;
    expect(await world.texts.tick()).toMatchObject({ sent: 1 });
    expect(world.sms.sent).toHaveLength(1);
    expect(world.sms.sent[0]?.body).toMatch(/^ben and 2 others added you on Afterclass\. https:\/\/afterclass\.localhost\/t\/[0-9a-f]{10} Reply STOP to cancel\.$/);
  });

  it('a sender who deleted their account is never named, even in a text written just after', async () => {
    await ready('ana', 0, { social: true });
    const [ben, cat] = [await signIn(world, 'ben'), await signIn(world, 'cat')];
    settle(3 * HOUR - 20 * MINUTE);
    expect((await befriendRequest(ben, 'ana')).status).toBe(201);
    expect((await befriendRequest(cat, 'ana')).status).toBe(201);
    // ben is gone, but his request was already past the sign-in check and joined the text after the cleanup.
    await prisma.user.update({ where: { id: ben.userId }, data: { status: 'deleted' } });
    world.clock.now += 16 * MINUTE;
    expect(await world.texts.tick()).toMatchObject({ sent: 1 });
    expect(world.sms.sent[0]?.body).toMatch(/^cat added you on Afterclass\./);
  });

  it('a text queued before sender ids were kept is not joined, so no id is ever beside another name', async () => {
    const ana = await ready('ana', 0, { social: true });
    const [ben, cat] = [await signIn(world, 'ben'), await signIn(world, 'cat')];
    settle(3 * HOUR - 20 * MINUTE);
    expect((await befriendRequest(ben, 'ana')).status).toBe(201);
    await prisma.textMessage.updateMany({ where: { userId: ana.userId }, data: { about: [] } });
    expect((await befriendRequest(cat, 'ana')).status).toBe(201);
    const waiting = await rows({ userId: ana.userId });
    expect(waiting.find((r) => r.names.includes('ben'))).toMatchObject({ names: ['ben'], about: [] });
    for (const r of waiting.filter((r) => !r.names.includes('ben') && r.names.length > 0)) expect(r).toMatchObject({ names: ['cat'], about: [cat.userId] });
  });

  it('a text about nobody but a deleted sender is not sent', async () => {
    const ana = await ready('ana', 0, { social: true });
    const ben = await signIn(world, 'ben');
    settle(3 * HOUR - 20 * MINUTE);
    expect((await befriendRequest(ben, 'ana')).status).toBe(201);
    await prisma.user.update({ where: { id: ben.userId }, data: { status: 'deleted' } });
    world.clock.now += 16 * MINUTE;
    expect(await world.texts.tick()).toMatchObject({ sent: 0 });
    expect(world.sms.sent).toHaveLength(0);
    expect(await onlyRow({ userId: ana.userId })).toMatchObject({ status: 'expired', names: [] });
  });

  it('a guild invitation texts the invited friend with the guild name, if they chose social texts', async () => {
    const ana = await ready('ana', 0, { social: true });
    const cat = await ready('cat', 1, { game: true });
    const ben = await signIn(world, 'ben');
    await befriend(world, ben, ana);
    await befriend(world, ben, cat);
    await give(ben, 100);
    const guild = await call<{ slug: string }>(world, ben, 'POST', '/api/v1/guilds', { name: 'Night Owls', tag: 'OWL' });
    expect(guild.status).toBe(201);
    settle(3 * HOUR - 20 * MINUTE);
    expect((await call(world, ben, 'POST', `/api/v1/guilds/${guild.body.slug}/invites`, { handle: 'ana' })).status).toBe(201);
    expect((await call(world, ben, 'POST', `/api/v1/guilds/${guild.body.slug}/invites`, { handle: 'cat' })).status).toBe(201);
    world.clock.now += 15 * MINUTE;
    expect(await world.texts.tick()).toMatchObject({ sent: 1 });
    expect(world.sms.sent.map((m) => m.to)).toEqual([phoneOf(0)]);
    expect(world.sms.sent[0]?.body).toMatch(/^ben invited you to Night Owls on Afterclass\. https:\/\/afterclass\.localhost\/t\/[0-9a-f]{10}/);
    expect(await rows({ userId: cat.userId })).toMatchObject([{ status: 'suppressed', reason: 'category_off' }]);
  });
});

// ---- The provider's webhook --------------------------------------------------------------------

describe('the provider webhook', () => {
  it('accepts only events the provider signed, within five minutes', async () => {
    const hello = { from: { phone_number: phoneOf(0) }, text: 'hello' };
    const good = await webhook('message.received', hello);
    expect(good.statusCode).toBe(200);
    expect(good.json()).toEqual({ received: true });
    expect((await webhook('message.received', hello, { tamper: true })).statusCode).toBe(401);
    expect((await webhook('message.received', hello, { unsigned: true })).statusCode).toBe(401);
    expect((await webhook('message.received', hello, { key: generateKeyPairSync('ed25519').privateKey })).statusCode).toBe(401);
    expect((await webhook('message.received', hello, { at: world.clock.now - 6 * MINUTE })).statusCode).toBe(401);
    expect((await webhook('message.received', hello, { at: world.clock.now + 6 * MINUTE })).statusCode).toBe(401);
    expect((await webhook('message.received', hello, { at: world.clock.now - 4 * MINUTE })).statusCode).toBe(200);
    // Signed, but not an event.
    expect((await webhook('message.received', {})).statusCode).toBe(422);
    expect(await prisma.textWebhookEvent.count()).toBe(2);
  });

  it('answers 503 until the provider key is configured', async () => {
    await world.app.close();
    world = await makeWorld({ at: START, texts: {} });
    expect((await said(phoneOf(0), 'STOP')).statusCode).toBe(503);
    expect(await prisma.textStop.count()).toBe(0);
  });

  it('STOP in every spelling is honored, confirmed exactly once, and undone only by START', async () => {
    await ready('ana', 0);
    expect(STOPPED).toBe("You're unsubscribed from Afterclass texts. No more messages. Reply START to rejoin.");
    for (const word of ['STOP', 'stopall', 'End', 'UNSUBSCRIBE', 'cancel', 'Quit', 'REVOKE', 'opt out', 'Stop texting me', 'STOP.']) {
      settle(2 * HOUR); // replies to one number are capped per hour
      expect((await said(phoneOf(0), word)).statusCode, word).toBe(200);
      expect(world.sms.sent.map((m) => [m.to, m.body]), word).toEqual([[phoneOf(0), STOPPED]]);
      expect(await prisma.textStop.count()).toBe(1);
      await said(phoneOf(0), word); // saying it again changes nothing and is not confirmed again
      expect(world.sms.sent).toHaveLength(1);
      await said(phoneOf(0), 'START');
      expect(world.sms.sent.map((m) => m.body)).toEqual([STOPPED, STARTED]);
      expect(await prisma.textStop.count()).toBe(0);
    }
  });

  it('STOP turns every category off on the record and overrides the settings page until START, which turns nothing on', async () => {
    const ana = await ready('ana', 0);
    settle();
    await ask(ana, EVENT);
    await world.texts.tick();
    await ask(ana, SOCIAL); // still waiting when she says stop
    world.clock.now += 30 * MINUTE;
    world.sms.sent.length = 0;

    await said(phoneOf(0), 'Stop');
    expect(await prefs(ana)).toMatchObject({ stopped: true, texts: NONE });
    const records = await prisma.textConsent.findMany({ where: { source: 'stop_keyword' } });
    expect(records.map((r) => [r.category, r.granted, r.ip]).sort()).toEqual([['event', false, null], ['game', false, null], ['release', false, null], ['social', false, null]]);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: ana.userId } })).smsMarketingConsentAt).toBeNull();
    // The text she answered is marked, for the stats.
    expect((await onlyRow({ kind: EVENT.kind })).stoppedAt).toEqual(new Date(world.clock.now));
    expect((await setTexts(ana, { game: true })).status).toBe(409);
    expect(await world.texts.tick()).toMatchObject({ sent: 0 });
    expect(await rows({ kind: SOCIAL.kind })).toMatchObject([{ status: 'suppressed' }]);
    expect(world.sms.sent.map((m) => m.body)).toEqual([STOPPED]);

    await said(phoneOf(0), 'start');
    expect(await prefs(ana)).toMatchObject({ stopped: false, texts: NONE });
    expect(world.sms.sent.map((m) => m.body)).toEqual([STOPPED, STARTED]);
    // Choosing again is a fresh opt-in, confirmed like the first.
    expect((await setTexts(ana, { game: true })).status).toBe(200);
    expect(world.sms.sent.map((m) => m.body)).toEqual([STOPPED, STARTED, TEXTS_ON]);
  });

  it('HELP is answered once each time, with who we are, the cost line, how to stop and where to ask; other words are ignored', async () => {
    await ready('ana', 0);
    settle();
    await said(phoneOf(0), 'help');
    expect(world.sms.sent).toHaveLength(1);
    expect(world.sms.sent[0]).toMatchObject({ to: phoneOf(0) });
    expect(world.sms.sent[0]?.body).toBe('Afterclass: texts about the campus games you play. Msg & data rates may apply. Reply STOP to cancel. Help: help@afterclass.example');
    for (const word of ['hello there', 'who is this?', '']) await said(phoneOf(0), word);
    expect(world.sms.sent).toHaveLength(1);
    // A number we have never seen gets the same answer.
    await said(phoneOf(7), 'INFO');
    expect(world.sms.sent.map((m) => m.to)).toEqual([phoneOf(0), phoneOf(7)]);
    // Asking over and over stops being answered: three replies an hour to one number.
    for (let i = 0; i < 4; i++) await said(phoneOf(0), 'HELP');
    expect(world.sms.sent.filter((m) => m.to === phoneOf(0))).toHaveLength(3);
    expect(await prisma.textStop.count()).toBe(0);
  });

  it('does not reply when the provider already answered the keyword, and still honors it', async () => {
    const ana = await ready('ana', 0);
    settle();
    await said(phoneOf(0), 'STOP', { autoresponse_type: 'STOP' });
    expect(world.sms.sent).toHaveLength(0);
    expect(await prefs(ana)).toMatchObject({ stopped: true, texts: NONE });
    await said(phoneOf(0), 'START', { autoresponse_type: 'START' });
    expect(world.sms.sent).toHaveLength(0);
    expect((await prefs(ana)).stopped).toBe(false);
  });

  it('a STOP from a number nobody verified is kept, and the number cannot be added until it says START', async () => {
    await said(phoneOf(9), 'STOP');
    expect(world.sms.sent.map((m) => [m.to, m.body])).toEqual([[phoneOf(9), STOPPED]]);
    const ana = await signIn(world, 'ana');
    expect((await sendCode(ana, phoneOf(9))).status).toBe(409);
    expect(world.sms.sent).toHaveLength(1);
    await said(phoneOf(9), 'START');
    expect((await sendCode(ana, phoneOf(9))).status).toBe(200);
  });

  it('handles each event once, however many times the provider delivers it', async () => {
    await ready('ana', 0);
    settle();
    for (let i = 0; i < 3; i++) expect((await said(phoneOf(0), 'HELP', {}, 'evt_repeat')).statusCode).toBe(200);
    expect(world.sms.sent).toHaveLength(1);
    for (let i = 0; i < 3; i++) await said(phoneOf(0), 'STOP', {}, 'evt_stop');
    expect(world.sms.sent.map((m) => m.body).filter((b) => b === STOPPED)).toHaveLength(1);
    expect(await prisma.textWebhookEvent.count()).toBe(2);
  });

  it('records delivery receipts, and takes a carrier opt-out as a STOP', async () => {
    const ana = await ready('ana', 0);
    settle();
    await ask(ana, EVENT);
    await ask(ana, SOCIAL);
    expect(await world.texts.tick()).toMatchObject({ sent: 2 });
    const [first, second] = world.sms.sent;

    world.clock.now += MINUTE;
    expect((await receipt(first!.providerId, 'delivered', phoneOf(0))).statusCode).toBe(200);
    expect(await onlyRow({ providerId: first!.providerId })).toMatchObject({ status: 'delivered', deliveredAt: new Date(world.clock.now) });
    // A late failure report does not undo a delivery.
    await receipt(first!.providerId, 'delivery_failed', phoneOf(0), '40008');
    expect((await onlyRow({ providerId: first!.providerId })).status).toBe('delivered');

    await receipt(second!.providerId, 'delivery_failed', phoneOf(0), '40008');
    expect(await onlyRow({ providerId: second!.providerId })).toMatchObject({ status: 'failed', reason: 'undelivered', errorCode: '40008' });
    expect((await prisma.textPreference.findUniqueOrThrow({ where: { userId: ana.userId } })).failures).toBe(1);
    // A receipt for a text we never sent is acknowledged and ignored.
    expect((await receipt('msg_unknown', 'delivered', phoneOf(0))).statusCode).toBe(200);

    world.clock.now += DAY;
    world.sms.sent.length = 0;
    await ask(ana, EVENT);
    await world.texts.tick();
    await receipt(world.sms.sent[0]!.providerId, 'sending_failed', phoneOf(0), '40300'); // "blocked: the recipient sent STOP"
    expect(await prisma.textStop.count({ where: { phoneE164: phoneOf(0) } })).toBe(1);
    expect(await prefs(ana)).toMatchObject({ stopped: true, texts: NONE });
    expect(world.sms.sent).toHaveLength(1); // no reply to a STOP we only heard about
  });
});

// ---- Tracked links -----------------------------------------------------------------------------

describe('the link in a text', () => {
  const follow = (code: string) => world.app.inject({ method: 'GET', url: `/api/v1/t/${code}`, headers: { host: 'afterclass.localhost' } });

  it('records the first open and sends the browser to the stored path on our own site, nowhere else', async () => {
    const ana = await ready('ana', 0);
    settle();
    await ask(ana);
    await world.texts.tick();
    const code = /\/t\/([0-9a-f]{10})/.exec(world.sms.sent[0]?.body ?? '')?.[1] ?? '';
    world.clock.now += MINUTE;
    const opened = await follow(code);
    expect(opened.statusCode).toBe(302);
    expect(opened.headers.location).toBe('/canvas');
    const clickedAt = new Date(world.clock.now);
    expect((await onlyRow()).clickedAt).toEqual(clickedAt);
    world.clock.now += HOUR;
    expect((await follow(code)).headers.location).toBe('/canvas');
    expect((await onlyRow()).clickedAt).toEqual(clickedAt);

    for (const unknown of ['0000000000', 'nope', '..%2F..%2Fadmin', 'https:%2F%2Fevil.example']) {
      const res = await follow(unknown);
      expect([res.statusCode, res.headers.location], unknown).toEqual([302, '/']);
    }
    // Even a stored path that was tampered with cannot send anyone off the site.
    for (const path of ['https://evil.example/', '//evil.example', '/\\evil.example']) {
      await prisma.textMessage.updateMany({ where: { linkCode: code }, data: { path } });
      expect((await follow(code)).headers.location, path).toBe('/');
    }
  });
});

// ---- Staff numbers -----------------------------------------------------------------------------

describe('staff statistics', () => {
  interface Stats { days: number; holdoutPercent: number; budget: Record<string, number>; kinds: contracts.TextKindStats[] }
  const stats = (p: Player | null, days?: number) => call<Stats>(world, p, 'GET', `/api/v1/staff/texts/stats${days ? `?days=${days}` : ''}`);

  it('adds up a small synthetic set, and reports an effect only when both groups are big enough', async () => {
    const admin = await signIn(world, 'ana');
    await promote(admin, 'admin');
    const now = new Date(world.clock.now);
    const base = { tenantId: TENANT_ID, category: 'game', createdAt: now };
    const sent = (kind: string, n: number, played: number, extra: (i: number) => Record<string, unknown> = () => ({})) =>
      Array.from({ length: n }, (_, i) => ({ ...base, kind, status: 'sent', sentAt: now, costMicros: 9800, played: i < played, ...extra(i) }));
    const held = (kind: string, n: number, played: number) =>
      Array.from({ length: n }, (_, i) => ({ ...base, kind, status: 'suppressed', reason: 'holdout', dueAt: now, played: i < played }));
    const some = (kind: string, n: number, data: Record<string, unknown>) => Array.from({ length: n }, () => ({ ...base, kind, ...data }));
    await prisma.textMessage.createMany({
      data: [
        // battery_full: 40 sent (20 came back), 40 held out (10 came back).
        ...sent('battery_full', 40, 20, (i) => ({ ...(i < 30 ? { status: 'delivered' } : {}), ...(i < 5 ? { clickedAt: now } : {}), ...(i < 2 ? { stoppedAt: now } : {}) })),
        ...held('battery_full', 40, 10),
        ...some('battery_full', 3, { status: 'failed', reason: 'send_failed' }),
        ...some('battery_full', 4, { status: 'suppressed', reason: 'category_off' }),
        ...some('battery_full', 2, { status: 'suppressed', reason: 'cap_day' }),
        ...some('battery_full', 1, { status: 'expired', reason: 'quiet_hours' }),
        ...some('battery_full', 1, { status: 'queued', dueAt: now }),
        // A send that never finished: its reservation holds budget room but is no cost of the kind.
        ...some('battery_full', 1, { status: 'sending', costMicros: 9800 }),
        // Too few to say anything.
        ...sent('weekly_release', 10, 5),
        ...held('weekly_release', 10, 0),
        // Enough, and the texted group did worse.
        ...sent('event_starting', 30, 3),
        ...held('event_starting', 30, 6),
        // Another university, and an old row outside the window.
        ...some('battery_full', 5, { tenantId: 'ten_other', status: 'sent', sentAt: now, costMicros: 9800 }),
        ...some('battery_full', 1, { status: 'suppressed', reason: 'cap_week', createdAt: new Date(now.getTime() - 40 * DAY) }),
      ],
    });

    const res = await stats(admin);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ days: 30, holdoutPercent: 0, budget: { dailyUsd: 3, monthlyUsd: 40, spentTodayUsd: 0.8428, spentMonthUsd: 0.8428 } });
    expect(res.body.kinds.map((k) => k.kind)).toEqual(['battery_full', 'event_starting', 'weekly_release']);
    expect(res.body.kinds[0]).toEqual({
      kind: 'battery_full', requested: 92, queued: 1, sent: 40, delivered: 30, failed: 3, expired: 1,
      suppressed: { holdout: 40, category_off: 4, cap_day: 2 },
      clicks: 5, clickRate: 0.125, stops: 2, costUsd: 0.392,
      effect: { estimate: true, sent: { texts: 40, played: 20, rate: 0.5 }, holdout: { texts: 40, played: 10, rate: 0.25 }, difference: 0.25, costPerReturnUsd: 0.04 },
    });
    expect(res.body.kinds[1]?.effect).toEqual({ estimate: true, sent: { texts: 30, played: 3, rate: 0.1 }, holdout: { texts: 30, played: 6, rate: 0.2 }, difference: -0.1, costPerReturnUsd: null });
    expect(res.body.kinds[2]?.effect).toEqual({ estimate: true, sent: { texts: 10, played: 5, rate: 0.5 }, holdout: { texts: 10, played: 0, rate: 0 }, difference: null, costPerReturnUsd: null });
    expect((await stats(admin, 90)).body.kinds[0]).toMatchObject({ requested: 93, suppressed: { cap_week: 1 } });
    await prisma.textMessage.deleteMany({});
  });

  it('is for admins only and holds no phone number', async () => {
    const ana = await ready('ana', 0);
    const mod = await signIn(world, 'moe');
    const boss = await signIn(world, 'boss');
    await promote(mod, 'moderator');
    await promote(boss, 'admin');
    settle();
    await ask(ana, EVENT);
    await world.texts.tick();
    expect((await stats(null)).status).toBe(401);
    expect((await stats(ana)).status).toBe(403);
    expect((await stats(mod)).status).toBe(403);
    const res = await stats(boss);
    expect(res.status).toBe(200);
    expect(res.body.kinds.map((k) => [k.kind, k.sent])).toEqual([['event_starting', 1], ['texts_on', 1], ['verify_code', 1]]);
    expect(res.raw).not.toMatch(/555|\+1\d{10}|phone/i);
  });
});

// ---- Privacy -----------------------------------------------------------------------------------

describe('privacy', () => {
  it('no response, log line, warning, notification or stored row carries a phone number or a code', async () => {
    const logs: string[] = [];
    await start({}, logs);
    const said_: string[] = [];
    const http = async (p: Player | null, method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, payload?: unknown) => {
      const res = await call(world, p, method, url, payload);
      said_.push(res.raw);
      return res;
    };
    const PHONE = '+12015550123';
    const ana = await signIn(world, 'ana');
    const ben = await signIn(world, 'ben');
    const boss = await signIn(world, 'boss');
    await promote(boss, 'admin');

    world.sms.failures.push(new TextSendError('transient', 'network'));
    expect((await http(ana, 'POST', '/api/v1/account/phone', { phone: PHONE })).status).toBe(502);
    expect((await http(ana, 'POST', '/api/v1/account/phone', { phone: PHONE })).status).toBe(200);
    const code = lastCode();
    expect((await http(ana, 'POST', '/api/v1/account/phone/verify', { code: code === '000000' ? '000001' : '000000' })).status).toBe(422);
    expect((await http(ana, 'POST', '/api/v1/account/phone/verify', { code })).status).toBe(200);
    expect((await http(ben, 'POST', '/api/v1/account/phone', { phone: PHONE })).status).toBe(200);
    expect((await http(ben, 'POST', '/api/v1/account/phone/verify', { code: lastCode() })).status).toBe(409);
    const benCode = lastCode();
    await http(ana, 'PUT', PREFS, { texts: ALL, consent: true, disclosure: VERSION });
    await http(ana, 'GET', PREFS);
    await http(ana, 'GET', '/api/v1/account');
    settle(3 * HOUR - 20 * MINUTE);
    await http(ben, 'POST', '/api/v1/friends/requests', { handle: 'ana' });
    await ask(ana, EVENT);
    world.sms.failures.push(new TextSendError('permanent', '40008'));
    await world.texts.tick();
    world.clock.now += 15 * MINUTE;
    await world.texts.tick();
    said_.push((await receipt(world.sms.sent.at(-1)!.providerId, 'delivered', PHONE)).body);
    said_.push((await said(PHONE, 'HELP')).body);
    said_.push((await said(PHONE, 'STOP')).body);
    said_.push((await webhook('message.received', { from: { phone_number: PHONE }, text: 'hi' }, { tamper: true })).body);
    await http(ana, 'GET', PREFS);
    await http(ana, 'GET', '/api/v1/notifications');
    await http(boss, 'GET', '/api/v1/staff/texts/stats');
    await http(ana, 'DELETE', '/api/v1/account/phone');

    const stored = JSON.stringify([
      await prisma.notification.findMany(), await prisma.textMessage.findMany(), await prisma.textConsent.findMany(), await prisma.textPreference.findMany(),
      await prisma.textWebhookEvent.findMany(), await prisma.ledgerEntry.findMany(),
    ]);
    expect(logs.length).toBeGreaterThan(20);
    const spoken = [...said_, ...logs, ...world.warnings].join('\n');
    for (const number of ['2015550123', '201555', '5550123', '555-0123']) {
      expect(spoken).not.toContain(number);
      expect(stored).not.toContain(number);
    }
    // A code is six digits standing alone; hashes and ids are not searched for it (they are hex and could hold any run of digits).
    for (const secret of [code, benCode]) expect(spoken).not.toMatch(new RegExp(`(?<![0-9a-f])${secret}(?![0-9a-f])`));
    expect(JSON.stringify(await prisma.notification.findMany())).not.toMatch(new RegExp(`${code}|${benCode}`));
    // What the player does see of the number is its last four, masked.
    expect(spoken).toContain('•••• 0123');
  });
});
