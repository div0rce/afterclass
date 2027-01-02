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

const { Start, InStep, LINES, LineStep, NameStep, PhoneStep, RoomStep } = await import('./start');
const { SCREENS } = await import('./first');
const { STEPS } = await import('./setup');
const { CodeStep } = await import('./sign-in');
const { Whole } = await import('./character');
const { PARTY, PIECE_KEYS, PLACES, PLACE_BEATS, SCRIPT, STILL, piecesBy, placeAt, yoursAt } = await import('./first-beat');
const { ALL_ART, BENCH, CUSHIONS, YOUR_SEAT } = await import('./first-scene');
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
    details: { graduationYear: 2029, age: 'adult', ageLine: true },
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
    expect(html).toContain('<span>Class</span><span>is out.</span>');
    expect([...html.matchAll(/class="st-key[^"]*"[^>]*>([^<]+)</g)].map((m) => m[1])).toEqual(['Hop on']);
    // Somebody who has been here before goes the same way: it is said, not asked.
    expect(html).toContain('Same way in.');
    expect(html).not.toMatch(/have an account|look around|pixel/i);
  });

  it('goes through every place on the way home, each with its line, and round again', () => {
    const seen = Array.from({ length: PLACE_BEATS * (PLACES.length + 1) }, (_, i) => placeAt(STILL + i).place);
    expect(seen.filter((place, i) => place !== seen[i - 1])).toEqual([...PLACES, PLACES[0]]);
    // The first picture, before anything has moved, is the first place.
    expect(placeAt(0)).toEqual({ place: 'stop', into: 0 });
    // All three pieces are in the room before it goes round again.
    expect(piecesBy(0)).toEqual([]);
    expect(piecesBy(PLACE_BEATS - 1)).toEqual([...PIECE_KEYS]);
    player = null;
    // Whoever hears it is told all of it at once.
    expect(title(draw())).toBe(PLACES.map((place) => LINES[place].join(' ')).join(' '));
  });

  it('is drawn before anybody knows who is here, unless an account may be on its way', () => {
    player = undefined;
    expect(draw()).toContain('Hop on');
    // A signed-in player is not shown the way in for a moment on every reload.
    expect(draw({ known: true })).not.toContain('Hop on');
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
    // Nobody signs in without going past the line.
    expect(html).toContain('18 or older');
    // The seat that is kept for you is drawn in the same scene as everything after it.
    expect(html).toContain('data-place="bus"');
    expect(html).toContain('fs-arrow');
  });
});

