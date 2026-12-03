// "Add your school": students of a university that is not on Afterclass ask for it, anyone can see
// the confirmed demand, and staff review it. These tests go at the promises one by one: nothing is
// counted before it is confirmed, nothing is counted twice, no answer or log line carries an
// address, and no request ever opens a campus.
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { platform as contracts, tenant } from '@quad/core';
import { TENANTS } from '@quad/config';
import { GAME_HOST, SITE_URL, call, makeWorld, prisma, promote, reset, seedWorld, signIn, useGameHost, type Player, type World } from './harness.js';

useGameHost();

type View = contracts.SchoolView;
type StaffView = contracts.StaffSchool;
interface Problem {
  error?: { code: string; message: string };
}

const HOUR = 3_600_000;
/** A school no list knows: students type its name. Its addresses end in example.edu. */
const ESU = { name: 'Example State University' };
const ESU_SLUG = 'example-state-university';

let world: World;

async function start(over: Parameters<typeof makeWorld>[0] = {}): Promise<void> {
  await world?.app.close();
  await reset();
  await seedWorld();
  world = await makeWorld(over);
}

beforeEach(() => start());
afterEach(() => {
  // A test that opens a campus adds it to the registry by hand, as a person would. Take it out again.
  (TENANTS as tenant.TenantConfig[]).length = 1;
});
afterAll(async () => {
  await world?.app.close();
  await prisma.$disconnect();
});

const ask = (school: unknown, email: string, notify = false) =>
  call<{ status?: string } & Problem>(world, null, 'POST', '/api/v1/schools/interest', { school, email, notify });
/** The newest mail to an address, as the capturing transport saw it. Nothing is ever really sent. */
const mailTo = (email: string) => world.mail.messages.findLast((m) => m.to === email);
const tokenIn = (text: string | undefined, page: 'confirm' | 'unsubscribe'): string => new RegExp(`/schools/${page}\\?token=([\\w.]+)`).exec(text ?? '')?.[1] ?? '';
const confirm = (token: string) => call<{ school: View } & Problem>(world, null, 'POST', '/api/v1/schools/interest/confirm', { token });
const unsubscribe = (token: unknown) => call<{ status?: string }>(world, null, 'POST', '/api/v1/schools/interest/unsubscribe', { token });
/** Ask and confirm: one counted student. */
async function join(school: unknown, email: string, notify = false): Promise<View> {
  const asked = await ask(school, email, notify);
  if (asked.status !== 202) throw new Error(`ask failed: ${asked.status} ${asked.raw}`);
  const done = await confirm(tokenIn(mailTo(email)?.text, 'confirm'));
  if (done.status !== 200) throw new Error(`confirm failed: ${done.status} ${done.raw}`);
  return done.body.school;
}
const school = (slug: string) => call<{ school: View }>(world, null, 'GET', `/api/v1/schools/${slug}`);
const search = async (q: string): Promise<View[]> => (await call<{ schools: View[] }>(world, null, 'GET', `/api/v1/schools?q=${encodeURIComponent(q)}`)).body.schools;
async function admin(): Promise<Player> {
  const player = await signIn(world, 'ada');
  await promote(player, 'admin');
  return player;
}
const staffList = async (p: Player): Promise<StaffView[]> => (await call<{ schools: StaffView[] }>(world, p, 'GET', '/api/v1/staff/schools')).body.schools;
const patch = (p: Player | null, slug: string, payload: unknown) => call<{ school: StaffView } & Problem>(world, p, 'PATCH', `/api/v1/staff/schools/${slug}`, payload);
const merge = (p: Player | null, slug: string, into: unknown) => call<{ school: StaffView } & Problem>(world, p, 'POST', `/api/v1/staff/schools/${slug}/merge`, { into });
const notifyLaunch = (p: Player | null, slug: string) => call<{ sent: number; failed: number } & Problem>(world, p, 'POST', `/api/v1/staff/schools/${slug}/notify-launch`, {});
const interestOf = (email: string) => prisma.schoolInterest.findFirst({ where: { notifyEmail: email } });

/** Verify and approve a requested school, then add its campus to the registry: what a launch is. */
async function launch(p: Player, slug: string): Promise<void> {
  expect((await patch(p, slug, { verified: true })).status).toBe(200);
  const approved = await patch(p, slug, { status: 'approved' });
  expect(approved.status).toBe(200);
  const sheet = approved.body.school.launchSheet;
  if (!sheet) throw new Error('an approved school comes with its launch sheet');
  (TENANTS as tenant.TenantConfig[]).push(sheet.tenant);
}

