import { gameplay } from '@quad/core';
import { describe, expect, it } from 'vitest';
import { realWar } from './war-replay';

const WAR: gameplay.WarReplay = { width: 2, height: 2, colors: ['#F4F4F4', '#ff8000', '#0000ff'], board: [0, 1, 0, 2], placements: [0, 1, 1, 2, 0, 2, 2, 1] };
const BLANK = 0xfff4f4f4, ORANGE = 0xff0080ff, BLUE = 0xffff0000;
const { WAR_HOLD_MS: HOLD, WAR_PLAY_MS: PLAY } = gameplay;

describe("the campus's own war on the stage", () => {
  it('opens on the board before the placements, puts each one down in turn, and starts over', () => {
    const war = realWar(WAR);
    expect(war.count).toBe(4);
    expect([...war.pixels]).toEqual([BLANK, ORANGE, BLANK, BLUE]);
    war.show(PLAY / 4);
    expect([...war.pixels]).toEqual([ORANGE, ORANGE, BLANK, BLUE]);
    war.show((PLAY * 3) / 4);
    expect([...war.pixels]).toEqual([BLUE, BLUE, BLANK, BLUE]);
    war.show(PLAY + HOLD - 1);
    expect([...war.pixels]).toEqual([BLUE, BLUE, ORANGE, BLUE]);
    war.show(PLAY + HOLD);
    expect([...war.pixels]).toEqual([BLANK, ORANGE, BLANK, BLUE]);
  });

  it('stands on the board as it is today for a player who asked for less motion', () => {
    const war = realWar(WAR);
    war.finish();
    expect([...war.pixels]).toEqual([BLUE, BLUE, ORANGE, BLUE]);
  });
});
