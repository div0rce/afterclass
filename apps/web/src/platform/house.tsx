'use client';

// apps/web — Not on the List (docs/HOUSE.md): a street of houses, and one stage for the five spots between
// it and the basement. The page sends one tap at a time and draws what comes back. Where the house is
// watching is not in anything it is sent, so there is nothing here to find out.
import './house.css';
import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactElement, type ReactNode } from 'react';
import Link from 'next/link';
import { house as rules } from '@quad/core';
import { api, useApi } from './api';
import { Doorman, Eyes, Guest, HouseFront, ItemArt, WayArt } from './house-art';
import { DOOR_POLL_MS, LIVE_MS, NO_TRIES, SHOW_MS, doorLine, heard, keptLine, onScreen, sceneOf, settledLine, triesLine, visitorLine, walkedAway, walkedUp, type Tries } from './house-play';
import { QuitKey, useInPlay } from './in-play';
import { Sprite } from './pixels';
import { NextGame } from './next-game';
import { usePlayer } from './player';
import { Gate, Notice, SignInLink, roomStyle } from './ui';

type DoorRun = NonNullable<rules.DoorResponse['run']>;

/** How long a phase takes, for the bar that runs down beside it. */
const LONG: Readonly<Record<rules.Phase, number>> = { door: rules.DOOR_MS, post: rules.POST_MS, pick: rules.PICK_MS, move: rules.MOVE_MS, over: 1 };

/** The time left, as a bar that runs down. It never turns red and never counts out loud. */
function Left({ of, left, again }: { readonly of: number; readonly left: number; readonly again: string }): ReactElement {
  return (
    <span className="hs-left" data-look="live" aria-hidden="true">
      <span key={again} style={{ '--from': Math.min(1, left / of), animationDuration: `${left}ms` } as CSSProperties} />
    </span>
  );
}

// ---- The stage both sides share --------------------------------------------------------------------

interface StageProps {
  readonly name: string;
  readonly spot: number;
  readonly score: number;
  readonly eyes: number | null;
  readonly who: string;
  readonly open: readonly number[];
  readonly items: readonly rules.Item[];
  /** Where the two of them were, once both may be seen. */
  readonly settled: rules.Settled | null;
  /** A way marked as the one watched, for the side that is watching. */
  readonly post?: number | null;
  /** A way the door thinks it heard. */
  readonly heard?: number | null;
  readonly onWay: ((i: number) => void) | null;
  /** The way out of a visit that is on (QuitKey), at the head of the stage. */
  readonly quit?: ReactNode;
  readonly children: ReactElement;
}

export function Stage({ name, spot, score, eyes, who, open, items, settled, post = null, heard = null, onWay, quit = null, children }: StageProps): ReactElement {
  const at = rules.SPOTS[spot] as rules.Spot;
  return (
    <section className="hs-stage" data-spot={at.id} aria-label={`${name}, ${at.at}`}>
      <header className="hs-top">
        {quit}
        <ol className="hs-steps" aria-label={`Spot ${spot + 1} of ${rules.SPOTS.length}`}>
          {rules.SPOTS.map((s, i) => (
            <li key={s.id} data-at={i < spot ? 'past' : i === spot ? 'here' : 'ahead'} />
          ))}
        </ol>
        <p className="hs-score" aria-label={`${score} points`}>
          {score}
        </p>
      </header>
      <div className="hs-door">
        <Eyes on={eyes} />
        <p className="hs-who">{who}</p>
      </div>
      <div className="hs-ways" role="group" aria-label="Ways in">
        {at.choices.map((c, i) => {
          const shut = !open.includes(i);
          const caught = settled !== null && settled.pick === settled.guard && !settled.saved;
          return (
            <button
              key={c.id}
              type="button"
              className="hs-way"
              disabled={onWay === null || shut}
              data-shut={shut ? '' : undefined}
              data-eyed={eyes === i && settled === null ? '' : undefined}
              data-post={post === i ? '' : undefined}
              data-heard={heard === i ? '' : undefined}
              data-end={settled?.pick === i ? (caught ? 'caught' : 'past') : undefined}
              aria-label={[c.label, shut ? 'hands full' : '', eyes === i && settled === null ? 'eyes on this one' : '', post === i ? 'you are watching this one' : '', heard === i ? 'you heard something here' : ''].filter(Boolean).join(', ')}
              onClick={() => onWay?.(i)}
            >
              <span className="hs-way-box">
                <WayArt id={c.id} />
                {settled?.guard === i || (settled === null && post === i) ? <span className="hs-doorman"><Doorman /></span> : null}
                {settled?.pick === i ? <span className="hs-guest"><Guest /></span> : null}
              </span>
              <span className="hs-label">{c.label}</span>
            </button>
          );
        })}
      </div>
      <div className="hs-front-desk">
        {items.length > 0 ? (
          <ul className="hs-items" aria-label="You have">
            {items.map((i) => (
              <li key={i} aria-label={i}>
                <ItemArt id={i} />
              </li>
            ))}
          </ul>
        ) : null}
        {children}
      </div>
    </section>
  );
}

