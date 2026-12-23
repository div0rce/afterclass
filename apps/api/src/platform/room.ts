// apps/api — the room (docs/ROOM.md): a dorm room a player furnishes with what they own, that friends
// can visit and stamp.
//
// The server decides everything: who may come in (the owner's setting, friendship and blocks), that a
// piece is the player's and its spot is free, and what a loan costs. A room is reached by its owner's
// username and nothing else: it is never tied to a building, and there is no list of who is where.
import type { FastifyPluginAsync } from 'fastify';
import { platform as contracts, room as rules, type art } from '@quad/core';
import { layoutOf, type RoomHolding, type RoomRow, type RoomStanding } from '@quad/db';
import { ROOM_CATALOG, STARTER } from './catalog-room.js';
import type { Platform } from './platform.js';
import { body, fail, isStaff, noStore, param, requireAccount, toCard } from './http.js';
import { campusZone } from './streaks.js';

/** The counter the room adds to (docs/ANALYTICS.md §13.1): per campus day. What happened, never who. */
export const ROOM_METRIC = 'room';

/** The most stamps and visitors a room sends. A wall holds this many; the list shows the newest. */
const STAMPS_SHOWN = 120;
const VISITORS_SHOWN = 50;
/** The most friends' windows the building round a room shows. */
const NEIGHBORS_SHOWN = 24;

/** How an inventory row came to its owner, in the room's words. */
export function howOf(source: string, refId: string | null): rules.How {
  if (refId === 'room:starter') return 'starter';
  if (refId?.startsWith('drop:')) return 'drop';
  if (refId?.startsWith('party:')) return 'party';
  if (source === 'reward' || source === 'grant' || source === 'creator') return source;
  return 'purchase';
}

