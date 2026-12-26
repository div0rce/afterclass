// apps/api — drops (docs/DROPS.md): a printed code at a real place. Scanning it opens /d/<code>; a
// signed-in account of the drop's campus claims it once while its window is open and gets its item.
//
// The code is public by design (it is on a sticker), so it proves nothing but that someone has seen it:
// one claim per account is the limit, and a photo of the code works as well as the sticker. The page
// and the staff desk show counts, never names; the feed names who found a drop an hour after the claim.
// There is no release flag. A campus has drops only once an admin makes one.
//
// A tag or a rotating code proves more (docs/DROPS.md §8): the server checks the tag's signature and
// that its counter went up, or that the code is this half minute's, and holds that for fifteen minutes.
// A claim of such a drop spends one hold. Spots open together are a season with a bonus for the set
// (§9); a season that is the week's game is The Hunt (§11).
import { randomBytes, randomInt } from 'node:crypto';
import type { FastifyPluginAsync } from 'fastify';
import { drops as rules, platform as contracts, type art } from '@quad/core';
import { getTenantById, getTenantBySlug, universityName } from '@quad/config';
import type { DropRow, SeasonRow } from '@quad/db';
import { cleanHold, holdHash, newHold, readTap, rotatingCode, rotatingOk, tagKeys } from './drop-tags.js';
import { noteFeed } from './feed-events.js';
import type { Platform } from './platform.js';
import { body, cleanText, fail, intParam, noStore, param, query, requireAccount, requireStaff } from './http.js';
import { moneyOpen } from './money-gates.js';
import { recordPlay } from './play.js';
import { campusZone } from './streaks.js';

/** The counter a claim adds to (docs/ANALYTICS.md §13.1): per campus day. Where and what, never who. */
export const DROPS_METRIC = 'drops';
/** The game id a find in The Hunt is a play of. */
export const HUNT_GAME = 'hunt';

type Roll = (oneIn: number) => number;
type DropItemRow = { id: string; kind: string; name: string; rarity: string; art: unknown };
const itemOf = (i: DropItemRow): rules.DropItem => ({ id: i.id, kind: i.kind as art.ItemKind, name: i.name, rarity: i.rarity, art: i.art as art.ItemArt });

/** A stored hunt result, read back. Null when the row holds something else. */
export function readResult(season: Pick<SeasonRow, 'settledAt' | 'result'>): rules.HuntResult | null {
  const r = season.result as Partial<rules.HuntResult> | null;
  if (!season.settledAt || !r || typeof r.finders !== 'number' || typeof r.finds !== 'number' || typeof r.fullSets !== 'number') return null;
  return { settledAt: season.settledAt.toISOString(), finders: r.finders, finds: r.finds, fullSets: r.fullSets, topCrew: r.topCrew ?? null };
}

/** The day of the week (0 = Sunday) of a campus day written YYYY-MM-DD. */
const weekday = (day: string): number => new Date(`${day}T12:00:00Z`).getUTCDay();

function campusName(tenantId: string): string {
  const campus = getTenantById(tenantId as Parameters<typeof getTenantById>[0]);
  return campus ? universityName(campus) : '';
}

