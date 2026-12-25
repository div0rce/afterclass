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

/**
 * A page that fills the screen and pads itself with `env(safe-area-inset-*)` asks for the whole
 * screen, island and home bar included. It lasts until the page is left; say `false` when leaving.
 */
export function bleed(on: boolean): void {
  void ask({ do: 'bleed', on });
}

const allowed = (answer: unknown): Allowed | null => (answer === 'on' || answer === 'off' || answer === 'ask' ? answer : null);

/** Whether iOS lets Afterclass notify on this phone; null outside the app. */
export const notifyState = async (): Promise<Allowed | null> => allowed(await ask({ do: 'notify.state' }));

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

/** The player has the reminder on, on this phone. */
export const remindOn = (): boolean => read(REMIND_KEY) === '1';

/**
 * When a reminder for a game finished at `finishedAt` is due: the same rule as the push (the time of
 * day they played, the next day, never in the quiet hours), on this phone's own clock. A reminder
 * already held for a later time stands, so opening the result again does not push it back.
 */
export function remindTime(finishedAt: Date, held: string | null, timeZone: string): Date {
  const kept = held ? new Date(held) : null;
  if (kept && Number.isFinite(kept.getTime()) && kept.getTime() > finishedAt.getTime()) return kept;
  return push.sendAt(finishedAt, timeZone);
}

/** Hold the one reminder for a game finished now. False when the phone did not take it. */
export async function remindAfter(finishedAt: Date): Promise<boolean> {
  const at = remindTime(finishedAt, read(REMIND_AT_KEY), Intl.DateTimeFormat().resolvedOptions().timeZone);
  const held = (await ask({ do: 'remind', at: at.getTime(), ...REMINDER })) === true;
  write(REMIND_AT_KEY, held ? at.toISOString() : null);
  return held;
}

/** On: iOS asks if it never has, then the reminder is held. */
export async function turnRemindOn(finishedAt: Date | null): Promise<Allowed | null> {
  const state = await notifyAsk();
  if (state !== 'on') return state;
  write(REMIND_KEY, '1');
  if (finishedAt) await remindAfter(finishedAt);
  return state;
}

/** Off: nothing is held and nothing will be. */
export async function turnRemindOff(): Promise<void> {
  write(REMIND_KEY, null);
  write(REMIND_AT_KEY, null);
  await ask({ do: 'remind', at: null });
}
