'use client';

// apps/web — the room (docs/ROOM.md). Art first (docs/DESIGN.md): the room is the whole screen, like a
// game board, and what a player presses floats over it: a dock of keys along the bottom, one row of
// things to choose from in its place when a key opens one, and the tickets at the top. A piece chosen
// from the row lands in the room at once, picked: it is slid, nudged, turned and locked where it is.
// One from the shop is tried the same way, in the room, before it is bought (§5a). Every change is the
// server's to accept: the page asks, then draws what comes back.
import './room.css';
import { useEffect, useRef, useState, type ReactElement, type ReactNode } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { room as rules } from '@quad/core';
import { identicon } from '@/og/mark';
import { api, useApi } from './api';
import { useOpening } from './motion';
import { bleed, feel } from './native';
import { HereSheet, PlaceAct, PlaceStrip, type PlacesProps } from './room-places';
import { Avatar, ItemArt, Sprite } from './pixels';
import { usePlayer } from './player';
import { HallPicker } from './room-hall';
import { Dock, DoorStrip, GrowStrip, KeptDock, KeptStrip, OwnDock, PaintStrip, PieceDock, PiecesStrip, Pins, PinsStrip, STAMP_INK, StampDock, StampsStrip, StepKeys, VisitDock, growLine, weekLine } from './room-keys';
import { LAPTOP_ON, type PlaceId } from './room-doors';
import { Scene } from './room-scene';
import { SignInLink, Tickets, roomStyle } from './ui';

const day = (iso: string): string => new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });

const HOW: Readonly<Record<rules.How, string>> = { purchase: 'From the shop', reward: 'Earned', grant: 'A gift', creator: 'Made by you', drop: 'A drop', starter: 'Came with the room', party: 'A party favor' };

/** Where a piece came from, in one line: the day, and the drop, shop or game behind it. */
export function historyLine(item: Pick<rules.RoomItem, 'got' | 'how' | 'from'>): string {
  if (!item.got || !item.how) return ''; // someone else's piece: its history is theirs
  const how = item.how === 'drop' && item.from ? `${item.from.name}, ${item.from.place}` : item.how === 'party' && item.from ? `${item.from.name} favor` : HOW[item.how];
  return `${day(item.got)} · ${how}`;
}

/** What the owner has that is not in the room yet, in the order the tray shows it. */
export function trayOf(view: Pick<rules.RoomView, 'items' | 'standing'>): rules.RoomItem[] {
  const standing = new Set(view.standing.map((s) => s.itemId));
  const order = ['furniture', 'wall', 'collectible'];
  return view.items.filter((i) => order.includes(i.kind) && !standing.has(i.id)).sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind));
}

/** Whether the piece picked is one that stands here. Tapped while it was being put away, it is picked and gone, and a hand with nothing in it keeps no door shut (§13). */
export const handFull = (standing: readonly { readonly itemId: string }[], picked: string | null): boolean => picked !== null && standing.some((s) => s.itemId === picked);

/**
 * The line over the keys when nothing is picked, or '' when there is nothing a player needs told. The
 * room explains itself; a line is for what the drawing cannot say.
 */
export function roomLine(view: Pick<rules.RoomView, 'keptOn' | 'mine' | 'myStamp' | 'own'>, firstVisit: boolean): string {
  if (view.keptOn) return `As it stood on ${day(view.keptOn)}.`;
  if (!view.mine) return view.myStamp === undefined ? 'Looking in as staff.' : '';
  if (firstVisit) return 'Place your first piece.';
  if (view.own?.party?.favor.given) return `${view.own.party.name} favor: ${view.own.party.favor.name}. It is in your pieces.`;
  return '';
}

/**
 * Where a piece chosen from the row lands: as near as it can be to the tile that was tapped, its middle
 * on that tile, or to the middle of the floor when none was. A tile at the edge of the room takes a
 * piece wider than one tile, which then stands against the wall. A wall piece hangs over that tile, at
 * the height of the window; a pin takes the first slot of the corkboard. Null when there is no room.
 */
export function landing(view: Pick<rules.RoomView, 'layout' | 'standing'>, item: Pick<rules.RoomItem, 'id' | 'kind' | 'art'>, target: rules.Spot | null): rules.Spot | null {
  const piece = rules.pieceAt(item);
  if (!piece) return null;
  const others = view.standing.filter((s) => s.itemId !== item.id);
  if (item.kind !== 'furniture' && item.kind !== 'wall') return rules.firstFree(view.layout, others, piece);
  const tile = target?.surface === 'floor' ? target : null;
  // The floor first; up on the loft, in a room that has one, only when the floor is full.
  const surfaces: readonly rules.Surface[] = item.kind === 'wall' ? ['wall'] : view.layout.loft ? ['floor', 'loft'] : ['floor'];
  for (const surface of surfaces) {
    const grid = rules.gridOf(surface, view.layout);
    const middle = { x: tile ? tile.x + 0.5 : grid.w / 2, y: surface === 'wall' ? 1 : tile ? tile.y + 0.5 : grid.h / 2 };
    const want: rules.Spot = { surface, x: rules.snap(middle.x - piece.w / 2), y: rules.snap(middle.y - piece.h / 2) };
    const spot = rules.nearestFit(view.layout, others, piece, want, Math.max(grid.w, grid.h));
    if (spot) return spot;
  }
  return null;
}

