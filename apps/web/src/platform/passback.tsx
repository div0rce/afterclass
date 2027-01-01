'use client';

// apps/web — Pass It Back in a party room (docs/PASSBACK.md): this phone is one desk of an exam hall, seen
// from above. The paper is in the middle, what you are cheating with lies under it, and a TA who walks onto
// this phone walks over your desk. Things leave by the edge they are flicked at and land on the phone there.
//
// The screen never knows who anybody else is: it is sent its own role and nobody else's, and everyone's
// screen has the same keys, so a glance across the table gives nothing away.
import './passback.css';
import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactElement } from 'react';
import { party } from '@quad/core';
import { Name } from './party-name';
import { feel } from './feed-juice';
import { left, useServerNow } from './passback-clock';

type View = party.exam.PassbackView;
type You = NonNullable<View['you']>;
type Slip = party.exam.SlipView;
type By = keyof typeof party.exam.WORK_MS;
type Move = (move: party.exam.PassbackMove) => Promise<string>;
type Room = party.RoomView;

const { DESK, HARDNESS, PASS_MARK, QUESTIONS, STRIKES, WORK_MS } = party.exam;

/** A TA's shadow is at the edge of this phone for this long before they step on. */
export const SHADOW_MS = 1_400;
/** A press this short on an answer you have writes it on a slip. */
export const TAP_MS = 280;

export const ROLES: Readonly<Record<party.exam.Role, { readonly name: string; readonly short: string; readonly line: string }>> = {
  cheater: { name: 'Cheater', short: 'Cheater', line: 'Get the whole row to seven.' },
  snitch: { name: 'The snitch', short: 'Snitch', line: 'Under Seats, tap one to call a TA to it.' },
  friend: { name: 'The good friend', short: 'Good friend', line: 'Under Seats, tap one to fill in their paper.' },
  saboteur: { name: 'The saboteur', short: 'Saboteur', line: 'Every note you send turns wrong on the way.' },
};

/**
 * Where a thing let go of is going: off an edge, onto the paper, or back where it lay. A quick flick goes the
 * way it was flicked; a slow drag has to reach the edge.
 */
export function letGo(drag: { readonly dx: number; readonly dy: number; readonly ms: number }, at: { readonly x: number; readonly y: number; readonly w: number; readonly h: number }): party.Way | 'paper' | null {
  const far = Math.hypot(drag.dx, drag.dy);
  if (far < 24) return null;
  const way: party.Way = Math.abs(drag.dx) > Math.abs(drag.dy) ? (drag.dx > 0 ? 'right' : 'left') : drag.dy > 0 ? 'down' : 'up';
  if (far / Math.max(1, drag.ms) > 0.5) return way;
  const edge = 44;
  if (at.x < edge) return 'left';
  if (at.x > at.w - edge) return 'right';
  if (at.y < edge + 40) return 'up';
  if (at.y > at.h - edge) return 'down';
  return at.y < at.h * 0.62 ? 'paper' : null;
}

// ---- Drawings ------------------------------------------------------------------------------------------

