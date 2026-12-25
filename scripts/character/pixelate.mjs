// Lays flat shapes on a grid of cells, for the character art (docs/CHARACTER.md §3). It reads a small subset
// of SVG (path, circle, ellipse, rect, g with translate and scale, clipPath) and returns one color per cell:
// a filled shape takes the cells it covers most of, a shape with a stroke gets a line exactly one cell thick
// round it, and a stroke with no fill becomes a run of cells. A group marked `union` is one mass: its shapes
// are joined and the line goes round all of them together. Nothing is blended, so every cell is one of the
// colors the drawing named. Used only at build time, by scripts/build-character-art.mjs.
const SS = 3; // samples across a cell

function parsePath(d) {
  const toks = d.match(/[MmLlHhVvCcQqTtZz]|-?\d*\.?\d+(?:e-?\d+)?/g) ?? [];
  const subs = [];
  let cur = null;
  let i = 0;
  let cmd = '';
  let x = 0;
  let y = 0;
  let sx = 0;
  let sy = 0;
  let lqx = null;
  let lqy = null;
  const num = () => parseFloat(toks[i++]);
  const curve = (pts) => {
    // de Casteljau, in 14 steps
    for (let s = 1; s <= 14; s++) {
      let p = pts.map((q) => [...q]);
      const t = s / 14;
      while (p.length > 1) p = p.slice(1).map((q, k) => [p[k][0] + (q[0] - p[k][0]) * t, p[k][1] + (q[1] - p[k][1]) * t]);
      cur.pts.push(p[0]);
    }
  };
  while (i < toks.length) {
    if (/[A-Za-z]/.test(toks[i])) cmd = toks[i++];
    const rel = cmd === cmd.toLowerCase();
    const C = cmd.toUpperCase();
    if (C === 'Z') {
      if (cur) cur.closed = true;
      x = sx;
      y = sy;
      lqx = null;
      continue;
    }
    if (C === 'M') {
      x = num() + (rel ? x : 0);
      y = num() + (rel ? y : 0);
      sx = x;
      sy = y;
      cur = { pts: [[x, y]], closed: false };
      subs.push(cur);
      cmd = rel ? 'l' : 'L';
      lqx = null;
      continue;
    }
    if (C === 'L') { x = num() + (rel ? x : 0); y = num() + (rel ? y : 0); cur.pts.push([x, y]); lqx = null; continue; }
    if (C === 'H') { x = num() + (rel ? x : 0); cur.pts.push([x, y]); lqx = null; continue; }
    if (C === 'V') { y = num() + (rel ? y : 0); cur.pts.push([x, y]); lqx = null; continue; }
    if (C === 'C') {
      const a = [num() + (rel ? x : 0), num() + (rel ? y : 0)];
      const b = [num() + (rel ? x : 0), num() + (rel ? y : 0)];
      const e = [num() + (rel ? x : 0), num() + (rel ? y : 0)];
      curve([[x, y], a, b, e]);
      [x, y] = e;
      lqx = null;
      continue;
    }
    if (C === 'Q' || C === 'T') {
      let a;
      if (C === 'Q') a = [num() + (rel ? x : 0), num() + (rel ? y : 0)];
      else a = lqx === null ? [x, y] : [2 * x - lqx, 2 * y - lqy];
      const e = [num() + (rel ? x : 0), num() + (rel ? y : 0)];
      curve([[x, y], a, e]);
      [lqx, lqy] = a;
      [x, y] = e;
      continue;
    }
    throw new Error(`path command ${cmd}`);
  }
  return subs;
}

const ring = (cx, cy, rx, ry) => ({ pts: Array.from({ length: 40 }, (_, k) => [cx + Math.cos((k / 40) * 2 * Math.PI) * rx, cy + Math.sin((k / 40) * 2 * Math.PI) * ry]), closed: true });

function rectPath(x, y, w, h, r) {
  r = Math.min(r, w / 2, h / 2);
  if (!r) return { pts: [[x, y], [x + w, y], [x + w, y + h], [x, y + h]], closed: true };
  const pts = [];
  const arc = (cx, cy, a0) => { for (let k = 0; k <= 6; k++) { const a = a0 + (k / 6) * (Math.PI / 2); pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]); } };
  arc(x + w - r, y + r, -Math.PI / 2);
  arc(x + w - r, y + h - r, 0);
  arc(x + r, y + h - r, Math.PI / 2);
  arc(x + r, y + r, Math.PI);
  return { pts, closed: true };
}

