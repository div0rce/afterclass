// Characters (docs/CHARACTER.md) against a real Postgres and the real app: everyone has one, only a real one
// can be saved, and the icons it took the place of are put away without anything being lost.
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { character, type platform } from '@quad/core';
import { call, give, makeWorld, platformRepo, prisma, reset, seedWorld, signIn, useGameHost, type Player, type World } from './harness.js';

useGameHost();

let world: World;
let ana: Player;
let ben: Player;
beforeEach(async () => {
  await world?.app.close();
  await reset();
  await seedWorld();
  world = await makeWorld();
  ana = await signIn(world, 'ana');
  ben = await signIn(world, 'ben');
});
afterAll(async () => {
  await world?.app.close();
  await prisma.$disconnect();
});

type Account = Extract<platform.AccountResponse, { authenticated: true }>;
const account = async (p: Player): Promise<Account> => (await call<Account>(world, p, 'GET', '/api/v1/account')).body;
const seenBy = async (p: Player, handle: string): Promise<platform.PlayerCard> => (await call<platform.PlayerProfile>(world, p, 'GET', `/api/v1/players/${handle}`)).body.card;
const save = (p: Player | null, body: unknown) => call<platform.SaveCharacter>(world, p, 'PUT', '/api/v1/account/character', body);
const stored = async (p: Player): Promise<string | null> => (await prisma.user.findUniqueOrThrow({ where: { id: p.userId }, select: { look: true } })).look;
const MADE = character.STARTERS[2]!;

describe('a character', () => {
  it('is there for a player who never made one, the same every time and for everybody', async () => {
    const mine = await account(ana);
    expect(character.isLook(mine.card.look)).toBe(true);
    expect(mine.characterMade).toBe(false);
    expect((await account(ana)).card.look).toBe(mine.card.look);
    expect((await seenBy(ben, 'ana')).look).toBe(mine.card.look);
    // It is the one their name gives, the same one first run drew while they typed it.
    expect(mine.card.look).toBe(character.called('ana'));
    // It is worked out, not stored: nothing says they picked it.
    expect(await stored(ana)).toBeNull();
  });

  it('is what the player saved, for everyone who sees them, from then on', async () => {
    const res = await save(ana, { look: MADE });
    expect(res.status, res.raw).toBe(200);
    expect(res.body).toEqual({ look: MADE });
    expect(await account(ana)).toMatchObject({ characterMade: true, card: { handle: 'ana', look: MADE } });
    expect(await seenBy(ben, 'ana')).toEqual({ handle: 'ana', look: MADE });
    expect((await account(ben)).characterMade).toBe(false);

    const next = character.encode({ ...character.parse(MADE)!, tile: 7 });
    expect((await save(ana, { look: next })).body).toEqual({ look: next });
    expect((await seenBy(ben, 'ana')).look).toBe(next);
  });

  it('is only ever one the art can draw', async () => {
    const wrong: unknown[] = [undefined, null, 7, true, [MADE], { look: MADE }, '', 'hello', MADE.slice(1), `${MADE}0`, `2${MADE.slice(1)}`, `${MADE.slice(0, -1)}Z`, ` ${MADE.slice(1)}`, `${MADE.slice(0, 10)}<${MADE.slice(11)}`, 'x'.repeat(5000)];
    for (const look of wrong) expect((await save(ana, { look })).status, JSON.stringify(look)).toBe(422);
    for (const body of [undefined, {}, [], 'look']) expect([400, 415, 422], JSON.stringify(body)).toContain((await save(ana, body)).status);
    expect(await stored(ana)).toBeNull();
  });

  it('needs an account, and can be saved only so many times an hour', async () => {
    expect((await save(null, { look: MADE })).status).toBe(401);
    let last = 0;
    for (let i = 0; i < 61; i++) last = (await save(ana, { look: MADE })).status;
    expect(last).toBe(429);
    expect((await save(ben, { look: MADE })).status).toBe(200);
  });

  it('falls back to a starting one when what is stored is no longer a character', async () => {
    await prisma.user.update({ where: { id: ana.userId }, data: { look: 'not a look' } });
    const mine = await account(ana);
    expect(mine.card.look).toBe(character.called('ana'));
    expect(mine.characterMade).toBe(false);
  });

  it('goes with the account when it is deleted', async () => {
    await save(ana, { look: MADE });
    await prisma.user.update({ where: { id: ana.userId }, data: { status: 'deleted' } });
    // A save that was on its way when the account went writes nothing back.
    await platformRepo.accounts.saveLook(ana.userId, character.STARTERS[5]!);
    expect(await stored(ana)).toBe(MADE);
  });
});

describe('the icons a character took the place of', () => {
  const ART = { type: 'pixels', palette: ['#ffd635'], rows: ['0'] };
  beforeEach(async () => {
    // Somebody bought one and was wearing it when characters arrived.
    await platformRepo.economy.syncCatalog([
      { id: 'hat', kind: 'avatar', name: 'Hat', rarity: 'common', price: 100, art: ART },
      { id: 'flag', kind: 'banner', name: 'Flag', rarity: 'common', price: 100, art: ART },
    ]);
    await platformRepo.economy.grant(ana.userId, 'hat', 'purchase', 'before');
    await prisma.equippedItem.create({ data: { userId: ana.userId, slot: 'avatar', itemId: 'hat' } });
    await give(ben, 500);
  });

  it('are not sold, shown, worn or traded', async () => {
    const shop = await call<platform.ShopResponse>(world, ben, 'GET', '/api/v1/shop');
    expect(shop.body.items.map((i) => i.id)).toEqual(['flag']);
    expect((await call(world, ben, 'POST', '/api/v1/shop/hat/buy', undefined, { 'idempotency-key': 'k1' })).status).toBe(410);
    expect((await prisma.wallet.findUniqueOrThrow({ where: { userId: ben.userId } })).balance).toBe(500);

    const locker = (await call<platform.LockerResponse>(world, ana, 'GET', '/api/v1/locker')).body;
    expect(Object.values(locker.items).flat()).toEqual([]);
    expect(locker.equipped).toEqual({});
    expect((await call(world, ana, 'PUT', '/api/v1/locker/equipped/avatar', { itemId: 'hat' })).status).toBe(404);
    expect((await call(world, ana, 'POST', '/api/v1/market/listings', { itemId: 'hat', price: 100 })).status).toBeGreaterThanOrEqual(400);
    expect((await call(world, ana, 'POST', '/api/v1/workshop', { kind: 'avatar', name: 'Sun', price: 100, art: ART })).status).toBe(422);
    expect(await seenBy(ben, 'ana')).toEqual({ handle: 'ana', look: character.called('ana') });
  });

  it('are kept: the item, who owns it and who was wearing it', async () => {
    await save(ana, { look: MADE });
    expect(await prisma.item.findUniqueOrThrow({ where: { id: 'hat' }, select: { status: true, art: true } })).toEqual({ status: 'active', art: ART });
    expect(await prisma.inventoryItem.count({ where: { userId: ana.userId, itemId: 'hat' } })).toBe(1);
    expect(await prisma.equippedItem.findMany({ where: { userId: ana.userId }, select: { slot: true, itemId: true } })).toEqual([{ slot: 'avatar', itemId: 'hat' }]);
  });
});