describe('asking for a school', () => {
  it('needs no account: a student asks, confirms by mail and is counted', async () => {
    expect((await school('princeton')).body.school).toEqual({
      slug: 'princeton', name: 'Princeton University', status: 'unrequested', count: 0, threshold: 100, domains: ['princeton.edu'], recognized: true,
    });

    const asked = await ask('princeton', 'student@princeton.edu');
    expect(asked.status).toBe(202);
    expect(asked.body).toEqual({ status: 'sent' });
    // Asking is not being counted.
    expect((await school('princeton')).body.school).toMatchObject({ status: 'unrequested', count: 0 });

    const mail = mailTo('student@princeton.edu');
    expect(mail?.subject).toBe('Confirm your request for Afterclass at Princeton University');
    expect(mail?.text).toContain(`${SITE_URL}/schools/confirm?token=`);
    expect(mail?.html).toContain(`href="${SITE_URL}/schools/confirm?token=`);
    expect(mail?.text).not.toContain('/schools/unsubscribe');

    const confirmed = await confirm(tokenIn(mail?.text, 'confirm'));
    expect(confirmed.status).toBe(200);
    expect(confirmed.body.school).toMatchObject({ slug: 'princeton', status: 'requested', count: 1 });
    expect((await school('princeton')).body.school.count).toBe(1);
    expect(await prisma.user.count()).toBe(0);
  });

  it('never counts an address nobody confirmed', async () => {
    for (const name of ['a', 'b', 'c']) expect((await ask('princeton', `${name}@princeton.edu`)).status).toBe(202);
    expect((await school('princeton')).body.school).toMatchObject({ status: 'unrequested', count: 0 });
    expect((await search('princeton'))[0]).toMatchObject({ slug: 'princeton', status: 'unrequested', count: 0 });
    const row = (await staffList(await admin())).find((s) => s.slug === 'princeton');
    expect(row).toMatchObject({ count: 0, unconfirmed: 3 });
  });

  it('counts one address once, however it is spelled', async () => {
    expect((await join('princeton', 'student@princeton.edu')).count).toBe(1);
    const mails = world.mail.messages.length;
    // The last one is the same mailbox name at another of the school's mail hosts: still one student.
    // Four tries: with the first ask they use up the address's whole hourly budget, since every spelling is one address.
    for (const again of ['student@princeton.edu', 'Student@Princeton.EDU', '  student+quad@princeton.edu ', 'student@cs.princeton.edu']) {
      expect((await ask('princeton', again)).status, again).toBe(202);
    }
    expect(world.mail.messages.length).toBe(mails);
    expect((await school('princeton')).body.school.count).toBe(1);
    expect(await prisma.schoolInterest.count()).toBe(1);
    expect((await ask('princeton', 'STUDENT@cs.princeton.edu')).status).toBe(429);
  });

  it('counts one address for one school, whichever it asks for later', async () => {
    // Two requested schools that take the same domain: students typed two different names.
    const first = await join(ESU, 'sam@example.edu');
    const second = await join({ name: 'Example Tech' }, 'kim@example.edu');
    expect(first.slug).not.toBe(second.slug);

    const mails = world.mail.messages.length;
    expect((await ask(second.slug, 'sam@example.edu')).status).toBe(202);
    expect(world.mail.messages.length).toBe(mails);
    expect((await school(first.slug)).body.school.count).toBe(1);
    expect((await school(second.slug)).body.school.count).toBe(1);
    expect(await prisma.schoolInterest.count()).toBe(2);
  });

  it('lets an address that has not confirmed change school, and counts it only where it confirms', async () => {
    const first = await join(ESU, 'sam@example.edu');
    const second = await join({ name: 'Example Tech' }, 'kim@example.edu');

    await ask(first.slug, 'lee@example.edu');
    const stale = tokenIn(mailTo('lee@example.edu')?.text, 'confirm');
    await ask(second.slug, 'lee@example.edu');
    const fresh = tokenIn(mailTo('lee@example.edu')?.text, 'confirm');
    expect(fresh).not.toBe(stale);

    expect((await confirm(stale)).status).toBe(409);
    expect((await confirm(fresh)).body.school).toMatchObject({ slug: second.slug, count: 2 });
    expect((await school(first.slug)).body.school.count).toBe(1);
  });
});

