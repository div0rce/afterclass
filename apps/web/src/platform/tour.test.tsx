// The tour (docs/FRONTEND.md §9b): what a visitor and a new account are shown, and where its keys lead.
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Finale, markToured, Tour, toured } from './tour';

const words = (html: string): string[] => [...html.matchAll(/class="fd-word"[^>]*>([^<]+)</g)].map((m) => m[1] ?? '');
const keys = (html: string): string[] => [...html.matchAll(/class="fd-key"[^>]*>([^<]+)</g)].map((m) => m[1] ?? '');

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('the tour', () => {
  it('shows a visitor every part of Afterclass, then a seat to sign in to', () => {
    const html = renderToStaticMarkup(<Tour visitor />);
    expect(words(html)).toEqual(['Hey', 'Feed', 'Daily', 'Arcade', 'Room', 'Crews', 'Drops', 'Join']);
    expect(keys(html)).toEqual(['Show me', 'Next', 'Next', 'Next', 'Next', 'Next', 'Next', 'Sign in']);
    expect(html).toContain('href="/signin"');
    expect(html).toContain('href="/arcade"');
  });

  it('has one line for each stop, and no stop without a way out but the last', () => {
    const html = renderToStaticMarkup(<Tour visitor />);
    expect([...html.matchAll(/<h2 class="fd-line">/g)]).toHaveLength(8);
    // Skip is on every stop but the last, whose key already leads out.
    expect([...html.matchAll(/class="st-tour-skip"[^>]*>Skip</g)]).toHaveLength(6);
  });

  it('carries where the link that led here was headed through sign-in', () => {
    expect(renderToStaticMarkup(<Tour visitor next="/d/abc123" />)).toContain('href="/signin?next=%2Fd%2Fabc123"');
  });

  it('opens a returning visitor on the seat, with the tour under it and nothing to press at its end', () => {
    const html = renderToStaticMarkup(<Tour visitor seen />);
    expect(words(html)).toEqual(['Join', 'Hey', 'Feed', 'Daily', 'Arcade', 'Room', 'Crews', 'Drops']);
    expect(keys(html)).toEqual(['Sign in', 'Show me', 'Next', 'Next', 'Next', 'Next', 'Next']);
  });

  it("ends a new account's tour on the first step of its setup, with no sign-in", () => {
    const html = renderToStaticMarkup(<Tour visitor={false} last="Pick your name" />);
    expect(words(html)).toEqual(['Hey', 'Feed', 'Daily', 'Arcade', 'Room', 'Crews', 'Drops']);
    expect(keys(html)).toEqual(['Show me', 'Next', 'Next', 'Next', 'Next', 'Next', 'Pick your name']);
    expect(html).not.toContain('/signin');
  });

  it('marks where the reader is on every stop', () => {
    const html = renderToStaticMarkup(<Tour visitor={false} />);
    expect([...html.matchAll(/class="is-here"/g)]).toHaveLength(7);
    // The third stop: two behind it, four ahead.
    const third = html.split('<article')[3] ?? '';
    expect([...third.matchAll(/class="is-done"/g)]).toHaveLength(2);
  });
});

describe('the last screen of first run', () => {
  const card = { handle: 'ana' };
  const tickets = (html: string): number => [...html.matchAll(/<path d="M-30 -18H30[^"]*" fill="#ffd635"/g)].length;

  it('names the player, shows what the server says it paid, and has one key', () => {
    const html = renderToStaticMarkup(<Finale card={card} granted={150} onGo={() => undefined} />);
    expect(html).toContain('You&#x27;re in, @ana.');
    expect(html).toContain('150');
    expect(html).toContain('for setting up');
    expect(tickets(html)).toBe(3);
    expect(keys(html)).toEqual(['Start playing']);
  });

  it('shows no tickets when nothing was paid', () => {
    const html = renderToStaticMarkup(<Finale card={card} granted={0} onGo={() => undefined} />);
    expect(html).toContain('You&#x27;re in, @ana.');
    expect(html).not.toContain('for setting up');
    expect(tickets(html)).toBe(0);
  });
});

describe('remembering the tour', () => {
  it('cannot say without storage, and marking it is harmless', () => {
    vi.stubGlobal('window', {
      get localStorage(): Storage {
        throw new Error('storage is off');
      },
    });
    expect(toured()).toBeNull();
    expect(() => markToured()).not.toThrow();
  });

  it('is kept by the browser once marked', () => {
    const kept = new Map<string, string>();
    vi.stubGlobal('window', { localStorage: { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v) } });
    expect(toured()).toBe(false);
    markToured();
    expect(toured()).toBe(true);
    expect([...kept.keys()]).toEqual(['ac.toured']);
  });
});
