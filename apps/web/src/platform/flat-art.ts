// apps/web — a drawing taken apart for the iPhone app: the site's SVG as a flat list of outlines, each with its
// own paint, every shape and arc turned into moves, lines and curves. Only what our own art uses; anything else
// throws, so a new kind of shape is noticed by the test that writes the app's copy (native-deals.test.tsx).

export interface Outline {
  /** M, L, C and Z only, absolute, with a space between every part. */
  readonly d: string;
  readonly fill?: string;
  readonly stroke?: string;
  readonly width?: number;
  readonly round?: true;
  readonly evenOdd?: true;
  readonly opacity?: number;
}

type Point = readonly [number, number];
type Step = readonly [string, ...Point[]];
type Attributes = Readonly<Record<string, string>>;
type Move = (p: Point) => Point;

const PAINT = ['fill', 'stroke', 'stroke-width', 'stroke-linecap', 'stroke-linejoin', 'fill-rule', 'opacity'];

/** An arc of an ellipse as curves of at most a quarter turn each (SVG 2, appendix B.2.4; no tilt in our art). */
function arc(from: Point, rx: number, ry: number, large: boolean, sweep: boolean, to: Point): Step[] {
  const [hx, hy] = [(from[0] - to[0]) / 2, (from[1] - to[1]) / 2];
  const grow = Math.max(1, Math.hypot(hx / rx, hy / ry));
  const [a, b] = [rx * grow, ry * grow];
  const over = (hx / a) ** 2 + (hy / b) ** 2;
  const k = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, 1 / over - 1));
  const [cx, cy] = [(k * a * hy) / b, (-k * b * hx) / a];
  const start = Math.atan2((hy - cy) / b, (hx - cx) / a);
  let turn = Math.atan2((-hy - cy) / b, (-hx - cx) / a) - start;
  if (sweep && turn < 0) turn += 2 * Math.PI;
  if (!sweep && turn > 0) turn -= 2 * Math.PI;
  const center: Point = [cx + (from[0] + to[0]) / 2, cy + (from[1] + to[1]) / 2];
  const parts = Math.max(1, Math.ceil(Math.abs(turn) / (Math.PI / 2) - 1e-9));
  const step = turn / parts;
  const reach = (4 / 3) * Math.tan(step / 4);
  const at = (t: number, r: number): Point => [center[0] + a * (Math.cos(t) - r * Math.sin(t)), center[1] + b * (Math.sin(t) + r * Math.cos(t))];
  return Array.from({ length: parts }, (_, i) => {
    const t = start + i * step;
    return ['C', at(t, reach), at(t + step, -reach), at(t + step, 0)];
  });
}

function pathSteps(d: string): Step[] {
  const parts = d.match(/[A-Za-z]|-?(?:\d+\.?\d*|\.\d+)/g) ?? [];
  const steps: Step[] = [];
  let here: Point = [0, 0];
  let first: Point = [0, 0];
  let letter = '';
  let i = 0;
  const number = (): number => {
    const n = Number(parts[i++]);
    if (!Number.isFinite(n)) throw new Error(`not a number in ${d}`);
    return n;
  };
  while (i < parts.length) {
    if (/[A-Za-z]/.test(parts[i]!)) letter = parts[i++]!;
    else if (letter === 'M' || letter === 'm') letter = letter === 'M' ? 'L' : 'l';
    const relative = letter === letter.toLowerCase();
    const base: Point = relative ? here : [0, 0];
    const point = (): Point => [base[0] + number(), base[1] + number()];
    const from = here;
    switch (letter.toUpperCase()) {
      case 'M':
        here = first = point();
        steps.push(['M', here]);
        break;
      case 'L':
        steps.push(['L', (here = point())]);
        break;
      case 'H':
        steps.push(['L', (here = [base[0] + number(), here[1]])]);
        break;
      case 'V':
        steps.push(['L', (here = [here[0], base[1] + number()])]);
        break;
      case 'Q': {
        const bend = point();
        here = point();
        const toward = (end: Point): Point => [end[0] + (2 / 3) * (bend[0] - end[0]), end[1] + (2 / 3) * (bend[1] - end[1])];
        steps.push(['C', toward(from), toward(here), here]);
        break;
      }
      case 'A': {
        const [rx, ry, , large, sweep] = [number(), number(), number(), number(), number()];
        here = point();
        steps.push(...arc(from, rx, ry, large === 1, sweep === 1, here));
        break;
      }
      case 'Z':
        here = first;
        steps.push(['Z']);
        break;
      default:
        throw new Error(`no ${letter} in ${d}`);
    }
  }
  return steps;
}

