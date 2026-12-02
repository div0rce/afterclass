/**
 * The Rutgers board's artwork, drawn in code: every piece is its own silhouette (no square tiles), and each
 * reads as the thing it is — Greek letters in their org colours, real bus route signs, street signs, food.
 */
export type Sprite = { w: number; h: number; px: Uint32Array };
type Rand = () => number;
/** `top` pieces are undisputed (never raided or painted over); `fixed` ones are never raided but can be overlapped. */
export type Art = { name: string; group: string; top?: boolean; fixed?: boolean; make: (random: Rand) => Sprite };

export const rgb = (hex: string) => {
  const n = parseInt(hex.slice(1), 16);
  return (0xff000000 | (n & 0xff) << 16 | (n & 0xff00) | n >> 16) >>> 0;
};
export const pick = <T>(items: readonly T[], random: Rand) => items[Math.floor(random() * items.length)]!;
const dark = (c: number) => (0xff000000 | ((c >> 16 & 0xff) * .55) << 16 | ((c >> 8 & 0xff) * .55) << 8 | (c & 0xff) * .55) >>> 0;

export const PLACE = ['#6d001a','#be0039','#ff4500','#ffa800','#ffd635','#fff8b8','#00a368','#00cc78','#7eed56','#00756f',
  '#009eaa','#00ccc0','#2450a4','#3690ea','#51e9f4','#493ac1','#6a5cff','#94b3ff','#811e9f','#b44ac0','#e4abff',
  '#de107f','#ff3881','#ff99aa','#6d482f','#9c6926','#ffb470','#000000','#515252','#898d90','#d4d7d9','#ffffff'].map(rgb);
const [BLACK, WHITE, SCARLET, GRAY] = ['#000000', '#ffffff', '#be0039', '#898d90'].map(rgb) as [number, number, number, number];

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
  Γ: '1f101010101010', Δ: '040a0a1111111f', Θ: '0e11111f11110e', Λ: '040a0a11111111', Π: '1f111111111111',
  Σ: '1f10080408101f', Φ: '040e1515150e04', Ψ: '1515150e040404', Ω: '0e1111110a0a1b',
  ' ': '00000000000000', '>': '08040201020408', '_': '0000000000001f', '-': '0000001f000000', '!': '04040404040004',
};
const textWidth = (s: string, k: number) => (s.length * 6 - 1) * k;

class Pad implements Sprite {
  w: number; h: number; px: Uint32Array;
  constructor(w: number, h: number) { this.w = w; this.h = h; this.px = new Uint32Array(w * h); }
  get(x: number, y: number) { return x >= 0 && y >= 0 && x < this.w && y < this.h ? this.px[y * this.w + x]! : 0; }
  set(x: number, y: number, c: number) { if (x >= 0 && y >= 0 && x < this.w && y < this.h) this.px[y * this.w + x] = c; }
  rect(x: number, y: number, w: number, h: number, c: number) {
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) this.set(x + i, y + j, c);
  }
  ring(x: number, y: number, w: number, h: number, c: number) {
    this.rect(x, y, w, 1, c); this.rect(x, y + h - 1, w, 1, c); this.rect(x, y, 1, h, c); this.rect(x + w - 1, y, 1, h, c);
  }
  disc(cx: number, cy: number, r: number, c: number) {
    for (let y = Math.floor(cy - r); y <= cy + r; y++) for (let x = Math.floor(cx - r); x <= cx + r; x++) {
      if ((x - cx) ** 2 + (y - cy) ** 2 <= r * r) this.set(x, y, c);
    }
  }
  text(s: string, x: number, y: number, k: number, c: number) {
    [...s].forEach((ch, n) => {
      const g = GLYPHS[ch] ?? GLYPHS[' ']!;
      for (let row = 0; row < 7; row++) {
        const bits = parseInt(g.slice(row * 2, row * 2 + 2), 16);
        for (let col = 0; col < 5; col++) if (bits & (16 >> col)) this.rect(x + (n * 6 + col) * k, y + row * k, k, k, c);
      }
    });
  }
  /** Ink the silhouette's rim, the way r/place crews outline their art against the neighbours. */
  outline(c: number) {
    const was = new Pad(this.w, this.h);
    was.px.set(this.px);
    for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) {
      if (was.get(x, y) && (!was.get(x - 1, y) || !was.get(x + 1, y) || !was.get(x, y - 1) || !was.get(x, y + 1))) this.set(x, y, c);
    }
    return this;
  }
  blit(s: Sprite, x: number, y: number) {
    for (let j = 0; j < s.h; j++) for (let i = 0; i < s.w; i++) { const c = s.px[j * s.w + i]!; if (c) this.set(x + i, y + j, c); }
    return this;
  }
}

