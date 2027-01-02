'use client';

// apps/web — the date on the bus (docs/VALENTINE.md §3a): day 10 of Valentine. Eight moments with someone
// across the aisle, answered by doing one thing in each, and one of four endings. The story and how it ends
// are in @quad/core (`valentine` ride.ts); this file plays it, and hands a finished first ride to the room
// (valentine-room.tsx), which sends it. Later rides are only for the endings and are sent nowhere.
import './valentine-ride.css';
import { useEffect, useRef, useState, type CSSProperties, type ReactElement } from 'react';
import { valentine } from '@quad/core';
import { QuitKey, useInPlay } from './in-play';
import { Sprite } from './pixels';
import { RidePicture, cameraOf, riderFor, sceneOf, touchOf } from './valentine-ride-art';

type Gender = valentine.Gender;

const INTO: Readonly<Record<Gender, string>> = { man: 'Men', woman: 'Women', nonbinary: 'Nonbinary people' };

/** How long a fresh set of keys ignores a press, so a double tap never answers a moment nobody has read. */
const SETTLE_MS = 350;

/** "The date on the LX", by the campus's own route; "The date on the bus" where there is none. */
export const rideName = (route: string | null): string => `The date on the ${route ?? 'bus'}`;

/** One ride as far as it has got. `after`: the last thing done is still being looked at. */
export interface RideAt {
  readonly seat: valentine.Seat;
  readonly picks: readonly number[];
  readonly after: boolean;
}

export interface RideStageProps {
  readonly day: number;
  readonly route: string | null;
  readonly ride: RideAt;
  /** The look of the person across, and the player's own. */
  readonly rider: string;
  readonly you: string;
  /** This is the ride the match is made from: none was finished before it. */
  readonly first: boolean;
  /** A finished first ride has reached the server. */
  readonly saved: boolean;
  readonly busy?: boolean;
  readonly note?: string;
  /** The keys on screen are new and not listening yet. */
  readonly fresh?: boolean;
  readonly onPick?: (option: number) => void;
  readonly onNext?: () => void;
  readonly onAgain?: () => void;
  readonly onRetry?: () => void;
  readonly onLeave?: () => void;
}

/** A ride with a choice made and no ending yet: leaving now throws those choices away, so it is in play. */
export const riding = (ride: Pick<RideAt, 'picks'>): boolean => ride.picks.length > 0 && valentine.endOf(ride.picks) === null;

/** Any one state of a ride, as drawn. It holds nothing itself. */
export function RideStage({ day, route, ride, rider, you, first, saved, busy = false, note = '', fresh = false, onPick = () => undefined, onNext = () => undefined, onAgain = () => undefined, onRetry = () => undefined, onLeave = () => undefined }: RideStageProps): ReactElement {
  const { seat, picks, after } = ride;
  const ended = valentine.endOf(picks);
  const at = after || ended ? picks.length - 1 : picks.length;
  const moment = valentine.MOMENTS[at]!;
  const scene = sceneOf({ seat, rider, you, route, picks, after });
  const line = ended ? ended.line : after ? moment.choices[picks[at]!]![seat].then : moment[seat];
  const waits = { 'aria-disabled': fresh || undefined };
  const press = (run: () => void) => (): void => {
    if (!fresh && !busy) run();
  };
  const choose = (option: number): void => press(() => onPick(option))();
  const touch = ended || after ? null : touchOf(moment.card, seat);
  // Close on them when you first look up, and again when it is nearly over.
  const near = !ended && !scene.you && at === 0;
  const unsaved = ended !== null && first && !saved;
  return (
    <section className="vl-stage vl-stage--play vr" aria-busy={busy}>
      <h1 className="vl-name">Valentine</h1>
      {/* From the first choice to the last, leaving throws the ride away (docs/VALENTINE.md §3a.6): the one
          way out asks first (in-play.tsx). Before the first choice the Back key below leaves at no cost. */}
      {riding(ride) ? (
        <QuitKey className="vr-quit" label="Leave" cost="This ride starts over." onQuit={onLeave}>
          <Sprite name="cross" size={18} />
        </QuitKey>
      ) : null}
      <p className="vl-bar">
        <span>{`Day ${day}. ${rideName(route)}`}</span>
        <span className="vl-count">
          {at + 1}/{valentine.MOMENTS.length}
        </span>
      </p>
      {/* The picture is wider than the stage on purpose, so the layout check leaves it alone. */}
      <div className="vr-window" data-layout="free" data-near={near ? '' : undefined} style={{ '--cam': cameraOf(scene) } as CSSProperties}>
        <RidePicture scene={scene} touch={touch} onTouch={(means) => choose(valentine.optionOf(moment, means))} />
      </div>
      <div className="vl-front vr-front">
        <p className="vl-line" role="status">
          {line}
        </p>
        {ended ? <p className="vl-small">{ended.why}</p> : null}
        {note ? (
          <p className="vl-note" role="alert">
            {note}
          </p>
        ) : null}
        {ended ? (
          <div className="vl-keys">
            {unsaved ? (
              <button type="button" className="vl-key" disabled={busy} onClick={onRetry} data-first="">
                {busy ? 'Saving…' : 'Try again'}
              </button>
            ) : (
              <button type="button" className="vl-key" {...waits} onClick={press(onAgain)} data-first="">
                Ride again
              </button>
            )}
            <button type="button" className="vl-key vl-key--quiet" {...waits} onClick={press(onLeave)}>
              {unsaved ? 'Back' : 'Done'}
            </button>
          </div>
        ) : after ? (
          <div className="vl-keys">
            <button type="button" className="vl-key" {...waits} onClick={press(onNext)} data-first="">
              Next
            </button>
          </div>
        ) : (
          <div className="vr-acts" role="group" aria-label={line} data-pairs={moment.choices.length > 3 ? '' : undefined}>
            {moment.choices.map((choice, i) => (
              <button key={choice.means} type="button" className="vr-act" {...waits} onClick={() => choose(i)} {...(i === 0 ? { 'data-first': '' } : {})}>
                {choice[seat].say}
              </button>
            ))}
          </div>
        )}
        {ended && !unsaved ? <p className="vl-small">{first ? 'This ride counts. Any more are just for the endings.' : 'Only your first ride counts.'}</p> : null}
        {!ended && at === 0 && !after ? <p className="vl-small">{first ? 'Your first ride counts toward your match.' : 'Only your first ride counts. This one is for the ending.'}</p> : null}
        {!ended && at === 0 && !after ? (
          <div className="vl-keys">
            <button type="button" className="vl-key vl-key--quiet vl-key--small" onClick={onLeave}>
              Back
            </button>
          </div>
        ) : null}
      </div>
    </section>
  );
}

