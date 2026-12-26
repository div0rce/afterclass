// @quad/core — cosmetic art. Every cosmetic on Afterclass (first-party or player-made) is DATA that
// our own renderer draws: a small palette-indexed pixel grid or a handful of style tokens. There is
// no markup, no URL and nothing executable in here, and `validateArt` is the trust boundary that
// keeps it that way for player submissions.

/** Pixel art: `rows[y][x]` is '.' for clear, otherwise a base-36 index into `palette`. */
export interface PixelArt {
  readonly type: 'pixels';
  readonly palette: readonly string[];
  readonly rows: readonly string[];
  /**
   * For furniture and wall pieces: how many cells of the drawing go to one cell of the room, along each
   * side. The catalog's are drawn twice as fine as the room; left out, a cell is a cell.
   */
  readonly fine?: typeof FINE;
  /**
   * For furniture: the floor tiles it stands on, across and deep. The drawing is corner-on, a tile a
   * diamond 32 cells of the room wide and 16 high, so it is `(across + deep) * 16` of them wide
   * (docs/ROOM.md §2).
   */
  readonly foot?: readonly [number, number];
  /**
   * For furniture that can be turned: the same piece after one, two and three quarter turns, each
   * with the footprint it then stands on (across and deep swap on the odd turns).
   */
  readonly turns?: readonly [PixelView, PixelView, PixelView];
  readonly shadow?: Shadow;
  readonly light?: Light;
}

/** One more side of a piece of furniture: a whole drawing with its own palette, footprint, shadow and light. */
export interface PixelView {
  readonly palette: readonly string[];
  readonly rows: readonly string[];
  readonly foot: readonly [number, number];
  readonly shadow?: Shadow;
  readonly light?: Light;
}

/**
 * The shadow a piece of furniture throws on the floor, where the piece itself does not hide it: `rows`
 * of '.' and '0', the first cell at `at`, both in cells of the drawing. It may go past the drawing's
 * right edge, since the light comes from the upper left (docs/ROOM.md §2).
 */
export interface Shadow {
  readonly at: readonly [x: number, y: number];
  readonly rows: readonly string[];
}

/** A lamp in a drawing: where it is and how far it reaches, in cells of the drawing, and the color of its light. */
export interface Light {
  readonly at: readonly [x: number, y: number];
  readonly reach: number;
  readonly color: string;
}

export type BannerPattern = 'solid' | 'stripes' | 'checker' | 'grid' | 'rays' | 'dots' | 'waves' | 'stars';

/** A banner, a floor or a wallpaper, painted from a pattern and up to four colors. */
export interface PatternArt {
  readonly type: 'pattern';
  readonly pattern: BannerPattern;
  readonly colors: readonly string[];
}

export type FrameStyle = 'solid' | 'double' | 'dashed' | 'notched' | 'glow';

export interface FrameArt {
  readonly type: 'frame';
  readonly style: FrameStyle;
  readonly color: string;
  readonly accent?: string;
}

export interface TitleArt {
  readonly type: 'title';
  readonly text: string;
  readonly color?: string;
}

export type ReticleStyle = 'square' | 'corners' | 'cross' | 'ring';

/** A game skin made of tokens: Quad's selection reticle. Cosmetic only; it changes no rule of play. */
export interface ReticleArt {
  readonly type: 'reticle';
  readonly style: ReticleStyle;
  readonly color: string;
}

export type ItemArt = PixelArt | PatternArt | FrameArt | TitleArt | ReticleArt;

export type ItemKind = 'avatar' | 'frame' | 'banner' | 'title' | 'collectible' | 'emblem' | 'reticle' | 'furniture' | 'wall' | 'floor' | 'wallpaper';

export const ITEM_KINDS: readonly ItemKind[] = ['avatar', 'frame', 'banner', 'title', 'collectible', 'emblem', 'reticle', 'furniture', 'wall', 'floor', 'wallpaper'];

