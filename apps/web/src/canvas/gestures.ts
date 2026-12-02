// apps/web — pure viewport math for the canvas: where the board rests on its stage, how far it can
// be panned, and how a pinch scales it. The zoom math itself (zoomAt/clampScale) lives in @quad/render.

import { clampScale } from '@quad/render';

/** Next zoom scale for a pinch: current scale × the finger-distance ratio, clamped. The caller then
 *  re-anchors the viewport around the pinch midpoint (zoomAt). */
export function pinchScale(currentScale: number, dist: number, prevDist: number, minScale: number, maxScale: number): number {
  const ratio = prevDist > 0 ? dist / prevDist : 1;
  return clampScale(currentScale * ratio, minScale, maxScale);
}

/** The deepest zoom for a board whose fitted cell is `fitCell` CSS px: at least 8×, and always far
 *  enough that one cell is a comfortable 40px target. A 256-wide board fits a phone at ~1.5px a
 *  cell, where a flat 8× cap would stop at 12px — too small to hit with a thumb. */
export function maxZoom(fitCell: number): number {
  return fitCell > 0 ? Math.max(8, 40 / fitCell) : 8;
}

/** How far past the stage's edge a zoomed-in board may be dragged, so no cell is ever stuck under a
 *  control that floats over the board. */
export const PAN_SLACK = 56;

/** The most of its size a fitted board gives up to rest clear of the controls around it. */
export const FIT_GIVE = 0.12;

/** The strips of floating controls along a stage's edges, in px. */
export interface Pads {
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

/**
 * The cell size that fits a `cols`×`rows` board on the stage. The board rests clear of every control
 * strip when that costs it little (FIT_GIVE), else of the top one alone, else it takes the whole
 * stage and the controls sit over its edges (zoomed in, it can be dragged clear of them: PAN_SLACK).
 */
export function fitCell(stageW: number, stageH: number, cols: number, rows: number, pads: Pads): number {
  const fit = (w: number, h: number): number => Math.max(0, Math.min(w / cols, h / rows));
  const full = fit(stageW, stageH);
  const clear = [fit(stageW - pads.right, stageH - pads.top - pads.bottom), fit(stageW, stageH - pads.top)];
  return clear.find((cell) => cell >= full * (1 - FIT_GIVE)) ?? full;
}

/** Where a board `size` long rests on a `stage`-long axis it fits on: centered, but clear of the
 *  controls at either end (`lead`, `trail`) while there is room for that — the leading end first. */
export function restAt(stage: number, size: number, lead = 0, trail = 0): number {
  const hi = stage - size - trail;
  return lead <= hi ? Math.min(hi, Math.max(lead, (stage - size) / 2)) : Math.max(0, Math.min(lead, stage - size));
}

/**
 * Clamp one axis of the pan. `base` is where the board rests at scale 1 and `offset` the pan from
 * there. A board that fits the stage is pinned to its resting place (nothing to pan); a bigger one
 * always covers the stage, give or take PAN_SLACK.
 */
export function clampAxis(offset: number, stage: number, content: number, base: number, scale: number, lead = 0, trail = 0): number {
  const scaled = content * scale;
  if (scaled <= stage) return restAt(stage, scaled, lead, trail) - base;
  return Math.min(PAN_SLACK - base, Math.max(stage - scaled - PAN_SLACK - base, offset));
}
