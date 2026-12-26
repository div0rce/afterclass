import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { valentine } from '@quad/core';

const season = valentine.seasonFrom('2027-01-31', 'America/New_York');
const RUN: NonNullable<valentine.ValentineDesk['run']> = { at: '2027-02-14T15:00:20.000Z', engine: 'v4-best-pair-first', pool: 1203, pairs: 560, nobody: 41, low: 12, taken: 30 };
const DESK: valentine.ValentineDesk = { enabled: true, phase: 'open', season, played: 2310, joined: 1450, ready: 1203, run: null };

const state = vi.hoisted(() => ({ data: undefined as unknown, error: undefined as string | undefined, role: 'moderator', asked: [] as unknown[] }));
vi.mock('./api', () => ({
  api: vi.fn(),
  useApi: (path: string) => {
    state.asked.push(path);
    return { data: state.data, error: state.error, reload: () => undefined };
  },
}));
vi.mock('./player', () => ({ usePlayer: () => ({ player: { role: state.role, card: { handle: 'staff' } }, refresh: async () => undefined }) }));
vi.mock('next/navigation', () => ({ usePathname: () => '/admin/valentine', useRouter: () => ({ push: () => undefined, replace: () => undefined }), useSearchParams: () => new URLSearchParams() }));

const { DeskValentineRoom, standing } = await import('./desk-valentine');
const render = (data: valentine.ValentineDesk | null | undefined, over: { error?: string; role?: string } = {}): string => {
  state.data = data;
  state.error = over.error;
  state.role = over.role ?? 'moderator';
  state.asked = [];
  return renderToStaticMarkup(<DeskValentineRoom />);
};
/** The label and number of every tile, in order. */
const tiles = (html: string) => [...html.matchAll(/<dt>(.*?)<\/dt><dd>(.*?)<\/dd>/g)].map((m) => [m[1], m[2]]);

describe('the staff Valentine room', () => {
  it('says where the season stands in one line, for every part of it', () => {
    const at = (over: Partial<valentine.ValentineDesk>) => standing({ ...DESK, ...over }, 'America/New_York');
    expect(at({ phase: 'soon' })).toBe('On. Opens January 31.');
    expect(at({ phase: 'open' })).toBe('Open through February 13.');
    expect(at({ phase: 'matching' })).toBe('The games are over. Matches come out February 14 at 10:00 AM.');
    expect(at({ phase: 'revealed' })).toBe('Matches are due. The pairing runs within a minute.');
    expect(at({ phase: 'revealed', run: RUN })).toBe('Matches are out through February 28, then everything players gave is deleted.');
    expect(at({ phase: 'away' })).toBe('Out of season.');
    // Switched off it never reads as open, whatever the calendar says.
    for (const phase of ['soon', 'open', 'matching', 'revealed'] as const) expect(at({ enabled: false, phase })).toBe('Off. Its games would run January 31 to February 13.');
    expect(at({ enabled: false, phase: 'away' })).toBe('Off, and out of season.');
  });

  it('counts who played, who joined and who can be matched, and says nothing of a pairing that has not run', () => {
    const html = render(DESK);
    expect(tiles(html)).toEqual([['Played a card', '2,310'], ['Joined', '1,450'], ['Ready to match', '1,203']]);
    expect(html).not.toContain('The pairing');
  });

  it('shows how the pairing went once it ran, in the three reasons a player is told', () => {
    const html = render({ ...DESK, phase: 'revealed', run: RUN });
    expect(tiles(html).slice(3)).toEqual([['In the pool', '1,203'], ['Pairs made', '560'], ['Nobody fit', '41'], ['Nobody close enough', '12'], ['Closer to someone else', '30']]);
    expect(html).toContain('v4-best-pair-first');
  });

  it('loads and fails like every other desk room, and is staff only', () => {
    expect(tiles(render(undefined))).toEqual([]);
    expect(render(null, { error: 'Too many requests.' })).toContain('Too many requests.');
    const visitor = render(DESK, { role: 'participant' });
    expect(visitor).toContain('Staff only');
    expect(tiles(visitor)).toEqual([]);
    // A player who opens the address never has the counts asked for on their behalf.
    expect(state.asked).not.toContain('/api/v1/staff/valentine');
  });
});
