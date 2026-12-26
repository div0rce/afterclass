// First run (docs/FRONTEND.md §9b): one flow from the first open to the first game, read left to right. What
// is pressed and slid is walked by the browser suites; here is what each screen says and which come when.
import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { character } from '@quad/core';
import type { Player } from './player';

let player: Player | null | undefined;
let phone = false;
vi.mock('./api', async (original) => ({
  ...(await original<typeof import('./api')>()),
  api: vi.fn(),
  useApi: (path: string | null) => {
    const known: Record<string, unknown> = {
      '/api/v1/account/onboarding': { years: [2027, 2028, 2029, 2030, 2031] },
      '/api/v1/notifications/preferences': { available: phone, phone: { verified: false } },
      '/api/v1/invites': { links: { platform: 'https://afterclass.test/r/ABC' }, lifetime: { perFriend: 200 } },
    };
    return { data: path === null ? undefined : known[path], error: '', status: 200, reload: () => undefined };
  },
}));
vi.mock('./player', () => ({ usePlayer: () => ({ player, refresh: () => Promise.resolve() }) }));

const { Start, InStep } = await import('./start');
const { SCREENS } = await import('./first');
const { STEPS } = await import('./setup');
const { CodeStep } = await import('./sign-in');
const { NobodySitting, Whole } = await import('./character');
const { Board, pixelsOf, quad } = await import('./lounge-art');

const LOOK = character.STARTERS[4]!;
const account = (over: Partial<Player> & { readonly handle?: string }): Player => {
  const { handle = 'ana', ...rest } = over;
  return {
    authenticated: true,
    card: { handle, look: rest.characterMade ? LOOK : character.called(handle) },
    characterMade: false,
    onboarded: false,
    phoneVerified: false,
    details: { graduationYear: 2029, age: 'adult' },
    consents: { releaseEmail: true },
    ...rest,
  } as unknown as Player;
};

/** This browser, with first run left at `step`. */
function left(step: string | null): void {
  const kept = new Map<string, string>(step ? [['ac.start.step', step]] : []);
  vi.stubGlobal('window', { localStorage: { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) } });
}

const draw = (props: Partial<React.ComponentProps<typeof Start>> = {}): string => renderToStaticMarkup(<Start next={null} {...props} />);
const title = (html: string): string => (/<h1 class="st-title"[^>]*>([^<]+)</.exec(html)?.[1] ?? '').replaceAll('&#x27;', "'");
/** The words somebody has to read: not those only a screen reader says, nor what is printed in the scene. */
const words = (html: string): string[] =>
  (html.split('<section')[1] ?? '')
    .replace(/<(span|p|legend)[^>]*class="ac-sr"[^>]*>[^<]*<\/\1>/g, ' ')
    .replace(/<svg[\s\S]*?<\/svg>/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/^[^>]*>/, ' ')
    .split(/\s+/)
    .filter((w) => /[a-z0-9]/i.test(w));
const at = (html: string): string => [...html.matchAll(/<li(?: class="(is-done|is-here)")?><\/li>/g)].map((m) => (m[1] === 'is-done' ? '#' : m[1] ? '>' : '.')).join('');

afterEach(() => {
  vi.unstubAllGlobals();
  player = undefined;
  phone = false;
});

