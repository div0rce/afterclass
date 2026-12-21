import { describe, expect, it } from 'vitest';
import { QUIET, qrPath } from './qr';

describe('a QR code', () => {
  const url = 'https://afterclass.lol/d/abcdefgh2345?utm_source=qr&utm_medium=sticker&utm_campaign=abcdefgh2345';

  it('is a square with a quiet zone, and the same for the same address', () => {
    const a = qrPath(url);
    expect(a).toEqual(qrPath(url));
    // A QR symbol is 21 + 4n modules wide.
    expect((a.size - QUIET * 2 - 21) % 4).toBe(0);
    expect(qrPath(`${url}x`).d).not.toBe(a.d);
  });

  it('draws the three finder squares and nothing in the quiet zone', () => {
    const { size, d } = qrPath(url);
    const far = size - QUIET - 7;
    // Each finder's top edge is a run of seven dark modules.
    expect(d).toContain(`M${QUIET} ${QUIET}h7v1h-7z`);
    expect(d).toContain(`M${far} ${QUIET}h7v1h-7z`);
    expect(d).toContain(`M${QUIET} ${far}h7v1h-7z`);
    for (const [, x, y, run] of d.matchAll(/M(\d+) (\d+)h(\d+)/g)) {
      expect(Number(x)).toBeGreaterThanOrEqual(QUIET);
      expect(Number(y)).toBeGreaterThanOrEqual(QUIET);
      expect(Number(x) + Number(run)).toBeLessThanOrEqual(size - QUIET);
      expect(Number(y)).toBeLessThan(size - QUIET);
    }
  });
});