/** A TA leaning over your desk, seen from your chair: glasses, a lanyard and a clipboard. Each has their own hair. */
function Ta({ id }: { readonly id: number }): ReactElement {
  const hair = ['#3b2417', '#c96f2e', '#1d2030', '#e2b04a'][id % 4];
  const skin = ['#8a5a3c', '#f0c6a0', '#c98f62', '#e7b58c'][id % 4];
  const shirt = ['#5f7cff', '#ff8f6b', '#37b38a', '#c08bff'][id % 4];
  return (
    <svg viewBox="0 0 160 190" aria-hidden="true" stroke="#0b0d1c" strokeWidth="5" strokeLinejoin="round" strokeLinecap="round">
      <path d="M14 190c0-46 24-66 66-66s66 20 66 66z" fill={shirt} />
      <path d="M58 126l22 34 22-34" fill="none" stroke="#f7f4ea" strokeWidth="6" />
      <rect x="66" y="158" width="28" height="22" rx="4" fill="#f7f4ea" />
      <path d="M72 166h16M72 173h10" strokeWidth="3" />
      <path d="M66 100h28v28q-14 12-28 0z" fill={skin} />
      <path d="M36 62q0-44 44-44t44 44-44 58-44-58z" fill={skin} />
      {id % 2 ? <path d="M32 70Q22 8 80 10t48 60q-8-26-28-32-34 10-52-2-12 12-16 34z" fill={hair} /> : <path d="M32 62Q30 10 84 8t44 56q-10-20-20-26-20 12-52 4-16 6-24 20z" fill={hair} />}
      <circle cx="61" cy="72" r="16" fill="#f7f4ea" />
      <circle cx="99" cy="72" r="16" fill="#f7f4ea" />
      <path d="M77 72h6" />
      <circle className="psb-eye" cx="61" cy="77" r="5" fill="#0b0d1c" stroke="none" />
      <circle className="psb-eye" cx="99" cy="77" r="5" fill="#0b0d1c" stroke="none" />
      <path d="M70 102q10-6 20 0" fill="none" />
    </svg>
  );
}

function SheetArt(): ReactElement {
  return (
    <svg viewBox="0 0 64 64" aria-hidden="true" stroke="#0b0d1c" strokeWidth="3" strokeLinejoin="round" strokeLinecap="round">
      <path d="M8 10l46-4 4 48-46 4z" fill="#ffd635" />
      <path d="M15 19l14-1M15 27l12-1M16 35l14-1M17 43l10-1M36 17l13-1M37 25l10-1M37 33l13-1M38 41l11-1" fill="none" strokeWidth="2.5" />
      <path d="M31 8l4 48" fill="none" strokeWidth="2" strokeDasharray="4 5" />
    </svg>
  );
}
function PhoneArt(): ReactElement {
  return (
    <svg viewBox="0 0 64 64" aria-hidden="true" stroke="#0b0d1c" strokeWidth="3" strokeLinejoin="round" strokeLinecap="round">
      <rect x="17" y="4" width="32" height="56" rx="6" fill="#2a3070" />
      <rect x="21" y="11" width="24" height="40" rx="2" fill="#8fd3ff" />
      <path d="M25 19h14M25 26h9" strokeWidth="2.5" />
      <path d="M31 33h10v8H31z" fill="#f7f4ea" strokeWidth="2.5" />
    </svg>
  );
}
function Brain({ size }: { readonly size: number }): ReactElement {
  return (
    <svg viewBox="0 0 120 96" aria-hidden="true" className="psb-brain" stroke="#0b0d1c" strokeWidth="5" strokeLinejoin="round" strokeLinecap="round">
      <path d="M58 14C46 2 28 8 26 20 12 22 6 36 14 46 4 56 12 74 26 74c4 14 24 16 32 6z" fill="#ff9fb8" />
      <path d="M62 14c12-12 30-6 32 6 14 2 20 16 12 26 10 10 2 28-12 28-4 14-24 16-32 6z" fill="#ff9fb8" />
      <path d="M40 24q-10 2-8 12M28 50q10-6 16 4M44 66q-8-2-10 4M80 24q10 2 8 12M92 50q-10-6-16 4M76 66q8-2 10 4" fill="none" strokeWidth="4" />
      <circle cx="60" cy="49" r="25" fill="#f7f4ea" />
      <text x="60" y="64" textAnchor="middle" className="psb-size" stroke="none" fill="#0b0d1c">
        {size}
      </text>
    </svg>
  );
}

// ---- The seating plan ------------------------------------------------------------------------------------

