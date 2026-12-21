import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { BROKE_CELLS, BrokeRoom, LOST_CELLS, LostCell, LostRoom, screenFit } from './lost';

vi.mock('next/link', () => ({ default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a> }));

describe('the missing-address and broken-room pages', () => {
  it.each([
    ['404', LOST_CELLS],
    ['OOPS', BROKE_CELLS],
  ])('keeps %s inside the machine screen', (_name, cells) => {
    const { cell, x0 } = screenFit(cells);
    const right = x0 + (Math.max(...cells.map(([c]) => c)) + 1) * cell;
    expect(x0).toBeGreaterThanOrEqual(84);
    expect(right).toBeLessThanOrEqual(220);
    expect(Math.max(...cells.map(([, r]) => r))).toBe(4);
  });

  it('gives each page one heading, a described drawing and one way on', () => {
    const lost = renderToStaticMarkup(<LostRoom />);
    expect(lost.match(/<h1/g)).toHaveLength(1);
    expect(lost).toContain('role="img"');
    expect(lost).toContain('href="/"');
    const cell = renderToStaticMarkup(<LostCell />);
    expect(cell.match(/<h1/g)).toHaveLength(1);
    expect(cell).toContain('href="/canvas"');
    const broke = renderToStaticMarkup(<BrokeRoom again={() => {}} />);
    expect(broke.match(/<h1/g)).toHaveLength(1);
    expect(broke).toContain('<button type="button"');
    expect(broke).toContain('reads OOPS');
  });
});
