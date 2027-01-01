// @quad/db — the household (docs/HOUSEHOLD.md): who lives together, their chores and the days they came
// round, photos of them, the shopping list, who paid what, and what stands in the shared room.
//
// Every write names the player and is done inside their own household, looked up here: nothing takes a
// household's id from outside except the two answers to an invitation. All writes to one household take
// turns on its lock, so two roommates ticking one chore pay for it once.
import { household as rules, room as roomRules, type art } from '@quad/core';
import { applyLedger, lockWallets } from './economy.js';
import { notify } from './progress.js';
import { columns, facing } from './rooms.js';
import { blockedEither } from './social.js';
import type { Conn, Db, Tx } from './shared.js';
import { isUniqueViolation } from './shared.js';

export interface HouseholdTurnRow {
  readonly id: string;
  readonly common: string | null;
  readonly name: string;
  readonly week: number;
  readonly day: string;
  readonly userId: string | null;
  readonly doneAt: Date | null;
  readonly swapForId: string | null;
  readonly swapById: string | null;
  readonly helpers: readonly string[];
  readonly photo: { readonly id: string; readonly userId: string; readonly says: string | null; readonly thumbs: readonly string[] } | null;
}

export interface HouseholdRows {
  readonly id: string;
  readonly madeOn: string | null;
  readonly buffUntil: Date | null;
  /** In the order they moved in. */
  readonly members: readonly string[];
  readonly asked: readonly string[];
  readonly chores: readonly { readonly id: string; readonly common: string | null; readonly name: string; readonly weekday: number }[];
  /** This week's turns and the week's before it. */
  readonly turns: readonly HouseholdTurnRow[];
  readonly groceries: { readonly open: readonly Named[]; readonly got: readonly Named[]; readonly bought: readonly string[] };
  readonly costs: ReadonlyArray<{ readonly id: string; readonly what: string; readonly jar: string | null; readonly cents: number; readonly day: string; readonly paidById: string; readonly addedById: string | null; readonly shares: readonly string[] }>;
  /** Everything ever shared, summed by who paid and for whom: what settling up is worked out from. */
  readonly owed: readonly rules.Cost[];
  readonly jars: ReadonlyMap<string, number>;
  readonly spent: ReadonlyMap<string, number>;
}
interface Named {
  readonly id: string;
  readonly name: string;
}

export interface HouseholdPieceRow {
  readonly userId: string;
  readonly surface: string;
  readonly x: number;
  readonly y: number;
  readonly turn: roomRules.Turn;
  readonly item: { readonly id: string; readonly kind: string; readonly name: string; readonly rarity: string; readonly art: unknown };
}

/** `none`: in no household. `alone`: nobody else lives there yet, so there is nothing to share out. */
type Nobody = 'none' | 'alone';
export type FinishResult = 'gone' | 'already' | 'closed' | { readonly tickets: number; readonly whole: boolean; readonly three: boolean };
export interface HouseholdRepository {
  read(userId: string, today: string): Promise<HouseholdRows | null>;
  invites(userId: string): Promise<Array<{ id: string; byUserId: string; members: string[] }>>;
  invite(input: { tenantId: string; userId: string; handle: string; targetId: string; now: Date }): Promise<'ok' | 'already' | 'refused' | 'full'>;
  uninvite(userId: string, targetId: string): Promise<boolean>;
  accept(input: { userId: string; handle: string; householdId: string; today: string; now: Date }): Promise<'ok' | 'gone' | 'living' | 'full'>;
  decline(userId: string, householdId: string, now: Date): Promise<boolean>;
  leave(userId: string, today: string): Promise<boolean>;
  makeList(userId: string, today: string, now: Date): Promise<'ok' | 'already' | Nobody>;
  addChore(input: { userId: string; common: string | null; name: string; weekday: number; today: string; now: Date }): Promise<'ok' | 'already' | 'full' | Nobody>;
  removeChore(userId: string, choreId: string, today: string): Promise<'ok' | 'gone' | Nobody>;
  askSwap(userId: string, turnId: string, forId: string, today: string): Promise<'ok' | 'gone' | Nobody>;
  answerSwap(userId: string, turnId: string, yes: boolean, today: string): Promise<'ok' | 'gone' | Nobody>;
  finish(input: {
    userId: string; turnId: string; helpers: readonly string[]; today: string; now: Date;
    pay: { readonly tickets: number; readonly perDay: number }; buff: { readonly percent: number; readonly days: number };
  }): Promise<FinishResult | Nobody>;
  addPhoto(input: { userId: string; turnId: string; bytes: Uint8Array; today: string; now: Date }): Promise<'gone' | 'taken' | Nobody | { readonly id: string; readonly common: string | null; readonly name: string }>;
  photo(userId: string, photoId: string, now: Date): Promise<Uint8Array | null>;
  removePhoto(userId: string, photoId: string): Promise<boolean>;
  thumb(userId: string, photoId: string, up: boolean, now: Date): Promise<boolean>;
  photoSays(photoId: string, says: rules.Verdict): Promise<void>;
  sweepPhotos(now: Date): Promise<number>;
  addGrocery(input: { userId: string; name: string; today: string; now: Date }): Promise<'ok' | 'full' | Nobody>;
  tickGrocery(input: { userId: string; id: string; got: boolean; today: string; now: Date }): Promise<'ok' | 'gone' | Nobody>;
  removeGrocery(userId: string, id: string, today: string): Promise<'ok' | 'gone' | Nobody>;
  addCost(input: { userId: string; key: string; what: string; jar: rules.Jar; cents: number; paidBy: string; people: readonly string[]; today: string; now: Date }): Promise<'ok' | 'gone' | Nobody>;
  payBack(input: { userId: string; key: string; from: string; to: string; cents: number; today: string; now: Date }): Promise<'ok' | 'gone' | Nobody>;
  removeCost(userId: string, id: string, today: string): Promise<'ok' | 'gone' | Nobody>;
  setJar(userId: string, jar: rules.Jar, cents: number, today: string): Promise<'ok' | Nobody>;
  pieces(userId: string): Promise<{ members: string[]; standing: HouseholdPieceRow[] } | null>;
  place(input: { userId: string; itemId: string; spot: roomRules.Spot | 'auto'; now: Date }): Promise<'ok' | 'none' | 'not_owned' | 'listed' | 'full' | roomRules.SpotProblem>;
  putAway(userId: string, itemId: string): Promise<boolean>;
}

