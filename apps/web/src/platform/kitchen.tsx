'use client';

// apps/web: Order Up on one phone (docs/KITCHEN.md §6). The phone is a station seen from above: the orders
// that landed on it at the top, the station in the middle with the neighbors along its edges, the counter
// under it, and what it keeps in stock along the bottom, nearest the thumb.
//
// The page works nothing out for itself. A tap or a flick is a request, and what lies on the counter is
// what the server last sent; the only things kept here are the taps of a job in hand and what is held.
import './kitchen.css';
import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactElement } from 'react';
import { party } from '@quad/core';
import { feel } from './feed-juice';
import { Bell, Bin, Flames, FoodArt, Plate, ProblemArt, StationSign, StationTop } from './kitchen-art';
import { Sprite } from './pixels';

const { COUNTER, DOUSE_TAPS, MADE_AT, MENU, SLOTS, WALKOUTS, WORK } = party.orderUp;
type KitchenView = party.orderUp.KitchenView;
type You = NonNullable<KitchenView['you']>;
type Food = party.orderUp.FoodView;
type Part = party.orderUp.Part;
type Station = party.orderUp.Station;
type Dish = party.orderUp.Dish;
type Way = party.Way;
type Move = party.orderUp.KitchenMove;

// ---- Words -------------------------------------------------------------------------------------------

export const STATION_NAMES: Readonly<Record<Station, string>> = { grill: 'grill', fryer: 'fryer', board: 'board', cold: 'freezer', drinks: 'drinks', window: 'window' };
const RAW: Readonly<Record<Part, string>> = { patty: 'patty', toast: 'bread', fries: 'potato', tenders: 'chicken', lettuce: 'lettuce', tomato: 'tomato', scoop: 'ice cream', soda: 'cup' };
const READY: Readonly<Record<Part, string>> = { patty: 'grilled patty', toast: 'toast', fries: 'fries', tenders: 'tenders', lettuce: 'chopped lettuce', tomato: 'sliced tomato', scoop: 'scoop', soda: 'soda' };
export const foodName = (f: Pick<Food, 'part' | 'state'>): string => (f.state === 'raw' ? RAW[f.part] : f.state === 'ready' ? READY[f.part] : f.part === 'soda' ? 'spilled soda' : `burnt ${RAW[f.part]}`);
/** What a station's owner does, said once, before the first round. */
const JOB: Readonly<Record<Station, string>> = { grill: 'Flip it in the green.', fryer: 'Lift it in the green.', board: 'Chop fast.', cold: 'Three scoops.', drinks: 'Stop it in the green.', window: 'Plate it. Ring it.' };
export const PROBLEM_LINES: Readonly<Record<party.orderUp.Problem, string>> = { fire: 'Something catches fire.', lights: 'The lights go out.', swap: 'Two stations trade places.', team: 'A whole team walks in.' };

// ---- Small rules of the page, tested on their own ------------------------------------------------------

/** Each thing keeps its spot on the counter until it leaves, so nothing slides out from under a thumb. Returns `have` itself when nothing changed. */
export function settle(have: ReadonlyArray<number | null>, ids: readonly number[]): ReadonlyArray<number | null> {
  const next = have.map((id) => (id !== null && ids.includes(id) ? id : null));
  for (const id of ids) {
    if (next.includes(id)) continue;
    const free = next.indexOf(null);
    if (free >= 0) next[free] = id;
  }
  return next.every((id, i) => id === have[i]) ? have : next;
}

/** A flick is this long, or this quick and a little shorter. */
export const FLICK_PX = 56;
export const QUICK_PX = 20;
export const QUICK_MS = 250;
const AIM: Readonly<Record<Way, readonly [number, number]>> = { up: [0, -1], right: [1, 0], down: [0, 1], left: [-1, 0] };

/** The edge a flick goes to: the nearest one somebody is past, within 60 degrees of the thumb. Null for a nudge or a flick at nobody. */
export function flickWay(dx: number, dy: number, ms: number, ways: readonly Way[]): Way | null {
  const far = Math.hypot(dx, dy);
  if (far < QUICK_PX || (far < FLICK_PX && ms > QUICK_MS)) return null;
  const aim = (w: Way): number => (AIM[w][0] * dx + AIM[w][1] * dy) / far;
  const best = [...ways].sort((a, b) => aim(b) - aim(a))[0];
  return best && aim(best) >= 0.5 ? best : null;
}

