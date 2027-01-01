// apps/api — the room (docs/ROOM.md): a dorm room a player furnishes with what they own, that friends
// can visit and stamp.
//
// The server decides everything: who may come in (the owner's setting, friendship and blocks), that a
// piece is the player's and its spot is free, and what a loan costs. A room is reached by its owner's
// username and nothing else, and there is no list of who is where. The building a room is drawn in looks
// like the hall its owner said they live in, when they said so and the viewer may know (ROOM §2b,
// ADR-0037); which floor a friend has in it is made up, and is the viewer's own: their friends, a floor each.
import type { FastifyPluginAsync } from 'fastify';
import { art, hall as halls, platform as contracts, room as rules } from '@quad/core';
import { campusPartEnabled, householdEnabled } from '@quad/config/games';
import { hallOf, hallsOf } from '@quad/config/halls';
import { layoutOf, type RoomHolding, type RoomRow, type RoomStanding, type ShopItemRow } from '@quad/db';
import { DROPS } from './catalog.js';
import { ROOM_CATALOG, STARTER } from './catalog-room.js';
import type { Platform } from './platform.js';
import { body, fail, isStaff, noStore, packed, param, requireAccount, toCard } from './http.js';
import { campusPlace, campusZone } from './streaks.js';

/** The counter the room adds to (docs/ANALYTICS.md §13.1): per campus day. What happened, never who. */
export const ROOM_METRIC = 'room';

/** The most stamps and visitors a room sends. A wall holds this many; the list shows the newest. */
const STAMPS_SHOWN = 120;
/** A room set up within this many days of joining counts toward the hit bar (LAUNCH: "in their first week"). */
const SETUP_DAYS = 7;
const VISITORS_SHOWN = 50;
/** The pieces standing, as the page gets them: where each is, which way it faces, and the tiles it takes facing that way. */
const asStanding = (rows: readonly RoomStanding[]): rules.Standing[] =>
  rows.map((r) => ({ itemId: r.id, surface: r.surface as rules.Surface, x: r.x, y: r.y, turn: r.turn, ...rules.footprint(r.art as art.ItemArt, r.turn) }));

/**
 * A piece as it goes to whoever cannot turn it (a visitor, a kept picture): the one side it shows.
 * A bed drawn from four sides is four drawings; only its owner's own room needs the other three.
 */
const still = (h: RoomHolding, turn: rules.Turn): rules.RoomItem => ({
  id: h.id,
  kind: h.kind as art.ItemKind,
  name: h.name,
  rarity: h.rarity,
  art: art.oneSide(h.art as art.ItemArt, turn),
  ...rules.footprint(h.art as art.ItemArt),
});

/** What a room is painted with, on the shelf beside what stands, hangs or is pinned in it. */
const PAINT: readonly string[] = ['floor', 'wallpaper'];

/**
 * The room's part of the shelf for one player: what a room can hold, that is for sale now and that they
 * do not have. Every side of a piece is sent, because it is tried in the room before it is bought. What
 * leaves the shelf (a seasonal piece, a limited one) comes first, then the cheapest.
 */
export function forSale(rows: readonly ShopItemRow[]): rules.ForSale[] {
  const leaves = (r: ShopItemRow): number => (r.availableUntil || r.maxSupply !== null ? 0 : 1);
  return rows
    .filter((r) => !r.owned && r.price !== null && (r.maxSupply === null || r.sold < r.maxSupply) && !DROPS.includes(r.id) && (PAINT.includes(r.kind) || rules.surfacesFor(r.kind as art.ItemKind).length > 0))
    .sort((a, b) => leaves(a) - leaves(b) || (a.price ?? 0) - (b.price ?? 0) || (a.id < b.id ? -1 : 1))
    .map((r) => ({
      id: r.id,
      kind: r.kind as art.ItemKind,
      name: r.name,
      rarity: r.rarity,
      art: r.art as art.ItemArt,
      ...rules.footprint(r.art as art.ItemArt),
      price: r.price ?? 0,
      ...(r.maxSupply !== null ? { left: r.maxSupply - r.sold } : {}),
      ...(r.availableUntil ? { until: r.availableUntil.toISOString() } : {}),
    }));
}

/** How an inventory row came to its owner, in the room's words. */

export function howOf(source: string, refId: string | null): rules.How {
  if (refId === 'room:starter') return 'starter';
  if (refId?.startsWith('drop:')) return 'drop';
  if (refId?.startsWith('party:')) return 'party';
  if (source === 'reward' || source === 'grant' || source === 'creator') return source;
  return 'purchase';
}

const KEEP_PER_PASS = 50;

