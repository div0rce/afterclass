'use client';

// apps/web — Wrong Stop in a party room, called what the campus calls it (docs/WRONG_STOP.md). This phone is
// one or two places on a bus: the wheel, the windshield, the side window, the cord. It draws what that place can see and
// has the one thing that place can do; the rest has to come from somebody shouting.
import './wrongstop.css';
import { useEffect, useRef, type CSSProperties, type ReactElement } from 'react';
import { party } from '@quad/core';
import { getTenantBySlug } from '@quad/config';
import { feel } from './feed-juice';
import { useServerNow } from './passback-clock';
import { usePlayer } from './player';
import { Countdown, type Move, type Room } from './pregame-kit';

type View = party.stops.WrongStopView;
type Duty = party.stops.Duty;
const { STOPS, RIDERS, DOORS, STRIKES, LANES, FIRST_MS, SWAP_MS, doorsMs } = party.stops;
type Rider = (typeof RIDERS)[number];

/** What a campus calls the game: its own name for being sent the wrong way, or the plain one. */
export const nameFor = (slug: string | undefined): string => (slug ? getTenantBySlug(slug)?.words?.wrongStop : undefined) ?? 'Wrong Stop';

/** Each place, and what to do there. Two halves of one place read as one. */
export const PLACES: Readonly<Record<Duty, { readonly name: string; readonly line: string }>> = {
  wheel: { name: 'The wheel', line: 'Ask which lane is open.' },
  near: { name: 'The road', line: 'Say which lane is open.' },
  far: { name: 'The road', line: 'Say which lane is open.' },
  horn: { name: 'The horn', line: 'Honk when they say goose.' },
  cord: { name: 'The cord', line: 'Pull it just before the right stop.' },
  doors: { name: 'The doors', line: 'Say every stop. Open the right door.' },
  who: { name: 'The list', line: 'Say who gets off.' },
  where: { name: 'The list', line: 'Say where they get off.' },
};
/** The places on this phone by name, each once. */
export const placesOf = (duties: readonly Duty[]): readonly { readonly name: string; readonly line: string }[] => {
  const seen = new Map<string, { name: string; line: string }>();
  for (const d of duties) {
    const p = PLACES[d];
    const had = seen.get(p.name);
    if (!had) seen.set(p.name, { ...p });
    else if (d === 'where') had.line = 'Say who gets off, and where.';
  }
  return [...seen.values()];
};

const SAID: Readonly<Record<party.stops.Outcome, string>> = { made: 'Made it', early: 'Wrong stop', missed: 'Drove right past it', door: 'Wrong door' };

// ---- Drawings --------------------------------------------------------------------------------------------

const THINGS: Readonly<Record<Rider, ReactElement>> = {
  tuba: <path d="M58 24q20-10 22 12t-16 24-26-4V22h10v26q8 6 12-4t-2-20zM34 26h14M34 36h14" fill="#ffd635" />,
  pizza: <path d="M36 26l46 8-34 30zM46 34v0M58 38v0M50 48v0" fill="#ffb84d" />,
  plant: <path d="M46 46h28l-4 20H50zM60 46V28M60 36q-16 2-18-14 16-2 18 14M60 30q14 0 18-16-16 0-18 16" fill="#9be564" />,
  skateboard: <path d="M30 40q6 8 14 8h28q8 0 14-8M46 54v0M70 54v0" fill="none" strokeWidth="8" />,
  goldfish: <path d="M44 26h30l6 10v26H38V36zM52 48q8-10 16 0-8 10-16 0zM68 48l6-5v10z" fill="#8fd3ff" />,
  laundry: <path d="M40 40h40l-6 26H46zM44 40q2-16 12-10 8-12 14 0 10-2 8 10" fill="#f7f4ea" />,
  trophy: <path d="M46 22h28v16q-4 12-14 12T46 38zM46 26H36q0 14 11 14M74 26h10q0 14-11 14M60 50v8M50 64h20v-6H50z" fill="#ffd635" />,
  cone: <path d="M54 22h12l10 36H44zM38 58h44v8H38zM51 36h18M48 46h24" fill="#ff8f3d" />,
};
const SHIRTS = ['#5f7cff', '#ff8f6b', '#37b38a', '#c08bff', '#ff6b8f', '#4cc3d9', '#e2b04a', '#8f9bb3'];
/** Somebody on the bus, and the thing they are carrying, which is how everybody tells them apart. */
export function Passenger({ rider }: { readonly rider: number }): ReactElement {
  const thing = RIDERS[rider] as Rider;
  return (
    <svg className="rs-rider" viewBox="0 0 100 120" role="img" aria-label={`The one with the ${thing}`} stroke="#0b0d1c" strokeWidth="4" strokeLinejoin="round" strokeLinecap="round">
      <path d="M18 120V86q0-22 32-22t32 22v34z" fill={SHIRTS[rider]} />
      <circle cx="50" cy="40" r="24" fill={['#8a5a3c', '#f0c6a0', '#c98f62', '#e7b58c'][rider % 4]} />
      <path d={rider % 2 ? 'M26 38q0-28 26-26 24 0 22 24-12-12-24-10-14-2-24 12z' : 'M25 44q-4-34 27-32 28 2 23 32-4-16-12-20-14 6-26 2-8 6-12 18z'} fill={['#3b2417', '#c96f2e', '#1d2030', '#e2b04a'][(rider * 3) % 4]} />
      <path d="M42 44v0M58 44v0" strokeWidth="6" />
      <path d="M44 53q6 4 12 0" fill="none" />
      <g transform="translate(-6 54) scale(.94)">{THINGS[thing]}</g>
    </svg>
  );
}

