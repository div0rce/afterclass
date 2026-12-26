'use client';

// apps/web — the frame of first run (docs/FRONTEND.md §9b): the lounge above, one thing to do below, and
// how far along you are across the top. Signing in, a new account's first steps and the last screen are all
// drawn in it, so going from one to the next only slides what is below: on is from the right, back from the
// left. The lounge is never built again on the way.
import './start.css';
import Link from 'next/link';
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactElement, type ReactNode } from 'react';
import { Sprite } from './pixels';
import { Lounge, type LoungeProps } from './lounge';
import { bleed } from './native';
import { roomStyle } from './ui';

/** Every screen of first run, left to right. Which way a change slides comes from here. */
export const SCREENS = ['wait', 'pixel', 'email', 'code', 'link', 'name', 'class', 'look', 'phone', 'daily', 'room', 'in'] as const;
export type Screen = (typeof SCREENS)[number];

/** One screen: what to do, and what the lounge does meanwhile. */
export interface View {
  readonly screen: Screen;
  readonly title: string;
  readonly body: ReactNode;
  readonly lounge: LoungeProps;
  /** The name on the sticker by the seat. */
  readonly tag?: string | undefined;
  /** How far along: the segment this screen is on, and how many there are. */
  readonly along?: { readonly at: number; readonly of: number } | undefined;
  /** A screen of its own over the whole frame (the character maker). The lounge waits behind it. */
  readonly over?: ReactNode;
}

/** How long an old screen takes to leave: the length of st-out in start.css. */
const LEAVES_MS = 170;
const SLIDES_MS = 280;

const still = (): boolean => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** The row at the thumb: back at the left, the way on beside it. */
export function Keys({ back, children }: { readonly back?: (() => void) | string | undefined; readonly children?: ReactNode }): ReactElement {
  const mark = <Sprite name="undo" size={22} />;
  return (
    <div className="st-keys">
      {typeof back === 'string' ? (
        <Link className="st-back" href={back} aria-label="Back">
          {mark}
        </Link>
      ) : back ? (
        <button type="button" className="st-back" aria-label="Back" onClick={back}>
          {mark}
        </button>
      ) : null}
      {children}
    </div>
  );
}

/**
 * The part of the window that can be seen, as CSS sizes on the frame: with an on-screen keyboard up, the
 * frame ends where the keyboard starts, so the field and its key are always in view.
 */
function useSeen(): React.RefObject<HTMLDivElement | null> {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const seen = window.visualViewport;
    const el = ref.current;
    if (!seen || !el) return undefined;
    const fit = (): void => {
      // Pinched in to read something: leave the page alone.
      if (seen.scale > 1.01) return;
      el.style.setProperty('--st-h', `${Math.round(seen.height)}px`);
      el.style.setProperty('--st-y', `${Math.round(seen.offsetTop)}px`);
    };
    fit();
    seen.addEventListener('resize', fit);
    seen.addEventListener('scroll', fit);
    return () => {
      seen.removeEventListener('resize', fit);
      seen.removeEventListener('scroll', fit);
    };
  }, []);
  return ref;
}

interface Slide {
  readonly screen: Screen;
  readonly node: ReactNode;
}

export function First({ view }: { readonly view: View }): ReactElement {
  const frame = useSeen();
  const { screen, title, body, lounge, tag, along, over } = view;
  // In the iPhone app the lounge goes up behind the island (start.css pads for it and the home bar).
  useEffect(() => {
    bleed(true);
    return () => bleed(false);
  }, []);
  const node = (
    <>
      {title ? (
        <h1 className="st-title" tabIndex={-1}>
          {title}
        </h1>
      ) : null}
      {body}
    </>
  );

  // The screen that was here a moment ago stays, untouchable, while it slides away.
  const [here, setHere] = useState<Slide>({ screen, node });
  const [gone, setGone] = useState<(Slide & { readonly on: boolean }) | null>(null);
  const [from, setFrom] = useState<'right' | 'left' | null>(null);
  const [drawn, setDrawn] = useState(view);
  if (drawn !== view) {
    setDrawn(view);
    if (here.screen !== screen) {
      const on = SCREENS.indexOf(screen) > SCREENS.indexOf(here.screen);
      // Out of waiting there is nothing to slide away from.
      setGone(here.screen === 'wait' ? null : { ...here, on });
      setFrom(here.screen === 'wait' ? null : on ? 'right' : 'left');
    }
    setHere({ screen, node });
  }
  useEffect(() => {
    if (!gone) return undefined;
    const timer = setTimeout(() => setGone(null), LEAVES_MS);
    return () => clearTimeout(timer);
  }, [gone]);

  // The panel grows or shrinks to the next screen instead of jumping, and the lounge rides on it.
  const panel = useRef<HTMLElement>(null);
  const tall = useRef(0);
  const shown = useRef(screen);
  useLayoutEffect(() => {
    const el = panel.current;
    if (!el) return;
    const now = el.offsetHeight;
    if (shown.current !== screen && tall.current && Math.abs(now - tall.current) > 1 && typeof el.animate === 'function' && !still()) {
      el.animate([{ height: `${tall.current}px` }, { height: `${now}px` }], { duration: SLIDES_MS, easing: 'cubic-bezier(0.3, 0.9, 0.3, 1)' });
    }
    tall.current = now;
  });

  // A new screen starts at its field where there is a keyboard, and at its heading for everyone else, so
  // a phone's keyboard does not come up over a screen nobody has seen yet. The code is the exception: it
  // is all there is to do, and the phone offers it over the keyboard.
  useEffect(() => {
    if (shown.current === screen) return;
    shown.current = screen;
    const el = panel.current?.querySelector('.st-slide:not([inert])');
    const field = el?.querySelector<HTMLElement>('[data-first]');
    const typing = screen === 'code' || window.matchMedia('(hover: hover) and (pointer: fine)').matches;
    (typing && field ? field : el?.querySelector<HTMLElement>('.st-title'))?.focus({ preventScroll: true });
  }, [screen]);

  return (
    <div ref={frame} className="st" style={roomStyle('account')} data-screen={screen}>
      <title>{screen === 'email' || screen === 'code' || screen === 'link' ? 'Sign in · Afterclass' : 'Start · Afterclass'}</title>
      <div className="st-scene">
        <Lounge {...lounge} />
        {tag ? (
          <span className="st-tag" style={{ '--st-long': Math.max(tag.length, 12) } as CSSProperties} aria-hidden="true">
            @{tag}
          </span>
        ) : null}
      </div>
      {along ? (
        <>
          <ol className="st-along" aria-hidden="true">
            {Array.from({ length: along.of }, (_, i) => (
              <li key={i} className={i < along.at ? 'is-done' : i === along.at ? 'is-here' : undefined} />
            ))}
          </ol>
          <p className="ac-sr">{`Step ${along.at + 1} of ${along.of}`}</p>
        </>
      ) : null}
      <section ref={panel} className="st-panel" aria-label="Get started" inert={Boolean(over)}>
        {gone && gone.screen !== screen ? (
          <div key={gone.screen} className="st-slide st-slide--gone" data-to={gone.on ? 'left' : 'right'} inert aria-hidden="true">
            {gone.node}
          </div>
        ) : null}
        <div key={screen} className="st-slide" data-from={from ?? undefined}>
          {node}
        </div>
      </section>
      {over}
    </div>
  );
}

/** The panel before anybody knows who is here: the shapes of a heading, a field and a key. */
export function Bones(): ReactElement {
  return (
    <div className="st-bones" role="status">
      <span className="ac-sr">Loading…</span>
      <i />
      <i />
      <i />
    </div>
  );
}
