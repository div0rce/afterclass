/**
 * What the sides of Quad's war are trying to draw (campus-territories.ts). Every drawing is a plan, never a
 * picture that lands: painters put it up one pixel at a time. All of it is drawn in code, in the 32 colors of
 * Quad's own palette, and at the board's own grain: one pixel of a drawing is one pixel of the board, so a
 * drawing made larger is redrawn finer (`finer`) and never blown up into blocks.
 */
import { DEFAULT_PALETTE } from '@quad/config';

/** A color is its index in Quad's palette. */
export const CLEAR = 255;
export type Sprite = { w: number; h: number; px: Uint8Array };
type Rand = () => number;
export type Art = { name: string; group: string; make: (random: Rand) => Sprite };

/** Quad's palette as the picture's memory holds it: red in the lowest byte, always opaque. */
export const PALETTE = Uint32Array.from(DEFAULT_PALETTE.colors, ({ hex }) => {
  const n = parseInt(hex.slice(1), 16);
  return (0xff000000 | (n & 0xff) << 16 | (n & 0xff00) | n >> 16) >>> 0;
});
/** The next color down for each, for the shaded side of a drawing. */
const DARK = [6, 1, 11, 23, 18, 13, 7, 8, 9, 1, 2, 12, 1, 14, 30, 13, 31, 4, 9, 20, 3, 3, 23, 1, 25, 26, 27, 1, 29, 27, 12, 13];
export const pick = <T>(items: readonly T[], random: Rand) => items[Math.floor(random() * items.length)]!;

// 5x7 glyphs, one hex byte per row.
const GLYPHS: Record<string, string> = {
  ...Object.fromEntries([...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].map((c, i) => [c, [
    '0e11111f111111','1e11111e11111e','0f10101010100f','1e11111111111e','1f10101e10101f','1f10101e101010',
    '0e11101711110e','1111111f111111','0e04040404040e','0702020212120c','11121418141211','1010101010101f',
    '111b1515111111','11191915131311','0e11111111110e','1e11111e101010','0e11111115120d','1e11111e141211',
    '0f10100e01011e','1f040404040404','1111111111110e','11111111110a04','11111115151b11','11110a040a1111',
    '11110a04040404','1f01020408101f'][i]!])),
  ...Object.fromEntries([...'0123456789'].map((c, i) => [c, ['0e11131519110e','040c040404040e','0e11010204081f',
    '1f02040201110e','02060a121f0202','1f101e0101110e','0608101e11110e','1f010204080808','0e11110e11110e',
    '0e11110f01020c'][i]!])),
  Γ: '1f101010101010', Δ: '04040a0a11111f', Θ: '0e11111f11110e', Λ: '040a0a11111111', Π: '1f111111111111',
  Σ: '1f10080408101f', Φ: '040e1515150e04', Ψ: '1515150e040404', Ω: '0e1111110a0a1b',
  ' ': '00000000000000', '>': '08040201020408', '_': '0000000000001f', '-': '0000001f000000', '!': '04040404040004',
};
const textWidth = (s: string) => s.length * 6 - 1;