function Goose(): ReactElement {
  return (
    <svg className="rs-goose" viewBox="0 0 120 100" aria-hidden="true" stroke="#0b0d1c" strokeWidth="5" strokeLinejoin="round" strokeLinecap="round">
      <path d="M44 84v12M62 84v12" stroke="#ff8f3d" strokeWidth="7" />
      <path d="M22 62q-6-12-16-12 6 32 38 36 42 4 46-30V34q0-8-8-8t-9 10q0 20-16 22-18-2-35 4z" fill="#f7f4ea" />
      <path d="M90 32l18 5-18 7z" fill="#ff8f3d" />
      <path d="M82 34v0" strokeWidth="7" />
    </svg>
  );
}

// ---- The places ------------------------------------------------------------------------------------------

/** How far down the windshield something is: 0 at the top when it comes in sight, 1 when the bus is on it. */
export const SIGHT_MS = 6_000;
export const nearness = (at: number, now: number): number | null => (now > at + 300 || now < at - SIGHT_MS ? null : Math.min(1, 1 - (at - now) / SIGHT_MS));

function Road({ room, hazards }: { readonly room: Room; readonly hazards: readonly party.stops.Hazard[] }): ReactElement {
  const now = useServerNow(room.now, 50);
  const ahead = hazards.map((h) => ({ ...h, near: nearness(h.at, now) })).filter((h) => h.near !== null);
  const next = hazards.find((h) => h.at > now);
  const say = !next || nearness(next.at, now) === null ? 'Clear road' : next.open === null ? 'Goose!' : (['Left lane', 'Middle lane', 'Right lane'][next.open] as string);
  return (
    <div className="rs-front">
      <div className="rs-road" role="img" aria-label={say}>
      <span className="rs-lines" />
      {ahead.map((h) => (
        <span key={h.at} className="rs-block" style={{ '--near': h.near } as CSSProperties}>
          {h.open === null ? (
            <Goose />
          ) : (
            Array.from({ length: LANES }, (_, lane) => (
              <i key={lane} data-open={lane === h.open}>
                {lane === h.open ? null : (
                  <svg viewBox="0 0 80 40" aria-hidden="true" stroke="#0b0d1c" strokeWidth="4">
                    <path d="M3 5h74v20H3zM13 25v13M67 25v13" fill="#ff8f3d" />
                    <path d="M18 25L32 5M42 25L56 5" stroke="#f7f4ea" strokeWidth="8" />
                  </svg>
                )}
              </i>
            ))
          )}
        </span>
      ))}
      </div>
      <b className="rs-say" aria-hidden="true">{say}</b>
    </div>
  );
}

function Wheel({ lane, move }: { readonly lane: number; readonly move: Move }): ReactElement {
  const steer = (by: number): void => {
    feel('tap');
    void move({ t: 'steer', lane: lane + by });
  };
  return (
    <div className="rs-wheel">
      <span className="rs-lanes" role="img" aria-label={`In the ${['left', 'middle', 'right'][lane]} lane`}>
        {Array.from({ length: LANES }, (_, i) => (
          <i key={i} data-on={i === lane} />
        ))}
      </span>
      <div className="rs-helm">
        <button type="button" className="gk-key" aria-label="Left" disabled={lane === 0} onClick={() => steer(-1)}>
          <svg viewBox="0 0 40 40" aria-hidden="true">
            <path d="M30 4L8 20l22 16z" fill="currentColor" />
          </svg>
        </button>
        <svg className="rs-rim" viewBox="0 0 160 160" aria-hidden="true" stroke="#0b0d1c" strokeWidth="6" style={{ rotate: `${(lane - 1) * 38}deg` }}>
          <circle cx="80" cy="80" r="66" fill="none" strokeWidth="26" />
          <circle cx="80" cy="80" r="66" fill="none" stroke="#3c4468" strokeWidth="14" />
          <path d="M20 86h40M100 86h40M80 104v36" strokeWidth="18" />
          <circle cx="80" cy="84" r="24" fill="#e0263b" />
        </svg>
        <button type="button" className="gk-key" aria-label="Right" disabled={lane === LANES - 1} onClick={() => steer(1)}>
          <svg viewBox="0 0 40 40" aria-hidden="true">
            <path d="M10 4l22 16-22 16z" fill="currentColor" />
          </svg>
        </button>
      </div>
    </div>
  );
}

