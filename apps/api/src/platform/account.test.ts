// The signed-in player's own answer (docs/CHARACTER.md §1). It is put together from several reads, so
// what has to agree is taken from one of them.
import { describe, expect, it } from 'vitest';
import { character } from '@quad/core';
import type { domain } from '@quad/core';
import { accountResponse } from './account.js';
import type { Platform } from './platform.js';

const OLD = character.STARTERS[0]!;
const NEW = character.STARTERS[5]!;
const ACCOUNT = { userId: 'u1', tenantId: 't1', role: 'player' } as unknown as domain.Account;

/** A platform whose account row and player card were read on two sides of a save. */
const between = (row: { look: string; characterMade: boolean }, cardLook: string, resale = { on: 0, gate: false }): Platform =>
  ({
    rewards: { market: { open: resale.on } },
    repo: {
      accounts: {
        get: async () => ({ userId: 'u1', handle: 'ana', joinedAt: new Date(0), ...row }),
        cards: async () => new Map([['u1', { userId: 'u1', handle: 'ana', displayName: null, look: cardLook, frame: null, banner: null, title: null, guild: null }]]),
      },
      economy: { wallet: async () => ({ balance: 0 }) },
      moneyGates: { isOpen: async () => resale.gate },
      progress: { unreadCount: async () => 0 },
    },
  }) as unknown as Platform;

describe('your own account, asked for while a character is being saved', () => {
  it('never says "made" beside the look from before the save, or the other way around', async () => {
    expect(await accountResponse(between({ look: NEW, characterMade: true }, OLD), ACCOUNT)).toMatchObject({ characterMade: true, card: { handle: 'ana', look: NEW } });
    expect(await accountResponse(between({ look: OLD, characterMade: false }, NEW), ACCOUNT)).toMatchObject({ characterMade: false, card: { handle: 'ana', look: OLD } });
  });
});

describe('the resale counter of the shop (docs/FRONTEND.md, the shop)', () => {
  it('is told only while players can sell to each other: switched on, and its money gate open', async () => {
    const told = async (on: number, gate: boolean): Promise<unknown> => (await accountResponse(between({ look: NEW, characterMade: true }, NEW, { on, gate }), ACCOUNT) as { market?: unknown }).market;
    expect(await told(1, true)).toBe(true);
    expect(await told(1, false)).toBeUndefined();
    expect(await told(0, true)).toBeUndefined();
  });
});