/** Where a piece is put, and which way it faces there. */
export type Placed = rules.Spot & { readonly turn: rules.Turn };

/**
 * A move the page shows before the server has answered it. `settled` is the room as the page had it
 * when the server took the move: the next reading of the room has the move in it, and the page stops
 * showing its own. Null while the move is on its way.
 */
interface Shift {
  readonly spot: Placed;
  readonly settled: rules.RoomResponse | null;
}

/** A room with its owner's moves made in it: each piece where it was put and facing as it was turned, a piece from the tray standing where it was set down. */
export function withMoves<T extends Pick<rules.RoomView, 'standing' | 'items'>>(view: T, moves: ReadonlyMap<string, Placed>): T {
  if (moves.size === 0) return view;
  const byId = new Map(view.items.map((i) => [i.id, i]));
  const put = (itemId: string, spot: Placed): rules.Standing | null => {
    const item = byId.get(itemId);
    const size = item ? rules.pieceAt(item, spot.turn) : null;
    return size ? { itemId, surface: spot.surface, x: spot.x, y: spot.y, turn: spot.turn, w: size.w, h: size.h } : null;
  };
  const standing = view.standing.map((s) => {
    const to = moves.get(s.itemId);
    return (to && put(s.itemId, to)) || s;
  });
  for (const [itemId, to] of moves) {
    const fresh = view.standing.some((s) => s.itemId === itemId) ? null : put(itemId, to);
    if (fresh) standing.push(fresh);
  }
  return { ...view, standing };
}


/** Something from the shop, being tried in the room: a piece where it would stand, or a floor or wallpaper (`spot` null). Nothing is bought and nobody else sees it. */
export interface Trial {
  readonly item: rules.ForSale;
  readonly spot: Placed | null;
  /** Names the purchase, should there be one, so a lost answer or a second tap never charges twice. */
  readonly key: string;
  /** Asked to be bought and not yet known to stand where it was tried. */
  readonly buying?: boolean;
}

/**
 * What the trial is in the room as it reads now. `sale`: still the shop's. `held`: theirs, but the
 * answer to buying it or setting it down never came, so it stays in hand where it was until it is
 * locked. Null: it is a piece like the others.
 */
export function trialState(view: Pick<rules.RoomView, 'standing' | 'items'>, { item, spot, buying }: Pick<Trial, 'item' | 'spot' | 'buying'>): 'sale' | 'held' | null {
  if (!view.items.some((i) => i.id === item.id)) return 'sale';
  return buying && spot && !view.standing.some((s) => s.itemId === item.id) ? 'held' : null;
}

/**
 * What the room opens with when the shop's page sent something to be seen in it. A piece still for sale
 * is tried where it would land; one that is theirs and not standing yet is in hand there until it is
 * locked, so following a link never moves anything; one that stands is picked. A paint opens its row.
 */
export function arriving(view: Pick<rules.RoomView, 'layout' | 'standing' | 'items'>, forSale: readonly rules.ForSale[], id: string): { readonly pick?: string; readonly trial?: Omit<Trial, 'key'>; readonly open?: 'pieces' | 'paint'; readonly note?: string } {
  if (view.standing.some((s) => s.itemId === id)) return { pick: id };
  const own = view.items.find((i) => i.id === id);
  const item = own ? { ...own, price: 0 } : forSale.find((i) => i.id === id);
  if (!item) return { open: 'pieces' };
  if (item.art.type === 'pattern') return { open: 'paint', ...(own ? {} : { trial: { item, spot: null } }) };
  const fit = landing(view, item, null);
  if (!fit) return { note: 'No room for it. Put a piece away first.' };
  return { trial: { item, spot: { ...fit, turn: 0 }, ...(own ? { buying: true } : {}) } };
}

/** A room with what is being tried in it. */
export function withTrial<T extends Pick<rules.RoomView, 'standing' | 'items' | 'floor' | 'wallpaper'>>(view: T, { item, spot }: Pick<Trial, 'item' | 'spot'>): T {
  if (!spot) return item.art.type === 'pattern' ? { ...view, [item.kind === 'floor' ? 'floor' : 'wallpaper']: item.art } : view;
  const size = rules.pieceAt(item, spot.turn);
  if (!size) return view;
  return { ...view, items: view.items.some((i) => i.id === item.id) ? view.items : [...view.items, item], standing: [...view.standing, { itemId: item.id, surface: spot.surface, x: spot.x, y: spot.y, turn: spot.turn, w: size.w, h: size.h }] };
}

/** What a player has to know before buying what they are trying: what it leaves them with, or how far off it is; and, until it is asked for, whether it is about to leave the shop. */
export function trialLine(item: Pick<rules.ForSale, 'price' | 'left' | 'until'>, tickets: number, sure: boolean): string {
  const n = (amount: number): string => amount.toLocaleString('en-US');
  if (item.price > tickets) return `You need ${n(item.price - tickets)} more ${item.price - tickets === 1 ? 'ticket' : 'tickets'}.`;
  if (sure) return `You have ${n(tickets)}. After, ${n(tickets - item.price)}.`;
  if (item.left !== undefined) return `${n(item.left)} left`;
  return item.until ? `In the shop until ${day(item.until.slice(0, 10))}` : '';
}

