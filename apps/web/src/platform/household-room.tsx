'use client';

// apps/web — the room roommates share, full screen, to put things in (docs/HOUSEHOLD.md §5). It is the
// dorm room's own board, keys and rows (room-scene.tsx, room-keys.tsx) with everybody standing in it.
// Anyone can look at a piece and see whose it is; only its owner moves it or puts it away. The server
// decides where a piece may stand and answers with the room as it then is.
import './room.css';
import './household.css';
import { useEffect, useRef, useState, type ReactElement, type ReactNode } from 'react';
import Link from 'next/link';
import { household, room as rules } from '@quad/core';
import { api, remember, useApi } from './api';
import { RoomState } from './household-art';
import { useOpening } from './motion';
import { bleed, feel } from './native';
import { ItemArt } from './pixels';
import { usePlayer } from './player';
import { landing, lineUp, withMoves, type Move, type Placed } from './room';
import { Dock, PieceDock, PiecesStrip, StepKeys, Strip } from './room-keys';
import { Scene } from './room-scene';
import { roomStyle, SignInLink } from './ui';

const PATH = '/api/v1/household/room';
const NO_SHOP = { items: [], tickets: 0, onTry: () => undefined } as const;

/** What the reader could still put in the room, furniture first: theirs, and not standing here. */
export function shelfOf(room: Pick<household.SharedRoom, 'mine' | 'me' | 'standing'>): rules.RoomItem[] {
  const up = new Set(room.standing.map((s) => s.itemId));
  const order = ['furniture', 'wall', 'collectible'];
  return room.mine.filter((i) => order.includes(i.kind) && !up.has(household.pieceKey(room.me, i.id))).sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind));
}

/** Whose piece this is, and its own id, from the name it goes by in the room. */
export function ownerOf(key: string): { readonly handle: string; readonly itemId: string } {
  const at = key.indexOf(':');
  return { handle: key.slice(0, at), itemId: key.slice(at + 1) };
}

function Shut({ line, children }: { readonly line: string; readonly children?: ReactNode }): ReactElement {
  return (
    <section className="rm-shut" data-state="shut">
      <h1 className="rm-name">Home</h1>
      <p className="rm-line">{line}</p>
      {children}
      <div className="rm-bottom">
        <Dock name="Home" keys={[]} leave="/home" />
      </div>
    </section>
  );
}

function Waiting(): ReactElement {
  useOpening();
  return (
    <section className="rm-shut" data-state="loading" aria-busy="true">
      <div className="rm-wait" role="status" aria-label="Opening the room" />
    </section>
  );
}