/**
 * Keeping a room at the end of its term (ROOM §9c). `keepIfDue` is asked whenever the owner opens the
 * room, and the timed pass asks it for every room nobody opened, so a room is kept on its keep day or,
 * for a player who was away, by the pass that follows. Kept once: the second ask changes nothing.
 */
function keeper(platform: Platform) {
  const { repo } = platform;

  /** The room as it stands, read as of one moment (`rooms.still`), so the picture never mixes two. */
  async function picture(roomId: string): Promise<{ picture: rules.KeptRoom; stamps: (rules.KeptStamp & { at: Date })[] } | null> {
    const now = await repo.rooms.still(roomId, STAMPS_SHOWN);
    if (!now) return null;
    const { room, loans, standing, stamps: stampRows, laid } = now;
    const zone = campusZone(room.tenantId);
    const pattern = (id: string | null, kind: string): art.PatternArt | null => {
      const row = id ? laid.get(id) : undefined;
      const drawn = row?.kind === kind ? (row.art as art.ItemArt) : null;
      return drawn?.type === 'pattern' ? drawn : null;
    };
    const kept: rules.KeptRoom = {
      layout: layoutOf(loans),
      floor: pattern(room.floorItemId, 'floor'),
      wallpaper: pattern(room.wallpaperItemId, 'wallpaper'),
      standing: asStanding(standing),
      // A picture is not decorated: each piece is kept as the one side it shows.
      items: standing.map((h) => still(h, h.turn)),
    };
    return {
      picture: kept,
      stamps: stampRows.flatMap((s) => (rules.isStamp(s.stamp) ? [{ stamp: s.stamp, day: contracts.localDay(s.at, zone), userId: s.visitorUserId, at: s.at }] : [])),
    };
  }

  /** Keep the room if its term's keep day has come on its campus and it has not been kept. True when this call kept it. */
  async function keepIfDue(room: RoomRow, already?: ReadonlySet<string>): Promise<boolean> {
    const term = contracts.termByLabel(room.term);
    if (!term || already?.has(term.label)) return false;
    const day = contracts.localDay(platform.now(), campusZone(room.tenantId));
    if (day < rules.keepDay(term.label, contracts.addDays(term.endDay, -1))) return false;
    // Asked on every open: a room already kept is one small count, not a picture drawn again.
    if (await repo.rooms.isKept(room.userId, term.label)) return false;
    const drawn = await picture(room.id);
    return drawn ? repo.rooms.keep({ roomId: room.id, userId: room.userId, term: term.label, day, picture: drawn.picture, stamps: drawn.stamps }) : false;
  }

  return { keepIfDue, picture };
}

/** The timed pass: keep the rooms of every term whose keep day has passed and whose owner has not been by. */
export async function sweepRooms(platform: Platform): Promise<void> {
  const { keepIfDue } = keeper(platform);
  const now = platform.now();
  // The term today is in, and the one before it: a room is still its old term's until moving day.
  const today = now.toISOString().slice(0, 10);
  const terms = new Set([contracts.termOf(today).label, contracts.termOf(contracts.addDays(contracts.termOf(today).startDay, -1)).label]);
  for (const label of terms) {
    for (const room of await platform.repo.rooms.unkept(label, KEEP_PER_PASS)) {
      try {
        await keepIfDue(room);
      } catch (err) {
        platform.warn('a room was not kept', err);
      }
    }
  }
}

async function countRoom(platform: Platform, account: { userId: string; tenantId: string }, key: string): Promise<void> {
  try {
    if (await platform.repo.accounts.isSynthetic(account.userId)) return;
    await platform.repo.growth.count(contracts.localDay(platform.now(), campusZone(account.tenantId)), account.tenantId, ROOM_METRIC, key);
  } catch (err) {
    platform.warn('a room counter failed', err);
  }
}

/** The player's own room, made with the starter set the first time anything needs it. */
export async function openRoom(platform: Platform, account: { userId: string; tenantId: string }): Promise<RoomRow> {
  const term = contracts.termOf(contracts.localDay(platform.now(), campusZone(account.tenantId))).label;
  const { room, created } = await platform.repo.rooms.open({ userId: account.userId, tenantId: account.tenantId, term, starter: STARTER });
  if (created) await countRoom(platform, account, 'opened');
  return room;
}