/** A piece on its way somewhere: a move the server has not been asked for yet. */
export interface Move {
  readonly itemId: string;
  readonly spot: Placed;
}

/**
 * The moves still to send, with one more. They are sent in the order they were made, because a piece
 * may be put where another has just left. Only a run of moves of one piece is cut to its last: a slide
 * that is still being adjusted is one request, not ten.
 */
export function lineUp(waiting: readonly Move[], next: Move): Move[] {
  const last = waiting.at(-1);
  return [...(last?.itemId === next.itemId ? waiting.slice(0, -1) : waiting), next];
}

type StripName = 'hall' | 'pieces' | 'paint' | 'door' | 'grow' | 'pins' | 'stamps' | 'kept' | 'place' | 'here';

/** A door drawn shut, for a room that is not open to you (or to anyone yet). */
function Door({ mark }: { readonly mark: ReactNode }): ReactElement {
  return (
    <div className="rm-door" aria-hidden="true">
      <span className="rm-door-leaf">
        <span className="rm-door-plate">{mark}</span>
        <span className="rm-door-knob" />
      </span>
      <span className="rm-door-light" />
    </div>
  );
}

function Shut({ title, line, mark, children }: { readonly title: string; readonly line: string; readonly mark: ReactNode; readonly children?: ReactNode }): ReactElement {
  return (
    <section className="rm-shut" data-state="shut">
      <Door mark={mark} />
      <h1 className="rm-name" {...(title.length > 14 ? { 'data-long': '' } : {})}>
        {title}
      </h1>
      <p className="rm-line">{line}</p>
      {children}
      <div className="rm-bottom">
        <Dock name={title} keys={[]} leave />
      </div>
    </section>
  );
}

/**
 * A room's door to someone who is not signed in. A friend's link is how a new player arrives, so it
 * says whose room this is, with the mark their link's picture has (`og/cards.tsx`). `name` is read off
 * the address and nothing else: whether anyone lives here is not said until they sign in.
 */
export function Knock({ handle, name }: { readonly handle?: string | undefined; readonly name?: string | undefined }): ReactElement {
  const theirs = Boolean(name);
  const title = !handle ? 'Your room' : theirs ? `@${name}'s room` : 'A dorm room';
  const line = !handle ? 'A dorm room that is yours for four years.' : theirs ? 'Sign in to see how they set it up.' : 'Sign in to see inside.';
  return (
    <Shut title={title} line={line} mark={name ? <span className="rm-door-mark"><ItemArt art={identicon(name)} /></span> : <Sprite name="person" size={32} />}>
      <SignInLink className="rm-key" />
    </Shut>
  );
}

/** A room that is still loading: the floor, with nothing on it yet. */
function Skeleton(): ReactElement {
  useOpening();
  return (
    <section className="rm-shut" data-state="loading" aria-busy="true">
      <div className="rm-wait" role="status" aria-label="Opening the room" />
    </section>
  );
}

/** How long an open room waits before it looks out of the window again: soon after it opens, since the first answer may come before the weather is known, and then now and then. */
const LOOK_OUT_MS = [20_000, 5 * 60_000] as const;

/**
 * The sky over an open room as time goes by. The room is asked for again and only its sky is taken, so
 * nothing in hand moves, and an answer that does not come leaves the sky as it was.
 */
function useSkyOver(path: string | null, room: rules.RoomResponse | null): rules.Sky | null {
  const [seen, setSeen] = useState<{ readonly of: rules.RoomResponse; readonly sky: rules.Sky } | null>(null);
  const latest = useRef(room);
  useEffect(() => {
    latest.current = room;
  }, [room]);
  useEffect(() => {
    if (!path) return undefined;
    let timer = 0;
    let gone = false;
    let asking = false;
    const look = async (): Promise<void> => {
      asking = true;
      const of = latest.current;
      const res = document.hidden || !of ? null : await api<rules.RoomResponse>('GET', path);
      asking = false;
      if (gone) return;
      if (of && res?.ok && res.data && res.data.closed === undefined) setSeen({ of, sky: res.data.sky });
      timer = window.setTimeout(() => void look(), LOOK_OUT_MS[1]);
    };
    timer = window.setTimeout(() => void look(), LOOK_OUT_MS[0]);
    const back = (): void => {
      if (document.hidden || asking) return; // one on its way sets the next itself
      window.clearTimeout(timer);
      timer = window.setTimeout(() => void look(), 1000);
    };
    document.addEventListener('visibilitychange', back);
    return () => {
      gone = true;
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', back);
    };
  }, [path]);
  // A room loaded since has a newer sky of its own.
  return seen && seen.of === room ? seen.sky : null;
}

/**
 * The room of `handle`, or your own with none. `name`: the handle again, when it is one an account could
 * have. `want`: something the shop's page was asked to show in your room (`/room?try=<item>`).
 */