const WHO: Readonly<Record<'computer' | 'member' | 'nobody', string>> = { computer: 'Computer on the door', member: 'Member on the door', nobody: 'Nobody on the door yet' };

/** Steps through settled spots one at a time, so each is seen before the next. */
function useShown(run: { readonly id: string; readonly trail: readonly unknown[]; readonly result: rules.Run['result'] } | null): number {
  const [at, setAt] = useState<{ id: string; shown: number }>({ id: '', shown: 0 });
  // A run picked up again on another visit starts where it is, not with what the player already saw.
  const shown = run && at.id === run.id ? at.shown : (run?.trail.length ?? 0);
  const id = run?.id ?? '';
  const length = run?.trail.length ?? 0;
  const last = run?.result !== null;
  // Another run: kept while drawing, so no picture of the old one's place is ever shown.
  if (id && at.id !== id) setAt({ id, shown: length });
  useEffect(() => {
    if (!id) return undefined;
    if (shown >= length || (last && shown === length - 1)) return undefined;
    const timer = setTimeout(() => setAt({ id, shown: shown + 1 }), SHOW_MS);
    return () => clearTimeout(timer);
  }, [id, length, shown, last]);
  return shown;
}

// ---- The visitor -----------------------------------------------------------------------------------

function Visit({ run, setRun, again, leave }: { readonly run: rules.ListRun; readonly setRun: (run: rules.ListRun) => void; readonly again: () => void; readonly leave: () => void }): ReactElement {
  const shown = useShown(run);
  const { spot, settled, over } = sceneOf(run, shown);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const [turn, setTurn] = useState(0);
  const url = `/api/v1/list/runs/${encodeURIComponent(run.id)}`;
  // An answer that lands once this visit is gone (the visitor quit with a pick still on its way) is nobody's to show.
  const here = useRef(true);
  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
    };
  }, []);

  // Ask again while somebody else is deciding, and once when the time here has run out.
  useEffect(() => {
    if (run.result !== null) return undefined;
    const timer = setTimeout(
      () => void api<rules.ListRun>('GET', url).then((res) => {
        if (!here.current) return;
        if (res.ok && res.data) setRun(res.data);
        setTurn((t) => t + 1);
      }),
      run.phase === 'pick' ? (run.left ?? 0) + rules.GRACE_MS + 200 : LIVE_MS,
    );
    return () => clearTimeout(timer);
  }, [run, url, setRun, turn]);

  const take = async (choice: number): Promise<void> => {
    setBusy(true);
    setNote('');
    const res = await api<rules.ListRun>('POST', `${url}/pick`, { spot: run.spot, choice });
    if (!here.current) return;
    if (res.ok && res.data) setRun(res.data);
    else {
      setNote(res.message);
      const now = await api<rules.ListRun>('GET', url);
      if (!here.current) return;
      if (now.ok && now.data) setRun(now.data);
    }
    setBusy(false);
  };

  const mine = settled === null && run.phase === 'pick' && !busy && !over;
  // A try on its clock is not left by accident: ten seconds a spot, and a spot stood at too long ends it (docs/FRONTEND.md §9h).
  useInPlay(!over);
  // What was in hand at the spot being shown is not sent again; the hands are drawn for the spot being played.
  return (
    <Stage
      name={run.house.name} spot={spot} score={over || settled === null ? run.score : Math.min(run.score, shown * rules.SPOT_POINTS)}
      eyes={settled ? settled.guard : over ? null : run.hint} who={WHO[run.guard ?? 'nobody']}
      open={settled ? [0, 1, 2] : run.open} items={settled ? [] : run.items} settled={settled} onWay={mine ? (i) => void take(i) : null}
      quit={over ? null : (
        <QuitKey className="hs-quit" cost="This try ends here." disabled={run.result !== null} onQuit={leave}>
          <Sprite name="cross" size={18} />
        </QuitKey>
      )}
    >
      {over ? (
        <div className="hs-end" role="status">
          <h2 className="hs-big">{rules.endLine(run)}</h2>
          <p className="hs-small">{[settled ? watchedLine(spot, settled) : 'Ten seconds a spot.', run.result === 'in' && run.tries === 1 ? 'First try.' : `${triesLine(run.tries)}.`].join(' ')}</p>
          <div className="hs-keys">
            <button type="button" className="hs-key" onClick={again}>
              Again
            </button>
            <button type="button" className="hs-key hs-key--quiet" onClick={leave}>
              Houses
            </button>
          </div>
          <div className="hs-next">
            <NextGame after="list" />
          </div>
        </div>
      ) : (
        <div className="hs-say">
          <p className="hs-line" aria-live="polite">{settled ? settledLine(spot, settled, 'visitor') : visitorLine(run)}</p>
          {settled ? null : <Left of={LONG[run.phase]} left={run.left ?? 0} again={`${run.id}:${run.spot}:${run.phase}`} />}
          {note ? <Notice tone="info">{note}</Notice> : null}
        </div>
      )}
    </Stage>
  );
}