class Pad implements Sprite {
  w: number; h: number; px: Uint8Array;
  constructor(w: number, h: number) { this.w = w; this.h = h; this.px = new Uint8Array(w * h).fill(CLEAR); }
  get(x: number, y: number) { return x >= 0 && y >= 0 && x < this.w && y < this.h ? this.px[y * this.w + x]! : CLEAR; }
  set(x: number, y: number, c: number) { if (x >= 0 && y >= 0 && x < this.w && y < this.h) this.px[y * this.w + x] = c; return this; }
  rect(x: number, y: number, w: number, h: number, c: number) {
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) this.set(x + i, y + j, c);
    return this;
  }
  ring(x: number, y: number, w: number, h: number, c: number) {
    return this.rect(x, y, w, 1, c).rect(x, y + h - 1, w, 1, c).rect(x, y, 1, h, c).rect(x + w - 1, y, 1, h, c);
  }
  /** A filled circle about the middle of a pixel; `d` is twice its radius, so everything stays whole numbers. */
  disc(cx: number, cy: number, d: number, c: number) {
    for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) if (4 * ((x - cx) ** 2 + (y - cy) ** 2) <= d * d) this.set(x, y, c);
    return this;
  }
  text(s: string, x: number, y: number, c: number) {
    [...s].forEach((ch, n) => {
      const g = GLYPHS[ch] ?? GLYPHS[' ']!;
      for (let row = 0; row < 7; row++) {
        const bits = parseInt(g.slice(row * 2, row * 2 + 2), 16);
        for (let col = 0; col < 5; col++) if (bits & (16 >> col)) this.set(x + n * 6 + col, y + row, c);
      }
    });
    return this;
  }
  /** Ink the silhouette's rim, the way crews outline their art against the neighbors. */
  outline(c: number) {
    const was = new Pad(this.w, this.h);
    was.px.set(this.px);
    for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) {
      if (was.get(x, y) !== CLEAR && (was.get(x - 1, y) === CLEAR || was.get(x + 1, y) === CLEAR || was.get(x, y - 1) === CLEAR || was.get(x, y + 1) === CLEAR)) this.set(x, y, c);
    }
    return this;
  }
  /** One color gives way to its darker one towards the bottom, in a checker and then whole. */
  shade(c: number) {
    for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) {
      if (this.get(x, y) === c && (y * 6 > this.h * 5 || (y * 3 > this.h * 2 && (x + y) % 2 === 0))) this.set(x, y, DARK[c]!);
    }
    return this;
  }
  blit(s: Sprite, x: number, y: number) {
    for (let j = 0; j < s.h; j++) for (let i = 0; i < s.w; i++) { const c = s.px[j * s.w + i]!; if (c !== CLEAR) this.set(x + i, y + j, c); }
    return this;
  }
}

/** Twice the size with its slants and curves drawn in at the new grain (the Scale2x rule), not in blocks of four. */
function finer(s: Sprite): Pad {
  const p = new Pad(s.w * 2, s.h * 2), at = (x: number, y: number) => (x >= 0 && y >= 0 && x < s.w && y < s.h ? s.px[y * s.w + x]! : CLEAR);
  for (let y = 0; y < s.h; y++) for (let x = 0; x < s.w; x++) {
    const c = at(x, y), up = at(x, y - 1), down = at(x, y + 1), left = at(x - 1, y), right = at(x + 1, y);
    const turn = up !== down && left !== right;
    p.px[y * 2 * p.w + x * 2] = turn && left === up ? left : c;
    p.px[y * 2 * p.w + x * 2 + 1] = turn && up === right ? right : c;
    p.px[(y * 2 + 1) * p.w + x * 2] = turn && left === down ? left : c;
    p.px[(y * 2 + 1) * p.w + x * 2 + 1] = turn && down === right ? right : c;
  }
  return p;
}
const words = (s: string, c: number, times: number): Sprite => {
  let p: Sprite = new Pad(textWidth(s), 7).text(s, 0, 0, c);
  for (let n = 0; n < times; n++) p = finer(p);
  return p;
};
const stack = (sprites: Sprite[], across: boolean, gap = 1): Pad => {
  const long = sprites.reduce((n, s) => n + (across ? s.w : s.h), gap * (sprites.length - 1));
  const wide = Math.max(...sprites.map(s => across ? s.h : s.w));
  const p = across ? new Pad(long, wide) : new Pad(wide, long);
  let at = 0;
  for (const s of sprites) {
    if (across) p.blit(s, at, (wide - s.h) >> 1); else p.blit(s, (wide - s.w) >> 1, at);
    at += (across ? s.w : s.h) + gap;
  }
  return p;
};