const scale = (s: Sprite, k: number): Sprite => {
  if (k === 1) return s;
  const p = new Pad(s.w * k, s.h * k);
  for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) p.px[y * p.w + x] = s.px[Math.floor(y / k) * s.w + Math.floor(x / k)]!;
  return p;
};
const stack = (sprites: Sprite[], across: boolean, gap = 1): Sprite => {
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

const INK: Record<string, number> = Object.fromEntries(Object.entries({
  k: '#000000', w: '#ffffff', r: '#be0039', R: '#6d001a', o: '#ff4500', a: '#ffa800', y: '#ffd635', Y: '#fff8b8',
  g: '#00a368', G: '#00756f', l: '#7eed56', b: '#3690ea', B: '#2450a4', c: '#51e9f4', p: '#811e9f', v: '#b44ac0',
  P: '#ff99aa', n: '#6d482f', N: '#9c6926', t: '#ffb470', s: '#898d90', S: '#d4d7d9', d: '#515252',
}).map(([k, v]) => [k, rgb(v)]));
const grid = (rows: string[]): Sprite => {
  const p = new Pad(Math.max(...rows.map(r => r.length)), rows.length);
  rows.forEach((row, y) => [...row].forEach((ch, x) => p.set(x, y, INK[ch] ?? 0)));
  return p;
};
const sprite = (rows: string[], ks = [2, 2, 3]) => (random: Rand) => scale(grid(rows), pick(ks, random));

/** Greek letters on their org's field: a flag, shield, pennant or badge, at one of a few sizes. */
const crest = (letters: string, field: string, ink: string, trim: string) => (random: Rand): Sprite => {
  const k = pick(letters.length > 3 ? [1, 2, 2] : [1, 2, 2, 3], random), style = Math.floor(random() * 4);
  const F = rgb(field), pad = k + 2, bw = textWidth(letters, k) + pad * 2, bh = 7 * k + pad * 2;
  const point = style === 1 ? Math.ceil(bw / 3) : 0, tail = style === 2 ? Math.ceil(bh * .9) : 0;
  const p = new Pad(bw + tail, bh + point);
  p.rect(0, 0, bw, bh, F);
  for (let r = 0; r < point; r++) { const inset = Math.round((r + 1) * bw / 2 / (point + 1)); p.rect(inset, bh + r, bw - 2 * inset, 1, F); }
  for (let c = 0; c < tail; c++) {
    const half = bh / 2 * (1 - (c + 1) / (tail + 1));
    p.rect(bw + c, Math.round(bh / 2 - half), 1, Math.max(1, Math.round(half * 2)), F);
  }
  if (style === 3) for (const [x, y] of [[0, 0], [1, 0], [0, 1], [bw - 1, 0], [bw - 2, 0], [bw - 1, 1], [0, bh - 1], [1, bh - 1], [0, bh - 2], [bw - 1, bh - 1], [bw - 2, bh - 1], [bw - 1, bh - 2]] as const) p.set(x, y, 0);
  p.outline(rgb(trim));
  if (k > 1) p.text(letters, pad + 1, pad + 1, k, dark(F));
  p.text(letters, pad, pad, k, rgb(ink));
  return p;
};

type SignStyle = { frame?: string; pole?: boolean; ks?: number[] };
const plate = (text: string, field: string, ink: string, o: SignStyle, random: Rand): Sprite => {
  const lines = text.split('\n'), k = pick(o.ks ?? [1, 1, 2], random), I = rgb(ink);
  const inner = Math.max(...lines.map(l => textWidth(l, k))), pad = 2 + k + (o.frame ? 1 : 0);
  const bw = inner + pad * 2, bh = lines.length * 8 * k - k + pad * 2, pole = o.pole ? 6 * k : 0;
  const p = new Pad(bw, bh + pole);
  if (pole) p.rect((bw >> 1) - k, bh, 2 * k, pole, GRAY);
  p.rect(0, 0, bw, bh, rgb(field));
  if (o.frame) { p.ring(0, 0, bw, bh, rgb(o.frame)); p.ring(1, 1, bw - 2, bh - 2, rgb(o.frame)); } else p.ring(1, 1, bw - 2, bh - 2, I);
  p.outline(BLACK);
  lines.forEach((l, n) => p.text(l, pad + ((inner - textWidth(l, k)) >> 1), pad + n * 8 * k, k, I));
  return p;
};
const sign = (text: string, field: string, ink: string, o: SignStyle = {}) => (random: Rand) => plate(text, field, ink, o, random);

/** A Rutgers campus bus in profile, its route lit up on the destination sign. */
const bus = (route: string) => (random: Rand): Sprite => {
  const sw = textWidth(route, 1) + 4, w = Math.max(34, sw + 24), p = new Pad(w, 16), glass = rgb('#1d3557');
  p.rect(1, 0, w - 2, 1, rgb('#d4d7d9'));
  p.rect(0, 1, w, 11, WHITE);
  for (const x of [0, w - 1]) { p.set(x, 1, 0); p.set(x, 11, 0); }
  p.rect(1, 9, w - 2, 2, SCARLET);
  p.rect(2, 2, sw, 9, BLACK);
  p.text(route, 4, 3, 1, rgb('#ffa800'));
  for (let x = sw + 4; x + 4 <= w - 8; x += 5) p.rect(x, 2, 4, 5, glass);
  p.rect(w - 6, 2, 4, 7, glass);
  p.outline(BLACK);
  for (const cx of [7, w - 8]) { p.disc(cx, 12.5, 2.6, BLACK); p.set(cx, 12, GRAY); }
  return scale(p, random() < .45 ? 2 : 1);
};

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
const ramp = (colors: number[], t: number, x: number, y: number) => {
  const v = Math.max(0, Math.min(.999, t)) * (colors.length - 1), i = Math.floor(v);
  return colors[v - i > (BAYER[(y & 3) * 4 + (x & 3)]! + .5) / 16 ? i + 1 : i]!;
};
const SKIES = [['#ffd635', '#ffa800', '#ff4500', '#be0039', '#811e9f'], ['#493ac1', '#2450a4', '#000000'],
  ['#51e9f4', '#3690ea', '#2450a4'], ['#ffb470', '#ff99aa', '#e4abff', '#94b3ff']].map(s => s.map(rgb));

function raritan(random: Rand): Sprite {
  const w = 44 + Math.floor(random() * 20), h = 26 + Math.floor(random() * 8), p = new Pad(w, h), sky = SKIES[0]!.slice().reverse();
  const shore = Math.floor(h * .62), sun = w * (.25 + random() * .5);
  for (let y = 0; y < shore; y++) for (let x = 0; x < w; x++) p.set(x, y, ramp(sky, 1 - y / shore, x, y));
  p.disc(sun, shore - 2, 5, rgb('#fff8b8'));
  for (let x = 0; x < w; x++) p.rect(x, shore - 1 - (Math.sin(x / 4) > .6 ? 1 : 0), 1, 2, rgb('#00756f'));
  for (let y = shore + 1; y < h; y++) for (let x = 0; x < w; x++) {
    p.set(x, y, Math.abs(x - sun) < 4 - (y - shore) / 4 && (x + y) % 2 ? rgb('#ffd635') : ramp(SKIES[2]!, (y - shore) / (h - shore), x, y));
  }
  return p.outline(BLACK);
}
function pines(random: Rand): Sprite {
  const w = 40 + Math.floor(random() * 18), h = 26 + Math.floor(random() * 6), p = new Pad(w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) p.set(x, y, ramp(SKIES[1]!.slice().reverse(), y / h, x, y));
  for (let n = 0; n < w / 3; n++) p.set(Math.floor(random() * w), Math.floor(random() * h * .5), WHITE);
  p.disc(w * .75, 6, 3.5, rgb('#fff8b8'));
  for (let x = 0; x < w; x++) {
    const tip = h - 6 - Math.floor(Math.abs(((x + 3) % 7) - 3) * 2.5) - (x % 14 < 7 ? 3 : 0);
    p.rect(x, tip, 1, h - tip, rgb('#00756f'));
  }
  return p.outline(BLACK);
}

function stadium(random: Rand): Sprite {
  const w = 104, h = 56, p = new Pad(w, h), crowd = [SCARLET, SCARLET, SCARLET, WHITE, BLACK, rgb('#6d001a'), rgb('#d4d7d9')];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) p.set(x, y, pick(crowd, random));
  for (let x = 6; x < w - 6; x++) p.rect(x, 6, 1, h - 12, rgb(((x - 6) >> 3) & 1 ? '#00a368' : '#00cc78'));
  p.rect(6, 6, 11, h - 12, SCARLET); p.rect(w - 17, 6, 11, h - 12, SCARLET);
  for (let x = 17; x <= w - 17; x += 7) p.rect(x, 7, 1, h - 14, WHITE);
  p.ring(6, 6, w - 12, h - 12, WHITE);
  for (const x of [9, w - 14]) { p.text('R', x, h / 2 - 8, 1, WHITE); p.text('U', x, h / 2 + 1, 1, WHITE); }
  const rx = (w - 15) >> 1, ry = (h - 21) >> 1;
  p.text('R', rx + 1, ry + 1, 3, BLACK); p.text('R', rx, ry, 3, SCARLET);
  return p.outline(BLACK);
}