/** The kinds that live in a room (docs/ROOM.md): they are placed there, never worn. */
export const ROOM_KINDS: readonly ItemKind[] = ['furniture', 'wall', 'floor', 'wallpaper'];

/**
 * Kinds that are put away (docs/CHARACTER.md §6): their items, their art and everyone's pick stay in the
 * database, and nothing shows, sells, trades, draws or wears one. The old icons went here when players
 * got characters. Taking a kind off this list brings all of it back as it was.
 */
export const SHELVED_KINDS: readonly ItemKind[] = ['avatar'];
export const isShelved = (kind: string): boolean => (SHELVED_KINDS as readonly string[]).includes(kind);

/** The slot an item of each kind is equipped into; a collectible is shown, never equipped. */
export const SLOT_FOR_KIND: Readonly<Record<ItemKind, string | null>> = {
  avatar: 'avatar',
  frame: 'frame',
  banner: 'banner',
  title: 'title',
  collectible: null,
  emblem: null, // chosen on a guild, by an officer who owns it
  reticle: 'quad.reticle',
  furniture: null, // placed in a room, like everything below
  wall: null,
  floor: null,
  wallpaper: null,
};

/** Largest pixel grid per kind (width x height). Small on purpose: this is badge art, not uploads. */
export const PIXEL_LIMITS: Readonly<Partial<Record<ItemKind, { readonly w: number; readonly h: number }>>> = {
  avatar: { w: 16, h: 16 },
  collectible: { w: 16, h: 16 },
  emblem: { w: 12, h: 12 },
  banner: { w: 32, h: 10 },
  // Furniture is drawn corner-on: a footprint of up to four tiles across and deep together, and its height.
  furniture: { w: 64, h: 64 },
  wall: { w: 32, h: 32 },
};

export const MAX_PALETTE = 16;

/** The one step finer than the room a drawing may be, and how many colors it then has room for (one letter or digit names each). */
export const FINE = 2;
export const FINE_PALETTE = 36;

const HEX = /^#[0-9a-f]{6}$/i;
const PATTERNS: readonly string[] = ['solid', 'stripes', 'checker', 'grid', 'rays', 'dots', 'waves', 'stars'];
const FRAMES: readonly string[] = ['solid', 'double', 'dashed', 'notched', 'glow'];
const RETICLES: readonly string[] = ['square', 'corners', 'cross', 'ring'];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isHex(value: unknown): value is string {
  return typeof value === 'string' && HEX.test(value);
}

/** Palette index of a cell character, or -1 for clear / out of range. */
export function cellIndex(ch: string): number {
  if (ch === '.') return -1;
  const n = parseInt(ch, 36);
  return Number.isNaN(n) ? -1 : n;
}

/** A palette and its rows, checked against a size limit in cells of the room, `fine` of its own to each. Null when anything is off. */
function validateGrid(limit: { readonly w: number; readonly h: number }, art: Record<string, unknown>, fine: number): { palette: string[]; rows: string[] } | null {
  const { palette, rows } = art;
  if (!Array.isArray(palette) || !Array.isArray(rows)) return null;
  if (palette.length < 1 || palette.length > (fine === 1 ? MAX_PALETTE : FINE_PALETTE) || !palette.every(isHex)) return null;
  if (rows.length < 1 || rows.length > limit.h * fine || rows.length % fine !== 0) return null;
  const width = typeof rows[0] === 'string' ? rows[0].length : 0;
  if (width < 1 || width > limit.w * fine || width % fine !== 0) return null;
  let painted = 0;
  for (const row of rows) {
    if (typeof row !== 'string' || row.length !== width) return null;
    for (const ch of row) {
      if (ch === '.') continue;
      const index = cellIndex(ch);
      // Lowercase only, so one drawing has exactly one encoding.
      if (index < 0 || index >= palette.length || ch !== ch.toLowerCase()) return null;
      painted++;
    }
  }
  if (painted === 0) return null; // an empty drawing is not a cosmetic
  return { palette: palette.map((c) => c.toLowerCase()), rows: rows as string[] };
}

