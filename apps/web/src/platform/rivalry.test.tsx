import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { platform } from '@quad/core';

vi.mock('./api', () => ({ api: vi.fn(), useApi: vi.fn() }));
const { RivalryTable, resetsAt, shares } = await import('./rivalry');

const WEEK = { weekStart: '2026-12-07T00:00:00.000Z', weekEnd: '2026-12-14T00:00:00.000Z' };
const campus = (slug: string, name: string, rank: number, points: number, players: number): platform.CampusStanding => ({ slug, name, rank, points, players });

describe('the campus rivalry card', () => {
  it('draws nothing with one campus or none', () => {
    expect(renderToStaticMarkup(<RivalryTable data={{ ...WEEK, campuses: [] }} />)).toBe('');
    expect(renderToStaticMarkup(<RivalryTable data={{ ...WEEK, campuses: [campus('rutgers', 'Rutgers', 1, 900, 40)] }} />)).toBe('');
  });

  it("shows the server's numbers for each campus", () => {
    const html = renderToStaticMarkup(
      <RivalryTable data={{ ...WEEK, campuses: [campus('rutgers', 'Rutgers', 1, 12_340, 412), campus('other', 'Other U', 2, 980, 1)] }} />,
    );
    expect(html).toContain('Rutgers');
    expect(html).toContain('12,340 pts');
    expect(html).toContain('412 players');
    expect(html).toContain('980 pts');
    expect(html).toContain('1 player<');
  });

  it('sizes bars against the leader and names the reset on the viewer clock', () => {
    expect(shares([campus('a', 'A', 1, 200, 1), campus('b', 'B', 2, 50, 1), campus('c', 'C', 3, 0, 1)])).toEqual([1, 0.25, 0.04]);
    expect(resetsAt('2026-12-14T00:00:00.000Z', 'America/New_York')).toBe('Sun 7 PM EST');
  });
});
