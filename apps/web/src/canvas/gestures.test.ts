import { describe, it, expect } from 'vitest';
import { PAN_SLACK, clampAxis, crispCell, fitCell, maxZoom, pinchScale, restAt, tagSpot } from './gestures';

describe('pinchScale', () => {
  it('scales by the finger-distance ratio, clamped', () => {
    expect(pinchScale(2, 80, 40, 1, 8)).toBe(4); // fingers spread 2× → zoom in 2×
    expect(pinchScale(2, 20, 40, 1, 8)).toBe(1); // fingers together → zoom out, clamped to min
    expect(pinchScale(6, 160, 40, 1, 8)).toBe(8); // 4× → clamped to max
  });

  it('holds scale when the previous distance is unknown', () => {
    expect(pinchScale(3, 100, 0, 1, 8)).toBe(3);
  });
});

describe('fitCell', () => {
  const phone = { top: 52, right: 0, bottom: 54 }; // HUD row above, zoom row below
  const size = (w: number, h: number, pads = phone): number => Math.round(fitCell(w, h, 256, 256, pads) * 256);

  it('takes the whole stage when the controls fit around the board anyway', () => {
    expect(size(390, 500)).toBe(390); // width-bound, with a row to spare above and below
    expect(size(1084, 838, { top: 0, right: 0, bottom: 0 })).toBe(838);
  });

  it('gives up a little size to rest clear of every control', () => {
    expect(size(390, 456)).toBe(350); // 456 - 52 - 54
    expect(size(367, 331, { top: 0, right: 54, bottom: 0 })).toBe(313); // a rail's zoom column
  });

  it('clears only the top row when clearing both would cost too much', () => {
    expect(size(375, 393)).toBe(341); // 393 - 52; both rows would leave 287 (77%)
  });

  it('keeps its full size on a stage too squat to clear anything cheaply', () => {
    expect(size(375, 300)).toBe(300);
  });
});

describe('restAt', () => {
  it('centers a board that has room to spare', () => {
    expect(restAt(500, 300)).toBe(100);
    expect(restAt(500, 300, 50, 50)).toBe(100); // the controls fit in the margins anyway
  });

  it('moves off center only as far as the controls need', () => {
    expect(restAt(500, 400, 80, 0)).toBe(80); // clear of the top strip
    expect(restAt(500, 400, 0, 80)).toBe(20); // clear of the bottom strip
    expect(restAt(500, 390, 54, 56)).toBe(54); // exactly enough room for both
  });

  it('clears the leading controls first when there is not room for both', () => {
    expect(restAt(500, 440, 54, 56)).toBe(54);
    expect(restAt(500, 480, 54, 56)).toBe(20); // as far down as it goes without leaving the stage
    expect(restAt(500, 500, 54, 56)).toBe(0);
  });
});

describe('clampAxis', () => {
  it('pins a board that fits to its resting place, whatever the drag', () => {
    expect(clampAxis(50, 500, 300, 100, 1)).toBe(0);
    expect(clampAxis(-80, 500, 300, 100, 1.5)).toBe(-75); // still fits: stays centered as it grows
  });

  it('lets a bigger board be dragged just past each edge, so nothing hides under a control', () => {
    // 300 wide at 4x = 1200 on a 500 stage, resting at 100: the left edge may sit PAN_SLACK inside.
    expect(clampAxis(999, 500, 300, 100, 4)).toBe(PAN_SLACK - 100);
    expect(clampAxis(-999, 500, 300, 100, 4)).toBe(500 - 1200 - PAN_SLACK - 100);
    expect(clampAxis(-400, 500, 300, 100, 4)).toBe(-400); // in range: untouched
  });
});

describe('maxZoom', () => {
  it('never stops short of a 40px cell, however small the fitted cell is', () => {
    expect(maxZoom(5)).toBe(8); // a desk: 8× of a 5px cell is already 40px
    expect(maxZoom(10)).toBe(8); // never less than the 8× every board gets
    expect(maxZoom(1.5) * 1.5).toBeCloseTo(40); // a phone: deep enough for a thumb
    expect(maxZoom(0)).toBe(8); // nothing fitted yet
  });
});

describe('crispCell', () => {
  it('gives a cell a whole number of the pixels the screen really has', () => {
    for (const dpr of [1, 2, 3]) expect((crispCell(9.7, dpr) * dpr) % 1).toBeCloseTo(0);
    expect(crispCell(9.7, 1)).toBe(9);
    expect(crispCell(9.7, 3)).toBeCloseTo(29 / 3); // a sharp phone gives up a third of a pixel, not most of one
  });

  it('leaves a tiny cell alone: rounding it down would shrink the whole board', () => {
    expect(crispCell(2.9, 1)).toBe(2.9);
  });
});

describe('tagSpot', () => {
  const pads = { top: 60, bottom: 56, left: 0, right: 0 };
  const cell = (middle: number, top: number, height = 28) => ({ middle, top, height });

  it('stands above the pixel, clear of the finger, when there is room for a story', () => {
    expect(tagSpot(cell(201, 300), 402, 634, pads)).toMatchObject({ side: 'above', edge: 288, left: 77, width: 248, tail: 124, brief: false });
  });

  it('goes below a pixel near the top, and stays out from under the keys at the foot', () => {
    const spot = tagSpot(cell(201, 90), 402, 634, pads)!;
    expect(spot).toMatchObject({ side: 'below', edge: 130, brief: false });
    expect(spot.edge + spot.maxHeight).toBeLessThanOrEqual(634 - pads.bottom);
  });

  it('never leaves the screen at the sides, and its pointer still finds the pixel', () => {
    const first = tagSpot(cell(14, 300), 402, 634, pads)!;
    const last = tagSpot(cell(390, 300), 402, 634, pads)!;
    expect(first.left).toBe(12);
    expect(last.left + last.width).toBe(402 - 12);
    expect(first.left + first.tail).toBe(32); // as near as a tag with round corners can point
    expect(last.left + last.tail).toBe(370);
  });

  it('stands clear of the whole block a power-up would paint', () => {
    expect(tagSpot(cell(201, 300, 84), 402, 634, pads)!.edge).toBe(288);
    expect(tagSpot(cell(201, 90, 84), 402, 634, pads)!.edge).toBe(90 + 84 + 12);
  });

  it('keeps to one line where neither side has room for more', () => {
    expect(tagSpot(cell(150, 110), 300, 240, pads)!.brief).toBe(true);
  });

  it('is gone with a pixel that has been dragged off the board', () => {
    expect(tagSpot(cell(-20, 300), 402, 634, pads)).toBeNull();
    expect(tagSpot(cell(201, 700), 402, 634, pads)).toBeNull();
  });
});