/** The footprint a furniture drawing names, when the drawing is exactly as wide as that footprint seen corner-on. */
function validateFoot(art: Record<string, unknown>, rows: readonly string[], fine: number): [number, number] | null {
  const foot = art['foot'];
  if (!Array.isArray(foot) || foot.length !== 2 || !foot.every((n) => Number.isInteger(n) && n >= 1)) return null;
  const [across, deep] = foot as [number, number];
  if ((across + deep) * 16 * fine !== (rows[0]?.length ?? 0) || rows.length < (across + deep) * 8 * fine) return null;
  return [across, deep];
}

/** A shadow, when it is one shape near its drawing: every row as wide, nothing in it but clear and dark. */
function validateShadow(input: unknown, limit: { readonly w: number; readonly h: number }, fine: number): Shadow | null {
  if (!isRecord(input)) return null;
  const { at, rows } = input;
  const [w, h] = [limit.w * fine, limit.h * fine];
  if (!Array.isArray(at) || at.length !== 2 || !Number.isInteger(at[0]) || !Number.isInteger(at[1]) || Math.abs(at[0] as number) > w || Math.abs(at[1] as number) > h) return null;
  if (!Array.isArray(rows) || rows.length < 1 || rows.length > h || typeof rows[0] !== 'string') return null;
  const wide = rows[0].length;
  if (wide < 1 || wide > w || !rows.every((row) => typeof row === 'string' && row.length === wide && /^[.0]+$/.test(row))) return null;
  return { at: [at[0] as number, at[1] as number], rows: rows as string[] };
}

/** A lamp, when it is in its drawing and reaches no farther than a room. */
function validateLight(input: unknown, rows: readonly string[], fine: number): Light | null {
  if (!isRecord(input)) return null;
  const { at, reach, color } = input;
  if (!Array.isArray(at) || at.length !== 2 || !Number.isInteger(at[0]) || !Number.isInteger(at[1])) return null;
  const [x, y] = at as [number, number];
  if (x < 0 || y < 0 || x > (rows[0]?.length ?? 0) || y > rows.length || !isHex(color)) return null;
  if (!Number.isInteger(reach) || (reach as number) < 1 || (reach as number) > 64 * fine) return null;
  return { at: [x, y], reach: reach as number, color: color.toLowerCase() };
}

/** What a drawing does to the room round it: its shadow and its light, each left out when it has none. Null when either is off. */
function validateGlow(kind: ItemKind, art: Record<string, unknown>, rows: readonly string[], limit: { readonly w: number; readonly h: number }, fine: number): { shadow?: Shadow; light?: Light } | null {
  const shadow = art['shadow'] === undefined ? undefined : kind === 'furniture' ? validateShadow(art['shadow'], limit, fine) : null;
  const light = art['light'] === undefined ? undefined : kind === 'furniture' || kind === 'wall' ? validateLight(art['light'], rows, fine) : null;
  if (shadow === null || light === null) return null;
  return { ...(shadow ? { shadow } : {}), ...(light ? { light } : {}) };
}

/**
 * One side of a drawing and nothing of the others: what is sent for a room where a piece cannot be
 * turned (someone else's, a kept picture). `turn` 0 is the side it is sold with. A drawing with one
 * side comes back as it is.
 */
export function oneSide(art: ItemArt, turn = 0): ItemArt {
  if (art.type !== 'pixels' || art.turns === undefined) return art;
  const side = turn === 1 || turn === 2 || turn === 3 ? art.turns[turn - 1] : undefined;
  const fine = art.fine === undefined ? {} : { fine: art.fine };
  const { palette, rows, foot, shadow, light } = side ?? art;
  return { type: 'pixels', ...fine, palette, rows, ...(foot ? { foot } : {}), ...(shadow ? { shadow } : {}), ...(light ? { light } : {}) };
}

/** A drawing by itself, as a shop, a locker or a card shows it: the side it is sold with, and none of what it does to a room. */
export function onShelf(art: ItemArt): ItemArt {
  if (art.type !== 'pixels') return art;
  const { palette, rows, fine, foot } = art;
  return { type: 'pixels', ...(fine === undefined ? {} : { fine }), palette, rows, ...(foot ? { foot } : {}) };
}