/** The two rows, as the phones lie: the front row on top. */
function Seats({ view, you, mark, onPick, label }: { readonly view: View; readonly you: string; readonly mark?: number | null; readonly onPick?: ((seat: number) => void) | undefined; readonly label?: (handle: string) => string }): ReactElement {
  return (
    <ol className="psb-seats" style={{ '--cols': Math.ceil(view.seats.length / 2) } as CSSProperties}>
      {view.seats.map((s, i) => {
        const mine = s.handle === you;
        const body = (
          <>
            <span className="psb-seat-phone" />
            <span className="psb-seat-name"><Name of={mine ? 'you' : `@${s.handle}`} /></span>
          </>
        );
        return (
          <li key={s.handle} data-you={mine} data-dark={s.dark} data-caught={s.caught} data-marked={mark === i}>
            {onPick && !mine ? (
              <button type="button" onClick={() => onPick(i)} aria-label={label?.(s.handle)} aria-pressed={mark === undefined ? undefined : mark === i}>
                {body}
              </button>
            ) : (
              <span>{body}</span>
            )}
          </li>
        );
      })}
    </ol>
  );
}

/** Who you are, for as long as a finger is on it: the phones lie in the open, and everybody's says the same. */
function Peek({ you }: { readonly you: You }): ReactElement {
  const [peek, setPeek] = useState(false);
  const off = (): void => setPeek(false);
  return (
    <button type="button" className="psb-peek" data-open={peek} onPointerDown={() => setPeek(true)} onPointerUp={off} onPointerCancel={off} onPointerLeave={off} onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && setPeek(true)} onKeyUp={off} onBlur={off} onContextMenu={(e) => e.preventDefault()}>
      {peek ? (
        <>
          <b>{ROLES[you.role].name}</b>
          <span>{you.role === 'snitch' || you.role === 'friend' ? `${ROLES[you.role].line} ${you.left} left.` : ROLES[you.role].line}</span>
        </>
      ) : (
        <b>Hold to see who you are</b>
      )}
    </button>
  );
}

// ---- The desk ----------------------------------------------------------------------------------------------

const KIND: Readonly<Record<Slip['kind'], string>> = { note: 'Note', sheet: 'Cheat sheet', phone: 'Phone' };
const ARROW: Readonly<Record<string, party.Way>> = { ArrowUp: 'up', ArrowRight: 'right', ArrowDown: 'down', ArrowLeft: 'left' };

/** One thing on the desk. Drag it or flick it; with a keyboard, an arrow throws it and Enter copies a note. */
function Thing({ slip, now, edges, still, stage, onThrow, onCopy }: { readonly slip: Slip; readonly now: number; readonly edges: You['edges']; readonly still: boolean; readonly stage: () => DOMRect | undefined; readonly onThrow: (way: party.Way) => void; readonly onCopy: () => void }): ReactElement {
  const [by, setBy] = useState<{ readonly x: number; readonly y: number } | null>(null);
  const from = useRef<{ readonly x: number; readonly y: number; readonly at: number } | null>(null);
  const name = slip.kind === 'note' ? `Note, question ${(slip.q ?? 0) + 1}: ${slip.letter ?? ''}` : KIND[slip.kind];
  const fresh = slip.flew && now - slip.flew.at < 900;
  const up = (e: PointerEvent): void => {
    const start = from.current;
    from.current = null;
    setBy(null);
    const box = stage();
    if (!start || !box) return;
    const went = letGo({ dx: e.clientX - start.x, dy: e.clientY - start.y, ms: e.timeStamp - start.at }, { x: e.clientX - box.left, y: e.clientY - box.top, w: box.width, h: box.height });
    if (went === 'paper' || went === null) {
      if (slip.kind === 'note' && (went === 'paper' || Math.hypot(e.clientX - start.x, e.clientY - start.y) < 8)) onCopy();
    } else if (edges.some((x) => x.way === went)) onThrow(went);
  };
  return (
    <button
      type="button"
      className="psb-thing"
      data-kind={slip.kind}
      data-under={slip.under}
      data-held={by !== null}
      data-by={fresh ? slip.flew?.by : undefined}
      data-back={fresh ? slip.flew?.back : undefined}
      disabled={slip.under}
      aria-label={still ? `${name}. Arrow keys throw it.` : slip.kind === 'note' ? `${name}. Enter copies it, arrow keys throw it.` : `${name}. Arrow keys throw it.`}
      style={by ? ({ translate: `${by.x}px ${by.y}px` } as CSSProperties) : undefined}
      onPointerDown={(e) => {
        from.current = { x: e.clientX, y: e.clientY, at: e.timeStamp };
        e.currentTarget.setPointerCapture(e.pointerId);
        setBy({ x: 0, y: 0 });
      }}
      onPointerMove={(e) => from.current && setBy({ x: e.clientX - from.current.x, y: e.clientY - from.current.y })}
      onPointerUp={up}
      onPointerCancel={() => {
        from.current = null;
        setBy(null);
      }}
      onKeyDown={(e) => {
        const way = ARROW[e.key];
        if (way && edges.some((x) => x.way === way)) {
          e.preventDefault();
          onThrow(way);
        } else if (e.key === 'Enter' && slip.kind === 'note') onCopy();
      }}
    >
      {slip.kind === 'sheet' ? (
        <SheetArt />
      ) : slip.kind === 'phone' ? (
        <PhoneArt />
      ) : (
        <span className="psb-note">
          <span>{(slip.q ?? 0) + 1}</span>
          <b>{slip.letter}</b>
        </span>
      )}
    </button>
  );
}

