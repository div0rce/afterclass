// apps/web — what a page may ask the iPhone app for (docs/IOS.md §1): the print sheet (the shell
// takes over `window.print`), a tap you can feel, and one reminder held on the phone. Outside the app
// every call here does nothing and says so, so a page never has to ask where it is. The shell decides
// nothing: a reminder is a convenience on this phone, and the server never hears of it.
import { push } from '@quad/core';

/** What the shell answers about notifications: allowed, refused (only iOS Settings undoes it), or never asked. */
export type Allowed = 'on' | 'off' | 'ask';
export type Feel = 'tap' | 'thud' | 'pick' | 'win' | 'warn' | 'fail';

interface Bridge {
  postMessage(message: Record<string, unknown>): Promise<unknown>;
}

/** The player turned the reminder on, on this phone. */
export const REMIND_KEY = 'app:remind';
/** When the reminder now held is due (ISO), so looking at a finished game again does not move it. */
export const REMIND_AT_KEY = 'app:remind-at';

export const REMIND_LINE = "Remind me when tomorrow's opens.";
export const REMIND_BLOCKED = 'Notifications are off for Afterclass. Turn them on in iPhone Settings.';
/** What the reminder says. It promises only what is true whenever it arrives. */
export const REMINDER: Pick<push.PushMessage, 'title' | 'body' | 'path'> = { title: 'Afterclass', body: "Today's is open.", path: '/daily' };

function bridge(): Bridge | null {
  if (typeof window === 'undefined') return null;
  const found = (window as unknown as { webkit?: { messageHandlers?: { afterclass?: Bridge } } }).webkit?.messageHandlers?.afterclass;
  return found && typeof found.postMessage === 'function' ? found : null;
}

/** Inside the iPhone app, with a shell that answers. */
export const inShell = (): boolean => bridge() !== null;

async function ask(message: Record<string, unknown>): Promise<unknown> {
  try {
    return (await bridge()?.postMessage(message)) ?? null;
  } catch {
    return null; // an older shell, or one that refused: the page carries on without it
  }
}

/** What each feel is on a phone with no shell but a buzzer (Android browsers), in milliseconds. */
const BUZZ: Record<Feel, number | number[]> = { tap: 8, pick: 8, thud: 24, win: [12, 60, 24], warn: [20, 80, 20], fail: [30, 60, 30] };

/** A tap the player can feel: the phone's own in the app, a short buzz where the browser has one, else nothing. */
export function feel(kind: Feel): void {
  if (bridge()) {
    void ask({ do: 'feel', kind });
    return;
  }
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') navigator.vibrate(BUZZ[kind]);
  } catch {
    // a browser that refuses to buzz: the page carries on
  }
}

/** What a press lands on that answers the finger. */
const KEYS = 'button:not(:disabled), [role="button"], a.ac-btn';

/** Whether the app answers this press with a tap: any key, but not one on the feed while the feed's Sound is off. */
export const pressAnswers = (target: Pick<Element, 'closest'>, feedSound: boolean): boolean => target.closest(KEYS) !== null && (feedSound || target.closest('.fd-room') === null);

/** How many parts of the page fill the screen now: first run, and the character maker inside it. */
let holding = 0;

/**
 * A page that fills the screen and pads itself with `env(safe-area-inset-*)` asks for the whole
 * screen, island and home bar included, and the app's tab bar steps aside. It lasts until the page is left;
 * say `false` when leaving. One such part may open inside another: the screen is given back when the last of
 * them has left.
 */
export function bleed(on: boolean): void {
  const had = holding > 0;
  holding = Math.max(0, holding + (on ? 1 : -1));
  if (holding > 0 !== had) void ask({ do: 'bleed', on });
}

/** Whether the app's own tab bar shows under this page. */
export function tabs(on: boolean): void {
  void ask({ do: 'tabs', on });
}

/** How often a page in play says so again. The app believes the last time for three of these (`InPlay.trust` in Rules/InPlay.swift). */
export const PLAY_BEAT_MS = 2_000;
let beat: ReturnType<typeof setInterval> | undefined;

/**
 * A round is in play on this page, or no longer: the app takes every way out it draws itself off the glass
 * (docs/IOS.md §1a). It is said again every two seconds for as long as it is true, because the app stops
 * believing a page that has gone quiet: a page that hangs cannot hold a player. Only in-play-guard.ts calls this.
 */
export function inPlay(on: boolean): void {
  clearInterval(beat);
  beat = undefined;
  if (!inShell()) return;
  void ask({ do: 'play', on });
  if (on) beat = setInterval(() => void ask({ do: 'play', on: true }), PLAY_BEAT_MS);
}

/**
 * Back from sign-in to the app's own screen it was opened over. True once the app has done it; false when
 * there is no such screen, and outside the app.
 */
export const backInApp = async (): Promise<boolean> => (await ask({ do: 'back' })) === true;

const allowed = (answer: unknown): Allowed | null => (answer === 'on' || answer === 'off' || answer === 'ask' ? answer : null);

/** Whether iOS lets Afterclass notify on this phone; null outside the app. */
export const notifyState = async (): Promise<Allowed | null> => allowed(await ask({ do: 'notify.state' }));

/**
 * One light tap for every key pressed on `doc`. It listens on the way down to the key: a key that puts
 * itself out of use in its own handler (Place, Buying…) would already be disabled on the way back up.
 */
