// apps/web — going back in first run (docs/FRONTEND.md §9b): one step, and never out of it. Every step on is an
// entry of its own in this tab's history, at the same address, so the browser's Back (its key, or a finger from
// the edge) does what the round key does. The round key goes through the history too: the two can not disagree.
import { useEffect, useRef, useSyncExternalStore } from 'react';

/** What an entry of ours says: how many steps deep it is, and which screen it was for. */
interface Mark {
  readonly deep: number;
  readonly screen: string;
}
const KEY = 'acFirst';
const mark = (): Mark | null => ((window.history.state as { readonly [KEY]?: Mark } | null)?.[KEY] ?? null);

/** Set while the entries are taken off again on the way out: that is not somebody going back. */
let leaving = false;

/**
 * The browser has moved to an entry `now` steps deep, from one `was` deep. Back is one step however far it
 * went, and Forward is none: nothing here is done by going forward but its own key. Answers with how deep to
 * be, and whether that is a step back.
 */
export function landed(was: number, now: number): { readonly deep: number; readonly back: boolean } {
  return now < was ? { deep: was - 1, back: true } : { deep: was, back: false };
}

/**
 * `forward` is whether this screen came after the one before it. `back` is what going back one step means here,
 * or undefined on a screen with nothing behind it. Answers with what the round key does.
 */
export function useStepBack(screen: string, forward: boolean, back: (() => void) | undefined): () => void {
  const latest = useRef(back);
  useEffect(() => {
    latest.current = back;
  });
  const deep = useRef(0);
  const shown = useRef(screen);
  useEffect(() => {
    if (shown.current === screen) return;
    shown.current = screen;
    if (!forward || !latest.current) return;
    deep.current = (mark()?.deep ?? 0) + 1;
    window.history.pushState({ ...window.history.state, [KEY]: { deep: deep.current, screen } }, '');
  }, [screen, forward]);
  useEffect(() => {
    deep.current = mark()?.deep ?? 0;
    const step = (): void => {
      if (leaving) return;
      const now = mark()?.deep ?? 0;
      const to = landed(deep.current, now);
      deep.current = to.deep;
      if (now !== to.deep) window.history.go(to.deep - now);
      if (to.back) latest.current?.();
    };
    window.addEventListener('popstate', step);
    return () => window.removeEventListener('popstate', step);
  }, []);
  return () => {
    if (deep.current > 0) window.history.back();
    else latest.current?.();
  };
}

const never = (): (() => void) => () => undefined;
/** Whether this entry was for `screen`: somebody read the Terms and came back to where they were. */
export const useWasOn = (screen: string): boolean => useSyncExternalStore(never, () => mark()?.screen === screen, () => false);

/** Out of first run, to `href`: its steps are taken off the history first, so Back from there does not lead into them. */
export async function leaveFor(href: string): Promise<void> {
  const deep = mark()?.deep ?? 0;
  if (deep > 0) {
    leaving = true;
    await new Promise<void>((done) => {
      window.addEventListener('popstate', () => done(), { once: true });
      setTimeout(done, 500);
      window.history.go(-deep);
    });
  }
  window.location.replace(href);
}