/** One question on the paper. Hold it to answer it; tap an answer you have to write it on a slip. */
function Bubble({ q, letter, by, text, working, onHold, onLetGo, onTap }: { readonly q: number; readonly letter: party.exam.Letter | null; readonly by: By | undefined; readonly text: string; readonly working: boolean; readonly onHold: () => void; readonly onLetGo: () => void; readonly onTap: () => void }): ReactElement {
  const down = useRef<{ readonly at: number; held: boolean; readonly timer: ReturnType<typeof setTimeout> | null } | null>(null);
  const byKey = useRef(false);
  const press = (): void => {
    if (down.current) return;
    // An answer you have: wait to see whether this is a tap. A blank one: start at once.
    if (letter !== null) {
      down.current = { at: Date.now(), held: false, timer: setTimeout(() => {
        if (down.current) down.current.held = true;
        onHold();
      }, TAP_MS) };
    } else {
      down.current = { at: Date.now(), held: true, timer: null };
      onHold();
    }
  };
  const release = (): void => {
    const d = down.current;
    down.current = null;
    if (!d) return;
    if (d.timer) clearTimeout(d.timer);
    if (letter !== null && !d.held) onTap();
    else onLetGo();
  };
  useEffect(() => () => {
    if (down.current?.timer) clearTimeout(down.current.timer);
  }, []);
  const key = (e: KeyboardEvent): boolean => e.key === 'Enter' || e.key === ' ';
  return (
    <button
      type="button"
      className="psb-q"
      data-by={by ?? 'none'}
      data-done={letter !== null}
      data-working={working}
      style={by ? ({ '--ms': `${WORK_MS[by]}ms` } as CSSProperties) : undefined}
      aria-label={`Question ${q + 1}. ${text} ${letter ? `Answered ${letter}. Tap to write a note.` : by ? 'Hold to answer.' : 'You can’t get this one alone.'}`}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        byKey.current = false;
        press();
      }}
      onPointerUp={release}
      onPointerCancel={release}
      onKeyDown={(e) => {
        if (!key(e)) return;
        e.preventDefault();
        if (e.repeat) return;
        byKey.current = true;
        press();
      }}
      onKeyUp={(e) => key(e) && release()}
      // A finger that is still down has not let go, whatever the focus does; a key's release would be missed.
      onBlur={() => byKey.current && release()}
      onContextMenu={(e) => e.preventDefault()}
    >
      <span>{q + 1}</span>
      <b>{letter ?? ''}</b>
    </button>
  );
}