function Board({ sent }: { readonly sent: household.SharedRoom }): ReactElement {
  const [fresh, setFresh] = useState<{ readonly of: household.SharedRoom; readonly room: household.SharedRoom } | null>(null);
  /** Moves on the page before the server has answered them, by the piece's name in the room. */
  const [moves, setMoves] = useState<ReadonlyMap<string, Placed>>(() => new Map());
  const [picked, setPicked] = useState<string | null>(null);
  const [target, setTarget] = useState<rules.Spot | null>(null);
  const [strip, setStrip] = useState<'pieces' | 'paint' | null>(null);
  const [asking, setAsking] = useState(false);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const waiting = useRef<Move[]>([]);
  const sending = useRef<Promise<void> | null>(null);

  const room = fresh && fresh.of === sent ? fresh.room : sent;
  const key = (id: string): string => household.pieceKey(room.me, id);
  const view = withMoves({ ...room, items: [...room.items, ...room.mine.filter((i) => moves.has(key(i.id))).map((i) => ({ ...i, id: key(i.id) }))] }, moves);
  const byId = new Map(view.items.map((i) => [i.id, i]));
  const shown = picked ? (byId.get(picked) ?? null) : null;
  const standing = picked ? (view.standing.find((s) => s.itemId === picked) ?? null) : null;
  const whose = picked ? ownerOf(picked).handle : '';
  const mine = whose === room.me;
  const slider = mine && !strip && standing && standing.surface !== 'board' ? standing : null;
  const others = (id: string): rules.Standing[] => view.standing.filter((s) => s.itemId !== id);

  const took = (next: household.SharedRoom | null): void => {
    if (!next) return;
    remember(PATH, next);
    setFresh({ of: sent, room: next });
  };
  /** On the page at once, and to the server after, one at a time in the order they were made. */
  const put = (id: string, spot: Placed): void => {
    setNote('');
    setMoves((was) => new Map(was).set(id, spot));
    waiting.current = lineUp(waiting.current, { itemId: id, spot });
    sending.current ??= (async () => {
      let refused = '';
      for (let next = waiting.current.shift(); next; next = waiting.current.shift()) {
        const { surface, x, y, turn } = next.spot;
        const res = await api<household.SharedRoom>('PUT', `${PATH}/${encodeURIComponent(ownerOf(next.itemId).itemId)}`, { surface, x, y, turn });
        if (res.ok) {
          took(res.data);
          continue;
        }
        refused = res.message;
        waiting.current = [];
      }
      sending.current = null;
      setMoves(new Map());
      if (refused) {
        feel('warn');
        setNote(refused);
        // What was refused was against an older room: read it as it is.
        took((await api<household.SharedRoom>('GET', PATH)).data);
      }
    })();
  };
  const act = async (run: () => Promise<{ ok: boolean; message: string; data: household.SharedRoom | null }>): Promise<void> => {
    setBusy(true);
    await sending.current; // a move still on its way lands first
    const res = await run();
    setBusy(false);
    if (res.ok) took(res.data);
    setNote(res.ok ? '' : res.message);
  };
  const reset = (): void => {
    setPicked(null);
    setStrip(null);
    setTarget(null);
    setAsking(false);
    setNote('');
  };
  const noRoom = (line: string): void => {
    feel('warn');
    setNote(line);
  };
  const nudge = (id: string, dx: number, dy: number): void => {
    const from = view.standing.find((s) => s.itemId === id);
    const item = byId.get(id);
    const piece = from && item ? rules.pieceAt(item, from.turn) : null;
    if (!from || !piece) return;
    const spot: Placed = { surface: from.surface, x: from.x + dx * rules.STEP, y: from.y + dy * rules.STEP, turn: from.turn };
    if (rules.spotProblem(view.layout, others(id), piece, spot) === null) put(id, spot);
    else noRoom('No room that way.');
  };
  const turn = (id: string): void => {
    const from = view.standing.find((s) => s.itemId === id);
    const item = byId.get(id);
    if (!from || !item || !rules.pieceAt(item, 1)) return;
    for (const by of [1, 2, 3]) {
      const to = rules.nextTurn(from.turn, by);
      const piece = rules.pieceAt(item, to);
      const fit = piece ? rules.nearestFit(view.layout, others(id), piece, rules.turnedSpot(from, to, piece)) : null;
      if (fit) return put(id, { ...fit, turn: to });
    }
    noRoom('No room to turn it here.');
  };
  const choose = (item: rules.RoomItem): void => {
    const own = { ...item, id: key(item.id) };
    const fit = landing(view, own, target);
    reset();
    if (!fit) return noRoom('No room for it. Put a piece away first.');
    put(own.id, { ...fit, turn: 0 });
    setPicked(own.id);
  };
  const lock = (): void => {
    feel('thud');
    reset();
  };
  const away = (ids: readonly string[]): void => {
    reset();
    void act(async () => {
      let last = { ok: true, message: '', data: null as household.SharedRoom | null };
      for (const id of ids) {
        last = await api<household.SharedRoom>('DELETE', `${PATH}/${encodeURIComponent(ownerOf(id).itemId)}`);
        if (!last.ok) break;
      }
      return last;
    });
  };

  const tray = shelfOf(room);
  const paint = room.mine.filter((i) => i.kind === 'floor' || i.kind === 'wallpaper');
  const here = room.standing.filter((s) => ownerOf(s.itemId).handle === room.me).map((s) => s.itemId);

  let keys: ReactElement;
  if (strip === 'pieces') {
    keys = <PiecesStrip tray={tray} shelf={NO_SHOP} atShelf={false} canClear={here.length > 0} asking={asking} busy={busy} onAsk={setAsking} onClear={() => away(here)} onChoose={choose} onClose={reset} />;
  } else if (strip === 'paint') {
    keys = (
      <Strip name="Paint" onClose={reset}>
        {paint.map((item) => {
          const on = room.laid.includes(item.id);
          return (
            <li key={item.id}>
              <button type="button" className="rm-slot" data-kind={item.kind} aria-pressed={on} aria-label={`${item.name}, ${item.kind}`} disabled={busy} onClick={() => void act(() => api<household.SharedRoom>(on ? 'DELETE' : 'PUT', `${PATH}/${encodeURIComponent(item.id)}`, on ? undefined : {}))}>
                <ItemArt art={item.art} />
              </button>
            </li>
          );
        })}
      </Strip>
    );
  } else if (shown && standing && mine) {
    keys = (
      <PieceDock
        name={shown.name}
        offer={null}
        loft={null}
        turns={standing.surface === 'floor' && rules.pieceAt(shown, 1) !== null}
        busy={busy}
        onAway={() => away([standing.itemId])}
        onLift={() => undefined}
        onLock={lock}
        onTurn={() => turn(standing.itemId)}
        onBuy={() => undefined}
        onSpend={() => undefined}
        onBack={() => undefined}
      />
    );
  } else {
    keys = (
      <Dock
        name="Home"
        leave="/home"
        keys={[
          ...(paint.length > 0 ? [{ label: 'Paint', icon: 'bucket', at: 4, onPress: () => (reset(), setStrip('paint')) } as const] : []),
          { label: 'Pieces', icon: 'chest', at: 5, count: tray.length, first: here.length === 0, onPress: () => (reset(), setStrip('pieces')) },
        ]}
      />
    );
  }

  const owner = room.people[0];
  if (!owner) return <Shut line="Nobody lives here yet." />;
  let line: ReactNode = '';
  if (note) line = <span className="rm-bad">{note}</span>;
  else if (strip === 'pieces' && tray.length === 0) line = here.length > 0 ? 'Everything you have is in here.' : 'Pieces from the shop go in here too.';
  else if (shown && !strip) {
    line = (
      <>
        {shown.name}
        <span className="rm-small rm-when">{mine ? 'Yours' : `@${whose}'s`}</span>
      </>
    );
  } else if (!strip && here.length === 0) line = 'Put something of yours in here.';

  return (
    <>
      <Scene
        view={{ ...view, owner, mine: true }}
        people={room.people}
        extra={<RoomState dust={room.dust} shine={room.shine} />}
        picked={strip ? null : picked}
        target={strip === 'pieces' ? target : null}
        lit={slider !== null || strip === 'paint'}
        onPiece={(id) => {
          if (picked === id) return lock();
          reset();
          setPicked(id);
        }}
        {...(slider || !picked
          ? {
              onMove: (id: string, spot: rules.Spot) => {
                const from = view.standing.find((s) => s.itemId === id);
                if (from && slider) put(id, { ...spot, turn: from.turn });
              },
              onNudge: nudge,
              onTurn: turn,
            }
          : {})}
        onTile={(spot) => {
          if (shown !== null && !strip) return lock();
          reset();
          setTarget(spot);
          setStrip('pieces');
        }}
      />
      <header className="rm-top">
        <h1 className="ac-sr">Home</h1>
      </header>
      <div className="rm-bottom">
        <p className="rm-line" role="status">
          {line}
        </p>
        {slider ? <StepKeys on={slider.surface} onStep={(dx, dy) => nudge(slider.itemId, dx, dy)} /> : null}
        {keys}
      </div>
    </>
  );
}

export function HouseholdRoomPage(): ReactElement {
  const { player } = usePlayer();
  const room = useApi<household.SharedRoom>(player ? PATH : null);
  // In the iPhone app the room is the whole screen, island and home bar included (room.css pads for them).
  useEffect(() => {
    bleed(true);
    return () => bleed(false);
  }, []);
  let body: ReactElement;
  if (player === null) {
    body = (
      <Shut line="Sign in to see your room.">
        <SignInLink className="rm-key" />
      </Shut>
    );
  } else if (player === undefined || room.data === undefined) body = <Waiting />;
  else if (!room.data) {
    body = (
      <Shut line={room.status === 409 || room.status === 404 ? 'You have no roommates yet.' : room.error}>
        <Link className="rm-key rm-key--quiet" href="/home">
          Home
        </Link>
      </Shut>
    );
  } else body = <Board sent={room.data} />;
  return (
    <div className="rm rm-game" style={roomStyle('room')} data-mine="">
      <title>Home · Afterclass</title>
      {body}
    </div>
  );
}