const INK: Record<string, number> = {
  k: 1, w: 0, r: 2, R: 11, m: 12, o: 14, a: 13, y: 15, Y: 16, g: 4, G: 18, l: 17, b: 21, B: 22, N: 23, c: 19, C: 20,
  p: 27, v: 25, V: 24, P: 28, M: 29, n: 30, t: 31, s: 7, S: 6, d: 8, D: 9, q: 10,
};
const grid = (rows: string[]): Pad => {
  const p = new Pad(Math.max(...rows.map(r => r.length)), rows.length);
  rows.forEach((row, y) => [...row].forEach((ch, x) => p.set(x, y, INK[ch] ?? CLEAR)));
  return p;
};
/** At the size it was drawn, or redrawn at twice that. */
const sprite = (rows: string[]) => (random: Rand): Sprite => random() < .5 ? grid(rows) : finer(grid(rows));
const either = (make: () => Sprite) => (random: Rand): Sprite => random() < .35 ? finer(make()) : make();

/** Greek letters on their org's field: a flag, shield, pennant or badge, small or large. */
const crest = (letters: string, field: number, ink: number, trim: number) => (random: Rand): Sprite => {
  const big = letters.length < 4 && random() < .4 ? 1 : 0, style = Math.floor(random() * 4);
  const face = words(letters, ink, big), pad = 3 + big, bw = face.w + pad * 2, bh = face.h + pad * 2;
  const point = style === 1 ? Math.floor(bw / 3) : 0, tail = style === 2 ? bh >> 1 : 0;
  const p = new Pad(bw + tail, bh + point);
  p.rect(0, 0, bw, bh, field);
  for (let r = 0; r < point; r++) { const inset = Math.floor((r + 1) * bw / (2 * (point + 1))); p.rect(inset, bh + r, bw - 2 * inset, 1, field); }
  for (let c = 0; c < tail; c++) p.rect(bw + c, c + 1, 1, Math.max(1, bh - 2 * (c + 1)), field);
  if (style === 3) for (const [x, y] of [[0, 0], [bw - 1, 0], [0, bh - 1], [bw - 1, bh - 1]] as const) p.set(x, y, CLEAR);
  p.shade(field).outline(trim);
  if (big) p.blit(words(letters, DARK[field]!, 1), pad + 1, pad + 1);
  return p.blit(face, pad, pad);
};

const plate = (text: string, field: number, ink: number, frame: number, pole = false): Pad => {
  const lines = text.split('\n'), inner = Math.max(...lines.map(textWidth)), bw = inner + 6, bh = lines.length * 8 + 5;
  const p = new Pad(bw, bh + (pole ? 7 : 0));
  if (pole) p.rect((bw >> 1) - 1, bh, 2, 7, 7);
  p.rect(0, 0, bw, bh, field).shade(field).ring(0, 0, bw, bh, 1);
  if (frame !== CLEAR) p.ring(1, 1, bw - 2, bh - 2, frame);
  lines.forEach((l, n) => p.text(l, 3 + ((inner - textWidth(l)) >> 1), 3 + n * 8, ink));
  return p;
};
const sign = (text: string, field: number, ink: number, frame: number, pole = false) => () => plate(text, field, ink, frame, pole);

/** A campus bus in profile, its route lit up on the destination sign. */
const bus = (route: string) => (): Sprite => {
  const sw = textWidth(route) + 4, w = Math.max(38, sw + 26), p = new Pad(w, 18);
  p.rect(2, 0, w - 4, 1, 6).rect(1, 1, w - 2, 1, 0).rect(0, 2, w, 12, 0);
  p.rect(0, 10, w, 3, 2).rect(0, 13, w, 1, 11);
  p.rect(2, 2, sw, 9, 1).text(route, 4, 3, 13);
  for (let x = sw + 4; x + 5 <= w - 8; x += 6) p.rect(x, 3, 5, 5, 23).rect(x, 3, 2, 2, 21);
  p.rect(w - 7, 3, 5, 9, 23).rect(w - 7, 3, 2, 4, 21).rect(w - 5, 3, 1, 9, 6);
  p.outline(1);
  for (const cx of [8, w - 11]) p.disc(cx, 14, 7, 1).disc(cx, 14, 3, 7);
  p.set(w - 1, 11, 15);
  return p;
};

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
/** `n` of `of` along a run of colors, the step between two of them dithered. Whole numbers all the way. */
const ramp = (colors: readonly number[], n: number, of: number, x: number, y: number) => {
  const v = Math.max(0, Math.min(16 * of * (colors.length - 1) - 1, 16 * n * (colors.length - 1))), i = Math.floor(v / (16 * of));
  return colors[v - i * 16 * of > (BAYER[(y & 3) * 4 + (x & 3)]! + 1) * of ? i + 1 : i]!;
};
const DUSK = [27, 29, 10, 13, 15], NIGHT = [1, 23, 22], WATER = [21, 3, 22];