function color(text) {
  if (!text || text === 'none') return null;
  if (!/^#[0-9a-f]{6}$/.test(text)) throw new Error(`color ${text}`);
  return text;
}

/**
 * @param {string} svg the inside of an svg, in the subset above
 * @param {[number, number]} box width and height of its view box
 * @param {number} cols cells across
 * @returns {{ w: number, h: number, cells: (string | null)[] }}
 */
export function pixelate(svg, box, cols) {
  const c = box[0] / cols;
  const rows = Math.round(box[1] / c);
  const [W, H] = [cols * SS, rows * SS];
  const cells = new Array(cols * rows).fill(null);
  const clips = new Map();
  const stack = [{ s: 1, tx: 0, ty: 0, fill: undefined, stroke: undefined, sw: 1, clip: null, union: null, owns: false }];
  let clipInto = null;

  const subFill = (subs) => {
    const bm = new Uint8Array(W * H);
    for (let r = 0; r < H; r++) {
      const y = ((r + 0.5) * c) / SS;
      const xs = [];
      for (const sp of subs) {
        const n = sp.pts.length;
        for (let k = 0; k < n; k++) {
          const [x1, y1] = sp.pts[k];
          const [x2, y2] = sp.pts[(k + 1) % n];
          if (y1 <= y !== y2 <= y) xs.push(x1 + ((y - y1) * (x2 - x1)) / (y2 - y1));
        }
      }
      xs.sort((a, b) => a - b);
      for (let k = 0; k + 1 < xs.length; k += 2) {
        const from = Math.max(0, Math.ceil((xs[k] * SS) / c - 0.5));
        const to = Math.min(W - 1, Math.ceil((xs[k + 1] * SS) / c - 0.5) - 1);
        for (let q = from; q <= to; q++) bm[r * W + q] = 1;
      }
    }
    return bm;
  };
  const subLine = (subs, width) => {
    const bm = new Uint8Array(W * H);
    const rad = Math.max(c, width) / 2;
    const u = c / SS;
    for (const sp of subs) {
      const n = sp.pts.length;
      for (let k = 0; k < (sp.closed ? n : n - 1); k++) {
        const [x1, y1] = sp.pts[k];
        const [x2, y2] = sp.pts[(k + 1) % n];
        const [dx, dy] = [x2 - x1, y2 - y1];
        const len2 = dx * dx + dy * dy || 1e-9;
        const r0 = Math.max(0, Math.floor((Math.min(y1, y2) - rad) / u));
        const r1 = Math.min(H - 1, Math.ceil((Math.max(y1, y2) + rad) / u));
        const q0 = Math.max(0, Math.floor((Math.min(x1, x2) - rad) / u));
        const q1 = Math.min(W - 1, Math.ceil((Math.max(x1, x2) + rad) / u));
        for (let r = r0; r <= r1; r++) for (let q = q0; q <= q1; q++) {
          const [px, py] = [(q + 0.5) * u, (r + 0.5) * u];
          const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / len2));
          const [ex, ey] = [px - x1 - t * dx, py - y1 - t * dy];
          if (ex * ex + ey * ey <= rad * rad) bm[r * W + q] = 1;
        }
      }
    }
    return bm;
  };
  /** Which whole cells a shape takes: those it covers at least `need` of the samples of. */
  const toCells = (bm, need, clip) => {
    const out = new Uint8Array(cols * rows);
    let any = 0;
    for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
      let n = 0;
      for (let a = 0; a < SS; a++) for (let b = 0; b < SS; b++) n += bm[(j * SS + a) * W + i * SS + b];
      if (n >= need && (!clip || clip[j * cols + i])) { out[j * cols + i] = 1; any++; }
    }
    return any ? out : null;
  };
  const paint = (mask, rgb) => {
    for (let k = 0; k < mask.length; k++) if (mask[k]) cells[k] = rgb;
  };
  /** The cells just outside a shape: its line. */
  const edge = (mask) => {
    const out = new Uint8Array(cols * rows);
    const at = (i, j) => (i < 0 || j < 0 || i >= cols || j >= rows ? 0 : mask[j * cols + i]);
    for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
      if (!at(i, j) && (at(i - 1, j) || at(i + 1, j) || at(i, j - 1) || at(i, j + 1))) out[j * cols + i] = 1;
    }
    return out;
  };

  const draw = (subs, at, st) => {
    const move = (sp) => ({ closed: sp.closed, pts: sp.pts.map(([x, y]) => [x * st.s + st.tx, y * st.s + st.ty]) });
    const shape = subs.map(move);
    if (clipInto) {
      const m = toCells(subFill(shape), 5, null);
      if (m) for (let k = 0; k < m.length; k++) clipInto[k] |= m[k];
      return;
    }
    if (st.union) {
      const m = toCells(subFill(shape), 5, st.clip);
      if (m) for (let k = 0; k < m.length; k++) st.union.mask[k] |= m[k];
      return;
    }
    const fill = color(at.fill ?? st.fill);
    const stroke = color(at.stroke ?? st.stroke);
    const sw = (at['stroke-width'] !== undefined ? parseFloat(at['stroke-width']) : st.sw) * st.s;
    if (fill) {
      let mask = toCells(subFill(shape), 5, st.clip);
      if (!mask && !st.clip) {
        // too small for the grid: it still gets its one cell
        const all = shape.flatMap((sp) => sp.pts);
        const mx = all.reduce((n, p) => n + p[0], 0) / all.length;
        const my = all.reduce((n, p) => n + p[1], 0) / all.length;
        const [i, j] = [Math.floor(mx / c), Math.floor(my / c)];
        if (i >= 0 && j >= 0 && i < cols && j < rows) { mask = new Uint8Array(cols * rows); mask[j * cols + i] = 1; }
      }
      if (!mask) return;
      paint(mask, fill);
      if (stroke) paint(edge(mask), stroke);
    } else if (stroke) {
      const mask = toCells(subLine(shape, sw), 4, st.clip);
      if (mask) paint(mask, stroke);
    }
  };

  for (const tag of svg.matchAll(/<(\/?)([a-zA-Z]+)((?:\s+[a-zA-Z-]+="[^"]*")*)\s*(\/?)>/g)) {
    const [, close, name, attrText] = tag;
    const at = Object.fromEntries([...attrText.matchAll(/([a-zA-Z-]+)="([^"]*)"/g)].map((m) => [m[1], m[2]]));
    const st = stack[stack.length - 1];
    if (name === 'g') {
      if (close) {
        const done = stack.pop();
        if (done.owns) {
          paint(done.union.mask, done.union.fill);
          if (done.union.stroke) paint(edge(done.union.mask), done.union.stroke);
        }
        continue;
      }
      const next = { ...st, owns: false };
      if (at.union !== undefined && !st.union) {
        next.union = { mask: new Uint8Array(cols * rows), fill: color(at.fill), stroke: color(at.stroke) };
        next.owns = true;
      }
      if (at.transform) {
        const tr = at.transform.match(/translate\(([^)]+)\)/);
        const sc = at.transform.match(/scale\(([^)]+)\)/);
        const [tx, ty] = tr ? tr[1].split(/[ ,]+/).map(Number) : [0, 0];
        const s = sc ? Number(sc[1]) : 1;
        next.tx = st.tx + tx * st.s;
        next.ty = st.ty + ty * st.s;
        next.s = st.s * s;
      }
      for (const k of ['fill', 'stroke']) if (at[k] !== undefined) next[k] = at[k];
      if (at['stroke-width'] !== undefined) next.sw = parseFloat(at['stroke-width']);
      if (at['clip-path']) next.clip = clips.get(at['clip-path'].match(/#([^)]+)\)/)[1]);
      stack.push(next);
      continue;
    }
    if (name === 'clipPath') {
      if (close) { clipInto = null; continue; }
      clipInto = new Uint8Array(cols * rows);
      clips.set(at.id, clipInto);
      continue;
    }
    if (close) continue;
    const n = (k, d = 0) => (at[k] !== undefined ? parseFloat(at[k]) : d);
    if (name === 'path') draw(parsePath(at.d), at, st);
    else if (name === 'circle') draw([ring(n('cx'), n('cy'), n('r'), n('r'))], at, st);
    else if (name === 'ellipse') draw([ring(n('cx'), n('cy'), n('rx'), n('ry'))], at, st);
    else if (name === 'rect') draw([rectPath(n('x'), n('y'), n('width'), n('height'), n('rx'))], at, st);
  }
  return { w: cols, h: rows, cells };
}
