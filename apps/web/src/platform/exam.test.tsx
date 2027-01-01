// Eyes Down's page (docs/EYES_DOWN.md §6): what a visitor, a student and a closed game get, and who it says saw what.
import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { exam, type runs } from '@quad/core';

const state = vi.hoisted(() => ({ player: undefined as unknown, home: undefined as unknown, asked: [] as (string | null)[] }));
vi.mock('./player', () => ({ usePlayer: () => ({ player: state.player, refresh: () => Promise.resolve() }) }));
vi.mock('./api', () => ({
  api: vi.fn(),
  useApi: (path: string | null) => {
    state.asked.push(path);
    return { data: path ? state.home : undefined, error: '', reload: () => undefined };
  },
}));
vi.mock('next/navigation', () => ({ usePathname: () => '/exam', useRouter: () => ({ push: () => undefined }) }));
import { ExamRoom, caughtLine } from './exam';

const home = (more: Partial<runs.RunHome> = {}): runs.RunHome => ({ open: true, best: 370, today: 200, color: '#cc0033', words: null, top: [], ...more });
const draw = (open = true): string => renderToStaticMarkup(<ExamRoom open={open} />);

beforeEach(() => {
  state.player = { card: { handle: 'ana' } };
  state.home = home();
  state.asked = [];
});

describe('the lobby', () => {
  it('has a key to play and the best a student has done, as a GPA', () => {
    const html = draw();
    expect(state.asked).toContain('/api/v1/runs/exam');
    expect(html).toMatch(/<button[^>]*>Play<\/button>/);
    expect(html).toContain('<b>3.70</b>');
    expect(html).not.toContain('370');
    expect(html).not.toContain('href="/shop"');
  });
  it('lets a visitor play, tells them it is practice and asks the server nothing about runs', () => {
    state.player = null;
    const html = draw();
    expect(state.asked).not.toContain('/api/v1/runs/exam');
    expect(html).toMatch(/<button[^>]*>Play<\/button>/);
    expect(html).toContain('This is practice.');
  });
  it('has no key while the game is off, for the whole site or for one campus', () => {
    expect(draw(false)).not.toMatch(/>Play<\/button>/);
    state.home = home({ open: false });
    expect(draw()).not.toMatch(/>Play<\/button>/);
  });
});

describe('being caught', () => {
  it('says who saw what, in every exam and by anybody', () => {
    const lines = exam.LEVELS.map((level, i) => {
      const s = exam.start(7);
      s.exam = i + 1;
      s.by = (['prof', 'ta', 'snitch', 'ta'] as const)[i] ?? 'prof';
      s.held[level.items[level.items.length - 1] as exam.Item] = true;
      return caughtLine(s);
    });
    expect(lines).toEqual(['The professor saw your calculator.', 'A TA saw your cheat sheet.', 'The student beside you saw your cheat sheet.', 'A TA saw your phone.']);
  });
});

describe('the sheet', () => {
  it('keeps every key a thumb presses at least 44 px', () => {
    const css = readFileSync(new URL('./exam.css', import.meta.url), 'utf8');
    for (const key of ['.ex-choice', '.ex-quit', '.ex-friend']) {
      const rules = [...css.matchAll(new RegExp(`\\n\\${key} \\{([^}]*)\\}`, 'g'))].map((m) => m[1]).join();
      const size = Number(/(?:min-)?height: (\d+)px/.exec(rules)?.[1]);
      expect(size, key).toBeGreaterThanOrEqual(44);
    }
  });
});