export function makeRoomRoutes(platform: Platform): FastifyPluginAsync {
  const { repo } = platform;
  const read = { preHandler: platform.limit('room', 120, 60) };
  const move = { preHandler: platform.limit('room-move', 120, 60) };
  const act = { preHandler: platform.limit('room-act', 20, 60) };
  const stamps = { preHandler: platform.limit('room-stamp', 20, 60) };
  const { keepIfDue, picture } = keeper(platform);

  const today = (tenantId: string, at: Date): string => contracts.localDay(at, campusZone(tenantId));

  const count = (account: { userId: string; tenantId: string }, key: string): Promise<void> => countRoom(platform, account, key);

  /**
   * The hit bar's "room setup": a third piece stood within seven days of joining. Written on the
   * campus day the player joined, which is the day the bar's cohort is read by, and once per player:
   * `place` says a room is set up once, and a later term's room is long past the seven days.
   */
  async function countSetup(account: { userId: string; tenantId: string }): Promise<void> {
    try {
      if (await repo.accounts.isSynthetic(account.userId)) return;
      const row = await repo.accounts.get(account.userId);
      if (!row) return;
      const joined = today(account.tenantId, row.joinedAt);
      if (today(account.tenantId, platform.now()) > contracts.addDays(joined, SETUP_DAYS - 1)) return;
      await repo.growth.count(joined, account.tenantId, ROOM_METRIC, 'setup');
    } catch (err) {
      platform.warn('a room counter failed', err);
    }
  }

  /** The pieces as the page gets them. Only the owner is told when and how each was got (ROOM §3): a drop's day and place say where they were. */
  async function items(tenantId: string, held: readonly RoomHolding[], withHistory: boolean, facing: ReadonlyMap<string, rules.Turn> = new Map()): Promise<rules.RoomItem[]> {
    if (!withHistory) {
      // A visitor turns nothing: each piece comes as the one side it shows.
      return held.map((h) => still(h, facing.get(h.id) ?? 0));
    }
    const zone = campusZone(tenantId);
    const dropIds = held.flatMap((h) => (h.refId?.startsWith('drop:') ? [h.refId.slice(5)] : []));
    const drops = await repo.rooms.dropsNamed(dropIds);
    return held.map((h) => {
      const how = howOf(h.source, h.refId);
      const party = how === 'party' ? rules.PARTIES.find((p) => `party:${p.id}` === h.refId) : undefined;
      const from = how === 'drop' ? drops.get((h.refId ?? '').slice(5)) : party ? { name: party.name, place: '' } : undefined;
      return {
        id: h.id, kind: h.kind as art.ItemKind, name: h.name, rarity: h.rarity, art: h.art as art.ItemArt,
        ...rules.footprint(h.art as art.ItemArt), got: contracts.localDay(h.acquiredAt, zone), how, ...(from ? { from } : {}),
      };
    });
  }

  /** The sky over a campus: its real sun and moon, and the weather last reported there. */
  function skyOver(tenantId: string, now: Date): rules.Sky {
    const place = campusPlace(tenantId);
    return rules.skyAt(now, campusZone(tenantId), place, platform.weather.at(place.station, now));
  }

  /**
   * The hall a room's building is drawn as (ROOM §2b). A friend is shown the owner's, once the owner has
   * said they are 18 or over; anyone else sees their own, and learns nothing about the owner.
   */
  function hallFor(tenantId: string, owner: { hall: string | null; age: contracts.AgeAnswer | null } | null, viewer: { hall: string | null } | null, relation: 'self' | 'friend' | 'other'): halls.Hall | null {
    const known = relation === 'friend' && owner?.age === 'adult' ? hallOf(tenantId, owner.hall) : null;
    return known ?? hallOf(tenantId, viewer?.hall ?? null);
  }

  /** The room as `viewer` sees it. The owner also gets their side of it. */
  async function view(room: RoomRow, viewer: { userId: string; tenantId: string }, party?: NonNullable<rules.RoomView['own']>['party'], lookOnly = false): Promise<rules.RoomView | null> {
    const mine = room.userId === viewer.userId;
    // The building is the viewer's own in either case: their friends, each on a floor (ROOM §2a).
    // Staff looking into a room they were not let into see it with no building round it.
    const inBuilding = !lookOnly && room.tenantId === viewer.tenantId;
    const now = platform.now();
    const zone = campusZone(room.tenantId);
    const [loans, standing, stampRows, hidden] = await Promise.all([
      repo.rooms.loans(room.userId), repo.rooms.standing(room.id), repo.rooms.stamps(room.id, STAMPS_SHOWN), repo.social.blockedWith(viewer.userId),
    ]);
    const visitorRows = mine ? await repo.rooms.visitors(room.id, VISITORS_SHOWN) : [];
    const keptRows = mine ? await repo.rooms.kept(room.userId) : [];
    const [week, weekly] = mine ? await Promise.all([weekRoom(room.tenantId), repo.rooms.weekly(room.tenantId, room.id)]) : [null, false];
    const weekShown = week && (week.userId === room.userId || !hidden.has(week.userId)) ? week : null;
    const neighborRows = inBuilding ? await repo.rooms.neighbors({ tenantId: viewer.tenantId, userId: viewer.userId, day: contracts.localDay(now, zone) }) : [];
    // A room with no floor in the viewer's building (not a friend's, or the building is full) is drawn on its own.
    const floor = mine ? undefined : neighborRows.find((n) => n.userId === room.userId)?.floor;
    const requests = mine ? await repo.social.waiting(viewer.tenantId, viewer.userId) : 0;
    const home = floor === undefined ? null : await repo.rooms.current(viewer.userId);
    const held = mine ? await repo.rooms.holdings(room.userId) : standing;
    const laid = await repo.rooms.laid(room.userId, [room.floorItemId, room.wallpaperItemId].flatMap((id) => (id ? [id] : [])));
    const cards = await repo.accounts.cards([room.userId, viewer.userId, ...stampRows.map((s) => s.visitorUserId), ...visitorRows.map((v) => v.visitorUserId), ...neighborRows.map((n) => n.userId), ...(weekShown ? [weekShown.userId] : [])]);
    const owner = cards.get(room.userId);
    if (!owner) return null;
    const pattern = (id: string | null, kind: string): art.PatternArt | null => {
      const row = id ? laid.get(id) : undefined;
      const drawn = row?.kind === kind ? (row.art as art.ItemArt) : null; // stored art was validated on the way in
      return drawn?.type === 'pattern' ? drawn : null;
    };
    const neighbors = neighborRows.flatMap((n) => {
      const card = cards.get(n.userId);
      return card ? [{ card: toCard(card), floor: n.floor + rules.HALLWAY, lit: n.lit }] : [];
    });
    const me = cards.get(viewer.userId);
    const layout = layoutOf(loans);
    const open = loans.find((l) => l.paidAt === null);
    const next = open ? null : rules.nextExpansion(layout);
    const term = contracts.termByLabel(room.term)?.name ?? room.term;
    // A stamp from someone the viewer has a block with is not shown to them, in either direction.
    const shownStamps = stampRows.flatMap((s) => {
      const card = cards.get(s.visitorUserId);
      return card && !hidden.has(s.visitorUserId) ? [{ stamp: s.stamp as rules.StampId, day: contracts.localDay(s.at, zone), by: toCard(card) }] : [];
    });
    const myStamp = mine ? null : await repo.rooms.stampBy(room.id, viewer.userId);
    // The owner's Instagram, when they gave one and said they are 18 or over (PROFILES "Details").
    const details = await repo.accounts.get(room.userId);
    // The building is drawn as a hall only from inside it: not for staff looking into a room they were not let into.
    const relation = mine ? 'self' : (await repo.social.relations(room.tenantId, viewer.userId, [room.userId])).get(room.userId) === 'friend' ? 'friend' : 'other';
    const hall = inBuilding ? hallFor(room.tenantId, details, mine ? details : await repo.accounts.get(viewer.userId), relation) : null;
    // Shown to whoever may see the owner's full profile (PROFILES §4), which is not the same as who may come in.
    const seesProfile =
      mine ||
      details?.profileVisibility === 'public' ||
      (details?.profileVisibility === 'friends' && relation === 'friend');
    const instagram = details?.instagram && contracts.mayShowInstagram(details.age) && seesProfile ? details.instagram : null;
    return {
      owner: toCard(owner),
      ...(instagram ? { instagram } : {}),
      mine,
      term,
      layout,
      sky: skyOver(room.tenantId, now),
      ...(hall ? { hall } : {}),
      floor: pattern(room.floorItemId, 'floor'),
      wallpaper: pattern(room.wallpaperItemId, 'wallpaper'),
      standing: asStanding(standing),
      items: await items(room.tenantId, held, mine, new Map(standing.map((s) => [s.id, s.turn]))),
      stamps: shownStamps,
      // A staff look into a room they were not let into carries no `myStamp`: they cannot stamp, so they are not asked to.
      ...(mine || lookOnly ? {} : { myStamp: rules.isStamp(myStamp) ? myStamp : null }),
      ...(floor !== undefined && me ? { building: { floor: floor + rules.HALLWAY, me: toCard(me), home: home ? ((await picture(home.id))?.picture ?? null) : null, neighbors } } : {}),
      ...(mine
        ? {
            own: {
              hall: details?.hall ?? null,
              hallSeenBy: details?.age === 'adult' ? 'friends' : 'me',
              entry: (rules.ENTRIES as readonly string[]).includes(room.entry) ? (room.entry as rules.Entry) : rules.DEFAULT_ENTRY,
              floorId: pattern(room.floorItemId, 'floor') ? room.floorItemId : null,
              wallpaperId: pattern(room.wallpaperItemId, 'wallpaper') ? room.wallpaperItemId : null,
              loan: open ? { expansion: open.expansion as rules.Expansion, amount: open.amount, paid: open.paid } : null,
              next: next ? { expansion: next, amount: platform.rewards.room[next] } : null,
              visitors: visitorRows.flatMap((v) => {
                const card = cards.get(v.visitorUserId);
                return card && !hidden.has(v.visitorUserId) ? [{ card: toCard(card), day: contracts.localDay(v.lastAt, zone) }] : [];
              }),
              neighbors,
              weekly,
              ...(weekShown && cards.get(weekShown.userId) ? { week: { card: toCard(cards.get(weekShown.userId)!), mine: weekShown.userId === room.userId } } : {}),
              kept: keptRows.map((k) => ({ term: k.term, name: contracts.termByLabel(k.term)?.name ?? k.term, day: k.day })),
              doors: { whatsOn: campusPartEnabled('clubs') || campusPartEnabled('halls'), home: householdEnabled(), requests },
              ...(party ? { party } : {}),
            },
          }
        : {}),
    };
  }

  /** This week's room of the week on a campus, or null when none may be shown (ROOM §9b). */
  async function weekRoom(tenantId: string): Promise<{ roomId: string; userId: string } | null> {
    const week = rules.weekOf(today(tenantId, platform.now()));
    return repo.rooms.weekRoom({ tenantId, week, lastWeek: contracts.addDays(week, -7), minPieces: rules.WEEK_MIN_PIECES });
  }

  /** The caller's own room, opened on first use with the starter set. Null for an account with no username yet. */
  async function mine(account: { userId: string; tenantId: string }): Promise<RoomRow | null> {
    if (!(await repo.accounts.cards([account.userId])).get(account.userId)) return null;
    return openRoom(platform, account);
  }

  /**
   * The party on today, with its favor handed over if this player has not had it (ROOM §9a). The grant
   * is keyed by player and item, so opening the room twice, or on two days of the party, gives one.
   */
  async function partyFor(account: { userId: string; tenantId: string }): Promise<NonNullable<rules.RoomView['own']>['party']> {
    const party = rules.partyOn(today(account.tenantId, platform.now()));
    const favor = party ? ROOM_CATALOG.find((i) => i.id === party.favor) : undefined;
    if (!party || !favor) return undefined;
    let given = false;
    try {
      given = await repo.economy.grant(account.userId, favor.id, 'grant', `party:${party.id}`);
    } catch (err) {
      platform.warn('a party favor was not given', err); // the catalog has not reached the database yet; the next open gives it
      return undefined;
    }
    return { name: party.name, until: party.until, favor: { id: favor.id, name: favor.name, given } };
  }

  /**
   * The owner opening their own room, by either address: the room is made on first use, kept if its
   * day has come, and a party's favor handed over, then shown.
   */
  async function openMine(account: { userId: string; tenantId: string }): Promise<rules.RoomView | null> {
    const room = await mine(account);
    if (!room) return null;
    await keepIfDue(room).catch((err: unknown) => platform.warn('a room was not kept', err));
    return view(room, account, await partyFor(account));
  }

  const noRoom = 'Pick a username first.';

  return async (app) => {
    app.addHook('onSend', packed);

    app.get('/api/v1/room', read, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      const shown = await openMine(account);
      if (!shown) return fail(reply, request, 404, 'NOT_FOUND', noRoom);
      noStore(reply);
      return reply.send(shown satisfies rules.RoomResponse);
    });

    // Someone's room, by their username. Who may come in is decided here and nowhere else.
    app.get('/api/v1/rooms/:handle', read, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      const found = await repo.accounts.findByHandle(account.tenantId, param(request, 'handle'));
      const self = found?.userId === account.userId;
      if (!found || (!self && (await repo.social.blockedEither(account.userId, found.userId)))) return fail(reply, request, 404, 'NOT_FOUND', 'No player with that username.');
      noStore(reply);
      if (self) {
        const shown = await openMine(account);
        return shown ? reply.send(shown satisfies rules.RoomResponse) : fail(reply, request, 404, 'NOT_FOUND', noRoom);
      }
      const card = (await repo.accounts.cards([found.userId])).get(found.userId);
      if (!card) return fail(reply, request, 404, 'NOT_FOUND', 'No player with that username.');
      const room = await repo.rooms.current(found.userId);
      if (!room) return reply.send({ closed: 'empty', owner: toCard(card) } satisfies rules.RoomResponse);
      const friend = (await repo.social.relations(account.tenantId, account.userId, [found.userId])).get(found.userId) === 'friend';
      const entry = (rules.ENTRIES as readonly string[]).includes(room.entry) ? (room.entry as rules.Entry) : rules.DEFAULT_ENTRY;
      // The room of the week is open to its campus for the week, a friends-only door included (ROOM §9b).
      const invited = rules.mayEnter(entry, friend ? 'friend' : 'other') || (await weekRoom(account.tenantId))?.roomId === room.id;
      // Staff can look at any room of their campus (moderation); that look is not a visit.
      if (!invited && !isStaff(account)) return reply.send({ closed: entry, owner: toCard(card) } satisfies rules.RoomResponse);
      if (invited) {
        const now = platform.now();
        const before = await repo.rooms.visit({ roomId: room.id, visitorUserId: account.userId, now });
        if (!before || today(account.tenantId, before) !== today(account.tenantId, now)) await count(account, 'visited');
      }
      const shown = await view(room, account, undefined, !invited);
      return shown ? reply.send(shown satisfies rules.RoomResponse) : fail(reply, request, 404, 'NOT_FOUND', 'No player with that username.');
    });

    // A room as a picture, for the top of a profile (PROFILES §5). Only for someone who may come in, and looking
    // at a picture is not a visit: nobody is told, and nothing is counted.
    app.get('/api/v1/rooms/:handle/picture', read, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      const missing = (): ReturnType<typeof fail> => fail(reply, request, 404, 'NOT_FOUND', 'No picture of that room.');
      const found = await repo.accounts.findByHandle(account.tenantId, param(request, 'handle'));
      const self = found?.userId === account.userId;
      if (!found || (!self && (await repo.social.blockedEither(account.userId, found.userId)))) return missing();
      const room = await repo.rooms.current(found.userId);
      if (!room) return missing();
      const friend = !self && (await repo.social.relations(account.tenantId, account.userId, [found.userId])).get(found.userId) === 'friend';
      const entry = (rules.ENTRIES as readonly string[]).includes(room.entry) ? (room.entry as rules.Entry) : rules.DEFAULT_ENTRY;
      if (!self && !rules.mayEnter(entry, friend ? 'friend' : 'other') && (await weekRoom(account.tenantId))?.roomId !== room.id) return missing();
      const [shot, owner, viewer] = await Promise.all([picture(room.id), repo.accounts.get(found.userId), repo.accounts.get(account.userId)]);
      if (!shot) return missing();
      const hall = hallFor(room.tenantId, owner, self ? owner : viewer, self ? 'self' : friend ? 'friend' : 'other');
      noStore(reply);
      return reply.send({ room: shot.picture, sky: skyOver(room.tenantId, platform.now()), ...(hall ? { hall } : {}) } satisfies rules.RoomShot);
    });

    // Stand a piece at a spot, or move it. `{ auto: true }` takes the first free spot.
    app.put('/api/v1/room/placements/:itemId', move, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      const room = await mine(account);
      if (!room) return fail(reply, request, 404, 'NOT_FOUND', noRoom);
      const input = body(request);
      const { surface, x, y, turn } = input;
      const auto = input['auto'] === true;
      const there = typeof surface === 'string' && (rules.SURFACES as readonly string[]).includes(surface) ? (surface as rules.Surface) : null;
      if (!auto && (!there || typeof x !== 'number' || typeof y !== 'number' || !rules.onGrid(there, x) || !rules.onGrid(there, y) || (turn !== undefined && !rules.isTurn(turn)))) {
        return fail(reply, request, 422, 'VALIDATION_ERROR', `A spot is a surface (${rules.SURFACES.join(', ')}), x and y in tiles (quarters of one on the floor and the loft) and, for furniture, a turn from 0 to 3.`);
      }
      const spot = auto || !there ? 'auto' : { surface: there, x: x as number, y: y as number, ...(rules.isTurn(turn) ? { turn } : {}) };
      const done = await repo.rooms.place({ roomId: room.id, userId: account.userId, itemId: param(request, 'itemId'), spot });
      switch (done.kind) {
        case 'ok':
          if (!done.moved) await count(account, 'placed');
          if (done.setUp) await countSetup(account);
          return reply.send({ itemId: param(request, 'itemId'), ...done.spot });
        case 'not_owned':
          return fail(reply, request, 404, 'NOT_FOUND', "That isn't in your locker.");
        case 'listed':
          return fail(reply, request, 409, 'CONFLICT', 'That one is listed on the market. Take it down first.');
        case 'kind':
          return fail(reply, request, 422, 'VALIDATION_ERROR', "That doesn't go there.");
        case 'locked':
          return fail(reply, request, 409, 'CONFLICT', 'Your room has no loft yet.');
        case 'full':
          return fail(reply, request, 409, 'CONFLICT', 'No room left for that. Put something away first.');
        case 'bounds':
          return fail(reply, request, 422, 'VALIDATION_ERROR', "That doesn't fit there.");
        default:
          return fail(reply, request, 409, 'CONFLICT', 'Something is already there.');
      }
    });

    app.delete('/api/v1/room/placements/:itemId', move, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      const room = await mine(account);
      if (!room) return fail(reply, request, 404, 'NOT_FOUND', noRoom);
      await repo.rooms.putAway(room.id, param(request, 'itemId'));
      return reply.status(204).send();
    });

    // Empty the room. Everything goes back to the locker; nothing is lost. The page asks first.
    app.post('/api/v1/room/clear', act, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      const room = await mine(account);
      if (!room) return fail(reply, request, 404, 'NOT_FOUND', noRoom);
      return reply.send({ cleared: await repo.rooms.clear(room.id) });
    });

    // Lay a floor or hang a wallpaper you own; `itemId: null` goes back to the bare one.
    app.put('/api/v1/room/:kind(floor|wallpaper)', move, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      const room = await mine(account);
      if (!room) return fail(reply, request, 404, 'NOT_FOUND', noRoom);
      const itemId = body(request)['itemId'];
      if (itemId !== null && typeof itemId !== 'string') return fail(reply, request, 422, 'VALIDATION_ERROR', 'itemId is an item you own, or null.');
      const kind = param(request, 'kind') as 'floor' | 'wallpaper';
      if ((await repo.rooms.lay({ roomId: room.id, userId: account.userId, kind, itemId })) !== 'ok') return fail(reply, request, 404, 'NOT_FOUND', "That isn't in your locker.");
      return reply.send({ kind, itemId });
    });

    app.put('/api/v1/room/entry', act, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      const room = await mine(account);
      if (!room) return fail(reply, request, 404, 'NOT_FOUND', noRoom);
      const entry = body(request)['entry'];
      if (typeof entry !== 'string' || !(rules.ENTRIES as readonly string[]).includes(entry)) return fail(reply, request, 422, 'VALIDATION_ERROR', `entry is one of: ${rules.ENTRIES.join(', ')}.`);
      await repo.rooms.setEntry(room.id, entry);
      return reply.send({ entry });
    });

    // Every hall of the campus, for the page where a player picks theirs: each by itself, without its block,
    // which only the room it is round needs. It is the same for everyone.
    app.get('/api/v1/room/halls', read, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      noStore(reply);
      return reply.send({ halls: hallsOf(account.tenantId).map((h) => ({ ...h, look: halls.alone(h.look) })) } satisfies rules.HallsResponse);
    });

    // Where you live: a hall of your campus, or `none` to keep the made-up building. The hall and
    // nothing closer is stored, and it is the owner's to change or take back at any time.
    app.put('/api/v1/room/hall', act, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      if (!(await mine(account))) return fail(reply, request, 404, 'NOT_FOUND', noRoom);
      const hall = body(request)['hall'];
      if (typeof hall !== 'string' || (hall !== halls.NO_HALL && !hallOf(account.tenantId, hall))) return fail(reply, request, 422, 'VALIDATION_ERROR', 'Pick a hall from the list.');
      await repo.accounts.saveHall(account.userId, hall);
      noStore(reply);
      return reply.send({ hall });
    });

      // What the shop has for a room and this player has not got, to be tried in the room. Buying is the
    // shop's own route (economy.ts), at the shop's own price.
    app.get('/api/v1/room/shop', read, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      const items = forSale(await repo.economy.listShop(account.tenantId, account.userId, platform.now()));
      noStore(reply);
      return reply.send({ items } satisfies rules.RoomShopResponse);
    });

    // The owner's room as it was kept at the end of a term: a picture, with nothing in it to move.
    app.get('/api/v1/room/kept/:term', read, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      const term = contracts.termByLabel(param(request, 'term'));
      const row = term ? await repo.rooms.keptRoom(account.userId, term.label) : null;
      const kept = row?.picture as rules.KeptRoom | undefined;
      const hidden = await repo.social.blockedWith(account.userId);
      const wall = row?.stamps ?? [];
      const cards = await repo.accounts.cards([account.userId, ...wall.map((s) => s.userId)]);
      // A drawing staff removed since it was kept is not shown here either.
      const live = await repo.rooms.shown((kept?.items ?? []).map((i) => i.id));
      const owner = cards.get(account.userId);
      const hall = hallOf(account.tenantId, (await repo.accounts.get(account.userId))?.hall ?? null);
      if (!term || !row || !kept || !owner) return fail(reply, request, 404, 'NOT_FOUND', 'No room was kept for that term.');
      noStore(reply);
      return reply.send({
        owner: toCard(owner),
        mine: false,
        keptOn: row.day,
        term: term.name,
        layout: kept.layout,
        // The light of the last evening of classes, whatever the hour it is looked at.
        sky: { season: rules.skyAt(contracts.dayStarts(row.day, campusZone(account.tenantId)), campusZone(account.tenantId), campusPlace(account.tenantId)).season, light: 'dusk', sun: 0.97 },
        ...(hall ? { hall } : {}),
        floor: kept.floor,
        wallpaper: kept.wallpaper,
        // A room kept before pieces could turn says nothing of which way they faced: as they were sold.
        standing: kept.standing.filter((p) => live.has(p.itemId)).map((p) => ({ ...p, turn: rules.isTurn(p.turn) ? p.turn : 0 })),
        items: kept.items.filter((i) => live.has(i.id)),
        // Someone who has left, or a block made since, is off the wall.
        stamps: wall.flatMap((s) => {
          const card = cards.get(s.userId);
          return card && !hidden.has(s.userId) && rules.isStamp(s.stamp) ? [{ stamp: s.stamp, day: s.day, by: toCard(card) }] : [];
        }),
        myStamp: null,
      } satisfies rules.RoomView);
    });

    // Take the loan for the next expansion. The room has it at once; play pays it down.
    app.post('/api/v1/room/loans', act, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      if (!(await mine(account))) return fail(reply, request, 404, 'NOT_FOUND', noRoom);
      const expansion = body(request)['expansion'];
      const next = rules.nextExpansion(layoutOf(await repo.rooms.loans(account.userId)));
      if (typeof expansion !== 'string' || !(rules.EXPANSIONS as readonly string[]).includes(expansion)) return fail(reply, request, 422, 'VALIDATION_ERROR', `expansion is one of: ${rules.EXPANSIONS.join(', ')}.`);
      if (next !== null && expansion !== next) return fail(reply, request, 409, 'CONFLICT', 'The loft comes first.');
      const amount = platform.rewards.room[expansion as rules.Expansion];
      const taken = await repo.rooms.takeLoan({ userId: account.userId, expansion, amount, now: platform.now() });
      if (taken === 'have') return fail(reply, request, 409, 'CONFLICT', 'Your room already has that.');
      if (taken === 'open') return fail(reply, request, 409, 'CONFLICT', 'Finish paying the loan you have first.');
      await count(account, `loan.${expansion}`);
      return reply.status(201).send({ expansion: expansion as rules.Expansion, amount, paid: 0 } satisfies rules.RoomLoan);
    });

    // Leave your stamp on a room you may enter: one per room, and it stays.
    app.post('/api/v1/rooms/:handle/stamp', stamps, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      const stamp = body(request)['stamp'];
      if (!rules.isStamp(stamp)) return fail(reply, request, 422, 'VALIDATION_ERROR', `stamp is one of: ${rules.STAMPS.join(', ')}.`);
      const found = await repo.accounts.findByHandle(account.tenantId, param(request, 'handle'));
      if (!found || (await repo.social.blockedEither(account.userId, found.userId))) return fail(reply, request, 404, 'NOT_FOUND', 'No player with that username.');
      if (found.userId === account.userId) return fail(reply, request, 409, 'CONFLICT', 'A stamp is for someone else’s room.');
      const room = await repo.rooms.current(found.userId);
      const friend = (await repo.social.relations(account.tenantId, account.userId, [found.userId])).get(found.userId) === 'friend';
      const entry = room && (rules.ENTRIES as readonly string[]).includes(room.entry) ? (room.entry as rules.Entry) : rules.DEFAULT_ENTRY;
      // Staff may look in, but only an invited visitor signs the wall.
      if (!room || !(rules.mayEnter(entry, friend ? 'friend' : 'other') || (await weekRoom(account.tenantId))?.roomId === room.id)) return fail(reply, request, 403, 'FORBIDDEN', "You can't come in to this room.");
      const created = await repo.rooms.stamp({ roomId: room.id, visitorUserId: account.userId, stamp, now: platform.now() });
      if (!created) return fail(reply, request, 409, 'CONFLICT', 'You have already stamped this room.');
      await count(account, 'stamped');
      return reply.status(201).send({ stamp });
    });

    // The owner takes a visitor's stamp off their wall.
    app.delete('/api/v1/room/stamps/:handle', act, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      const room = await repo.rooms.current(account.userId);
      // By the name on the stamp itself, so a stamp whose owner has since been suspended still comes down.
      if (room) await repo.rooms.removeStampOf(room.id, param(request, 'handle'));
      return reply.status(204).send();
    });
  };
}
