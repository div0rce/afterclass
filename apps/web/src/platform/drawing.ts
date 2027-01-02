// apps/web — a picture drawn in code, turned into plain shapes the iPhone app can draw (docs/IOS.md §1h).
// Only tests use this. It reads the markup a scene renders to and bakes every transform, inherited color
// and shape down to absolute lines and curves on the scene's own board, so the Swift that draws them
// (apps/ios/Afterclass/Drawing.swift) needs no idea of SVG.

/** `a b c d e f`, as SVG writes a matrix. */
export type Matrix = readonly [number, number, number, number, number, number];

/** What a moving part looks like at one moment, laid over how it is drawn. */
export interface Key {
  /** When, from 0 to 1. */
  readonly t: number;
  /** How far it has gone, in the scene's units. */
  readonly go?: readonly [number, number];
  /** Degrees turned, and how much it has grown: `tall` is how much in height, when that is not as much as in width. */
  readonly turn?: number;
  readonly grow?: number;
  readonly tall?: number;
  readonly alpha?: number;
  /** How much of a line is drawn, from 0 to 1, and how far its dashes have run. */
  readonly drawn?: number;
  readonly run?: number;
  /** How the time from here to the next key is spent, when that is not how the move spends the rest. */
  readonly ease?: Ease;
}
type Ease = 'io' | 'o' | 'i' | 'step';

/** One move: the keys, and how the time between two of them is spent. */
export interface Act {
  readonly ms: number;
  readonly wait?: number;
  readonly ease?: Ease;
  /** A curve of its own in place of `ease`: the two points of a `cubic-bezier`, which may go past the end and come back. */
  readonly bend?: readonly [number, number, number, number];
  /** `ever` goes on while the drawing is on screen, `back` returns the way it came; without them it plays when asked. */
  readonly ever?: 1;
  readonly back?: 1;
  readonly times?: number;
  /** Asked to stop, it goes back the way it came instead of resting where it ended. */
  readonly held?: 1;
  /** It comes on: off stage until it is asked. Where nothing moves it simply stands there. */
  readonly enters?: 1;
  /** The point it turns and grows around. */
  readonly around?: readonly [number, number];
  readonly keys: readonly Key[];
}

type Pivot = 'foot' | 'middle' | readonly [number, number];
type Move = Omit<Act, 'around' | 'wait'> & { readonly pivot?: Pivot };

const held = (key: Omit<Key, 't'>, ms = 140): Move => ({ ms, ease: 'o', held: 1, keys: [{ t: 0 }, { t: 1, ...key }] });
const SHAKE: Move = { ms: 620, ease: 'io', keys: [{ t: 0 }, { t: 0.2, go: [0, -11] }, { t: 0.4, go: [0, 5] }, { t: 0.6, go: [0, -11] }, { t: 0.8, go: [0, 5] }, { t: 1 }] };

