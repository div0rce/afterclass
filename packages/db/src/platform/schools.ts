// @quad/db — schools students ask for ("Add your school"). A school here is a request, never a
// tenant: nothing in this file can make a campus playable.
//
// One university address is one row of school_interests. The row holds a keyed hash of the address,
// unique across the whole table, so an address is counted at most once, for one school, however
// often and for however many schools it is submitted. Only a confirmed row is ever counted.
import { Prisma } from '../generated/prisma/client.js';
import type { Conn, Db } from './shared.js';
import { isUniqueViolation } from './shared.js';
import { audit } from './staff.js';

export interface SchoolRow {
  readonly id: string;
  readonly slug: string;
  readonly name: string;
  readonly nameKey: string;
  /** requested | eligible | approved | rejected */
  readonly status: string;
  /** Staff confirmed the school is real and that `domains` are its own. */
  readonly verified: boolean;
  readonly domains: readonly string[];
  readonly threshold: number | null;
  readonly launchGames: readonly string[];
  readonly mergedIntoId: string | null;
  readonly launchNotifiedAt: Date | null;
  readonly createdAt: Date;
  /** Confirmed addresses: the only number anyone outside staff ever sees. */
  readonly count: number;
  readonly unconfirmed: number;
  /** Confirmed addresses waiting for the launch notice. */
  readonly notify: number;
}

export interface SchoolPatch {
  readonly name?: string;
  readonly nameKey?: string;
  readonly slug?: string;
  readonly domains?: string[];
  readonly verified?: boolean;
  readonly status?: string;
  readonly threshold?: number | null;
  readonly launchGames?: string[];
}

const SELECT = {
  id: true, slug: true, name: true, nameKey: true, status: true, verified: true, domains: true, threshold: true,
  launchGames: true, mergedIntoId: true, launchNotifiedAt: true, createdAt: true,
} as const;

type Selected = Omit<SchoolRow, 'count' | 'unconfirmed' | 'notify'>;

async function withCounts(conn: Conn, rows: readonly Selected[]): Promise<SchoolRow[]> {
  if (rows.length === 0) return [];
  const counted = await conn.$queryRaw<Array<{ school_id: string; confirmed: number; unconfirmed: number; notify: number }>>`
    SELECT school_id,
           (count(*) FILTER (WHERE verified_at IS NOT NULL))::int AS confirmed,
           (count(*) FILTER (WHERE verified_at IS NULL))::int AS unconfirmed,
           (count(*) FILTER (WHERE verified_at IS NOT NULL AND notify_email IS NOT NULL))::int AS notify
    FROM school_interests
    WHERE school_id IN (${Prisma.join(rows.map((r) => r.id))})
    GROUP BY school_id`;
  const by = new Map(counted.map((c) => [c.school_id, c]));
  return rows.map((r) => ({ ...r, count: by.get(r.id)?.confirmed ?? 0, unconfirmed: by.get(r.id)?.unconfirmed ?? 0, notify: by.get(r.id)?.notify ?? 0 }));
}

/** A school that has this slug, or had it before a rename. */
const named = (slug: string) => ({ OR: [{ slug }, { aliases: { has: slug } }] });