function lettering(text: string, k: number, field: number, ink: number, shade: number) {
  const pad = k + 2, p = new Pad(textWidth(text, k) + pad * 2, 7 * k + pad * 2);
  p.rect(0, 0, p.w, p.h, field);
  p.outline(BLACK);
  p.text(text, pad + Math.max(1, k >> 1), pad + Math.max(1, k >> 1), k, shade);
  p.text(text, pad, pad, k, ink);
  return p;
}

const HEART = ['.kk...kk.', 'krrk.krrk', 'krwrkrrrk', 'krrrrrrrk', '.krrrrrk.', '..krrrk..', '...krk...', '....k....'];
const CUP = ['SSSSS', 'rrrrr', 'rwrrr', '.rrr.', '.rrr.', '.RRR.'];
const DUMBBELL = ['kk.....kk', 'kkk...kkk', 'kkkkkkkkk', 'kkk...kkk', 'kk.....kk'];

export const ARTS: Art[] = [
  { name: 'RU', group: 'rutgers', top: true, make: () => lettering('RU', 6, SCARLET, WHITE, rgb('#6d001a')) },
  { name: 'RUTGERS', group: 'rutgers', top: true, make: () => lettering('RUTGERS', 3, BLACK, WHITE, SCARLET) },
  { name: 'SHI Stadium', group: 'rutgers', fixed: true, make: stadium },

  // Greek life, in each org's own colours. They all fight each other.
  ...([
    ['ZTA', '#3fc1c9', '#ffffff', '#6b7680'], ['ZBT', '#2f5fb3', '#ffffff', '#e0b030'], ['XΦ', '#be0039', '#ffffff', '#2450a4'],
    ['ΔΦ', '#ffffff', '#2450a4', '#2450a4'], ['ΓΦB', '#c8a27a', '#5a3a22', '#5a3a22'], ['AKΔΦ', '#5b2a86', '#ffd635', '#ffd635'],
    ['ΔX', '#c8102e', '#f0dcb0', '#f0dcb0'], ['ΔKE', '#3a8fd8', '#ffd635', '#9b1b30'], ['KΔ', '#6b7a2a', '#f4f1e8', '#f4f1e8'],
    ['ΣX', '#1f4e9c', '#d4a017', '#d4a017'], ['ΠKA', '#7a1f2b', '#d4a017', '#d4a017'], ['AΦ', '#6d1a36', '#d4d7d9', '#d4d7d9'],
    ['TKE', '#a4122a', '#d4d7d9', '#898d90'], ['ΣAE', '#4b2a7b', '#d4a017', '#d4a017'], ['ΣΦE', '#5b2a86', '#ffffff', '#be0039'],
    ['ΘX', '#b22234', '#ffffff', '#ffffff'], ['KKΓ', '#9fc3e8', '#1d3b70', '#1d3b70'], ['AΔΠ', '#3c8ee0', '#ffffff', '#ffffff'],
    ['ΣK', '#b9a3d6', '#6d1a36', '#6d1a36'], ['AXΩ', '#be0039', '#ffffff', '#6b7a2a'],
    // The Divine Nine.
    ['AΦA', '#000000', '#d4a017', '#d4a017'], ['AKA', '#ff8fa8', '#2e9a3e', '#2e9a3e'], ['KAΨ', '#a6192e', '#f3e9d2', '#f3e9d2'],
    ['ΩΨΦ', '#5b2a86', '#d4a017', '#d4a017'], ['ΔΣΘ', '#c8102e', '#f3e9d2', '#f3e9d2'], ['ΦBΣ', '#1f4ea8', '#ffffff', '#ffffff'],
    ['ZΦB', '#ffffff', '#1f4ea8', '#1f4ea8'], ['ΣΓP', '#1f4ea8', '#d4a017', '#d4a017'], ['IΦΘ', '#4a3426', '#d4a017', '#d4a017'],
  ] as const).map(([name, field, ink, trim]) => ({ name, group: 'greek', make: crest(name, field, ink, trim) })),

  ...['LX', 'A', 'H', 'EE', 'F', 'REXB', 'B', 'C'].map(route => ({ name: `${route} bus`, group: 'bus', make: bus(route) })),
  ...['EASTON AVE', 'COLLEGE AVE', 'GEORGE ST', 'HAMILTON ST'].map(name => ({ name, group: 'street', make: sign(name, '#00754a', '#ffffff', { pole: true }) })),
  { name: 'Exit 9', group: 'street', make: sign('EXIT 9\nNJ TPKE', '#00754a', '#ffffff', { ks: [1, 2] }) },
  ...['LIVI\nDINING', 'BUSCH\nDINING', 'NEILSON\nDINING', 'THE\nATRIUM'].map(name => ({ name, group: 'dining', make: sign(name, '#1d1d1d', '#ffffff', { frame: '#9c6926' }) })),
  { name: 'Taylor ham', group: 'nj', make: sign('TAYLOR\nHAM', '#ff99aa', '#6d001a', { ks: [1, 2] }) },
  { name: 'Pork roll', group: 'nj', make: sign('PORK\nROLL', '#ffb470', '#6d001a', { ks: [1, 2] }) },
  { name: 'RU screw', group: 'culture', make: sign('RU\nSCREW', '#000000', '#be0039', { ks: [1, 2] }) },
  { name: 'Grease trucks', group: 'culture', make: random => stack([plate('GREASE TRUCK', '#ffd635', '#be0039', { ks: [1] }, random), fatSandwich()], false) },
  { name: 'Touse', group: 'party', make: random => scale(stack([cups(), plate('TOUSE', '#000000', '#ffffff', { ks: [1] }, random)], false), pick([1, 2], random)) },
  { name: 'Bouse', group: 'party', make: random => scale(stack([house(), plate('BOUSE', '#be0039', '#ffffff', { ks: [1] }, random)], false), pick([1, 2], random)) },
  { name: 'Werblin', group: 'culture', make: random => stack([grid(DUMBBELL), plate('WERBLIN', '#be0039', '#ffffff', { ks: [1] }, random), grid(DUMBBELL)], true, 2) },
  { name: 'Alexander Library', group: 'culture', make: sign('ALEX\nLIBRARY', '#6d482f', '#fff8b8', { frame: '#000000' }) },
  { name: 'USACS', group: 'clubs', make: random => scale(terminal('>USACS'), pick([1, 2], random)) },
  { name: 'RUSLUG', group: 'clubs', make: random => scale(stack([grid(['...kkkkk...', '..kkkkkkk..', '..kwkkkwk..', '..kkaaakk..', '.kkwwwwwkk.', '.kwwwwwwwk.', 'kkwwwwwwwkk', 'kkwwwwwwwkk', '.kwwwwwwwk.', '.kkwwwwwkk.', '..aaa.aaa..']), plate('RUSLUG', '#ffd635', '#000000', { ks: [1] }, random)], false), pick([1, 2], random)) },
  { name: 'RUOC', group: 'clubs', make: random => scale(stack([mountain(), plate('RUOC', '#00756f', '#ffffff', { ks: [1] }, random)], false), pick([1, 2], random)) },
  { name: 'Finals week', group: 'culture', make: sign('FINALS\nWEEK', '#ffffff', '#be0039', { ks: [1, 2] }) },

  // Gaming and random pretty things.
  { name: 'Last hearts', group: 'gaming', make: random => scale(stack([grid(HEART), grid(HEART), grid(HEART.map(r => r.replace(/[rw]/g, 'S')))], true), pick([1, 2], random)) },
  { name: 'Sword', group: 'gaming', make: sprite(['..........kk', '.........kwk', '........kwsk', '.......kwsk.', '......kwsk..', '..k..kwsk...', '..kkkwsk....', '...kask.....', '..kankk.....', '.knk.kk.....', 'knk.........', '.k..........']) },
  { name: 'Nat 20', group: 'gaming', make: random => scale(d20(), pick([1, 2], random)) },
  { name: 'Ghost', group: 'gaming', make: sprite(['...kkkkk...', '..kwwwwwk..', '.kwwwwwwwk.', '.kwkwwwkwk.', '.kwkwwwkwk.', '.kwwwwwwwk.', '.kwwwwwwwk.', '.kwwkwwkwk.', '.kk.kk.kk..']) },
  { name: 'Mushroom', group: 'gaming', make: sprite(['...rrrrr...', '.rrwwrrrrr.', 'rrrwwrrwwrr', 'rrrrrrrwwrr', 'rwwrrrrrrrr', 'rwwrrrrrwwr', '.rrrrrrrrr.', '...YYYYY...', '...YkYkY...', '...YYYYY...', '....YYY....']) },
  { name: 'Cat', group: 'cute', make: sprite(['.k.......k.', 'kak.....kak', 'kaakkkkkaak', 'kaaaaaaaaak', 'kawkaaawkak', 'kaaaaPaaaak', 'kaaaakaaaak', '.kaaaaaaak.', '..kkkkkkk..']) },
  { name: 'Boba', group: 'cute', make: sprite(['.....k...', '....k....', '.kkkkkkk.', '.kwwwwwk.', '.ktttttk.', '.ktttttk.', '.ktttttk.', '.ktntntk.', '.knttntk.', '.ktnnttk.', '..kkkkk..']) },
  { name: 'Frog', group: 'cute', make: sprite(['.ggg...ggg.', 'gwkg...gwkg', 'ggggggggggg', 'ggggggggggg', 'gkgggggggkg', 'ggkkkkkkkgg', '.ggggggggg.', 'gg.g...g.gg']) },
  { name: 'Sunflower', group: 'cute', make: random => scale(sunflower(), pick([1, 2], random)) },
  { name: 'Raritan sunset', group: 'scene', make: raritan },
  { name: 'Pine barrens night', group: 'scene', make: pines },
];