export function makeRoomRoutes(platform: Platform): FastifyPluginAsync {
  const { repo } = platform;
  const read = { preHandler: platform.limit('room', 120, 60) };
  const move = { preHandler: platform.limit('room-move', 120, 60) };
  const act = { preHandler: platform.limit('room-act', 20, 60) };
  const stamps = { preHandler: platform.limit('room-stamp', 20, 60) };

  const today = (tenantId: string, at: Date): string => contracts.localDay(at, campusZone(tenantId));

  async function count(account: { userId: string; tenantId: string }, key: string): Promise<void> {
    try {
      if (await repo.accounts.isSynthetic(account.userId)) return;
      await repo.growth.count(today(account.tenantId, platform.now()), account.tenantId, ROOM_METRIC, key);
    } catch (err) {
      platform.warn('a room counter failed', err);
    }
  }

  /** The pieces as the page gets them. Only the owner is told when and how each was got (ROOM §3): a drop's day and place say where they were. */
  async function items(tenantId: string, held: readonly RoomHolding[], withHistory: boolean): Promise<rules.RoomItem[]> {
    if (!withHistory) {
      return held.map((h) => ({ id: h.id, kind: h.kind as art.ItemKind, name: h.name, rarity: h.rarity, art: h.art as art.ItemArt, ...rules.footprint(h.art as art.ItemArt) }));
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

  const asStanding = (rows: readonly RoomStanding[]): rules.Standing[] =>
    rows.map((r) => ({ itemId: r.id, surface: r.surface as rules.Surface, x: r.x, y: r.y, ...rules.footprint(r.art as art.ItemArt) }));

  /** The room as `viewer` sees it. The owner also gets their side of it. */
  async function view(room: RoomRow, viewer: { userId: string; tenantId: string }, party?: NonNullable<rules.RoomView['own']>['party']): Promise<rules.RoomView | null> {
    const mine = room.userId === viewer.userId;
    const now = platform.now();
    const zone = campusZone(room.tenantId);
    const [loans, standing, stampRows, hidden] = await Promise.all([
      repo.rooms.loans(room.userId), repo.rooms.standing(room.id), repo.rooms.stamps(room.id, STAMPS_SHOWN), repo.social.blockedWith(viewer.userId),
    ]);
    const visitorRows = mine ? await repo.rooms.visitors(room.id, VISITORS_SHOWN) : [];
    const neighborRows = mine ? await repo.rooms.neighbors({ tenantId: room.tenantId, userId: room.userId, day: contracts.localDay(now, zone), limit: NEIGHBORS_SHOWN }) : [];
    const held = mine ? await repo.rooms.holdings(room.userId) : standing;
    const laid = await repo.rooms.laid(room.userId, [room.floorItemId, room.wallpaperItemId].flatMap((id) => (id ? [id] : [])));
    const cards = await repo.accounts.cards([room.userId, ...stampRows.map((s) => s.visitorUserId), ...visitorRows.map((v) => v.visitorUserId), ...neighborRows.map((n) => n.userId)]);
    const owner = cards.get(room.userId);
    if (!owner) return null;
    const pattern = (id: string | null, kind: string): art.PatternArt | null => {
      const row = id ? laid.get(id) : undefined;
      const drawn = row?.kind === kind ? (row.art as art.ItemArt) : null; // stored art was validated on the way in
      return drawn?.type === 'pattern' ? drawn : null;
    };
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
    return {
      owner: toCard(owner),
      mine,
      term,
      layout,
      sky: rules.skyAt(now, zone),
      floor: pattern(room.floorItemId, 'floor'),
      wallpaper: pattern(room.wallpaperItemId, 'wallpaper'),
      standing: asStanding(standing),
      items: await items(room.tenantId, held, mine),
      stamps: shownStamps,
      ...(mine ? {} : { myStamp: rules.isStamp(myStamp) ? myStamp : null }),
      ...(mine
        ? {
            own: {
              entry: (rules.ENTRIES as readonly string[]).includes(room.entry) ? (room.entry as rules.Entry) : rules.DEFAULT_ENTRY,
              floorId: pattern(room.floorItemId, 'floor') ? room.floorItemId : null,
              wallpaperId: pattern(room.wallpaperItemId, 'wallpaper') ? room.wallpaperItemId : null,
              loan: open ? { expansion: open.expansion as rules.Expansion, amount: open.amount, paid: open.paid } : null,
              next: next ? { expansion: next, amount: platform.rewards.room[next] } : null,
              visitors: visitorRows.flatMap((v) => {
                const card = cards.get(v.visitorUserId);
                return card && !hidden.has(v.visitorUserId) ? [{ card: toCard(card), day: contracts.localDay(v.lastAt, zone) }] : [];
              }),
              neighbors: neighborRows.flatMap((n) => {
                const card = cards.get(n.userId);
                return card ? [{ card: toCard(card), lit: n.lit }] : [];
              }),
              ...(party ? { party } : {}),
            },
          }
        : {}),
    };
  }

  /** The caller's own room, opened on first use with the starter set. Null for an account with no username yet. */
  async function mine(account: { userId: string; tenantId: string }): Promise<RoomRow | null> {
    if (!(await repo.accounts.cards([account.userId])).get(account.userId)) return null;
    const term = contracts.termOf(today(account.tenantId, platform.now())).label;
    const { room, created } = await repo.rooms.open({ userId: account.userId, tenantId: account.tenantId, term, starter: STARTER });
    if (created) await count(account, 'opened');
    return room;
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

  const noRoom = 'Pick a username first.';

  return async (app) => {
    app.get('/api/v1/room', read, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      const room = await mine(account);
      const shown = room ? await view(room, account, await partyFor(account)) : null;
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
        const own = await mine(account);
        const shown = own ? await view(own, account) : null;
        return shown ? reply.send(shown satisfies rules.RoomResponse) : fail(reply, request, 404, 'NOT_FOUND', noRoom);
      }
      const card = (await repo.accounts.cards([found.userId])).get(found.userId);
      if (!card) return fail(reply, request, 404, 'NOT_FOUND', 'No player with that username.');
      const room = await repo.rooms.current(found.userId);
      if (!room) return reply.send({ closed: 'empty', owner: toCard(card) } satisfies rules.RoomResponse);
      const friend = (await repo.social.relations(account.tenantId, account.userId, [found.userId])).get(found.userId) === 'friend';
      const entry = (rules.ENTRIES as readonly string[]).includes(room.entry) ? (room.entry as rules.Entry) : rules.DEFAULT_ENTRY;
      const invited = rules.mayEnter(entry, friend ? 'friend' : 'other');
      // Staff can look at any room of their campus (moderation); that look is not a visit.
      if (!invited && !isStaff(account)) return reply.send({ closed: entry, owner: toCard(card) } satisfies rules.RoomResponse);
      if (invited) {
        const now = platform.now();
        const before = await repo.rooms.visit({ roomId: room.id, visitorUserId: account.userId, now });
        if (!before || today(account.tenantId, before) !== today(account.tenantId, now)) await count(account, 'visited');
      }
      const shown = await view(room, account);
      return shown ? reply.send(shown satisfies rules.RoomResponse) : fail(reply, request, 404, 'NOT_FOUND', 'No player with that username.');
    });

    // Stand a piece at a spot, or move it. `{ auto: true }` takes the first free spot.
    app.put('/api/v1/room/placements/:itemId', move, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      const room = await mine(account);
      if (!room) return fail(reply, request, 404, 'NOT_FOUND', noRoom);
      const input = body(request);
      const { surface, x, y } = input;
      const auto = input['auto'] === true;
      if (!auto && (typeof surface !== 'string' || !(rules.SURFACES as readonly string[]).includes(surface) || !Number.isInteger(x) || !Number.isInteger(y))) {
        return fail(reply, request, 422, 'VALIDATION_ERROR', `A spot is a surface (${rules.SURFACES.join(', ')}) and whole numbers x and y.`);
      }
      const spot = auto ? 'auto' : { surface: surface as rules.Surface, x: x as number, y: y as number };
      const done = await repo.rooms.place({ roomId: room.id, userId: account.userId, itemId: param(request, 'itemId'), spot });
      switch (done.kind) {
        case 'ok':
          if (!done.moved) await count(account, 'placed');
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
      if (!room || !rules.mayEnter(entry, friend ? 'friend' : 'other')) return fail(reply, request, 403, 'FORBIDDEN', "You can't come in to this room.");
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
      const found = await repo.accounts.findByHandle(account.tenantId, param(request, 'handle'));
      if (room && found) await repo.rooms.removeStamp(room.id, found.userId);
      return reply.status(204).send();
    });
  };
}