/** What one tap on a thing on the counter does here. `hold` picks it up, to be sent off an edge or into the bin. */
export function tapMove(you: Pick<You, 'stations' | 'tool' | 'plate' | 'fire'>, food: Food): { readonly t: 'put' | 'plate' | 'hold' } {
  const station = MADE_AT[food.part];
  if (food.state === 'raw' && you.stations.includes(station) && you.fire !== station && you.tool.filter((f) => MADE_AT[f.part] === station).length < SLOTS[station]) return { t: 'put' };
  if (food.state === 'ready' && you.stations.includes('window') && you.plate.length < SLOTS.window) return { t: 'plate' };
  return { t: 'hold' };
}

/** How a timed job stands: too soon to take, right, or too late. */
export function stage(part: Part, spent: number): 'early' | 'now' | 'late' {
  const work = WORK[MADE_AT[part] as Exclude<Station, 'window'>];
  if (work.kind !== 'timed') return 'now';
  return spent < work.from ? 'early' : spent <= work.to ? 'now' : 'late';
}

type Spot = 'orders' | 'tool' | 'counter' | 'crates';
export interface Hint {
  readonly at: Spot;
  readonly text: string;
}

/**
 * The one short line, beside the thing to touch. Round one teaches the job in hand; after that a line
 * shows only when something is wrong.
 */
export function hintFor(view: KitchenView): Hint | null {
  const you = view.you;
  if (!you || view.phase !== 'cook') return null;
  if (you.fire) return { at: 'tool', text: 'Tap it out!' };
  if (you.counter.length >= COUNTER) return { at: 'counter', text: 'Full. Nothing can land.' };
  if (you.counter.some((f) => f.state === 'burnt')) return { at: 'crates', text: 'Ruined. Drop it in the bin.' };
  if (view.round > 1) return null;
  const working = you.tool[0];
  if (working) {
    const station = MADE_AT[working.part] as Exclude<Station, 'window'>;
    return { at: 'tool', text: WORK[station].kind === 'timed' ? 'Tap it in the green.' : station === 'board' ? 'Tap to chop.' : 'Tap to scoop.' };
  }
  const window = you.stations.includes('window');
  const mine = you.counter.find((f) => tapMove(you, f).t !== 'hold');
  if (mine) return { at: 'counter', text: mine.state === 'raw' ? 'Tap it to start.' : 'Tap it onto the plate.' };
  if (window && you.plate.length > 1) return { at: 'tool', text: 'All there? Ring it.' };
  const loose = you.counter[0];
  if (loose) {
    const to = loose.state === 'raw' ? MADE_AT[loose.part] : 'window';
    const next = you.edges.some((e) => e.stations.includes(to));
    return { at: 'counter', text: next ? `Flick it to the ${STATION_NAMES[to]}.` : `Pass it on. The ${STATION_NAMES[to]} needs it.` };
  }
  if (you.orders.length) return { at: 'orders', text: 'Only you see this. Shout it.' };
  if (you.crates.length) return { at: 'crates', text: 'Somebody needs this. Tap one.' };
  return { at: 'tool', text: 'Ask what was ordered.' };
}

/** What just happened, in the words of the phone it is shown on. */
export function newsFor(view: KitchenView, moved: boolean): { readonly text: string; readonly good: boolean } | null {
  const said = view.said;
  if (!said) return null;
  switch (said.kind) {
    case 'served':
      return { text: `${said.dish} +${said.points}`, good: true };
    case 'walkout':
      return { text: `${said.dish} walked out`, good: false };
    case 'fire':
      return { text: view.you?.fire ? `Your ${STATION_NAMES[view.you.fire]} is on fire!` : 'Fire!', good: false };
    case 'lights':
      return { text: 'Lights out!', good: false };
    case 'swap':
      return { text: moved && view.you ? `You're on the ${view.you.stations.map((s) => STATION_NAMES[s]).join(' and ')} now` : 'Two stations traded', good: false };
    case 'team':
      return { text: 'A whole team walked in', good: false };
  }
}