function shapeSteps(tag: string, a: Attributes): Step[] {
  const n = (name: string): number => Number(a[name] ?? 0);
  if (tag === 'path') return pathSteps(a['d'] ?? '');
  if (tag === 'circle' || tag === 'ellipse') {
    const [rx, ry] = tag === 'circle' ? [n('r'), n('r')] : [n('rx'), n('ry')];
    return pathSteps(`M${n('cx') - rx} ${n('cy')}A${rx} ${ry} 0 0 1 ${n('cx') + rx} ${n('cy')}A${rx} ${ry} 0 0 1 ${n('cx') - rx} ${n('cy')}Z`);
  }
  if (tag !== 'rect') throw new Error(`no <${tag}> in the app's art`);
  const [x, y, w, h] = [n('x'), n('y'), n('width'), n('height')];
  const r = Math.min(n('rx'), w / 2, h / 2);
  if (r === 0) return pathSteps(`M${x} ${y}H${x + w}V${y + h}H${x}Z`);
  const bend = `A${r} ${r} 0 0 1`;
  return pathSteps(`M${x + r} ${y}H${x + w - r}${bend} ${x + w} ${y + r}V${y + h - r}${bend} ${x + w - r} ${y + h}H${x + r}${bend} ${x} ${y + h - r}V${y + r}${bend} ${x + r} ${y}Z`);
}

function moved(transform: string | undefined): Move {
  if (!transform) return (p) => p;
  const n = (transform.match(/-?[\d.]+/g) ?? []).map(Number);
  if (transform.startsWith('translate(')) return ([x, y]) => [x + n[0]!, y + (n[1] ?? 0)];
  if (!transform.startsWith('rotate(')) throw new Error(`no ${transform} in the app's art`);
  const [cx, cy] = [n[1] ?? 0, n[2] ?? 0];
  const [cos, sin] = [Math.cos((n[0]! * Math.PI) / 180), Math.sin((n[0]! * Math.PI) / 180)];
  return ([x, y]) => [cx + (x - cx) * cos - (y - cy) * sin, cy + (x - cx) * sin + (y - cy) * cos];
}

/** "#rrggbb", and how much of it. */
function paint(value: string | undefined, names: Attributes): readonly [string, number] | null {
  if (!value || value === 'none') return null;
  if (names[value]) return [names[value], 1];
  if (/^#[0-9a-f]{6}$/.test(value)) return [value, 1];
  if (/^#[0-9a-f]{3}$/.test(value)) return [`#${[...value.slice(1)].map((c) => c + c).join('')}`, 1];
  // The window behind the counter, as shop-deal.css sets it.
  if (value.startsWith('var(--fd-far')) return ['#0b0d1c', 0.55];
  throw new Error(`no color ${value} in the app's art`);
}

/** `names` gives a color a name of its own in the outlines: the shop's, which is filled in later. Words and pictures are left out. */
export function flatten(svg: string, names: Attributes = {}): readonly Outline[] {
  const outlines: Outline[] = [];
  const groups: { readonly paint: Attributes; readonly move: Move }[] = [{ paint: { fill: '#000000' }, move: (p) => p }];
  const round = (v: number): number => Math.round(v * 100) / 100 + 0;
  for (const [, end, tag, inner, alone] of svg.replace(/<text[\s\S]*?<\/text>/g, '').matchAll(/<(\/?)([a-z]+)((?: [^>]*?)?)(\/?)>/g)) {
    if (tag === 'svg' || tag === 'image') continue;
    if (end) {
      if (tag === 'g') groups.pop();
      continue;
    }
    const own = Object.fromEntries([...inner!.matchAll(/ ([\w-]+)="([^"]*)"/g)].map((m) => [m[1]!, m[2]!]));
    const over = groups[groups.length - 1]!;
    const here = moved(own['transform']);
    const move: Move = (p) => over.move(here(p));
    const look: Attributes = { ...over.paint, ...Object.fromEntries(Object.entries(own).filter(([name]) => PAINT.includes(name))) };
    if (tag === 'g') {
      if (own['opacity']) throw new Error('a see-through group cannot be taken apart');
      if (!alone) groups.push({ paint: look, move });
      continue;
    }
    const d = shapeSteps(tag!, own).map(([letter, ...points]) => [letter, ...points.flatMap((p) => move(p).map(round))].join(' ')).join(' ');
    const [fill, stroke] = [paint(look['fill'], names), paint(look['stroke'], names)];
    const opacity = Number(look['opacity'] ?? 1) * (fill?.[1] ?? 1);
    outlines.push({
      d,
      ...(fill ? { fill: fill[0] } : {}),
      ...(stroke ? { stroke: stroke[0], width: Number(look['stroke-width'] ?? 1) } : {}),
      ...(look['stroke-linecap'] === 'round' ? { round: true as const } : {}),
      ...(look['fill-rule'] === 'evenodd' ? { evenOdd: true as const } : {}),
      ...(opacity === 1 ? {} : { opacity }),
    });
  }
  return outlines;
}
