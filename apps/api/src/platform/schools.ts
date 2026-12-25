// apps/api — "Add your school". A student whose university is not on Afterclass asks for it with
// their own university address; anyone can see how many confirmed students each school has; staff
// review the requests.
//
// What this file never does: create a tenant, name a date, or count an address nobody confirmed.
// A campus becomes playable only when a person adds it to the tenant registry in @quad/config.
// "Approved" records that decision and hands staff the lines to copy (docs/MULTI_TENANCY.md).
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify';
import type { domain, dto, platform as contracts, tenant } from '@quad/core';
import {
  academicDomain, domainBelongs, GAMES, getGame, isPublicMailDomain, isSchoolName, listTenants, normalizeSchoolEmail,
  platformHosts, platformRootFor, rejectName, RESERVED_SCHOOL_SLUGS, SCHOOLS, schoolKey, schoolMatch, schoolSlug, universityName,
} from '@quad/config';
import type { SchoolPatch, SchoolRow } from '@quad/db';
import type { MailMessage } from '../auth/mail.js';
import { renderEmail, type EmailContent } from '../auth/email-layout.js';
import type { Platform } from './platform.js';
import { body, cleanText, fail, noStore, param, query, requireStaff } from './http.js';

const LINK_TTL_MS = 24 * 60 * 60 * 1000;
/** Confirmation mails one address can be sent while a link is alive. */
const MAX_SENDS = 3;
const SEARCH_LIMIT = 10;
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const DOMAIN = /^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/;
const STATUSES: readonly string[] = ['requested', 'eligible', 'approved', 'rejected'] satisfies contracts.StaffSchoolStatus[];
const ACTIONS: Record<string, string> = { approved: 'school.approve', rejected: 'school.reject', eligible: 'school.mark_eligible', requested: 'school.reopen' };

/** A school the platform knows without anyone asking: a campus that plays, or one on the list. */
interface Listed {
  readonly slug: string;
  readonly name: string;
  readonly domains: readonly string[];
  /** Present when this campus plays today. */
  readonly tenant?: tenant.TenantConfig;
}

/** What is known about one school: its row, its listing, or both. */
interface Found {
  readonly row?: SchoolRow;
  readonly entry?: Listed;
}

type Chosen = { readonly school: SchoolRow } | { readonly refuse: readonly [status: number, code: dto.ErrorCode, message: string] };

const sha256 = (value: string): string => createHash('sha256').update(value).digest('hex');
const hmac = (secret: string, value: string): string => createHmac('sha256', secret).update(value).digest('hex');
// Compare bytes, not characters: a multi-byte character would make timingSafeEqual throw.
const sameText = (a: string, b: string): boolean => Buffer.byteLength(a) === Buffer.byteLength(b) && timingSafeEqual(Buffer.from(a), Buffer.from(b));

function listed(): Listed[] {
  const campuses = listTenants().filter((t) => t.status === 'active');
  const fromList: Listed[] = SCHOOLS.map((s) => {
    const campus = campuses.find((t) => t.slug === s.slug);
    return campus ? { slug: s.slug, name: s.name, domains: campus.domains, tenant: campus } : s;
  });
  const others: Listed[] = campuses
    .filter((t) => !SCHOOLS.some((s) => s.slug === t.slug))
    .map((t) => ({ slug: t.slug, name: universityName(t), domains: t.domains, tenant: t }));
  return [...others, ...fromList];
}

/** The host a campus plays on: the one of its hosts that sits under the platform root. */
function playHost(campus: tenant.TenantConfig): string | undefined {
  const roots = platformHosts();
  return campus.hosts.find((h) => platformRootFor(h) !== undefined && !roots.includes(h));
}

/** True when two schools would claim the same address. */
function overlap(a: readonly string[], b: readonly string[]): boolean {
  return a.some((d) => domainBelongs(d, b)) || b.some((d) => domainBelongs(d, a));
}