describe('the friends on the bus', () => {
  const acts = [...SCRIPT, ...PARTY].flat();

  it('sit and play on their phones: nobody throws their hands up, and nobody jumps', () => {
    const yours = Array.from({ length: 24 }, (_, beat) => [yoursAt(beat, false, false), yoursAt(beat, true, false), yoursAt(beat, true, true)]).flat();
    expect(new Set([...acts, ...yours].map((a) => a.pose))).toEqual(new Set(['sit', 'play']));
    for (const file of ['./first-scene.tsx', './first-beat.ts']) expect(readFileSync(new URL(file, import.meta.url), 'utf8')).not.toMatch(/'(laugh|cheer|wave)'/);
  });

  it('laugh: most of the time somebody is', () => {
    expect(acts.filter((a) => a.pose === 'play').length).toBeGreaterThan(acts.length / 2);
    expect(SCRIPT.filter((beat) => beat.some((a) => a.ha)).length).toBeGreaterThan(0);
    for (const beat of PARTY) expect(beat.every((a) => a.pose === 'play')).toBe(true);
  });

  it('are all on the narrowest phone, your seat with them', () => {
    // A phone under 375 points shows 380 of the drawing's pixels; anything wider shows one to a point.
    for (const [x] of [...BENCH, ...CUSHIONS, YOUR_SEAT]) expect(Math.abs(x) + 30).toBeLessThanOrEqual(375 / 2);
    expect(readFileSync(new URL('./first-scene.css', import.meta.url), 'utf8')).toMatch(/max-width: 374px\) \{\s*\.fs \{\s*--u: calc\(100vw \/ 380\)/);
  });

  it('hold a phone that is drawn as one', () => {
    const [sitting, playing] = (['sit', 'play'] as const).map((pose) => renderToStaticMarkup(<Whole look={LOOK} pose={pose} />));
    expect(playing).not.toBe(sitting);
  });
});

describe('the drawings', () => {
  const size = (src: string): { readonly w: number; readonly h: number } => {
    const file = readFileSync(new URL(`../..${src.replace(/^\/?(?=src)/, '/')}`, import.meta.url));
    expect(file.subarray(1, 4).toString(), src).toBe('PNG');
    return { w: file.readUInt32BE(16), h: file.readUInt32BE(20) };
  };

  it('are all there, each the size the scene lays it out in', () => {
    for (const { phone: tall, wide } of ALL_ART) {
      const [a, b] = [tall, wide].map((art) => size(typeof art === 'string' ? art : art.src));
      expect(a).toEqual({ w: 440, h: 956 });
      expect(b!.w).toBe(960);
      // The street and the bus are the ride's own, which are 600 high.
      expect([600, 720]).toContain(b!.h);
    }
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
  it('has the grey question mark in the seat until something is typed', () => {
    player = account({ handle: 'user_0123456789' });
    left(null);
    const html = draw();
    expect(title(html)).toBe('Pick your name');
    expect(html).toContain('data-who="nobody"');
    expect(html).not.toContain('class="st-tag"');
    // The placeholder name an account is created with is never shown to anybody.
    expect(html).not.toContain('user_0123456789');
  });

  it('has the person the name gives, the same one the server will draw', () => {
    player = account({ handle: 'nightbus' });
    left('name');
    const html = draw();
    expect(html).not.toContain('data-who="nobody"');
    expect(html).toContain('@nightbus');
    expect(html).toContain(`data-who="${character.called('nightbus')}"`);
  });

  it('keeps that person in the seat for the ride, and has the player as they made themselves after that', () => {
    player = account({ handle: 'nightbus' });
    left('class');
    expect(draw()).toContain(`data-who="${character.called('nightbus')}"`);
    player = account({ handle: 'nightbus', characterMade: true });
    for (const step of ['name', 'class', 'room']) {
      left(step);
      expect(draw(), step).toContain(`data-who="${LOOK}"`);
    }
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
      // The small print under a key is what is agreed to, and is as long as that takes.
      const said = words(html.replace(/<p class="st-fine">By going on.*?<\/p>/, ''));
      expect(said.length, `${screen}: ${said.join(' ')}`).toBeLessThanOrEqual(21);
    }
  });
});

describe('the line that Afterclass is 18 and over', () => {
  const old = { graduationYear: 2029, ageLine: false } as const;

  it('is never a question of how old somebody is', () => {
    player = account({});
    left('class');
    expect(draw()).not.toMatch(/under 18|18 or older/i);
  });

  it('is on the class step for an account that got that far before there was one', () => {
    player = account({ details: { ...old, age: null } });
    left('class');
    expect(draw()).toContain('By going on you confirm you’re 18 or older');
  });

  it('is all that an account which finished first run before it is asked', () => {
    player = account({ onboarded: true, details: { ...old, age: 'adult' } });
    left(null);
    const html = draw();
    expect(html).toContain('>I’m 18 or older<');
    expect(links(html)).toEqual(['/terms']);
    expect(backs(html)).toEqual([]);
    expect(html).toContain('Sign out');
  });

  it('asks an account that said it is under 18 to confirm nothing', () => {
    player = account({ onboarded: true, details: { ...old, age: 'minor' } });
    left(null);
    const html = draw();
    expect(html).toContain('Your account stays just as it is.');
    expect(html).not.toMatch(/confirm|I’m 18/);
    expect(html).toContain('>OK<');
  });

  it('can be tried again when it was not saved, or when first run would not end after it', () => {
    const html = renderToStaticMarkup(<LineStep minor={false} leaving={false} failed="The connection dropped. Try again." onDone={() => undefined} />);
    expect(html).toContain('The connection dropped.');
    expect(html).not.toContain('disabled');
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