export function schools(db: Db) {
  /** The school a link points at today: by its slug or an earlier one, following a merge. */
  async function find(slug: string): Promise<SchoolRow | null> {
    let row = await db.school.findFirst({ where: named(slug), select: SELECT });
    // Merges are flattened when they are made, so one hop is the rule; the bound is for safety.
    for (let hops = 0; row?.mergedIntoId && hops < 5; hops++) {
      row = await db.school.findUnique({ where: { id: row.mergedIntoId }, select: SELECT });
    }
    return row ? ((await withCounts(db, [row]))[0] ?? null) : null;
  }

  async function get(id: string): Promise<SchoolRow | null> {
    const row = await db.school.findUnique({ where: { id }, select: SELECT });
    return row ? ((await withCounts(db, [row]))[0] ?? null) : null;
  }

  /** The row of a listed school, made from the list the first time anyone asks for it. */
  async function ensure(seed: { slug: string; name: string; nameKey: string; domains: readonly string[] }): Promise<SchoolRow> {
    const existing = await find(seed.slug);
    if (existing) return existing;
    try {
      await db.school.create({ data: { slug: seed.slug, name: seed.name, nameKey: seed.nameKey, domains: [...seed.domains] } });
    } catch (e) {
      if (!isUniqueViolation(e)) throw e; // two first requests at once: the other one made it
    }
    const row = await find(seed.slug);
    if (!row) throw new Error(`school ${seed.slug} could not be created`);
    return row;
  }

  /** A school a student typed in. It takes the first of `slugs` no school has, or ever had. */
  async function create(input: { name: string; nameKey: string; domain: string; slugs: readonly string[] }): Promise<SchoolRow | null> {
    for (const slug of input.slugs) {
      if ((await db.school.count({ where: named(slug) })) > 0) continue;
      try {
        const made = await db.school.create({ data: { slug, name: input.name, nameKey: input.nameKey, domains: [input.domain] }, select: SELECT });
        return { ...made, count: 0, unconfirmed: 0, notify: 0 };
      } catch (e) {
        if (!isUniqueViolation(e)) throw e;
      }
    }
    return null;
  }

  /** Open schools with this folded name, or that hold one of these email domains. */
  async function candidates(nameKey: string, domains: readonly string[]): Promise<SchoolRow[]> {
    const rows = await db.school.findMany({
      where: { mergedIntoId: null, status: { not: 'rejected' }, OR: [{ nameKey }, { domains: { hasSome: [...domains] } }] },
      select: SELECT,
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    return withCounts(db, rows);
  }

  /** Rows for the listed schools named by `slugs`, plus schools whose folded name contains `key`. */
  async function search(key: string, slugs: readonly string[]): Promise<SchoolRow[]> {
    const [listed, matched] = await Promise.all([
      slugs.length ? db.school.findMany({ where: { slug: { in: [...slugs] } }, select: SELECT }) : [],
      // ponytail: the first 100 name matches, unranked. Rank in SQL once requested schools number thousands.
      key ? db.school.findMany({ where: { nameKey: { contains: key } }, select: SELECT, take: 100 }) : [],
    ]);
    return withCounts(db, [...new Map([...listed, ...matched].map((r) => [r.id, r])).values()]);
  }

  /** The most requested open schools, by confirmed addresses. */
  async function top(limit: number): Promise<SchoolRow[]> {
    const ranked = await db.$queryRaw<Array<{ id: string }>>`
      SELECT s.id FROM schools s JOIN school_interests i ON i.school_id = s.id
      WHERE i.verified_at IS NOT NULL AND s.merged_into_id IS NULL AND s.status <> 'rejected'
      GROUP BY s.id ORDER BY count(*) DESC, s.name ASC LIMIT ${limit}`;
    const rows = await withCounts(db, await db.school.findMany({ where: { id: { in: ranked.map((r) => r.id) } }, select: SELECT }));
    return rows.sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  }

  /** Every school, for staff. */
  async function all(): Promise<SchoolRow[]> {
    return withCounts(db, await db.school.findMany({ select: SELECT, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] }));
  }

  /**
   * Register an address for a school and issue its confirmation link. Returns the request's id when
   * a link was issued and should be mailed, null when there is nothing to send. An address that is
   * already confirmed stays where it is; one that is still waiting moves to the school asked for
   * last. At most `maxSends` links are issued while one is alive.
   */
  // ponytail: a request nobody confirms stays as a row (hash only) and so does a typed-in school
  // nobody confirmed. Sweep both by age if the tables grow; the per-IP budget bounds the growth.
  async function request(input: {
    schoolId: string;
    emailHash: string;
    tokenHash: string;
    tokenExpiresAt: Date;
    /** The address itself, only when its owner asked for the launch notice. */
    notifyEmail: string | null;
    maxSends: number;
    now: Date;
  }): Promise<string | null> {
    try {
      return await db.$transaction(async (tx) => {
        // Nobody consented on behalf of an address that never confirmed: once its link is dead, forget it.
        await tx.schoolInterest.updateMany({
          where: { verifiedAt: null, tokenExpiresAt: { lte: input.now }, notifyEmail: { not: null } },
          data: { notifyEmail: null, notifyConsentAt: null },
        });
        const locked = await tx.$queryRaw<Array<{ id: string; verified_at: Date | null; token_expires_at: Date | null; sends: number }>>`
          SELECT id, verified_at, token_expires_at, sends FROM school_interests WHERE email_hash = ${input.emailHash} FOR UPDATE`;
        const existing = locked[0];
        if (existing?.verified_at) return null;
        const alive = existing?.token_expires_at ? existing.token_expires_at > input.now : false;
        const sends = existing && alive ? existing.sends : 0;
        if (sends >= input.maxSends) return null;
        const data = {
          schoolId: input.schoolId,
          tokenHash: input.tokenHash,
          tokenExpiresAt: input.tokenExpiresAt,
          sends: sends + 1,
          notifyEmail: input.notifyEmail,
          notifyConsentAt: input.notifyEmail ? input.now : null,
        };
        if (existing) {
          await tx.schoolInterest.update({ where: { id: existing.id }, data });
          return existing.id;
        }
        return (await tx.schoolInterest.create({ data: { ...data, emailHash: input.emailHash }, select: { id: true } })).id;
      });
    } catch (e) {
      if (isUniqueViolation(e)) return null; // the same address raced itself: the other request sends
      throw e;
    }
  }

  /** Confirm an address by its link. Using the same link again changes nothing and answers the same. */
  async function confirm(tokenHash: string, now: Date): Promise<{ schoolId: string; interestId: string } | 'invalid' | 'expired' | 'closed'> {
    const row = await db.schoolInterest.findUnique({
      where: { tokenHash },
      select: { id: true, schoolId: true, verifiedAt: true, tokenExpiresAt: true, school: { select: { status: true, mergedIntoId: true } } },
    });
    if (!row) return 'invalid';
    if (row.school.status === 'rejected') return 'closed';
    // Only an unconfirmed link runs out. A confirmed one keeps answering, and changes nothing.
    if (!row.verifiedAt && (!row.tokenExpiresAt || row.tokenExpiresAt <= now)) return 'expired';
    const schoolId = row.school.mergedIntoId ?? row.schoolId;
    if (!row.verifiedAt) {
      await db.schoolInterest.updateMany({ where: { id: row.id, verifiedAt: null }, data: { verifiedAt: now, schoolId } });
    }
    return { schoolId, interestId: row.id };
  }

  /** Forget the address kept for the launch notice. The confirmed request itself still counts. */
  async function unsubscribe(interestId: string): Promise<void> {
    await db.schoolInterest.updateMany({ where: { id: interestId }, data: { notifyEmail: null, notifyConsentAt: null } });
  }

  /** Apply a staff edit and record it, both or neither. A renamed school keeps answering to its old slug. */
  async function update(id: string, actorId: string, patch: SchoolPatch, action = 'school.update'): Promise<'ok' | 'not_found' | 'slug_taken'> {
    try {
      return await db.$transaction(async (tx) => {
        const locked = await tx.$queryRaw<Array<{ slug: string; aliases: string[] | null }>>`SELECT slug, aliases FROM schools WHERE id = ${id} FOR UPDATE`;
        const before = locked[0];
        if (!before) return 'not_found';
        const { slug, ...rest } = patch;
        let renamed = {};
        if (slug !== undefined && slug !== before.slug) {
          if ((await tx.school.count({ where: { id: { not: id }, ...named(slug) } })) > 0) return 'slug_taken';
          renamed = { slug, aliases: [...new Set([...(before.aliases ?? []).filter((a) => a !== slug), before.slug])] };
        }
        await tx.school.update({ where: { id }, data: { ...rest, ...renamed } });
        await audit(tx, { actorId, action, targetType: 'school', targetId: id, details: { ...patch } });
        return 'ok';
      });
    } catch (e) {
      if (isUniqueViolation(e)) return 'slug_taken';
      throw e;
    }
  }

  /**
   * Fold one school into another: its addresses move across and its links lead to the other from
   * now on. An address is one row in the whole table, so moving rows can never count anyone twice.
   */
  async function merge(fromId: string, intoId: string, actorId: string): Promise<'ok' | 'not_found' | 'already'> {
    if (fromId === intoId) return 'not_found';
    return db.$transaction(async (tx) => {
      // Both rows, locked in id order, so two merges crossing in flight cannot deadlock.
      const locked = await tx.$queryRaw<Array<{ id: string; merged_into_id: string | null }>>`
        SELECT id, merged_into_id FROM schools WHERE id IN (${fromId}, ${intoId}) ORDER BY id FOR UPDATE`;
      if (locked.length !== 2) return 'not_found';
      if (locked.some((r) => r.merged_into_id)) return 'already';
      const moved = await tx.schoolInterest.updateMany({ where: { schoolId: fromId }, data: { schoolId: intoId } });
      await tx.school.updateMany({ where: { mergedIntoId: fromId }, data: { mergedIntoId: intoId } });
      await tx.school.update({ where: { id: fromId }, data: { mergedIntoId: intoId } });
      await audit(tx, { actorId, action: 'school.merge', targetType: 'school', targetId: fromId, details: { into: intoId, moved: moved.count } });
      return 'ok';
    });
  }

  /** Confirmed students who asked for the launch notice and have not had it. DC3: mail them, never show them. */
  async function launchRecipients(schoolId: string): Promise<Array<{ id: string; email: string }>> {
    const rows = await db.schoolInterest.findMany({
      where: { schoolId, verifiedAt: { not: null }, notifyEmail: { not: null } },
      select: { id: true, notifyEmail: true },
    });
    return rows.flatMap((r) => (r.notifyEmail ? [{ id: r.id, email: r.notifyEmail }] : []));
  }

  /**
   * Take one address out of the table in order to mail it. True at most once per address, so two
   * staff pressing the button together cannot both send. The address is gone before the mail goes
   * out: a crash in between loses a notice, never keeps an address.
   */
  async function takeNotice(id: string, email: string, now: Date): Promise<boolean> {
    const res = await db.schoolInterest.updateMany({ where: { id, notifyEmail: email }, data: { notifyEmail: null, notifiedAt: now } });
    return res.count === 1;
  }

  /** The mail could not be sent: put the address back so the notice can be tried again. */
  async function restoreNotice(id: string, email: string): Promise<void> {
    await db.schoolInterest.updateMany({ where: { id, notifyEmail: null, notifyConsentAt: { not: null } }, data: { notifyEmail: email, notifiedAt: null } });
  }

  async function recordNotice(schoolId: string, actorId: string, now: Date, result: { sent: number; failed: number }): Promise<void> {
    await db.$transaction(async (tx) => {
      if (result.sent > 0) await tx.school.update({ where: { id: schoolId }, data: { launchNotifiedAt: now } });
      await audit(tx, { actorId, action: 'school.notify_launch', targetType: 'school', targetId: schoolId, details: result });
    });
  }

  return { find, get, ensure, create, candidates, search, top, all, request, confirm, unsubscribe, update, merge, launchRecipients, takeNotice, restoreNotice, recordNotice };
}