function raritan(random: Rand): Sprite {
  const w = 46, h = 30, p = new Pad(w, h), shore = 18, sun = 12 + Math.floor(random() * 22);
  for (let y = 0; y < shore; y++) for (let x = 0; x < w; x++) p.set(x, y, ramp(DUSK, y, shore, x, y));
  p.disc(sun, shore - 3, 11, 16);
  for (let x = 0; x < w; x++) { const up = [2, 3, 3, 2, 1, 1, 2, 4, 3, 1, 1][x % 11]!; p.rect(x, shore - up, 1, up, 18); }
  for (let y = shore; y < h; y++) for (let x = 0; x < w; x++) {
    p.set(x, y, Math.abs(x - sun) * 3 < 15 - (y - shore) && (x + y) % 2 ? 15 : ramp(WATER, y - shore, h - shore, x, y));
  }
  return p.outline(1);
}
function pines(random: Rand): Sprite {
  const w = 42, h = 30, p = new Pad(w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) p.set(x, y, ramp(NIGHT, y, h, x, y));
  for (let n = 0; n < 14; n++) p.set(Math.floor(random() * w), Math.floor(random() * 14), 0);
  p.disc(32, 7, 8, 16).disc(34, 6, 6, 1);
  for (const [cx, top, c] of [[4, 12, 4], [13, 8, 18], [22, 13, 4], [30, 10, 18], [39, 12, 4]] as const) {
    for (let y = top; y < h; y++) { const half = (y - top) % 6 + ((y - top) >> 2); p.rect(cx - half, y, half * 2 + 1, 1, c); }
  }
  return p.outline(1);
}
/** The home side on a Saturday: the stands in scarlet, black and white, the field mown in stripes. */
function stadium(random: Rand): Sprite {
  const w = 72, h = 40, p = new Pad(w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) p.set(x, y, pick([2, 2, 2, 11, 0, 1, 31], random));
  for (let x = 7; x < w - 7; x++) p.rect(x, 7, 1, h - 14, ((x - 7) >> 2) & 1 ? 4 : 17);
  p.rect(7, 7, 7, h - 14, 2).rect(w - 14, 7, 7, h - 14, 2);
  for (let x = 14; x <= w - 14; x += 6) p.rect(x, 7, 1, h - 14, 0);
  p.ring(7, 7, w - 14, h - 14, 0);
  const r = words('R', 2, 1);
  p.blit(words('R', 1, 1), 32, 14).blit(r, 31, 13);
  return p.outline(1);
}
function lettering(text: string, times: number, field: number, ink: number, shade: number, rim: number): Sprite {
  const face = words(text, ink, times), deep = 1 << (times - 1), pad = 3 + deep;
  const p = new Pad(face.w + pad * 2, face.h + pad * 2).rect(0, 0, face.w + pad * 2, face.h + pad * 2, field).shade(field).outline(rim);
  for (let n = deep; n > 0; n--) p.blit(words(text, shade, times), pad + n, pad + n);
  return p.blit(face, pad, pad);
}