/** The one line under the paper: what just happened, or what to do next. */
export function lineFor(view: View, you: You, now: number, asked: number | null, last: { readonly kind: 'strike' | 'gift' | 'full' | 'dark'; readonly at: number } | null): string {
  if (you.caught) return 'You’re out. Keep passing.';
  if (last && now - last.at < 3_000) {
    if (last.kind === 'strike') return you.strikes >= STRIKES ? 'You’re out. Keep passing.' : 'Strike. They took your notes.';
    if (last.kind === 'gift') return 'Somebody did your paper.';
    return last.kind === 'full' ? 'Their desk is full.' : 'Their phone is off.';
  }
  if (asked !== null) return view.questions[asked] ?? '';
  const done = you.paper.filter(Boolean).length;
  if (done === 0) return you.ways.some((w) => w.length) ? 'Hold a bright one.' : 'Yell for the sheet.';
  if (you.things.some((t) => t.kind === 'note' && !t.under)) return 'Tap a note to copy it. Flick it to pass it.';
  if (!you.paper.some((p, q) => p === null && you.ways[q]?.length) && done < PASS_MARK) return 'Yell for what you’re missing.';
  return 'Tap an answer to make a note.';
}

function Desk({ room, view, you, move }: { readonly room: Room; readonly view: View; readonly you: You; readonly move: Move }): ReactElement {
  const now = useServerNow(room.now, 100);
  const stage = useRef<HTMLDivElement>(null);
  const [plan, setPlan] = useState(false);
  const [asked, setAsked] = useState<number | null>(null);
  const [hold, setHold] = useState<{ readonly q: number; readonly by: By } | null>(null);
  const [gone, setGone] = useState<ReadonlySet<number>>(new Set());
  const [told, setTold] = useState<{ readonly kind: 'strike' | 'gift' | 'full' | 'dark'; readonly at: number } | null>(null);
  const job = useRef<{ readonly timer: ReturnType<typeof setTimeout> } | null>(null);

  // What changed since the last picture, said once.
  const was = useRef({ strikes: you.strikes, gift: you.gift, back: 0 });
  useEffect(() => {
    const before = was.current;
    const back = you.things.filter((t) => t.flew?.back).reduce((a, t) => Math.max(a, t.flew?.at ?? 0), 0);
    was.current = { strikes: you.strikes, gift: you.gift, back: Math.max(back, before.back) };
    const say = (kind: 'strike' | 'gift' | 'full' | 'dark', sound: 'wrong' | 'right' | 'tap'): void => {
      setTold({ kind, at: room.now });
      feel(sound);
    };
    if (you.strikes > before.strikes) say('strike', 'wrong');
    else if (you.gift !== before.gift) say('gift', 'right');
    else if (back > before.back) say(you.things.find((t) => t.flew?.at === back)?.flew?.back === 'full' ? 'full' : 'dark', 'tap');
  }, [you, room.now]);
  useEffect(() => () => {
    if (job.current) clearTimeout(job.current.timer);
  }, []);

  const drop = (): void => {
    if (job.current) clearTimeout(job.current.timer);
    job.current = null;
    setHold(null);
  };
  const start = (q: number): void => {
    setAsked(q);
    const by = you.ways[q]?.[0];
    if (!by || you.caught) return;
    drop();
    setHold({ q, by });
    const begun = move({ t: 'work', q, by });
    job.current = {
      timer: setTimeout(() => {
        void begun.then((no) => (no ? no : move({ t: 'done' }))).then((no) => feel(no ? 'wrong' : 'mark'));
        drop();
      }, WORK_MS[by] + 40),
    };
  };
  const send = (id: number, way: party.Way): void => {
    if (gone.has(id)) return;
    setGone((g) => new Set(g).add(id));
    feel('tap');
    void move({ t: 'throw', id, way }).finally(() => setGone((g) => new Set([...g].filter((x) => x !== id))));
  };

  const out = you.things.some((t) => !t.under);
  const tas = you.tas.map((t) => ({ ...t, state: now < t.at - SHADOW_MS ? null : now < t.at ? 'near' : t.until !== undefined && now > t.until - 500 ? 'leaving' : 'here' })).filter((t) => t.state !== null);
  const here = tas.some((t) => t.state !== 'near');
  const seven = you.paper.filter(Boolean).length;
  const me = room.you.handle;
  return (
    <div className="psb" ref={stage} data-plan={plan} data-watched={here && !you.caught} data-danger={here && out && !you.caught}>
      <div className="psb-top">
        <span className="psb-clock" role="timer" data-look="live">
          {left(view.endsAt - now)}
        </span>
        <span className="psb-strikes" role="img" aria-label={`${you.strikes} of ${STRIKES} strikes`}>
          {Array.from({ length: STRIKES }, (_, i) => (
            <i key={i} data-on={i < you.strikes} />
          ))}
        </span>
      </div>
      {you.edges.map((e) => (
        <span key={e.way} className="psb-edge" data-way={e.way} data-dark={e.dark}>
          @{e.handle}
        </span>
      ))}
      <div className="psb-paper" data-caught={you.caught} data-hit={told?.kind === 'strike' && now - told.at < 600}>
        <p className="psb-score">
          <b>{seven}</b> of {QUESTIONS}
          <span>{PASS_MARK} to pass</span>
        </p>
        <div className="psb-grid">
          {you.paper.map((letter, q) => (
            <Bubble
              key={q}
              q={q}
              letter={letter}
              by={you.caught ? undefined : you.ways[q]?.[0]}
              text={view.questions[q] ?? ''}
              working={hold?.q === q}
              onHold={() => start(q)}
              onLetGo={drop}
              onTap={() => {
                setAsked(q);
                feel('tap');
                void move({ t: 'note', q });
              }}
            />
          ))}
        </div>
        {you.caught ? <span className="psb-stamp" data-layout="free">Out</span> : null}
      </div>
      <p className="psb-line" role="status">
        {lineFor(view, you, now, hold ? hold.q : asked !== null && you.paper[asked] === null && !you.ways[asked]?.length ? asked : null, told)}
      </p>
      <div className="psb-desk" data-empty={you.things.length === 0} style={{ '--room-for': DESK } as CSSProperties}>
        {you.things
          .filter((t) => !gone.has(t.id))
          .map((t) => (
            <Thing key={`${t.id}:${t.flew?.at ?? 0}`} slip={t} now={now} edges={you.edges} still={you.caught} stage={() => stage.current?.getBoundingClientRect()} onThrow={(way) => send(t.id, way)} onCopy={() => void move({ t: 'copy', id: t.id }).then((no) => feel(no ? 'wrong' : 'right'))} />
          ))}
      </div>
      {tas.map((t) => (
        <span key={t.id} className="psb-ta" data-state={t.state} data-from={t.from ?? 'up'} data-to={t.to ?? 'up'} role="img" aria-label={t.state === 'near' ? 'A TA is coming' : 'A TA is on your phone'}>
          <Ta id={t.id} />
        </span>
      ))}
      <div className="psb-keys">
        <button type="button" className="psb-key psb-key--quiet" onClick={() => setPlan(true)}>
          Seats
        </button>
        <button type="button" className="psb-key" data-hide={out} disabled={you.things.length === 0} onClick={() => void move({ t: out ? 'hide' : 'show' })}>
          {out || you.things.length === 0 ? 'Hide it' : 'Take it out'}
        </button>
      </div>
      {plan ? (
        <div className="psb-plan" role="dialog" aria-label="Seats">
          <Seats
            view={view}
            you={me}
            onPick={(seat) => {
              setPlan(false);
              // Everyone's seats can be tapped, and everyone's close the same way. Only some roles do anything.
              if (you.left > 0) void move({ t: 'point', seat });
            }}
            label={(h) => `@${h}'s seat`}
          />
          <Peek you={you} />
          <button type="button" className="psb-key" onClick={() => setPlan(false)}>
            Back to the exam
          </button>
        </div>
      ) : null}
    </div>
  );
}