/** Whether anyone outside staff may see this school. */
function visible({ row, entry }: Found): boolean {
  if (entry?.tenant) return true;
  if (row && (row.status === 'rejected' || row.mergedIntoId)) return false;
  // A school someone typed in appears once a real student has confirmed, never before.
  return entry !== undefined || (row !== undefined && (row.count > 0 || row.status === 'approved'));
}

function wrongDomain(name: string, domains: readonly string[]): string {
  return `Use your ${name} email address${domains.length ? ` (${domains.join(' or ')})` : ''}.`;
}

/** A provider's error can quote the recipient. Keep the reason, drop anything shaped like an address. */
function scrubbed(err: unknown): Error {
  return new Error((err instanceof Error ? err.message : 'mail transport error').replace(/\S+@\S+/g, '[address]'));
}

/** An email in the Afterclass layout, addressed to one person. */
function compose(to: string, content: EmailContent): MailMessage {
  return { to, subject: content.subject, ...renderEmail(content) };
}

/** "Was this you?", to an address someone asked for a school with. `stop` is the link that ends the launch notice, when one was asked for. */
export function schoolConfirmEmail(siteUrl: string, to: string, school: string, links: { readonly confirm: string; readonly stop?: string }): MailMessage {
  return compose(to, {
    siteUrl,
    subject: `Confirm your request for Afterclass at ${school}`,
    preheader: 'Confirm within 24 hours to be counted.',
    heading: 'Confirm your request',
    lead: [`Someone asked for Afterclass at ${school} with this address. If that was you, confirm it within 24 hours.`],
    button: { label: 'Confirm my address', href: links.confirm },
    after: [
      `Confirming counts you once as a student at ${school} who wants Afterclass. If it was not you, ignore this email and nothing is counted.`,
      ...(links.stop
        ? [
            `You also asked for an email when Afterclass opens at ${school}. Your address is kept for that one message and deleted once it is sent.`,
            { label: 'Stop that email and delete my address now', href: links.stop },
          ]
        : []),
      'A request is not a promise: no launch is planned for any school until Afterclass says so on its page.',
    ],
    fallback: true,
    reason: `You got this because this address was used to ask for Afterclass at ${school}.`,
  });
}

/** "Your school is open", once, to a student who asked to be told. */
export function schoolOpenEmail(siteUrl: string, to: string, school: string, stop?: string): MailMessage {
  return compose(to, {
    siteUrl,
    subject: `Afterclass is open at ${school}`,
    preheader: `Sign in with your ${school} email to play.`,
    heading: `Afterclass is open at ${school}`,
    lead: [`You asked to be told when Afterclass opened at ${school}. It has.`],
    button: { label: `Play with your ${school} email`, href: siteUrl },
    after: ['This is the only email about it. Your address was deleted from the request list as this message was sent.'],
    reason: `You got this because you asked for one email when Afterclass opened at ${school}.`,
    ...(stop ? { footerLinks: [{ label: 'Unsubscribe', href: stop }] } : {}),
  });
}

/** The exact lines a person adds to open an approved school. Nothing applies them automatically. */
function launchSheet(row: SchoolRow): contracts.LaunchSheet {
  return {
    tenant: {
      id: `ten_${row.slug.replace(/-/g, '_')}` as domain.TenantId,
      slug: row.slug,
      publicTitle: `${row.name} Quad`,
      hosts: [`${row.slug}.localhost`],
      domains: [...row.domains],
      authProvider: { type: 'email-verification' },
      theme: {},
      palette: 'default',
      featureFlags: { readOnlyViewing: true, archiveVisibility: 'public' },
      termCadence: 'semester',
      status: 'active',
      ...(row.launchGames.length ? { games: [...row.launchGames] } : {}),
    },
    tenantHosts: `${row.slug}=${row.slug}.${platformHosts()[0] ?? ''}`,
    games: [...row.launchGames],
  };
}