/** What goes by outside: the same two blocks over and over. It stands still when the bus does. */
function Street(): ReactElement {
  const block = (x: number): ReactElement => (
    <g key={x} transform={`translate(${x} 0)`}>
      <path d="M10 130V46h78v84zM100 130V72h62v58z" fill="#c96f52" />
      <path d="M176 130V24h66v106z" fill="#e2c38a" />
      <path d="M24 60h14v16H24zM58 60h14v16H58zM24 92h14v16H24zM58 92h14v16H58zM114 86h12v14h-12zM138 86h12v14h-12zM190 40h14v16h-14zM216 40h14v16h-14zM190 72h14v16h-14zM216 72h14v16h-14z" fill="#f7f4ea" />
      <path d="M268 132v-34M268 104q-26 0-24-26 2-20 24-20 24 0 24 22 0 24-24 24z" fill="#4f9a55" />
    </g>
  );
  return (
    <svg className="rs-street" viewBox="0 0 300 200" preserveAspectRatio="xMidYMax slice" aria-hidden="true" stroke="#0b0d1c" strokeWidth="4" strokeLinejoin="round">
      <g>{[-300, 0, 300, 600].map(block)}</g>
      <path d="M-300 130H900V150H-300z" fill="#7fb069" />
      <path d="M-300 150H900V210H-300z" fill="#b9bcc9" />
    </svg>
  );
}

function SideWindow({ room, view, move }: { readonly room: Room; readonly view: View; readonly move: Move }): ReactElement {
  const now = useServerNow(room.now, 50);
  const signs = view.signs ?? [];
  const next = signs.find((s) => s.at > now);
  const open = view.phase === 'doors';
  const from = next ? (signs[signs.indexOf(next) - 1]?.at ?? next.at - 7_000) : 0;
  const share = next ? Math.min(1, Math.max(0, (now - from) / (next.at - from))) : 1;
  return (
    <div className="rs-side" data-open={open}>
      <div className="rs-window">
        <Street />
        <span className="rs-sign" style={{ '--near': open ? 1 : share } as CSSProperties}>
          <small>{open ? 'Stopped' : 'Next stop'}</small>
          <b>{open ? 'Open up' : STOPS[next?.stop ?? signs.at(-1)?.stop ?? 0]}</b>
        </span>
      </div>
      <div className="rs-doors">
        {DOORS.map((d, door) => (
          <button
            key={d}
            type="button"
            className="gk-key"
            disabled={!open}
            onClick={() => {
              feel('mark');
              void move({ t: 'open', door });
            }}
          >
            {d} door
          </button>
        ))}
      </div>
    </div>
  );
}

function Cord({ view, move }: { readonly view: View; readonly move: Move }): ReactElement {
  const start = useRef<number | null>(null);
  const pull = (): void => {
    if (view.pulled || view.phase !== 'drive') return;
    feel('right');
    void move({ t: 'pull' });
  };
  return (
    <div className="rs-cord" data-pulled={view.pulled ?? false}>
      <div className="rs-aisle">
        {(view.aboard ?? []).map((side, door) => (
          <span key={door}>
            <span>
              {side.map((r) => (
                <Passenger key={r} rider={r} />
              ))}
            </span>
            <b>{DOORS[door]}</b>
          </span>
        ))}
      </div>
      <button
        type="button"
        disabled={view.pulled || view.phase !== 'drive'}
        onPointerDown={(e) => {
          start.current = e.clientY;
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerUp={() => {
          if (start.current !== null) pull();
          start.current = null;
        }}
        onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && !e.repeat && pull()}
      >
        <svg viewBox="0 0 320 64" aria-hidden="true" preserveAspectRatio="none">
          <path d={view.pulled ? 'M0 10Q160 84 320 10' : 'M0 10Q160 34 320 10'} fill="none" stroke="#0b0d1c" strokeWidth="14" />
          <path d={view.pulled ? 'M0 10Q160 84 320 10' : 'M0 10Q160 34 320 10'} fill="none" stroke="#ffd635" strokeWidth="6" />
        </svg>
        <b>{view.pulled ? 'Stop requested' : 'Pull the cord'}</b>
      </button>
    </div>
  );
}

function List({ view }: { readonly view: View }): ReactElement {
  return (
    <div className="rs-list">
      {view.rider !== undefined ? (
        <span>
          <Passenger rider={view.rider} />
          <b>The one with the {RIDERS[view.rider]}</b>
        </span>
      ) : null}
      {view.stop !== undefined ? (
        <span>
          <small>gets off at</small>
          <b className="rs-at">{STOPS[view.stop]}</b>
        </span>
      ) : null}
    </div>
  );
}

function Horn({ move }: { readonly move: Move }): ReactElement {
  return (
    <button
      type="button"
      className="rs-horn"
      onPointerDown={() => {
        feel('mark');
        void move({ t: 'honk' });
      }}
      onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && !e.repeat && void move({ t: 'honk' })}
    >
      <b>Honk</b>
    </button>
  );
}