// ---- Before, after and watching ---------------------------------------------------------------------------

function Deal({ room, view, you }: { readonly room: Room; readonly view: View; readonly you: You }): ReactElement {
  const now = useServerNow(room.now, 250);
  const solves = HARDNESS.filter((h) => h <= you.brain).length;
  return (
    <div className="psb psb--card">
      <p className="psb-small">Put the phones down like this</p>
      <Seats view={view} you={room.you.handle} />
      <div className="psb-who">
        <Brain size={you.brain} />
        <p>
          You can do <b>{solves}</b> of {QUESTIONS} yourself.
        </p>
      </div>
      <Peek you={you} />
      <p className="psb-clock" role="timer" data-look="live">
        {left(view.endsAt - now)}
      </p>
    </div>
  );
}

function Vote({ room, view, you, move }: { readonly room: Room; readonly view: View; readonly you: You | null; readonly move: Move }): ReactElement {
  const now = useServerNow(room.now, 250);
  return (
    <div className="psb psb--card">
      <span className="psb-proctor">
        <Ta id={1} />
      </span>
      <p className="psb-small">{view.passed ? 'The row passed.' : 'The row failed.'}</p>
      <h2>Who snitched?</h2>
      <Seats view={view} you={room.you.handle} {...(you ? { mark: you.vote, onPick: (seat: number) => { feel('tap'); void move({ t: 'vote', seat }); }, label: (h: string) => `Vote for @${h}` } : {})} />
      <p className="psb-small">
        {view.votes} of {view.seats.length} voted
      </p>
      <p className="psb-clock" role="timer" data-look="live">
        {left(view.endsAt - now)}
      </p>
    </div>
  );
}