describe('a school that is not on the list', () => {
  it('is made from a typed name and an academic address, for staff to verify', async () => {
    const made = await join({ name: '  Example   State University ' }, 'sam@cs.example.edu');
    expect(made).toEqual({
      slug: ESU_SLUG, name: 'Example State University', status: 'requested', count: 1, threshold: 100, domains: ['example.edu'], recognized: false,
    });
    // A second student typing the same name joins the same school.
    expect(await join({ name: 'example state university' }, 'kim@example.edu')).toMatchObject({ slug: ESU_SLUG, count: 2 });
    expect(await prisma.school.count()).toBe(1);
  });

  it('is shown to nobody until one student has confirmed', async () => {
    await ask(ESU, 'sam@example.edu');
    expect(await search('example state')).toEqual([]);
    expect((await school(ESU_SLUG)).status).toBe(404);
    expect((await ask(ESU_SLUG, 'kim@example.edu')).status).toBe(404);

    await confirm(tokenIn(mailTo('sam@example.edu')?.text, 'confirm'));
    expect(await search('example state')).toMatchObject([{ slug: ESU_SLUG, status: 'requested', count: 1, recognized: false }]);
    expect((await school(ESU_SLUG)).status).toBe(200);
  });

  it('refuses names and addresses that cannot be a school', async () => {
    const refused: Array<[unknown, string]> = [
      [ESU, 'sam@example.com'], // not a university address
      [{ name: 'Visit example.com now' }, 'sam@example.edu'], // a link, not a name
      [{ name: 'ab' }, 'sam@example.edu'],
      [{ name: 'Admin' }, 'sam@example.edu'], // reserved
      [{ name: 123 }, 'sam@example.edu'],
      [{}, 'sam@example.edu'],
    ];
    for (const [target, email] of refused) expect((await ask(target, email)).status, JSON.stringify(target)).toBe(422);
    expect(await prisma.school.count()).toBe(0);
    expect(world.mail.messages).toEqual([]);
  });

  it('uses the listed school when the name or the address already identifies one', async () => {
    // The address decides: a Princeton address counts for Princeton, whatever was typed.
    expect(await join({ name: 'Princeton Univ' }, 'student@princeton.edu')).toMatchObject({ slug: 'princeton', count: 1 });
    // A listed school's name, or what students call it, with another school's address is refused.
    for (const name of ['Princeton University', 'MIT', 'nyu']) {
      const res = await ask({ name }, 'sam@example.edu');
      expect(res.status, name).toBe(422);
    }
    // A campus that already plays is not requested again, by name or by address.
    expect((await ask({ name: 'Rutgers' }, 'sam@example.edu')).status).toBe(409);
    expect((await ask({ name: 'Some Other College' }, 'student@rutgers.edu')).status).toBe(409);
    expect(await prisma.school.count()).toBe(1);
  });
});

describe('what is refused', () => {
  it('refuses an address from another domain', async () => {
    const wrong = await ask('princeton', 'student@nyu.edu');
    expect(wrong.status).toBe(422);
    expect(wrong.body.error?.message).toContain('princeton.edu');
    expect((await ask('princeton', 'student@notprinceton.edu')).status).toBe(422);
    expect((await ask('princeton', 'student@princeton.edu.example.com')).status).toBe(422);
    // A subdomain of the school's domain is the school's.
    expect((await ask('princeton', 'student@cs.princeton.edu')).status).toBe(202);
    expect(await prisma.schoolInterest.count()).toBe(1);
  });

  it('refuses personal mail providers, broken addresses and broken requests', async () => {
    const personal = await ask('princeton', 'student@gmail.com');
    expect(personal.status).toBe(422);
    expect(personal.body.error?.message).toContain('not a personal one');
    for (const email of ['not-an-address', 'student@', '@princeton.edu', '']) expect((await ask('princeton', email)).status, email).toBe(422);
    expect((await ask(undefined, 'student@princeton.edu')).status).toBe(422);
    expect((await ask(42, 'student@princeton.edu')).status).toBe(422);
    expect((await ask('no-such-school', 'student@princeton.edu')).status).toBe(404);
    expect((await ask('rutgers', 'student@rutgers.edu')).status).toBe(409);
    expect(world.mail.messages).toEqual([]);
    expect(await prisma.schoolInterest.count()).toBe(0);
  });

  it('answers the same whether an address is new, waiting or already counted', async () => {
    const fresh = await ask('princeton', 'student@princeton.edu');
    const waiting = await ask('princeton', 'student@princeton.edu');
    await confirm(tokenIn(mailTo('student@princeton.edu')?.text, 'confirm'));
    const counted = await ask('princeton', 'student@princeton.edu');
    for (const res of [waiting, counted]) {
      expect(res.status).toBe(fresh.status);
      expect(res.raw).toBe(fresh.raw);
    }
    // A refusal is about the request, never about who registered: the same for a counted address and a new one.
    const known = await ask('nyu', 'student@princeton.edu');
    const unknown = await ask('nyu', 'someone@princeton.edu');
    expect([known.status, known.body.error?.message]).toEqual([unknown.status, unknown.body.error?.message]);
  });

  it('refuses every request while the server has no key to hash addresses with', async () => {
    await start({ hashSecret: null });
    expect((await ask('princeton', 'student@princeton.edu')).status).toBe(503);
    expect(await prisma.schoolInterest.count()).toBe(0);
    expect((await search('princeton'))[0]?.slug).toBe('princeton');
  });
});

