import { describe, it, expect } from 'vitest';
import { PAN_SLACK, clampAxis, fitCell, maxZoom, pinchScale, restAt } from './gestures';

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