const HEART = ['.kk...kk.', 'krrk.krrk', 'krwrkrrrk', 'krrrrrrRk', '.krrrrRk.', '..krrRk..', '...kRk...', '....k....'];
const CUP = ['wwwww', 'rrrrR', 'rqrrR', '.rrR.', '.rrR.', '.RRR.'];
const DUMBBELL = ['dk.....kd', 'ddk...kdd', 'ddkssskdd', 'ddk...kdd', 'dk.....kd'];
const SQUIRREL = [
  '...........nnnn...', '..k..k....nannnn..', '..nk.nk..naannnnn.', '.knnnnnk.nannnnnnk', '.nnnnnnn.nanannnnk', 'nnkwnnnnknannnnnnk', 'nnkknnnnknanannnnk',
  'mnnnnnnnkknnannnnk', '.kttnnnk.knnnannnk', '..ktnnnnk.knnnnnk.', '..knnnnnnk.knnnk..', '.knnttnnnnkknnk...', 'ynnktttnnnnknnk...', 'aank.ttnnnnnnk....', '.kk..ttnnnnnk.....', '....kktnnnnk......', '...knnnknnnk......', '...kkkkkkkk.......',
];
const SLICE = ['nnnnnnnnnnnnn', 'aaaaaaaaaaaan', '.yyyrryyyyyn.', '.yyrrrryyyan.', '..yyrryyyan..', '..yyyyyrran..', '...yyyrrrn...', '...yyyyrn....', '....yryan....', '....yyan.....', '.....yn......', '.....an......'];
const FLAME = ['.....r......', '.....rr.....', '..r..rrr....', '..rr.rorr...', '..rrrroor.r.', '.rroroaorrr.', '.roooaaoorr.', 'rrooayaaoorr', 'rooayyyaaoor', 'rooayYYyaoor', '.rooyYYyaor.', '..rooyyaor..', '...rrrrrr...'];
const SNAIL = ['k.k.........', 'w.w..kkkk...', 'kkk.kPMMPk..', 'kYk.kMPPMPk.', 'kYYkPMPkMMk.', '.kYYkMPMPMk.', '.kYYYkMMMkk.', '..kYYYYYYYYk', '...kkkkkkkk.'];
const CAT = ['.kk......kk.', '.kakk..kkak.', '.kaaakkaaak.', '.kaoaaaaoak.', 'kaaaaaaaaaak', 'kakwaaaakwak', 'kakkaaaakkak', 'kaaaaPPaaaak', 'kYYakaakaYYk', '.kYYakkaYYk.', '..kkaaaakk..', '....kkkk....'];
const BOBA = ['......kk..', '.....kM...', '....kMk...', '.kkkkkkkk.', 'kwwwwwwwwk', '.kttttttk.', '.ktwttttk.', '.ktwttttk.', '.ktttnttk.', '.ktnttntk.', '.ktntnttk.', '..kntntk..', '..kkkkkk..'];
const FROG = ['.kkk...kkk..', 'kgwgk.kgwgk.', 'kgkggkggkgk.', 'kggggggggggk', 'kglggggggglk', 'kgkllllllkgk', '.kgkkkkkkgk.', '.kllgggglGk.', 'kgGkllllkGgk', 'kkk.kkkk.kkk'];
const GHOST = ['...kkkkk...', '..kwwwwwk..', '.kwwwwwwSk.', '.kwkwwwkSk.', '.kwkwwwkSk.', '.kwwwwwwSk.', '.kwPwwwPSk.', '.kwwwkwwSk.', '.kwwwwwwSk.', '.kwwkwwkSk.', '..kk.kk.k..'];
const MUSHROOM = ['....kkkkk...', '..kkrrrwwk..', '.kwwrrrwwRk.', 'krwwrrrrrrRk', 'krrrrwwrrrRk', 'krrrrwwrrwRk', 'kwrrrrrrrwRk', '.kkkkkkkkkk.', '..kYkYYkYk..', '..kYkYYkYk..', '..ktYYYYtk..', '...kkkkkk...'];
const SWORD = ['..........kkk', '.........kcwk', '........kcwck', '.......kcwck.', '......kcwck..', '.kk..kcwck...', '.kakkcwck....', '..kakwck.....', '...kakk......', '..knkak......', '.knk.kkk.....', 'kak..........', 'kk...........'];
const TICKET = ['kkkkkkkkkkkkkkkkkkkk', 'kyyyyyayyyyyyyyyyyyk', 'kyyyyyyyyyykkyyyyyyk', 'kkyyyyayyyykkyyyyykk', '.kyyyyyyykkkkkkyyyk.', '.kyyyyayyykkkkyyyyk.', 'kkyyyyyyyykkkkyyyykk', 'kyyyyyayykkyykkyyyyk', 'kaaaaaaaaaaaaaaaaaak', 'kkkkkkkkkkkkkkkkkkkk'];
const PENGUIN = ['...kkkkk...', '..kkkkkkk..', '..kwkkkwk..', '..kkaaakk..', '.kkwwwwwkk.', '.kwwwwwwwk.', 'kkwwwwwwwkk', 'kkwwwwwwwkk', '.kwwwwwwwk.', '.kkwwwwwkk.', '..aaa.aaa..'];