/** How each class moves, as feed.css and platform.css say it. native-drawings.test.tsx fails when a sheet changes one. */
export const MOVES: Readonly<Record<string, Move>> = {
  'fd-a-bob': { ms: 1800, ease: 'io', ever: 1, back: 1, keys: [{ t: 0 }, { t: 1, go: [0, -6] }] },
  'fd-a-say': { ms: 2400, ease: 'io', ever: 1, pivot: 'foot', keys: [{ t: 0 }, { t: 0.7 }, { t: 0.8, grow: 1.06 }, { t: 1 }] },
  'fd-a-blink': { ms: 1200, ease: 'step', ever: 1, keys: [{ t: 0 }, { t: 1, alpha: 0.35 }] },
  'ac-q-drop': { ms: 0, held: 1, keys: [{ t: 0, alpha: 0 }, { t: 1 }] },
  'ac-q-cursor': held({ go: [3, 3] }),
  'ac-k-winner': held({ go: [0, -8] }),
  'ac-t-tag': held({ go: [0, -8] }),
  'ac-r-hand': SHAKE,
  'ac-b-cap': held({ go: [0, 12] }),
  'ac-b-low': { ms: 0, held: 1, keys: [{ t: 0 }, { t: 1, alpha: 0 }] },
  'ac-b-reset': { ms: 0, held: 1, keys: [{ t: 0, alpha: 0 }, { t: 1 }] },
  'ac-h-eyes': held({ go: [-9, 0] }),
  'ac-n-head': {
    ms: 900, ease: 'io', pivot: 'foot',
    keys: [{ t: 0 }, ...[0.17, 0.33, 0.5, 0.67, 0.83].map((t, i): Key => (i % 2 === 0 ? { t, go: [0, 10], grow: 1.03, tall: 0.95 } : { t })), { t: 1 }],
  },
  'ac-d-nod': held({ go: [0, -16] }),
  'ac-h-mark': { ms: 520, ease: 'o', keys: [{ t: 0, drawn: 0 }, { t: 1 }] },
  'ac-y-next': held({ go: [0, 22] }),
  'ac-v-half': held({ go: [-12, -2] }),
  'ac-s-link': { ms: 520, ease: 'o', pivot: 'middle', keys: [{ t: 0 }, { t: 0.4, grow: 1.1 }, { t: 1 }] },
  // The germ turns about its own drawing's corner, which its group puts in the middle of it.
  'ac-o-germ': { ms: 700, ease: 'io', pivot: [0, 0], keys: [{ t: 0 }, { t: 0.25, turn: -9, grow: 1.05 }, { t: 0.6, turn: 7, grow: 1.05 }, { t: 1 }] },
  'ac-e-again': { ms: 700, ease: 'io', pivot: [150, 330], keys: [{ t: 0 }, { t: 1, turn: -360 }] },
  'ac-p-throw': { ms: 900, ease: 'io', keys: [{ t: 0 }, { t: 0.35, go: [-76, 28] }, { t: 0.7, go: [88, 8] }, { t: 1 }] },
  'ac-st-throw': SHAKE,
  'ac-st-winner': { ms: 700, ease: 'o', keys: [{ t: 0 }, { t: 0.45, go: [0, -16] }, { t: 0.7 }, { t: 0.85, go: [0, -5] }, { t: 1 }] },
  'ac-st-walk': { ms: 1500, keys: [{ t: 0 }, { t: 1, run: -66 }] },
  'ac-st-tag': { ms: 750, ease: 'io', times: 2, keys: [{ t: 0 }, { t: 0.5, go: [0, -9] }, { t: 1 }] },
  'ht-a-rise': { ms: 520, bend: [0.2, 1.1, 0.3, 1.15], enters: 1, keys: [{ t: 0, go: [0, 120], alpha: 0 }, { t: 1 }] },
  'ht-a-pop': { ms: 380, bend: [0.2, 1.5, 0.4, 1], enters: 1, pivot: 'foot', keys: [{ t: 0, grow: 0.3, alpha: 0 }, { t: 1 }] },
  'ht-a-drop': { ms: 560, ease: 'i', enters: 1, keys: [{ t: 0, go: [0, -160], alpha: 0 }, { t: 0.6, ease: 'o' }, { t: 0.78, go: [0, -14], ease: 'i' }, { t: 1 }] },
};
/** A scene's parts come on one after another: a part's beat (`enter` in first-art.tsx) and the pause before the first. */
export const BEAT = { ms: 110, first: 120 } as const;

/** A line, a filled shape or both. A color is `#rrggbb`, or a name the card fills in: `room`, `far`, `$shop`. */
export interface ShapeMark {
  /** Only M, L, C and Z, each number absolute. */
  readonly d: string;
  readonly fill?: string;
  readonly line?: string;
  readonly width?: number;
  /** Round ends and corners; square and pointed without it. */
  readonly cap?: 1;
  readonly join?: 1;
  readonly dash?: readonly number[];
  readonly odd?: 1;
  /** Hard pixel edges. */
  readonly crisp?: 1;
  readonly alpha?: number;
  /** The shape this one is cut to. */
  readonly clip?: string;
  /** One cell of a canvas, by its place: the card says which cells are lit. */
  readonly cell?: number;
}
/** Words set in the display face, turned with what they stand on. `$name` is filled in by the card. */
export interface TextMark {
  readonly text: string;
  readonly at: Matrix;
  readonly size: number;
  readonly middle?: 1;
  readonly fill: string;
}
/** A tag as wide as its words need: they are only known on the phone. */
export interface TagMark {
  readonly tag: string;
  readonly at: Matrix;
  readonly min: number;
  readonly base: number;
  readonly per: number;
  readonly fill: string;
}
/** A player, by their place among the card's people; `me` is the reader. */
export interface WhoMark {
  readonly who: string;
  readonly at: Matrix;
  readonly r: number;
  /** Picks of their look for this drawing alone, and `play` with their phone out. */
  readonly over?: Readonly<Record<string, number>>;
}
/** A place for another drawing. */
export interface PlaceMark {
  readonly place: string;
  readonly at: Matrix;
}
export type Mark = ShapeMark | TextMark | TagMark | WhoMark | PlaceMark;

