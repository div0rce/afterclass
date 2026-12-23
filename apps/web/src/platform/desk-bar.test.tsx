import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { platform } from '@quad/core';

const measure = (over: Partial<platform.BarMeasure>): platform.BarMeasure => ({
  id: 'next_day', name: 'Next-day return', counted: 'Of players whose first play was on one day, the share who play the next day', unit: 'share', hit: 0.5, worry: 0.3,
  value: null, status: 'wait', note: 'Starts Jan 19', ...over,
});
const REPORT: platform.StaffBarResponse = {
  campus: { id: 'ten_rutgers', title: 'Rutgers Quad' },
  campuses: [],
  launch: { day: '2027-01-19', readDay: '2027-02-15' },
  today: '2027-01-25',
  measures: [
    measure({ value: 0.42, status: 'watch', note: 'Every first day since launch whose next day is over', rate: { k: 21, n: 50, rate: 0.42, low: 0.29, high: 0.56, small: false } }),
    measure({ id: 'week4', name: 'Week-4 retention', hit: 0.4, worry: 0.2, note: 'Read after Feb 14' }),
    measure({ id: 'room_visits', name: 'Room visits', unit: 'per', hit: 1, worry: 0.3, value: 0.25, status: 'worry', note: 'Jan 18 to Jan 24. Judged from week 6' }),
    measure({ id: 'players', name: 'Players', unit: 'count', hit: 150, worry: 75, value: 1204, status: 'hit', note: '150 by Jan 31' }),
  ],
  counts: [{ label: 'Feed opened', n: 1900 }],
  zones: [{ path: 'busch', name: 'Busch', visits: 310, signups: 22, played: 18 }],
  season: { from: '2027-01-19', to: '2027-02-15' },
  shops: [{ name: 'Easton Ave counter', claims: 61 }],
};

const state = vi.hoisted(() => ({ data: null as unknown }));
vi.mock('./api', () => ({ api: vi.fn(), useApi: () => ({ data: state.data, error: undefined, reload: () => undefined }) }));
vi.mock('./player', () => ({ usePlayer: () => ({ player: { role: 'admin', card: { handle: 'staff' } }, refresh: async () => undefined }) }));
vi.mock('next/navigation', () => ({ usePathname: () => '/admin/bar', useRouter: () => ({ push: () => undefined, replace: () => undefined }), useSearchParams: () => new URLSearchParams() }));

const { DeskBarRoom, barNumber, barScale } = await import('./desk-bar');
const render = (data: platform.StaffBarResponse): string => {
  state.data = data;
  return renderToStaticMarkup(<DeskBarRoom />);
};

describe('the hit bar page', () => {
  it('writes each number in its own unit', () => {
    expect([barNumber('share', 0.416), barNumber('per', 0.25), barNumber('per', 12.4), barNumber('count', 1204)]).toEqual(['42%', '0.3', '12', '1,204']);
  });

  it('puts the hit notch at the same place on every bar and never draws past the track', () => {
    expect(barScale({ unit: 'share', hit: 0.5, worry: 0.3, value: 0.42 })).toEqual({ hit: 0.5, worry: 0.3, value: 0.42 });
    expect(barScale({ unit: 'share', hit: 0.08, worry: 0.02, value: 0.04 })).toEqual({ hit: 0.5, worry: 0.125, value: 0.25 });
    // A share's track stops at 100%, so a 60% hit level sits past the middle.
    expect(barScale({ unit: 'share', hit: 0.6, worry: 0.3, value: 1 })).toEqual({ hit: 0.6, worry: 0.3, value: 1 });
    expect(barScale({ unit: 'count', hit: 150, worry: null, value: 1204 })).toEqual({ hit: 0.5, worry: null, value: 1 });
    expect(barScale({ unit: 'per', hit: 1, worry: 0.3, value: null }).value).toBeNull();
  });

  it('draws every measure with its verdict, its levels and what it is out of', () => {
    const html = render(REPORT);
    expect(html.match(/class="hb-row"/g)).toHaveLength(4);
    expect(html).toContain('data-status="watch"');
    expect(html).toContain('42%');
    expect(html).toContain('21 of 50, 29% to 56%');
    expect(html).toContain('Keep watching');
    // Nothing to read yet: a dash and no fill, never a zero.
    const waiting = html.slice(html.indexOf('Week-4 retention'), html.indexOf('Room visits'));
    expect(waiting).toContain('hb-value">–<');
    expect(waiting).not.toContain('hb-fill');
    expect(html).toContain('1,204');
    expect(html).toContain('/busch');
    expect(html).toContain('Easton Ave counter');
    expect(html).toContain('Launch Jan 19. Read Feb 15.');
  });

  it('says so when a campus has no launch set, and shows no bars', () => {
    const html = render({ ...REPORT, launch: null, measures: [], counts: [], zones: [], season: null, shops: [] });
    expect(html).toContain('No launch set');
    expect(html).not.toContain('hb-row');
  });
});