export function makeSchoolRoutes(platform: Platform): FastifyPluginAsync {
  const repo = platform.repo.schools;
  const secret = platform.hashSecret;

  // Signed-out traffic is counted per IP, and a campus network puts many students behind one, so
  // these budgets are sized for a busy dorm rather than for one person.
  const read = { preHandler: platform.limit('school-read', 600, 60) };
  const confirming = { preHandler: platform.limit('school-confirm', 30, 600) };
  const staffWrite = { preHandler: platform.limit('school-staff', 120, 60) };
  // The second budget follows the address, whoever sends it: nobody can be mailed over and over.
  // It is keyed by the address's hash and counts every request alike, so hitting it says nothing
  // about whether the address was registered.
  /**
   * The stored hash of one student's address. Keyed on the school's own domain, so the same mailbox
   * name at two of a school's mail hosts (student.x.edu and x.edu) is one student, counted once.
   */
  const interestHash = (key: string, email: string): string => {
    const at = email.lastIndexOf('@');
    const host = email.slice(at + 1);
    return hmac(key, `school-interest:${email.slice(0, at)}@${academicDomain(host) ?? host}`);
  };

  const asking = {
    preHandler: [
      platform.limit('school-ask', 20, 600),
      platform.limit('school-ask-address', 5, 3600, (request: FastifyRequest) => {
        const raw = body(request)['email'];
        const email = typeof raw === 'string' ? normalizeSchoolEmail(raw) : null;
        return email && secret ? interestHash(secret, email) : null;
      }),
    ],
  };

  function view({ row, entry }: Found): contracts.SchoolView {
    const campus = entry?.tenant;
    const count = row?.count ?? 0;
    const host = campus ? playHost(campus) : undefined;
    return {
      slug: row?.slug ?? entry?.slug ?? '',
      name: row?.name ?? entry?.name ?? '',
      status: campus ? 'live' : row?.status === 'approved' ? 'approved' : count > 0 ? 'requested' : 'unrequested',
      // The number of confirmed addresses, and nothing else.
      count,
      threshold: row?.threshold ?? platform.rewards.schools.reviewThreshold,
      domains: campus?.domains ?? row?.domains ?? entry?.domains ?? [],
      recognized: entry !== undefined || row?.verified === true,
      ...(host ? { playHost: host } : {}),
    };
  }

  async function resolve(slug: string): Promise<Found | null> {
    if (slug.length > 80 || !SLUG.test(slug)) return null;
    const row = (await repo.find(slug)) ?? undefined;
    const entry = listed().find((e) => e.slug === (row?.slug ?? slug));
    return row || entry ? { ...(row ? { row } : {}), ...(entry ? { entry } : {}) } : null;
  }

  function link(path: string, token: string): string {
    const url = new URL(path, platform.siteUrl);
    url.searchParams.set('token', token);
    return url.toString();
  }

  /** Send without making the caller wait: how long a reply takes must not say whether mail went out. */
  function deliver(message: MailMessage, what: string): void {
    platform.mail.send(message).catch((err: unknown) => platform.warn(`${what} could not be sent`, scrubbed(err)));
  }

  const unsubscribeLink = (key: string, interestId: string): string => link('/schools/unsubscribe', `${interestId}.${hmac(key, `school-unsubscribe:${interestId}`)}`);

  /** A school chosen from the search: the address has to be one of its own. */
  async function known(found: Found, domainName: string): Promise<Chosen> {
    const { row, entry } = found;
    const name = row?.name ?? entry?.name ?? '';
    if (entry?.tenant) return { refuse: [409, 'CONFLICT', `${name} is already on Afterclass. Sign in to play.`] };
    const domains = row?.domains ?? entry?.domains ?? [];
    if (!domainBelongs(domainName, domains)) return { refuse: [422, 'VALIDATION_ERROR', wrongDomain(name, domains)] };
    if (row) return { school: row };
    if (!entry) return { refuse: [404, 'NOT_FOUND', 'We could not find that school.'] };
    return { school: await repo.ensure({ slug: entry.slug, name: entry.name, nameKey: schoolKey(entry.name), domains: entry.domains }) };
  }

  async function bySlug(slug: string, domainName: string): Promise<Chosen> {
    const found = await resolve(slug);
    return found && visible(found) ? known(found, domainName) : { refuse: [404, 'NOT_FOUND', 'We could not find that school.'] };
  }

  /** A school someone typed in. An existing school is used when the name or the address identifies one. */
  async function byName(raw: unknown, domainName: string): Promise<Chosen> {
    const name = cleanText(raw, 80)?.replace(/\s+/g, ' ');
    if (!name || !isSchoolName(name)) return { refuse: [422, 'VALIDATION_ERROR', 'Enter the full name of your school.'] };
    const key = schoolKey(name);
    const catalog = listed();
    // The address alone settles it when a listed school owns the domain, whatever was typed.
    const mine = catalog.find((e) => domainBelongs(domainName, e.domains));
    if (mine) return bySlug(mine.slug, domainName);
    // A listed school's name with somebody else's address: refused, never a second "Princeton".
    const namesake = catalog.find((e) => schoolMatch(e, key) === 0);
    if (namesake) return bySlug(namesake.slug, domainName);

    const root = academicDomain(domainName);
    if (!root) return { refuse: [422, 'VALIDATION_ERROR', 'That is not a university email address. Use the one your school gave you.'] };
    const labels = domainName.split('.');
    const open = await repo.candidates(key, labels.map((_, i) => labels.slice(i).join('.')).filter((d) => d.endsWith(root)));
    const own = (r: SchoolRow): boolean => domainBelongs(domainName, r.domains);
    // Staff-verified domains identify a school like a listed one. An unverified candidate domain
    // does not: two campuses can share one, so a different name there becomes its own request and
    // staff see the pair as likely duplicates.
    const match = open.find((r) => r.verified && own(r)) ?? open.find((r) => r.nameKey === key && own(r));
    if (match) return { school: match };
    const claimed = open.find((r) => r.verified && r.nameKey === key);
    if (claimed) return { refuse: [422, 'VALIDATION_ERROR', wrongDomain(claimed.name, claimed.domains)] };
    if (rejectName(name)) return { refuse: [422, 'VALIDATION_ERROR', 'That name cannot be used. Enter the full name of your school.'] };

    const base = schoolSlug(name).slice(0, 60).replace(/-+$/, '');
    const taken = new Set([...RESERVED_SCHOOL_SLUGS, ...catalog.map((e) => e.slug)]);
    const slugs = [base, ...Array.from({ length: 8 }, (_, i) => `${base}-${i + 2}`)].filter((s) => !taken.has(s));
    // The institution's own domain becomes the candidate, pending staff verification.
    const made = await repo.create({ name, nameKey: key, domain: root, slugs });
    return made ? { school: made } : { refuse: [409, 'CONFLICT', 'Search for your school first: it may already be listed.'] };
  }

  async function staffSchools(): Promise<contracts.StaffSchool[]> {
    const rows = await repo.all();
    const catalog = listed();
    const slugOf = new Map(rows.map((r) => [r.id, r.slug]));
    const open = rows.filter((r) => !r.mergedIntoId && r.status !== 'rejected');
    // ponytail: every open school against every other. Fine for hundreds; index by name and domain beyond that.
    const twins = (r: SchoolRow): string[] => open.filter((o) => o.id !== r.id && (o.nameKey === r.nameKey || overlap(o.domains, r.domains))).map((o) => o.slug);
    return rows
      .map((r): contracts.StaffSchool => {
        const entry = catalog.find((e) => e.slug === r.slug);
        const mergedInto = r.mergedIntoId ? slugOf.get(r.mergedIntoId) : undefined;
        return {
          slug: r.slug,
          name: r.name,
          status: r.status as contracts.StaffSchoolStatus,
          live: entry?.tenant !== undefined,
          listed: entry !== undefined,
          verified: r.verified,
          domains: r.domains,
          count: r.count,
          unconfirmed: r.unconfirmed,
          notify: r.notify,
          threshold: r.threshold ?? platform.rewards.schools.reviewThreshold,
          ...(r.threshold !== null ? { thresholdOverride: r.threshold } : {}),
          launchGames: r.launchGames,
          ...(mergedInto ? { mergedInto } : {}),
          duplicates: open.includes(r) ? twins(r) : [],
          ...(r.launchNotifiedAt ? { launchNotifiedAt: r.launchNotifiedAt.toISOString() } : {}),
          createdAt: r.createdAt.toISOString(),
          ...(r.status === 'approved' ? { launchSheet: launchSheet(r) } : {}),
        };
      })
      .sort((a, b) => b.count - a.count || b.unconfirmed - a.unconfirmed || a.name.localeCompare(b.name));
  }

  return async (app) => {
    // ---- Anyone ----

    app.get('/api/v1/schools', read, async (request, reply) => {
      const key = schoolKey(query(request)['q'] ?? '').slice(0, 60);
      const catalog = listed();
      const out: Array<{ school: contracts.SchoolView; rank: number }> = [];
      const seen = new Set<string>();
      const add = (found: Found, rank: number): void => {
        const slug = found.row?.slug ?? found.entry?.slug ?? '';
        if (seen.has(slug) || !visible(found)) return;
        seen.add(slug);
        out.push({ school: view(found), rank });
      };
      const entryOf = (row: SchoolRow): Found => {
        const entry = catalog.find((e) => e.slug === row.slug);
        return { row, ...(entry ? { entry } : {}) };
      };

      if (key.length < 2) {
        // Nothing typed yet: the campuses that play, then the schools students asked for most.
        for (const entry of catalog) if (entry.tenant) add({ entry }, 0);
        for (const row of await repo.top(SEARCH_LIMIT)) add(entryOf(row), 1);
      } else {
        const matches = catalog.flatMap((entry) => {
          const rank = schoolMatch(entry, key);
          return rank === null ? [] : [{ entry, rank }];
        });
        const rows = await repo.search(key, matches.map((m) => m.entry.slug));
        for (const { entry, rank } of matches) {
          const row = rows.find((r) => r.slug === entry.slug);
          add({ entry, ...(row ? { row } : {}) }, rank);
        }
        for (const row of rows) {
          const rank = schoolMatch(row, key);
          if (rank !== null) add(entryOf(row), rank);
        }
        out.sort((a, b) => a.rank - b.rank || b.school.count - a.school.count || a.school.name.localeCompare(b.school.name));
      }
      return reply.send({ schools: out.slice(0, SEARCH_LIMIT).map((o) => o.school) } satisfies contracts.SchoolsResponse);
    });

    app.get('/api/v1/schools/:slug', read, async (request, reply) => {
      const found = await resolve(param(request, 'slug'));
      if (!found || !visible(found)) return fail(reply, request, 404, 'NOT_FOUND', 'We could not find that school.');
      return reply.send({ school: view(found) } satisfies contracts.SchoolResponse);
    });

    // Register interest. No account is needed: the address is the proof, once its owner confirms it.
    // The answer is the same 202 whether the address is new, waiting or already counted, so nobody
    // can learn from it who registered. Only what is wrong with the request itself is refused.
    app.post('/api/v1/schools/interest', asking, async (request, reply) => {
      if (!secret) return fail(reply, request, 503, 'INTERNAL', 'School requests are not open right now.');
      const input = body(request);
      const email = typeof input['email'] === 'string' ? normalizeSchoolEmail(input['email']) : null;
      if (!email) return fail(reply, request, 422, 'VALIDATION_ERROR', 'Enter your university email address.');
      const domainName = email.slice(email.indexOf('@') + 1);
      if (isPublicMailDomain(domainName)) return fail(reply, request, 422, 'VALIDATION_ERROR', 'Use your university email address, not a personal one.');

      const target = input['school'];
      let chosen: Chosen;
      if (typeof target === 'string') chosen = await bySlug(target, domainName);
      else if (target && typeof target === 'object' && !Array.isArray(target)) chosen = await byName((target as Record<string, unknown>)['name'], domainName);
      else return fail(reply, request, 422, 'VALIDATION_ERROR', 'A request needs { school, email }.');
      if ('refuse' in chosen) return fail(reply, request, ...chosen.refuse);

      const now = platform.now();
      const token = randomBytes(32).toString('hex');
      const notify = input['notify'] === true;
      // The mail goes to the address in its one normal form (no "+tag"): the same mailbox, and
      // nothing a tag could smuggle into a recipient line.
      const typed = email;
      const interestId = await repo.request({
        schoolId: chosen.school.id,
        emailHash: interestHash(secret, email),
        tokenHash: sha256(token),
        tokenExpiresAt: new Date(now.getTime() + LINK_TTL_MS),
        notifyEmail: notify ? typed : null,
        maxSends: MAX_SENDS,
        now,
      });
      if (interestId) {
        const school = chosen.school.name;
        deliver(
          schoolConfirmEmail(platform.siteUrl, typed, school, { confirm: link('/schools/confirm', token), ...(notify ? { stop: unsubscribeLink(secret, interestId) } : {}) }),
          'school confirmation mail',
        );
      }
      return reply.status(202).send({ status: 'sent' });
    });

    app.post('/api/v1/schools/interest/confirm', confirming, async (request, reply) => {
      noStore(reply);
      const token = body(request)['token'];
      const refuse = (message: string): FastifyReply => fail(reply, request, 409, 'CONFLICT', message);
      const result = typeof token === 'string' && /^[0-9a-f]{64}$/.test(token) ? await repo.confirm(sha256(token), platform.now()) : 'invalid';
      if (result === 'expired') return refuse('This link has expired. Ask for a new one on your school\'s page.');
      if (result === 'closed') return refuse('This school is not open for requests.');
      const row = result === 'invalid' ? null : await repo.get(result.schoolId);
      if (result === 'invalid' || !row) return refuse('This link is not valid. Ask for a new one on your school\'s page.');
      const entry = listed().find((e) => e.slug === row.slug);
      // A campus that already plays needs no launch notice, so there is no reason to keep the address.
      if (entry?.tenant) await repo.unsubscribe(result.interestId);
      return reply.send({ school: view({ row, ...(entry ? { entry } : {}) }) } satisfies contracts.SchoolResponse);
    });

    // The answer is the same whether or not the link matched anything, so it gives nothing away.
    app.post('/api/v1/schools/interest/unsubscribe', confirming, async (request, reply) => {
      const token = body(request)['token'];
      if (typeof token !== 'string') return fail(reply, request, 422, 'VALIDATION_ERROR', 'token is required.');
      const [id = '', signature = ''] = token.split('.');
      if (secret && id && sameText(signature, hmac(secret, `school-unsubscribe:${id}`))) await repo.unsubscribe(id);
      return reply.send({ status: 'unsubscribed' });
    });

    // ---- Staff (admins of any campus) ----

    app.get('/api/v1/staff/schools', async (request, reply) => {
      if (!requireStaff(request, reply, 'admin')) return reply;
      noStore(reply);
      return reply.send({
        schools: await staffSchools(),
        threshold: platform.rewards.schools.reviewThreshold,
        games: GAMES.map((g) => ({ id: g.id, name: g.name })),
      } satisfies contracts.StaffSchoolsResponse);
    });

    app.patch('/api/v1/staff/schools/:slug', staffWrite, async (request, reply) => {
      const admin = requireStaff(request, reply, 'admin');
      if (!admin) return reply;
      const invalid = (message: string): FastifyReply => fail(reply, request, 422, 'VALIDATION_ERROR', message);
      const conflict = (message: string): FastifyReply => fail(reply, request, 409, 'CONFLICT', message);
      const rows = await repo.all();
      const row = rows.find((r) => r.slug === param(request, 'slug'));
      if (!row) return fail(reply, request, 404, 'NOT_FOUND', 'No such school.');
      if (row.mergedIntoId) return conflict('This school was merged into another one. Edit that one.');
      const input = body(request);
      const catalog = listed();
      const patch: { -readonly [K in keyof SchoolPatch]: SchoolPatch[K] } = {};

      if (input['name'] !== undefined) {
        const name = cleanText(input['name'], 80)?.replace(/\s+/g, ' ');
        if (!name || !isSchoolName(name)) return invalid('Enter the full name of the school.');
        patch.name = name;
        patch.nameKey = schoolKey(name);
      }
      if (input['slug'] !== undefined && input['slug'] !== row.slug) {
        const slug = input['slug'];
        if (typeof slug !== 'string' || slug.length < 2 || slug.length > 60 || !SLUG.test(slug) || RESERVED_SCHOOL_SLUGS.includes(slug)) {
          return invalid('A slug is 2 to 60 lowercase letters, digits and hyphens.');
        }
        if (catalog.some((e) => e.slug === row.slug)) return conflict('A listed school keeps its slug.');
        if (catalog.some((e) => e.slug === slug)) return conflict('That slug belongs to a listed school. Merge into it instead.');
        patch.slug = slug;
      }
      if (input['domains'] !== undefined) {
        const raw = input['domains'];
        const domains = Array.isArray(raw) ? [...new Set(raw.map((d) => (typeof d === 'string' ? d.trim().toLowerCase() : '')))] : null;
        if (!domains || domains.length > 10 || domains.some((d) => d.length > 100 || !DOMAIN.test(d) || isPublicMailDomain(d))) {
          return invalid('Domains are a list of up to 10 email domains, like example.edu.');
        }
        patch.domains = domains;
      }
      if (input['verified'] !== undefined) {
        if (typeof input['verified'] !== 'boolean') return invalid('verified is true or false.');
        patch.verified = input['verified'];
      }
      if (input['status'] !== undefined) {
        if (typeof input['status'] !== 'string' || !STATUSES.includes(input['status'])) return invalid(`status is one of: ${STATUSES.join(', ')}.`);
        patch.status = input['status'];
      }
      if (input['threshold'] !== undefined) {
        const t = input['threshold'];
        if (t !== null && !(typeof t === 'number' && Number.isInteger(t) && t >= 1 && t <= 1_000_000)) return invalid('threshold is a whole number from 1 to 1,000,000, or null for the default.');
        patch.threshold = t;
      }
      if (input['launchGames'] !== undefined) {
        const raw = input['launchGames'];
        if (!Array.isArray(raw) || raw.some((g) => typeof g !== 'string' || !getGame(g))) return invalid('launchGames is a list of game ids.');
        patch.launchGames = [...new Set(raw as string[])];
      }
      if (Object.keys(patch).length === 0) return invalid('Nothing to change.');

      const next = { verified: patch.verified ?? row.verified, domains: patch.domains ?? row.domains, status: patch.status ?? row.status };
      if (next.verified && (patch.verified === true || patch.domains)) {
        if (next.domains.length === 0) return conflict('A verified school needs at least one email domain.');
        // A domain names one campus: sign-in picks the university from it, so two cannot hold the same.
        const twin =
          rows.find((o) => o.id !== row.id && o.verified && !o.mergedIntoId && o.status !== 'rejected' && overlap(o.domains, next.domains)) ??
          catalog.find((e) => e.slug !== row.slug && overlap(e.domains, next.domains));
        if (twin) return conflict(`${twin.name} already has one of these domains. Merge the two, or correct the domains.`);
      }
      // Approval is a decision about a known school: who it is and which addresses are its own.
      if (next.status === 'approved' && !next.verified) {
        return conflict(patch.status === 'approved' ? 'Verify the school and its email domains before approving it.' : 'An approved school stays verified. Change its status first.');
      }

      const action = patch.status && patch.status !== row.status ? (ACTIONS[patch.status] ?? 'school.update') : patch.verified === true && !row.verified ? 'school.verify' : 'school.update';
      const result = await repo.update(row.id, admin.userId, patch, action);
      if (result === 'slug_taken') return conflict('Another school has, or had, that slug.');
      if (result === 'not_found') return fail(reply, request, 404, 'NOT_FOUND', 'No such school.');
      noStore(reply);
      // Approving opens nothing. The answer carries the launch sheet for a person to act on.
      return reply.send({ school: (await staffSchools()).find((s) => s.slug === (patch.slug ?? row.slug)) });
    });

    app.post('/api/v1/staff/schools/:slug/merge', staffWrite, async (request, reply) => {
      const admin = requireStaff(request, reply, 'admin');
      if (!admin) return reply;
      const conflict = (message: string): FastifyReply => fail(reply, request, 409, 'CONFLICT', message);
      const target = body(request)['into'];
      if (typeof target !== 'string' || !SLUG.test(target)) return fail(reply, request, 422, 'VALIDATION_ERROR', 'A merge needs { into }: the slug of the school to keep.');
      const rows = await repo.all();
      const from = rows.find((r) => r.slug === param(request, 'slug'));
      const catalog = listed();
      const entry = catalog.find((e) => e.slug === target);
      // The school to keep may be a listed one nobody has asked for yet: it gets its row now.
      const into = rows.find((r) => r.slug === target) ?? (entry ? await repo.ensure({ slug: entry.slug, name: entry.name, nameKey: schoolKey(entry.name), domains: entry.domains }) : undefined);
      if (!from || !into) return fail(reply, request, 404, 'NOT_FOUND', 'No such school.');
      if (from.id === into.id) return fail(reply, request, 422, 'VALIDATION_ERROR', 'A school cannot be merged into itself.');
      if (catalog.some((e) => e.tenant && e.slug === from.slug)) return conflict('A campus that already plays cannot be merged away.');
      if (from.mergedIntoId || into.mergedIntoId || into.status === 'rejected') return conflict('Only an open school can be merged, and only into an open one.');
      if ((await repo.merge(from.id, into.id, admin.userId)) !== 'ok') return conflict('One of these schools was merged a moment ago. Reload and try again.');
      noStore(reply);
      return reply.send({ school: (await staffSchools()).find((s) => s.slug === into.slug) });
    });

    // Tell the students who asked to be told. Only for a campus that really plays, only to confirmed
    // addresses that opted in, once each: an address is deleted as its mail goes out, so pressing
    // the button again finds nobody left.
    app.post('/api/v1/staff/schools/:slug/notify-launch', staffWrite, async (request, reply) => {
      const admin = requireStaff(request, reply, 'admin');
      if (!admin) return reply;
      const row = (await repo.all()).find((r) => r.slug === param(request, 'slug'));
      if (!row) return fail(reply, request, 404, 'NOT_FOUND', 'No such school.');
      if (!listed().some((e) => e.tenant && e.slug === row.slug)) {
        return fail(reply, request, 409, 'CONFLICT', 'This school is not live. Add its campus to the tenant registry first.');
      }
      const now = platform.now();
      const result = { sent: 0, failed: 0 };
      // ponytail: one mail after another inside the request. Hand it to a queue past a few thousand recipients.
      for (const recipient of await repo.launchRecipients(row.id)) {
        if (!(await repo.takeNotice(recipient.id, recipient.email, now))) continue;
        try {
          await platform.mail.send(schoolOpenEmail(platform.siteUrl, recipient.email, row.name, secret ? unsubscribeLink(secret, recipient.id) : undefined));
          result.sent += 1;
        } catch (err) {
          result.failed += 1;
          await repo.restoreNotice(recipient.id, recipient.email);
          platform.warn('school launch notice could not be sent', scrubbed(err));
        }
      }
      await repo.recordNotice(row.id, admin.userId, now, result);
      noStore(reply);
      return reply.send(result);
    });
  };
}