describe('confirmation links', () => {
  it('stop working after a day if unused, and keep answering once used', async () => {
    await ask('princeton', 'student@princeton.edu');
    const late = tokenIn(mailTo('student@princeton.edu')?.text, 'confirm');
    world.clock.now += 24 * HOUR + 1000;
    const expired = await confirm(late);
    expect(expired.status).toBe(409);
    expect(expired.body.error?.message).toContain('expired');
    expect((await school('princeton')).body.school.count).toBe(0);

    await ask('princeton', 'student@princeton.edu');
    const token = tokenIn(mailTo('student@princeton.edu')?.text, 'confirm');
    expect(token).not.toBe(late);
    expect((await confirm(token)).body.school.count).toBe(1);
    // Using the link again, even much later, changes nothing and answers the same.
    expect((await confirm(token)).body.school.count).toBe(1);
    world.clock.now += 48 * HOUR;
    const again = await confirm(token);
    expect([again.status, again.body.school.count]).toEqual([200, 1]);

    for (const bad of [late, 'nope', 'f'.repeat(64), '']) expect((await confirm(bad)).status, bad).toBe(409);
    expect((await call(world, null, 'POST', '/api/v1/schools/interest/confirm', {})).status).toBe(409);
    expect(await prisma.schoolInterest.count({ where: { verifiedAt: { not: null } } })).toBe(1);
  });
});

describe('limits', () => {
  it('mails one address at most three times while a link is alive, then stops answering it', async () => {
    for (let i = 0; i < 5; i++) expect((await ask('princeton', 'student@princeton.edu')).status).toBe(202);
    expect(world.mail.messages.filter((m) => m.to === 'student@princeton.edu')).toHaveLength(3);
    const blocked = await ask('princeton', 'Student+again@princeton.edu');
    expect(blocked.status).toBe(429);
    expect(blocked.body.error?.code).toBe('RATE_LIMITED');
    // Somebody else on the same network is not affected.
    expect((await ask('princeton', 'other@princeton.edu')).status).toBe(202);

    // A day later the last link is dead, and the address can ask again. (A new app has a new limiter.)
    await world.app.close();
    world = await makeWorld();
    world.clock.now += 25 * HOUR;
    expect((await ask('princeton', 'student@princeton.edu')).status).toBe(202);
    expect(world.mail.messages).toHaveLength(1);
  });

  it('limits how fast one network can ask, confirm and look schools up', { timeout: 60_000 }, async () => {
    for (let i = 0; i < 20; i++) expect((await ask('princeton', `student${i}@princeton.edu`)).status).toBe(202);
    expect((await ask('princeton', 'student20@princeton.edu')).status).toBe(429);

    for (let i = 0; i < 30; i++) expect((await confirm('nope')).status).toBe(409);
    expect((await confirm('nope')).status).toBe(429);

    for (let i = 0; i < 600; i++) expect((await school('nyu')).status).toBe(200);
    expect((await school('nyu')).status).toBe(429);
    expect((await call(world, null, 'GET', '/api/v1/schools?q=nyu')).status).toBe(429);
  });
});

describe('search', () => {
  it('shows campuses that play, requested schools and schools nobody has asked for', async () => {
    await join('princeton', 'student@princeton.edu');
    expect((await search('rutgers'))[0]).toMatchObject({ slug: 'rutgers', name: 'Rutgers University', status: 'live', playHost: GAME_HOST });
    expect((await search('princeton'))[0]).toMatchObject({ slug: 'princeton', status: 'requested', count: 1 });
    expect((await search('nyu'))[0]).toEqual({
      slug: 'nyu', name: 'New York University', status: 'unrequested', count: 0, threshold: 100, domains: ['nyu.edu'], recognized: true,
    });
    expect(await search('zzzz')).toEqual([]);
    expect(await search('university')).toHaveLength(10);
    // Nothing typed yet: the campuses that play, then the most requested.
    expect((await search('')).map((s) => s.slug)).toEqual(['rutgers', 'princeton']);
  });

  it('hides rejected and merged schools, and a merged school leads to the one that kept it', async () => {
    const rejected = await join(ESU, 'sam@example.edu');
    const merged = await join({ name: 'Example Tech' }, 'kim@example.edu');
    const kept = await join({ name: 'Sample College' }, 'lee@sample.edu');
    await ask(rejected.slug, 'pat@example.edu');
    const ada = await admin();
    expect((await patch(ada, rejected.slug, { status: 'rejected' })).status).toBe(200);
    expect((await merge(ada, merged.slug, kept.slug)).status).toBe(200);

    expect(await search('example')).toEqual([]);
    expect(await search('sample')).toMatchObject([{ slug: kept.slug, count: 2 }]);
    expect((await search('')).map((s) => s.slug)).toEqual(['rutgers', kept.slug]);
    expect((await school(rejected.slug)).status).toBe(404);
    expect((await school(merged.slug)).body.school).toMatchObject({ slug: kept.slug, count: 2 });

    // A rejected school takes no new request and no late confirmation.
    expect((await ask(rejected.slug, 'new@example.edu')).status).toBe(404);
    expect((await confirm(tokenIn(mailTo('pat@example.edu')?.text, 'confirm'))).status).toBe(409);
    // A request for the merged school lands on the one that kept it.
    expect(await join(merged.slug, 'max@sample.edu')).toMatchObject({ slug: kept.slug, count: 3 });
  });
});