export function clock(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

// ---- The server's clock ----------------------------------------------------------------------------------

/** The server's time, ten times a second. The quickest frame seen is the nearest to the truth. */
function useServerNow(stamp: number): number {
  const ahead = useRef<number | null>(null);
  const [now, setNow] = useState(stamp);
  useEffect(() => {
    const off = Date.now() - stamp;
    if (ahead.current === null || off < ahead.current) ahead.current = off;
  }, [stamp]);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now() - (ahead.current ?? 0)), 100);
    return () => clearInterval(t);
  }, []);
  return Math.max(now, stamp);
}

// ---- Parts of the phone ------------------------------------------------------------------------------------

function Ticket({ order, now }: { readonly order: You['orders'][number]; readonly now: number }): ReactElement {
  const left = Math.max(0, Math.min(1, (order.until - now) / (order.until - order.at)));
  return (
    <li className="kt-ticket" data-late={left < 0.3}>
      <b>{order.dish}</b>
      <span className="kt-parts">
        {MENU[order.dish].map((p) => (
          <FoodArt key={p} part={p} state="ready" />
        ))}
      </span>
      <span className="kt-wait" data-look="live" style={{ '--left': left } as CSSProperties} />
      <span className="kt-sr">{MENU[order.dish].map((p) => READY[p]).join(', ')}</span>
    </li>
  );
}

function Gauge({ part, spent }: { readonly part: Part; readonly spent: number }): ReactElement | null {
  const work = WORK[MADE_AT[part] as Exclude<Station, 'window'>];
  if (work.kind !== 'timed') return null;
  const whole = work.to * 1.15;
  const at = (ms: number): string => `${Math.min(100, (ms / whole) * 100)}%`;
  return (
    <span className="kt-gauge" data-look="live" style={{ '--from': at(work.from), '--to': at(work.to), '--at': at(spent) } as CSSProperties}>
      <i />
    </span>
  );
}

/** Where the thumb let go: one of the page's own drop spots, read from what is under it. */
function dropAt(x: number, y: number): string | null {
  for (const el of document.elementsFromPoint(x, y)) {
    const spot = el.closest<HTMLElement>('[data-drop]')?.dataset['drop'];
    if (spot) return spot;
  }
  return null;
}

interface ChipProps {
  readonly food: Food;
  readonly now: number;
  readonly held: boolean;
  readonly leaving: Way | null;
  readonly ways: readonly Way[];
  readonly onTap: () => void;
  readonly onThrow: (way: Way) => void;
  readonly onDrop: (spot: string) => boolean;
  readonly onLift: (up: boolean) => void;
}

/** One thing on the counter: tap it, flick it, drag it, or send it with the arrow keys. */
function Chip({ food, now, held, leaving, ways, onTap, onThrow, onDrop, onLift }: ChipProps): ReactElement {
  const from = useRef<{ readonly x: number; readonly y: number; readonly t: number; moved: boolean } | null>(null);
  const swallow = useRef(false);
  const fresh = food.flew && now - food.flew.at < 1_500 ? food.flew : null;

  const down = (e: PointerEvent<HTMLButtonElement>): void => {
    if (e.button !== 0 || from.current) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    from.current = { x: e.clientX, y: e.clientY, t: e.timeStamp, moved: false };
    swallow.current = false;
  };
  const drag = (e: PointerEvent<HTMLButtonElement>): void => {
    const start = from.current;
    if (!start) return;
    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;
    if (!start.moved && Math.hypot(dx, dy) < 8) return;
    if (!start.moved) onLift(true);
    start.moved = true;
    e.currentTarget.style.translate = `${dx}px ${dy}px`;
    e.currentTarget.dataset['drag'] = '';
  };
  const letGo = (e: PointerEvent<HTMLButtonElement>, sent: boolean): void => {
    const start = from.current;
    from.current = null;
    e.currentTarget.style.translate = '';
    delete e.currentTarget.dataset['drag'];
    if (!start?.moved) return;
    onLift(false);
    swallow.current = true;
    if (!sent) return;
    const spot = dropAt(e.clientX, e.clientY);
    if (spot && onDrop(spot)) return;
    const way = flickWay(e.clientX - start.x, e.clientY - start.y, e.timeStamp - start.t, ways);
    if (way) onThrow(way);
  };
  const key = (e: KeyboardEvent): void => {
    const way = ({ ArrowUp: 'up', ArrowRight: 'right', ArrowDown: 'down', ArrowLeft: 'left' } as const)[e.key];
    if (way && ways.includes(way)) onThrow(way);
    else if (e.key === 'Delete' || e.key === 'Backspace') onDrop('bin');
    else if (!way) return;
    e.preventDefault();
  };
  return (
    <button
      type="button"
      className="kt-chip"
      data-state={food.state}
      data-held={held}
      {...(leaving ? { 'data-leaving': leaving } : fresh ? { 'data-in': fresh.by, 'data-back': !!fresh.back } : {})}
      aria-label={foodName(food)}
      aria-pressed={held}
      onClick={() => {
        if (swallow.current) swallow.current = false;
        else onTap();
      }}
      onPointerDown={down}
      onPointerMove={drag}
      onPointerUp={(e) => letGo(e, true)}
      onPointerCancel={(e) => letGo(e, false)}
      onKeyDown={key}
    >
      <FoodArt part={food.part} state={food.state} />
    </button>
  );
}

