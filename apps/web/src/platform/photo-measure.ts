// apps/web — what can be said about a head from its picture (docs/CHARACTER.md §4a). Pure. Everything is a
// plain number, in heights and half widths of the face, so a face near or far reads the same. What becomes of
// the numbers is photo-read.ts. apps/ios/Afterclass/Rules/PhotoMeasure.swift is the same in Swift.
import { EYE, HEAD, PART, type Head, type Spot } from './photo-face';

/** Lightness, then green to red, then blue to yellow (CIELAB): distances in it are close to what an eye sees. */
export type Lab = readonly [l: number, a: number, b: number];

const linear = (c: number): number => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const cube = (t: number): number => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);

export function lab(red: number, green: number, blue: number): Lab {
  const [r, g, b] = [linear(red / 255), linear(green / 255), linear(blue / 255)];
  const x = cube((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047);
  const y = cube(0.2126 * r + 0.7152 * g + 0.0722 * b);
  const z = cube((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}

/** The mean color of the part of a list between two places in it, ordered by lightness. Leaves out shadow and shine. */
export function band(list: readonly Lab[], from: number, to: number): Lab | null {
  if (list.length === 0) return null;
  const order = [...list].sort((p, q) => p[0] - q[0]);
  const some = order.slice(Math.floor(order.length * from), Math.max(Math.floor(order.length * from) + 1, Math.ceil(order.length * to)));
  const mean = (k: 0 | 1 | 2): number => some.reduce((sum, c) => sum + c[k], 0) / some.length;
  return [mean(0), mean(1), mean(2)];
}

/** The outline of the face, in the order it goes round. */
const OUTLINE = [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109];
const LIPS = [61, 146, 91, 181, 84, 17, 314, 405, 321, 375, 291, 409, 270, 269, 267, 0, 37, 39, 40, 185];
const MOUTH = [78, 95, 88, 178, 87, 14, 317, 402, 318, 324, 308, 415, 310, 311, 312, 13, 82, 81, 80, 191];
const BROWS = [[70, 63, 105, 66, 107, 55, 65, 52, 53, 46], [300, 293, 334, 296, 336, 285, 295, 282, 283, 276]];
const EYES = [[33, 246, 161, 160, 159, 158, 157, 173, 133, 155, 154, 153, 145, 144, 163, 7], [263, 466, 388, 387, 386, 385, 384, 398, 362, 382, 381, 380, 374, 373, 390, 249]];

/** Which pixels are inside a ring of places. */
export function inside(points: readonly Spot[], ring: readonly number[]): Uint8Array {
  const out = new Uint8Array(HEAD * HEAD);
  const at = ring.map((i) => points[i]!);
  for (let y = 0; y < HEAD; y++) {
    const cuts: number[] = [];
    for (let i = 0; i < at.length; i++) {
      const [p, q] = [at[i]!, at[(i + 1) % at.length]!];
      const v = y + 0.5;
      if (p.y > v !== q.y > v) cuts.push(p.x + ((v - p.y) / (q.y - p.y)) * (q.x - p.x));
    }
    cuts.sort((p, q) => p - q);
    for (let i = 0; i + 1 < cuts.length; i += 2) for (let x = Math.max(0, Math.round(cuts[i]!)); x < Math.min(HEAD, Math.round(cuts[i + 1]!)); x++) out[y * HEAD + x] = 1;
  }
  return out;
}

export interface Measures {
  readonly skin: Lab;
  /** Null where there is next to none. */
  readonly hair: Lab | null;
  readonly cloth: Lab | null;
  readonly lips: Lab | null;
  readonly iris: Lab | null;
  readonly brow: Lab | null;
  readonly frame: Lab | null;
  readonly hat: Lab | null;
  readonly n: Readonly<Record<string, number>>;
}

export function measure(head: Head): Measures {
  const { color, parts, points } = head;
  const at = (i: number): Spot => points[i]!;
  const colors: Lab[] = new Array<Lab>(HEAD * HEAD);
  for (let i = 0; i < HEAD * HEAD; i++) colors[i] = lab(color[i * 3]!, color[i * 3 + 1]!, color[i * 3 + 2]!);

  const [top, chin] = [at(10), at(152)];
  const tall = chin.y - top.y;
  const [left, right] = [at(234).x, at(454).x];
  const middle = (left + right) / 2;
  const half = (right - left) / 2;
  const eyes = (at(33).y + at(133).y + at(263).y + at(362).y) / 4;
  const brows = (at(105).y + at(334).y) / 2;
  const nose = at(2).y;
  const face = inside(points, OUTLINE);
  const each = (x0: number, x1: number, y0: number, y1: number, what: (i: number, x: number, y: number) => void): void => {
    for (let y = Math.max(0, Math.round(y0)); y < Math.min(HEAD, Math.round(y1)); y++) for (let x = Math.max(0, Math.round(x0)); x < Math.min(HEAD, Math.round(x1)); x++) what(y * HEAD + x, x, y);
  };
  /** The share of a box that is one thing, of what of the box is in the photo. */
  const share = (x0: number, x1: number, y0: number, y1: number, is: (i: number) => boolean): number => {
    let [n, all] = [0, 0];
    each(x0, x1, y0, y1, (i) => {
      if (parts[i] === -1) return;
      all++;
      if (is(i)) n++;
    });
    return all === 0 ? 0 : n / all;
  };
  const part = (...kinds: number[]) => (i: number): boolean => kinds.includes(parts[i]!);

  // Skin: a few places that are lit and bare on most faces.
  const bare: Lab[] = [];
  for (const i of [50, 280, 101, 330, 205, 425, 151, 108, 337, 195]) {
    const spot = at(i);
    each(spot.x - tall * 0.055, spot.x + tall * 0.055, spot.y - tall * 0.055, spot.y + tall * 0.055, (k) => {
      if (parts[k] === PART.face) bare.push(colors[k]!);
    });
  }
  const skin = band(bare, 0.2, 0.85) ?? [60, 15, 18];

  // Hair, but not a beard: nothing inside the face from the eyes down.
  const isHair = (i: number): boolean => parts[i] === PART.hair && !(face[i] && Math.floor(i / HEAD) > eyes);
  const strands: Lab[] = [];
  let [high, above, aboveAll] = [HEAD, 0, 0];
  let wide = 0;
  for (let y = 1; y < HEAD - 1; y++) {
    let [inRow, near, l, r] = [0, 0, HEAD, 0];
    for (let x = 1; x < HEAD - 1; x++) {
      const i = y * HEAD + x;
      if (y < eyes && Math.abs(x - middle) < half * 2) aboveAll++;
      if (!isHair(i)) continue;
      inRow++;
      if (y < eyes) above++;
      if (Math.abs(x - middle) < half * 0.6) near++;
      l = Math.min(l, x);
      r = Math.max(r, x);
      if (isHair(i - 1) && isHair(i + 1) && isHair(i - HEAD) && isHair(i + HEAD)) strands.push(colors[i]!);
    }
    if (near >= 3) high = Math.min(high, y);
    if (inRow > 0 && y > top.y - tall * 0.3 && y < eyes) wide = Math.max(wide, (middle - l) / half, (r - middle) / half);
  }

  // How much color the whole photo has: next to none in a black and white one.
  let [chroma, seen] = [0, 0];
  for (let i = 0; i < HEAD * HEAD; i++) {
    if (parts[i] === -1) continue;
    seen++;
    chroma += Math.hypot(colors[i]![1], colors[i]![2]);
  }
  chroma /= Math.max(1, seen);

  /** How far down the hair hangs on one side, in heights of the face under the chin, and whether the photo ends first. */
  const hang = (side: -1 | 1): readonly [low: number, cut: number, share: number] => {
    let [low, cut, area] = [-9, 0, 0];
    for (let y = Math.round(eyes); y < HEAD; y++) {
      let [n, out] = [0, 0];
      const edge = side < 0 ? left : right;
      each(side < 0 ? edge - half * 1.6 : edge - half * 0.15, side < 0 ? edge + half * 0.15 : edge + half * 1.6, y, y + 1, (i) => {
        if (parts[i] === -1) out++;
        else if (isHair(i)) n++;
      });
      if (n >= half * 0.14) {
        low = (y - chin.y) / tall;
        area += n;
      } else if (out > half * 0.9 && (y - chin.y) / tall - low < 0.06) cut = 1;
    }
    return [low, cut, area / (tall * half)];
  };
  const [lowLeft, cutLeft, areaLeft] = hang(-1);
  const [lowRight, cutRight, areaRight] = hang(1);

  // The forehead: hair over it, from the brows up to where a hairline usually is.
  const from = brows - tall * 0.06;
  const fore = top.y + tall * 0.02;
  const third = half * 0.5;
  const fringe = [-1, 0, 1].map((k) => share(middle + k * third - third / 2, middle + k * third + third / 2, fore, from, isHair));
  // Where the hair starts over the middle of the brows.
  let line = 0;
  for (let y = Math.round(from); y > high; y--) {
    if (share(middle - half * 0.3, middle + half * 0.3, y, y + 1, isHair) > 0.5) {
      line = (brows - y) / tall;
      break;
    }
  }

  // How much the hair turns about: strands of straight hair all run one way where they are, curls do not.
  let [turns, strong, count] = [0, 0, 0];
  const light = (x: number, y: number): number => colors[y * HEAD + x]![0];
  const box = Math.max(3, Math.round(tall * 0.05));
  for (let y = box + 1; y < HEAD - box - 1; y += box) {
    for (let x = box + 1; x < HEAD - box - 1; x += box) {
      let [xx, yy, xy, n] = [0, 0, 0, 0];
      each(x - box, x + box + 1, y - box, y + box + 1, (i, px, py) => {
        if (!isHair(i) || !isHair(i - 1) || !isHair(i + 1) || !isHair(i - HEAD) || !isHair(i + HEAD)) return;
        const gx = light(px + 1, py) - light(px - 1, py);
        const gy = light(px, py + 1) - light(px, py - 1);
        xx += gx * gx;
        yy += gy * gy;
        xy += gx * gy;
        n++;
      });
      if (n < (2 * box + 1) ** 2 * 0.8) continue;
      const sum = xx + yy;
      const along = Math.hypot(xx - yy, 2 * xy);
      const power = Math.sqrt(sum / n);
      turns += (1 - along / Math.max(1e-6, sum)) * power;
      strong += power;
      count++;
    }
  }
  // The edge of the hair: how much longer it is than a smooth one.
  let [edge, area] = [0, 0];
  for (let y = 1; y < HEAD - 1; y++) {
    for (let x = 1; x < HEAD - 1; x++) {
      const i = y * HEAD + x;
      if (!isHair(i)) continue;
      area++;
      for (const k of [i - 1, i + 1, i - HEAD, i + HEAD]) if (parts[k] === PART.back || parts[k] === PART.cloth || parts[k] === PART.body) edge++;
    }
  }

  // Something on the head: cloth or a worn thing over the brows.
  const worn = part(PART.worn, PART.cloth);
  const hats: Lab[] = [];
  let [hatTop, hatLeft, hatRight, hatLow] = [HEAD, HEAD, 0, 0];
  each(0, HEAD, 0, brows, (i, x, y) => {
    if (!worn(i) || (face[i] && y > brows - tall * 0.12)) return;
    hats.push(colors[i]!);
    hatTop = Math.min(hatTop, y);
    hatLow = Math.max(hatLow, y);
    hatLeft = Math.min(hatLeft, x);
    hatRight = Math.max(hatRight, x);
  });
  const hatArea = hats.length / (tall * half);
  let hairOver = 0;
  each(middle - half * 0.5, middle + half * 0.5, 0, Math.max(0, hatTop + tall * 0.05), (i) => {
    if (isHair(i)) hairOver++;
  });

  // Glasses: worn things round the eyes, and a dark line over the nose.
  const frames: Lab[] = [];
  each(middle - half * 1.05, middle + half * 1.05, eyes - tall * 0.17, eyes + tall * 0.2, (i) => {
    if (parts[i] === PART.worn) frames.push(colors[i]!);
  });
  const sockets = EYES.map((ring) => inside(points, ring));
  const socket = (i: number): boolean => sockets[0]![i] === 1 || sockets[1]![i] === 1;
  const eyeAll = [0, 0];
  const eyeWorn = [0, 0];
  each(0, HEAD, 0, HEAD, (i) => {
    if (!socket(i)) return;
    const k = sockets[0]![i] === 1 ? 0 : 1;
    eyeAll[k]!++;
    if (parts[i] === PART.worn) eyeWorn[k]!++;
  });

  // A beard: what is darker than the skin, or hair, where beards are.
  const lips = inside(points, LIPS);
  const open = inside(points, MOUTH);
  const mouthHalf = (at(291).x - at(61).x) / 2;
  const mouthX = (at(61).x + at(291).x) / 2;
  const noise = (x0: number, x1: number, y0: number, y1: number): number => {
    let [sum, all] = [0, 0];
    each(x0, x1, y0, y1, (i) => {
      if (!face[i] || lips[i] || open[i] || parts[i] !== PART.face || parts[i - 1] !== PART.face || parts[i + 1] !== PART.face) return;
      all++;
      sum += Math.abs(4 * colors[i]![0] - colors[i - 1]![0] - colors[i + 1]![0] - colors[i - HEAD]![0] - colors[i + HEAD]![0]);
    });
    return all ? sum / all / Math.max(20, skin[0]) * 100: 0;
  };
  const depth = (x0: number, x1: number, y0: number, y1: number): number => {
    const list: Lab[] = [];
    each(x0, x1, y0, y1, (i) => {
      if (face[i] && !lips[i] && !open[i] && (parts[i] === PART.face || parts[i] === PART.hair)) list.push(colors[i]!);
    });
    const mid = band(list, 0.3, 0.7);
    return mid ? (skin[0] - mid[0]) / Math.max(20, skin[0]) : 0;
  };
  const lip = [mouthX - mouthHalf * 0.8, mouthX + mouthHalf * 0.8, nose + (at(0).y - nose) * 0.35, at(0).y] as const;
  const chinBox = [mouthX - mouthHalf * 0.7, mouthX + mouthHalf * 0.7, at(17).y + (chin.y - at(17).y) * 0.25, chin.y - (chin.y - at(17).y) * 0.12] as const;
  const jawLeft = [at(172).x - 1, at(172).x + half * 0.3, at(61).y - tall * 0.02, at(136).y] as const;
  const jawRight = [at(397).x - half * 0.3, at(397).x + 1, at(61).y - tall * 0.02, at(365).y] as const;

  // The parts of the face.
  const wide_ = right - left;
  const eye = (o: number, n: number, u: number, l: number): readonly [number, number, number] => [Math.hypot(at(o).x - at(n).x, at(o).y - at(n).y), at(l).y - at(u).y, at(n).y - at(o).y];
  const [eyeR, eyeL] = [eye(33, 133, 159, 145), eye(263, 362, 386, 374)];
  // The colored ring of an eye shows at both sides of the pupil: the lids cover it over and under.
  const iris: Lab[] = [];
  for (const close of head.eyes) {
    for (let y = EYE * 0.42; y < EYE * 0.66; y++) {
      for (let x = 0; x < EYE; x++) {
        const far = Math.hypot(x + 0.5 - EYE / 2, Math.floor(y) + 0.5 - EYE / 2) / (EYE / 4);
        if (far < 0.5 || far > 0.85) continue;
        const i = (Math.floor(y) * EYE + x) * 3;
        iris.push(lab(close[i]!, close[i + 1]!, close[i + 2]!));
      }
    }
  }
  const browRings = BROWS.map((ring) => inside(points, ring));
  const browColors: Lab[] = [];
  let [browAll, browDark] = [0, 0];
  each(0, HEAD, brows - tall * 0.12, eyes, (i) => {
    if (!browRings[0]![i] && !browRings[1]![i]) return;
    browAll++;
    browColors.push(colors[i]!);
    if (colors[i]![0] < skin[0] * 0.72) browDark++;
  });
  const lipColors: Lab[] = [];
  let [teeth, openAll] = [0, 0];
  each(0, HEAD, nose, chin.y, (i) => {
    if (open[i]) {
      openAll++;
      if (colors[i]![0] > skin[0] * 0.9 && Math.hypot(colors[i]![1], colors[i]![2]) < 26) teeth++;
    } else if (lips[i]) lipColors.push(colors[i]!);
  });
  const clothes: Lab[] = [];
  each(middle - half * 1.8, middle + half * 1.8, chin.y + tall * 0.2, HEAD, (i) => {
    if (parts[i] === PART.cloth) clothes.push(colors[i]!);
  });
  // Something hanging at the ears.
  const ear = (x: number): number => {
    let n = 0;
    each(x - half * 0.35, x + half * 0.35, at(1).y, chin.y + tall * 0.1, (i) => {
      if (parts[i] === PART.worn) n++;
    });
    return n / (tall * half);
  };

  const n = {
    tall, half,
    long: tall / wide_,
    jaw: (at(397).x - at(172).x) / wide_,
    point: (at(400).x - at(176).x) / wide_,
    brow_: (at(332).x - at(103).x) / wide_,
    yaw: (at(1).x - middle) / half,
    above: above / (tall * half * 2),
    high: high === HEAD ? -1 : (top.y - high) / tall,
    wide,
    lowLeft, lowRight, cutLeft, cutRight, areaLeft, areaRight,
    fringeLeft: fringe[0]!, fringeMid: fringe[1]!, fringeRight: fringe[2]!,
    line,
    curl: strong > 0 ? turns / strong : 0,
    rough: count > 0 ? strong / count : 0,
    edge: area > 0 ? edge / Math.sqrt(area) : 0,
    hatArea, hatTop: (top.y - hatTop) / tall, hatLow: (brows - hatLow) / tall, hatWide: hats.length ? (hatRight - hatLeft) / wide_ : 0,
    hairOver: hairOver / (tall * half),
    wrapLeft: share(left - half * 0.35, left - half * 0.08, nose, chin.y, worn), wrapRight: share(right + half * 0.08, right + half * 0.35, nose, chin.y, worn),
    wrapUnder: share(middle - half * 0.4, middle + half * 0.4, chin.y + tall * 0.06, chin.y + tall * 0.25, worn),
    wrapOver: share(middle - half * 0.5, middle + half * 0.5, top.y - tall * 0.12, top.y, worn),
    frames: frames.length / (tall * half),
    eyeWorn: Math.min(eyeWorn[0]! / Math.max(1, eyeAll[0]!), eyeWorn[1]! / Math.max(1, eyeAll[1]!)),
    framesLeft: share(middle - half * 0.9, middle - half * 0.12, eyes - tall * 0.1, eyes + tall * 0.16, part(PART.worn)),
    framesRight: share(middle + half * 0.12, middle + half * 0.9, eyes - tall * 0.1, eyes + tall * 0.16, part(PART.worn)),
    bridge: share(middle - half * 0.14, middle + half * 0.14, eyes - tall * 0.08, eyes + tall * 0.1, part(PART.worn)),
    lipDeep: depth(...lip), chinDeep: depth(...chinBox), jawDeepL: depth(...jawLeft), jawDeepR: depth(...jawRight),
    lipNoise: noise(...lip), chinNoise: noise(...chinBox), jawNoiseL: noise(...jawLeft), jawNoiseR: noise(...jawRight), skinNoise: noise(at(50).x - tall * 0.06, at(50).x + tall * 0.06, at(50).y - tall * 0.06, at(50).y + tall * 0.06),
    eyeWide: (eyeR[0] + eyeL[0]) / 2 / wide_,
    eyeOpen: (eyeR[1] / eyeR[0] + eyeL[1] / eyeL[0]) / 2,
    eyeTilt: (eyeR[2] / eyeR[0] + eyeL[2] / eyeL[0]) / 2,
    eyeGap: (at(362).x - at(133).x) / wide_,
    browTall: ((at(46).y + at(53).y + at(52).y + at(65).y + at(55).y - at(70).y - at(63).y - at(105).y - at(66).y - at(107).y) / 5 + (at(276).y + at(283).y + at(282).y + at(295).y + at(285).y - at(300).y - at(293).y - at(334).y - at(296).y - at(336).y) / 5) / 2 / tall,
    browDark: browAll ? browDark / browAll : 0,
    browArch: ((at(70).y + at(107).y) / 2 - at(105).y + (at(300).y + at(336).y) / 2 - at(334).y) / 2 / tall,
    browHigh: (eyes - brows) / tall,
    noseWide: (at(358).x - at(129).x) / wide_,
    noseLong: (nose - at(168).y) / tall,
    mouthWide: (at(291).x - at(61).x) / wide_,
    lipsFull: (at(17).y - at(14).y + at(13).y - at(0).y) / tall,
    open: (at(14).y - at(13).y) / tall,
    teeth: openAll > 12 ? teeth / openAll : 0,
    smile: ((at(0).y + at(17).y) / 2 - (at(61).y + at(291).y) / 2) / tall,
    mouthAt: (at(13).y - nose) / (chin.y - nose),
    earLeft: ear(left), earRight: ear(right),
    chroma,
  };
  return {
    skin,
    hair: strands.length > tall * half * 0.04 ? band(strands, 0.6, 0.9) : null,
    cloth: band(clothes, 0.3, 0.7),
    lips: band(lipColors, 0.3, 0.7),
    iris: band(iris, 0.3, 0.8),
    brow: band(browColors, 0.1, 0.5),
    frame: band(frames, 0.1, 0.6),
    hat: band(hats, 0.3, 0.7),
    n,
  };
}