function fatSandwich(): Sprite {
  const p = new Pad(26, 13);
  p.rect(2, 0, 22, 1, rgb('#ffb470')); p.rect(1, 1, 24, 3, rgb('#ffb470'));
  for (const x of [4, 9, 14, 19]) p.set(x, 1, WHITE);
  p.rect(0, 4, 26, 2, rgb('#9c6926')); p.rect(0, 6, 26, 1, rgb('#fff8b8'));
  for (let x = 0; x < 26; x++) if (x % 3) p.rect(x, 7, 1, 2, rgb('#ffd635'));
  for (let x = 0; x < 26; x++) p.set(x, 9 + (x & 1), rgb('#7eed56'));
  p.rect(0, 10, 26, 1, SCARLET); p.rect(1, 11, 24, 2, rgb('#ffb470'));
  return p.outline(BLACK);
}
function cups(): Sprite {
  const cup = grid(CUP);
  return stack([1, 2, 3, 4].map(n => stack(Array.from({ length: n }, () => cup), true)), false, 0);
}
function house(): Sprite {
  const p = new Pad(21, 18);
  for (let y = 0; y < 8; y++) p.rect(10 - y - 2, y, (y + 2) * 2 + 1, 1, SCARLET);
  p.rect(2, 8, 17, 10, rgb('#ffb470'));
  for (const x of [4, 13]) p.rect(x, 10, 4, 3, rgb('#ffd635'));
  p.rect(9, 12, 3, 6, rgb('#6d482f'));
  return p.outline(BLACK);
}
function terminal(text: string): Sprite {
  const p = new Pad(textWidth(text, 1) + 8, 17);
  p.rect(0, 0, p.w, p.h, BLACK); p.rect(0, 0, p.w, 4, rgb('#d4d7d9'));
  ['#ff4500', '#ffd635', '#00cc78'].forEach((c, i) => p.set(2 + i * 2, 1, rgb(c)));
  p.text(text, 4, 6, 1, rgb('#7eed56'));
  return p.outline(GRAY);
}
function mountain(): Sprite {
  const p = new Pad(25, 13);
  p.disc(19, 3, 2.5, rgb('#ffd635'));
  for (let y = 0; y < 13; y++) p.rect(12 - y, y, y * 2 + 1, 1, y < 4 ? WHITE : rgb('#00756f'));
  for (let y = 6; y < 13; y++) p.rect(20 - (y - 6), y, (y - 6) * 2 + 1, 1, rgb('#00a368'));
  return p.outline(BLACK);
}
function d20(): Sprite {
  const p = new Pad(17, 17);
  for (let y = 0; y < 17; y++) { const inset = Math.max(0, 4 - y, y - 12); p.rect(inset, y, 17 - inset * 2, 1, rgb('#811e9f')); }
  for (let i = 0; i < 8; i++) { p.set(8 - i, 1 + i, rgb('#b44ac0')); p.set(8 + i, 1 + i, rgb('#b44ac0')); }
  p.outline(BLACK);
  p.text('20', 3, 6, 1, WHITE);
  return p;
}
function sunflower(): Sprite {
  const p = new Pad(15, 22);
  p.rect(7, 12, 1, 10, rgb('#00a368'));
  p.rect(3, 16, 4, 2, rgb('#00cc78')); p.rect(8, 18, 4, 2, rgb('#00cc78'));
  p.disc(7, 7, 6.8, rgb('#ffd635'));
  for (let i = 0; i < 12; i++) p.set(Math.round(7 + Math.cos(i / 1.9) * 6.5), Math.round(7 + Math.sin(i / 1.9) * 6.5), rgb('#ffa800'));
  p.disc(7, 7, 3.2, rgb('#6d482f'));
  return p.outline(BLACK);
}