function Watching({ room, view }: { readonly room: Room; readonly view: View }): ReactElement {
  const now = useServerNow(room.now, 250);
  return (
    <div className="psb psb--card">
      <span className="psb-proctor">
        <Ta id={2} />
      </span>
      <h2>Exam in progress</h2>
      <Seats view={view} you={room.you.handle} />
      <p className="psb-clock" role="timer" data-look="live">
        {left(view.endsAt - now)}
      </p>
      <p className="psb-small">You&apos;re in the next one.</p>
    </div>
  );
}

export function PassbackScreen({ room, move }: { readonly room: Room; readonly move: (move: unknown) => Promise<string> }): ReactElement {
  const view = room.game?.view as View;
  const { you } = view;
  const screen = view.phase === 'vote' || view.phase === 'over' ? <Vote room={room} view={view} you={you} move={move} /> : !you ? <Watching room={room} view={view} /> : view.phase === 'ready' ? <Deal room={room} view={view} you={you} /> : <Desk room={room} view={view} you={you} move={move} />;
  return (
    <>
      <h1 className="psb-sr">Pass It Back</h1>
      {screen}
    </>
  );
}

/** The lobby afterwards: how it went, and who everybody was. */
export function PassbackEnding({ last }: { readonly last: NonNullable<Room['last']> }): ReactElement {
  const end = last.ending as party.exam.PassbackEnding | undefined;
  if (!end) return <></>;
  return (
    <section className="psb-end" data-passed={end.passed}>
      <h2>{end.passed ? 'The row passed' : end.calledOff ? 'Exam called off' : 'The row failed'}</h2>
      <ol className="psb-cards" style={{ '--cols': Math.ceil(end.sitters.length / 2) } as CSSProperties}>
        {end.sitters.map((s) => (
          <li key={s.handle} data-role={s.role} data-caught={s.caught}>
            <b className="psb-right">{s.caught ? 'Out' : s.right}</b>
            <span className="psb-seat-name"><Name of={`@${s.handle}`} /></span>
            <span className="psb-role">{ROLES[s.role].short}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}

