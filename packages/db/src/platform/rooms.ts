// @quad/db — the room (docs/ROOM.md): a player's room, what stands in it, who has been in, the marks
// they left, and the loans that grew it. Where a piece may stand is @quad/core `room`'s rule; it is
// applied here inside the transaction that writes, so two moves at once cannot share a tile.
import { room as rules, type art } from '@quad/core';
import { Prisma } from '../generated/prisma/client.js';
import { applyLedgerRaw, grantItem, lockWallets } from './economy.js';
import { lockRoom as lock, namelessRow, type Conn, type Db, type Tx } from './shared.js';

export interface RoomRow {
  readonly id: string;
  readonly userId: string;
  readonly tenantId: string;
  readonly term: string;
  readonly entry: string;
  readonly floorItemId: string | null;
  readonly wallpaperItemId: string | null;
}

/** Something a player owns that a room can use, with how it came to them. */
export interface RoomHolding {
  readonly id: string;
  readonly kind: string;
  readonly name: string;
  readonly rarity: string;
  readonly art: unknown;
  readonly acquiredAt: Date;
  readonly source: string;
  readonly refId: string | null;
}

export interface RoomStanding extends RoomHolding {
  readonly surface: string;
  /** In tiles: quarters of one on the floor and the loft (`rules.STEPS`). */
  readonly x: number;
  readonly y: number;
  /** Which way it faces, in quarter turns. */
  readonly turn: rules.Turn;
}

export interface RoomLoanRow {
  readonly id: string;
  readonly expansion: string;
  readonly amount: number;
  readonly paid: number;
  readonly paidAt: Date | null;
}

export interface StarterSet {
  /** Items every new room is given. */
  readonly grant: readonly string[];
  /** Where some of them already stand. */
  readonly place: ReadonlyArray<{ readonly itemId: string; readonly surface: string; readonly x: number; readonly y: number }>;
  readonly floorItemId?: string;
  readonly wallpaperItemId?: string;
}

const ROOM_MADE = { createdAt: true } as const;
const ROOM = { id: true, userId: true, tenantId: true, term: true, entry: true, floorItemId: true, wallpaperItemId: true } as const;
const ITEM = { id: true, kind: true, name: true, rarity: true, art: true, status: true } as const;
const LOAN = { id: true, expansion: true, amount: true, paid: true, paidAt: true } as const;
/** The kinds a room reads from an inventory: its own, and collectibles for the corkboard. */
const USED: readonly string[] = ['furniture', 'wall', 'floor', 'wallpaper', 'collectible'];

/** The pieces an owner stands themselves before the room counts as set up. */
const SETUP_PIECES = 3;


/** The layout a player's loans have bought. An expansion is theirs from the moment the loan is taken. */
export function layoutOf(loans: readonly { readonly expansion: string }[]): rules.Layout {
  return { loft: loans.some((l) => l.expansion === 'loft'), nook: loans.some((l) => l.expansion === 'nook') };
}

/**
 * Whose room can be the room of the week (docs/ROOM.md §9b), over `rooms r` joined to its owner `u`.
 * Nobody signs up for it: every room is up, except where its owner has already said no to being seen
 * (a door shut to everyone, a name kept out of the feed), said they are under 18, or is not a player
 * in good standing with a name they picked.
 */
const mayBeWeek = (tenantId: string): Prisma.Sql => Prisma.sql`(
  r.tenant_id = ${tenantId}
  AND r.entry <> 'nobody'
  AND u.status = 'active'
  AND NOT u."isSynthetic"
  AND u."minorSaidAt" IS NULL
  AND u."handleKey" IS NOT NULL
  AND NOT ${namelessRow('u')}
  AND NOT EXISTS (SELECT 1 FROM feed_prefs f WHERE f.user_id = u.id AND f.hidden)
  AND EXISTS (SELECT 1 FROM "Membership" m WHERE m."userId" = u.id AND m."tenantId" = ${tenantId} AND m.status = 'active'))`;