/** Background flags: stripes, checks, dithered skies and patterns, so no gap between pieces is ever blank. */
export function flag(w: number, h: number, random: Rand): Uint32Array {
  const px = new Uint32Array(w * h), any = () => pick(PLACE, random), kind = Math.floor(random() * 10);
  const cols = Array.from({ length: 2 + Math.floor(random() * 3) }, any), s = 2 + Math.floor(random() * 4);
  const sky = pick(SKIES, random), pride = ['#e40303', '#ff8c00', '#ffed00', '#008026', '#004dff', '#750787'].map(rgb);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let c: number;
    switch (kind) {
      case 0: c = cols[Math.floor(y * cols.length / h)]!; break;
      case 1: c = cols[Math.floor(x * cols.length / w)]!; break;
      case 2: c = cols[((x / s | 0) + (y / s | 0)) & 1]!; break;
      case 3: c = cols[((x + y) / s | 0) % 2]!; break;
      case 4: c = random() < .004 && sky === SKIES[1] ? WHITE : ramp(sky, y / h, x, y); break;
      case 5: c = pride[Math.floor(y * 6 / h)]!; break;
      case 6: c = (y % s === 0 && (x + (y / s & 1) * 2) % 4 === 0) ? cols[1]! : cols[0]!; break;
      case 7: c = (y + Math.round(Math.sin(x / 3) * 1.5)) % 5 === 0 ? rgb('#51e9f4') : ramp(SKIES[2]!, y / h, x, y); break;
      case 8: c = Math.abs(y - h / 2) < h / 8 || Math.abs(x - w / 3) < h / 8 ? cols[1]! : cols[0]!; break;
      default: c = x < (h / 2 - Math.abs(y - h / 2)) * 1.2 ? cols[2] ?? cols[0]! : cols[Math.floor(y * 2 / h)]!;
    }
    px[y * w + x] = c;
  }
  return px;
}