/** Asked before the doors close, unless the player has already joined and said: who should be sitting there. */
export function WhoStep({ day, route, into, onInto = () => undefined, onGo = () => undefined, onLeave = () => undefined }: { readonly day: number; readonly route: string | null; readonly into: readonly Gender[]; readonly onInto?: (into: readonly Gender[]) => void; readonly onGo?: () => void; readonly onLeave?: () => void }): ReactElement {
  return (
    <section className="vl-stage vl-stage--play vr">
      <h1 className="vl-name">Valentine</h1>
      <p className="vl-bar">
        <span>{`Day ${day}. ${rideName(route)}`}</span>
      </p>
      <div className="vl-card" data-kind="join">
        <p className="vl-prompt">I am into</p>
        <div className="vl-opts" role="group" aria-label="I am into">
          {valentine.GENDERS.map((g) => (
            <button key={g} type="button" className="vl-opt" aria-pressed={into.includes(g)} onClick={() => onInto(into.includes(g) ? into.filter((v) => v !== g) : [...into, g])}>
              <span className="vl-opt-text">{INTO[g]}</span>
            </button>
          ))}
        </div>
      </div>
      <div className="vl-front">
        <p className="vl-small">Pick all that fit. It picks who sits across from you, and it is not saved.</p>
        <div className="vl-keys">
          <button type="button" className="vl-key" disabled={into.length === 0} onClick={onGo}>
            Get on
          </button>
          <button type="button" className="vl-key vl-key--quiet" onClick={onLeave}>
            Back
          </button>
        </div>
      </div>
    </section>
  );
}

export interface RideProps {
  readonly day: number;
  readonly ride: valentine.RideView;
  /** Who the player said they are into when they joined. Null: not joined, so the ride asks. */
  readonly into: readonly Gender[] | null;
  readonly you: string;
  /** The server holds a ride of theirs. */
  readonly ridden: boolean;
  readonly busy: boolean;
  readonly note: string;
  /** Send a finished first ride. */
  readonly onRide: (picks: readonly number[]) => void;
  readonly onLeave: () => void;
}

/** Rides, one after the other: the first from the seat the server gave, then each seat in turn. */
export function Ride({ day, ride, into: joined, you, ridden, busy, note, onRide, onLeave }: RideProps): ReactElement {
  const [into, setInto] = useState<readonly Gender[]>(joined ?? []);
  const [on, setOn] = useState(joined !== null);
  const [count, setCount] = useState(0);
  /** Whether the ride under way is the one that counts. Decided as it starts, so its own saving does not change it. */
  const [first, setFirst] = useState(!ridden);
  const [at, setAt] = useState<RideAt>({ seat: ridden ? valentine.otherSeat(ride.seat) : ride.seat, picks: [], after: false });
  const [fresh, setFresh] = useState(false);
  const stage = useRef<HTMLDivElement>(null);
  const moved = useRef(false);
  useInPlay(on && riding(at));

  useEffect(() => {
    if (!moved.current) return undefined;
    // The key that was pressed is gone: a keyboard goes on from the first new one.
    stage.current?.querySelector<HTMLElement>('[data-first]')?.focus({ preventScroll: true });
    const timer = setTimeout(() => setFresh(false), SETTLE_MS);
    return () => clearTimeout(timer);
  }, [at]);

  // A ride that is cut by either end of the screen is brought to the top as it starts, so no key has to be looked for.
  useEffect(() => {
    const el = stage.current;
    if (!on || !el) return;
    const { top, bottom } = el.getBoundingClientRect();
    if (top < 0 || bottom > window.innerHeight) el.scrollIntoView({ block: 'start' });
  }, [on, count]);

  const move = (next: RideAt): void => {
    moved.current = true;
    setFresh(true);
    setAt(next);
  };

  if (!on) return <WhoStep day={day} route={ride.route} into={into} onInto={setInto} onGo={() => setOn(true)} onLeave={onLeave} />;
  return (
    <div ref={stage} className="vr-ride">
      <RideStage
        day={day}
        route={ride.route}
        ride={at}
        rider={riderFor(into, count).look}
        you={you}
        first={first}
        saved={ridden}
        busy={busy}
        note={note}
        fresh={fresh}
        onPick={(option) => {
          const picks = [...at.picks, option];
          const ended = valentine.endOf(picks) !== null;
          move({ ...at, picks, after: !ended });
          if (ended && first) onRide(picks);
        }}
        onNext={() => move({ ...at, after: false })}
        onRetry={() => onRide(at.picks)}
        onAgain={() => {
          setFirst(false);
          setCount(count + 1);
          move({ seat: valentine.otherSeat(at.seat), picks: [], after: false });
        }}
        onLeave={onLeave}
      />
    </div>
  );
}