export function answerPresses(doc: Pick<Document, 'addEventListener' | 'removeEventListener'>, sound: () => boolean): () => void {
  const press = (event: Event): void => {
    const at = event.target as Element | null;
    if (typeof at?.closest === 'function' && pressAnswers(at, sound())) feel('tap');
  };
  doc.addEventListener('click', press, true);
  return () => doc.removeEventListener('click', press, true);
}

/** iOS's own question, once. Call it from a tap only. */
export const notifyAsk = async (): Promise<Allowed | null> => allowed(await ask({ do: 'notify.ask' }));

const read = (key: string): string | null => {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
};
const write = (key: string, value: string | null): void => {
  try {
    if (value === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, value);
  } catch {
    // storage refused: the reminder is simply not remembered
  }
};

/**
 * The app draws the daily game itself, so its own copy of the switch is the one that counts: this page
 * takes it over. An app that has never been told is told what this page knows.
 */
export async function syncRemind(): Promise<void> {
  if (!bridge()) return;
  const kept = (await ask({ do: 'remind.state' })) as { readonly on?: unknown; readonly at?: unknown } | null;
  if (typeof kept?.on === 'boolean') {
    write(REMIND_KEY, kept.on ? '1' : null);
    write(REMIND_AT_KEY, typeof kept.at === 'number' ? new Date(kept.at).toISOString() : null);
  } else if (remindOn()) await ask({ do: 'remind.keep', on: true });
}

/** The player has the reminder on, on this phone. */
export const remindOn = (): boolean => read(REMIND_KEY) === '1';

/**
 * When a reminder for a game finished at `finishedAt` is due: the same rule as the push (the time of
 * day they played, the next day, never in the quiet hours), on this phone's own clock, and never
 * before the next game opens at `opensAt` (a game finished just after midnight is due late the same
 * day by the push's rule, and the server waits for the day to settle; here nothing else would). A
 * reminder already held for after that opening stands, so opening the result again does not push it back.
 */
export function remindTime(finishedAt: Date, opensAt: Date, held: string | null, timeZone: string): Date {
  const kept = held ? new Date(held).getTime() : Number.NaN;
  if (kept > finishedAt.getTime() && kept >= opensAt.getTime()) return new Date(kept);
  const due = push.sendAt(finishedAt, timeZone).getTime();
  if (due >= opensAt.getTime()) return new Date(due);
  // A phone far from campus may meet the opening in its own quiet hours: then the first time after them.
  let at = opensAt.getTime();
  while (push.quiet(new Date(at), timeZone)) at += 60_000;
  return new Date(at);
}

/** Hold the one reminder for a game finished now, the next one opening at `opensAt`. False when the phone did not take it. */
export async function remindAfter(finishedAt: Date, opensAt: Date): Promise<boolean> {
  const at = remindTime(finishedAt, opensAt, read(REMIND_AT_KEY), Intl.DateTimeFormat().resolvedOptions().timeZone);
  const held = (await ask({ do: 'remind', at: at.getTime(), ...REMINDER })) === true;
  write(REMIND_AT_KEY, held ? at.toISOString() : null);
  return held;
}

/** On: iOS asks if it never has, then the reminder is held for the game just finished, if there is one. */
export async function turnRemindOn(finished: { readonly at: Date; readonly nextOpens: Date } | null): Promise<Allowed | null> {
  const state = await notifyAsk();
  if (state !== 'on') return state;
  write(REMIND_KEY, '1');
  await ask({ do: 'remind.keep', on: true });
  if (finished) await remindAfter(finished.at, finished.nextOpens);
  return state;
}

/** Off: nothing is held and nothing will be. */
export async function turnRemindOff(): Promise<void> {
  write(REMIND_KEY, null);
  write(REMIND_AT_KEY, null);
  await ask({ do: 'remind.keep', on: false });
  await ask({ do: 'remind', at: null });
}

/** Said by the app on `window`: this page's tab is up again, so what it shows may have changed elsewhere. */
export const WAKE = 'afterclass:wake';
/** Said by the app on `window`: a second tap on the tab that is up, so go back to the top. */
export const TOP = 'afterclass:top';

/** Said by the app on `window` to the page its feed's card holds: show this round (`{ id, game, moment }`), or none. */
export const ROUND_SHOW = 'afterclass:round';
/** What a round in the app's card says back (docs/IOS.md §1n): that it is drawn, that it is being played, and what came of it. */
export interface RoundWord {
  /** The app's own name for the card, as it gave it. */
  readonly id: string;
  readonly phase: 'rest' | 'dealing' | 'live' | 'over';
  readonly drawn: boolean;
  readonly line?: string;
  readonly sub?: string | null;
  readonly mood?: 'right' | 'level' | 'wrong';
  /** All there is to say of it has been said: the reel may move on. */
  readonly settled?: boolean;
}
export function roundSays(word: RoundWord): void {
  void ask({ do: 'round', ...word });
}

/** What a buzz in the middle of a night says. It is the same on every phone, and gives nothing away to whoever reads it over a shoulder. */
export const BUZZ_SAYS: Pick<push.PushMessage, 'title' | 'body'> = { title: 'Afterclass', body: 'Something new in the room.' };

/**
 * Hold a buzz on this phone for each of these moments (ms since 1970), replacing any held before; none
 * clears them. It is how a game that goes on with phones in pockets reaches a locked one (docs/SNITCH.md §4).
 * False outside the app, and in an app too old to know how.
 */
export const holdBuzzes = async (at: readonly number[]): Promise<boolean> => (await ask({ do: 'buzzes', at: [...at], ...BUZZ_SAYS, path: typeof window === 'undefined' ? '/party' : window.location.pathname })) === true;