function validatePixels(kind: ItemKind, art: Record<string, unknown>): PixelArt | null {
  const limit = PIXEL_LIMITS[kind];
  if (!limit) return null;
  // Only what stands or hangs in a room can be finer than the room.
  if (art['fine'] !== undefined && (art['fine'] !== FINE || (kind !== 'furniture' && kind !== 'wall'))) return null;
  const fine = art['fine'] === undefined ? 1 : FINE;
  const grid = validateGrid(limit, art, fine);
  if (!grid) return null;
  const glow = validateGlow(kind, art, grid.rows, limit, fine);
  if (!glow) return null;
  const clean = { type: 'pixels' as const, ...(fine === 1 ? {} : { fine: FINE as typeof FINE }), ...grid, ...glow };
  if (kind !== 'furniture') return clean;
  // Furniture says which tiles it stands on, and its drawing is exactly as wide as that footprint seen corner-on.
  const foot = validateFoot(art, grid.rows, fine);
  if (!foot) return null;
  const turns = art['turns'];
  if (turns === undefined) return { ...clean, foot };
  // A piece that turns carries its other three sides, and stands on the same tiles turned with it.
  if (!Array.isArray(turns) || turns.length !== 3) return null;
  const views: PixelView[] = [];
  for (const [i, raw] of turns.entries()) {
    if (!isRecord(raw)) return null;
    const side = validateGrid(limit, raw, fine);
    const stands = side ? validateFoot(raw, side.rows, fine) : null;
    const [across, deep] = i === 1 ? foot : [foot[1], foot[0]];
    const lit = side ? validateGlow(kind, raw, side.rows, limit, fine) : null;
    if (!side || !stands || !lit || stands[0] !== across || stands[1] !== deep) return null;
    views.push({ ...side, foot: stands, ...lit });
  }
  return { ...clean, foot, turns: views as [PixelView, PixelView, PixelView] };
}

/**
 * Parse untrusted art for an item of `kind`. Returns a normalized copy holding only known fields,
 * or null when anything is off. The result is safe to store and to hand to the renderer.
 */
export function validateArt(kind: ItemKind, input: unknown): ItemArt | null {
  if (!isRecord(input)) return null;
  switch (input['type']) {
    case 'pixels':
      return validatePixels(kind, input);
    case 'pattern': {
      const colors = input['colors'];
      if ((kind !== 'banner' && kind !== 'floor' && kind !== 'wallpaper') || !PATTERNS.includes(input['pattern'] as string)) return null;
      if (!Array.isArray(colors) || colors.length < 1 || colors.length > 4 || !colors.every(isHex)) return null;
      return { type: 'pattern', pattern: input['pattern'] as BannerPattern, colors: colors.map((c) => c.toLowerCase()) };
    }
    case 'frame': {
      if (kind !== 'frame' || !FRAMES.includes(input['style'] as string) || !isHex(input['color'])) return null;
      const accent = input['accent'];
      if (accent !== undefined && !isHex(accent)) return null;
      return { type: 'frame', style: input['style'] as FrameStyle, color: input['color'], ...(accent ? { accent } : {}) };
    }
    case 'title': {
      const text = typeof input['text'] === 'string' ? input['text'].trim() : '';
      if (kind !== 'title' || text.length < 2 || text.length > 28 || !/^[\p{L}\p{N} .,'!?&-]+$/u.test(text)) return null;
      const color = input['color'];
      if (color !== undefined && !isHex(color)) return null;
      return { type: 'title', text, ...(color ? { color } : {}) };
    }
    case 'reticle': {
      if (kind !== 'reticle' || !RETICLES.includes(input['style'] as string) || !isHex(input['color'])) return null;
      return { type: 'reticle', style: input['style'] as ReticleStyle, color: input['color'] };
    }
    default:
      return null;
  }
}