const ITEM = { id: true, kind: true, name: true, rarity: true, art: true, status: true } as const;
/** How many costs the page lists; what is owed is counted from all of them. */
const COSTS_SHOWN = 30;
const COVERS: Readonly<Record<string, string>> = { floor: 'floor-cover', wallpaper: 'wall-cover' };

const lock = (tx: Tx, householdId: string): Promise<number> => tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`household:${householdId}`}))`;
const peopleOf = async (conn: Conn, householdId: string): Promise<string[]> =>
  (await conn.householdMember.findMany({ where: { householdId }, orderBy: [{ joinedAt: 'asc' }, { userId: 'asc' }], select: { userId: true } })).map((m) => m.userId);

interface Home {
  readonly id: string;
  readonly tenantId: string;
  readonly madeOn: string | null;
  readonly dealtWeek: number | null;
  readonly buffWeek: number | null;
  readonly createdAt: Date;
  readonly threeAt: Date | null;
  readonly people: readonly string[];
}

/** The player's household, held until the transaction ends. Null when they are in none. */
async function homeOf(tx: Tx, userId: string): Promise<Home | null> {
  const before = await tx.householdMember.findUnique({ where: { userId }, select: { householdId: true } });
  if (!before) return null;
  await lock(tx, before.householdId);
  // They may have moved while this waited: what was held is then somebody else's.
  const now = await tx.householdMember.findUnique({ where: { userId }, select: { household: true } });
  if (!now || now.household.id !== before.householdId) return null;
  return { ...now.household, people: await peopleOf(tx, now.household.id) };
}

/** Hand out the week's turns the first time anybody looks at it: a week nobody opens deals nothing, and slips nothing. */
async function dealWeek(tx: Tx, home: Home, today: string): Promise<void> {
  if (!home.madeOn) return;
  const week = rules.weekOf(home.madeOn, today);
  if (home.dealtWeek !== null && home.dealtWeek >= week) return;
  const start = rules.weekStart(home.madeOn, week);
  const chores = await tx.householdChore.findMany({ where: { householdId: home.id }, orderBy: [{ position: 'asc' }, { id: 'asc' }] });
  const due = chores.map((c) => ({ c, day: rules.dueIn(start, c.weekday) })).filter((d) => d.day >= today).sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : a.c.position - b.c.position));
  const whose = rules.deal(due.map(({ c }) => ({ id: c.id, who: null })), home.people, week);
  await tx.householdTurn.createMany({
    data: due.map(({ c, day }) => ({ householdId: home.id, choreId: c.id, common: c.common, name: c.name, nameKey: rules.sameThing(c.name), week, day, position: c.position, userId: whose.get(c.id) ?? null })),
    skipDuplicates: true,
  });
  await tx.household.update({ where: { id: home.id }, data: { dealtWeek: week } });
}

/** Share out again the turns still to do, after somebody moved in or out or a chore was added: whoever has one keeps it where that stays fair. */
async function level(tx: Tx, householdId: string, people: readonly string[], week: number | null, today: string): Promise<void> {
  if (week === null) return;
  const open = await tx.householdTurn.findMany({ where: { householdId, doneAt: null, day: { gte: today } }, orderBy: [{ day: 'asc' }, { position: 'asc' }, { id: 'asc' }], select: { id: true, userId: true } });
  const whose = rules.deal(open.map((t) => ({ id: t.id, who: t.userId })), people, week);
  for (const t of open) {
    const who = whose.get(t.id) ?? null;
    if (who !== t.userId) await tx.householdTurn.update({ where: { id: t.id }, data: { userId: who, swapForId: null, swapById: null } });
  }
}

/**
 * Take a player out of their household, inside `tx`: their photos, thumbs and things go with them, what
 * was theirs to do goes to the others, and a household nobody is left in ends, with all that was in it.
 * `erased`: the account is going, so nothing that stays may still point at it.
 */
export async function departHousehold(tx: Tx, userId: string, today: string, erased = false): Promise<boolean> {
  const home = await homeOf(tx, userId);
  if (erased) {
    await tx.householdTurn.updateMany({ where: { swapById: userId }, data: { swapById: null, swapForId: null } });
    await tx.householdCost.updateMany({ where: { addedById: userId }, data: { addedById: null } });
  }
  if (home) {
    await tx.householdMember.delete({ where: { userId } });
    const left = home.people.filter((p) => p !== userId);
    if (left.length === 0) await tx.household.delete({ where: { id: home.id } });
    else {
      await tx.householdInvite.deleteMany({ where: { householdId: home.id, byUserId: userId, declinedAt: null } });
      await level(tx, home.id, left, home.dealtWeek, today);
    }
  }
  if (erased) await tx.householdTurn.updateMany({ where: { userId }, data: { userId: null } });
  return home !== null;
}

/**
 * The group buff on tickets just earned by playing (docs/HOUSEHOLD.md §3). Called by the ledger, inside
 * its transaction and under its wallet lock, right after it wrote an entry of one of the play kinds.
 * Returns what was added: nothing when no buff runs.
 */
export async function payBuff(tx: Tx, input: { userId: string; earned: number; key: string; now: Date }): Promise<number> {
  const member = await tx.householdMember.findUnique({ where: { userId: input.userId }, select: { buffRest: true, household: { select: { id: true, buffUntil: true, buffPercent: true } } } });
  if (!member?.household.buffUntil || member.household.buffUntil <= input.now) return 0;
  const { tickets, rest } = rules.buffOn(input.earned, member.household.buffPercent, member.buffRest);
  if (rest !== member.buffRest) await tx.householdMember.update({ where: { userId: input.userId }, data: { buffRest: rest } });
  if (tickets > 0) await applyLedger(tx, { userId: input.userId, delta: tickets, kind: rules.BUFF_KIND, idempotencyKey: `buff:${input.key}`, refType: 'household', refId: member.household.id, memo: 'Clean home bonus' }, undefined, input.now);
  return tickets;
}

async function standing(conn: Conn, people: readonly string[]): Promise<HouseholdPieceRow[]> {
  const rows = await conn.householdPiece.findMany({
    where: { userId: { in: [...people] }, owned: { item: { status: { not: 'removed' } } } },
    orderBy: [{ placedAt: 'asc' }, { userId: 'asc' }, { itemId: 'asc' }],
    select: { userId: true, surface: true, x: true, y: true, subX: true, subY: true, turn: true, owned: { select: { item: { select: ITEM } } } },
  });
  return rows.map((r) => ({ userId: r.userId, surface: r.surface, x: r.x + r.subX / roomRules.STEPS, y: r.y + r.subY / roomRules.STEPS, turn: facing(r.turn, r.owned.item.art), item: r.owned.item }));
}

/** What stands in the shared room, for the room's own rules: a piece goes by its owner and its id. */
const asStanding = (rows: readonly HouseholdPieceRow[]): (roomRules.Standing & { readonly userId: string })[] =>
  rows.filter((r) => !r.surface.endsWith('-cover')).map((r) => ({ userId: r.userId, itemId: rules.pieceKey(r.userId, r.item.id), surface: r.surface as roomRules.Surface, x: r.x, y: r.y, turn: r.turn, ...roomRules.footprint(r.item.art as art.ItemArt, r.turn) }));

export function household(db: Db): HouseholdRepository {
  /** Do something in the player's household, with at least two people living in it. */
  const atHome = <T>(userId: string, today: string, act: (tx: Tx, home: Home) => Promise<T>, alone = false): Promise<T | 'none' | 'alone'> =>
    db.$transaction(async (tx) => {
      const home = await homeOf(tx, userId);
      if (!home) return 'none';
      if (home.people.length < rules.MIN_PEOPLE) return alone ? act(tx, home) : 'alone';
      await dealWeek(tx, home, today);
      return act(tx, home);
    });

  /** Everything the household's page shows but the room. Null when the player is in none. */
  async function read(userId: string, today: string): Promise<HouseholdRows | null> {
    const mine = () => db.householdMember.findUnique({ where: { userId }, select: { household: true } });
    let at = await mine();
    if (!at) return null;
    if (at.household.madeOn && at.household.dealtWeek !== rules.weekOf(at.household.madeOn, today)) {
      await atHome(userId, today, async () => undefined);
      at = await mine();
      if (!at) return null;
    }
    const { id, madeOn, buffUntil } = at.household;
    const since = rules.addDays(today, -rules.OFTEN_DAYS);
    const week = madeOn ? rules.weekOf(madeOn, today) : 0;
    const [members, asked, chores, turns, groceries, bought, costs, sums, jars, spent] = await Promise.all([
      peopleOf(db, id),
      db.householdInvite.findMany({ where: { householdId: id, declinedAt: null }, orderBy: [{ createdAt: 'asc' }, { userId: 'asc' }], select: { userId: true } }),
      db.householdChore.findMany({ where: { householdId: id }, orderBy: [{ position: 'asc' }, { id: 'asc' }], select: { id: true, common: true, name: true, weekday: true } }),
      db.householdTurn.findMany({
        where: { householdId: id, week: { gte: week - 1 } },
        orderBy: [{ day: 'asc' }, { position: 'asc' }, { id: 'asc' }],
        select: {
          id: true, common: true, name: true, week: true, day: true, userId: true, doneAt: true, swapForId: true, swapById: true,
          helpers: { orderBy: { userId: 'asc' }, select: { userId: true } },
          photo: { select: { id: true, userId: true, says: true, thumbs: { select: { userId: true } } } },
        },
      }),
      db.householdGrocery.findMany({ where: { householdId: id, OR: [{ gotAt: null }, { gotOn: today }] }, orderBy: [{ addedAt: 'asc' }, { id: 'asc' }], select: { id: true, name: true, gotAt: true } }),
      db.householdGrocery.findMany({ where: { householdId: id, gotOn: { gte: since } }, orderBy: [{ gotAt: 'desc' }, { id: 'desc' }], take: 500, select: { name: true } }),
      db.householdCost.findMany({ where: { householdId: id }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: COSTS_SHOWN, select: { id: true, what: true, jar: true, cents: true, day: true, paidById: true, addedById: true, shares: { orderBy: { userId: 'asc' }, select: { userId: true } } } }),
      db.$queryRaw<Array<{ paid: string; who: string; cents: number }>>`
        SELECT c.paid_by_id AS paid, s.user_id AS who, sum(s.cents)::float8 AS cents
        FROM household_costs c JOIN household_shares s ON s.cost_id = c.id WHERE c.household_id = ${id} GROUP BY 1, 2`,
      db.householdJar.findMany({ where: { householdId: id }, select: { jar: true, cents: true } }),
      db.householdCost.groupBy({ by: ['jar'], where: { householdId: id, jar: { not: null }, day: { gte: `${today.slice(0, 7)}-01` } }, _sum: { cents: true } }),
    ]);
    return {
      id, madeOn, buffUntil, members, chores,
      asked: asked.map((a) => a.userId),
      turns: turns.map(({ helpers, photo, ...t }) => ({ ...t, helpers: helpers.map((h) => h.userId), photo: photo && { ...photo, thumbs: photo.thumbs.map((x) => x.userId) } })),
      groceries: { open: groceries.filter((g) => !g.gotAt), got: groceries.filter((g) => g.gotAt), bought: bought.map((b) => b.name) },
      costs: costs.map(({ shares, ...c }) => ({ ...c, shares: shares.map((s) => s.userId) })),
      owed: sums.map((s) => ({ paidBy: s.paid, shares: [{ who: s.who, cents: s.cents }] })),
      jars: new Map(jars.map((j) => [j.jar, j.cents])),
      spent: new Map(spent.map((s) => [s.jar ?? '', s._sum.cents ?? 0])),
    };
  }

  /** Households waiting for this player's answer, newest first, without any whose asker is blocked either way. */
  async function invites(userId: string): Promise<Array<{ id: string; byUserId: string; members: string[] }>> {
    const rows = await db.householdInvite.findMany({ where: { userId, declinedAt: null }, orderBy: [{ createdAt: 'desc' }, { householdId: 'asc' }], select: { householdId: true, byUserId: true } });
    const out: Array<{ id: string; byUserId: string; members: string[] }> = [];
    for (const r of rows) {
      if (await blockedEither(db, userId, r.byUserId)) continue;
      out.push({ id: r.householdId, byUserId: r.byUserId, members: await peopleOf(db, r.householdId) });
    }
    return out;
  }

  /** Ask a player in. The first one asked makes the household, with whoever asked living in it. */
  async function invite(input: { tenantId: string; userId: string; handle: string; targetId: string; now: Date }): Promise<'ok' | 'already' | 'refused' | 'full'> {
    return db.$transaction(async (tx) => {
      if (input.targetId === input.userId) return 'refused';
      let home = await homeOf(tx, input.userId);
      if (home?.people.includes(input.targetId)) return 'already';
      for (const person of home?.people ?? [input.userId]) if (await blockedEither(tx, person, input.targetId)) return 'refused';
      if (!home) {
        const made = await tx.household.create({ data: { tenantId: input.tenantId, createdAt: input.now, members: { create: { userId: input.userId, joinedAt: input.now } } } });
        home = { ...made, people: [input.userId] };
      }
      const key = { householdId_userId: { householdId: home.id, userId: input.targetId } };
      const had = await tx.householdInvite.findUnique({ where: key });
      // A no holds: the same household cannot ask again until it is old, and is told only that they were asked.
      if (had && (!had.declinedAt || had.declinedAt.getTime() > input.now.getTime() - rules.ASK_AGAIN_DAYS * 86_400_000)) return 'already';
      if (home.people.length + (await tx.householdInvite.count({ where: { householdId: home.id, declinedAt: null } })) >= rules.MAX_PEOPLE) return 'full';
      const data = { byUserId: input.userId, createdAt: input.now, declinedAt: null };
      await tx.householdInvite.upsert({ where: key, create: { householdId: home.id, userId: input.targetId, ...data }, update: data });
      await notify(tx, input.targetId, 'household.invite', { from: input.userId, handle: input.handle });
      return 'ok';
    });
  }

  /** Take an invitation back, by anyone who lives there. */
  async function uninvite(userId: string, targetId: string): Promise<boolean> {
    return db.$transaction(async (tx) => {
      const home = await homeOf(tx, userId);
      return !!home && (await tx.householdInvite.deleteMany({ where: { householdId: home.id, userId: targetId, declinedAt: null } })).count > 0;
    });
  }

  /**
   * Say yes: move in, and take a fair share of what is still to do this week. Somebody alone in a
   * household of their own that holds no costs leaves it by moving; anybody else has to leave first.
   */
  async function accept(input: { userId: string; handle: string; householdId: string; today: string; now: Date }): Promise<'ok' | 'gone' | 'living' | 'full'> {
    try {
      return await db.$transaction(async (tx) => {
        const old = await homeOf(tx, input.userId);
        if (old) {
          if (old.id === input.householdId) return 'gone';
          if (old.people.length > 1 || (await tx.householdCost.count({ where: { householdId: old.id } })) > 0) return 'living';
        }
        await lock(tx, input.householdId);
        const asked = await tx.householdInvite.findUnique({ where: { householdId_userId: { householdId: input.householdId, userId: input.userId } }, include: { household: true } });
        if (!asked || asked.declinedAt) return 'gone';
        const people = await peopleOf(tx, input.householdId);
        for (const person of people) if (await blockedEither(tx, input.userId, person)) return 'gone';
        if (people.length === 0) return 'gone';
        if (people.length >= rules.MAX_PEOPLE) return 'full';
        if (old) await tx.household.delete({ where: { id: old.id } });
        await tx.householdMember.create({ data: { userId: input.userId, householdId: input.householdId, joinedAt: input.now } });
        await tx.householdInvite.delete({ where: { householdId_userId: { householdId: input.householdId, userId: input.userId } } });
        const home: Home = { ...asked.household, people: [...people, input.userId] };
        await dealWeek(tx, home, input.today);
        await level(tx, home.id, home.people, home.madeOn ? rules.weekOf(home.madeOn, input.today) : null, input.today);
        for (const person of people) await notify(tx, person, 'household.joined', { from: input.userId, handle: input.handle });
        return 'ok';
      });
    } catch (e) {
      if (isUniqueViolation(e)) return 'living'; // two answers at once: the first one moved them in
      throw e;
    }
  }

  async function decline(userId: string, householdId: string, now: Date): Promise<boolean> {
    return (await db.householdInvite.updateMany({ where: { householdId, userId, declinedAt: null }, data: { declinedAt: now } })).count === 1;
  }

  const leave = (userId: string, today: string): Promise<boolean> => db.$transaction((tx) => departHousehold(tx, userId, today));

  // ---- Chores ------------------------------------------------------------------------------------------

  /** One tap: the eight common chores, shared out for the week that starts today. */
  const makeList = (userId: string, today: string, now: Date) =>
    atHome(userId, today, async (tx, home): Promise<'ok' | 'already'> => {
      if ((await tx.householdChore.count({ where: { householdId: home.id } })) > 0) return 'already';
      const first = home.madeOn ?? today;
      await tx.householdChore.createMany({
        data: rules.COMMON.map((c, i) => ({ householdId: home.id, common: c.id, name: c.name, weekday: rules.weekdayOf(rules.addDays(today, c.day)), position: i, createdAt: now })),
      });
      const week = rules.weekOf(first, today);
      // A list emptied and made again keeps its week, and the turns already done in it.
      await tx.household.update({ where: { id: home.id }, data: { madeOn: first, dealtWeek: week - 1 } });
      await dealWeek(tx, { ...home, madeOn: first, dealtWeek: week - 1 }, today);
      return 'ok';
    });

  const addChore = (input: { userId: string; common: string | null; name: string; weekday: number; today: string; now: Date }) =>
    atHome(input.userId, input.today, async (tx, home): Promise<'ok' | 'already' | 'full'> => {
      const chores = await tx.householdChore.findMany({ where: { householdId: home.id }, select: { name: true, weekday: true, position: true } });
      const nameKey = rules.sameThing(input.name);
      if (chores.length >= rules.MAX_CHORES) return 'full';
      if (chores.some((c) => c.weekday === input.weekday && rules.sameThing(c.name) === nameKey)) return 'already';
      const madeOn = home.madeOn ?? input.today;
      const week = rules.weekOf(madeOn, input.today);
      if (!home.madeOn) await tx.household.update({ where: { id: home.id }, data: { madeOn, dealtWeek: week } });
      const position = Math.max(-1, ...chores.map((c) => c.position)) + 1;
      const chore = await tx.householdChore.create({ data: { householdId: home.id, common: input.common, name: input.name, weekday: input.weekday, position, createdAt: input.now } });
      const day = rules.dueIn(rules.weekStart(madeOn, week), input.weekday);
      if (day < input.today) return 'ok'; // its day this week has gone: it starts next week
      // One that was done today, taken off and put back does not come round again until next week.
      await tx.householdTurn.createMany({ data: [{ householdId: home.id, choreId: chore.id, common: input.common, name: input.name, nameKey, week, day, position }], skipDuplicates: true });
      await level(tx, home.id, home.people, week, input.today);
      return 'ok';
    });

  /** Take a chore off the list, with its turn if nobody has done it. */
  const removeChore = (userId: string, choreId: string, today: string) =>
    atHome(userId, today, async (tx, home): Promise<'ok' | 'gone'> => {
      await tx.householdTurn.deleteMany({ where: { householdId: home.id, choreId, doneAt: null, day: { gte: today } } });
      return (await tx.householdChore.deleteMany({ where: { id: choreId, householdId: home.id } })).count === 1 ? 'ok' : 'gone';
    });

  const turnAt = (tx: Tx, home: Home, turnId: string) => tx.householdTurn.findFirst({ where: { id: turnId, householdId: home.id } });
  const openTurn = (turn: { day: string; doneAt: Date | null } | null, today: string): boolean => turn !== null && rules.isOpen({ day: turn.day, done: turn.doneAt !== null }, today);

  /** Ask for a trade: my turn for that one. It happens only when whose turn that is says yes. */
  const askSwap = (userId: string, turnId: string, forId: string, today: string) =>
    atHome(userId, today, async (tx, home): Promise<'ok' | 'gone'> => {
      const [theirs, mine] = [await turnAt(tx, home, turnId), await turnAt(tx, home, forId)];
      if (!theirs || !mine || !openTurn(theirs, today) || !openTurn(mine, today) || mine.userId !== userId || theirs.userId === userId || theirs.userId === null) return 'gone';
      await tx.householdTurn.update({ where: { id: turnId }, data: { swapForId: forId, swapById: userId } });
      return 'ok';
    });

  /** Answer one: yes trades the two turns, no clears it. Whoever asked can take it back the same way. */
  const answerSwap = (userId: string, turnId: string, yes: boolean, today: string) =>
    atHome(userId, today, async (tx, home): Promise<'ok' | 'gone'> => {
      const mine = await turnAt(tx, home, turnId);
      if (!mine?.swapForId || !mine.swapById || (mine.userId !== userId && (yes || mine.swapById !== userId))) return 'gone';
      const clear = { swapForId: null, swapById: null };
      if (!yes) {
        await tx.householdTurn.update({ where: { id: turnId }, data: clear });
        return 'ok';
      }
      const theirs = await turnAt(tx, home, mine.swapForId);
      if (!theirs || !openTurn(mine, today) || !openTurn(theirs, today) || theirs.userId !== mine.swapById) return 'gone';
      await tx.householdTurn.update({ where: { id: mine.id }, data: { userId: theirs.userId, ...clear } });
      await tx.householdTurn.update({ where: { id: theirs.id }, data: { userId, ...clear } });
      return 'ok';
    });

  /**
   * Tick a chore off, by whoever did it: each of them is paid, up to their day's limit, and the turn is
   * closed for good. Once more is `already` and pays nothing. The one that makes the week whole starts
   * the buff for everybody.
   */
  const finish = (input: {
    userId: string; turnId: string; helpers: readonly string[]; today: string; now: Date;
    pay: { readonly tickets: number; readonly perDay: number }; buff: { readonly percent: number; readonly days: number };
  }) =>
    atHome(input.userId, input.today, async (tx, home): Promise<FinishResult> => {
      const helpers = [...new Set(input.helpers)].filter((h) => home.people.includes(h)).sort();
      const turn = await turnAt(tx, home, input.turnId);
      if (!turn || helpers.length === 0) return 'gone';
      if (turn.doneAt) return 'already';
      if (!openTurn(turn, input.today)) return 'closed';
      await tx.householdTurn.update({ where: { id: turn.id }, data: { doneAt: input.now, swapForId: null, swapById: null } });
      await tx.householdHelper.createMany({ data: helpers.map((userId) => ({ turnId: turn.id, userId })) });
      await lockWallets(tx, helpers);
      const unpaid = new Set((await tx.user.findMany({ where: { id: { in: helpers }, isSynthetic: true }, select: { id: true } })).map((u) => u.id));
      let tickets = 0;
      for (const userId of helpers) {
        if (input.pay.tickets <= 0 || unpaid.has(userId)) continue;
        // Counted from the ledger, not the list, so moving house in the middle of a day starts nothing over.
        if ((await tx.ledgerEntry.count({ where: { userId, kind: rules.CHORE_KIND, refId: input.today } })) >= input.pay.perDay) continue;
        const paid = await applyLedger(tx, { userId, delta: input.pay.tickets, kind: rules.CHORE_KIND, idempotencyKey: `chore:${turn.id}`, refType: 'household', refId: input.today, memo: turn.name }, undefined, input.now);
        if (paid.kind === 'applied' && userId === input.userId) tickets = paid.delta;
      }
      const week = await tx.householdTurn.findMany({ where: { householdId: home.id, week: turn.week }, select: { day: true, doneAt: true } });
      const whole = home.buffWeek !== turn.week && rules.isWhole(week.map((t) => ({ day: t.day, done: t.doneAt !== null })));
      if (whole) {
        await tx.household.update({ where: { id: home.id }, data: { buffWeek: turn.week, buffPercent: input.buff.percent, buffUntil: new Date(input.now.getTime() + input.buff.days * 86_400_000) } });
        for (const person of home.people) if (person !== input.userId) await notify(tx, person, 'household.whole', { percent: input.buff.percent, days: input.buff.days });
      }
      const three = home.threeAt === null && turn.week === 0 && week.filter((t) => t.doneAt).length >= 3;
      if (three) await tx.household.update({ where: { id: home.id }, data: { threeAt: input.now } });
      return { tickets, whole, three };
    });

  // ---- Photos ------------------------------------------------------------------------------------------

  /** Put a photo on a chore of this week, done or about to be. Another one by the same roommate takes its place. */
  const addPhoto = (input: { userId: string; turnId: string; bytes: Uint8Array; today: string; now: Date }) =>
    atHome(input.userId, input.today, async (tx, home): Promise<'gone' | 'taken' | { readonly id: string; readonly common: string | null; readonly name: string }> => {
      const turn = await turnAt(tx, home, input.turnId);
      if (!turn || turn.week !== rules.weekOf(home.madeOn ?? input.today, input.today) || (!turn.doneAt && !openTurn(turn, input.today))) return 'gone';
      const had = await tx.householdPhoto.findUnique({ where: { turnId: turn.id }, select: { id: true, userId: true } });
      if (had && had.userId !== input.userId) return 'taken';
      if (had) await tx.householdPhoto.delete({ where: { id: had.id } });
      const { id } = await tx.householdPhoto.create({ data: { turnId: turn.id, userId: input.userId, bytes: Uint8Array.from(input.bytes), takenAt: input.now }, select: { id: true } });
      return { id, common: turn.common, name: turn.name };
    });

  /** A photo, for somebody who lives where it was taken, until it is seven days old. Null for everybody else. */
  async function photo(userId: string, photoId: string, now: Date): Promise<Uint8Array | null> {
    const row = await db.householdPhoto.findFirst({
      where: { id: photoId, takenAt: { gt: new Date(now.getTime() - rules.PHOTO_KEEP_DAYS * 86_400_000) }, turn: { household: { members: { some: { userId } } } } },
      select: { bytes: true },
    });
    return row?.bytes ?? null;
  }

  const removePhoto = async (userId: string, photoId: string): Promise<boolean> => (await db.householdPhoto.deleteMany({ where: { id: photoId, userId } })).count === 1;

  /** A roommate's thumb, up or taken back. Nobody gives one to their own photo. */
  async function thumb(userId: string, photoId: string, up: boolean, now: Date): Promise<boolean> {
    const at = await db.householdPhoto.findFirst({ where: { id: photoId, userId: { not: userId }, takenAt: { gt: new Date(now.getTime() - rules.PHOTO_KEEP_DAYS * 86_400_000) }, turn: { household: { members: { some: { userId } } } } }, select: { id: true } });
    if (!at) return false;
    if (up) await db.householdThumb.createMany({ data: [{ photoId, userId }], skipDuplicates: true });
    else await db.householdThumb.deleteMany({ where: { photoId, userId } });
    return true;
  }

  /** What the checker made of a photo that is still there. */
  const photoSays = async (photoId: string, says: rules.Verdict): Promise<void> => void (await db.householdPhoto.updateMany({ where: { id: photoId }, data: { says } }));

  const sweepPhotos = async (now: Date): Promise<number> => (await db.householdPhoto.deleteMany({ where: { takenAt: { lte: new Date(now.getTime() - rules.PHOTO_KEEP_DAYS * 86_400_000) } } })).count;

  // ---- Groceries ---------------------------------------------------------------------------------------

  const addGrocery = (input: { userId: string; name: string; today: string; now: Date }) =>
    atHome(input.userId, input.today, async (tx, home): Promise<'ok' | 'full'> => {
      const open = await tx.householdGrocery.findMany({ where: { householdId: home.id, gotAt: null }, select: { name: true } });
      if (open.some((g) => rules.sameThing(g.name) === rules.sameThing(input.name))) return 'ok'; // on the list already
      if (open.length >= rules.MAX_GROCERIES) return 'full';
      await tx.householdGrocery.create({ data: { householdId: home.id, userId: input.userId, name: input.name, addedAt: input.now } });
      return 'ok';
    });

  const tickGrocery = (input: { userId: string; id: string; got: boolean; today: string; now: Date }) =>
    atHome(input.userId, input.today, async (tx, home): Promise<'ok' | 'gone'> => {
      const where = { id: input.id, householdId: home.id, ...(input.got ? { gotAt: null } : { gotOn: input.today }) };
      const { count } = await tx.householdGrocery.updateMany({ where, data: input.got ? { gotAt: input.now, gotOn: input.today } : { gotAt: null, gotOn: null } });
      return count === 1 || (await tx.householdGrocery.count({ where: { id: input.id, householdId: home.id } })) === 1 ? 'ok' : 'gone';
    });

  const removeGrocery = (userId: string, id: string, today: string) =>
    atHome(userId, today, async (tx, home): Promise<'ok' | 'gone'> => ((await tx.householdGrocery.deleteMany({ where: { id, householdId: home.id, gotAt: null } })).count === 1 ? 'ok' : 'gone'));

  // ---- Money -------------------------------------------------------------------------------------------

  /** Write down a cost, once per key: who paid, and who it was for. */
  const addCost = (input: { userId: string; key: string; what: string; jar: rules.Jar; cents: number; paidBy: string; people: readonly string[]; today: string; now: Date }) =>
    atHome(input.userId, input.today, async (tx, home): Promise<'ok' | 'gone'> => {
      if (await tx.householdCost.count({ where: { householdId: home.id, key: input.key } })) return 'ok';
      const people = [...new Set(input.people)];
      if (people.length === 0 || ![input.paidBy, ...people].every((p) => home.people.includes(p))) return 'gone';
      const shares = rules.split(input.cents, people).filter((s) => s.cents > 0);
      await tx.householdCost.create({
        data: { householdId: home.id, paidById: input.paidBy, addedById: input.userId, what: input.what, jar: input.jar, cents: input.cents, day: input.today, key: input.key, createdAt: input.now, shares: { create: shares.map((s) => ({ userId: s.who, cents: s.cents })) } },
      });
      return 'ok';
    });

  /** Write down that one person paid another back: one of the two says so, and somebody who moved out can still be the other, also when that leaves one. */
  const payBack = (input: { userId: string; key: string; from: string; to: string; cents: number; today: string; now: Date }) =>
    atHome(input.userId, input.today, async (tx, home): Promise<'ok' | 'gone'> => {
      if (await tx.householdCost.count({ where: { householdId: home.id, key: input.key } })) return 'ok';
      if (input.from === input.to || (input.userId !== input.from && input.userId !== input.to)) return 'gone';
      for (const person of [input.from, input.to]) {
        if (home.people.includes(person)) continue;
        if ((await tx.householdCost.count({ where: { householdId: home.id, OR: [{ paidById: person }, { shares: { some: { userId: person } } }] } })) === 0) return 'gone';
      }
      await tx.householdCost.create({
        data: { householdId: home.id, paidById: input.from, addedById: input.userId, what: '', jar: null, cents: input.cents, day: input.today, key: input.key, createdAt: input.now, shares: { create: { userId: input.to, cents: input.cents } } },
      });
      return 'ok';
    }, true);

  /** Take a cost off, by who paid it or who wrote it down. */
  const removeCost = (userId: string, id: string, today: string) =>
    atHome(userId, today, async (tx, home): Promise<'ok' | 'gone'> => ((await tx.householdCost.deleteMany({ where: { id, householdId: home.id, OR: [{ paidById: userId }, { addedById: userId }] } })).count === 1 ? 'ok' : 'gone'));

  const setJar = (userId: string, jar: rules.Jar, cents: number, today: string) =>
    atHome(userId, today, async (tx, home): Promise<'ok'> => {
      await tx.householdJar.upsert({ where: { householdId_jar: { householdId: home.id, jar } }, create: { householdId: home.id, jar, cents }, update: { cents } });
      return 'ok';
    });

  // ---- The shared room ---------------------------------------------------------------------------------

  async function pieces(userId: string): Promise<{ members: string[]; standing: HouseholdPieceRow[] } | null> {
    const at = await db.householdMember.findUnique({ where: { userId }, select: { householdId: true } });
    if (!at) return null;
    const members = await peopleOf(db, at.householdId);
    return { members, standing: await standing(db, members) };
  }

  /**
   * Put one of the player's own things in the shared room, or move it. A floor or a wallpaper is laid,
   * over whoever's was there. The room's own rules say what fits; `auto` takes the first free spot.
   */
  async function place(input: { userId: string; itemId: string; spot: roomRules.Spot | 'auto'; now: Date }): Promise<'ok' | 'none' | 'not_owned' | 'listed' | 'full' | roomRules.SpotProblem> {
    return db.$transaction(async (tx) => {
      const home = await homeOf(tx, input.userId);
      if (!home) return 'none';
      // Held as a room's own placement is: a listing takes the item's row before it takes the piece down.
      await tx.$queryRaw`SELECT id FROM items WHERE id = ${input.itemId} FOR SHARE`;
      const owned = await tx.inventoryItem.findUnique({ where: { userId_itemId: { userId: input.userId, itemId: input.itemId } }, select: { item: { select: ITEM } } });
      if (!owned || owned.item.status === 'removed') return 'not_owned';
      if ((await tx.marketListing.count({ where: { sellerId: input.userId, itemId: input.itemId, status: { in: ['open', 'frozen'] } } })) > 0) return 'listed';
      const where = { userId_itemId: { userId: input.userId, itemId: input.itemId } };
      const put = (data: ReturnType<typeof columns>) => tx.householdPiece.upsert({ where, create: { userId: input.userId, itemId: input.itemId, placedAt: input.now, ...data }, update: data });
      const cover = COVERS[owned.item.kind];
      if (cover) {
        await tx.householdPiece.deleteMany({ where: { userId: { in: [...home.people] }, surface: cover } });
        await put({ surface: cover, x: 0, y: 0, subX: 0, subY: 0, turn: 0 });
        return 'ok';
      }
      const key = rules.pieceKey(input.userId, input.itemId);
      const others = asStanding(await standing(tx, home.people)).filter((s) => s.itemId !== key);
      const piece = roomRules.pieceAt({ kind: owned.item.kind as art.ItemKind, art: owned.item.art as unknown as art.ItemArt }, input.spot === 'auto' ? 0 : (input.spot.turn ?? 0));
      if (!piece || roomRules.surfacesFor(piece.kind).length === 0) return 'kind';
      const spot = input.spot === 'auto' ? roomRules.firstFree(rules.LAYOUT, others, piece) : input.spot;
      if (!spot) return 'full';
      const problem = roomRules.spotProblem(rules.LAYOUT, others, piece, spot);
      if (problem) return problem;
      await put(columns(spot));
      return 'ok';
    });
  }

  /** Take one of the player's own things back out. */
  const putAway = async (userId: string, itemId: string): Promise<boolean> => (await db.householdPiece.deleteMany({ where: { userId, itemId } })).count === 1;

  return {
    read, invites, invite, uninvite, accept, decline, leave, makeList, addChore, removeChore, askSwap, answerSwap, finish,
    addPhoto, photo, removePhoto, thumb, photoSays, sweepPhotos, addGrocery, tickGrocery, removeGrocery, addCost, payBack, removeCost, setJar, pieces, place, putAway,
  };
}
