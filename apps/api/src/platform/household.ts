// apps/api — the household (docs/HOUSEHOLD.md): roommates, their chores, photos of them, the shopping
// list, who paid what, and the room they share. Off until an operator enables it (@quad/config
// `householdEnabled`): every route then answers 404.
//
//   GET    /api/v1/household                          the page: the player's household, and who asked them in
//   POST   /api/v1/household/invites                  ask somebody in by username; the first ask makes the household
//   DELETE /api/v1/household/invites/:handle          take an ask back
//   POST   /api/v1/household/invitations/:id          say yes
//   DELETE /api/v1/household/invitations/:id          say no
//   POST   /api/v1/household/leave                    move out, at once
//   POST   /api/v1/household/list                     make our list: eight common chores, shared out
//   POST   /api/v1/household/chores                   add one; DELETE /chores/:id takes one off
//   POST   /api/v1/household/turns/:id/done           tick it off, with whoever helped
//   POST   /api/v1/household/turns/:id/swap           ask to trade; PUT says yes, DELETE says no
//   PUT    /api/v1/household/turns/:id/photo          put a photo on it
//   GET    /api/v1/household/photos/:id               the photo, to the household only
//   PUT    /api/v1/household/photos/:id/thumb         a thumb up; DELETE takes it back
//   DELETE /api/v1/household/photos/:id               take the player's own photo off
//   POST   /api/v1/household/groceries                add to the list; PUT /groceries/:id ticks, DELETE removes
//   POST   /api/v1/household/costs                    who paid what; DELETE /costs/:id takes one off
//   POST   /api/v1/household/paybacks                 one of two says one paid the other back
//   PUT    /api/v1/household/jars/:jar                what a month is budgeted for
//   GET    /api/v1/household/room                     the shared room; PUT and DELETE /room/:itemId move the player's own things
//
// Who a player is and where they live come from the session, never from the request, and nothing here
// says who is behind. Every write answers with the page as it now stands.
import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify';
import { household as rules, platform as contracts, room as roomRules, type art, type domain } from '@quad/core';
import { householdEnabled } from '@quad/config/games';
import type { CardRow, HouseholdRows, HouseholdTurnRow } from '@quad/db';
import type { Platform } from './platform.js';
import { body, cleanText, fail, noStore, packed, param, requireAccount, toCard } from './http.js';
import { openRoom } from './room.js';
import { campusPlace, campusZone } from './streaks.js';

export const HOUSEHOLD_METRIC = 'household';
const SWEEP_EVERY_MS = 60 * 60_000;
/** A photo arrives as base64 in JSON, a third larger than it is. */
const PHOTO_BODY = Math.ceil((rules.PHOTO_MAX_BYTES * 4) / 3) + 1024;
const KEY = /^[A-Za-z0-9_-]{8,64}$/;

/** What a refusal says. Anything not in the player's household is not found, whatever it is. */
const REFUSALS = {
  none: [409, 'You are not in a household.'],
  alone: [409, 'This starts when a roommate moves in.'],
  gone: [404, 'We could not find that.'],
  already: [409, 'That is done already.'],
  closed: [409, 'That day is over. It comes round again next week.'],
  full: [409, 'That is as many as fit.'],
  taken: [409, 'A roommate put a photo there first.'],
  refused: [409, 'That player can not be asked.'],
  living: [409, 'You live in another household. Move out of it first.'],
  not_owned: [404, 'That is not in your locker.'],
  listed: [409, 'That is for sale. Take it off the market first.'],
  kind: [422, 'That does not go in a room.'],
  locked: [409, 'That does not fit there.'],
  bounds: [409, 'That does not fit there.'],
} as const satisfies Record<string, readonly [number, string]>;
type Refusal = keyof typeof REFUSALS;

/** The timed pass: photos are deleted once they are seven days old. Runs switched off too, so nothing is kept longer. */
export function createHouseholdSweep(platform: Platform): () => Promise<void> {
  let sweptAt = Number.NEGATIVE_INFINITY;
  return async () => {
    const now = platform.now();
    if (now.getTime() - sweptAt < SWEEP_EVERY_MS) return;
    await platform.repo.household.sweepPhotos(now);
    sweptAt = now.getTime();
  };
}