describe('the review threshold', () => {
  it('comes from configuration, can be set per school, and opens nothing when it is reached', async () => {
    await start({ rewards: { schools: { reviewThreshold: 2 } } });
    expect((await school('princeton')).body.school.threshold).toBe(2);
    for (const name of ['a', 'b', 'c']) await join('princeton', `${name}@princeton.edu`);
    expect((await school('princeton')).body.school).toMatchObject({ count: 3, threshold: 2, status: 'requested' });

    // Past the threshold nothing was decided and nothing was provisioned.
    const ada = await admin();
    expect((await staffList(ada)).find((s) => s.slug === 'princeton')).toMatchObject({ status: 'requested', verified: false, live: false });
    expect(await prisma.tenant.count()).toBe(1);
    expect(TENANTS).toHaveLength(1);
    expect(await prisma.staffAction.count()).toBe(0);

    expect((await patch(ada, 'princeton', { threshold: 500 })).body.school).toMatchObject({ threshold: 500, thresholdOverride: 500 });
    expect((await school('princeton')).body.school.threshold).toBe(500);
    expect((await school('nyu')).body.school.threshold).toBe(2);
    expect((await patch(ada, 'princeton', { threshold: null })).body.school.threshold).toBe(2);
    expect((await school('princeton')).body.school.threshold).toBe(2);
    for (const bad of [0, -1, 1.5, 'many']) expect((await patch(ada, 'princeton', { threshold: bad })).status, String(bad)).toBe(422);
  });
});

