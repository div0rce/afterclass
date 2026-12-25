import { describe, expect, it } from 'vitest';
import { art } from '@quad/core';
import { DRAWABLE, MAX_ART_BYTES, parseSubmission } from './workshop.js';

const limits = { shareBps: 7000, minPrice: 50, maxPrice: 2000, maxPending: 3 };
const drawing = { type: 'pixels', palette: ['#ffd635', '#0b0e1a'], rows: ['01', '10'] };
const good = { kind: 'banner', name: 'Sun Hat', description: 'A hat for sunny days.', price: 120, art: drawing };
const parse = (over: Record<string, unknown> = {}) => parseSubmission({ ...good, ...over }, limits);
const refused = (over: Record<string, unknown>): boolean => 'error' in parse(over);

describe('a submission', () => {
  it('is kept as the validated drawing and cleaned text, nothing more', () => {
    const parsed = parse({ name: '  Sun   Hat ', art: { ...drawing, palette: ['#FFD635', '#0B0E1A'] } });
    expect(parsed).toEqual({ ok: { kind: 'banner', name: 'Sun Hat', description: 'A hat for sunny days.', price: 120, art: { type: 'pixels', palette: ['#ffd635', '#0b0e1a'], rows: ['01', '10'] } } });
    expect(parse({ description: undefined })).toMatchObject({ ok: { description: null } });
    expect(parse({ description: '   ' })).toMatchObject({ ok: { description: null } });
  });

  it('can only be a kind that has a pixel grid', () => {
    expect([...DRAWABLE].sort()).toEqual(['banner', 'collectible', 'emblem']);
    for (const kind of DRAWABLE) expect(refused({ kind }), kind).toBe(false);
    // An avatar item is put away (art.SHELVED_KINDS): a player's face is their character now.
    for (const kind of ['avatar', 'frame', 'title', 'reticle', 'weapon', '', 7, null, ['banner']]) expect(refused({ kind }), String(kind)).toBe(true);
  });

  it('fills every kind to its largest grid and no further', () => {
    for (const kind of DRAWABLE) {
      const limit = art.PIXEL_LIMITS[kind];
      if (!limit) throw new Error(kind);
      const palette = Array.from({ length: art.MAX_PALETTE }, (_, i) => `#0000${i.toString(16).padStart(2, '0')}`);
      const full = { type: 'pixels', palette, rows: Array.from({ length: limit.h }, () => 'f'.repeat(limit.w)) };
      expect(JSON.stringify(full).length).toBeLessThanOrEqual(MAX_ART_BYTES);
      expect(refused({ kind, art: full }), `${kind} full`).toBe(false);
      expect(refused({ kind, art: { ...full, rows: [...full.rows, 'f'.repeat(limit.w)] } }), `${kind} too tall`).toBe(true);
      expect(refused({ kind, art: { ...full, rows: full.rows.map((r) => `${r}f`) } }), `${kind} too wide`).toBe(true);
    }
  });
});

describe('art that is not a drawing', () => {
  it('is refused in every malformed shape', () => {
    const bad: unknown[] = [
      undefined, null, 'pixels', 7, [], [drawing],
      {}, { type: 'pixels' }, { type: 'pixels', palette: [], rows: ['0'] }, { type: 'pixels', palette: ['#ffd635'], rows: [] },
      { ...drawing, rows: ['01', '1'] }, // ragged
      { ...drawing, rows: ['02', '10'] }, // a colour the palette does not have
      { ...drawing, rows: ['0A', '10'] }, // uppercase index
      { ...drawing, rows: ['0 ', '10'] },
      { ...drawing, rows: ['..', '..'] }, // nothing painted
      { ...drawing, rows: [['0', '1'], '10'] },
      { ...drawing, rows: 'rows' },
      { ...drawing, palette: ['red', '#0b0e1a'] },
      { ...drawing, palette: ['#ffd635', 'url(https://example.invalid/x.png)'] },
      { ...drawing, palette: ['#ffd63', '#0b0e1a'] },
      { ...drawing, palette: Array.from({ length: 17 }, () => '#ffd635') },
      { ...drawing, palette: '#ffd635' },
    ];
    for (const value of bad) expect(refused({ art: value }), JSON.stringify(value)).toBe(true);
  });

  it('is refused when it is some other kind of art, a file, a link or markup', () => {
    const bad: unknown[] = [
      { type: 'pattern', pattern: 'stripes', colors: ['#ffd635'] },
      { type: 'frame', style: 'solid', color: '#ffd635' },
      { type: 'title', text: 'Champion' },
      { type: 'svg', svg: '<svg onload="alert(1)"/>' },
      { type: 'image', url: 'https://example.invalid/a.png' },
      { type: 'image', data: 'data:image/png;base64,AAAA' },
      { ...drawing, url: 'https://example.invalid/a.png' },
      { ...drawing, src: 'data:image/svg+xml,<svg/>' },
      { ...drawing, html: '<script>alert(1)</script>' },
      { ...drawing, __proto__: { polluted: true }, extra: 1 },
      '<svg xmlns="http://www.w3.org/2000/svg"/>',
    ];
    for (const value of bad) expect(refused({ art: value }), JSON.stringify(value)).toBe(true);
    // A banner may be a pattern in the catalog; a player's banner is drawn.
    expect(refused({ kind: 'banner', art: { type: 'pattern', pattern: 'stripes', colors: ['#ffd635'] } })).toBe(true);
  });

  it('is refused when it is too large, before anything looks inside', () => {
    expect(refused({ art: { ...drawing, rows: Array.from({ length: 5000 }, () => '0'.repeat(200)) } })).toBe(true);
    expect(refused({ art: { ...drawing, palette: Array.from({ length: 5000 }, () => '#ffd635') } })).toBe(true);
    expect(refused({ art: { ...drawing, rows: ['0'.repeat(MAX_ART_BYTES)] } })).toBe(true);
  });
});

describe('text fields', () => {
  it('refuse markup, links and blocked words', () => {
    for (const name of ['<b>Hat</b>', '<script>alert(1)</script>', 'Hat<img src=x>', 'javascript:alert(1)', 'a', '', 'x'.repeat(33), 'Hat‮evil', 'https://x.io', 7, null, 'nazi hat', 'admin']) {
      expect(refused({ name }), String(name)).toBe(true);
    }
    for (const description of ['<i>nice</i>', 'see https://example.invalid', 'www.example.invalid', 'ftp://files', '<script>alert(1)</script>', 'a hitler hat', 7, { text: 'x' }]) {
      expect(refused({ description }), String(description)).toBe(true);
    }
    expect(refused({ name: "Ana's Hat & Co.", description: 'Plain words, 100% drawn by hand!' })).toBe(false);
  });

  it('drop control characters and cut a long description', () => {
    const parsed = parse({ description: `tidy\u0000 words ${'x'.repeat(300)}` });
    expect('ok' in parsed && parsed.ok.description?.startsWith('tidy words')).toBe(true);
    expect('ok' in parsed && parsed.ok.description?.length).toBe(140);
  });
});

describe('a price', () => {
  it('is a whole number inside the limits', () => {
    for (const price of [50, 51, 2000]) expect(refused({ price }), String(price)).toBe(false);
    for (const price of [49, 2001, 0, -100, 99.5, '120', null, undefined, Number.NaN, Number.POSITIVE_INFINITY]) expect(refused({ price }), String(price)).toBe(true);
  });
});