/** What one reader is sent of their household. Pure, so what it leaves out is tested without a server. */
export function homeView(rows: HouseholdRows, input: { userId: string; today: string; now: Date; cards: ReadonlyMap<string, CardRow>; rewards: Platform['rewards']['household'] }): rules.HouseholdView {
  const { userId, today, now, cards, rewards } = input;
  const handle = (id: string | null): string | null => (id === null ? null : (cards.get(id)?.handle ?? null));
  const people = rows.members.flatMap((id) => cards.get(id) ?? []);
  const living = new Set(rows.members);
  const week = rows.madeOn ? rules.weekOf(rows.madeOn, today) : 0;
  const state = (t: HouseholdTurnRow): rules.TurnState => ({ day: t.day, done: t.doneAt !== null });
  const thisWeek = rows.turns.filter((t) => t.week === week);
  const byId = new Map(thisWeek.map((t) => [t.id, t]));
  const buffed = rows.buffUntil !== null && rows.buffUntil > now;

  const swapOf = (t: HouseholdTurnRow): rules.TurnView['swap'] => {
    const mine = t.swapForId ? byId.get(t.swapForId) : undefined;
    // An ask stands while the one who made it still has the turn they offered, and only the two of them see it.
    if (!mine || t.doneAt || !rules.isOpen(state(mine), today) || mine.userId !== t.swapById || (userId !== t.userId && userId !== t.swapById)) return null;
    const by = handle(t.swapById);
    return by ? { by, forId: mine.id, forName: mine.name } : null;
  };
  const photoOf = ({ common, photo }: HouseholdTurnRow): rules.PhotoView | null =>
    photo && { id: photo.id, mine: photo.userId === userId, thumbs: photo.thumbs.length, liked: photo.thumbs.includes(userId), says: rules.isVerdict(photo.says) ? rules.verdictLine(photo.says, common) : null };

  // Named in the money: people who moved out and still owe, or are owed.
  const net = rules.nets(rows.owed);
  const settle = rules.settleUp(net).flatMap((p) => {
    const [from, to] = [handle(p.from), handle(p.to)];
    return from && to ? [{ from, to, cents: p.cents }] : [];
  });
  return {
    me: handle(userId) ?? '',
    people: people.map(toCard),
    asked: rows.asked.flatMap((id) => cards.get(id) ?? []).map(toCard),
    moved: [...net].filter(([id, cents]) => cents !== 0 && !living.has(id)).flatMap(([id]) => cards.get(id) ?? []).map(toCard),
    today,
    list: {
      chores: rows.chores,
      turns: thisWeek.filter((t) => !rules.slipped(state(t), today)).map((t) => ({
        id: t.id, common: t.common, name: t.name, day: t.day, who: handle(t.userId),
        done: t.doneAt ? t.helpers.filter((h) => living.has(h)).flatMap((h) => handle(h) ?? []) : null,
        photo: photoOf(t), swap: swapOf(t),
      })),
      done: thisWeek.filter((t) => t.doneAt).length,
      total: thisWeek.length,
      canBeWhole: thisWeek.length >= rules.WHOLE_MIN && !thisWeek.some((t) => rules.slipped(state(t), today)),
      next: rows.madeOn ? rules.weekStart(rows.madeOn, week + 1) : null,
    },
    pays: { tickets: rewards.chore, perDay: rewards.choresPerDay },
    buff: { percent: rewards.buffPercent, days: rewards.buffDays, until: buffed ? rows.buffUntil!.toISOString() : null },
    groceries: { open: rows.groceries.open.map(named), got: rows.groceries.got.map(named), often: rules.boughtOften(rows.groceries.bought, rows.groceries.open.map((g) => g.name)) },
    money: {
      costs: rows.costs.flatMap((c) => {
        const paidBy = handle(c.paidById);
        return paidBy ? [{ id: c.id, what: c.what, jar: rules.isJar(c.jar) ? c.jar : null, cents: c.cents, day: c.day, paidBy, for: c.shares.flatMap((s) => handle(s) ?? []), mine: c.paidById === userId || c.addedById === userId }] : [];
      }),
      settle,
      jars: rules.JARS.map((jar) => ({ jar, budget: rows.jars.get(jar) ?? 0, spent: rows.spent.get(jar) ?? 0 })),
    },
  };
}
const named = ({ id, name }: { id: string; name: string }): { id: string; name: string } => ({ id, name });