describe('staff', () => {
  it('is for admins only', async () => {
    await join('princeton', 'student@princeton.edu');
    const student = await signIn(world, 'pat');
    const moderator = await signIn(world, 'moe');
    await promote(moderator, 'moderator');
    const ada = await admin();
    const routes: Array<['GET' | 'PATCH' | 'POST', string, unknown?]> = [
      ['GET', '/api/v1/staff/schools'],
      ['PATCH', '/api/v1/staff/schools/princeton', { threshold: 5 }],
      ['POST', '/api/v1/staff/schools/princeton/merge', { into: 'nyu' }],
      ['POST', '/api/v1/staff/schools/princeton/notify-launch', {}],
    ];
    for (const [method, url, payload] of routes) {
      expect((await call(world, null, method, url, payload)).status, `${method} ${url} signed out`).toBe(401);
      expect((await call(world, student, method, url, payload)).status, `${method} ${url} as a student`).toBe(403);
      expect((await call(world, moderator, method, url, payload)).status, `${method} ${url} as a moderator`).toBe(403);
    }
    // Nothing those calls asked for happened.
    expect((await school('princeton')).body.school).toMatchObject({ slug: 'princeton', threshold: 100, count: 1 });
    expect(await prisma.staffAction.count()).toBe(0);
    expect((await call(world, ada, 'GET', '/api/v1/staff/schools')).status).toBe(200);
  });

  it('sees every school with confirmed and unconfirmed counts, and likely duplicates', async () => {
    const first = await join(ESU, 'sam@example.edu');
    await ask(first.slug, 'pat@example.edu');
    const sharesDomain = await join({ name: 'Example Tech' }, 'kim@example.edu');
    // The same name from another domain: a second request, for staff to sort out.
    const sharesName = await join(ESU, 'lee@example-state.edu');
    expect(sharesName.slug).toBe(`${ESU_SLUG}-2`);
    await ask('princeton', 'student@princeton.edu');

    const ada = await admin();
    const listing = await call<{ schools: StaffView[]; threshold: number; games: Array<{ id: string }> }>(world, ada, 'GET', '/api/v1/staff/schools');
    expect(listing.body.threshold).toBe(100);
    expect(listing.body.games.map((g) => g.id)).toContain('quad');
    const rows = listing.body.schools;
    expect(rows.find((s) => s.slug === first.slug)).toMatchObject({
      name: 'Example State University', status: 'requested', live: false, listed: false, verified: false, domains: ['example.edu'],
      count: 1, unconfirmed: 1, notify: 0, threshold: 100, launchGames: [],
    });
    expect(rows.find((s) => s.slug === first.slug)?.duplicates.sort()).toEqual([sharesDomain.slug, sharesName.slug].sort());
    expect(rows.find((s) => s.slug === sharesDomain.slug)?.duplicates).toEqual([first.slug]);
    expect(rows.find((s) => s.slug === 'princeton')).toMatchObject({ listed: true, count: 0, unconfirmed: 1, duplicates: [] });
    expect(listing.raw).not.toContain('@');
  });

  it('consolidates duplicates without counting anyone twice, and keeps the old link working', async () => {
    const from = await join(ESU, 'sam@example.edu');
    await join(from.slug, 'pat@example.edu');
    await ask(from.slug, 'max@example.edu');
    const into = await join({ name: 'Example Tech' }, 'kim@example.edu');
    const ada = await admin();

    const merged = await merge(ada, from.slug, into.slug);
    expect(merged.status).toBe(200);
    expect(merged.body.school).toMatchObject({ slug: into.slug, count: 3, unconfirmed: 1 });
    expect((await school(from.slug)).body.school).toMatchObject({ slug: into.slug, count: 3 });
    expect((await staffList(ada)).find((s) => s.slug === from.slug)).toMatchObject({ mergedInto: into.slug, count: 0, duplicates: [] });

    // An address that was already counted stays counted once.
    expect((await ask(into.slug, 'sam@example.edu')).status).toBe(202);
    expect((await ask(from.slug, 'sam@example.edu')).status).toBe(202);
    expect((await school(into.slug)).body.school.count).toBe(3);
    // One that was still waiting confirms for the school that was kept.
    expect((await confirm(tokenIn(mailTo('max@example.edu')?.text, 'confirm'))).body.school).toMatchObject({ slug: into.slug, count: 4 });
    expect(await prisma.schoolInterest.count()).toBe(4);

    expect((await merge(ada, from.slug, into.slug)).status).toBe(409);
    expect((await merge(ada, into.slug, into.slug)).status).toBe(422);
    expect((await merge(ada, into.slug, 'no-such-school')).status).toBe(404);
    expect((await merge(ada, 'no-such-school', into.slug)).status).toBe(404);
    expect((await merge(ada, 'rutgers', into.slug)).status).toBe(404);
    // The school to keep can be a listed one nobody has asked for yet.
    expect((await merge(ada, into.slug, 'princeton')).body.school).toMatchObject({ slug: 'princeton', count: 4 });
    expect((await school(from.slug)).body.school).toMatchObject({ slug: 'princeton', count: 4 });
  });

  it('verifies a school and its domains, then approves it, and still opens no campus', async () => {
    const first = await join(ESU, 'sam@example.edu');
    const second = await join({ name: 'Example Tech' }, 'kim@example.edu');
    const ada = await admin();

    const early = await patch(ada, first.slug, { status: 'approved' });
    expect(early.status).toBe(409);
    expect(early.body.error?.message).toContain('Verify');
    expect((await patch(ada, first.slug, { verified: true, domains: [] })).status).toBe(409);

    const verified = await patch(ada, first.slug, { name: 'Example State', slug: 'example-state', domains: ['Example.edu ', 'mail.example.org'], verified: true, launchGames: ['quad'] });
    expect(verified.status).toBe(200);
    expect(verified.body.school).toMatchObject({ slug: 'example-state', name: 'Example State', verified: true, domains: ['example.edu', 'mail.example.org'], launchGames: ['quad'], status: 'requested' });
    expect(verified.body.school.launchSheet).toBeUndefined();
    // The link students already shared still works, and the public page now shows a recognized school.
    expect((await school(first.slug)).body.school).toMatchObject({ slug: 'example-state', name: 'Example State', recognized: true, count: 1 });

    // A domain names one campus: a second school cannot be verified with it, nor with a listed school's.
    const clash = await patch(ada, second.slug, { verified: true });
    expect(clash.status).toBe(409);
    expect(clash.body.error?.message).toContain('Example State');
    expect((await patch(ada, second.slug, { domains: ['princeton.edu'], verified: true })).status).toBe(409);

    const approved = await patch(ada, 'example-state', { status: 'approved' });
    expect(approved.status).toBe(200);
    expect(approved.body.school.launchSheet).toEqual({
      tenant: {
        id: 'ten_example_state', slug: 'example-state', publicTitle: 'Example State Quad', hosts: ['example-state.localhost'],
        domains: ['example.edu', 'mail.example.org'], authProvider: { type: 'email-verification' }, theme: { hero: 'pixel-war' }, palette: 'default',
        featureFlags: { readOnlyViewing: true, archiveVisibility: 'public' }, termCadence: 'semester', status: 'active', games: ['quad'],
      },
      tenantHosts: 'example-state=example-state.afterclass.localhost',
      games: ['quad'],
    });
    // Approved is a recorded decision. No campus exists: not in the database, not in the registry.
    expect(await prisma.tenant.count()).toBe(1);
    expect(TENANTS).toHaveLength(1);
    const page = (await school('example-state')).body.school;
    expect(page).toMatchObject({ status: 'approved', count: 1 });
    expect(page.playHost).toBeUndefined();
    expect((await ask('example-state', 'lee@example.edu')).status).toBe(202);
    expect((await patch(ada, 'example-state', { verified: false })).status).toBe(409);

    const bad: unknown[] = [
      { slug: 'Bad Slug' }, { slug: 'confirm' }, { launchGames: ['no-such-game'] }, { domains: ['gmail.com'] }, { domains: 'example.edu' },
      { status: 'live' }, { verified: 'yes' }, { name: 'x' }, {},
    ];
    for (const payload of bad) expect((await patch(ada, 'example-state', payload)).status, JSON.stringify(payload)).toBe(422);
    expect((await patch(ada, 'example-state', { slug: 'princeton' })).status).toBe(409);
    expect((await patch(ada, 'example-state', { slug: second.slug })).status).toBe(409);
    expect((await patch(ada, 'no-such-school', { threshold: 5 })).status).toBe(404);
  });

  it('records every action in a log that cannot be rewritten', async () => {
    const first = await join(ESU, 'sam@example.edu');
    const second = await join({ name: 'Sample College' }, 'kim@sample.edu');
    const ada = await admin();
    await patch(ada, first.slug, { threshold: 40 });
    await patch(ada, first.slug, { verified: true });
    await patch(ada, first.slug, { status: 'eligible' });
    await patch(ada, first.slug, { status: 'approved' });
    await patch(ada, second.slug, { status: 'approved' }); // refused: writes nothing
    await patch(ada, second.slug, { status: 'rejected' });
    await patch(ada, second.slug, { status: 'requested' });
    await merge(ada, second.slug, first.slug);
    await notifyLaunch(ada, first.slug); // refused: not live

    const actions = await prisma.staffAction.findMany({ orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
    expect(actions.map((a) => a.action)).toEqual(['school.update', 'school.verify', 'school.mark_eligible', 'school.approve', 'school.reject', 'school.reopen', 'school.merge']);
    expect(actions.every((a) => a.actorId === ada.userId && a.targetType === 'school')).toBe(true);
    expect(actions[0]?.details).toEqual({ threshold: 40 });
    expect(actions.at(-1)?.details).toMatchObject({ moved: 1 });

    await expect(prisma.$executeRawUnsafe(`UPDATE "staff_actions" SET "action" = 'school.nothing'`)).rejects.toThrow();
    await expect(prisma.$executeRawUnsafe(`DELETE FROM "staff_actions"`)).rejects.toThrow();
    expect(await prisma.staffAction.count()).toBe(7);
  });
});

describe('the launch notice', () => {
  it('goes once, only to confirmed students who asked for it, and deletes their addresses', async () => {
    const esu = await join(ESU, 'sam@example.edu', true); // confirmed, wants the notice
    await join(esu.slug, 'kim@example.edu'); // confirmed, did not ask for it
    await ask(esu.slug, 'pat@example.edu', true); // asked for it, never confirmed
    await join(esu.slug, 'lee@example.edu', true); // asked for it, then changed their mind
    await unsubscribe(tokenIn(mailTo('lee@example.edu')?.text, 'unsubscribe'));
    const ada = await admin();
    expect((await staffList(ada)).find((s) => s.slug === esu.slug)).toMatchObject({ count: 3, unconfirmed: 1, notify: 1 });

    // Not before the campus really plays.
    const early = await notifyLaunch(ada, esu.slug);
    expect(early.status).toBe(409);
    await launch(ada, esu.slug);
    expect((await school(esu.slug)).body.school).toMatchObject({ status: 'live', count: 3 });
    expect((await ask(esu.slug, 'new@example.edu')).status).toBe(409);

    const before = world.mail.messages.length;
    const told = await notifyLaunch(ada, esu.slug);
    expect([told.status, told.body]).toEqual([200, { sent: 1, failed: 0 }]);
    expect(world.mail.messages.slice(before).map((m) => m.to)).toEqual(['sam@example.edu']);
    const notice = mailTo('sam@example.edu');
    expect(notice?.subject).toBe('Afterclass is open at Example State University');
    expect(notice?.text).toContain(SITE_URL);

    // The address is gone once its mail is out; the one that never confirmed was not mailed.
    expect(await interestOf('sam@example.edu')).toBeNull();
    expect(await prisma.schoolInterest.count({ where: { notifiedAt: { not: null } } })).toBe(1);
    expect(await interestOf('pat@example.edu')).not.toBeNull();

    // Pressing the button again finds nobody left.
    const again = await notifyLaunch(ada, esu.slug);
    expect(again.body).toEqual({ sent: 0, failed: 0 });
    expect(world.mail.messages).toHaveLength(before + 1);
    const row = (await staffList(ada)).find((s) => s.slug === esu.slug);
    expect(row).toMatchObject({ live: true, notify: 0 });
    expect(row?.launchNotifiedAt).toBeDefined();
    expect(await prisma.staffAction.count({ where: { action: 'school.notify_launch' } })).toBe(2);

    // Confirming after the campus opened keeps no address: there is nothing left to be told.
    expect((await confirm(tokenIn(mailTo('pat@example.edu')?.text, 'confirm'))).body.school).toMatchObject({ status: 'live', count: 4 });
    expect(await interestOf('pat@example.edu')).toBeNull();
    expect(await prisma.schoolInterest.count({ where: { notifyEmail: { not: null } } })).toBe(0);
  });

  it('keeps the address and can try again when the mail provider fails, without logging it', async () => {
    const logs: string[] = [];
    await start({ logs });
    const esu = await join(ESU, 'sam@example.edu', true);
    const ada = await admin();
    await launch(ada, esu.slug);

    world.mail.failing = true;
    expect((await notifyLaunch(ada, esu.slug)).body).toEqual({ sent: 0, failed: 1 });
    expect(await interestOf('sam@example.edu')).toMatchObject({ notifiedAt: null });
    expect(logs.join('\n')).toContain('school launch notice could not be sent');
    expect(logs.join('\n')).not.toContain('sam@example.edu');

    world.mail.failing = false;
    expect((await notifyLaunch(ada, esu.slug)).body).toEqual({ sent: 1, failed: 0 });
    expect(await interestOf('sam@example.edu')).toBeNull();
  });
});

describe('privacy', () => {
  it('stores a keyed hash, and the address itself only when the launch notice was asked for', async () => {
    await ask('princeton', 'quiet@princeton.edu');
    await ask('princeton', 'loud@princeton.edu', true);
    const rows = await prisma.schoolInterest.findMany();
    expect(rows).toHaveLength(2);
    const stored = JSON.stringify(rows);
    expect(stored).not.toContain('quiet@princeton.edu');
    expect(stored).not.toContain(tokenIn(mailTo('quiet@princeton.edu')?.text, 'confirm'));
    expect(rows.every((r) => /^[0-9a-f]{64}$/.test(r.emailHash) && /^[0-9a-f]{64}$/.test(r.tokenHash ?? ''))).toBe(true);
    const loud = rows.filter((r) => r.notifyEmail !== null);
    expect(loud).toMatchObject([{ notifyEmail: 'loud@princeton.edu' }]);
    expect(loud[0]?.notifyConsentAt).toBeInstanceOf(Date);
    expect(mailTo('loud@princeton.edu')?.text).toContain(`${SITE_URL}/schools/unsubscribe?token=`);
  });

  it('forgets the address on unsubscribe and keeps the count', async () => {
    await join('princeton', 'loud@princeton.edu', true);
    const link = tokenIn(mailTo('loud@princeton.edu')?.text, 'unsubscribe');
    const row = await interestOf('loud@princeton.edu');

    // A link that matches nothing gets the same answer and changes nothing.
    for (const junk of ['nope', 'nope.nope', `${row?.id}.${'0'.repeat(64)}`, `other.${link.split('.')[1]}`]) {
      const res = await unsubscribe(junk);
      expect([res.status, res.body]).toEqual([200, { status: 'unsubscribed' }]);
    }
    expect(await interestOf('loud@princeton.edu')).not.toBeNull();
    expect((await unsubscribe(undefined)).status).toBe(422);

    const res = await unsubscribe(link);
    expect([res.status, res.body]).toEqual([200, { status: 'unsubscribed' }]);
    expect(await interestOf('loud@princeton.edu')).toBeNull();
    expect(await prisma.schoolInterest.findUnique({ where: { id: row?.id ?? '' } })).toMatchObject({ notifyEmail: null, notifyConsentAt: null });
    expect((await school('princeton')).body.school.count).toBe(1);
  });

  it('forgets the address of a request nobody confirmed once its link is dead', async () => {
    await ask('princeton', 'loud@princeton.edu', true);
    expect(await interestOf('loud@princeton.edu')).not.toBeNull();
    world.clock.now += 25 * HOUR;
    await ask('princeton', 'other@princeton.edu');
    expect(await interestOf('loud@princeton.edu')).toBeNull();
    expect(await prisma.schoolInterest.count()).toBe(2);
  });

  it('puts no address in any answer, notification, record or log line', async () => {
    const logs: string[] = [];
    await start({ logs });
    const answers: string[] = [];
    const keep = async <T extends { raw: string }>(pending: Promise<T>): Promise<T> => {
      const res = await pending;
      answers.push(res.raw);
      return res;
    };
    await keep(ask(ESU, 'Sam+quad@Example.edu', true));
    await keep(ask(ESU, 'sam@example.edu', true));
    await keep(ask('princeton', 'sam@example.edu'));
    await keep(ask('princeton', 'sam@gmail.com'));
    await keep(ask('princeton', 'sam@'));
    await keep(confirm(tokenIn(mailTo('sam+quad@example.edu')?.text, 'confirm')));
    await keep(ask(ESU_SLUG, 'sam@example.edu', true));
    await keep(school(ESU_SLUG));
    await keep(call(world, null, 'GET', '/api/v1/schools?q=example'));
    await keep(unsubscribe(tokenIn(mailTo('sam+quad@example.edu')?.text, 'unsubscribe')));
    const ada = await admin();
    await keep(call(world, ada, 'GET', '/api/v1/staff/schools'));
    await keep(patch(ada, ESU_SLUG, { verified: true, domains: ['example.edu'] }));
    await keep(patch(ada, ESU_SLUG, { status: 'approved' }));
    await keep(merge(ada, ESU_SLUG, 'princeton'));
    await keep(notifyLaunch(ada, 'princeton'));

    const address = /[\w.+-]+@[\w-]+(\.[a-z-]+)+/i;
    expect(answers).toHaveLength(15);
    expect(logs.length).toBeGreaterThan(15);
    for (const text of [...answers, ...logs]) expect(text).not.toMatch(address);
    expect(JSON.stringify(await prisma.notification.findMany())).not.toMatch(address);
    expect(JSON.stringify(await prisma.staffAction.findMany())).not.toMatch(address);
    expect(JSON.stringify(await prisma.school.findMany())).not.toMatch(address);
  });
});