/** Marks that move together, or stand still. A part inside a moving part carries both moves, the outer first. */
export interface Part {
  readonly acts?: readonly Act[];
  /** Every mark here is a cell of a canvas. */
  readonly cells?: 1;
  readonly marks: readonly Mark[];
}
export interface Drawn {
  readonly w: number;
  readonly h: number;
  /** How it sits in a frame of another shape: cut to fill it or shown whole, and which side is held (0, 0.5 or 1). */
  readonly fit: 'fill' | 'whole';
  readonly hold: readonly [number, number];
  readonly parts: readonly Part[];
}

// ---- Markup -------------------------------------------------------------------------------------------

interface Node {
  readonly tag: string;
  readonly attrs: Readonly<Record<string, string>>;
  readonly children: Node[];
  text: string;
}

const ENTITIES: Readonly<Record<string, string>> = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#x27;': "'" };
const plain = (text: string): string => text.replace(/&(?:amp|lt|gt|quot|#x27);/g, (e) => ENTITIES[e] ?? e);

/** The markup React writes: every tag closed, every value in double quotes. */
function parse(markup: string): Node {
  const root: Node = { tag: '', attrs: {}, children: [], text: '' };
  const open: Node[] = [root];
  for (const [, comment, close, tag, rest, self, text] of markup.matchAll(/(<!--.*?-->)|<(\/?)([a-zA-Z]+)([^>]*?)(\/?)>|([^<]+)/g)) {
    const top = open[open.length - 1] as Node;
    if (comment) continue;
    if (text !== undefined) top.text += plain(text);
    else if (close) open.pop();
    else {
      const attrs = Object.fromEntries([...(rest ?? '').matchAll(/([a-zA-Z][a-zA-Z0-9:-]*)="([^"]*)"/g)].map((m) => [m[1], plain(m[2] ?? '')]));
      const node: Node = { tag: tag ?? '', attrs, children: [], text: '' };
      top.children.push(node);
      if (!self) open.push(node);
    }
  }
  if (open.length !== 1) throw new Error(`unclosed <${open[open.length - 1]?.tag ?? ''}>`);
  return root;
}

// ---- Geometry -----------------------------------------------------------------------------------------

const ONE: Matrix = [1, 0, 0, 1, 0, 0];
const times = (m: Matrix, n: Matrix): Matrix => [
  m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5],
];
const on = (m: Matrix, x: number, y: number): [number, number] => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
/** How much a matrix grows a line's width: every one used here grows both ways alike. */
const grown = (m: Matrix): number => Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2]));

function transform(value: string | undefined): Matrix {
  let m = ONE;
  for (const [, name, args] of (value ?? '').matchAll(/(\w+)\(([^)]*)\)/g)) {
    const n = (args ?? '').split(/[\s,]+/).filter(Boolean).map(Number);
    const [a = 0, b, c] = n;
    if (name === 'translate') m = times(m, [1, 0, 0, 1, a, b ?? 0]);
    else if (name === 'scale') m = times(m, [a, 0, 0, b ?? a, 0, 0]);
    else if (name === 'rotate') {
      const t = (a * Math.PI) / 180;
      const turn: Matrix = [Math.cos(t), Math.sin(t), -Math.sin(t), Math.cos(t), 0, 0];
      m = b === undefined ? times(m, turn) : times(times(times(m, [1, 0, 0, 1, b, c ?? 0]), turn), [1, 0, 0, 1, -b, -(c ?? 0)]);
    } else throw new Error(`no transform ${name ?? ''}`);
  }
  return m;
}

