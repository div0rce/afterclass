// Fitting a photo behind the oval (docs/CHARACTER.md §4a): however it is dragged or zoomed, the frame is
// full of photo, so nothing but the photo is ever read.
import { describe, expect, it } from 'vitest';
import { CLOSEST, moved, opened, widest, zoomed, type Size, type View } from './selfie-fit';
import { PHOTO } from './selfie-read';

const PHOTOS: readonly Size[] = [{ width: 900, height: 1200 }, { width: 1200, height: 675 }, { width: 500, height: 1200 }, { width: 60, height: 60 }];

function covers(view: View, photo: Size): void {
  expect(view.x).toBeLessThanOrEqual(1e-9);
  expect(view.y).toBeLessThanOrEqual(1e-9);
  expect(view.x + photo.width * view.scale).toBeGreaterThanOrEqual(PHOTO.width - 1e-9);
  expect(view.y + photo.height * view.scale).toBeGreaterThanOrEqual(PHOTO.height - 1e-9);
}

describe('a photo behind the oval', () => {
  it('opens all the way out, in the middle, with no gap at an edge', () => {
    for (const photo of PHOTOS) {
      const view = opened(photo);
      covers(view, photo);
      expect(view.scale).toBe(widest(photo));
      expect(view.x + (photo.width * view.scale) / 2).toBeCloseTo(PHOTO.width / 2);
      expect(view.y + (photo.height * view.scale) / 2).toBeCloseTo(PHOTO.height / 2);
    }
  });

  it('covers the frame wherever it is dragged and however it is zoomed', () => {
    for (const photo of PHOTOS) {
      let view = opened(photo);
      [[900, 0], [-3000, 40], [12, -900], [-7, 2000]].forEach(([dx, dy], i) => {
        view = moved(zoomed(view, photo, widest(photo) * (i * 2 + 0.5)), photo, dx!, dy!);
        covers(view, photo);
      });
    }
  });

  it('zooms no further than it says, in or out', () => {
    for (const photo of PHOTOS) {
      expect(zoomed(opened(photo), photo, 1e6).scale).toBeCloseTo(widest(photo) * CLOSEST);
      expect(zoomed(opened(photo), photo, 0).scale).toBe(widest(photo));
    }
  });

  it('zooms around the middle of the oval, so a face that is in it stays in it', () => {
    const photo = PHOTOS[0]!;
    const before = zoomed(opened(photo), photo, widest(photo) * 2);
    const after = zoomed(before, photo, before.scale * 1.5);
    for (const [axis, at] of [['x', PHOTO.x], ['y', PHOTO.y]] as const) expect((at - after[axis]) / after.scale).toBeCloseTo((at - before[axis]) / before.scale);
  });
});