/** The home side's own name: the two drawings with the most hands behind them. */
export const HOME = ['RU', 'RUTGERS'];

export const ARTS: Art[] = [
  { name: 'RU', group: 'rutgers', make: () => lettering('RU', 2, 2, 0, 12, 1) },
  { name: 'RUTGERS', group: 'rutgers', make: () => lettering('RUTGERS', 1, 1, 0, 2, 2) },
  { name: 'SHI Stadium', group: 'rutgers', make: stadium },

  // Greek life, in the palette color nearest each org's own. They all fight each other.
  ...([
    ['ZTA', 20, 0, 8], ['ZBT', 3, 0, 15], ['XΦ', 2, 0, 22], ['ΔΦ', 0, 22, 22], ['ΓΦB', 31, 12, 12], ['AKΔΦ', 27, 15, 15],
    ['ΔX', 2, 16, 16], ['ΔKE', 21, 15, 11], ['KΔ', 4, 0, 0], ['ΣX', 22, 5, 5], ['ΠKA', 12, 5, 5], ['AΦ', 12, 6, 6],
    ['TKE', 11, 6, 7], ['ΣAE', 27, 5, 5], ['ΣΦE', 27, 0, 2], ['ΘX', 2, 0, 0], ['KKΓ', 6, 23, 23], ['AΔΠ', 21, 0, 0],
    ['ΣK', 24, 12, 12], ['AXΩ', 2, 0, 4],
    // The Divine Nine.
    ['AΦA', 1, 5, 5], ['AKA', 28, 4, 4], ['KAΨ', 11, 16, 16], ['ΩΨΦ', 27, 5, 5], ['ΔΣΘ', 2, 16, 16], ['ΦBΣ', 22, 0, 0],
    ['ZΦB', 0, 22, 22], ['ΣΓP', 22, 5, 5], ['IΦΘ', 30, 5, 5],
  ] as const).map(([name, field, ink, trim]) => ({ name, group: 'greek', make: crest(name, field, ink, trim) })),

  ...['LX', 'A', 'H', 'EE', 'F', 'REXB', 'B', 'C'].map(route => ({ name: `${route} bus`, group: 'bus', make: bus(route) })),
  ...['EASTON AVE', 'COLLEGE AVE', 'GEORGE ST', 'HAMILTON ST'].map(name => ({ name, group: 'street', make: sign(name, 18, 0, 0, true) })),
  { name: 'Exit 9', group: 'street', make: sign('EXIT 9\nNJ TPKE', 18, 0, 0) },
  ...['LIVI\nDINING', 'BUSCH\nDINING', 'NEILSON\nDINING', 'THE\nATRIUM'].map(name => ({ name, group: 'dining', make: sign(name, 9, 16, 30) })),
  { name: 'Taylor ham', group: 'nj', make: sign('TAYLOR\nHAM', 28, 12, 12) },
  { name: 'Pork roll', group: 'nj', make: sign('PORK\nROLL', 31, 12, 12) },
  { name: 'RU screw', group: 'culture', make: sign('RU\nSCREW', 1, 2, 2) },
  { name: 'Grease trucks', group: 'culture', make: () => stack([plate('GREASE TRUCK', 15, 2, 2), fatSandwich()], false) },
  { name: 'Touse', group: 'party', make: () => stack([cups(), plate('TOUSE', 1, 0, CLEAR)], false) },
  { name: 'Bouse', group: 'party', make: () => stack([house(), plate('BOUSE', 2, 0, CLEAR)], false) },
  { name: 'Werblin', group: 'culture', make: () => stack([grid(DUMBBELL), plate('WERBLIN', 2, 0, 0), grid(DUMBBELL)], true) },
  { name: 'Alexander Library', group: 'culture', make: sign('ALEX\nLIBRARY', 30, 16, 12) },
  { name: 'USACS', group: 'clubs', make: () => terminal('>USACS') },
  { name: 'RUSLUG', group: 'clubs', make: () => stack([grid(PENGUIN), plate('RUSLUG', 15, 1, 1)], true) },
  { name: 'RUOC', group: 'clubs', make: () => stack([mountain(), plate('RUOC', 18, 0, 0)], false) },
  { name: 'Finals week', group: 'culture', make: sign('FINALS\nWEEK', 0, 2, 2) },

  // Afterclass's own: the ticket, the squirrel, the slice, the streak.
  { name: 'Ticket', group: 'afterclass', make: either(() => grid(TICKET)) },
  { name: 'Squirrel', group: 'afterclass', make: either(() => grid(SQUIRREL)) },
  { name: 'Slice', group: 'afterclass', make: sprite(SLICE) },
  { name: 'Streak', group: 'afterclass', make: sprite(FLAME) },

  // Gaming and random pretty things.
  { name: 'Last hearts', group: 'gaming', make: () => stack([grid(HEART), grid(HEART), grid(HEART.map(r => r.replace(/[rRw]/g, 'S')))], true) },
  { name: 'Sword', group: 'gaming', make: sprite(SWORD) },
  { name: 'Nat 20', group: 'gaming', make: either(d20) },
  { name: 'Ghost', group: 'gaming', make: sprite(GHOST) },
  { name: 'Mushroom', group: 'gaming', make: sprite(MUSHROOM) },
  { name: 'Heart', group: 'cute', make: sprite(HEART) },
  { name: 'Cat', group: 'cute', make: sprite(CAT) },
  { name: 'Boba', group: 'cute', make: sprite(BOBA) },
  { name: 'Frog', group: 'cute', make: sprite(FROG) },
  { name: 'Snail', group: 'cute', make: sprite(SNAIL) },
  { name: 'Sunflower', group: 'cute', make: () => sunflower() },
  { name: 'Raritan sunset', group: 'scene', make: raritan },
  { name: 'Pine barrens night', group: 'scene', make: pines },
];

