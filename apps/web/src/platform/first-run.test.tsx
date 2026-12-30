// First run (docs/FRONTEND.md §9b): one flow from the first open into the app, read left to right. What is
// pressed, slid and typed is walked by the browser suites; here is what each screen says, which come when and
// where each one's back key is.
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

const { Start, InStep, LINES, NameStep, PhoneStep, RoomStep } = await import('./start');
const { SCREENS } = await import('./first');
const { STEPS } = await import('./setup');
const { CodeStep } = await import('./sign-in');
const { NobodySitting, Whole } = await import('./character');
const { PARTY, SCRIPT, showAt, showsFor, SHOW_BEATS } = await import('./lounge');
const { HA_AT } = await import('./lounge-art');
const { landed } = await import('./first-back');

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
/** Every way back a screen draws. The app and the site's bar draw none here (shell.tsx, Native.swift). */
const backs = (html: string): string[] => [...html.matchAll(/<(a|button)[^>]*(?:aria-label="Back"|class="[^"]*\bst-back\b)[^>]*>/g)].map((m) => m[1]!);
/** Every address a screen can lead to by itself. */
const links = (html: string): string[] => [...html.matchAll(/<a [^>]*href="([^"]+)"/g)].map((m) => m[1]!);
/** The words somebody has to read: not those only a screen reader says, nor what is printed in the scene. */
const words = (html: string): string[] =>
  (html.split('<section')[1] ?? '')
    // The opening's lines come one at a time; the one with all of them is for whoever is not shown it move.
    .replace(/<span class="st-whole">[^<]*<\/span>|<span class="st-line" aria-hidden="true">.*?<\/span><\/span>/g, ' ')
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
  it('is about Afterclass, with one key and nothing to choose between', () => {
    player = null;
    const html = draw();
    expect(html).toContain('>Afterclass</text>');
    expect(html).toContain('<span>Class</span><span>is out.</span>');
    expect([...html.matchAll(/class="st-key[^"]*"[^>]*>([^<]+)</g)].map((m) => m[1])).toEqual(['Take your seat']);
    // Somebody who has been here before goes the same way: it is said, not asked.
    expect(html).toContain('Same way in.');
    expect(html).not.toMatch(/have an account|look around|pixel/i);
  });

  it('has a line for everything the screen on the wall shows, and shows nothing that cannot be opened', () => {
    expect(showsFor(true)).toEqual(['sign', 'quad', 'daily', 'room']);
    expect(showsFor(false)).toEqual(['sign', 'quad', 'room']);
    for (const daily of [true, false]) {
      const shows = showsFor(daily);
      // All of them, in order, and round again from Afterclass itself.
      const seen = Array.from({ length: SHOW_BEATS * (shows.length + 1) }, (_, beat) => showAt(beat, shows).show);
      expect(seen.filter((show, i) => show !== seen[i - 1])).toEqual([...shows, 'sign']);
      player = null;
      const html = draw({ daily });
      expect(html).toContain(shows.map((s) => LINES[s].join(' ')).join(' '));
      expect(html.includes('every day.')).toBe(daily);
    }
  });

  it('is drawn before anybody knows who is here, unless an account may be on its way', () => {
    player = undefined;
    expect(draw()).toContain('Take your seat');
    // A signed-in player is not shown the way in for a moment on every reload.
    expect(draw({ known: true })).not.toContain('Take your seat');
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

describe('the friends on the couch', () => {
  const acts = [...SCRIPT, ...PARTY].flat();

  it('sit and play on their phones: nobody throws their hands up, and nobody jumps', () => {
    expect(new Set(acts.map((a) => a.pose))).toEqual(new Set(['sit', 'play']));
    expect(new Set(acts.flatMap((a) => Object.keys(a)))).not.toContain('up');
    const drawn = readFileSync(new URL('./lounge.tsx', import.meta.url), 'utf8');
    expect(drawn).not.toMatch(/'(laugh|cheer|wave)'/);
    // Sitting down in your own seat goes down into it, not up out of it.
    const css = readFileSync(new URL('./lounge.css', import.meta.url), 'utf8');
    for (const [, frames] of css.matchAll(/@keyframes [\w-]*(?:land|hop|jump|cheer)[\w-]* \{([\s\S]*?)\n\s*\}\n/g)) expect(frames).not.toMatch(/translateY\(-/);
  });

  it('laugh: most of the time somebody is', () => {
    expect(acts.filter((a) => a.pose === 'play').length).toBeGreaterThan(acts.length / 2);
    expect(SCRIPT.filter((beat) => beat.some((a) => a.ha)).length).toBeGreaterThan(0);
    for (const beat of PARTY) expect(beat.every((a) => a.pose === 'play')).toBe(true);
  });

  it('spell a laugh out whole: no screen is too narrow for it', () => {
    // How many cells wide the scene is, on the narrowest screen each size of cell is used on.
    const css = readFileSync(new URL('./lounge.css', import.meta.url), 'utf8');
    const small = Number(/max-width: (\d+)px\) \{\n\s*\.lg \{/.exec(css)?.[1]);
    const cells = [...css.matchAll(/--lg-c: ([\d.]+)px/g)].slice(0, 2).map((m) => Number(m[1]));
    const narrowest = Math.min((small + 1) / cells[0]!, 320 / cells[1]!);
    // "HA" is 17 cells wide with its edge and its tilt.
    expect(HA_AT + 17 / 2).toBeLessThan(narrowest / 2 - 1);
    expect(readFileSync(new URL('../../../ios/Afterclass/Lounge.swift', import.meta.url), 'utf8')).toContain(`i == 2 ? ${HA_AT} : -${HA_AT}`);
  });

  it('have nothing half shown over them: the name and the lights are clear of the line of steps, or not there', () => {
    // By size of cell: how high a scene has to be, under the phone's clock, for each to be up. Cells over the bottom
    // of the scene are 330 less the wall's 130, less how far the floor is sunk, which is 15 cells further when room
    // is short.
    const css = readFileSync(new URL('./lounge.css', import.meta.url), 'utf8');
    const from = (cell: number, floor: number, cells: number): number => (330 - 130 - floor + cells) * cell + 28;
    const [NAME, LIGHTS] = [24, 3];
    const down = 61 - 46;
    const shown = [...css.matchAll(/@container \((max|min)-height: (\d+)px\) \{\s*\.lg-(sign|string) \{\s*opacity: ([01])/g)].map(([, end, px, what, on]) => {
      expect(on).toBe(end === 'min' ? '1' : '0');
      return [what, Number(px) + (end === 'max' ? 1 : 0)] as const;
    });
    const wanted = [[3, 46], [2.5, 46], [8 / 3, 46], [4, 24], [5, 24]].map(([cell, floor]) => [Math.ceil(from(cell!, floor! + down, NAME)), Math.ceil(from(cell!, floor! + down, LIGHTS))]);
    expect(shown.filter(([what]) => what === 'sign').map(([, px]) => px)).toEqual(wanted.map(([name]) => name));
    expect(shown.filter(([what]) => what === 'string').map(([, px]) => px)).toEqual(wanted.map(([, lights]) => lights));
    // It goes down by just what the name is short of, and never while it is down for a keyboard or close up.
    expect(css).toContain(`--lg-low: clamp(0px, (${330 - 130 + NAME} - var(--lg-floor)) * var(--lg-c) + 28px - 100cqh, ${down} * var(--lg-c));`);
    expect(css).toMatch(/\.lg-world \{[^}]*bottom: calc\(var\(--lg-floor\) \* -1 \* var\(--lg-c\) - var\(--lg-low\)\);/);
    expect(css).toMatch(/\.st\[data-keyboard\] \.lg \{\s*--lg-floor: 61;/);
    expect(css).toMatch(/\.st\[data-keyboard\] \.lg-world,\s*\.lg\[data-near\] \.lg-world \{\s*--lg-low: 0px;/);
    // Asked of what is left under the clock, not of the whole scene.
    expect(css).toMatch(/\.lg \{[^}]*box-sizing: border-box;[^}]*padding-top: env\(safe-area-inset-top\);[^}]*container-type: size;/);
    expect(readFileSync(new URL('../../../ios/Afterclass/Rules/LoungeRules.swift', import.meta.url), 'utf8')).toContain(`case name = ${330 - 130 - 46 + NAME}, lights = ${330 - 130 - 46 + LIGHTS}`);
    expect(readFileSync(new URL('../../../ios/Afterclass/Rules/LoungeRules.swift', import.meta.url), 'utf8')).toContain(`static let sunk = ${down}\n`);
  });

  it('keep the TV out of the way of the line of steps: the camera goes back over a tall panel', () => {
    const css = readFileSync(new URL('./lounge.css', import.meta.url), 'utf8');
    const swift = readFileSync(new URL('../../../ios/Afterclass/Rules/LoungeRules.swift', import.meta.url), 'utf8');
    // The frame's edge is one cell over the 14th; the floor is down as far as it goes.
    const TV = 330 - 130 - 61 - 13;
    expect(swift).toContain(`static let tv = ${TV}\n`);
    expect(swift).toContain('static let line = 26.0\n');
    const levels = [...css.matchAll(/@media ([^{]+) \{\n((?:\s*@container \(max-height: \d+px\) \{\n\s*\.lg-world \{\n\s*--lg-far: calc\([\d. /]+\);\n\s*\}\n\s*\}\n+)+)\}/g)].map(([, on, rules]) => {
      const small = on!.includes('(max-width: 380px)');
      const fine = on!.includes('min-resolution');
      return { small, fine, steps: [...rules!.matchAll(/max-height: (\d+)px[\s\S]*?calc\(([\d.]+) \/ ([\d.]+)\)/g)].map((m) => ({ under: Number(m[1]), far: Number(m[2]) / Number(m[3]) })) };
    });
    expect(levels).toHaveLength(4);
    for (const { small, fine, steps } of levels) {
      const pixels = fine ? 3 : 2;
      const cell = small ? (fine ? 8 / 3 : 2.5) : 3;
      // One pixel of the screen to a cell less at a time, down to two points, each as soon as the one before is in the way.
      const cells = Array.from({ length: Math.round(cell * pixels) - 2 * pixels + 1 }, (_, i) => cell - i / pixels);
      expect(steps.map((s) => Math.round(s.far * cell * pixels))).toEqual(cells.slice(1).map((c) => Math.round(c * pixels)));
      expect(steps.map((s) => s.under + 1)).toEqual(cells.slice(0, -1).map((c) => Math.ceil(TV * c + 26)));
    }
    // The middle of the couch's edge stays put: 37 cells under the face it turns about, 16 to the left of it.
    expect(css).toContain('transform: translate(calc(-16px * (1 - var(--lg-far))), calc(37px * (1 - var(--lg-far)))) scale(var(--lg-far));');
    expect(css).toMatch(/\.lg\[data-near\] \.lg-world \{[^}]*--lg-far: 1;/);
  });

  it('hold a phone that is drawn as one', () => {
    const [sitting, playing] = (['sit', 'play'] as const).map((pose) => renderToStaticMarkup(<Whole look={LOOK} pose={pose} />));
    expect(playing).not.toBe(sitting);
  });
});

describe('the code', () => {
  const html = renderToStaticMarkup(<CodeStep sentTo="ana@campus.test" next={null} onIn={() => undefined} />);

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
    expect(renderToStaticMarkup(<CodeStep sentTo="" next={null} onIn={() => undefined} />)).toContain('Use a different email');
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
    expect(SCREENS.indexOf('welcome')).toBeLessThan(SCREENS.indexOf('email'));
    expect(SCREENS.indexOf('email')).toBeLessThan(SCREENS.indexOf('code'));
    expect(SCREENS.indexOf('code')).toBeLessThan(order[0]!);
    expect(SCREENS.at(-1)).toBe('in');
  });

  it.each([
    ['class', 'Pick your class'],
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

  it('teach no game', () => {
    player = account({});
    for (const step of ['class', 'phone', 'room', 'daily', 'pixel']) {
      left(step);
      expect(words(draw()).join(' '), step).not.toMatch(/quad|pixel|topping|daily/i);
    }
  });

  it('show how far along you are, the opening and the sign-in counted', () => {
    player = null;
    expect(at(draw())).toBe('>.....');
    player = account({});
    left('class');
    expect(at(draw())).toBe('###>..');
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
    screens['welcome'] = draw();
    screens['email'] = draw({ door: true });
    player = account({ handle: 'user_0123456789' });
    left(null);
    screens['name'] = draw();
    player = account({});
    for (const step of ['class', 'room']) {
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

describe('going back', () => {
  /** Every screen there is, by the name of its step. */
  function every(): Record<string, string> {
    const screens: Record<string, string> = {};
    player = null;
    screens['welcome'] = draw();
    screens['email'] = draw({ door: true });
    player = account({ handle: 'user_0123456789' });
    phone = true;
    left(null);
    screens['name'] = draw();
    player = account({});
    for (const step of ['class', 'phone']) {
      left(step);
      screens[step] = draw();
    }
    player = account({ phoneVerified: true });
    phone = false;
    left('room');
    screens['room'] = draw();
    screens['in'] = renderToStaticMarkup(<InStep player={account({})} granted={150} onGo={() => undefined} />);
    return screens;
  }

  it('is one round key at most, and never a link', () => {
    const found = Object.fromEntries(Object.entries(every()).map(([screen, html]) => [screen, backs(html)]));
    // Nothing is behind the opening, a new account's name or the last screen.
    expect(found).toEqual({ welcome: [], email: ['button'], name: [], class: ['button'], phone: ['button'], room: ['button'], in: [] });
  });

  it('has nothing on the way that leads out: only what the email step asks you to agree to can be read', () => {
    for (const [screen, html] of Object.entries(every())) expect(links(html), screen).toEqual(screen === 'email' ? ['/terms', '/privacy'] : []);
  });

  it('has no bar over it either', () => {
    const shell = readFileSync(new URL('./shell.tsx', import.meta.url), 'utf8');
    expect(/BARE = \[([^\]]+)\]/.exec(shell)?.[1]).toBe("'/signin', '/start'");
  });

  it('is one step however far the browser went, and going forward is none', () => {
    expect(landed(3, 2)).toEqual({ deep: 2, back: true });
    expect(landed(3, 0)).toEqual({ deep: 2, back: true });
    expect(landed(1, 2)).toEqual({ deep: 1, back: false });
    // From the first screen of all the browser is on its way to another page.
    expect(landed(0, 0)).toEqual({ deep: 0, back: false });
  });
});

describe('when first run will not end', () => {
  const failed = 'The connection dropped. Try again.';
  const nothing = (): void => undefined;

  // An account that comes back for its name or its phone alone ends there: the room step is not the only last one.
  it('says so on whichever step was the last, with the same key to try again', () => {
    phone = true;
    player = account({ phoneVerified: true });
    const steps = (end: { readonly leaving: boolean; readonly failed: string }): Record<string, string> => ({
      name: renderToStaticMarkup(<NameStep player={player as Player} draft="ana" {...end} onDraft={nothing} onDone={nothing} />),
      phone: renderToStaticMarkup(<PhoneStep {...end} onDone={nothing} />),
      room: renderToStaticMarkup(<RoomStep pieces={[]} {...end} onPlace={nothing} onDone={nothing} />),
    });
    const key = (html: string): string => /<button[^>]*class="st-key[^>]*>/.exec(html)?.[0] ?? '';
    for (const [step, html] of Object.entries(steps({ leaving: false, failed }))) {
      expect(html, step).toContain(failed);
      expect(key(html), step).not.toBe('');
      expect(key(html), step).not.toContain('disabled');
    }
    for (const [step, html] of Object.entries(steps({ leaving: true, failed: '' }))) expect(key(html), step).toContain('disabled');
  });
});