function Hud({ view, now, news }: { readonly view: KitchenView; readonly now: number; readonly news: ReturnType<typeof newsFor> }): ReactElement {
  return (
    <header className="kt-hud" data-news={news !== null}>
      <span className="kt-score" aria-label={`${view.score} points`} data-look="live">
        {view.score}
      </span>
      <span className="kt-walkouts" role="img" aria-label={`${view.walkouts} of ${WALKOUTS} walkouts`}>
        {Array.from({ length: WALKOUTS }, (_, i) => (
          <Sprite key={i} name="cross" size={16} className={i < view.walkouts ? 'kt-strike' : 'kt-strike kt-strike--none'} />
        ))}
      </span>
      <span className="kt-clock" data-look="live">
        {view.phase === 'cook' ? clock(view.endsAt - now) : `${view.round}/${party.orderUp.ROUNDS}`}
      </span>
      {news ? (
        <p className="kt-news" data-good={news.good} role="status">
          {news.text}
        </p>
      ) : null}
    </header>
  );
}

/** The plate over the kitchen before a round, and after one. */
function Call({ view }: { readonly view: KitchenView }): ReactElement | null {
  const you = view.you;
  if (view.phase === 'ready')
    return (
      <div className="kt-call" role="status">
        {you ? (
          <>
            <span className="kt-call-signs">
              {you.stations.map((s) => (
                <StationSign key={s} station={s} />
              ))}
            </span>
            <h2>{you.stations.map((s) => STATION_NAMES[s]).join(' + ')}</h2>
            <p>{you.stations.map((s) => JOB[s]).join(' ')}</p>
          </>
        ) : (
          <h2>Round {view.round}</h2>
        )}
      </div>
    );
  if (view.phase !== 'rest') return null;
  const next = party.orderUp.PROBLEMS[view.round - 1];
  return (
    <div className="kt-call" role="status">
      {next ? <ProblemArt problem={next} /> : null}
      <h2>{view.served} served</h2>
      {next ? <p>Next: {PROBLEM_LINES[next].charAt(0).toLowerCase() + PROBLEM_LINES[next].slice(1)}</p> : null}
    </div>
  );
}

// ---- The screen --------------------------------------------------------------------------------------------

const NOTE_MS = 1_600;
const NEWS_MS = 2_400;
const nobody: ReadonlyArray<number | null> = Array.from({ length: COUNTER }, () => null);

