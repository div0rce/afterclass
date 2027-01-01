'use client';

// apps/web — Space Bus in a party room (docs/SPACEBUS.md): this phone is one window of a sky that goes on
// over every phone beside it. The page runs the same sky as the server between two pictures (@quad/core
// `space.advance`), so buses move smoothly and your own turns at once; each picture the server sends is the
// truth and replaces the guess.
import './spacebus.css';
import { useEffect, useRef, useState, type CSSProperties, type PointerEvent, type ReactElement } from 'react';
import { party, tenant } from '@quad/core';
import { getTenantBySlug } from '@quad/config';
import { Name } from './party-name';
import { feel } from './feed-juice';
import { left, useServerClock } from './passback-clock';
import { usePlayer } from './player';
import { paintSky, short, TEAM_INK } from './spacebus-scene';

type View = party.space.SpacebusView;
type Sky = party.space.Sky;
type Room = party.RoomView;
type Move = (move: party.space.SpacebusMove) => Promise<string>;
const space = party.space;

/** The fastest a page tells the server about a turn: the room takes ten moves a second. */
export const SEND_MS = 150;
/** A thumb this far from where it landed steers; further than `REACH` and the middle follows it. */
export const DEAD = 10;
export const REACH = 56;

const KEYS: Readonly<Record<string, readonly [number, number]>> = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0], w: [0, -1], s: [0, 1], a: [-1, 0], d: [1, 0] };
/** The way the held keys point, or null when they cancel out. */
export function keysTo(held: ReadonlySet<string>): number | null {
  let [x, y] = [0, 0];
  for (const k of held) {
    const [dx, dy] = KEYS[k] ?? [0, 0];
    x += dx;
    y += dy;
  }
  return x || y ? space.headingOf(Math.sign(x), Math.sign(y)) : null;
}

/** Which phone a bus is over, said from your own: the edge nearest it, or null when it is on yours. */
export function whereIs(sky: Sky, you: number): party.Way | null {
  const bus = sky.buses[you];
  if (!bus) return null;
  const at = space.windowAt(sky.windows, bus);
  if (at === you || at === null) return null;
  const mine = space.corner(sky.windows, you);
  const dx = (bus.x - mine.x) / space.WIDE - 0.5;
  const dy = (bus.y - mine.y) / space.TALL - 0.5;
  return Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'down' : 'up';
}

/** The signs on the buses: the campus's own routes, in turn. Another campus without any gets numbers. */
export function signsFor(slug: string | undefined, count: number): readonly string[] {
  const transit = slug ? getTenantBySlug(slug)?.transit : undefined;
  const routes = transit ? [...new Set([transit.weekday, ...transit.homes.map((h: tenant.TransitHome) => h.weekday)])] : [];
  return Array.from({ length: count }, (_, i) => routes[i % Math.max(1, routes.length)] ?? String(i + 1));
}

/**
 * Turns go to the server one at a time and no faster than `SEND_MS`. Only the newest waits in line, so a
 * slow connection never plays back old turns, and letting go always gets there.
 */
export function turnLine(): { say: (h: number | null, move: Move) => void; close: () => void } {
  let busy = false;
  let want: number | null = null;
  let sent: number | null = null;
  let at = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const flush = (move: Move): void => {
    if (busy || timer || want === sent) return;
    const wait = at + SEND_MS - Date.now();
    if (wait > 0) {
      timer = setTimeout(() => {
        timer = null;
        flush(move);
      }, wait);
      return;
    }
    busy = true;
    sent = want;
    at = Date.now();
    void move(want === null ? { t: 'stop' } : { t: 'steer', h: want }).finally(() => {
      busy = false;
      flush(move);
    });
  };
  return {
    say: (h, move) => {
      want = h;
      flush(move);
    },
    close: () => {
      if (timer) clearTimeout(timer);
    },
  };
}

const calm = (): boolean => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** What the page shows around the sky, read off it a few times a second. */
interface Read {
  readonly points: readonly [number, number];
  readonly left: string;
  readonly phase: Sky['phase'];
  readonly where: party.Way | null;
  readonly on: number | null;
  readonly back: number;
  readonly hits: number;
}