type Step = readonly [op: 'M' | 'L' | 'C' | 'Z', points: readonly number[]];

/** An arc as curves (the SVG 1.1 notes, F.6.5), each a quarter turn at most. */
function arc(x1: number, y1: number, rx0: number, ry0: number, turn: number, large: boolean, sweep: boolean, x2: number, y2: number): Step[] {
  if (rx0 === 0 || ry0 === 0) return [['L', [x2, y2]]];
  const phi = (turn * Math.PI) / 180;
  const [cos, sin] = [Math.cos(phi), Math.sin(phi)];
  const [dx, dy] = [(x1 - x2) / 2, (y1 - y2) / 2];
  const [px, py] = [cos * dx + sin * dy, -sin * dx + cos * dy];
  const fit = Math.max(1, Math.sqrt((px / rx0) ** 2 + (py / ry0) ** 2));
  const [rx, ry] = [Math.abs(rx0) * fit, Math.abs(ry0) * fit];
  const under = (rx * py) ** 2 + (ry * px) ** 2;
  const k = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, ((rx * ry) ** 2 - under) / under));
  const [cxp, cyp] = [(k * rx * py) / ry, (-k * ry * px) / rx];
  const [cx, cy] = [cos * cxp - sin * cyp + (x1 + x2) / 2, sin * cxp + cos * cyp + (y1 + y2) / 2];
  const from = Math.atan2((py - cyp) / ry, (px - cxp) / rx);
  let all = Math.atan2((-py - cyp) / ry, (-px - cxp) / rx) - from;
  if (sweep && all < 0) all += 2 * Math.PI;
  if (!sweep && all > 0) all -= 2 * Math.PI;
  const n = Math.max(1, Math.ceil(Math.abs(all) / (Math.PI / 2) - 1e-9));
  const step = all / n;
  const reach = (4 / 3) * Math.tan(step / 4);
  const at = (a: number, b: number): [number, number] => [cx + cos * rx * a - sin * ry * b, cy + sin * rx * a + cos * ry * b];
  return Array.from({ length: n }, (_, i): Step => {
    const [a, b] = [from + i * step, from + (i + 1) * step];
    return ['C', [
      ...at(Math.cos(a) - reach * Math.sin(a), Math.sin(a) + reach * Math.cos(a)),
      ...at(Math.cos(b) + reach * Math.sin(b), Math.sin(b) - reach * Math.cos(b)),
      ...(i === n - 1 ? [x2, y2] : at(Math.cos(b), Math.sin(b))),
    ]];
  });
}

/** A path's own commands as absolute lines and curves. */
function steps(d: string): Step[] {
  const out: Step[] = [];
  let [x, y, x0, y0] = [0, 0, 0, 0];
  const line = (nx: number, ny: number): void => {
    out.push(['L', [nx, ny]]);
    [x, y] = [nx, ny];
  };
  for (const [, op = '', rest = ''] of d.matchAll(/([MmLlHhVvCcQqAaZz])([^MmLlHhVvCcQqAaZz]*)/g)) {
    const big = op.toUpperCase();
    const n = [...rest.matchAll(/-?(?:\d+\.\d*|\.\d+|\d+)(?:e-?\d+)?/g)].map((m) => Number(m[0]));
    const per = { M: 2, L: 2, H: 1, V: 1, C: 6, Q: 4, A: 7, Z: 0 }[big] ?? 0;
    if (big === 'Z') {
      out.push(['Z', []]);
      [x, y] = [x0, y0];
      continue;
    }
    if (n.length === 0 || n.length % per !== 0) throw new Error(`path ${op}${rest}`);
    for (let i = 0; i < n.length; i += per) {
      const [ox, oy] = op === big ? [0, 0] : [x, y];
      const p = n.slice(i, i + per);
      const [a = 0, b = 0, c = 0, e = 0, f = 0, g = 0, h = 0] = p;
      if (big === 'M' && i === 0) {
        [x, y] = [ox + a, oy + b];
        [x0, y0] = [x, y];
        out.push(['M', [x, y]]);
      } else if (big === 'M' || big === 'L') line(ox + a, oy + b);
      else if (big === 'H') line(ox + a, y);
      else if (big === 'V') line(x, oy + a);
      else if (big === 'C') {
        out.push(['C', [ox + a, oy + b, ox + c, oy + e, ox + f, oy + g]]);
        [x, y] = [ox + f, oy + g];
      } else if (big === 'Q') {
        const [qx, qy, ex, ey] = [ox + a, oy + b, ox + c, oy + e];
        out.push(['C', [x + (2 / 3) * (qx - x), y + (2 / 3) * (qy - y), ex + (2 / 3) * (qx - ex), ey + (2 / 3) * (qy - ey), ex, ey]]);
        [x, y] = [ex, ey];
      } else {
        out.push(...arc(x, y, a, b, c, e === 1, f === 1, ox + g, oy + h));
        [x, y] = [ox + g, oy + h];
      }
    }
  }
  return out;
}

