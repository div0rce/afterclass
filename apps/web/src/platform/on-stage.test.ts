// Who stands on the arcade's stage and what they say (on-stage.ts). The character is there always: with no
// note, over any game, while the account is read, and as a stand-in for a visitor.
import type { platform } from '@quad/core';
import { describe, expect, it } from 'vitest';
import { placesOf, stand, type Who } from './on-stage';

const spot: platform.PulseSpot = { x: 10, y: 20, w: 8, h: 8, cells: 5, painters: 2, latestAt: 0 };
const PLAY: platform.NextCard = { kind: 'play_quad' };
const LOST: platform.NextCard = { kind: 'territory', cells: 12 };
const PULSE: platform.NextCard = { kind: 'territory', cells: 12, pulse: { regions: [spot], more: 7 } };
const NO_PLACES: platform.NextCard = { kind: 'territory', cells: 12, pulse: { regions: [], more: 0 } };
const SPONSOR: platform.NextCard = { kind: 'sponsor_offer', id: 'p1', sponsor: 'A shop', text: 'Coffee till late.', href: '/api/v1/slots/click/p1' };
const PLUS: platform.NextCard = { kind: 'plus_offer' };
const STORE: platform.NextCard = { kind: 'store_offer' };
const GAME: platform.NextCard = { kind: 'play_game', game: 'bus', name: 'Last Bus', line: "You haven't caught today's bus.", key: "Play today's", href: '/bus?run=today' };
const CARDS = [null, PLAY, LOST, PULSE, NO_PLACES, SPONSOR, PLUS, STORE, GAME] as const;
const WHO: readonly Who[] = ['in', 'out', 'loading'];

describe('who stands on the stage', () => {
  it('is somebody for every visit with a game on the stage, whatever the note', () => {
    for (const who of WHO) for (const hint of [true, false]) for (const card of CARDS) for (const quad of [true, false]) {
      expect(stand({ stage: true, who, hint, card, quad }).figure, `${who} ${String(hint)} ${card?.kind ?? 'no note'}`).not.toBeNull();
    }
  });

  it('is the player once they are known, and a stand-in for a visitor', () => {
    expect(stand({ stage: true, who: 'in', card: null, quad: true }).figure).toBe('you');
    expect(stand({ stage: true, who: 'out', card: null, quad: true }).figure).toBe('nobody');
    // A visitor's first paint already has the stand-in: nothing tells the server a player is coming.
    expect(stand({ stage: true, who: 'loading', hint: false, card: null, quad: true }).figure).toBe('nobody');
    // A session came with the request: the place is kept, and no stranger is shown in it meanwhile.
    expect(stand({ stage: true, who: 'loading', hint: true, card: null, quad: true }).figure).toBe('wait');
    // The session turned out to be nobody's: the stand-in after all.
    expect(stand({ stage: true, who: 'out', hint: true, card: null, quad: true }).figure).toBe('nobody');
  });

  it('idles with nothing to say', () => {
    for (const who of WHO) expect(stand({ stage: true, who, card: null, quad: true })).toMatchObject({ says: null, off: null });
  });

  it('never speaks for a visitor, or before the player is known', () => {
    for (const card of CARDS) {
      expect(stand({ stage: true, who: 'out', card, quad: true })).toEqual({ figure: 'nobody', says: null, off: null });
      expect(stand({ stage: true, who: 'loading', hint: true, card, quad: true })).toEqual({ figure: 'wait', says: null, off: null });
    }
  });

  it('says the note from the stage, over any game', () => {
    for (const card of [PLAY, LOST, NO_PLACES, PLUS, STORE, GAME]) {
      expect(stand({ stage: true, who: 'in', card, quad: true })).toEqual({ figure: 'you', says: card, off: null });
    }
  });

  it('keeps the places of Quad Pulse by the stage, each its own link', () => {
    expect(stand({ stage: true, who: 'in', card: PULSE, quad: true })).toEqual({ figure: 'you', says: PULSE, off: 'places' });
    expect(placesOf(PULSE)?.regions).toHaveLength(1);
    expect(placesOf(NO_PLACES)).toBeNull();
    expect(placesOf(LOST)).toBeNull();
    expect(placesOf(null)).toBeNull();
  });

  it("leaves a sponsor's line on its labelled ticket, never in the character's mouth", () => {
    expect(stand({ stage: true, who: 'in', card: SPONSOR, quad: true })).toEqual({ figure: 'you', says: null, off: 'ticket' });
    expect(stand({ stage: false, who: 'in', card: SPONSOR, quad: true })).toEqual({ figure: null, says: null, off: 'ticket' });
  });

  it('says nothing about Quad with nowhere to send the player', () => {
    for (const card of [PLAY, LOST, PULSE]) {
      expect(stand({ stage: true, who: 'in', card, quad: false })).toEqual({ figure: 'you', says: null, off: null });
      expect(stand({ stage: false, who: 'in', card, quad: false })).toEqual({ figure: null, says: null, off: null });
    }
    // An offer has its own page to go to, and a next step in another game has that game.
    expect(stand({ stage: true, who: 'in', card: PLUS, quad: false }).says).toBe(PLUS);
    expect(stand({ stage: true, who: 'in', card: GAME, quad: false })).toEqual({ figure: 'you', says: GAME, off: null });
    expect(stand({ stage: false, who: 'in', card: GAME, quad: false })).toEqual({ figure: null, says: null, off: 'band' });
  });

  it('falls back to the band where no game is on a stage', () => {
    for (const card of [PLAY, LOST, PULSE, PLUS, STORE, GAME]) {
      expect(stand({ stage: false, who: 'in', card, quad: true })).toEqual({ figure: null, says: null, off: 'band' });
    }
    expect(stand({ stage: false, who: 'in', card: null, quad: true })).toEqual({ figure: null, says: null, off: null });
    expect(stand({ stage: false, who: 'out', card: PLAY, quad: true })).toEqual({ figure: null, says: null, off: null });
  });
});