export function SpacebusScreen({ room, move: send }: { readonly room: Room; readonly move: (move: unknown) => Promise<string> }): ReactElement {
  const view = room.game?.view as View;
  const move: Move = send;
  const { player } = usePlayer();
  const clock = useServerClock(room.now);
  const canvas = useRef<HTMLCanvasElement>(null);
  const live = useRef<Sky>(view.sky);
  const want = useRef<number | null>(null);
  const [flown, setFlown] = useState(false);
  const [stick, setStick] = useState<{ readonly x: number; readonly y: number; readonly dx: number; readonly dy: number } | null>(null);
  const { you } = view;
  // Someone watching looks through the first phone's window.
  const pane = you ?? 0;
  const read = (s: Sky, now: number): Read => {
    const me = you === null ? undefined : s.buses[you];
    return { points: s.points, left: left(s.ends - now), phase: s.phase, where: you === null ? null : whereIs(s, you), on: me ? space.windowAt(s.windows, me) : null, back: me?.out ? Math.ceil((me.out - now) / 1000) : 0, hits: me?.hits ?? 0 };
  };
  const [seen, setSeen] = useState<Read>(() => read(view.sky, room.now));

  // The server's picture replaces the guess; the page's own wheel stays where the thumb has it.
  const steered = useRef(false);
  useEffect(() => {
    live.current = view.sky;
  }, [view.sky]);

  const names = view.pilots;
  const signs = signsFor(player?.university.slug, view.pilots.length);
  const drawing = useRef({ names, signs, you, pane });
  useEffect(() => {
    drawing.current = { names, signs, you, pane };
  });

  useEffect(() => {
    const el = canvas.current;
    const ctx = el?.getContext('2d');
    if (!el || !ctx) return undefined;
    const still = calm();
    const shown = new Map<number, { x: number; y: number }>();
    let heard = live.current;
    let frame = 0;
    let told = 0;
    const draw = (): void => {
      frame = requestAnimationFrame(draw);
      const now = clock();
      const { you: me } = drawing.current;
      let s = live.current;
      if (me !== null && steered.current) s = space.steer(s, me, want.current === null ? { t: 'stop' } : { t: 'steer', h: want.current }) ?? s;
      s = space.advance(s, now);
      live.current = s;
      if (me !== null) {
        const [was, is] = [heard.buses[me], s.buses[me]];
        if (was && is && is.hits > was.hits) feel('tap');
        if (is?.out && !was?.out) feel('wrong');
        if ((is?.knockouts ?? 0) > (was?.knockouts ?? 0)) feel('right');
      }
      heard = s;
      const scale = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.round(el.clientWidth * scale);
      const h = Math.round(el.clientHeight * scale);
      if (el.width !== w || el.height !== h) {
        el.width = w;
        el.height = h;
      }
      // A picture that moves a bus a little is eased into; one that moves it far is a new place.
      const part = Math.min(1, Math.max(0, (now - s.at) / space.STEP_MS));
      const places = s.buses.map((b, i) => {
        const p = shown.get(i);
        const at = p && Math.hypot(b.x - p.x, b.y - p.y) < 320 ? { x: p.x + (b.x - p.x) * 0.3, y: p.y + (b.y - p.y) * 0.3 } : { x: b.x, y: b.y };
        shown.set(i, at);
        return at;
      });
      paintSky(ctx, { sky: s, places, part, now, still, width: w, height: h, ...drawing.current });
      if (now - told > 120) {
        told = now;
        setSeen(read(s, now));
      }
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
    // `read` only closes over who is flying, which does not change during a game.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clock]);

  const [turns] = useState(turnLine);
  useEffect(() => () => turns.close(), [turns]);
  const go = (h: number | null): void => {
    if (you === null || want.current === h) return;
    want.current = h;
    steered.current = true;
    if (h !== null && !flown) setFlown(true);
    turns.say(h, move);
  };

  const thumb = useRef<{ x: number; y: number } | null>(null);
  const aim = (e: PointerEvent<HTMLDivElement>): void => {
    const o = thumb.current;
    if (!o) return;
    const box = e.currentTarget.getBoundingClientRect();
    const [x, y] = [e.clientX - box.left, e.clientY - box.top];
    const far = Math.hypot(x - o.x, y - o.y);
    if (far > REACH) {
      o.x = x - ((x - o.x) * REACH) / far;
      o.y = y - ((y - o.y) * REACH) / far;
    }
    setStick({ x: o.x, y: o.y, dx: x - o.x, dy: y - o.y });
    if (far > DEAD) go(space.headingOf(x - o.x, y - o.y));
  };
  const letGo = (): void => {
    thumb.current = null;
    setStick(null);
    go(null);
  };
  const drop = useRef(letGo);
  useEffect(() => {
    drop.current = letGo;
  });
  const held = useRef(new Set<string>());
  const key = useRef<(k: string, down: boolean) => boolean>(() => false);
  useEffect(() => {
    key.current = (name, down) => {
      const k = name.length === 1 ? name.toLowerCase() : name;
      if (!KEYS[k]) return false;
      if (down) held.current.add(k);
      else held.current.delete(k);
      go(keysTo(held.current));
      return true;
    };
  });
  // The keys work wherever the focus is, except in the room's own menu.
  useEffect(() => {
    const on = (e: KeyboardEvent): void => {
      const down = e.type === 'keydown';
      if (down && (e.ctrlKey || e.metaKey || e.altKey || document.querySelector('dialog[open]'))) return;
      if (key.current(e.key, down)) e.preventDefault();
    };
    const away = (): void => {
      held.current.clear();
      drop.current();
    };
    window.addEventListener('keydown', on);
    window.addEventListener('keyup', on);
    window.addEventListener('blur', away);
    return () => {
      window.removeEventListener('keydown', on);
      window.removeEventListener('keyup', on);
      window.removeEventListener('blur', away);
    };
  }, []);

  const team = you === null ? null : view.sky.buses[you]?.team;
  const mates = party.WAYS.flatMap((way) => {
    const to = party.neighbors('rows', view.sky.windows, pane)[way];
    return to === undefined ? [] : [{ way, name: view.pilots[to] === null ? 'Computer' : `@${view.pilots[to] ?? ''}` }];
  });
  const over = seen.on === null ? null : view.pilots[seen.on];
  const say = you === null ? "You're in the next one." : seen.phase === 'ready' ? 'Put the phones in two rows.' : seen.back ? `Back in ${seen.back}` : seen.where ? (over ? `You're on @${short(over)}'s phone` : "You're on the next phone") : flown ? '' : 'Drag to fly. It shoots by itself.';
  return (
    <div
      className="spb"
      role="application"
      aria-label="Fly your bus: drag, or use the arrow keys"
      style={{ '--near': TEAM_INK[0], '--far': TEAM_INK[1] } as CSSProperties}
      onPointerDown={(e) => {
        if (you === null) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        const box = e.currentTarget.getBoundingClientRect();
        thumb.current = { x: e.clientX - box.left, y: e.clientY - box.top };
        setStick({ ...thumb.current, dx: 0, dy: 0 });
      }}
      onPointerMove={aim}
      onPointerUp={letGo}
      onPointerCancel={letGo}
      onContextMenu={(e) => e.preventDefault()}
    >
      <h1 className="spb-sr">Space Bus</h1>
      <div className="spb-top">
        <b className="spb-points" data-team="0" data-yours={team === 0} aria-label={`Front row ${seen.points[0]}`}>
          {seen.points[0]}
        </b>
        <span className="spb-clock" role="timer" data-look="live">
          {seen.left}
        </span>
        <b className="spb-points" data-team="1" data-yours={team === 1} aria-label={`Back row ${seen.points[1]}`}>
          {seen.points[1]}
        </b>
      </div>
      <div className="spb-window">
        <canvas ref={canvas} className="spb-sky" aria-hidden="true" />
        {mates.map((m) => (
          <span key={m.way} className="spb-edge" data-way={m.way} data-you={seen.where === m.way}>
            {m.name}
          </span>
        ))}
        {seen.phase === 'ready' ? (
          <div className="spb-ready">
            <ol className="spb-rows" style={{ '--cols': space.columns(view.sky.windows) } as CSSProperties}>
              {view.pilots.slice(0, view.sky.windows).map((p, i) => (
                <li key={p ?? i} data-team={view.sky.buses[i]?.team} data-you={i === you}>
                  <span className="spb-phone" />
                  <span className="spb-name"><Name of={i === you ? 'you' : p === null ? 'Computer' : `@${p}`} /></span>
                </li>
              ))}
            </ol>
          </div>
        ) : null}
      </div>
      <p className="spb-line" role="status">
        {say}
      </p>
      {stick ? (
        <span className="spb-stick" aria-hidden="true" style={{ left: stick.x, top: stick.y }}>
          <i style={{ translate: `${stick.dx}px ${stick.dy}px` }} />
        </span>
      ) : null}
    </div>
  );
}

/** The lobby afterwards: two scores, and who got whom. */
export function SpacebusEnding({ last }: { readonly last: NonNullable<Room['last']> }): ReactElement {
  const end = last.ending as party.space.SpacebusEnding | undefined;
  if (!end) return <></>;
  const [a, b] = end.points;
  return (
    <section className="spb-end" style={{ '--near': TEAM_INK[0], '--far': TEAM_INK[1] } as CSSProperties}>
      <h2>{a === b ? 'A tie in space' : a > b ? 'Front row wins' : 'Back row wins'}</h2>
      <div className="spb-sides">
        {([0, 1] as const).map((t) => (
          <div key={t} className="spb-side" data-team={t} data-won={end.points[t] === Math.max(a, b)}>
            <b>{end.points[t]}</b>
            <ul>
              {end.pilots
                .filter((p) => p.team === t)
                .map((p, i) => (
                  <li key={p.handle ?? `computer-${i}`}>
                    <span className="spb-name"><Name of={p.handle === null ? 'Computer' : `@${p.handle}`} /></span>
                    <span>{p.knockouts}</span>
                  </li>
                ))}
            </ul>
          </div>
        ))}
      </div>
    </section>
  );
}