async function standingIn(conn: Conn, roomId: string): Promise<RoomStanding[]> {
  const rows = await conn.roomPlacement.findMany({
    where: { roomId, owned: { item: { status: { not: 'removed' } } } },
    orderBy: [{ placedAt: 'asc' }, { itemId: 'asc' }],
    select: { surface: true, x: true, y: true, subX: true, subY: true, turn: true, owned: { select: { acquiredAt: true, source: true, refId: true, item: { select: ITEM } } } },
  });
  return rows.map((r) => ({
    id: r.owned.item.id, kind: r.owned.item.kind, name: r.owned.item.name, rarity: r.owned.item.rarity, art: r.owned.item.art,
    acquiredAt: r.owned.acquiredAt, source: r.owned.source, refId: r.owned.refId, surface: r.surface,
    // The whole tile and the quarters past it are stored apart, so a room placed before there were quarters reads as it was.
    x: r.x + r.subX / rules.STEPS, y: r.y + r.subY / rules.STEPS, turn: facing(r.turn, r.owned.item.art),
  }));
}

/** The way a stored piece faces: a turn only where its drawing still has that side. */
export function facing(turn: number, drawing: unknown): rules.Turn {
  return rules.isTurn(turn) && rules.canTurn(drawing as art.ItemArt) ? turn : 0;
}

/** A spot as its columns: the whole tile, the quarters past it, and the way it faces. */
export function columns(spot: rules.Spot): { surface: string; x: number; y: number; subX: number; subY: number; turn: number } {
  const x = Math.floor(spot.x);
  const y = Math.floor(spot.y);
  return { surface: spot.surface, x, y, subX: Math.round((spot.x - x) * rules.STEPS), subY: Math.round((spot.y - y) * rules.STEPS), turn: spot.turn ?? 0 };
}

const asStanding = (rows: readonly RoomStanding[]): rules.Standing[] =>
  rows.map((r) => ({ itemId: r.id, surface: r.surface as rules.Surface, x: r.x, y: r.y, turn: r.turn, ...rules.footprint(r.art as art.ItemArt, r.turn) }));

/**
 * Pay an open loan from tickets just earned by playing (docs/ROOM.md §6). Called by the ledger, inside
 * its transaction and under its wallet lock, right after it wrote an entry of one of the play kinds.
 * Returns what was taken: zero with no open loan.
 */
export async function payLoan(tx: Tx, input: { userId: string; earned: number; key: string; now: Date }): Promise<number> {
  const loan = await tx.roomLoan.findFirst({ where: { userId: input.userId, paidAt: null }, orderBy: { takenAt: 'asc' }, select: LOAN });
  if (!loan) return 0;
  const pay = rules.loanPayment(input.earned, loan.amount - loan.paid);
  if (pay === 0) return 0;
  await applyLedgerRaw(tx, { userId: input.userId, delta: -pay, kind: rules.LOAN_KIND, idempotencyKey: `loan:${input.key}`, refType: 'room', refId: loan.id, memo: loan.expansion === 'loft' ? 'Loft loan' : 'Desk nook loan' }, input.now);
  const paid = loan.paid + pay;
  await tx.roomLoan.update({ where: { id: loan.id }, data: { paid, ...(paid >= loan.amount ? { paidAt: input.now } : {}) } });
  return pay;
}