export function RoomPage({ handle, name, want }: { readonly handle?: string; readonly name?: string; readonly want?: string }): ReactElement {
  const { player, refresh } = usePlayer();
  const path = player ? (handle ? `/api/v1/rooms/${encodeURIComponent(handle)}` : '/api/v1/room') : null;
  const loaded = useApi<rules.RoomResponse>(path);
  const data = loaded.data;
  // A term's kept room, looked at in place of the room as it is now. Only your own room has any.
  const [keptTerm, setKeptTerm] = useState<string | null>(null);
  const keptLoaded = useApi<rules.RoomView>(player && keptTerm ? `/api/v1/room/kept/${encodeURIComponent(keptTerm)}` : null);
  // What the shop has for this room, asked for with the room, so the row of pieces opens whole.
  const shelf = useApi<rules.RoomShopResponse>(data && data.closed === undefined && data.mine ? '/api/v1/room/shop' : null);
  const [picked, setPicked] = useState<string | null>(null);
  const [trying, setTrying] = useState<Trial | null>(null);
  const [wanted, setWanted] = useState(want ?? null);
  const [sure, setSure] = useState(false);
  const [stampOf, setStampOf] = useState<string | null>(null);
  const [stamping, setStamping] = useState(false);
  const [strip, setStrip] = useState<StripName | null>(null);
  const [atShelf, setAtShelf] = useState(false);
  /** The thing in the room whose doors are out. */
  const [place, setPlace] = useState<PlaceId | null>(null);
  const [target, setTarget] = useState<rules.Spot | null>(null);
  // In the iPhone app the room is the whole screen, island and home bar included (room.css pads for them).
  useEffect(() => {
    bleed(true);
    return () => bleed(false);
  }, []);
  const [asking, setAsking] = useState(false);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [touched, setTouched] = useState(false);
  const [shifts, setShifts] = useState<ReadonlyMap<string, Shift>>(() => new Map());
  const waiting = useRef<Move[]>([]);
  /** True while a change that is not a move is being made: a piece on its way out of the room is not moved meanwhile. */
  const acting = useRef(false);
  const sending = useRef<Promise<void> | null>(null);
  const latest = useRef<rules.RoomResponse | null>(null);
  const room = data ?? null;
  const sky = useSkyOver(path, room);
  useEffect(() => {
    latest.current = room;
  }, [room]);

  /**
   * Put a piece somewhere: on the page at once, so a slide, a nudge or a turn is felt under the finger,
   * and on the server after, one request at a time in the order they were made. The server still
   * decides: a move it refuses is undone on the page, with those after it, and its reason shown.
   */
  const moveTo = (itemId: string, spot: Placed): void => {
    if (acting.current) return;
    setNote('');
    setTouched(true);
    setShifts((was) => new Map(was).set(itemId, { spot, settled: null }));
    waiting.current = lineUp(waiting.current, { itemId, spot });
    sending.current ??= (async () => {
      let refused = '';
      for (let next = waiting.current.shift(); next; next = waiting.current.shift()) {
        const res = await api('PUT', `/api/v1/room/placements/${encodeURIComponent(next.itemId)}`, next.spot);
        if (res.ok) continue;
        refused = res.message;
        waiting.current = [];
      }
      sending.current = null;
      const seen = latest.current;
      setShifts((was) => (refused || !seen ? new Map() : new Map([...was].filter(([, s]) => s.settled === null || s.settled === seen).map(([id, s]) => [id, { ...s, settled: seen }]))));
      if (refused) setNote(refused);
      loaded.reload();
      void refresh();
    })();
  };

  const act = async (run: () => Promise<{ ok: boolean; message: string }>): Promise<void> => {
    acting.current = true;
    setBusy(true);
    await sending.current; // a move still on its way lands first
    const res = await run();
    acting.current = false;
    setBusy(false);
    setNote(res.ok ? '' : res.message);
    setTouched(true);
    loaded.reload();
    void refresh();
  };

  const known = player ? handle : name; // signed out, only a name an account could have is repeated
  const whose = known ? `@${known}` : handle ? 'Room' : 'Your room';
  let body: ReactElement;
  if (player === undefined || (player && data === undefined)) body = <Skeleton />;
  else if (player === null) {
    body = <Knock handle={handle} name={name} />;
  } else if (!data) {
    body =
      loaded.status === 404 ? (
        <Shut title="No such room" line="Nobody by that name lives here." mark="?">
          <Link className="rm-key rm-key--quiet" href="/room">
            Your room
          </Link>
        </Shut>
      ) : (
        <Shut title="Room" line={loaded.error || 'The room would not open.'} mark="!">
          <button type="button" className="rm-key" onClick={loaded.reload}>
            Try again
          </button>
        </Shut>
      );
  } else if (keptTerm && keptLoaded.data === undefined) {
    body = <Skeleton />;
  } else if (keptTerm && !keptLoaded.data) {
    body = (
      <Shut title="Kept room" line={keptLoaded.error || 'That room would not open.'} mark="!">
        <button type="button" className="rm-key" onClick={keptLoaded.reload}>
          Try again
        </button>
        <button type="button" className="rm-key rm-key--quiet" onClick={() => setKeptTerm(null)}>
          Now
        </button>
      </Shut>
    );
  } else if (data.closed !== undefined) {
    const line = data.closed === 'empty' ? 'Has not moved in yet.' : data.closed === 'friends' ? 'Friends only.' : 'Not taking visitors.';
    body = (
      <Shut title={`@${data.owner.handle}`} line={line} mark={<Avatar card={data.owner} size={48} />}>
        <Link className="rm-key rm-key--quiet" href={`/u/${encodeURIComponent(data.owner.handle)}`}>
          {data.closed === 'friends' ? 'See profile' : 'Profile'}
        </Link>
      </Shut>
    );
  } else {
    const now = keptTerm && keptLoaded.data ? keptLoaded.data : data;
    // The owner's own moves show before the server has answered them, and what they are trying shows only here.
    const placed = now === data && data.mine ? withMoves(data, new Map([...shifts].filter(([, s]) => s.settled === null || s.settled === data).map(([id, s]) => [id, s.spot]))) : now;
    // A kept room keeps the evening it was kept in.
    const mine = now === data && sky ? { ...placed, sky } : placed;
    const own = mine.own;
    const has = new Set(mine.items.map((i) => i.id));
    const forSale = (shelf.data?.items ?? []).filter((i) => !has.has(i.id));
    // Bought, or given meanwhile, it is a piece like the others. The shelf's own copy has the newest price.
    const state = trying && now === data && data.mine ? trialState(mine, trying) : null;
    const trial = trying && state ? { ...trying, item: forSale.find((i) => i.id === trying.item.id) ?? trying.item } : null;
    const view = trial ? withTrial(mine, trial) : mine;
    const byId = new Map(view.items.map((i) => [i.id, i]));
    const tray = view.mine ? trayOf(mine) : [];
    const tickets = player.tickets;
    // A piece being tried is in hand whenever nothing else is: it is bought or put back, never left standing.
    const inHand = picked ?? (trial?.spot ? trial.item.id : null);
    const shown = inHand ? (byId.get(inHand) ?? null) : null;
    const tried = trial?.spot && shown?.id === trial.item.id ? trial : null;
    /** The same, while it can still be bought or put back. */
    const offered = state === 'sale' ? tried : null;
    const pins = view.standing.filter((s) => s.surface === 'board').flatMap((s) => byId.get(s.itemId) ?? []);
    const stamp = stampOf ? view.stamps.find((s) => s.by.handle === stampOf) : undefined;
    const firstVisit = view.mine && !touched && !trial && tray.length > 0 && view.standing.length <= 4 && view.stamps.length === 0;

    const standingOf = (itemId: string): rules.Standing | null => view.standing.find((s) => s.itemId === itemId) ?? null;
    const others = (itemId: string): rules.Standing[] => view.standing.filter((s) => s.itemId !== itemId);
    const editing = view.mine && !strip && shown ? standingOf(shown.id) : null;
    /** The picked piece, when its owner can slide it where it is: anything but a pin. */
    const slider = editing && editing.surface !== 'board' ? editing : null;

    const reset = (): void => {
      setPicked(null);
      setStampOf(null);
      setStamping(false);
      setStrip(null);
      setPlace(null);
      setAtShelf(false);
      setTarget(null);
      setAsking(false);
      setSure(false);
      setNote('');
      setTrying((was) => (was?.spot ? was : null)); // a paint is tried while its row is open
    };
    /** Open one of the rows, or close it when it is the one that is open. */
    const toggle = (name: StripName): void => {
      reset();
      if (strip !== name) setStrip(name);
    };
    const toShelf = (): void => {
      reset();
      setAtShelf(true);
      setStrip('pieces');
    };
    /** Put a piece somewhere: one of theirs through the server, one they are trying on this page only. */
    const put = (itemId: string, spot: Placed): void => {
      if (!trial?.spot || itemId !== trial.item.id) return moveTo(itemId, spot);
      if (acting.current) return;
      setNote('');
      setTrying({ ...trial, spot });
    };
    /** It does not go: said in the line, and to the hand. */
    const noRoom = (line: string): void => {
      feel('warn');
      setNote(line);
    };
    /** One step along the floor or the wall for the picked piece, when there is room for it. */
    const nudge = (itemId: string, dx: number, dy: number): void => {
      const from = standingOf(itemId);
      const item = byId.get(itemId);
      const piece = from && item ? rules.pieceAt(item, from.turn) : null;
      if (!from || !piece) return;
      const spot: Placed = { surface: from.surface, x: from.x + dx * rules.STEP, y: from.y + dy * rules.STEP, turn: from.turn };
      if (rules.spotProblem(view.layout, others(itemId), piece, spot) === null) put(itemId, spot);
      else noRoom('No room that way.');
    };
    /** Turn the picked piece where it stands: a quarter turn, or on round to the next way it fits there. */
    const turn = (itemId: string): void => {
      const from = standingOf(itemId);
      const item = byId.get(itemId);
      if (!from || !item || !rules.pieceAt(item, 1)) return;
      for (const by of [1, 2, 3]) {
        const to = rules.nextTurn(from.turn, by);
        const piece = rules.pieceAt(item, to);
        const fit = piece ? rules.nearestFit(view.layout, others(itemId), piece, rules.turnedSpot(from, to, piece)) : null;
        if (!fit) continue;
        put(itemId, { ...fit, turn: to });
        if (by > 1) setNote('No room for it sideways here.');
        return;
      }
      noRoom('No room to turn it here.');
    };
    /** Up onto the loft, or back down to the floor: as near as the piece fits to where it stood. */
    const lift = (itemId: string): void => {
      const from = standingOf(itemId);
      const item = byId.get(itemId);
      const piece = from && item ? rules.pieceAt(item, from.turn) : null;
      if (!from || !piece) return;
      const to = from.surface === 'loft' ? 'floor' : 'loft';
      const grid = rules.gridOf(to, view.layout);
      const fit = rules.nearestFit(view.layout, others(itemId), piece, { surface: to, x: from.x, y: from.y }, Math.max(grid.w, grid.h));
      if (fit) put(itemId, { ...fit, turn: from.turn });
      else noRoom(to === 'loft' ? 'No room up there.' : 'No room down there.');
    };
    /**
     * A piece chosen from the row lands in the room at once, picked, by the tile that was tapped: from
     * there it is slid under a thumb, turned and locked.
     */
    const choose = (item: rules.RoomItem): void => {
      const fit = landing(mine, item, target);
      reset();
      setTrying(null);
      if (!fit) return noRoom('No room for it. Put a piece away first.');
      setPicked(item.id);
      moveTo(item.id, { ...fit, turn: 0 });
    };
    /** The same for something in the shop, except that it is only tried: a paint goes on while its row stays open. */
    const tryOut = (item: rules.ForSale): void => {
      const key = crypto.randomUUID();
      if (item.art.type === 'pattern') {
        setNote('');
        setSure(false);
        return setTrying(trying?.item.id === item.id ? null : { item, spot: null, key });
      }
      const fit = landing(mine, item, target);
      reset();
      setTrying(fit ? { item, spot: { ...fit, turn: 0 }, key } : null);
      if (!fit) noRoom('No room for it. Put a piece away first.');
    };
    /**
     * Buy what is being tried and leave it where it is. The shop takes its own price, and refuses if it
     * is not the one shown here. The trial stays in the room until the room is read again with the piece in it.
     */
    const buy = ({ item, spot, key }: Trial): void => {
      setSure(false);
      const still = (buying: boolean) => (was: Trial | null): Trial | null => (was?.key === key ? { ...was, buying } : was);
      setTrying(still(true));
      void act(async () => {
        const bought = await api('POST', `/api/v1/shop/${encodeURIComponent(item.id)}/buy`, { expectedPrice: item.price }, { 'Idempotency-Key': key });
        feel(bought.ok ? 'win' : 'fail');
        if (!bought.ok) {
          shelf.reload();
          return bought;
        }
        const set = await (spot ? api('PUT', `/api/v1/room/placements/${encodeURIComponent(item.id)}`, spot) : api('PUT', `/api/v1/room/${item.kind}`, { itemId: item.id }));
        if (set.ok) setTrying(still(false));
        return set;
      });
    };
    /** Leave the piece in hand where it is. One that was bought without the page hearing of it is set down now. */
    const lock = (): void => {
      feel('thud');
      reset();
      if (!tried?.spot || offered) return;
      setTrying(null);
      moveTo(tried.item.id, tried.spot);
    };
    /** Buying takes two presses, unless it is free, and the second key is not where the first one was. */
    const askToBuy = (it: Trial): void => (it.item.price === 0 ? buy(it) : setSure(true));

    // Come from the shop's page with something to see here: it is in hand once the room and the shelf are both in.
    if (wanted !== null && now === data && data.mine && shelf.data !== undefined) {
      setWanted(null);
      const at = arriving(mine, forSale, wanted);
      if (at.open) setStrip(at.open);
      if (at.pick) setPicked(at.pick);
      if (at.trial) setTrying({ ...at.trial, key: crypto.randomUUID() });
      if (at.note) setNote(at.note);
    }

    /** The things in your own room that open the rest of Afterclass, as they are now (§13). A kept room and a friend's have none. */
    const places: PlacesProps | undefined = own
      ? {
          on: own.doors,
          waiting: { mail: player.unread, requests: own.doors.requests },
          open: strip === 'place' ? place : null,
          onOpen: (at) => {
            reset();
            if (place === at) return;
            setPlace(at);
            setStrip('place');
          },
          busy: trial !== null || handFull(view.standing, inHand),
        }
      : undefined;

    // ---- The keys along the bottom, for what is going on -------------------------------------------

    let dock: ReactElement;
    if (stamp) dock = <StampDock stamp={stamp} mine={view.mine} busy={busy} onTakeDown={() => (reset(), void act(() => api('DELETE', `/api/v1/room/stamps/${encodeURIComponent(stamp.by.handle)}`)))} onDone={reset} />;
    else if (shown && editing) {
      dock = (
        <PieceDock
          name={shown.name}
          offer={offered ? { price: offered.item.price, tickets, sure } : null}
          loft={slider && shown.kind === 'furniture' && view.layout.loft ? (slider.surface === 'loft' ? 'up' : 'down') : null}
          turns={slider !== null && rules.pieceAt(shown, 1) !== null}
          busy={busy}
          onAway={() => {
            if (tried) {
              if (offered) toShelf(); // on to the next thing to try
              else reset();
              setTrying(null);
            } else {
              reset();
              void act(() => api('DELETE', `/api/v1/room/placements/${encodeURIComponent(shown.id)}`));
            }
          }}
          onLift={() => lift(shown.id)}
          onLock={lock}
          onTurn={() => turn(shown.id)}
          onBuy={() => offered && askToBuy(offered)}
          onSpend={() => offered && buy(offered)}
          onBack={() => setSure(false)}
        />
      );
    } else if (view.keptOn) dock = <KeptDock term={view.term} onNow={() => (reset(), setKeptTerm(null))} />;
    else if (own) dock = <OwnDock entry={own.entry} pieces={tray.length} first={firstVisit} onOpen={toggle} />;
    else {
      dock = (
        <VisitDock
          view={view}
          stamping={stamping}
          busy={busy}
          onStamp={() => {
            reset();
            setStamping(!stamping);
          }}
        />
      );
    }

    // ---- The one row that opens where the dock was --------------------------------------------------

    let row: ReactElement | null = null;
    /** The shop did not answer: its rows say so, with a key that asks again. */
    const unread = shelf.data === null ? { onRetry: shelf.reload } : {};
    if (strip === 'pieces' && own) {
      row = (
        <PiecesStrip
          tray={tray}
          shelf={{ items: forSale.filter((i) => i.art.type !== 'pattern'), tickets, onTry: tryOut, ...unread }}
          atShelf={atShelf}
          canClear={mine.standing.length > 0}
          asking={asking}
          busy={busy}
          onAsk={setAsking}
          onClear={() => {
            reset();
            void act(() => api('POST', '/api/v1/room/clear', {}));
          }}
          onChoose={choose}
          onClose={reset}
        />
      );
    } else if (strip === 'paint' && own) {
      const kinds = (items: readonly rules.ForSale[]): rules.ForSale[] => (['floor', 'wallpaper'] as const).flatMap((kind) => items.filter((i) => i.kind === kind));
      const on = trial && !trial.spot ? trial : null;
      row = (
        <PaintStrip
          paint={(['floor', 'wallpaper'] as const).flatMap((kind) => mine.items.filter((i) => i.kind === kind))}
          own={own}
          shelf={{ items: kinds(forSale), tickets, onTry: tryOut, ...unread }}
          trying={on?.item.id ?? null}
          busy={busy}
          over={
            on ? (
              <span className="rm-ask">
                <span className="rm-ask-line">
                  {on.item.name}
                  <span className="rm-small">{trialLine(on.item, tickets, sure)}</span>
                </span>
                {sure ? (
                  <>
                    <button type="button" className="rm-key" disabled={busy} onClick={() => buy(on)}>
                      Spend {on.item.price.toLocaleString('en-US')}
                    </button>
                    <button type="button" className="rm-key rm-key--quiet" disabled={busy} onClick={() => setSure(false)}>
                      Back
                    </button>
                  </>
                ) : (
                  <button type="button" className="rm-key" disabled={busy || on.item.price > tickets} onClick={() => askToBuy(on)}>
                    {on.item.price === 0 ? 'Get it' : <>Buy <Tickets amount={on.item.price} /></>}
                  </button>
                )}
              </span>
            ) : null
          }
          onPaint={(item, isOn) => {
            setTrying(null);
            setSure(false);
            void act(() => api('PUT', `/api/v1/room/${item.kind}`, { itemId: isOn ? null : item.id }));
          }}
          onClose={reset}
        />
      );
    } else if (strip === 'door' && own) row = <DoorStrip own={own} busy={busy} hall={view.hall?.name ?? null} onEntry={(entry) => void act(() => api('PUT', '/api/v1/room/entry', { entry }))} onHall={() => toggle('hall')} onClose={reset} />;
    else if (strip === 'hall' && own) {
      row = (
        <HallPicker
          own={own}
          season={view.sky.season}
          busy={busy}
          onPick={(hall) => {
            reset();
            void act(() => api('PUT', '/api/v1/room/hall', { hall }));
          }}
          onClose={reset}
        />
      );
    } else if (strip === 'place' && places && place) {
      row = (
        <PlaceStrip place={place} on={places.on} waiting={places.waiting} onClose={reset}>
          {place === 'laptop' && standingOf(LAPTOP_ON) ? <PlaceAct icon="corner" label="Move" onPress={() => (reset(), setPicked(LAPTOP_ON))} /> : null}
          {place === 'board' ? <Pins pins={pins} onOpen={(id) => (reset(), setPicked(id))} /> : null}
        </PlaceStrip>
      );
    }
    else if (strip === 'here' && places) row = <HereSheet on={places.on} waiting={places.waiting} onClose={reset} />;
    else if (strip === 'grow' && own) row = <GrowStrip own={own} busy={busy} onGrow={(expansion) => void act(() => api('POST', '/api/v1/room/loans', { expansion }))} onClose={reset} />;
    else if (strip === 'kept' && own) row = <KeptStrip kept={own.kept} onOpen={(term) => (reset(), setKeptTerm(term))} onClose={reset} />;
    else if (strip === 'stamps') row = <StampsStrip stamps={view.stamps} onOpen={(who) => (reset(), setStampOf(who))} onClose={reset} />;
    else if (strip === 'pins') row = <PinsStrip pins={pins} onOpen={(id) => (reset(), setPicked(id))} onClose={reset} />;

    let line: ReactNode = strip === 'door' && own?.weekly ? weekLine(own.week?.mine === true) : strip === 'grow' && own ? growLine(own) : strip ? '' : roomLine(view, firstVisit);
    if (note) line = <span className="rm-bad">{note}</span>;
    else if ((strip === 'pieces' || strip === 'paint') && shelf.data === null) line = <span className="rm-bad">{shelf.error || 'The shop would not open.'}</span>;
    else if (stamp) line = `@${stamp.by.handle} · ${day(stamp.day)}`;
    else if (shown && !strip) {
      line = (
        <>
          {shown.name}
          {view.mine ? <span className="rm-small rm-when">{offered ? trialLine(offered.item, tickets, sure) : historyLine(shown)}</span> : null}
        </>
      );
    }

    body = (
      <>
        <Scene
          view={view}
          picked={inHand}
          target={strip === 'pieces' ? target : null}
          lit={view.mine && (inHand !== null || trial !== null || strip === 'paint')}
          stampInk={STAMP_INK}
          pickedStamp={stampOf}
          onPiece={(id) => {
            if (inHand === id) return lock();
            reset();
            setPicked(id);
          }}
          {...(view.mine
            ? {
                onMove: (itemId: string, spot: rules.Spot) => {
                  const from = standingOf(itemId);
                  if (from) put(itemId, { ...spot, turn: from.turn });
                },
                onNudge: nudge,
                onTurn: turn,
                onTile: (spot: rules.Spot) => {
                  // With a piece picked, a tap on the floor locks it where it is; one that is only being
                  // tried stays in hand. Otherwise the tile is where the next piece chosen will land.
                  if (shown !== null && !strip) return lock();
                  reset();
                  setTarget(spot);
                  setStrip('pieces');
                },
              }
            : {})}
          places={places}
          onBoard={() => toggle('pins')}
          onStamps={() => toggle('stamps')}
          onStamp={(who) => {
            reset();
            if (stampOf !== who) setStampOf(who);
          }}
          aside={
            own ? (
              <>
                <button type="button" className="rm-round rm-round--small" onClick={() => toggle('here')} aria-expanded={strip === 'here'} aria-label="What's here">
                  <Sprite name="list" size={16} />
                </button>
                {own.party ? (
                  <button type="button" className="rm-round rm-round--small rm-party" onClick={toShelf} aria-label={`${own.party.name} party, to ${day(own.party.until)}. See what is for sale`}>
                    <Sprite name="snow" size={16} />
                  </button>
                ) : null}
                {own.kept.length > 0 ? (
                  <button type="button" className="rm-round rm-round--small" onClick={() => toggle('kept')} aria-expanded={strip === 'kept'} aria-label="Look back at a kept room">
                    <Sprite name="clock" size={16} />
                  </button>
                ) : null}
              </>
            ) : null
          }
        />

        <header className="rm-top">
          {view.keptOn ? (
            <h1 className="rm-who">{view.term}</h1>
          ) : own ? (
            <>
              <h1 className="ac-sr">Your room</h1>
              <button type="button" className="rm-purse" onClick={toShelf} aria-label={`${tickets.toLocaleString('en-US')} tickets. See what is for sale`}>
                <Tickets amount={tickets} />
              </button>
            </>
          ) : (
            <h1 className="rm-who">
              <Link href={`/u/${encodeURIComponent(view.owner.handle)}`}>
                <Avatar card={view.owner} size={32} />
                <span>@{view.owner.handle}</span>
              </Link>
            </h1>
          )}
        </header>

        <div className="rm-bottom">
          <p className="rm-line" role="status">
            {line}
          </p>
          {slider && !(offered && sure) ? <StepKeys on={slider.surface} onStep={(dx, dy) => nudge(slider.itemId, dx, dy)} /> : null}
          {stamping && view.myStamp === null && !strip && !stamp ? (
            <div className="rm-ink" role="group" aria-label="Leave a stamp">
              {rules.STAMPS.map((id) => (
                <button
                  key={id}
                  type="button"
                  className="rm-stamp"
                  style={{ color: STAMP_INK[id] }}
                  aria-label={`Stamp: ${id}`}
                  disabled={busy}
                  onClick={() => {
                    feel('thud');
                    reset();
                    void act(() => api('POST', `/api/v1/rooms/${encodeURIComponent(view.owner.handle)}/stamp`, { stamp: id }));
                  }}
                >
                  <Sprite name={id} size={24} />
                </button>
              ))}
            </div>
          ) : null}
          {own?.hall === null && !firstVisit && !strip && !shown && !stamp ? (
            <button type="button" className="hl-ask" onClick={() => toggle('hall')}>
              <Sprite name="home" size={16} />
              Where do you live?
            </button>
          ) : null}
          {row ?? dock}
        </div>
      </>
    );
  }

  return (
    <div className="rm rm-game" style={roomStyle('room')} {...(data && data.closed === undefined && data.mine && !keptTerm ? { 'data-mine': '' } : {})}>
      <title>{`${data && data.closed === undefined && !data.mine ? `@${data.owner.handle}` : whose === 'Your room' ? 'Room' : whose} · Afterclass`}</title>
      {body}
    </div>
  );
}

/** The page at /room/<handle>. */
export function VisitRoom({ name }: { readonly name: string }): ReactElement {
  const { handle } = useParams<{ handle: string }>();
  return <RoomPage handle={decodeURIComponent(handle)} name={name} />;
}