/** "They were watching the front door.": the loss, said. */
function watchedLine(spot: number, s: rules.Settled): string {
  return `They ${s.moved ? 'moved to' : 'watched'} “${(rules.SPOTS[spot] as rules.Spot).choices[s.guard]?.label.replace(/[“”]/g, '') ?? ''}”.`;
}

// ---- The door --------------------------------------------------------------------------------------

function Guarding({ run, setRun, leave }: { readonly run: DoorRun; readonly setRun: (run: DoorRun) => void; readonly leave: () => void }): ReactElement {
  const shown = useShown(run);
  const { spot, settled, over } = sceneOf(run, shown);
  const [busy, setBusy] = useState(false);
  const send = async (what: 'post' | 'move', choice: number | null): Promise<void> => {
    setBusy(true);
    const res = await api<DoorRun>('POST', `/api/v1/list/door/${encodeURIComponent(run.id)}/${what}`, { spot: run.spot, choice });
    if (res.ok && res.data) setRun(res.data);
    setBusy(false);
  };
  const phase = run.phase;
  const mine = settled === null && !over && !busy && (phase === 'post' || phase === 'move');
  // On the door with somebody at it: a spot let go by hands the door to the Computer (docs/HOUSE.md §4).
  useInPlay(!over);
  return (
    <Stage
      name="Your door" spot={spot} score={run.score} eyes={settled ? settled.guard : run.post} who="You’re on the door"
      open={phase === 'post' || phase === 'move' ? [0, 1, 2] : run.open} items={[]} settled={settled} post={settled ? null : run.post} heard={settled ? null : run.hint}
      onWay={mine ? (i) => void send(phase === 'post' ? 'post' : 'move', i) : null}
      quit={over ? null : (
        <QuitKey className="hs-quit" cost="The Computer takes your door." disabled={run.result !== null} onQuit={leave}>
          <Sprite name="cross" size={18} />
        </QuitKey>
      )}
    >
      {over ? (
        <div className="hs-end" role="status">
          <h2 className="hs-big">{run.result === 'in' ? 'They got in.' : 'Kept them out.'}</h2>
          <div className="hs-keys">
            <button type="button" className="hs-key" onClick={leave}>
              Back to the door
            </button>
          </div>
        </div>
      ) : (
        <div className="hs-say">
          <p className="hs-line" aria-live="polite">{settled ? settledLine(spot, settled, 'door') : doorLine(run)}</p>
          {settled ? null : <Left of={LONG[phase]} left={run.left ?? 0} again={`${run.id}:${run.spot}:${phase}`} />}
          {mine && phase === 'move' ? (
            <button type="button" className="hs-key" onClick={() => void send('move', null)}>
              Stay
            </button>
          ) : null}
        </div>
      )}
    </Stage>
  );
}

// ---- The street ------------------------------------------------------------------------------------

function House({ house: h, busy, go, children }: { readonly house: rules.ListHouse; readonly busy: boolean; readonly go: () => void; readonly children?: ReactElement | undefined }): ReactElement {
  return (
    <li className="hs-house">
      <button type="button" className="hs-try" disabled={busy || h.yours} onClick={go} aria-label={h.yours ? `${h.name}, your house` : `Try ${h.name}`}>
        <HouseFront id={h.id} />
        <span className="hs-house-name">{h.name}</span>
        <span className="hs-small">{h.yours ? 'Your house' : keptLine(h.keptOut)}</span>
        {h.yours ? null : <span className="hs-go">{h.tries > 0 ? `Try again · ${triesLine(h.tries)}` : h.best >= rules.MAX_SCORE ? 'Get in again' : 'Get in'}</span>}
      </button>
      {children}
    </li>
  );
}

/** Seen by a member of the house with this page open: who is at the door is never said, only that someone is. */
export function Porch({ door, take, busy }: { readonly door: rules.DoorResponse | null; readonly take: (id: string) => void; readonly busy: boolean }): ReactElement {
  const waiting = door?.waiting ?? null;
  return (
    <div className="hs-porch" data-knock={waiting ? '' : undefined} role="status">
      <p className="hs-line">{waiting ? 'Someone’s at the door.' : 'Nobody’s at the door. Stay here to get it.'}</p>
      {waiting ? (
        <>
          <Left of={rules.DOOR_MS} left={waiting.left} again={waiting.id} />
          <button type="button" className="hs-key" disabled={busy} onClick={() => take(waiting.id)}>
            Get the door
          </button>
        </>
      ) : null}
    </div>
  );
}

