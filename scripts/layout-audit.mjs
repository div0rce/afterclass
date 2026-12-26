// Afterclass — the layout audit the browser suites run on a page (docs/TESTING.md §5.2). It runs
// inside the page and answers a list of problems, each a short sentence naming the element:
//
//   sideways   the page scrolls sideways
//   offscreen  something a player reads or presses reaches past the edge of the screen
//   spills     text is wider or taller than the box it sits in (or a parent that hides overflow), so it is cut off
//   overlaps   two pieces of text sit on top of each other
//   broken     a big word is split across two lines ("AFTERC / LASS")
//   straddles  a group's title hangs on the top edge of its filled card, half out of it
//
// "No sideways scroll" alone misses most of these: a heading pushed out of its column, clipped by a
// parent, or laid over the line under it leaves the page exactly as wide as the screen.
//
// An element marked `data-layout="free"` (and everything in it) is left out; use it only for art that
// is meant to bleed or stack, and say why beside it.

/* global document, window, getComputedStyle, Node, SVGElement */

/** Runs in the browser. Kept free of outside names so Playwright can send it as text. */
export function auditInPage() {
  const SLACK = 1.5;
  const vw = document.documentElement.clientWidth;
  const problems = [];
  const name = (el) => {
    const cls = typeof el.className === 'string' && el.className.trim() ? `.${el.className.trim().split(/\s+/).slice(0, 2).join('.')}` : '';
    const words = (el.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 32);
    return `<${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ''}${cls}>${words ? ` "${words}"` : ''}`;
  };
  const styleOf = (el) => getComputedStyle(el);
  /** Laid out and not transparent, and not inside art that opted out. */
  const live = (el) => !el.closest('[data-layout="free"]') && el.checkVisibility({ opacityProperty: true, visibilityProperty: true, contentVisibilityAuto: true });
  /** Where an element's own words are painted, line by line. A box can be 0px wide and its words still show. */
  const inkOf = (el) => {
    const rects = [];
    for (const n of el.childNodes) {
      if (n.nodeType !== Node.TEXT_NODE || n.textContent.trim() === '') continue;
      const range = document.createRange();
      range.selectNodeContents(n);
      for (const r of range.getClientRects()) if (r.width > 2 && r.height > 2) rects.push(r);
    }
    // A display face's letter box is taller than a tight line; the line is what the letters fill.
    const line = parseFloat(styleOf(el).lineHeight);
    if (Number.isFinite(line)) {
      return rects.map((r) => {
        const trim = Math.max(0, (r.height - line) / 2);
        return { left: r.left, right: r.right, top: r.top + trim, bottom: r.bottom - trim, width: r.width, height: r.height - 2 * trim };
      });
    }
    return rects;
  };
  const ownText = (el) => [...el.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && n.textContent.trim() !== '');
  /** An ancestor that scrolls or cuts off on purpose owns what happens past its edge. */
  const scroller = (el, axis) => {
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
      const o = styleOf(p)[axis === 'x' ? 'overflowX' : 'overflowY'];
      if (o === 'auto' || o === 'scroll') return p;
    }
    return null;
  };
  // While a modal is open the body hides its overflow only to hold the page still behind it: it cuts nothing off.
  const held = document.querySelector('dialog:modal') !== null;
  const clipper = (el) => {
    for (let p = el.parentElement; p && p !== document.documentElement; p = p.parentElement) {
      if (held && p === document.body) return null;
      const s = styleOf(p);
      if (s.overflowX === 'hidden' || s.overflowX === 'clip') return p;
    }
    return null;
  };

  const s0 = styleOf;
  /** The parts of `rects` inside `box`, on the axes asked for. */
  const cut = (rects, box, x, y) =>
    rects
      .map((r) => {
        const left = x ? Math.max(r.left, box.left) : r.left;
        const right = x ? Math.min(r.right, box.right) : r.right;
        const top = y ? Math.max(r.top, box.top) : r.top;
        const bottom = y ? Math.min(r.bottom, box.bottom) : r.bottom;
        return { left, right, top, bottom, width: right - left, height: bottom - top };
      })
      .filter((r) => r.width > 2 && r.height > 2);
  /** What a player can see of an element's words: each box that hides or scrolls its overflow trims them. */
  const shown = (el, rects) => {
    let out = rects;
    for (let p = el; p && p !== document.documentElement && out.length > 0; p = p.parentElement) {
      const s = styleOf(p);
      const x = s.overflowX !== 'visible';
      const y = s.overflowY !== 'visible';
      if (x || y) out = cut(out, p.getBoundingClientRect(), x, y);
    }
    return out;
  };

  const pinned = (el) => {
    for (let p = el; p && p !== document.body; p = p.parentElement) if (['fixed', 'sticky'].includes(styleOf(p).position)) return p;
    return null;
  };

  const root = document.scrollingElement ?? document.documentElement;
  if (root.scrollWidth - window.innerWidth > 1) problems.push(`sideways: the page is ${root.scrollWidth - window.innerWidth}px wider than the screen`);

  const WIDGETS = ['IMG', 'BUTTON', 'INPUT', 'SELECT', 'TEXTAREA', 'CANVAS'];
  const content = [];
  for (const el of document.body.querySelectorAll('*')) {
    if (!ownText(el) && !WIDGETS.includes(el.tagName)) continue;
    // Drawn art (a game's cover) letters its own picture and may bleed off its frame.
    if (el instanceof SVGElement) continue;
    if (!live(el)) continue;
    const box = el.getBoundingClientRect();
    const ink = ownText(el) ? inkOf(el) : [];
    // A screen-reader-only sliver (1px, clipped) is not something a sighted player sees.
    if (styleOf(el).clipPath !== 'none' || styleOf(el).clip !== 'auto') continue;
    if (ink.length === 0 && (box.width <= 2 || box.height <= 2)) continue;
    // Words the element cuts off itself (an ellipsis) end at its own edge; `seen` is what is left of
    // them once every box that hides or scrolls its overflow has had its say.
    const own = s0(el).overflowX === 'visible' ? ink : cut(ink, box, true, false);
    const seen = shown(el, ink);
    const left = Math.min(box.left, ...own.map((r) => r.left));
    const right = Math.max(box.right, ...own.map((r) => r.right));
    content.push({ el, ink: own, seen, left, right });
  }

  for (const { el, ink, left, right } of content) {
    const s = styleOf(el);
    // offscreen: past either edge, unless a sideways scroller holds it.
    if ((right > vw + SLACK || left < -SLACK) && !scroller(el, 'x')) {
      problems.push(`offscreen: ${name(el)} spans ${Math.round(left)}..${Math.round(right)} of a ${vw}px screen`);
      continue;
    }
    if (ink.length === 0) continue;
    // cut off by a parent that hides what passes its edge.
    const clip = clipper(el);
    if (clip && !scroller(el, 'x')) {
      const c = clip.getBoundingClientRect();
      if (right > c.right + SLACK || left < c.left - SLACK) {
        problems.push(`spills: ${name(el)} is cut off by ${name(clip).split(' ')[0]}`);
        continue;
      }
    }
    if (s.display === 'inline' || ['INPUT', 'SELECT', 'TEXTAREA'].includes(el.tagName)) continue;
    // spills: the words need more room than their box has. An ellipsis, a line clamp or a scroller is a decision.
    const decided = s.textOverflow === 'ellipsis' || s.webkitLineClamp !== 'none' || ['auto', 'scroll'].includes(s.overflowX) || ['auto', 'scroll'].includes(s.overflowY);
    if (!decided && el.scrollWidth - el.clientWidth > SLACK) {
      problems.push(`spills: ${name(el)} needs ${el.scrollWidth}px and has ${el.clientWidth}px`);
      continue;
    }
    // The same downwards: a box of fixed height that hides lines it has no room for. Measured on the words
    // (a tight display line's letter box always pokes past its line), against this box and each parent
    // that hides or clips what passes its bottom edge.
    if (decided) continue;
    const low = Math.max(...ink.map((r) => r.bottom));
    const high = Math.min(...ink.map((r) => r.top));
    for (let p = el; p && p !== document.documentElement; p = p.parentElement) {
      if (held && p === document.body) break;
      const ps = styleOf(p);
      if (['auto', 'scroll'].includes(ps.overflowY) || ps.webkitLineClamp !== 'none') break;
      if (ps.overflowY !== 'hidden' && ps.overflowY !== 'clip') continue;
      const c = p.getBoundingClientRect();
      if (low > c.bottom + 3 || high < c.top - 3) {
        problems.push(`spills: ${name(el)} is ${Math.round(Math.max(low - c.bottom, c.top - high))}px taller than ${p === el ? 'its own box' : name(p).split(' ')[0]}, which hides the rest`);
        break;
      }
    }
  }

  // overlaps: the ink of two pieces of text shares space. Measured on the text itself (a Range), so
  // padding and line gaps never count; a piece inside the other (a link in a sentence) is one piece.
  const inked = content.filter((t) => t.seen.length > 0).map((t) => ({ ...t, ink: t.seen }));
  // A line's box is taller than its letters, so tight lines of one heading touch: count a hit only
  // when a real share of the shorter line is covered.
  const hit = (a, b) => {
    const w = Math.min(a.right, b.right) - Math.max(a.left, b.left);
    const h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
    return w > 3 && h > 0.4 * Math.min(a.height, b.height);
  };
  const said = new Set();
  for (let i = 0; i < inked.length; i += 1) {
    for (let j = i + 1; j < inked.length; j += 1) {
      const a = inked[i];
      const b = inked[j];
      if (a.el.contains(b.el) || b.el.contains(a.el)) continue;
      // A bar pinned to the screen (the tab bar, a sticky button) passes over the page as it scrolls.
      if (pinned(a.el) !== pinned(b.el)) continue;
      if (!a.ink.some((ra) => b.ink.some((rb) => hit(ra, rb)))) continue;
      const key = `${name(a.el)} | ${name(b.el)}`;
      if (!said.has(key)) problems.push(`overlaps: ${name(a.el)} and ${name(b.el)}`);
      said.add(key);
    }
  }

  // broken: a word set big has to stand on one line. A player's own @name may be any length, so it may wrap.
  // Art that opted out is read too: its letters may bleed, its words still have to be words.
  for (const el of document.body.querySelectorAll('*')) {
    if (el instanceof SVGElement || !ownText(el) || parseFloat(styleOf(el).fontSize) < 40) continue;
    if (!el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
    for (const n of el.childNodes) {
      if (n.nodeType !== Node.TEXT_NODE) continue;
      for (const m of n.textContent.matchAll(/[\p{L}\p{N}]+/gu)) {
        if (n.textContent[m.index - 1] === '@') continue;
        const range = document.createRange();
        range.setStart(n, m.index);
        range.setEnd(n, m.index + m[0].length);
        const lines = new Set([...range.getClientRects()].filter((r) => r.width > 2).map((r) => Math.round(r.top)));
        if (lines.size > 1) problems.push(`broken: "${m[0]}" in ${name(el)} is split over ${lines.size} lines`);
      }
    }
  }

  // straddles: the browser hangs a <legend> on its fieldset's top edge. With a border that is a frame's
  // title; on a filled card with no border the words sit half out of the card.
  for (const el of document.body.querySelectorAll('fieldset > legend')) {
    const box = styleOf(el.parentElement);
    if (!live(el) || styleOf(el).clipPath !== 'none' || styleOf(el).float !== 'none' || styleOf(el).position === 'absolute') continue;
    if (parseFloat(box.borderTopWidth) > 0 || ['rgba(0, 0, 0, 0)', 'transparent'].includes(box.backgroundColor)) continue;
    problems.push(`straddles: ${name(el)} sits on the edge of its card`);
  }
  return problems;
}

/** The problems on a Playwright page as it stands now. */
export async function auditLayout(page) {
  return page.evaluate(auditInPage);
}