const box = (x: number, y: number, w: number, h: number, r: number): string =>
  r > 0
    ? `M${x + r} ${y}H${x + w - r}A${r} ${r} 0 0 1 ${x + w} ${y + r}V${y + h - r}A${r} ${r} 0 0 1 ${x + w - r} ${y + h}H${x + r}A${r} ${r} 0 0 1 ${x} ${y + h - r}V${y + r}A${r} ${r} 0 0 1 ${x + r} ${y}Z`
    : `M${x} ${y}H${x + w}V${y + h}H${x}Z`;
/** From the right and clockwise, as SVG starts one: dashes are counted from there. */
const oval = (cx: number, cy: number, rx: number, ry: number): string => `M${cx + rx} ${cy}A${rx} ${ry} 0 0 1 ${cx - rx} ${cy}A${rx} ${ry} 0 0 1 ${cx + rx} ${cy}Z`;

const round = (n: number): number => Math.round(n * 100) / 100 + 0;
const settle = (m: Matrix): Matrix => m.map((n, i) => (i < 4 ? Math.round(n * 1e5) / 1e5 + 0 : round(n))) as unknown as Matrix;

// ---- Flattening ---------------------------------------------------------------------------------------

interface Style {
  readonly fill: string;
  readonly line: string;
  readonly width: number;
  readonly cap: boolean;
  readonly join: boolean;
  readonly dash: readonly number[] | null;
  readonly alpha: number;
  readonly crisp: boolean;
}
const START: Style = { fill: '#000000', line: 'none', width: 1, cap: false, join: false, dash: null, alpha: 1, crisp: false };

