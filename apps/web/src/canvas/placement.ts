// apps/web — pure placement helpers (no DOM/React), unit-tested in the node test env. The canvas
// view glues these to clicks + fetch.

export interface Rect {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

export interface Cell {
  readonly x: number;
  readonly y: number;
}

export type CellArrowKey = 'ArrowUp' | 'ArrowDown' | 'ArrowLeft' | 'ArrowRight';

/** A response settles an intent only when failure is definitive or a success body was validated. */
export function placementIntentIsSettled(status: number, validSuccessBody: boolean): boolean {
  return status < 500 && (status !== 201 || validSuccessBody);
}

export type PlaceState = 'loading' | 'offline' | 'signin' | 'placing' | 'cooldown' | 'pick-color' | 'pick-pixel' | 'blocked' | 'ready';

/** What the one Place button is for right now. One ordered ladder, so every layout agrees; it walks
 *  the journey in order — a color in hand, a cell picked, then the deliberate press (P-JOURNEY-2). */
export function placeState(s: {
  readonly load: 'loading' | 'ready' | 'error';
  readonly signedOut: boolean;
  readonly submitting: boolean;
  readonly cooldownMs: number;
  readonly hasCell: boolean;
  readonly hasColor: boolean;
  /** The server would refuse this press and the screen knows why (a shielded cell, a full battery). */
  readonly blocked?: boolean;
}): PlaceState {
  if (s.load === 'loading') return 'loading';
  if (s.load === 'error') return 'offline';
  if (s.signedOut) return 'signin';
  if (s.submitting) return 'placing';
  if (s.cooldownMs > 0) return 'cooldown';
  if (!s.hasColor) return 'pick-color';
  if (!s.hasCell) return 'pick-pixel';
  return s.blocked ? 'blocked' : 'ready';
}

/** Move a keyboard focus cell by one step without leaving the grid. */
export function moveCell(cell: Cell, key: CellArrowKey, cols: number, rows: number): Cell {
  if (cols <= 0 || rows <= 0) return cell;
  const dx = key === 'ArrowLeft' ? -1 : key === 'ArrowRight' ? 1 : 0;
  const dy = key === 'ArrowUp' ? -1 : key === 'ArrowDown' ? 1 : 0;
  return {
    x: Math.min(cols - 1, Math.max(0, cell.x + dx)),
    y: Math.min(rows - 1, Math.max(0, cell.y + dy)),
  };
}

/** Map a pointer position (within a rendered canvas `rect`) to a cell, or null if outside the grid. */
export function cellFromPoint(
  rect: Rect,
  clientX: number,
  clientY: number,
  cols: number,
  rows: number,
): Cell | null {
  if (rect.width <= 0 || rect.height <= 0 || cols <= 0 || rows <= 0) return null;
  const x = Math.floor(((clientX - rect.left) / rect.width) * cols);
  const y = Math.floor(((clientY - rect.top) / rect.height) * rows);
  if (x < 0 || y < 0 || x >= cols || y >= rows) return null;
  return { x, y };
}

/** Map a placement HTTP response to a user-facing message. `COOLDOWN_ACTIVE` ≠ `RATE_LIMITED`. */
export function placementStatusMessage(status: number, errorCode?: string, errorMessage?: string): string {
  switch (status) {
    case 201:
      return 'Pixel placed.';
    case 401:
      return 'Sign in to place a pixel.';
    case 403:
      return 'You are not allowed to place here.';
    case 404:
      return 'No active canvas is open for placement.';
    case 422:
      return errorMessage ?? 'That placement was not valid.';
    case 429:
      return errorCode === 'COOLDOWN_ACTIVE'
        ? 'On cooldown — wait a moment before placing again.'
        : 'Too many requests — slow down.';
    default:
      return errorMessage ?? 'Could not place the pixel. Try again.';
  }
}
