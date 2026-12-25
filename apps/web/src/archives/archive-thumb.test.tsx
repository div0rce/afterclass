import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ArchiveThumb } from './archive-thumb';

describe('ArchiveThumb', () => {
  it('shows the board’s size on the empty well until the picture is painted', () => {
    const html = renderToStaticMarkup(<ArchiveThumb term="Fall 2026" palette="default" width={64} height={48} />);
    expect(html).toContain('data-painted="no"');
    expect(html.replace(/<!-- -->/g, '')).toContain('64 × 48');
    // The canvas is there to be painted, hidden from sight and from a screen reader until it is.
    expect(html).toMatch(/<canvas[^>]*aria-hidden="true"[^>]*visibility:hidden/);
  });
});