function fatSandwich(): Sprite {
  const p = new Pad(28, 14);
  p.rect(2, 0, 24, 1, 13).rect(1, 1, 26, 3, 13).rect(2, 3, 24, 1, 14);
  for (const x of [4, 9, 14, 19, 23]) p.set(x, 1 + (x & 1), 16);
  p.rect(0, 4, 28, 2, 30).rect(0, 6, 28, 1, 16);
  for (let x = 0; x < 28; x++) if (x % 3) p.rect(x, 7, 1, 2, 15);
  for (let x = 0; x < 28; x++) p.set(x, 9 + (x & 1), 17).set(x, 10 - (x & 1), 4);
  p.rect(0, 11, 28, 1, 2).rect(1, 12, 26, 2, 13);
  return p.outline(1);
}
function cups(): Sprite {
  const cup = grid(CUP);
  return stack([1, 2, 3, 4].map(n => stack(Array.from({ length: n }, () => cup), true)), false, 0);
}
function house(): Sprite {
  const p = new Pad(23, 19);
  for (let y = 0; y < 9; y++) p.rect(11 - y - 2, y, (y + 2) * 2 + 1, 1, y % 3 === 2 ? 11 : 2);
  p.rect(2, 9, 19, 10, 31);
  for (let y = 11; y < 19; y += 2) p.rect(2, y, 19, 1, 13);
  for (const x of [4, 14]) p.rect(x, 11, 5, 4, 12).rect(x + 1, 12, 3, 2, 15);
  p.rect(10, 13, 3, 6, 30).set(12, 16, 15);
  return p.outline(1);
}
function terminal(text: string): Sprite {
  const p = new Pad(textWidth(text) + 14, 18);
  p.rect(0, 0, p.w, p.h, 9).rect(0, 0, p.w, 4, 6);
  [10, 15, 4].forEach((c, i) => p.set(2 + i * 2, 2, c));
  return p.text(text, 4, 7, 17).rect(textWidth(text) + 6, 7, 4, 7, 17).outline(1);
}
function mountain(): Sprite {
  const p = new Pad(27, 14);
  p.disc(21, 3, 6, 15);
  for (let y = 0; y < 14; y++) for (let x = 12 - y; x <= 12 + y; x++) p.set(x, y, y < 4 || (y < 6 && (x + y) % 3 === 0) ? (x > 12 ? 6 : 0) : x > 12 + (y % 3) ? 18 : 4);
  for (let y = 7; y < 14; y++) p.rect(21 - (y - 7), y, (y - 7) * 2 + 1, 1, 17);
  return p.outline(1);
}
function d20(): Sprite {
  const p = new Pad(19, 19);
  for (let y = 0; y < 19; y++) { const inset = Math.max(0, 5 - y, y - 13); p.rect(inset, y, 19 - inset * 2, 1, y > 13 ? 27 : 26); }
  for (let i = 0; i < 9; i++) p.rect(9 - i, 1 + i, 1 + i * 2, 1, 25);
  for (let i = 0; i < 9; i++) { p.set(9 - i, 1 + i, 24); p.set(9 + i, 1 + i, 24); }
  return p.outline(1).text('20', 4, 7, 0);
}
function sunflower(): Sprite {
  const p = new Pad(17, 25);
  p.disc(8, 8, 15, 15);
  for (const [x, y] of [[8, 1], [3, 3], [13, 3], [1, 8], [15, 8], [3, 13], [13, 13], [8, 15]] as const) p.set(x, y, 13);
  p.disc(8, 8, 8, 12);
  for (let y = 5; y < 12; y++) for (let x = 5; x < 12; x++) if (p.get(x, y) === 12 && (x + y) % 2) p.set(x, y, 30);
  p.outline(1);
  return p.rect(8, 17, 1, 8, 18).rect(4, 19, 4, 2, 4).rect(9, 21, 4, 2, 4).rect(3, 18, 2, 1, 17).rect(12, 20, 2, 1, 17);
}

