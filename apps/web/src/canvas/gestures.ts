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

/** A fitted cell in whole pixels of the screen itself, so every cell of the board is the same size and
 *  none blurs. A tiny one keeps its fraction: rounding it down would cost a phone a third of its board. */
export function crispCell(cell: number, dpr: number): number {
  return cell >= 3 ? Math.floor(cell * dpr) / dpr : cell;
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

/** Where the tag of a picked cell stands on the stage, in stage px. */
export interface TagSpot {
  readonly side: 'above' | 'below';
  readonly left: number;
  readonly width: number;
  /** How far along the tag its pointer sits, so it always points at the cell. */
  readonly tail: number;
  /** The tag's near edge: its bottom when it stands above the cell, its top when below. */
  readonly edge: number;
  readonly maxHeight: number;
  /** Too little room for a story: the tag keeps to its one line, the color and the place. */
  readonly brief: boolean;
}

const TAG_WIDTH = 248;
const TAG_GAP = 12; // room for the reticle's ring and the tag's pointer
const TAG_MARGIN = 12;
/** Enough for a heading and three rows of history: with this much room above the cell, the tag stands
 *  there, clear of the finger that asked for it. */
const TAG_ROOM = 168;
const TAG_MAX = 202; // a longer story stops half-way through a row, so it reads as one that scrolls
/** The least that shows a whole row of it. */
const TAG_LEAST = 96;

/** Stand a picked cell's tag beside it (or beside the block a power-up would paint): above when there
 *  is room, else on the side with more, never under the controls at either end of the stage. Null once
 *  the cell has left the stage. */
export function tagSpot(cell: { readonly middle: number; readonly top: number; readonly height: number }, stageW: number, stageH: number, pads: Pads): TagSpot | null {
  const { middle } = cell;
  if (middle < 0 || middle > stageW || cell.top + cell.height < 0 || cell.top > stageH) return null;
  const width = Math.min(TAG_WIDTH, stageW - 2 * TAG_MARGIN);
  const left = Math.min(stageW - TAG_MARGIN - width, Math.max(TAG_MARGIN, middle - width / 2));
  const above = cell.top - TAG_GAP - pads.top;
  const below = stageH - pads.bottom - (cell.top + cell.height) - TAG_GAP;
  const side = above >= TAG_ROOM || above >= below ? 'above' : 'below';
  const room = side === 'above' ? above : below;
  return {
    side,
    left,
    width,
    tail: Math.min(width - 20, Math.max(20, middle - left)),
    edge: side === 'above' ? cell.top - TAG_GAP : cell.top + cell.height + TAG_GAP,
    maxHeight: Math.max(TAG_LEAST, Math.min(TAG_MAX, room)),
    brief: room < TAG_LEAST,
  };
}