const VARS: Readonly<Record<string, string>> = { '--room': 'room', '--fd-far': 'far' };
/** A color as the app reads it: six figures, a short one written out, or one of the scene's own names. */
export function color(value: string): string {
  const named = /^var\((--[\w-]+)/.exec(value)?.[1];
  if (named) {
    const name = VARS[named];
    if (!name) throw new Error(`no color ${value}`);
    return name;
  }
  if (value === 'none' || value.startsWith('$')) return value;
  if (/^#[0-9a-f]{3}$/i.test(value)) return `#${[...value.slice(1)].map((c) => c + c).join('')}`.toLowerCase();
  if (/^#[0-9a-f]{6}$/i.test(value)) return value.toLowerCase();
  throw new Error(`no color ${value}`);
}

function styled(from: Style, a: Readonly<Record<string, string>>): Style {
  return {
    fill: a['fill'] === undefined ? from.fill : color(a['fill']),
    line: a['stroke'] === undefined ? from.line : color(a['stroke']),
    width: a['stroke-width'] === undefined ? from.width : Number(a['stroke-width']),
    cap: a['stroke-linecap'] === undefined ? from.cap : a['stroke-linecap'] === 'round',
    join: a['stroke-linejoin'] === undefined ? from.join : a['stroke-linejoin'] === 'round',
    dash: a['stroke-dasharray'] === undefined ? from.dash : a['stroke-dasharray'].split(/[\s,]+/).map(Number),
    alpha: from.alpha * Number(a['opacity'] ?? 1) * Number(a['fill-opacity'] ?? 1),
    crisp: a['shape-rendering'] === undefined ? from.crisp : a['shape-rendering'] === 'crispEdges',
  };
}

/** The letters of a few words as outlines, in thousandths of the type size (letters.json, scripts/ios/letters.py). */
export type Letters = Readonly<Record<string, readonly [width: number, d: string]>>;
const FACES: Readonly<Record<string, string>> = { 'ac-art-display': 'display', 'ac-art-poster': 'poster', 'ac-art-pixel': 'pixel' };

export interface Options {
  /** The names of the scene's tags, in the order they are drawn; `+` in front is one that keeps its width. */
  readonly tags?: readonly string[];
  /** Whether a square is a cell of the scene's canvas, by its own attributes: cells are numbered in the order they are drawn. */
  readonly cell?: (attrs: Readonly<Record<string, string>>) => boolean;
  /** What every cell is painted until it is lit. A lit cell moves on its own, so its class does not count here. */
  readonly unlit?: string;
  /** A color the card fills in, for a shape it picks out. */
  readonly paint?: (attrs: Readonly<Record<string, string>>) => string | undefined;
  /** A drawing the card puts there instead of what is drawn. */
  readonly place?: (attrs: Readonly<Record<string, string>>, first: Readonly<Record<string, string>>) => string | undefined;
  /** Its parts come on one after another when it is asked. Without this they stand there from the start. */
  readonly enters?: true;
  /** Words the card fills in, by what is drawn in their place. */
  readonly say?: Readonly<Record<string, string>>;
  /** With these, words become shapes, for faces the phone does not carry. */
  readonly letters?: Letters;
}

interface Moving {
  readonly acts: readonly (Act & { readonly pivot?: Pivot })[];
  readonly group: object;
}

export function drawing(markup: string, options: Options = {}): Drawn {
  const find = (node: Node): Node[] => (node.tag === 'svg' ? [node] : node.children.flatMap(find));
  const svg = parse(markup).children.flatMap(find)[0];
  if (!svg) throw new Error('no svg');
  const [x0 = 0, y0 = 0, w = 0, h = 0] = (svg.attrs['viewBox'] ?? '').split(' ').map(Number);
  const parts: Array<{ moving: Moving | null; cells: boolean; marks: Mark[] }> = [];
  const tags = [...(options.tags ?? [])];
  const clips = new Map<string, string>();
  let cells = 0;

  const put = (mark: Mark, moving: Moving | null): void => {
    const cell = 'cell' in mark;
    const last = parts[parts.length - 1];
    if (last && last.moving?.group === moving?.group && last.cells === cell) last.marks.push(mark);
    else parts.push({ moving, cells: cell, marks: [mark] });
  };

  const placed = (d: string, m: Matrix): string =>
    steps(d).map(([op, n]) => {
      const out: number[] = [];
      for (let i = 0; i < n.length; i += 2) out.push(...on(m, n[i] as number, n[i + 1] as number).map(round));
      return `${op}${out.join(' ')}`;
    }).join('');

  const outline = (node: Node): string | null => {
    const num = (key: string): number => Number(node.attrs[key] ?? 0);
    switch (node.tag) {
      case 'path': return node.attrs['d'] ?? '';
      case 'circle': return oval(num('cx'), num('cy'), num('r'), num('r'));
      case 'ellipse': return oval(num('cx'), num('cy'), num('rx'), num('ry'));
      case 'rect': return box(num('x'), num('y'), num('width'), num('height'), Math.min(num('rx'), num('width') / 2, num('height') / 2));
      default: return null;
    }
  };

  const walk = (node: Node, outer: Matrix, over: Style, moved: Moving | null, cut: string | undefined): void => {
    const a = node.attrs;
    const m = times(outer, transform(a['transform']));
    const style = styled(over, a);
    const cell = node.tag === 'rect' && options.cell?.(a) === true;
    const name = cell ? undefined : (a['class'] ?? '').split(' ').find((c) => MOVES[c] && (options.enters || !MOVES[c].enters));
    let moving = moved;
    if (name) {
      const { keys, pivot, ...move } = MOVES[name] as Move;
      const beat = /--ht-beat:(\d+)/.exec(a['style'] ?? '')?.[1];
      const wait = beat === undefined ? Number(/--d:(\d+)ms/.exec(a['style'] ?? '')?.[1] ?? 0) : Number(beat) * BEAT.ms + BEAT.first;
      const k = grown(m);
      if ((m[1] !== 0 || m[2] !== 0) && keys.some((key) => key.tall !== undefined)) throw new Error(`${name} squashes along a tilt`);
      const act = {
        ...move,
        ...(wait > 0 ? { wait } : {}),
        ...(pivot === undefined ? {} : typeof pivot === 'string' ? { pivot } : { around: on(m, pivot[0], pivot[1]).map(round) as [number, number] }),
        // A move goes along the tilt of the group it is in, and as far as that group is scaled.
        keys: keys.map((key) => ({
          ...key,
          ...(key.go ? { go: [round(m[0] * key.go[0] + m[2] * key.go[1]), round(m[1] * key.go[0] + m[3] * key.go[1])] as const } : {}),
          ...(key.run === undefined ? {} : { run: round(key.run * k) }),
        })),
      };
      moving = { acts: [...(moved?.acts ?? []), act], group: node };
    }
    const clip = /url\(#(.+)\)/.exec(a['clip-path'] ?? '')?.[1];
    const inside = clip === undefined ? cut : clips.get(clip);
    if (clip !== undefined && inside === undefined) throw new Error(`no clip ${clip}`);
    const all = (at: Matrix = m): void => node.children.forEach((child) => walk(child, at, style, moving, inside));

    const place = options.place?.(a, node.children[0]?.attrs ?? {});
    if (place !== undefined) return put({ place, at: settle(m) }, moving);
    if (a['data-who'] !== undefined) {
      const face = a['data-over'] ? (JSON.parse(a['data-over']) as Record<string, number>) : null;
      return put({ who: a['data-who'], at: settle(times(m, [1, 0, 0, 1, Number(a['data-x']), Number(a['data-y'])])), r: round(Number(a['data-r'])), ...(face ? { over: face } : {}) }, moving);
    }
    if (node.tag === 'clipPath') {
      const shape = node.children[0];
      if (!shape || node.children.length !== 1) throw new Error('a clip of more than one shape');
      return void clips.set(a['id'] ?? '', placed(outline(shape) ?? '', times(m, transform(shape.attrs['transform']))));
    }
    const [shadow, sheet, words] = node.children;
    if (node.tag === 'g' && node.children.length === 3 && shadow?.tag === 'rect' && sheet?.attrs['height'] === '52' && sheet.attrs['rx'] === '12' && words?.tag === 'text') {
      const tag = tags.shift();
      if (tag === undefined) throw new Error(`a tag nobody named: ${words.text}`);
      const kept = tag.startsWith('+');
      return put({ tag: kept ? tag.slice(1) : tag, at: settle(m), min: TAG.min, base: kept ? 0 : TAG.base, per: kept ? 0 : TAG.per, fill: color(sheet.attrs['fill'] ?? '') }, moving);
    }
    if (node.tag === 'svg') {
      if (node === svg) return all([1, 0, 0, 1, -x0, -y0]);
      // One drawing set inside another: its own box, scaled to where it is put.
      const [vx = 0, vy = 0, vw = 1] = (a['viewBox'] ?? '').split(' ').map(Number);
      const k = Number(a['width']) / vw;
      return all(times(m, [k, 0, 0, k, Number(a['x'] ?? 0) - vx * k, Number(a['y'] ?? 0) - vy * k]));
    }
    if (node.tag === 'g') return all();
    if (node.tag === 'image') return;
    if (node.tag === 'text') {
      const size = Number(a['font-size']);
      const [x, y] = [Number(a['x'] ?? 0), Number(a['y'] ?? 0)];
      const middle = a['text-anchor'] === 'middle';
      if (!options.letters) {
        if (!(a['class'] ?? '').includes('fd-art-num')) throw new Error(`words in a face the phone does not carry: ${node.text}`);
        return put({ text: options.say?.[node.text] ?? node.text, at: settle(times(m, [1, 0, 0, 1, x, y])), size, ...(middle ? { middle: 1 as const } : {}), fill: style.fill }, moving);
      }
      const face = (a['class'] ?? '').split(' ').map((c) => FACES[c]).find(Boolean);
      const word = options.letters[`${face ?? ''}:${node.text}`];
      if (!word) throw new Error(`no outline for ${face ?? 'an unknown face'}:${node.text} (scripts/ios/letters.py)`);
      const k = size / 1000;
      const wide = word[0] * k;
      const stretch = a['textLength'] === undefined ? 1 : Number(a['textLength']) / wide;
      const left = x - (middle ? (wide * stretch) / 2 : 0);
      const d = placed(word[1], times(m, [k * stretch, 0, 0, k, left, y]));
      // An edge around letters goes under them, or it would eat into their shapes.
      if (style.line !== 'none') {
        if (a['paint-order'] !== 'stroke') throw new Error(`an edge over the letters of ${node.text}`);
        put({ d, line: style.line, width: round(style.width * grown(m)), ...(style.join ? { join: 1 as const } : {}) }, moving);
      }
      return put({ d, fill: style.fill }, moving);
    }
    const d = outline(node);
    if (d === null) throw new Error(`no way to draw <${node.tag}>`);
    const fill = cell && options.unlit ? options.unlit : (options.paint?.(a) ?? style.fill);
    const by = grown(m);
    // `pathLength="1"` with a dash of 1 is how a page draws a line on; here the move says how much is drawn.
    put({
      d: placed(d, m),
      ...(fill === 'none' ? {} : { fill }),
      ...(style.line === 'none' || style.width === 0 ? {} : { line: style.line, width: round(style.width * by), ...(style.cap ? { cap: 1 as const } : {}), ...(style.join ? { join: 1 as const } : {}), ...(style.dash ? { dash: style.dash.map((n) => round(n * by)) } : {}) }),
      ...(a['fill-rule'] === 'evenodd' ? { odd: 1 as const } : {}),
      ...(style.crisp ? { crisp: 1 as const } : {}),
      ...(style.alpha === 1 ? {} : { alpha: round(style.alpha) }),
      ...(inside === undefined ? {} : { clip: inside }),
      ...(cell ? { cell: cells++ } : {}),
    }, moving);
  };
  walk(svg, ONE, START, null, undefined);
  if (tags.length > 0) throw new Error(`no tag drawn for ${tags.join(', ')}`);

  const ratio = svg.attrs['preserveAspectRatio'] ?? 'xMidYMid meet';
  /** Everything a move carries, what moves again inside it too: it turns and grows about the whole of that. */
  const carried = (act: Act): Mark[] => parts.flatMap(({ moving, marks }) => (moving?.acts.includes(act) ? marks : []));
  const side = (axis: 'x' | 'Y'): number => ({ Min: 0, Mid: 0.5, Max: 1 })[new RegExp(`${axis}(Min|Mid|Max)`).exec(ratio)?.[1] ?? 'Mid'] as number;
  return {
    w, h,
    fit: ratio.endsWith('slice') ? 'fill' : 'whole',
    hold: [side('x'), side('Y')],
    parts: parts.map(({ moving, cells: only, marks }) => ({
      ...(moving ? { acts: moving.acts.map((whole) => {
        const { pivot, ...act } = whole;
        return typeof pivot === 'string' ? { ...act, around: pivotOf(carried(whole), pivot) } : act;
      }) } : {}),
      ...(only ? { cells: 1 as const } : {}),
      marks,
    })),
  };
}

/** A tag's sheet: at least `min` wide, else `base` and `per` more for every letter (`tag` in feed-art.tsx). */
export const TAG = { min: 92, base: 34, per: 22 } as const;

/** The middle of some marks, or the middle of their bottom edge. */
function pivotOf(marks: readonly Mark[], at: 'foot' | 'middle'): readonly [number, number] {
  const xs: number[] = [];
  const ys: number[] = [];
  for (const mark of marks) {
    if ('d' in mark) {
      const n = [...mark.d.matchAll(/-?\d+(?:\.\d+)?/g)].map((m) => Number(m[0]));
      n.forEach((v, i) => (i % 2 === 0 ? xs : ys).push(v));
    } else if ('place' in mark) {
      // Whatever goes there is about as big as a stamp.
      xs.push(mark.at[4]);
      ys.push(mark.at[5] + (at === 'foot' ? 34 : 0));
    } else if ('text' in mark) {
      xs.push(mark.at[4]);
      ys.push(mark.at[5]);
    }
  }
  const [left, right, top, bottom] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  return [round((left + right) / 2), round(at === 'foot' ? bottom : (top + bottom) / 2)];
}