const STREET: readonly rules.ListHouse[] = rules.HOUSES.map((h) => ({ id: h.id, name: h.name, real: false, keptOut: 0, tries: 0, best: 0, yours: false }));

export function ListRoom({ open }: { readonly open: boolean }): ReactElement {
  const { player } = usePlayer();
  const home = useApi<rules.ListResponse>(open && player ? '/api/v1/list' : null);
  const [tries, setTries] = useState<Tries<rules.ListRun>>(NO_TRIES);
  const [door, setDoor] = useState<rules.DoorResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const top = useRef<HTMLDivElement>(null);
  const reload = home.reload;

  // A run still going is picked up where it is. One the visitor walked away from is not, whatever is said of it later.
  const carried = home.data?.run ?? null;
  const at = onScreen(tries, carried);
  const houses = home.data?.houses ?? [];
  const yours = houses.some((h) => h.yours);
  const guarding = door?.run && !tries.left.includes(door.run.id) ? door.run : null;
  const live = guarding !== null && guarding.result === null;

  useEffect(() => {
    if (!yours || at) return undefined;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    const look = async (): Promise<void> => {
      const res = await api<rules.DoorResponse>('GET', '/api/v1/list/door');
      if (!active) return;
      if (res.ok && res.data) setDoor(res.data);
      // Someone's hand is on it: as fast as the visitor is asked. Not looked at: not home.
      timer = setTimeout(() => void look(), live ? LIVE_MS : (res.wait ?? 0) * 1000 || DOOR_POLL_MS);
    };
    void look();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [yours, at, live]);

  const begin = useCallback(async (id: string): Promise<void> => {
    setBusy(true);
    setNote('');
    const res = await api<rules.ListRun>('POST', '/api/v1/list/runs', { house: id });
    setBusy(false);
    if (res.ok && res.data) {
      const run = res.data;
      setTries((t) => walkedUp(t, run));
      top.current?.scrollIntoView({ block: 'start' });
    } else setNote(res.message);
  }, []);
  const hear = useCallback((run: rules.ListRun): void => setTries((t) => heard(t, run)), []);
  const back = (id: string): void => {
    setTries((t) => walkedAway(t, id));
    reload();
  };
  const take = async (id: string): Promise<void> => {
    setBusy(true);
    setNote('');
    const res = await api<DoorRun>('POST', `/api/v1/list/door/${encodeURIComponent(id)}/take`);
    setBusy(false);
    if (res.ok && res.data) setDoor({ waiting: null, run: res.data });
    else setNote(res.message);
  };

  return (
    <div className="ac-room hs" style={roomStyle('list')} ref={top}>
      <title>Not on the List · Afterclass</title>
      {at ? (
        <>
          <h1 className="ac-sr">{at.house.name}</h1>
          <Visit key={at.id} run={at} setRun={hear} again={() => void begin(at.house.id)} leave={() => back(at.id)} />
          {note ? <Notice tone="bad">{note}</Notice> : null}
        </>
      ) : guarding ? (
        <>
          <h1 className="ac-sr">Your door</h1>
          <Guarding key={guarding.id} run={guarding} setRun={(r) => setDoor({ waiting: null, run: r })} leave={() => back(guarding.id)} />
        </>
      ) : (
        <section className="hs-street">
          <header className="hs-head">
            <h1 className="hs-name">Not on the List</h1>
            <p className="hs-line">{open ? 'Talk your way in.' : 'Not open yet.'}</p>
          </header>
          {note ? <Notice tone="bad">{note}</Notice> : null}
          {!open ? (
            <>
              <Link className="hs-key" href="/arcade">
                Back to the arcade
              </Link>
              <Row houses={STREET} />
            </>
          ) : player === null ? (
            <>
              <SignInLink className="hs-key" />
              <Row houses={STREET} />
            </>
          ) : (
            <Gate loading={player === undefined || home.data === undefined} error={home.error}>
              <ul className="hs-houses">
                {houses.map((h) => (
                  <House key={h.id} house={h} busy={busy} go={() => void begin(h.id)}>
                    {h.yours ? <Porch door={door} take={(id) => void take(id)} busy={busy} /> : undefined}
                  </House>
                ))}
              </ul>
            </Gate>
          )}
        </section>
      )}
    </div>
  );
}

/** The street with nobody to let in: what a visitor without an account sees. */
function Row({ houses }: { readonly houses: readonly rules.ListHouse[] }): ReactElement {
  return (
    <ul className="hs-houses">
      {houses.map((h) => (
        <li key={h.id} className="hs-house">
          <span className="hs-try">
            <HouseFront id={h.id} />
            <span className="hs-house-name">{h.name}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}