export function rooms(db: Db) {
  /** The room a player lives in: their newest. Null before they have opened one. */
  const current = (userId: string): Promise<RoomRow | null> => db.room.findFirst({ where: { userId }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], select: ROOM });

  /**
   * The player's room, made on the first call: a room for `term`, the starter set in their inventory
   * and part of it already standing. A player who has a room gets it back unchanged.
   */
  async function open(input: { userId: string; tenantId: string; term: string; starter: StarterSet }): Promise<{ room: RoomRow; created: boolean }> {
    const had = await current(input.userId);
    if (had) return { room: had, created: false };
    return db.$transaction(async (tx) => {
      await lock(tx, input.userId);
      const again = await tx.room.findFirst({ where: { userId: input.userId }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], select: ROOM });
      if (again) return { room: again, created: false };
      for (const itemId of input.starter.grant) await grantItem(tx, input.userId, itemId, 'grant', 'room:starter');
      const room = await tx.room.create({
        data: { userId: input.userId, tenantId: input.tenantId, term: input.term, floorItemId: input.starter.floorItemId ?? null, wallpaperItemId: input.starter.wallpaperItemId ?? null },
        select: { ...ROOM, ...ROOM_MADE },
      });
      // The starter pieces carry the room's own moment: a piece stood later is one the owner chose (`place`).
      const { createdAt, ...made } = room;
      await tx.roomPlacement.createMany({ data: input.starter.place.map((p) => ({ ...p, roomId: room.id, userId: input.userId, placedAt: createdAt })) });
      return { room: made, created: true };
    });
  }

  const standing = (roomId: string): Promise<RoomStanding[]> => standingIn(db, roomId);

  /** Everything a player owns that a room can use, newest first. */
  async function holdings(userId: string): Promise<RoomHolding[]> {
    const rows = await db.inventoryItem.findMany({
      where: { userId, item: { kind: { in: [...USED] }, status: { not: 'removed' } } },
      orderBy: [{ acquiredAt: 'desc' }, { id: 'desc' }],
      select: { acquiredAt: true, source: true, refId: true, item: { select: ITEM } },
    });
    return rows.map((r) => ({ id: r.item.id, kind: r.item.kind, name: r.item.name, rarity: r.item.rarity, art: r.item.art, acquiredAt: r.acquiredAt, source: r.source, refId: r.refId }));
  }

  /** The art of floors and wallpapers a player owns, by item id: a room lays only what its owner still has. */
  async function laid(userId: string, itemIds: readonly string[]): Promise<Map<string, { kind: string; art: unknown }>> {
    if (itemIds.length === 0) return new Map();
    const rows = await db.inventoryItem.findMany({ where: { userId, itemId: { in: [...itemIds] }, item: { status: { not: 'removed' } } }, select: { item: { select: { id: true, kind: true, art: true } } } });
    return new Map(rows.map((r) => [r.item.id, { kind: r.item.kind, art: r.item.art }]));
  }

  /**
   * Stand a piece at a spot, or move it there. The piece must be the player's, not listed on the
   * market, and the spot free under the room's rule; `auto` takes the first free spot instead.
   */
  async function place(input: { roomId: string; userId: string; itemId: string; spot: rules.Spot | 'auto' }): Promise<{ kind: 'ok'; spot: rules.Spot; moved: boolean; setUp: boolean } | { kind: 'not_owned' | 'listed' | 'full' | rules.SpotProblem }> {
    return db.$transaction(async (tx) => {
      await lock(tx, input.userId);
      // A listing takes the item row for update before it removes the placement (market.ts), so holding
      // it shared here means a listing and a placement of the same piece cannot pass each other.
      await tx.$queryRaw`SELECT id FROM items WHERE id = ${input.itemId} FOR SHARE`;
      const owned = await tx.inventoryItem.findUnique({ where: { userId_itemId: { userId: input.userId, itemId: input.itemId } }, select: { item: { select: ITEM } } });
      if (!owned || owned.item.status === 'removed') return { kind: 'not_owned' as const };
      if ((await tx.marketListing.count({ where: { sellerId: input.userId, itemId: input.itemId, status: { in: ['open', 'frozen'] } } })) > 0) return { kind: 'listed' as const };
      const layout = layoutOf(await tx.roomLoan.findMany({ where: { userId: input.userId }, select: { expansion: true } }));
      const all = await standingIn(tx, input.roomId);
      const others = asStanding(all.filter((s) => s.id !== input.itemId));
      // The tiles it takes facing the way asked: only a piece drawn from all four sides turns.
      const piece = rules.pieceAt({ kind: owned.item.kind as art.ItemKind, art: owned.item.art as unknown as art.ItemArt }, input.spot === 'auto' ? 0 : (input.spot.turn ?? 0));
      if (!piece) return { kind: 'kind' as const };
      const found = input.spot === 'auto' ? rules.firstFree(layout, others, piece) : input.spot;
      if (!found) return { kind: rules.surfacesFor(piece.kind).length === 0 ? ('kind' as const) : ('full' as const) };
      const problem = rules.spotProblem(layout, others, piece, found);
      if (problem) return { kind: problem };
      const spot: rules.Spot & { turn: rules.Turn } = { surface: found.surface, x: found.x, y: found.y, turn: found.turn ?? 0 };
      const key = { roomId_itemId: { roomId: input.roomId, itemId: input.itemId } };
      const moved = all.some((s) => s.id === input.itemId);
      await tx.roomPlacement.upsert({ where: key, create: { roomId: input.roomId, itemId: input.itemId, userId: input.userId, ...columns(spot) }, update: columns(spot) });
      // The room is "set up" when its owner has stood three pieces of their own choosing: the starter
      // pieces went up with the room, at its own moment, so only later ones count. Said once per room.
      let setUp = false;
      if (!moved) {
        const room = await tx.room.findUnique({ where: { id: input.roomId }, select: { createdAt: true, setupAt: true } });
        if (room && room.setupAt === null && (await tx.roomPlacement.count({ where: { roomId: input.roomId, placedAt: { gt: room.createdAt } } })) >= SETUP_PIECES) {
          await tx.room.update({ where: { id: input.roomId }, data: { setupAt: new Date() } });
          setUp = true;
        }
      }
      return { kind: 'ok' as const, spot, moved, setUp };
    });
  }

  /** Take a piece out of the room, back to the locker. False when it was not standing there. */
  async function putAway(roomId: string, itemId: string): Promise<boolean> {
    return (await db.roomPlacement.deleteMany({ where: { roomId, itemId } })).count === 1;
  }

  /** Empty the room. Returns how many pieces went back to the locker. */
  async function clear(roomId: string): Promise<number> {
    return (await db.roomPlacement.deleteMany({ where: { roomId } })).count;
  }

  /** Lay a floor or hang a wallpaper the player owns, or go back to the bare one with null. */
  async function lay(input: { roomId: string; userId: string; kind: 'floor' | 'wallpaper'; itemId: string | null }): Promise<'ok' | 'not_owned'> {
    if (input.itemId !== null) {
      const owned = await db.inventoryItem.findUnique({ where: { userId_itemId: { userId: input.userId, itemId: input.itemId } }, select: { item: { select: { kind: true, status: true } } } });
      if (!owned || owned.item.status === 'removed' || owned.item.kind !== input.kind) return 'not_owned';
    }
    await db.room.update({ where: { id: input.roomId }, data: input.kind === 'floor' ? { floorItemId: input.itemId } : { wallpaperItemId: input.itemId } });
    return 'ok';
  }

  const setEntry = (roomId: string, entry: string): Promise<unknown> => db.room.update({ where: { id: roomId }, data: { entry } });

  const loans = (userId: string): Promise<RoomLoanRow[]> => db.roomLoan.findMany({ where: { userId }, orderBy: { takenAt: 'asc' }, select: LOAN });

  /**
   * Take the loan for an expansion: the room has it from now. One loan is open at a time, and each
   * expansion is taken once. Nothing is charged here; play pays it down (`payLoan`).
   */
  async function takeLoan(input: { userId: string; expansion: string; amount: number; now: Date }): Promise<'ok' | 'have' | 'open'> {
    return db.$transaction(async (tx) => {
      await lockWallets(tx, [input.userId]);
      const mine = await tx.roomLoan.findMany({ where: { userId: input.userId }, select: LOAN });
      if (mine.some((l) => l.expansion === input.expansion)) return 'have';
      if (mine.some((l) => l.paidAt === null)) return 'open';
      await tx.roomLoan.create({ data: { userId: input.userId, expansion: input.expansion, amount: input.amount, takenAt: input.now } });
      return 'ok';
    });
  }

  /** Note that a visitor came in. Returns when they were last in before this, or null on their first time. */
  async function visit(input: { roomId: string; visitorUserId: string; now: Date }): Promise<Date | null> {
    return db.$transaction(async (tx) => {
      const made = await tx.roomVisit.createMany({ data: [{ roomId: input.roomId, visitorUserId: input.visitorUserId, firstAt: input.now, lastAt: input.now }], skipDuplicates: true });
      if (made.count === 1) return null;
      const key = { roomId_visitorUserId: { roomId: input.roomId, visitorUserId: input.visitorUserId } };
      // The row is held while its last time is read and moved on, so two arrivals at once see each
      // other: the second reads the first's time, and the day's visit is counted once.
      const [before] = await tx.$queryRaw<{ last_at: Date }[]>`SELECT last_at FROM room_visits WHERE room_id = ${input.roomId} AND visitor_user_id = ${input.visitorUserId} FOR UPDATE`;
      await tx.roomVisit.update({ where: key, data: { lastAt: input.now, visits: { increment: 1 } } });
      return before?.last_at ?? null;
    });
  }

  /** Who has been in, newest first. */
  const visitors = (roomId: string, limit: number): Promise<{ visitorUserId: string; lastAt: Date }[]> =>
    db.roomVisit.findMany({ where: { roomId }, orderBy: [{ lastAt: 'desc' }, { visitorUserId: 'asc' }], take: limit, select: { visitorUserId: true, lastAt: true } });

  /**
   * The friends who live in `userId`'s building (docs/ROOM.md §2a), each on their floor, highest first:
   * accepted friends, no block either way, who have a room that is not shut to everyone. A friend is
   * given a floor the first time they are seen here and keeps it while the two are friends
   * (`rules.floorPlan`); one whose door is shut for now keeps theirs and is left out. `lit` is whether
   * they played on `day`, and is never true for a player who asked not to be named in the feed.
   */
  /**
   * A player's friends in the order they became friends, and which of them have a room the player may
   * walk into: one whose door is not shut, with no block either way.
   */
  async function friendsOf(conn: Conn, tenantId: string, userId: string): Promise<{ friends: string[]; open: (id: string) => boolean }> {
    const pairs = await conn.friendship.findMany({
      where: { tenantId, status: 'accepted', OR: [{ requesterUserId: userId }, { addresseeUserId: userId }] },
      orderBy: [{ updatedAt: 'asc' }, { id: 'asc' }], // the order they became friends: the first to arrive takes the higher floor
      select: { requesterUserId: true, addresseeUserId: true },
    });
    const friends = [...new Set(pairs.map((r) => (r.requesterUserId === userId ? r.addresseeUserId : r.requesterUserId)))];
    const [blocks, homes] = await Promise.all([
      conn.block.findMany({ where: { OR: [{ blockerUserId: userId, blockedUserId: { in: friends } }, { blockedUserId: userId, blockerUserId: { in: friends } }] }, select: { blockerUserId: true, blockedUserId: true } }),
      conn.room.findMany({ where: { userId: { in: friends }, tenantId }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], select: { userId: true, entry: true } }),
    ]);
    const blocked = new Set(blocks.flatMap((b) => [b.blockerUserId, b.blockedUserId]));
    const entry = new Map<string, string>();
    for (const home of homes) if (!entry.has(home.userId)) entry.set(home.userId, home.entry); // the newest room is the one they live in
    return { friends, open: (id) => !blocked.has(id) && entry.has(id) && entry.get(id) !== 'nobody' };
  }

  /** Which of these players played on `day` and have not asked to stay out of other people's feeds: their windows are lit. */
  async function litAmong(ids: readonly string[], day: string): Promise<Set<string>> {
    const [played, quiet] = await Promise.all([
      db.streak.findMany({ where: { userId: { in: [...ids] }, lastDay: new Date(`${day}T00:00:00.000Z`) }, select: { userId: true } }),
      db.feedPref.findMany({ where: { userId: { in: [...ids] }, hidden: true }, select: { userId: true } }),
    ]);
    const lit = new Set(played.map((p) => p.userId));
    for (const q of quiet) lit.delete(q.userId);
    return lit;
  }

  /**
   * Every friend whose room the player may walk into, and whether they played on `day`. This is who
   * the feed may put on a room card. It is not the building: a building has `FLOORS` floors and keeps
   * them, and a friend past the last one still has a door. Nothing is written.
   */
  async function doors(input: { tenantId: string; userId: string; day: string }): Promise<{ userId: string; lit: boolean }[]> {
    const { friends, open } = await friendsOf(db, input.tenantId, input.userId);
    const ids = friends.filter(open);
    if (ids.length === 0) return [];
    const lit = await litAmong(ids, input.day);
    return ids.map((id) => ({ userId: id, lit: lit.has(id) }));
  }

  async function neighbors(input: { tenantId: string; userId: string; day: string; floors?: number }): Promise<{ userId: string; floor: number; lit: boolean }[]> {
    const { tenantId, userId } = input;
    const floors = input.floors ?? rules.FLOORS;
    const read = async (conn: Conn) => {
      const [{ friends, open }, held] = await Promise.all([
        friendsOf(conn, tenantId, userId),
        conn.roomFloor.findMany({ where: { userId }, orderBy: [{ floor: 'asc' }, { createdAt: 'asc' }, { friendUserId: 'asc' }], select: { friendUserId: true, floor: true } }),
      ]);
      const plan = rules.floorPlan(new Map(held.map((h) => [h.friendUserId, h.floor])), new Set(friends), friends.filter(open), floors);
      return { plan, open };
    };

    let { plan, open } = await read(db);
    if (plan.gone.length > 0 || plan.given.size > 0) {
      // Someone moved in or out. Taken in turn with the room's other writes, and read again inside the
      // turn, so two opens at once give a newcomer one floor. An unfriend or a block takes the same
      // turn before it ends the friendship (social.ts), so a floor is never given to a friend who
      // has just stopped being one.
      ({ plan, open } = await db.$transaction(async (tx) => {
        await lock(tx, userId);
        const now = await read(tx);
        if (now.plan.gone.length > 0) await tx.roomFloor.deleteMany({ where: { userId, friendUserId: { in: now.plan.gone } } });
        if (now.plan.given.size > 0) await tx.roomFloor.createMany({ data: [...now.plan.given].map(([friendUserId, floor]) => ({ userId, friendUserId, floor })) });
        return now;
      }));
    }
    const shown = [...plan.floors].filter(([id]) => open(id));
    if (shown.length === 0) return [];
    const lit = await litAmong(shown.map(([id]) => id), input.day);
    return shown.map(([id, floor]) => ({ userId: id, floor, lit: lit.has(id) })).sort((a, b) => a.floor - b.floor);
  }

  /** Leave a stamp: one per visitor and room, for good. False when they had already left one. */
  async function stamp(input: { roomId: string; visitorUserId: string; stamp: string; now: Date }): Promise<boolean> {
    return (await db.roomStamp.createMany({ data: [{ roomId: input.roomId, visitorUserId: input.visitorUserId, stamp: input.stamp, at: input.now }], skipDuplicates: true })).count === 1;
  }

  /** The stamps on a room, oldest first: the wall fills in the order people came. */
  const stamps = (roomId: string, limit: number): Promise<{ visitorUserId: string; stamp: string; at: Date }[]> =>
    db.roomStamp.findMany({ where: { roomId }, orderBy: [{ at: 'asc' }, { visitorUserId: 'asc' }], take: limit, select: { visitorUserId: true, stamp: true, at: true } });

  /** The stamps left on a room inside a window, newest first, and how many there were in all. `except` are visitors left out of both, as load-test accounts and accounts no longer active always are. */
  async function stampsSince(roomId: string, since: Date, until: Date, limit: number, except: readonly string[] = []): Promise<{ count: number; rows: { visitorUserId: string; stamp: string; at: Date }[] }> {
    const where = { roomId, at: { gt: since, lte: until }, visitor: { isSynthetic: false, status: 'active' }, ...(except.length > 0 ? { visitorUserId: { notIn: [...except] } } : {}) };
    const [count, rows] = await Promise.all([
      db.roomStamp.count({ where }),
      db.roomStamp.findMany({ where, orderBy: [{ at: 'desc' }, { visitorUserId: 'asc' }], take: limit, select: { visitorUserId: true, stamp: true, at: true } }),
    ]);
    return { count, rows };
  }

  /** The stamp one visitor left on a room, or null. Asked apart from the wall, which shows only so many. */
  const stampBy = async (roomId: string, visitorUserId: string): Promise<string | null> =>
    (await db.roomStamp.findUnique({ where: { roomId_visitorUserId: { roomId, visitorUserId } }, select: { stamp: true } }))?.stamp ?? null;

  /** The owner takes a visitor's stamp down. False when there was none. */
  async function removeStamp(roomId: string, visitorUserId: string): Promise<boolean> {
    return (await db.roomStamp.deleteMany({ where: { roomId, visitorUserId } })).count === 1;
  }

  /** The owner takes down the stamp left under a username, whoever that account is today. */
  async function removeStampOf(roomId: string, handle: string): Promise<boolean> {
    const key = handle.trim().replace(/^@/, '').toLowerCase();
    if (!key) return false;
    return (await db.roomStamp.deleteMany({ where: { roomId, visitor: { handleKey: key } } })).count === 1;
  }

  /** The name and place of drops, by id: where a dated item came from. */
  async function dropsNamed(ids: readonly string[]): Promise<Map<string, { name: string; place: string }>> {
    if (ids.length === 0) return new Map();
    const rows = await db.drop.findMany({ where: { id: { in: [...ids] } }, select: { id: true, name: true, place: true } });
    return new Map(rows.map((r) => [r.id, { name: r.name, place: r.place }]));
  }

  /**
   * The room of the week on a campus, chosen on the first ask of the week and the same for everyone
   * after: among every room that may be shown (`mayBeWeek`) with enough standing, and not last week's
   * room when there is another. The order is a hash of the week and the room, so no room is favored
   * and nothing about it can be bought. Null when no room qualifies; the next ask looks again.
   */
  async function weekPick(input: { tenantId: string; week: string; lastWeek: string; minPieces: number }): Promise<{ roomId: string; userId: string } | null> {
    const had = await db.roomWeek.findUnique({ where: { tenantId_week: { tenantId: input.tenantId, week: input.week } }, select: { roomId: true, userId: true } });
    if (had) return had;
    return db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`room-week:${input.tenantId}:${input.week}`}, 0))`;
      const again = await tx.roomWeek.findUnique({ where: { tenantId_week: { tenantId: input.tenantId, week: input.week } }, select: { roomId: true, userId: true } });
      if (again) return again;
      const rows = await tx.$queryRaw<{ id: string; user_id: string }[]>`
        SELECT r.id, r.user_id
        FROM rooms r
        JOIN "User" u ON u.id = r.user_id
        WHERE ${mayBeWeek(input.tenantId)}
          AND (SELECT count(*) FROM room_placements p WHERE p.room_id = r.id) >= ${input.minPieces}
        ORDER BY (r.id = (SELECT w.room_id FROM room_weeks w WHERE w.tenant_id = ${input.tenantId} AND w.week = ${input.lastWeek})) ASC, md5(${input.week} || r.id) ASC
        LIMIT 1`;
      const pick = rows[0];
      if (!pick) return null;
      await tx.roomWeek.create({ data: { tenantId: input.tenantId, week: input.week, roomId: pick.id, userId: pick.user_id } });
      return { roomId: pick.id, userId: pick.user_id };
    });
  }

  /**
   * This week's room as it may be shown now: the pick, while its room may still be one. An owner who
   * shuts the door to everyone, asks to stay out of the feed, says they are under 18 or is suspended
   * takes it out at once, and the week shows no room until they are back or Monday comes.
   */
  async function weekRoom(input: { tenantId: string; week: string; lastWeek: string; minPieces: number }): Promise<{ roomId: string; userId: string } | null> {
    const pick = await weekPick(input);
    if (!pick) return null;
    return (await weekly(input.tenantId, pick.roomId)) ? pick : null;
  }

  /** Whether a room may be the room of the week on its campus, as things stand: how full it is is not asked. */
  async function weekly(tenantId: string, roomId: string): Promise<boolean> {
    const rows = await db.$queryRaw<{ id: string }[]>`SELECT r.id FROM rooms r JOIN "User" u ON u.id = r.user_id WHERE r.id = ${roomId} AND ${mayBeWeek(tenantId)}`;
    return rows.length === 1;
  }

  /** Keep a room as it stands, once per player and term. False when that term was already kept. */
  async function keep(input: { roomId: string; userId: string; term: string; day: string; picture: unknown; stamps: ReadonlyArray<{ userId: string; stamp: string; day: string; at: Date }> }): Promise<boolean> {
    return db.$transaction(async (tx) => {
      const res = await tx.roomSnapshot.createMany({ data: [{ roomId: input.roomId, userId: input.userId, term: input.term, day: input.day, picture: input.picture as object }], skipDuplicates: true });
      if (res.count !== 1) return false;
      const made = await tx.roomSnapshot.findUniqueOrThrow({ where: { userId_term: { userId: input.userId, term: input.term } }, select: { id: true } });
      // The wall is kept as rows, each tied to its visitor's account, so it goes when they do.
      await tx.roomSnapshotStamp.createMany({ data: input.stamps.map((s) => ({ snapshotId: made.id, visitorUserId: s.userId, stamp: s.stamp, day: s.day, at: s.at })), skipDuplicates: true });
      return true;
    });
  }

  /**
   * Everything a kept picture is drawn from, read as of one moment: the room row, the loans, the
   * pieces, the wall and the laid floor and paper. One snapshot, so a loan or a move made while the
   * picture is taken is either all in it or not in it at all.
   */
  async function still(roomId: string, stampLimit: number): Promise<{ room: RoomRow; loans: RoomLoanRow[]; standing: RoomStanding[]; stamps: { visitorUserId: string; stamp: string; at: Date }[]; laid: Map<string, { kind: string; art: unknown }> } | null> {
    return db.$transaction(
      async (tx) => {
        const room = await tx.room.findUnique({ where: { id: roomId }, select: ROOM });
        if (!room) return null;
        const ids = [room.floorItemId, room.wallpaperItemId].flatMap((id) => (id ? [id] : []));
        const loans = await tx.roomLoan.findMany({ where: { userId: room.userId }, orderBy: { takenAt: 'asc' }, select: LOAN });
        const standing = await standingIn(tx, roomId);
        const stamps = await tx.roomStamp.findMany({ where: { roomId }, orderBy: [{ at: 'asc' }, { visitorUserId: 'asc' }], take: stampLimit, select: { visitorUserId: true, stamp: true, at: true } });
        const rows = ids.length === 0 ? [] : await tx.inventoryItem.findMany({ where: { userId: room.userId, itemId: { in: ids }, item: { status: { not: 'removed' } } }, select: { item: { select: { id: true, kind: true, art: true } } } });
        return { room, loans, standing, stamps, laid: new Map(rows.map((r) => [r.item.id, { kind: r.item.kind, art: r.item.art }])) };
      },
      { isolationLevel: 'RepeatableRead' },
    );
  }

  /** Whether a player's room has been kept for a term. */
  const isKept = async (userId: string, term: string): Promise<boolean> => (await db.roomSnapshot.count({ where: { userId, term } })) > 0;

  /** The terms a player's room was kept for, newest first. */
  const kept = (userId: string): Promise<{ term: string; day: string }[]> =>
    db.roomSnapshot.findMany({ where: { userId }, orderBy: [{ day: 'desc' }, { id: 'desc' }], select: { term: true, day: true } });

  async function keptRoom(userId: string, term: string): Promise<{ term: string; day: string; picture: unknown; stamps: { userId: string; stamp: string; day: string }[] } | null> {
    const row = await db.roomSnapshot.findUnique({
      where: { userId_term: { userId, term } },
      select: { term: true, day: true, picture: true, stamps: { orderBy: [{ at: 'asc' }, { visitorUserId: 'asc' }], select: { visitorUserId: true, stamp: true, day: true } } },
    });
    return row ? { term: row.term, day: row.day, picture: row.picture, stamps: row.stamps.map((s) => ({ userId: s.visitorUserId, stamp: s.stamp, day: s.day })) } : null;
  }

  /** Which of these items are still shown: one staff removed since is not drawn, in a kept room either. */
  async function shown(itemIds: readonly string[]): Promise<Set<string>> {
    if (itemIds.length === 0) return new Set();
    const rows = await db.item.findMany({ where: { id: { in: [...itemIds] }, status: { not: 'removed' } }, select: { id: true } });
    return new Set(rows.map((r) => r.id));
  }

  /** Rooms of a term with nothing kept for it yet, oldest first: what the timed pass still has to keep. */
  const unkept = (term: string, limit: number): Promise<RoomRow[]> =>
    db.room.findMany({ where: { term, snapshots: { none: { term } } }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], take: limit, select: ROOM });

  return { current, open, standing, holdings, laid, place, putAway, clear, lay, setEntry, loans, takeLoan, visit, visitors, neighbors, doors, stamp, stamps, stampsSince, stampBy, removeStamp, removeStampOf, dropsNamed, weekRoom, weekly, keep, kept, keptRoom, unkept, still, isKept, shown };
}

export type RoomsRepository = ReturnType<typeof rooms>;
