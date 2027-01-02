'use client';

// apps/web — the frame of first run (docs/FRONTEND.md §9b): the scene above, one thing to do below, and
// how far along you are across the top. Signing in, a new account's first steps and the last screen are all
// drawn in it, so going from one to the next only slides what is below: on is from the right, back from the
// left. The scene stays, and slides along only when you get to the next place.
import './start.css';
import { createContext, useContext, useEffect, useRef, useState, type CSSProperties, type ReactElement, type ReactNode } from 'react';
import { useStepBack } from './first-back';
import { useFrame } from './first-frame';
import { Scene, type SceneProps } from './first-scene';
import { Sprite } from './pixels';
import { bleed } from './native';
import { roomStyle } from './ui';

/** Every screen of first run, left to right. Which way a change slides comes from here. */
export const SCREENS = ['wait', 'welcome', 'email', 'code', 'link', 'line', 'name', 'class', 'look', 'phone', 'room', 'in'] as const;
export type Screen = (typeof SCREENS)[number];

/** One screen: what to do, and where it happens. */
export interface View {
  readonly screen: Screen;
  readonly title: ReactNode;
  readonly body: ReactNode;
  /** One step back from here, for a screen that has something behind it. There is no other way back in first run. */
  readonly back?: (() => void) | undefined;
  /** What a tap on the scene does: the same as the way on, for whoever goes for the seat itself. */
  readonly onScene?: () => void;
  readonly scene: SceneProps;
  /** The scene fills the window, and the way on lies over it: the opening. */
  readonly full?: boolean;
  /** The name on the sticker by the seat. */
  readonly tag?: string | undefined;
  /** How far along: the segment this screen is on, and how many there are. */
  readonly along?: { readonly at: number; readonly of: number } | undefined;
  /** A screen of its own over the whole frame (the character maker). The scene waits behind it. */
  readonly over?: ReactNode;
}

/** How long an old screen takes to leave: the length of st-out in start.css. */
const LEAVES_MS = 170;

const Back = createContext<(() => void) | undefined>(undefined);
/** One step back from the screen this is on, or undefined where there is nothing behind it. */
export const useBack = (): (() => void) | undefined => useContext(Back);

/** The row at the thumb: the one way back at the left, where there is one, and the way on beside it. */
export function Keys({ children }: { readonly children?: ReactNode }): ReactElement {
  const back = useBack();
  return (
    <div className="st-keys">
      {back ? (
        <button type="button" className="st-back" aria-label="Back" onClick={back}>
          <Sprite name="undo" size={22} />
        </button>
      ) : null}
      {children}
    </div>
  );
}

interface Slide {
  readonly screen: Screen;
  readonly node: ReactNode;
}

export function First({ view }: { readonly view: View }): ReactElement {
  const { screen, title, body, back, onScene, scene: where, full, tag, along, over } = view;
  const frame = useRef<HTMLDivElement>(null);
  const scene = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLElement>(null);
  useFrame(frame, scene, panel);
  // In the iPhone app the scene goes up behind the island (start.css pads for it and the home bar).
  useEffect(() => {
    bleed(true);
    return () => bleed(false);
  }, []);
  const [from, setFrom] = useState<'right' | 'left' | null>(null);
  const press = useStepBack(screen, from === 'right', back);
  const node = (
    <Back value={back ? press : undefined}>
      {title ? (
        <h1 className="st-title" tabIndex={-1}>
          {title}
        </h1>
      ) : null}
      {body}
    </Back>
  );

  // The screen that was here a moment ago stays, untouchable, while it slides away.
  const [here, setHere] = useState<Slide>({ screen, node });
  const [gone, setGone] = useState<(Slide & { readonly on: boolean }) | null>(null);
  const [drawn, setDrawn] = useState(view);
  if (drawn !== view) {
    setDrawn(view);
    if (here.screen !== screen) {
      const on = SCREENS.indexOf(screen) > SCREENS.indexOf(here.screen);
      // Out of waiting there is nothing to slide away from.
      const waited = here.screen === 'wait';
      setGone(waited ? null : { ...here, on });
      setFrom(waited ? null : on ? 'right' : 'left');
    }
    setHere({ screen, node });
  }
  useEffect(() => {
    if (!gone) return undefined;
    const timer = setTimeout(() => setGone(null), LEAVES_MS);
    return () => clearTimeout(timer);
  }, [gone]);

  // A new screen starts at its field where there is a keyboard, and at its heading for everyone else, so
  // a phone's keyboard does not come up over a screen nobody has seen yet. The code is the exception: it
  // is all there is to do, and the phone offers it over the keyboard.
  const shown = useRef(screen);
  useEffect(() => {
    if (shown.current === screen) return;
    shown.current = screen;
    const el = panel.current?.querySelector('.st-slide:not([inert])');
    const field = el?.querySelector<HTMLElement>('[data-first]');
    const typing = screen === 'code' || window.matchMedia('(hover: hover) and (pointer: fine)').matches;
    (typing && field ? field : el?.querySelector<HTMLElement>('.st-title'))?.focus({ preventScroll: true });
  }, [screen]);

  return (
    <div ref={frame} className="st" style={roomStyle('account')} data-screen={screen} {...(full ? { 'data-full': '' } : {})}>
      <title>{screen === 'email' || screen === 'code' || screen === 'link' ? 'Sign in · Afterclass' : 'Start · Afterclass'}</title>
      <div ref={scene} className="st-scene" onClick={onScene}>
        <Scene {...where} />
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
    <div className="st-bones" role="status" aria-label="Loading">
      <i />
      <i />
      <i />
    </div>
  );
}