export function KitchenScreen({ room, move }: { readonly room: party.RoomView; readonly move: (move: unknown) => Promise<string> }): ReactElement {
  const view = room.game?.view as KitchenView;
  const now = useServerNow(room.now);
  const { you, said } = view;
  const root = useRef<HTMLDivElement>(null);

  const [spots, setSpots] = useState(nobody);
  const [held, setHeld] = useState<number | null>(null);
  const [lifted, setLifted] = useState(false);
  const [leaving, setLeaving] = useState<Readonly<Record<number, Way>>>({});
  const [taps, setTaps] = useState<Readonly<Record<number, number>>>({});
  const [doused, setDoused] = useState(0);
  const [note, setNote] = useState<(Hint & { readonly until: number }) | null>(null);
  const busy = useRef(new Set<number>());

  // What the last picture said, so a new word is noticed once and a swap can be told from a stranger's.
  const standing = you?.stations.join() ?? '';
  const [heard, setHeard] = useState({ n: said?.n ?? 0, at: 0, standing, moved: false });
  if ((said?.n ?? 0) !== heard.n || standing !== heard.standing) setHeard({ n: said?.n ?? 0, at: (said?.n ?? 0) === heard.n ? heard.at : now, standing, moved: standing !== heard.standing });
  const settled = settle(spots, you?.counter.map((f) => f.id) ?? []);
  if (settled !== spots) setSpots(settled);
  if (doused && !you?.fire) setDoused(0);
  if (held !== null && !you?.counter.some((f) => f.id === held)) setHeld(null);

  const news = now - heard.at < NEWS_MS ? newsFor(view, heard.moved) : null;
  const n = said?.n ?? 0;
  const kind = said?.kind;
  const last = useRef(n);
  useEffect(() => {
    if (last.current === n) return;
    last.current = n;
    feel(kind === 'served' ? 'mark' : 'wrong');
  }, [n, kind]);
  const catches = Math.max(0, ...(you?.counter.map((f) => f.flew?.at ?? 0) ?? []));
  const caught = useRef(catches);
  useEffect(() => {
    if (catches > caught.current) feel('turn');
    caught.current = Math.max(caught.current, catches);
  }, [catches]);

  const tell = (at: Spot, text: string): void => setNote({ at, text, until: now + NOTE_MS });
  /** One request for one thing at a time: a second tap while the first is on its way does nothing. */
  const send = async (id: number, m: Move, refused?: Hint): Promise<void> => {
    if (busy.current.has(id)) return;
    busy.current.add(id);
    const no = await move(m);
    busy.current.delete(id);
    if (no && refused) {
      feel('wrong');
      tell(refused.at, refused.text);
    }
  };

  const food = (id: number | null): Food | undefined => you?.counter.find((f) => f.id === id);
  const fling = (id: number, way: Way): void => {
    if (busy.current.has(id) || !you?.edges.some((e) => e.way === way)) return;
    feel('tap');
    setHeld(null);
    setLeaving((l) => ({ ...l, [id]: way }));
    void send(id, { t: 'throw', id, way }).then(() => setLeaving((l) => Object.fromEntries(Object.entries(l).filter(([k]) => Number(k) !== id))));
  };
  const toBin = (id: number): void => {
    feel('tap');
    void send(id, { t: 'bin', id });
  };
  const tap = (f: Food): void => {
    if (!you) return;
    feel('tap');
    const { t } = tapMove(you, f);
    if (t === 'hold') setHeld((h) => (h === f.id ? null : f.id));
    else void send(f.id, { t, id: f.id });
  };
  const drop = (f: Food, spot: string): boolean => {
    if (spot === 'bin') {
      toBin(f.id);
      return true;
    }
    if (spot === 'tool' && you && tapMove(you, f).t !== 'hold') {
      tap(f);
      return true;
    }
    const way = party.WAYS.find((w) => spot === `way:${w}`);
    if (way) fling(f.id, way);
    return !!way;
  };
  const workOn = (f: Food): void => {
    if (!you) return;
    const station = MADE_AT[f.part] as Exclude<Station, 'window'>;
    const work = WORK[station];
    const spent = now - (f.since ?? now);
    if (work.kind === 'timed') {
      if (f.state === 'raw' && stage(f.part, spent) === 'early') return tell('tool', 'Not yet.');
    } else if (f.state === 'raw') {
      const done = (taps[f.id] ?? 0) + 1;
      setTaps((all) => ({ ...all, [f.id]: done }));
      feel('tap');
      if (done < work.taps || spent < work.min) return undefined;
    }
    if (you.counter.length >= COUNTER) return tell('counter', 'Full. Make room first.');
    feel(f.state === 'raw' && stage(f.part, spent) === 'now' ? 'right' : 'wrong');
    void send(f.id, { t: 'take', id: f.id });
    return undefined;
  };
  const douse = (): void => {
    feel('tap');
    setDoused(doused + 1);
    if (doused + 1 >= DOUSE_TAPS) void send(-1, { t: 'douse' });
  };

  const dark = view.phase === 'cook' && now < view.lightsUntil;
  /** In the dark there is one light, and it is where the thumb or the focus is. */
  const shine = (x: number, y: number): void => {
    const box = root.current?.getBoundingClientRect();
    if (!box) return;
    root.current?.style.setProperty('--lx', `${x - box.left}px`);
    root.current?.style.setProperty('--ly', `${y - box.top}px`);
  };

  const cooking = view.phase === 'cook';
  const hint = note && note.until > now ? note : hintFor(view);
  const tag = (at: Spot): ReactElement | null =>
    hint?.at === at ? (
      <p className="kt-hint" role="status">
        {hint.text}
      </p>
    ) : null;

  if (!you)
    return (
      <div className="kt" data-watching="">
        <h1 className="kt-sr">Order Up</h1>
        <Hud view={view} now={now} news={news} />
        <div className="kt-watch">
          <StationTop station="window" />
          <Plate />
          {said?.kind === 'served' ? (
            <span className="kt-parts kt-last">
              {MENU[said.dish].map((p) => (
                <FoodArt key={p} part={p} state="ready" />
              ))}
            </span>
          ) : null}
          <Call view={view} />
        </div>
        <p className="kt-next">You&apos;re in the next one.</p>
      </div>
    );

  const ways = you.edges.map((e) => e.way);
  const aiming = held !== null || lifted;
  return (
    <div
      className="kt"
      ref={root}
      data-dark={dark}
      onPointerDown={(e) => shine(e.clientX, e.clientY)}
      onPointerMove={(e) => shine(e.clientX, e.clientY)}
      onFocus={(e) => {
        const box = (e.target as HTMLElement).getBoundingClientRect();
        shine(box.left + box.width / 2, box.top + box.height / 2);
      }}
    >
      <h1 className="kt-sr">Order Up</h1>
      <Hud view={view} now={now} news={news} />

      <section className="kt-rail" aria-label="Orders on your phone">
        <ul data-many={you.orders.length > 3}>
          {you.orders.map((o) => (
            <Ticket key={o.id} order={o} now={now} />
          ))}
        </ul>
        {you.orders.length || !cooking ? null : <p className="kt-none">{you.stations.includes('window') ? 'They have the orders' : 'No orders here'}</p>}
        {tag('orders')}
      </section>

      <section className="kt-floor" data-ways={ways.join(' ')}>
        {you.edges.map((e) => (
          <button
            key={e.way}
            type="button"
            className="kt-edge"
            data-way={e.way}
            data-hot={aiming}
            data-asleep={e.dark}
            data-drop={`way:${e.way}`}
            aria-disabled={held === null}
            aria-label={`${food(held) ? `Send the ${foodName(food(held) as Food)} to` : 'Next to you:'} @${e.handle}, ${e.stations.map((s) => STATION_NAMES[s]).join(' and ')}${e.dark ? ', phone asleep' : ''}`}
            onClick={() => (held === null ? undefined : fling(held, e.way))}
          >
            <Sprite name="up" size={18} className="kt-arrow" />
            <span className="kt-edge-signs">
              {e.stations.map((s) => (
                <StationSign key={s} station={s} />
              ))}
            </span>
            <b>{e.stations.map((s) => STATION_NAMES[s]).join(' ')}</b>
            <small>{e.dark ? 'asleep' : `@${e.handle}`}</small>
          </button>
        ))}

        <div className="kt-station" data-drop="tool">
          {you.stations.map((station) => {
            const on = you.tool.filter((f) => MADE_AT[f.part] === station);
            return (
              <div key={station} className="kt-tool" data-station={station}>
                <StationTop station={station} />
                {station === 'window' ? (
                  <>
                    <div className="kt-plate">
                      <Plate />
                      {you.plate.map((f, i) => (
                        <button key={f.id} type="button" className="kt-on-plate" data-i={`${you.plate.length}${i}`} aria-label={`Take the ${foodName(f)} off the plate`} onClick={() => void send(f.id, { t: 'unplate', id: f.id })}>
                          <FoodArt part={f.part} state={f.state} />
                        </button>
                      ))}
                    </div>
                    <button type="button" className="kt-bell" disabled={!cooking || you.plate.length === 0} aria-label="Ring the bell" onClick={() => void send(-2, { t: 'ring' }, { at: 'tool', text: 'Nobody ordered that.' })}>
                      <Bell />
                    </button>
                  </>
                ) : (
                  Array.from({ length: SLOTS[station] }, (_, i) => {
                    const f = on[i];
                    if (!f) return <span key={`none-${i}`} className="kt-slot" aria-hidden="true" />;
                    const spent = now - (f.since ?? now);
                    const work = WORK[station];
                    const at = f.state === 'burnt' ? 'late' : stage(f.part, spent);
                    const shown = at === 'late' && work.kind === 'timed' ? 'burnt' : f.state;
                    return (
                      <button key={f.id} type="button" className="kt-slot kt-work" data-at={work.kind === 'timed' ? at : 'taps'} data-hit={(taps[f.id] ?? 0) % 2} aria-label={`${foodName({ part: f.part, state: shown })}, ${work.kind === 'taps' ? `${Math.max(0, work.taps - (taps[f.id] ?? 0))} taps left` : at === 'early' ? 'not yet' : at === 'now' ? 'now' : 'too late'}`} onClick={() => workOn(f)}>
                        <FoodArt part={f.part} state={shown} />
                        {shown === 'burnt' ? null : <Gauge part={f.part} spent={spent} />}
                        {work.kind === 'taps' ? (
                          <span className="kt-taps" aria-hidden="true">
                            {Array.from({ length: work.taps }, (_, t) => (
                              <i key={t} data-done={t < (taps[f.id] ?? 0)} />
                            ))}
                          </span>
                        ) : null}
                      </button>
                    );
                  })
                )}
                {you.fire === station ? (
                  <button type="button" className="kt-fire" aria-label={`Put the fire out, ${Math.max(0, DOUSE_TAPS - doused)} taps`} style={{ '--burn': Math.max(0.35, 1 - doused / DOUSE_TAPS) } as CSSProperties} onClick={douse}>
                    <Flames />
                  </button>
                ) : null}
              </div>
            );
          })}
          {tag('tool')}
        </div>
      </section>

      <section className="kt-counter" aria-label="Your counter" data-full={you.counter.length >= COUNTER}>
        {settled.map((id, i) => {
          const f = food(id);
          return (
            <div key={i} className="kt-spot">
              {f ? <Chip key={`${f.id}-${f.flew?.at ?? 0}`} food={f} now={now} held={held === f.id} leaving={leaving[f.id] ?? null} ways={ways} onTap={() => tap(f)} onThrow={(way) => fling(f.id, way)} onDrop={(spot) => drop(f, spot)} onLift={setLifted} /> : null}
            </div>
          );
        })}
        {tag('counter')}
      </section>

      <section className="kt-stock" aria-label="In stock here">
        {you.crates.map((p) => (
          <button key={p} type="button" className="kt-crate" disabled={!cooking} onClick={() => (you.counter.length >= COUNTER ? tell('counter', 'Full. Make room first.') : (feel('tap'), void send(-10 - party.orderUp.PARTS.indexOf(p), { t: 'grab', part: p })))}>
            <FoodArt part={p} state="raw" />
            <b>{RAW[p]}</b>
          </button>
        ))}
        <button type="button" className="kt-crate kt-bin" data-drop="bin" data-hot={aiming} aria-disabled={held === null} aria-label={food(held) ? `Bin the ${foodName(food(held) as Food)}` : 'Bin'} onClick={() => (held === null ? undefined : toBin(held))}>
          <Bin />
          <b>bin</b>
        </button>
        {tag('crates')}
      </section>

      {dark ? <div className="kt-night" aria-hidden="true" /> : null}
      <Call view={view} />
    </div>
  );
}

// ---- After the night --------------------------------------------------------------------------------------------

/** What the lobby shows when the kitchen has closed: one score for everyone, and the orders that got away. */
export function KitchenEnding({ last }: { readonly last: NonNullable<party.RoomView['last']> }): ReactElement {
  const end = last.ending as party.orderUp.KitchenEnding | undefined;
  const score = last.results[0]?.score ?? 0;
  const lost: readonly Dish[] = end?.walked ?? [];
  return (
    <section className="kt-end" aria-label="How the night went">
      <b className="kt-end-score">{score}</b>
      <p>{!end ? 'Order Up' : end.closed ? `Closed in round ${end.round}. ${lost.length} walked out.` : `All ${end.round} rounds. ${end.served} served.`}</p>
      {lost.length ? (
        <ul>
          {lost.map((dish, i) => (
            <li key={i}>
              <span className="kt-parts">
                {MENU[dish].map((p) => (
                  <FoodArt key={p} part={p} state="ready" />
                ))}
              </span>
              <b>{dish}</b>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
