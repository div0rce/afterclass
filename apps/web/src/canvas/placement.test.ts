import { describe, it, expect } from 'vitest';
import { cellFromPoint, moveCell, placeState, placementIntentIsSettled, placementStatusMessage } from './placement';

const rect = { left: 0, top: 0, width: 100, height: 100 };

describe('cellFromPoint', () => {
  it('maps a point to the right cell on a 10x10 grid', () => {
    expect(cellFromPoint(rect, 5, 5, 10, 10)).toEqual({ x: 0, y: 0 });
    expect(cellFromPoint(rect, 95, 95, 10, 10)).toEqual({ x: 9, y: 9 });
    expect(cellFromPoint(rect, 55, 25, 10, 10)).toEqual({ x: 5, y: 2 });
  });

  it('honors the rect offset (canvas not at origin)', () => {
    expect(cellFromPoint({ left: 50, top: 20, width: 100, height: 100 }, 55, 25, 10, 10)).toEqual({ x: 0, y: 0 });
  });

  it('returns null outside the grid or for a zero-size rect', () => {
    expect(cellFromPoint(rect, -1, 5, 10, 10)).toBeNull();
    expect(cellFromPoint(rect, 5, 101, 10, 10)).toBeNull();
    expect(cellFromPoint({ left: 0, top: 0, width: 0, height: 100 }, 5, 5, 10, 10)).toBeNull();
  });
});

describe('moveCell', () => {
  it('moves one cell in each arrow direction', () => {
    expect(moveCell({ x: 2, y: 2 }, 'ArrowLeft', 5, 5)).toEqual({ x: 1, y: 2 });
    expect(moveCell({ x: 2, y: 2 }, 'ArrowRight', 5, 5)).toEqual({ x: 3, y: 2 });
    expect(moveCell({ x: 2, y: 2 }, 'ArrowUp', 5, 5)).toEqual({ x: 2, y: 1 });
    expect(moveCell({ x: 2, y: 2 }, 'ArrowDown', 5, 5)).toEqual({ x: 2, y: 3 });
  });

  it('clamps movement at every grid edge', () => {
    expect(moveCell({ x: 0, y: 0 }, 'ArrowLeft', 5, 5)).toEqual({ x: 0, y: 0 });
    expect(moveCell({ x: 0, y: 0 }, 'ArrowUp', 5, 5)).toEqual({ x: 0, y: 0 });
    expect(moveCell({ x: 4, y: 4 }, 'ArrowRight', 5, 5)).toEqual({ x: 4, y: 4 });
    expect(moveCell({ x: 4, y: 4 }, 'ArrowDown', 5, 5)).toEqual({ x: 4, y: 4 });
  });
});

describe('placementStatusMessage', () => {
  it('maps success and auth/permission states', () => {
    expect(placementStatusMessage(201)).toMatch(/placed/i);
    expect(placementStatusMessage(401)).toMatch(/sign in/i);
    expect(placementStatusMessage(403)).toMatch(/not allowed/i);
    expect(placementStatusMessage(404)).toMatch(/no active canvas/i);
  });

  it('distinguishes cooldown from rate limiting on 429', () => {
    expect(placementStatusMessage(429, 'COOLDOWN_ACTIVE')).toMatch(/cooldown/i);
    expect(placementStatusMessage(429, 'RATE_LIMITED')).toMatch(/slow down|too many/i);
  });

  it('falls back to the server message then a generic message', () => {
    expect(placementStatusMessage(422, undefined, 'Color is not in the tenant palette.')).toMatch(/palette/);
    expect(placementStatusMessage(500)).toMatch(/could not place/i);
  });
});

describe('placementIntentIsSettled', () => {
  it('retains the idempotency key for ambiguous failures and malformed success bodies', () => {
    expect(placementIntentIsSettled(500, false)).toBe(false);
    expect(placementIntentIsSettled(201, false)).toBe(false);
    expect(placementIntentIsSettled(201, true)).toBe(true);
    expect(placementIntentIsSettled(422, false)).toBe(true);
  });
});

describe('placeState', () => {
  const ready = { load: 'ready', signedOut: false, submitting: false, cooldownMs: 0, hasCell: true, hasColor: true } as const;

  it('walks the journey in order: a color, a pixel, then the press', () => {
    expect(placeState({ ...ready, hasColor: false, hasCell: false })).toBe('pick-color');
    expect(placeState({ ...ready, hasCell: false })).toBe('pick-pixel');
    expect(placeState(ready)).toBe('ready');
  });

  it('lets nothing through while the board is down, the player is a visitor, or the cooldown runs', () => {
    expect(placeState({ ...ready, load: 'loading' })).toBe('loading');
    expect(placeState({ ...ready, load: 'error' })).toBe('offline');
    expect(placeState({ ...ready, signedOut: true })).toBe('signin');
    expect(placeState({ ...ready, submitting: true })).toBe('placing');
    expect(placeState({ ...ready, cooldownMs: 1 })).toBe('cooldown');
  });

  it('holds back a press the screen knows would be refused (a shielded cell, a full battery)', () => {
    expect(placeState({ ...ready, blocked: true })).toBe('blocked');
    expect(placeState({ ...ready, blocked: true, hasCell: false })).toBe('pick-pixel'); // nothing to block yet
  });
});