/**
 * Open ground is never empty: it is somebody's flag. Each pattern runs across the whole board and has no
 * edge of its own, so a flag is as large, and as ragged, as the ground its painters hold.
 */
export const FLAGS: { name: string; at: (x: number, y: number) => number }[] = [
  { name: 'Scarlet', at: (x, y) => (x + y) % 12 < 3 ? 11 : 2 },
  { name: 'Dusk', at: (x, y) => ramp([27, 26, 29, 10, 13, 15], y % 60, 60, x, y) },
  { name: 'Night', at: (x, y) => (x * 7 + y * 13) % 89 === 0 ? 16 : (x * 5 + y * 11) % 97 === 0 ? 24 : 23 },
  { name: 'Checker', at: (x, y) => ((x >> 2) + (y >> 2)) % 2 ? 1 : 0 },
  { name: 'River', at: (x, y) => (y + [0, 1, 2, 2, 1, 0][x % 6]!) % 7 === 0 ? 19 : (y + [0, 1, 2, 2, 1, 0][x % 6]!) % 7 === 1 ? 21 : 3 },
  { name: 'Hearts', at: (x, y) => { const row = Math.floor(y / 8), i = (x + (row % 2) * 4) % 8, line = ['.X.X....', 'XXXXX...', 'XXXXX...', '.XXX....', '..X.....'][y % 8]; return line?.[i] === 'X' ? 0 : 28; } },
  { name: 'Rainbow', at: (_, y) => [2, 14, 15, 4, 22, 27][Math.floor(y / 4) % 6]! },
  { name: 'Lawn', at: (x, y) => (x * 11 + y * 7) % 53 === 0 ? 16 : (x >> 3) % 2 ? 4 : 18 },
  { name: 'Gold', at: (x, y) => (x + y * 2) % 8 < 2 ? 13 : 15 },
  { name: 'Brick', at: (x, y) => y % 4 === 3 || (x + (y >> 2) % 2 * 4) % 8 === 7 ? 31 : 11 },
];