/** `roll` draws a whole number evenly from 0 to oneIn - 1; a test may fix it. */
export function makeDropsRoutes(platform: Platform, roll: Roll = (oneIn) => randomInt(oneIn)): FastifyPluginAsync {
  const { repo } = platform;
  const secret = platform.hashSecret;
  const taps = { preHandler: platform.limit('drops-tap', 20, 60) };
  const read = { preHandler: platform.limit('drops', 120, 60) };
  const claims = { preHandler: platform.limit('drops-claim', 20, 60) };
  const desk = { preHandler: platform.limit('staff-desk', 120, 60) };
  const act = { preHandler: platform.limit('staff-act', 60, 60) };

  /** The sponsor's offer beside a drop: only while that placement is live, shown at this campus, and sponsors are open. */
  async function couponOf(drop: DropRow, now: Date): Promise<rules.DropView['coupon']> {
    if (!drop.placementId || !(await moneyOpen(platform, 'sponsors'))) return null;
    const row = await repo.sponsors.getPlacement(drop.placementId);
    if (!row || !row.coupon || (row.tenantId !== null && row.tenantId !== drop.tenantId) || contracts.placementState(row, now) !== 'live') return null;
    return { placementId: row.id, offer: contracts.dealText(row.coupon, row.couponMinCents), sponsor: row.sponsor.name, look: contracts.shopLook(row.sponsor.name, row.sponsor) };
  }

  /** A season as one viewer's set: each spot's item, whether they hold it, and the bonus. Null when an item is gone. */
  async function setOf(season: SeasonRow, userId: string | null, now: Date): Promise<rules.SeasonSet | null> {
    const rows = await repo.drops.spots(season.id);
    const found = userId ? await repo.drops.foundIn(season.id, userId) : new Set<string>();
    const bonus = await repo.economy.getItem(season.bonusItemId);
    if (!bonus) return null;
    const spots: rules.SeasonSpot[] = [];
    for (const r of rows) {
      const item = await repo.economy.getItem(r.itemId);
      if (item) spots.push({ name: r.name, place: r.place, state: rules.dropState(r, now), item: itemOf(item), found: found.has(r.id) });
    }
    return {
      id: season.id, campus: getTenantById(season.tenantId as Parameters<typeof getTenantById>[0])?.slug ?? '', name: season.name, startsAt: season.startsAt.toISOString(), endsAt: season.endsAt.toISOString(), hunt: season.hunt, spots,
      bonus: { item: itemOf(bonus), earned: userId ? await repo.drops.hasSet(season.id, userId) : false },
    };
  }

  async function view(drop: DropRow, viewer: { userId: string; tenantId: string } | null, now: Date, holdToken: string | null = null): Promise<rules.DropView | null> {
    const item = await repo.economy.getItem(drop.itemId);
    if (!item) return null;
    const rareItem = drop.rareItemId ? await repo.economy.getItem(drop.rareItemId) : null;
    const local = viewer && viewer.tenantId === drop.tenantId ? viewer : null;
    const mine = local ? await repo.drops.claimOf(drop.id, local.userId) : null;
    const blocked = !viewer ? 'signed_out' : viewer.tenantId !== drop.tenantId ? 'other_campus' : undefined;
    const season = drop.seasonId ? await repo.drops.seasonById(drop.tenantId, drop.seasonId) : null;
    const kind = rules.isDropKind(drop.kind) ? drop.kind : 'code';
    return {
      name: drop.name,
      place: drop.place,
      campus: campusName(drop.tenantId),
      state: rules.dropState(drop, now),
      startsAt: drop.startsAt.toISOString(),
      endsAt: drop.endsAt.toISOString(),
      // A claim that rolled the rare colour holds that item, so that is the one the page shows.
      item: itemOf(mine?.rare && rareItem ? rareItem : item),
      claimed: (await repo.drops.claimCounts([drop.id])).get(drop.id) ?? 0,
      mine: mine ? { claimedAt: mine.claimedAt.toISOString(), rare: mine.rare } : null,
      kind,
      hold: kind === 'code' || !holdToken ? null : (await repo.drops.holdOpen(drop.id, holdHash(holdToken), now)) ? 'ok' : 'gone',
      rare: rareItem && drop.rareOneIn ? { oneIn: drop.rareOneIn, item: itemOf(rareItem) } : null,
      set: season ? await setOf(season, local?.userId ?? null, now) : null,
      // An offer is for someone who can claim: a signed-in account of this campus.
      coupon: blocked ? null : await couponOf(drop, now),
      ...(blocked ? { blocked } : {}),
    };
  }

  /** The season page: the campus's hunt, or its other season. */
  async function seasonPage(tenantId: string, viewer: { userId: string; tenantId: string } | null, hunt: boolean, now: Date): Promise<rules.SeasonResponse> {
    // Every hunt that is due is settled here, not only the one this page shows (docs/DROPS.md §11).
    if (hunt) await repo.drops.settleHunts(tenantId, now);
    const season = await repo.drops.seasonNow(tenantId, hunt, now);
    const userId = viewer && viewer.tenantId === tenantId ? viewer.userId : null;
    const set = season ? await setOf(season, userId, now) : null;
    const myCrew = userId && season?.hunt ? ((await repo.guilds.membership(tenantId, userId))?.guildId ?? null) : null;
    return {
      campus: campusName(tenantId),
      zone: campusZone(tenantId),
      season: season && set ? { ...set, state: rules.dropState({ ...season, endedAt: null }, now) } : null,
      // Live standings only while the week is open: once settled, the stored result is the one answer.
      crews: season?.hunt && !season.settledAt ? (await repo.drops.crewFinds(season.id, 10)).map((c) => ({ ...c, mine: c.id === myCrew })) : [],
      result: season ? readResult(season) : null,
      signedIn: viewer !== null,
    };
  }

  /** The drop a link names. A code that is not a code, or names nothing, is the same 404. */
  async function find(raw: string): Promise<DropRow | null> {
    const code = rules.cleanCode(raw);
    return code ? repo.drops.byCode(code) : null;
  }

  return async (app) => {
    // The page a scan opens. Readable signed out, so it can say what the drop is and ask for a sign-in.
    app.get('/api/v1/drops/:code', read, async (request, reply) => {
      const drop = await find(param(request, 'code'));
      const shown = drop ? await view(drop, request.account ?? null, platform.now(), cleanHold(query(request)['h'])) : null;
      if (!shown) return fail(reply, request, 404, 'NOT_FOUND', "That code isn't a drop.");
      noStore(reply);
      return reply.send(shown satisfies rules.DropView);
    });

    // A tap of a tag (`e` and `c`, as the tag wrote them) or a scan of a rotating code (`r`). Signed
    // in or not: the hold it answers with is what a claim spends, after a sign-in if there is one to do.
    app.post('/api/v1/drops/:code/tap', taps, async (request, reply) => {
      const drop = await find(param(request, 'code'));
      if (!drop || drop.kind === 'code' || !secret) return fail(reply, request, 404, 'NOT_FOUND', "That code isn't a drop.");
      const now = platform.now();
      const state = rules.dropState(drop, now);
      if (state !== 'live') return fail(reply, request, 409, 'CONFLICT', state === 'upcoming' ? "This drop hasn't started yet." : 'This drop has ended.', { state });
      const input = body(request);
      if (drop.kind === 'tag') {
        const params = rules.tapParams(input['e'], input['c']);
        const tap = params ? readTap(tagKeys(secret, drop.code), params.e, params.c) : null;
        if (!tap) return fail(reply, request, 403, 'FORBIDDEN', "That link didn't come from the tag. Tap it again.", { reason: 'unsigned' });
        // The counter has to be above every one taken: a link opened before, or forwarded after, is not.
        if (!(await repo.drops.takeTap({ id: drop.id, uid: tap.uid, counter: tap.counter }))) return fail(reply, request, 409, 'CONFLICT', 'That tap was already used. Tap the tag again.', { reason: 'used' });
      } else {
        const given = rules.cleanRotating(input['r']);
        if (!given || !rotatingOk(secret, drop.id, given, now)) return fail(reply, request, 409, 'CONFLICT', 'That code has changed. Scan the screen again.', { reason: 'stale' });
      }
      const hold = newHold();
      await repo.drops.hold({ dropId: drop.id, tokenHash: hold.hash, now, expiresAt: new Date(now.getTime() + rules.HOLD_MS) });
      // A load-test account's tap is not counted, like its claim (a tap with no account always is).
      const tapper = request.account ?? null;
      if (!tapper || !(await repo.accounts.isSynthetic(tapper.userId))) await repo.growth.count(contracts.localDay(now, campusZone(drop.tenantId)), drop.tenantId, DROPS_METRIC, 'tapped');
      noStore(reply);
      return reply.status(201).send({ hold: hold.token, expiresAt: new Date(now.getTime() + rules.HOLD_MS).toISOString() });
    });

    // The Hunt and the season, as their own pages. Signed out, a campus named in the link is shown its set with nothing found.
    for (const [path, hunt] of [['/api/v1/hunt', true], ['/api/v1/drops/season', false]] as const) {
      app.get(path, read, async (request, reply) => {
        const account = request.account ?? null;
        const named = account ? null : getTenantBySlug((query(request)['campus'] ?? '').toLowerCase());
        const tenantId = account?.tenantId ?? (named?.status === 'active' ? named.id : null);
        noStore(reply);
        if (!tenantId) return reply.send({ campus: '', zone: 'UTC', season: null, crews: [], result: null, signedIn: false } satisfies rules.SeasonResponse);
        return reply.send((await seasonPage(tenantId, account, hunt, platform.now())) satisfies rules.SeasonResponse);
      });
    }

    app.post('/api/v1/drops/:code/claim', claims, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      const drop = await find(param(request, 'code'));
      // Another campus's drop is not this player's to claim, and is not confirmed to exist.
      if (!drop || drop.tenantId !== account.tenantId) return fail(reply, request, 404, 'NOT_FOUND', "That code isn't a drop on your campus.");
      const now = platform.now();
      const state = rules.dropState(drop, now);
      const had = await repo.drops.claimOf(drop.id, account.userId);
      // A claim already made stands after the drop ends; a new one needs the window open.
      if (!had && state !== 'live') return fail(reply, request, 409, 'CONFLICT', state === 'upcoming' ? "This drop hasn't started yet." : 'This drop has ended.', { state });
      // A tag or a rotating code is claimed with the hold its tap gave. A printed code needs none.
      const token = drop.kind === 'code' ? null : cleanHold(body(request)['hold']);
      const again = drop.kind === 'tag' ? 'Tap the tag to claim this.' : 'Scan the code on the screen to claim this.';
      if (!had && drop.kind !== 'code' && !token) return fail(reply, request, 409, 'CONFLICT', again, { reason: 'tap_needed' });
      // The roll is the server's, from the odds the page shows.
      const rare = drop.rareOneIn !== null && drop.rareItemId !== null && rules.rolledRare(roll(drop.rareOneIn), drop.rareOneIn);
      const claimed = had
        ? { created: false, setDone: false }
        : await repo.drops.claim({ dropId: drop.id, userId: account.userId, tenantId: account.tenantId, itemId: drop.itemId, rareItemId: drop.rareItemId, rare, holdHash: token ? holdHash(token) : null, now });
      if (!claimed) return fail(reply, request, 409, 'CONFLICT', `That ran out. ${again}`, { reason: 'hold_gone' });
      if (claimed.created && !(await repo.accounts.isSynthetic(account.userId))) {
        await repo.growth.count(contracts.localDay(now, campusZone(account.tenantId)), account.tenantId, DROPS_METRIC, 'claimed');
        if (claimed.setDone) await repo.growth.count(contracts.localDay(now, campusZone(account.tenantId)), account.tenantId, DROPS_METRIC, 'set');
      }
      // A drop at a shop: the claim is one verified visit there, and a repeat when this account had
      // already claimed another of that shop's drops (docs/SPONSORS.md §13). Counts, never who.
      if (claimed.created && drop.sponsorId) {
        const day = contracts.localDay(now, campusZone(account.tenantId));
        const visit = (metric: string): Promise<void> => repo.sponsors.count({ day, tenantId: account.tenantId, metric, key: drop.id, userId: account.userId }).catch((err: unknown) => platform.warn('a visit count failed', err));
        await visit(contracts.DROP_VISIT_METRIC);
        if (await repo.drops.visitedBefore(drop.sponsorId, account.userId, drop.id, now)) await visit(contracts.DROP_REPEAT_METRIC);
      }
      // The campus reads about it an hour on (docs/FEED.md): that someone found it, never that they are there.
      if (claimed.created) await noteFeed(platform, { tenantId: account.tenantId, kind: 'drop.claimed', actorUserId: account.userId, ref: drop.id, at: now });
      // A find in The Hunt is a play of the week's game: the streak, the day's count and the boards follow.
      const season = claimed.created && drop.seasonId ? await repo.drops.seasonById(drop.tenantId, drop.seasonId) : null;
      if (season?.hunt) await recordPlay(platform, { tenantId: account.tenantId, userId: account.userId, gameId: HUNT_GAME, instanceId: season.id, key: `hunt:${drop.id}:${account.userId}`, score: 1, at: now });
      const shown = await view(drop, account, now);
      if (!shown) return fail(reply, request, 404, 'NOT_FOUND', "That code isn't a drop.");
      noStore(reply);
      return reply.status(claimed.created ? 201 : 200).send({ created: claimed.created, setDone: claimed.setDone, drop: shown } satisfies rules.DropClaimResponse);
    });

    // ---- Staff (docs/DROPS.md §4). Making and ending a drop is an admin's call. ----

    app.get('/api/v1/staff/drops', desk, async (request, reply) => {
      const account = requireStaff(request, reply);
      if (!account) return reply;
      const now = platform.now();
      const rows = await repo.drops.list(account.tenantId, intParam(query(request)['limit'], 100, 1, 200));
      const counts = await repo.drops.claimCounts(rows.map((r) => r.id));
      const rares = await repo.drops.rareCounts(rows.filter((r) => r.rareItemId).map((r) => r.id));
      const shops = await repo.sponsors.listSponsors();
      const shopName = new Map(shops.map((s) => [s.id, s.name]));
      const out: rules.StaffDropRow[] = [];
      for (const r of rows) {
        const item = await repo.economy.getItem(r.itemId);
        const rare = r.rareItemId && r.rareOneIn ? await repo.economy.getItem(r.rareItemId) : null;
        out.push({
          id: r.id, code: r.code, name: r.name, place: r.place, state: rules.dropState(r, now),
          startsAt: r.startsAt.toISOString(), endsAt: r.endsAt.toISOString(),
          item: { id: r.itemId, name: item?.name ?? r.itemId }, placementId: r.placementId,
          shop: r.sponsorId ? { id: r.sponsorId, name: shopName.get(r.sponsorId) ?? '' } : null, claimed: counts.get(r.id) ?? 0,
          kind: rules.isDropKind(r.kind) ? r.kind : 'code', seasonId: r.seasonId,
          rare: rare && r.rareOneIn ? { oneIn: r.rareOneIn, itemId: rare.id, name: rare.name, found: rares.get(r.id) ?? 0 } : null,
          tagTemplate: r.kind === 'tag' ? rules.tagTemplate(platform.siteUrl, r.code) : null,
          taps: r.kind === 'tag' ? r.tagCounter : null,
          hint: r.hint,
        });
      }
      const items = (await repo.drops.givable(account.tenantId)).map(itemOf);
      const seasonRows = await repo.drops.listSeasons(account.tenantId, 50);
      const spotCounts = await repo.drops.spotCounts(seasonRows.map((s) => s.id));
      const sets = await repo.drops.fullSets(seasonRows.map((s) => s.id));
      const seasons: rules.StaffSeasonRow[] = [];
      for (const s of seasonRows) {
        const bonus = await repo.economy.getItem(s.bonusItemId);
        seasons.push({
          id: s.id, name: s.name, state: rules.dropState({ ...s, endedAt: null }, now), startsAt: s.startsAt.toISOString(), endsAt: s.endsAt.toISOString(), hunt: s.hunt,
          bonus: { id: s.bonusItemId, name: bonus?.name ?? s.bonusItemId }, spots: spotCounts.get(s.id) ?? 0, fullSets: sets.get(s.id) ?? 0,
        });
      }
      noStore(reply);
      return reply.send({ drops: out, items, shops: shops.map((s) => ({ id: s.id, name: s.name })), seasons, signed: !!secret } satisfies rules.StaffDropsResponse);
    });

    // The code a staff phone shows for a rotating drop, now. A moderator at the table may show it; it is never stored.
    app.get('/api/v1/staff/drops/:id/rotating', desk, async (request, reply) => {
      const account = requireStaff(request, reply);
      if (!account) return reply;
      const drop = await repo.drops.byId(account.tenantId, param(request, 'id'));
      if (!drop || drop.kind !== 'rotating' || !secret) return fail(reply, request, 404, 'NOT_FOUND', 'No such rotating drop.');
      const now = platform.now();
      if (rules.dropState(drop, now) !== 'live') return fail(reply, request, 409, 'CONFLICT', 'This drop is not open.');
      const step = rules.rotatingStep(now);
      noStore(reply);
      const turnsAt = (step + 1) * rules.ROTATE_SECONDS * 1000;
      return reply.send({ code: rotatingCode(secret, drop.id, step), nextAt: new Date(turnsAt).toISOString(), leftMs: Math.max(0, turnsAt - now.getTime()) } satisfies rules.RotatingCode);
    });

    app.post('/api/v1/staff/drop-seasons', act, async (request, reply) => {
      const account = requireStaff(request, reply, 'admin');
      if (!account) return reply;
      const input = body(request);
      const name = cleanText(input['name'], rules.SEASON_NAME_MAX);
      if (!name) return fail(reply, request, 422, 'VALIDATION_ERROR', `A season has a name (up to ${rules.SEASON_NAME_MAX} characters).`);
      const startsAt = new Date(typeof input['startsAt'] === 'string' ? input['startsAt'] : NaN);
      const endsAt = new Date(typeof input['endsAt'] === 'string' ? input['endsAt'] : NaN);
      const now = platform.now();
      const problem = rules.seasonProblem(startsAt, endsAt, now);
      if (problem) return fail(reply, request, 422, 'VALIDATION_ERROR', problem);
      const hunt = input['hunt'] === true;
      if (hunt) {
        const zone = campusZone(account.tenantId);
        // The last moment of the week is the end's own day, so an end at midnight is the day before.
        const weekProblem = rules.huntWeekProblem(weekday(contracts.localDay(startsAt, zone)), weekday(contracts.localDay(new Date(endsAt.getTime() - 1), zone)), Math.ceil((endsAt.getTime() - startsAt.getTime()) / 86_400_000));
        if (weekProblem) return fail(reply, request, 422, 'VALIDATION_ERROR', weekProblem);
        if (await repo.drops.huntOverlaps(account.tenantId, startsAt, endsAt)) return fail(reply, request, 409, 'CONFLICT', 'Another hunt already runs that week.');
      }
      const bonus = typeof input['bonusItemId'] === 'string' ? await repo.economy.getItem(input['bonusItemId']) : null;
      if (!bonus || bonus.status !== 'active' || bonus.price !== null || (bonus.tenantId !== null && bonus.tenantId !== account.tenantId)) return fail(reply, request, 422, 'VALIDATION_ERROR', 'bonusItemId names an active item of this campus that cannot be bought.');
      const row = await repo.drops.createSeason({ tenantId: account.tenantId, name, bonusItemId: bonus.id, hunt, startsAt, endsAt, byUserId: account.userId });
      // Two requests at once: the other one's hunt is the week's.
      if (!row) return fail(reply, request, 409, 'CONFLICT', 'Another hunt already runs that week.');
      return reply.status(201).send({ id: row.id, state: rules.dropState({ ...row, endedAt: null }, now) });
    });

    app.post('/api/v1/staff/drops', act, async (request, reply) => {
      const account = requireStaff(request, reply, 'admin');
      if (!account) return reply;
      const input = body(request);
      const name = cleanText(input['name'], rules.NAME_MAX);
      const place = cleanText(input['place'], rules.PLACE_MAX);
      if (!name || !place) return fail(reply, request, 422, 'VALIDATION_ERROR', `A drop has a name (up to ${rules.NAME_MAX} characters) and a place (up to ${rules.PLACE_MAX}).`);
      const startsAt = new Date(typeof input['startsAt'] === 'string' ? input['startsAt'] : NaN);
      const endsAt = new Date(typeof input['endsAt'] === 'string' ? input['endsAt'] : NaN);
      const now = platform.now();
      const problem = rules.windowProblem(startsAt, endsAt, now);
      if (problem) return fail(reply, request, 422, 'VALIDATION_ERROR', problem);
      // The item is one that is only ever earned: a drop's item can never be bought, so its date means something.
      const item = typeof input['itemId'] === 'string' ? await repo.economy.getItem(input['itemId']) : null;
      if (!item || item.status !== 'active' || (item.tenantId !== null && item.tenantId !== account.tenantId)) return fail(reply, request, 422, 'VALIDATION_ERROR', 'itemId names an active item of this campus.');
      if (item.price !== null) return fail(reply, request, 422, 'VALIDATION_ERROR', 'A drop gives an item that cannot be bought. This one has a price.');
      let placementId: string | null = null;
      // The shop whose counter the sticker sits on: named by itself, or through its placement.
      let sponsorId: string | null = null;
      if (input['sponsorId'] !== undefined && input['sponsorId'] !== null) {
        const sponsor = typeof input['sponsorId'] === 'string' ? await repo.sponsors.getSponsor(input['sponsorId']) : null;
        if (!sponsor) return fail(reply, request, 422, 'VALIDATION_ERROR', 'sponsorId names a sponsor on record.');
        sponsorId = sponsor.id;
      }
      if (input['placementId'] !== undefined && input['placementId'] !== null) {
        const placement = typeof input['placementId'] === 'string' ? await repo.sponsors.getPlacement(input['placementId']) : null;
        // A placement with a coupon (its offer shows under the drop) or a feed card (the drop is its hint).
        if (!placement || (!placement.coupon && placement.slot !== 'feed') || (placement.tenantId !== null && placement.tenantId !== account.tenantId)) {
          return fail(reply, request, 422, 'VALIDATION_ERROR', 'placementId names a sponsor placement of this campus that has a coupon or is a feed card.');
        }
        if (sponsorId !== null && sponsorId !== placement.sponsor.id) return fail(reply, request, 422, 'VALIDATION_ERROR', 'That placement belongs to another sponsor.');
        placementId = placement.id;
        sponsorId = placement.sponsor.id;
      }
      // A hint is optional; one that is given has to be words.
      const hint = input['hint'] === undefined || input['hint'] === null || input['hint'] === '' ? null : cleanText(input['hint'], rules.HINT_MAX);
      if (input['hint'] && !hint) return fail(reply, request, 422, 'VALIDATION_ERROR', 'A hint is a line of words.');
      const kind = input['kind'] === undefined ? 'code' : input['kind'];
      if (!rules.isDropKind(kind)) return fail(reply, request, 422, 'VALIDATION_ERROR', 'kind is code, tag or rotating.');
      if (kind !== 'code' && !secret) return fail(reply, request, 503, 'INTERNAL', 'This server has no key to check taps with, so it can only make printed codes.');
      // The rare colour is a second item nobody can buy, and odds the page will show.
      let rare: { itemId: string; oneIn: number } | null = null;
      if (input['rareItemId'] !== undefined || input['rareOneIn'] !== undefined) {
        const rareItem = typeof input['rareItemId'] === 'string' ? await repo.economy.getItem(input['rareItemId']) : null;
        if (!rareItem || rareItem.id === item.id || rareItem.status !== 'active' || rareItem.price !== null || (rareItem.tenantId !== null && rareItem.tenantId !== account.tenantId)) return fail(reply, request, 422, 'VALIDATION_ERROR', 'rareItemId names another active item of this campus that cannot be bought.');
        if (!rules.validOdds(input['rareOneIn'])) return fail(reply, request, 422, 'VALIDATION_ERROR', `rareOneIn is a whole number from ${rules.RARE_MIN} to ${rules.RARE_MAX}.`);
        rare = { itemId: rareItem.id, oneIn: input['rareOneIn'] };
      }
      let seasonId: string | null = null;
      if (input['seasonId'] !== undefined && input['seasonId'] !== null) {
        const season = typeof input['seasonId'] === 'string' ? await repo.drops.seasonById(account.tenantId, input['seasonId']) : null;
        if (!season) return fail(reply, request, 422, 'VALIDATION_ERROR', 'seasonId names a season of this campus.');
        const inside = rules.inSeasonProblem({ startsAt, endsAt }, season);
        if (inside) return fail(reply, request, 422, 'VALIDATION_ERROR', inside);
        // A set is fixed once someone holds it, and once a hunt's week is counted.
        if (season.settledAt) return fail(reply, request, 409, 'CONFLICT', 'That season is over.');
        if (((await repo.drops.spotCounts([season.id])).get(season.id) ?? 0) >= rules.SEASON_SPOTS_MAX) return fail(reply, request, 409, 'CONFLICT', `A season has ${rules.SEASON_SPOTS_MAX} spots at most.`);
        if (((await repo.drops.fullSets([season.id])).get(season.id) ?? 0) > 0) return fail(reply, request, 409, 'CONFLICT', 'Someone already holds this set, so it takes no new spot.');
        seasonId = season.id;
      }
      // A code is 60 random bits; a clash with a stored one is drawn again.
      for (let tries = 0; tries < 5; tries++) {
        // The season's limits are checked again with the insert, under its lock (docs/DROPS.md §9).
        const row = await repo.drops.create({ tenantId: account.tenantId, code: rules.codeFrom(randomBytes(rules.CODE_LENGTH)), name, place, itemId: item.id, placementId, sponsorId, startsAt, endsAt, byUserId: account.userId, kind, seasonId, rareItemId: rare?.itemId ?? null, rareOneIn: rare?.oneIn ?? null, hint }, rules.SEASON_SPOTS_MAX);
        if (row === 'over') return fail(reply, request, 409, 'CONFLICT', 'That season is over.');
        if (row === 'full') return fail(reply, request, 409, 'CONFLICT', `A season has ${rules.SEASON_SPOTS_MAX} spots at most.`);
        if (row === 'held') return fail(reply, request, 409, 'CONFLICT', 'Someone already holds this set, so it takes no new spot.');
        if (row) return reply.status(201).send({ id: row.id, code: row.code, path: `/d/${row.code}`, state: rules.dropState(row, now), kind, ...(kind === 'tag' ? { tagTemplate: rules.tagTemplate(platform.siteUrl, row.code) } : {}) });
      }
      return fail(reply, request, 409, 'CONFLICT', "Couldn't make a code. Try again.");
    });

    app.post('/api/v1/staff/drops/:id/end', act, async (request, reply) => {
      const account = requireStaff(request, reply, 'admin');
      if (!account) return reply;
      const id = param(request, 'id');
      if (!(await repo.drops.byId(account.tenantId, id))) return fail(reply, request, 404, 'NOT_FOUND', 'No such drop.');
      const now = platform.now();
      const paid = await repo.drops.end({ tenantId: account.tenantId, id, byUserId: account.userId, now });
      if (!paid) return fail(reply, request, 409, 'CONFLICT', 'It has already ended.');
      // Sets this finished are counted like a set finished by a claim: real accounts only.
      for (const userId of paid) {
        if (!(await repo.accounts.isSynthetic(userId))) await repo.growth.count(contracts.localDay(now, campusZone(account.tenantId)), account.tenantId, DROPS_METRIC, 'set');
      }
      return reply.send({ state: 'ended' });
    });
  };
}
