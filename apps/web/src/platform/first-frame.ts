// apps/web — how the frame of first run (first.tsx, docs/FRONTEND.md §9b) sits in what can be seen of the
// window. An on-screen keyboard changes that size while somebody is typing, and on an iPhone it changes nothing
// else: the window stays as tall as it was and only `visualViewport` shrinks. So the frame ends where the
// keyboard starts, everything above it slides there once, and the field, its key and the face in the seat are
// all still in view.
import { useEffect, type RefObject } from 'react';

/** Less than this and it is a browser's own bar coming or going. */
const KEYBOARD_PX = 120;
/** A strip that has stood this long under that is not a keyboard on its way: the page ends above it as well. */
const STANDS_MS = 200;
/** How far down a finger goes before it means "put the keyboard away". */
const AWAY_PX = 36;
const SLIDES_MS = 260;

const still = (): boolean => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const touched = (): boolean => window.matchMedia('(pointer: coarse)').matches;
/** The field being typed in, if there is one. */
const typing = (): HTMLElement | null => {
  const el = document.activeElement;
  return el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement ? el : null;
};

/** The part of the window that can be seen, as sizes on the frame, and whether a keyboard is up (`data-keyboard`). */
function fitted(frame: HTMLElement, seen: VisualViewport): (stands?: boolean) => void {
  let wide = 0;
  let tallest = 0;
  let later: ReturnType<typeof setTimeout> | undefined;
  const fit = (stands = false): void => {
    clearTimeout(later);
    // Pinched in to read something: leave the page alone.
    if (seen.scale > 1.01) return;
    // Turned on its side, the window has another height of its own.
    if (window.innerWidth !== wide) [wide, tallest] = [window.innerWidth, 0];
    tallest = Math.max(tallest, window.innerHeight);
    const keyboard = touched() && tallest - seen.height > KEYBOARD_PX;
    const was = frame.hasAttribute('data-keyboard');
    // The panel is shorter with a keyboard up. Following the first of it before that would send the screen up, down
    // and up again, so it waits for enough of it to know.
    const coming = !keyboard && !stands && touched() && window.innerHeight - seen.height > 1;
    if (coming) later = setTimeout(() => fit(true), STANDS_MS);
    frame.style.setProperty('--st-h', `${Math.round(coming ? window.innerHeight : seen.height)}px`);
    frame.style.setProperty('--st-y', `${Math.round(seen.offsetTop)}px`);
    frame.toggleAttribute('data-keyboard', keyboard);
    // Safari can leave the window where it had moved it for the keyboard.
    if (was && !keyboard && window.scrollY > 0) window.scrollTo(0, 0);
  };
  return fit;
}

/**
 * Whatever moves the line between the scene and the panel (a keyboard, a taller screen, a line of bad news),
 * both slide from where they were to where they belong, once. A slide still on its way is taken up from where
 * it has got to, so a keyboard that reports every step of its way up does not make them jump.
 */
function sliding(scene: HTMLElement, panel: HTMLElement): ResizeObserver {
  let line = panel.offsetTop;
  let wide = window.innerWidth;
  let running: Animation[] = [];
  return new ResizeObserver(() => {
    const left = new DOMMatrixReadOnly(getComputedStyle(panel).transform).m42;
    const from = line + left - panel.offsetTop;
    line = panel.offsetTop;
    // A window of another width is laid out anew, with the panel under the scene or beside it: nothing slid.
    const turned = window.innerWidth !== wide;
    wide = window.innerWidth;
    if (!turned && (Math.abs(from) < 1 || still())) return;
    running.forEach((a) => a.cancel());
    if (turned) return;
    running = [scene, panel].map((el) => el.animate([{ transform: `translateY(${from}px)` }, { transform: 'none' }], { duration: SLIDES_MS, easing: 'cubic-bezier(0.3, 0.9, 0.3, 1)' }));
  });
}

/** Keeps the frame in what can be seen, for as long as it is on the page. */
export function useFrame(frameRef: RefObject<HTMLElement | null>, sceneRef: RefObject<HTMLElement | null>, panelRef: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const [frame, scene, panel] = [frameRef.current, sceneRef.current, panelRef.current];
    if (!frame || !scene || !panel) return undefined;
    const gone = new AbortController();
    const { signal } = gone;

    const seen = window.visualViewport;
    if (seen) {
      const fit = fitted(frame, seen);
      fit();
      seen.addEventListener('resize', () => fit(), { signal });
      seen.addEventListener('scroll', () => fit(), { signal });
    }
    const slides = sliding(scene, panel);
    slides.observe(scene);

    // An iPhone moves the whole window to show a field it thinks the keyboard will cover, and moves it back once
    // the page has made room: the screen jumps twice. While it looks for the field the field is at the very top,
    // so there is nothing to move for; it is back in its place before anything is drawn.
    if (CSS.supports('-webkit-touch-callout', 'none')) {
      frame.addEventListener(
        'focusin',
        () => {
          const field = typing();
          if (!field) return;
          field.style.transform = 'translateY(-2000px)';
          requestAnimationFrame(() => (field.style.transform = ''));
        },
        { signal },
      );
    }

    // A finger drawn down puts the keyboard away, and so does a tap on the scene.
    let from: number | null = null;
    frame.addEventListener('touchstart', (e) => (from = e.touches.length === 1 && typing() ? e.touches[0]!.clientY : null), { passive: true, signal });
    frame.addEventListener(
      'touchmove',
      (e) => {
        if (from === null || panel.scrollTop > 0 || e.touches[0]!.clientY - from < AWAY_PX) return;
        from = null;
        typing()?.blur();
      },
      { passive: true, signal },
    );
    scene.addEventListener('click', () => typing()?.blur(), { signal });

    return () => {
      gone.abort();
      slides.disconnect();
    };
  }, [frameRef, sceneRef, panelRef]);
}