describe('the first open', () => {
  it('starts with a pixel to place, not with a page to read or a list of games', () => {
    player = null;
    const html = draw();
    expect(title(html)).toBe('One pixel is yours.');
    expect([...html.matchAll(/class="st-paint"/g)]).toHaveLength(6);
    expect(html).toContain('I have an account');
    expect(html).not.toMatch(/look around/i);
  });

  it('has a gap in the picture for your pixel, which lands there in your color and throws chips of it', () => {
    const board = (mine: string | null): string => renderToStaticMarkup(<Board picture={0} placed={pixelsOf(0)} hole mine={mine} />);
    expect(board(null)).not.toMatch(/lg-mine|lg-chip/);
    const gold = board(quad('Gold'));
    expect(gold).toContain('class="lg-mine"');
    const chips = gold.split('class="lg-chip"').slice(1);
    expect(chips.length).toBeGreaterThan(5);
    expect(chips.filter((chip) => chip.includes(`fill="${quad('Gold')}"`)).length).toBeGreaterThan(chips.length / 2);
    // They are seen only while they fly: with motion off there is nothing left hanging on the board.
    const css = readFileSync(new URL('./lounge.css', import.meta.url), 'utf8');
    expect(css).toMatch(/\n\.lg-chip \{\s*opacity: 0;\s*\}/);
    expect(css.slice(css.indexOf('prefers-reduced-motion: no-preference'))).toContain('animation: lg-chip');
  });

  it('is drawn before anybody knows who is here, unless an account may be on its way', () => {
    player = undefined;
    expect(title(draw())).toBe('One pixel is yours.');
    // A signed-in player is not shown the way in for a moment on every reload.
    expect(title(draw({ known: true }))).toBe('');
    expect(draw({ known: true })).toContain('aria-label="Loading"');
  });

  it('is the same flow on /signin, opened on the email', () => {
    player = null;
    const html = draw({ door: true, placeholder: 'you@campus.test' });
    expect(title(html)).toBe('Your seat is open.');
    expect(html).toContain('placeholder="you@campus.test"');
    expect(html).toContain('>Email me a code<');
    expect(html).toContain('href="/terms"');
    expect(html).toContain('href="/privacy"');
    // The seat that is kept for you is drawn in the same scene as everything after it.
    expect(html).toContain('class="lg');
  });
});

describe('the code', () => {
  const html = renderToStaticMarkup(<CodeStep sentTo="ana@campus.test" next={null} onBack={() => undefined} onIn={() => undefined} />);

  it('is one field a phone can fill in, drawn as six boxes', () => {
    expect([...html.matchAll(/<input/g)]).toHaveLength(1);
    expect(html).toContain('autoComplete="one-time-code"');
    expect(html).toContain('inputMode="numeric"');
    expect((/<span class="st-boxes" aria-hidden="true">(.*?)<\/span><\/label>/.exec(html)?.[1] ?? '').match(/<span/g)).toHaveLength(6);
  });

  it('is set in the letters the headings are', () => {
    const css = readFileSync(new URL('./start.css', import.meta.url), 'utf8');
    const font = (selector: string): string | undefined => css.split(`\n${selector} {`)[1]?.split('}')[0]?.match(/font-family: ([^;]+);/)?.[1];
    expect(font('.st-boxes > span')).toContain('--font-display');
    expect(font('.st-boxes > span')).toBe(font('.ac-app .st-title'));
  });

  it('can be sent again, or to another address when this page no longer knows the first', () => {
    expect(html).toContain('Send it again');
    expect(renderToStaticMarkup(<CodeStep sentTo="" next={null} onBack={() => undefined} onIn={() => undefined} />)).toContain('Use a different email');
  });
});

describe('the name', () => {
  const nobody = renderToStaticMarkup(<svg><NobodySitting x={0} y={0} /></svg>).replace(/<\/?svg>|<g[^>]*>|<\/g>/g, '');

  it('has the grey question mark in the seat until something is typed', () => {
    player = account({ handle: 'user_0123456789' });
    left(null);
    const html = draw();
    expect(title(html)).toBe('Pick your name');
    expect(html).toContain(nobody.slice(0, 200));
    expect(html).not.toContain('class="st-tag"');
    // The placeholder name an account is created with is never shown to anybody.
    expect(html).not.toContain('user_0123456789');
  });

  it('has the person the name gives, the same one the server will draw', () => {
    player = account({ handle: 'nightbus' });
    left('name');
    const html = draw();
    expect(html).not.toContain(nobody.slice(0, 200));
    expect(html).toContain('@nightbus');
    const drawn = (look: string): boolean => {
      const paths = [...renderToStaticMarkup(<Whole look={look} pose="sit" />).matchAll(/ d="([^"]{40,})"/g)].map((m) => m[1]!);
      return paths.length > 0 && paths.every((d) => html.includes(d));
    };
    expect(drawn(character.called('nightbus'))).toBe(true);
    expect(drawn(character.called('nightbu'))).toBe(false);
  });
});