/** Everybody a household's page can name. */
const everyone = (rows: HouseholdRows): string[] => [
  ...new Set([...rows.members, ...rows.asked, ...rows.owed.flatMap((o) => [o.paidBy, ...o.shares.map((s) => s.who)])]),
];

export function makeHouseholdRoutes(platform: Platform): FastifyPluginAsync {
  const { repo, rewards } = platform;
  const home = repo.household;
  const read = { preHandler: platform.limit('household', 240, 60) };
  const write = { preHandler: platform.limit('household-write', 90, 60) };
  const ask = { preHandler: platform.limit('household-ask', 20, 86_400) };
  const shoot = { preHandler: platform.limit('household-photo', 40, 3600), bodyLimit: PHOTO_BODY };
  const look = { preHandler: platform.limit('household-look', 300, 60) };
  type Who = domain.Account;

  const todayOf = (account: Who): string => contracts.localDay(platform.now(), campusZone(account.tenantId));
  const refuse = (reply: FastifyReply, request: FastifyRequest, why: Refusal): FastifyReply => {
    const [status, message] = REFUSALS[why];
    return fail(reply, request, status, status === 404 ? 'NOT_FOUND' : status === 422 ? 'VALIDATION_ERROR' : 'CONFLICT', message, { reason: why });
  };
  const invalid = (reply: FastifyReply, request: FastifyRequest, message: string): FastifyReply => fail(reply, request, 422, 'VALIDATION_ERROR', message);

  async function page(account: Who): Promise<rules.HouseholdResponse> {
    const today = todayOf(account);
    const [rows, invites] = await Promise.all([home.read(account.userId, today), home.invites(account.userId)]);
    const cards = await repo.accounts.cards([...(rows ? everyone(rows) : []), ...invites.flatMap((i) => i.members), ...invites.map((i) => i.byUserId)]);
    return {
      home: rows && homeView(rows, { userId: account.userId, today, now: platform.now(), cards, rewards: rewards.household }),
      invites: invites.flatMap((i) => {
        const by = cards.get(i.byUserId);
        return by && i.members.length > 0 ? [{ id: i.id, by: toCard(by), people: i.members.flatMap((m) => cards.get(m) ?? []).map(toCard) }] : [];
      }),
    };
  }

  /** Answer a write: the refusal, or the page as it now stands. */
  async function answer(reply: FastifyReply, request: FastifyRequest, account: Who, result: 'ok' | Refusal): Promise<FastifyReply> {
    if (result !== 'ok') return refuse(reply, request, result);
    noStore(reply);
    return reply.send(await page(account));
  }

  /** The ids of the people a request names, from among `ids`. Null when it names anybody else. */
  async function named(names: unknown, ids: readonly string[]): Promise<string[] | null> {
    if (!Array.isArray(names) || names.length === 0 || names.length > rules.MAX_PEOPLE) return null;
    const cards = await repo.accounts.cards(ids);
    const byName = new Map(ids.flatMap((id) => (cards.get(id) ? [[cards.get(id)!.handle.toLowerCase(), id] as const] : [])));
    const out = names.map((n) => (typeof n === 'string' ? byName.get(n.replace(/^@/, '').toLowerCase()) : undefined));
    return out.every((id): id is string => id !== undefined) ? out : null;
  }

  async function count(account: Who, key: string): Promise<void> {
    try {
      if (!(await repo.accounts.isSynthetic(account.userId))) await repo.growth.count(todayOf(account), account.tenantId, HOUSEHOLD_METRIC, key);
    } catch (err) {
      platform.warn('a household counter failed', err);
    }
  }

  return async (app) => {
    app.addHook('onRequest', async (request, reply) => {
      if (!householdEnabled()) return fail(reply, request, 404, 'NOT_FOUND', 'Not found.');
      return undefined;
    });

    /** A route that needs an account, and nothing else said twice. */
    type Act = (account: Who, request: FastifyRequest, reply: FastifyReply) => Promise<FastifyReply>;
    const signedIn = (act: Act) => async (request: FastifyRequest, reply: FastifyReply): Promise<FastifyReply> => {
      const account = requireAccount(request, reply);
      return account ? act(account, request, reply) : reply;
    };

    app.get('/api/v1/household', read, signedIn(async (account, _request, reply) => {
      noStore(reply);
      return reply.send(await page(account));
    }));

    // ---- Moving in and out ----------------------------------------------------------------------------

    app.post('/api/v1/household/invites', ask, signedIn(async (account, request, reply) => {
      const handle = body(request)['handle'];
      const target = typeof handle === 'string' ? await repo.accounts.findByHandle(account.tenantId, handle) : null;
      if (!target) return fail(reply, request, 404, 'NOT_FOUND', 'Nobody on your campus has that username.', { reason: 'nobody' });
      const me = await repo.accounts.get(account.userId);
      const result = await home.invite({ tenantId: account.tenantId, userId: account.userId, handle: me?.handle ?? '', targetId: target.userId, now: platform.now() });
      if (result === 'already') return fail(reply, request, 409, 'CONFLICT', `You already asked @${target.handle}.`, { reason: 'already' });
      if (result === 'full') return fail(reply, request, 409, 'CONFLICT', `A household is ${rules.MAX_PEOPLE} people at most.`, { reason: 'full' });
      return answer(reply, request, account, result);
    }));

    app.delete('/api/v1/household/invites/:handle', write, signedIn(async (account, request, reply) => {
      const target = await repo.accounts.findByHandle(account.tenantId, param(request, 'handle'));
      return answer(reply, request, account, target && (await home.uninvite(account.userId, target.userId)) ? 'ok' : 'gone');
    }));

    app.post('/api/v1/household/invitations/:id', write, signedIn(async (account, request, reply) => {
      const me = await repo.accounts.get(account.userId);
      const result = await home.accept({ userId: account.userId, handle: me?.handle ?? '', householdId: param(request, 'id'), today: todayOf(account), now: platform.now() });
      if (result === 'ok') await count(account, 'moved_in');
      return answer(reply, request, account, result);
    }));

    app.delete('/api/v1/household/invitations/:id', write, signedIn(async (account, request, reply) =>
      answer(reply, request, account, (await home.decline(account.userId, param(request, 'id'), platform.now())) ? 'ok' : 'gone')));

    app.post('/api/v1/household/leave', write, signedIn(async (account, request, reply) =>
      answer(reply, request, account, (await home.leave(account.userId, todayOf(account))) ? 'ok' : 'none')));

    // ---- Chores ---------------------------------------------------------------------------------------

    app.post('/api/v1/household/list', write, signedIn(async (account, request, reply) => {
      const result = await home.makeList(account.userId, todayOf(account), platform.now());
      if (result === 'ok') await count(account, 'list_made');
      return answer(reply, request, account, result);
    }));

    app.post('/api/v1/household/chores', write, signedIn(async (account, request, reply) => {
      const input = body(request);
      const common = rules.commonOf(input['common']);
      const name = common?.name ?? cleanText(input['name'], rules.NAME_MAX);
      const weekday = input['weekday'];
      if (!name || !rules.isWeekday(weekday)) return invalid(reply, request, 'Name the chore and pick its day.');
      const result = await home.addChore({ userId: account.userId, common: common?.id ?? null, name, weekday, today: todayOf(account), now: platform.now() });
      if (result === 'already') return fail(reply, request, 409, 'CONFLICT', 'That is on the list for that day.', { reason: 'already' });
      return answer(reply, request, account, result);
    }));

    app.delete('/api/v1/household/chores/:id', write, signedIn(async (account, request, reply) =>
      answer(reply, request, account, await home.removeChore(account.userId, param(request, 'id'), todayOf(account)))));

    app.post('/api/v1/household/turns/:id/done', write, signedIn(async (account, request, reply) => {
      const rows = await home.read(account.userId, todayOf(account));
      if (!rows) return refuse(reply, request, 'none');
      const names = body(request)['helpers'];
      const helpers = names === undefined ? [account.userId] : await named(names, rows.members);
      if (!helpers) return invalid(reply, request, 'Pick who did it, from your household.');
      const { chore, choresPerDay, buffPercent, buffDays } = rewards.household;
      const result = await home.finish({
        userId: account.userId, turnId: param(request, 'id'), helpers, today: todayOf(account), now: platform.now(),
        pay: { tickets: chore, perDay: choresPerDay }, buff: { percent: buffPercent, days: buffDays },
      });
      if (typeof result === 'string') return refuse(reply, request, result);
      await count(account, 'chore_done');
      if (result.three) await count(account, 'three_in_week_one');
      if (result.whole) await count(account, 'week_whole');
      noStore(reply);
      return reply.send({ ...(await page(account)), tickets: result.tickets, whole: result.whole } satisfies rules.DoneResponse);
    }));

    app.post('/api/v1/household/turns/:id/swap', write, signedIn(async (account, request, reply) => {
      const mine = body(request)['for'];
      return answer(reply, request, account, typeof mine === 'string' ? await home.askSwap(account.userId, param(request, 'id'), mine, todayOf(account)) : 'gone');
    }));
    app.put('/api/v1/household/turns/:id/swap', write, signedIn(async (account, request, reply) =>
      answer(reply, request, account, await home.answerSwap(account.userId, param(request, 'id'), true, todayOf(account)))));
    app.delete('/api/v1/household/turns/:id/swap', write, signedIn(async (account, request, reply) =>
      answer(reply, request, account, await home.answerSwap(account.userId, param(request, 'id'), false, todayOf(account)))));

    // ---- Photos ---------------------------------------------------------------------------------------

    app.put('/api/v1/household/turns/:id/photo', shoot, signedIn(async (account, request, reply) => {
      const raw = body(request)['jpeg'];
      // Only the picture is kept: where and when it was taken, and on what, is left out here (rules.cleanPhoto).
      const photo = typeof raw === 'string' ? rules.cleanPhoto(new Uint8Array(Buffer.from(raw, 'base64'))) : null;
      if (!photo) return invalid(reply, request, 'That photo did not work. Try another.');
      const result = await home.addPhoto({ userId: account.userId, turnId: param(request, 'id'), bytes: photo.bytes, today: todayOf(account), now: platform.now() });
      if (typeof result === 'string') return refuse(reply, request, result);
      // The checker looks after the answer has gone, and its no is a joke, not a penalty. Without a model that reads pictures nobody looks.
      void platform.ucompute?.looksClean(photo.bytes, result.name)
        .then((says) => (says ? home.photoSays(result.id, says) : undefined))
        .catch((err: unknown) => platform.warn('a chore photo could not be checked', err));
      return answer(reply, request, account, 'ok');
    }));

    app.get('/api/v1/household/photos/:id', look, signedIn(async (account, request, reply) => {
      const bytes = await home.photo(account.userId, param(request, 'id'), platform.now());
      if (!bytes) return refuse(reply, request, 'gone');
      noStore(reply);
      return reply.header('X-Content-Type-Options', 'nosniff').type('image/jpeg').send(Buffer.from(bytes));
    }));

    app.delete('/api/v1/household/photos/:id', write, signedIn(async (account, request, reply) =>
      answer(reply, request, account, (await home.removePhoto(account.userId, param(request, 'id'))) ? 'ok' : 'gone')));
    for (const [method, up] of [['PUT', true], ['DELETE', false]] as const) {
      app.route({
        method, url: '/api/v1/household/photos/:id/thumb', ...write,
        handler: signedIn(async (account, request, reply) => answer(reply, request, account, (await home.thumb(account.userId, param(request, 'id'), up, platform.now())) ? 'ok' : 'gone')),
      });
    }

    // ---- Groceries ------------------------------------------------------------------------------------

    app.post('/api/v1/household/groceries', write, signedIn(async (account, request, reply) => {
      const name = cleanText(body(request)['name'], rules.NAME_MAX);
      if (!name) return invalid(reply, request, 'Write what to buy.');
      return answer(reply, request, account, await home.addGrocery({ userId: account.userId, name, today: todayOf(account), now: platform.now() }));
    }));
    app.put('/api/v1/household/groceries/:id', write, signedIn(async (account, request, reply) => {
      const got = body(request)['got'];
      if (typeof got !== 'boolean') return invalid(reply, request, 'got is true or false.');
      return answer(reply, request, account, await home.tickGrocery({ userId: account.userId, id: param(request, 'id'), got, today: todayOf(account), now: platform.now() }));
    }));
    app.delete('/api/v1/household/groceries/:id', write, signedIn(async (account, request, reply) =>
      answer(reply, request, account, await home.removeGrocery(account.userId, param(request, 'id'), todayOf(account)))));

    // ---- Money: the count, and never the money --------------------------------------------------------

    app.post('/api/v1/household/costs', write, signedIn(async (account, request, reply) => {
      const input = body(request);
      const rows = await home.read(account.userId, todayOf(account));
      if (!rows) return refuse(reply, request, 'none');
      const what = cleanText(input['what'], rules.NAME_MAX);
      const { jar, cents, key } = input;
      if (!what || !rules.isJar(jar) || !rules.isCents(cents) || typeof key !== 'string' || !KEY.test(key)) return invalid(reply, request, 'Write what it was and what it cost.');
      const paid = input['paidBy'] === undefined ? [account.userId] : await named([input['paidBy']], rows.members);
      const people = input['for'] === undefined ? rows.members : await named(input['for'], rows.members);
      if (!paid?.[0] || !people) return invalid(reply, request, 'Pick who it was for, from your household.');
      return answer(reply, request, account, await home.addCost({ userId: account.userId, key, what, jar, cents, paidBy: paid[0], people, today: todayOf(account), now: platform.now() }));
    }));
    app.delete('/api/v1/household/costs/:id', write, signedIn(async (account, request, reply) =>
      answer(reply, request, account, await home.removeCost(account.userId, param(request, 'id'), todayOf(account)))));

    app.post('/api/v1/household/paybacks', write, signedIn(async (account, request, reply) => {
      const { from, to, cents, key } = body(request);
      const rows = await home.read(account.userId, todayOf(account));
      if (!rows) return refuse(reply, request, 'none');
      const pair = await named([from, to], everyone(rows).filter((id) => !rows.asked.includes(id) || rows.members.includes(id)));
      if (!pair || !rules.isPayback(cents) || typeof key !== 'string' || !KEY.test(key)) return invalid(reply, request, 'Say who paid whom, and how much.');
      return answer(reply, request, account, await home.payBack({ userId: account.userId, key, from: pair[0]!, to: pair[1]!, cents, today: todayOf(account), now: platform.now() }));
    }));

    app.put('/api/v1/household/jars/:jar', write, signedIn(async (account, request, reply) => {
      const jar = param(request, 'jar');
      const cents = body(request)['cents'];
      if (!rules.isJar(jar) || !(cents === 0 || rules.isCents(cents))) return invalid(reply, request, 'A budget is between $0 and $10,000 a month.');
      return answer(reply, request, account, await home.setJar(account.userId, jar, cents, todayOf(account)));
    }));

    // ---- The shared room ------------------------------------------------------------------------------

    async function shared(account: Who): Promise<rules.SharedRoom | null> {
      const now = platform.now();
      const today = todayOf(account);
      const [at, rows] = await Promise.all([home.pieces(account.userId), home.read(account.userId, today)]);
      if (!at || !rows) return null;
      // Everybody has the starter pieces to bring, also a roommate who has never been to their own room.
      // Without the catalog there is nothing to hand out, and the shared room opens all the same.
      await openRoom(platform, account).catch((err: unknown) => platform.warn('a roommate got no starter pieces', err));
      const held = await repo.rooms.holdings(account.userId);
      const cards = await repo.accounts.cards(at.members);
      const handle = (id: string): string => cards.get(id)?.handle ?? '';
      const toItem = (i: { id: string; kind: string; name: string; rarity: string; art: unknown }, id = i.id): roomRules.RoomItem => ({ id, kind: i.kind as art.ItemKind, name: i.name, rarity: i.rarity, art: i.art as art.ItemArt, ...roomRules.footprint(i.art as art.ItemArt) });
      const cover = (surface: string): art.PatternArt | null => (at.standing.find((p) => p.surface === surface)?.item.art as art.PatternArt | undefined) ?? null;
      const up = at.standing.filter((p) => !p.surface.endsWith('-cover') && cards.has(p.userId));
      const place = campusPlace(account.tenantId);
      const buffed = rows.buffUntil !== null && rows.buffUntil > now;
      return {
        layout: rules.LAYOUT,
        sky: roomRules.skyAt(now, campusZone(account.tenantId), place, platform.weather.at(place.station, now)),
        floor: cover('floor-cover'),
        wallpaper: cover('wall-cover'),
        standing: up.map((p) => ({ itemId: rules.pieceKey(handle(p.userId), p.item.id), surface: p.surface as roomRules.Surface, x: p.x, y: p.y, turn: p.turn, ...roomRules.footprint(p.item.art as art.ItemArt, p.turn) })),
        items: up.map((p) => toItem(p.item, rules.pieceKey(handle(p.userId), p.item.id))),
        people: at.members.flatMap((m) => cards.get(m) ?? []).map(toCard),
        dust: rules.dustOf(rows.turns.map((t) => ({ day: t.day, done: t.doneAt !== null })), today, buffed),
        shine: buffed,
        me: handle(account.userId),
        mine: held.map((i) => toItem(i)),
        laid: at.standing.filter((p) => p.userId === account.userId && p.surface.endsWith('-cover')).map((p) => p.item.id),
      };
    }
    const sendRoom = async (reply: FastifyReply, request: FastifyRequest, account: Who): Promise<FastifyReply> => {
      const room = await shared(account);
      if (!room) return refuse(reply, request, 'none');
      noStore(reply);
      return reply.send(room);
    };

    app.get('/api/v1/household/room', { ...read, onSend: packed }, signedIn((account, request, reply) => sendRoom(reply, request, account)));

    app.put('/api/v1/household/room/:itemId', { ...write, onSend: packed }, signedIn(async (account, request, reply) => {
      const { surface, x, y, turn } = body(request);
      const auto = surface === undefined;
      if (!auto && !(roomRules.SURFACES.includes(surface as roomRules.Surface) && typeof x === 'number' && typeof y === 'number' && (turn === undefined || roomRules.isTurn(turn)))) return invalid(reply, request, 'Say where it goes.');
      const spot = auto ? 'auto' : { surface: surface as roomRules.Surface, x: x as number, y: y as number, ...(turn !== undefined ? { turn: turn as roomRules.Turn } : {}) };
      const result = await home.place({ userId: account.userId, itemId: param(request, 'itemId'), spot, now: platform.now() });
      if (result === 'taken') return fail(reply, request, 409, 'CONFLICT', 'Something stands there already.', { reason: 'taken' });
      if (result === 'full') return fail(reply, request, 409, 'CONFLICT', 'There is no room left for that.', { reason: 'full' });
      return result === 'ok' ? sendRoom(reply, request, account) : refuse(reply, request, result);
    }));

    app.delete('/api/v1/household/room/:itemId', { ...write, onSend: packed }, signedIn(async (account, request, reply) =>
      (await home.putAway(account.userId, param(request, 'itemId'))) ? sendRoom(reply, request, account) : refuse(reply, request, 'gone')));
  };
}