function Place({ room, view, move }: { readonly room: Room; readonly view: View; readonly move: Move }): ReactElement {
  const has = (d: Duty): boolean => view.duties.includes(d);
  return (
    <div className="rs-places" data-count={placesOf(view.duties).length}>
      {has('who') || has('where') ? <List view={view} /> : null}
      {has('near') || has('far') ? <Road room={room} hazards={view.road ?? []} /> : null}
      {has('cord') ? <Cord view={view} move={move} /> : null}
      {has('doors') ? <SideWindow room={room} view={view} move={move} /> : null}
      {has('wheel') ? <Wheel lane={view.lane ?? 1} move={move} /> : null}
      {has('horn') ? <Horn move={move} /> : null}
    </div>
  );
}

function Board({ room, view }: { readonly room: Room; readonly view: View }): ReactElement {
  return (
    <div className="rs-top">
      <span className="rs-made">
        <b>{view.made}</b> {view.phase === 'doors' ? null : view.made === 1 ? 'stop' : 'stops'}
      </span>
      {view.phase === 'doors' ? <Countdown room={room} endsAt={view.endsAt} of={doorsMs(view.leg)} /> : null}
      <span className="rs-strikes" role="img" aria-label={`${view.strikes} of ${STRIKES} strikes`}>
        {Array.from({ length: STRIKES }, (_, i) => (
          <i key={i} data-on={i < view.strikes} />
        ))}
      </span>
    </div>
  );
}

/** Whether the bus has just hit something, for as long as it shakes. */
export const CRASH_MS = 900;

export function WrongstopScreen({ room, move }: { readonly room: Room; readonly move: Move }): ReactElement {
  const view = room.game?.view as View;
  const { player } = usePlayer();
  const now = useServerNow(room.now, 200);
  useEffect(() => {
    if (view.crashedAt > 0) feel('wrong');
  }, [view.crashedAt]);
  const was = useRef(view.leg);
  useEffect(() => {
    if (was.current !== view.leg) feel(view.last === 'made' ? 'right' : 'wrong');
    was.current = view.leg;
  }, [view.leg, view.last]);
  const crash = view.crashedAt > 0 && now - view.crashedAt < CRASH_MS + 1_000;
  const swap = view.phase === 'swap' || view.phase === 'over';
  return (
    <div className="gk rs" data-crash={crash}>
      <h1 className="gk-sr">{nameFor(player?.university.slug)}</h1>
      <Board room={room} view={view} />
      {swap ? (
        <div className="rs-swap">
          {view.last ? (
            <p className="rs-last" data-good={view.last === 'made'}>
              {SAID[view.last]}
            </p>
          ) : null}
          {placesOf(view.duties).map((p) => (
            <p key={p.name} className="rs-next">
              <b>{p.name}</b>
              {p.line}
            </p>
          ))}
          {view.duties.length ? null : <p className="gk-small">You&apos;re in the next one.</p>}
          <Countdown room={room} endsAt={view.endsAt} of={view.leg ? SWAP_MS : FIRST_MS} />
        </div>
      ) : view.duties.length ? (
        <Place room={room} view={view} move={move} />
      ) : (
        <div className="rs-swap">
          <Goose />
          <p className="gk-small">You&apos;re in the next one.</p>
        </div>
      )}
    </div>
  );
}

export function WrongstopEnding({ last }: { readonly last: NonNullable<Room['last']> }): ReactElement {
  const end = last.ending as party.stops.WrongStopEnding | undefined;
  if (!end) return <></>;
  return (
    <section className="gk-end rs-end">
      <b className="rs-total">{end.made}</b>
      <h2>{end.made === 1 ? 'stop made' : 'stops made'}</h2>
    </section>
  );
}