describe('the steps after it', () => {
  it('go left to right in the order they are asked', () => {
    const order = STEPS.map((s) => SCREENS.indexOf(s));
    expect(order.every((n) => n >= 0)).toBe(true);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(SCREENS.indexOf('pixel')).toBeLessThan(SCREENS.indexOf('email'));
    expect(SCREENS.indexOf('email')).toBeLessThan(SCREENS.indexOf('code'));
    expect(SCREENS.indexOf('code')).toBeLessThan(order[0]!);
    expect(SCREENS.at(-1)).toBe('in');
  });

  it.each([
    ['class', 'Pick your class'],
    ['daily', 'Say what nobody else says.'],
    ['room', 'This room is yours.'],
  ])('come back to %s where the player left off', (step, heading) => {
    player = account({});
    left(step);
    expect(title(draw())).toBe(heading);
  });

  it('ask for the phone only where a code can be texted', () => {
    player = account({});
    phone = true;
    left('room');
    expect(title(draw())).toBe('Verify your phone');
  });

  it('never teach a daily that is switched off', () => {
    player = account({});
    left('daily');
    expect(title(draw({ daily: false }))).toBe('Pick your class');
  });

  it('show how far along you are, the pixel and the sign-in counted', () => {
    player = null;
    expect(at(draw())).toBe('>......');
    player = account({});
    left('class');
    expect(at(draw())).toBe('###>...');
  });

  it('are the maker itself for the character, with a way past it', () => {
    player = account({});
    left('look');
    const html = draw();
    expect(html).toContain('Make it you');
    expect(html).toMatch(/class="ch-skip"[^>]*>Skip</);
  });

  it('are played, not read: no screen has more than a glance of words', () => {
    const screens: Record<string, string> = {};
    player = null;
    screens['pixel'] = draw();
    screens['email'] = draw({ door: true });
    player = account({ handle: 'user_0123456789' });
    left(null);
    screens['name'] = draw();
    player = account({});
    for (const step of ['class', 'daily', 'room']) {
      left(step);
      screens[step] = draw();
    }
    for (const [screen, html] of Object.entries(screens)) {
      expect(words(html).length, `${screen}: ${words(html).join(' ')}`).toBeGreaterThan(2);
      expect(words(html).length, `${screen}: ${words(html).join(' ')}`).toBeLessThanOrEqual(21);
    }
  });
});

describe('the last screen', () => {
  const html = (granted: number): string => renderToStaticMarkup(<InStep player={account({})} granted={granted} onGo={() => undefined} />);

  it('lets you start playing first, with nothing asked for it', () => {
    const buttons = [...html(150).matchAll(/<button type="button" class="st-key[^"]*"([^>]*)>([^<]+)/g)];
    expect(buttons.map((m) => m[2])).toEqual(['Start playing', 'Bring a friend']);
    // Sharing is an offer: the way on is never waiting for it.
    expect(buttons[0]?.[1]).not.toContain('disabled');
  });

  it('shows the tickets the server paid, and none it did not', () => {
    expect(html(150)).toContain('150');
    expect(html(0)).not.toContain('to spend in the shop');
  });
});

describe('where it lives', () => {
  it('has no bar over it: nothing leads out of it halfway', () => {
    const shell = readFileSync(new URL('./shell.tsx', import.meta.url), 'utf8');
    expect(/BARE = \[([^\]]+)\]/.exec(shell)?.[1]).toBe("'/signin', '/start'");
  });
});

