'use client';

// apps/web — the room (docs/ROOM.md). Art first (docs/DESIGN.md): the room is the whole screen, like a
// game board. What a player presses floats over it: a plate with whose room it is, a dock of round
// keys along the bottom, and a sheet that slides up over the floor for the tray, the paint, the door
// and the loan. Every change is the server's to accept: the page asks, then draws what comes back.
import './room.css';
import { useEffect, useState, type ReactElement, type ReactNode } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { room as rules } from '@quad/core';
import { api, useApi } from './api';
import { useOpening, useWayBack } from './motion';
import { bleed } from './native';
import { Avatar, ItemArt, Sprite } from './pixels';
import { usePlayer } from './player';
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

const STAMP_INK: Readonly<Record<rules.StampId, string>> = { star: '#ffd635', heart: '#ff4d8f', bolt: '#51e9f4', crown: '#ff7a1a', flame: '#f0384c', snow: '#c2fbff' };
const ENTRY: Readonly<Record<rules.Entry, { readonly label: string; readonly icon: 'heart' | 'eye' | 'lock' }>> = {
  friends: { label: 'Friends', icon: 'heart' },
  campus: { label: 'Campus', icon: 'eye' },
  nobody: { label: 'Nobody', icon: 'lock' },
};
const EXPANSION: Readonly<Record<rules.Expansion, string>> = { loft: 'Loft', nook: 'Desk nook' };

/** What the owner has that is not in the room yet, in the order the tray shows it. */
export function trayOf(view: Pick<rules.RoomView, 'items' | 'standing'>): rules.RoomItem[] {
  const standing = new Set(view.standing.map((s) => s.itemId));
  const order = ['furniture', 'wall', 'collectible'];
  return view.items.filter((i) => order.includes(i.kind) && !standing.has(i.id)).sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind));
}

/** The one line over the room: what to do, or what is picked. */
export function promptLine(view: rules.RoomView, carrying: rules.RoomItem | null, firstVisit: boolean): string {
  if (carrying) return carrying.kind === 'collectible' ? 'Tap the corkboard.' : 'Tap a lit tile.';
  if (view.keptOn) return `As it stood on ${day(view.keptOn)}.`;
  if (!view.mine) return view.myStamp ? 'You stamped this room.' : view.myStamp === null ? 'Leave a stamp.' : 'Looking in as staff.';
  if (firstVisit) return 'Place your first piece.';
  if (view.own?.party?.favor.given) return `${view.own.party.name} favor: ${view.own.party.favor.name}. It is in your pieces.`;
  return trayOf(view).length > 0 ? 'Tap a tile to place something.' : 'Tap anything to see where it came from.';
}

type Act = (run: () => Promise<{ ok: boolean; message: string }>) => Promise<void>;
type SheetName = 'pieces' | 'paint' | 'door' | 'grow' | 'pins' | 'stamps' | 'kept';

/** The way out: the room covers the whole screen, so it carries its own. */
function Leave(): ReactElement {
  // Back to the screen the room was opened from (platform/motion.tsx), not always the feed.
  const back = useWayBack();
  return (
    <Link className="rm-round" href={back} aria-label="Leave the room">
      <Sprite name="undo" size={20} />
    </Link>
  );
}

/** A door drawn shut, for a room that is not open to you (or to anyone yet). */
function Door({ mark }: { readonly mark: ReactNode }): ReactElement {
  return (
    <div className="rm-door" aria-hidden="true">
      <span className="rm-door-leaf">
        <span className="rm-door-plate">{mark}</span>
        <span className="rm-door-knob" />
      </span>
    </div>
  );
}

function Shut({ title, line, mark, children }: { readonly title: string; readonly line: string; readonly mark: ReactNode; readonly children?: ReactNode }): ReactElement {
  return (
    <section className="rm-shut" data-state="shut">
      <div className="rm-top">
        <Leave />
      </div>
      <Door mark={mark} />
      <h1 className="rm-name">{title}</h1>
      <p className="rm-line">{line}</p>
      {children}
    </section>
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

/** A sheet that slides up over the room. */
function Sheet({ title, onClose, children }: { readonly title: string; readonly onClose: () => void; readonly children: ReactNode }): ReactElement {
  return (
    <section className="rm-sheet" aria-label={title}>
      <header className="rm-sheet-head">
        <h2 className="rm-label">{title}</h2>
        <button type="button" className="rm-round rm-round--small" onClick={onClose} aria-label="Close">
          <Sprite name="cross" size={16} />
        </button>
      </header>
      {children}
    </section>
  );
}

/** Who may come in, and who has been by. */
function DoorSheet({ view, act, busy }: { readonly view: rules.RoomView; readonly act: Act; readonly busy: boolean }): ReactElement | null {
  const own = view.own;
  if (!own) return null;
  return (
    <>
      <div className="rm-choices" role="group" aria-label="Who can visit">
        {rules.ENTRIES.map((entry) => (
          <button key={entry} type="button" className="rm-choice" aria-pressed={own.entry === entry} disabled={busy} onClick={() => void act(() => api('PUT', '/api/v1/room/entry', { entry }))}>
            <Sprite name={ENTRY[entry].icon} size={16} />
            {ENTRY[entry].label}
          </button>
        ))}
      </div>
      <h3 className="rm-label">Room of the week</h3>
      <div className="rm-choices">
        <button
          type="button"
          className="rm-choice"
          aria-pressed={own.showcase}
          disabled={busy}
          onClick={() => void act(() => api('PUT', '/api/v1/room/showcase', { on: !own.showcase }))}
        >
          <Sprite name="star" size={16} />
          {own.showcase ? 'Mine is up for it' : 'Put mine up'}
        </button>
        {own.week && !own.week.mine ? (
          <Link className="rm-choice" href={`/room/${encodeURIComponent(own.week.card.handle)}`}>
            <Avatar card={own.week.card} size={24} />
            Visit @{own.week.card.handle}
          </Link>
        ) : null}
      </div>
      <p className="rm-small">{own.week?.mine ? 'Yours is the room of the week. Campus can visit until Monday.' : 'If yours is picked, campus can visit it for that week.'}</p>
      {own.visitors.length > 0 ? (
        <>
          <h3 className="rm-label">Stopped by</h3>
          <ul className="rm-visitors">
            {own.visitors.map((v) => (
              <li key={v.card.handle}>
                <Link href={`/room/${encodeURIComponent(v.card.handle)}`} className="rm-visitor">
                  <Avatar card={v.card} size={32} />
                  <span>@{v.card.handle}</span>
                  <span className="rm-small">{day(v.day)}</span>
                </Link>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p className="rm-small">Nobody has stopped by yet.</p>
      )}
    </>
  );
}

/** More room: the loan being paid, or the next one to take. */
function GrowSheet({ view, act, busy }: { readonly view: rules.RoomView; readonly act: Act; readonly busy: boolean }): ReactElement | null {
  const own = view.own;
  if (!own) return null;
  return (
    <>
      {own.loan ? (
        <>
          <h3 className="rm-label">{EXPANSION[own.loan.expansion]} loan</h3>
          <div className="rm-loan" role="img" aria-label={`${own.loan.paid} of ${own.loan.amount} tickets paid`}>
            <span className="rm-loan-bar" style={{ width: `${(own.loan.paid / own.loan.amount) * 100}%` }} />
            <span className="rm-loan-n">
              <Tickets amount={own.loan.paid} /> / {own.loan.amount.toLocaleString('en-US')}
            </span>
          </div>
          <p className="rm-small">Half of what you earn by playing goes here. No interest, no deadline.</p>
        </>
      ) : null}
      {own.next ? (
        <>
          <button type="button" className="rm-key" disabled={busy} onClick={() => void act(() => api('POST', '/api/v1/room/loans', { expansion: own.next?.expansion }))}>
            Add a {EXPANSION[own.next.expansion].toLowerCase()} <Tickets amount={own.next.amount} />
          </button>
          <p className="rm-small">Yours right away. Paid off by half of what you earn playing, never by tickets you bought.</p>
        </>
      ) : null}
      {!own.loan && !own.next ? <p className="rm-small">This room is as big as it gets. A bigger place comes with move-in day.</p> : null}
    </>
  );
}

/** The room of `handle`, or your own with none. */
export function RoomPage({ handle }: { readonly handle?: string }): ReactElement {
  const { player, refresh } = usePlayer();
  const path = player ? (handle ? `/api/v1/rooms/${encodeURIComponent(handle)}` : '/api/v1/room') : null;
  const loaded = useApi<rules.RoomResponse>(path);
  // A term's kept room, looked at in place of the room as it is now. Only your own room has any.
  const [keptTerm, setKeptTerm] = useState<string | null>(null);
  const keptLoaded = useApi<rules.RoomView>(player && keptTerm ? `/api/v1/room/kept/${encodeURIComponent(keptTerm)}` : null);
  const [picked, setPicked] = useState<string | null>(null);
  const [carrying, setCarrying] = useState<string | null>(null);
  const [stampOf, setStampOf] = useState<string | null>(null);
  const [sheet, setSheet] = useState<SheetName | null>(null);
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

  const act: Act = async (run) => {
    setBusy(true);
    const res = await run();
    setBusy(false);
    setNote(res.ok ? '' : res.message);
    setTouched(true);
    loaded.reload();
    void refresh();
  };

  const data = loaded.data;
  const whose = handle ? `@${handle}` : 'Your room';
  let body: ReactElement;
  if (player === undefined || (player && data === undefined)) body = <Skeleton />;
  else if (player === null) {
    body = (
      <Shut title="Your room" line="A dorm room that is yours for four years." mark={<Sprite name="person" size={32} />}>
        <SignInLink className="rm-key" />
      </Shut>
    );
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
    const view = keptTerm && keptLoaded.data ? keptLoaded.data : data;
    const own = view.own;
    const byId = new Map(view.items.map((i) => [i.id, i]));
    const tray = view.mine ? trayOf(view) : [];
    const carried = carrying ? (byId.get(carrying) ?? null) : null;
    const shown = picked ? (byId.get(picked) ?? null) : null;
    const standing = new Set(view.standing.map((s) => s.itemId));
    const pins = view.standing.filter((s) => s.surface === 'board').flatMap((s) => byId.get(s.itemId) ?? []);
    const stamp = stampOf ? view.stamps.find((s) => s.by.handle === stampOf) : undefined;
    const firstVisit = view.mine && !touched && tray.length > 0 && view.standing.length <= 4 && view.stamps.length === 0;
    const paint = view.mine ? view.items.filter((i) => i.kind === 'floor' || i.kind === 'wallpaper') : [];

    const reset = (): void => {
      setPicked(null);
      setCarrying(null);
      setStampOf(null);
      setSheet(null);
      setTarget(null);
      setAsking(false);
      setNote('');
    };
    const setDown = (item: rules.RoomItem, spot: rules.Spot | { auto: true }): void => {
      reset();
      setPicked(item.id);
      void act(() => api('PUT', `/api/v1/room/placements/${encodeURIComponent(item.id)}`, spot));
    };
    /** A piece chosen in the tray: straight onto the tile that was tapped when it fits there, carried otherwise. */
    const choose = (item: rules.RoomItem): void => {
      const others = view.standing.filter((s) => s.itemId !== item.id);
      if (item.kind === 'collectible') return setDown(item, { auto: true });
      if (target && rules.spotProblem(view.layout, others, { kind: item.kind, w: item.w, h: item.h }, target) === null) return setDown(item, target);
      reset();
      setPicked(item.id);
      setCarrying(item.id);
    };

    const line = note ? <span className="rm-bad">{note}</span> : stamp ? `@${stamp.by.handle} · ${day(stamp.day)}` : shown && !carried ? shown.name : promptLine(view, carried, firstVisit);

    body = (
      <>
        <Scene
          view={view}
          picked={picked}
          carry={carried ? { item: carried } : null}
          target={sheet === 'pieces' ? target : null}
          stampInk={STAMP_INK}
          pickedStamp={stampOf}
          onPiece={(id) => {
            const same = picked === id;
            reset();
            if (!same) setPicked(id);
          }}
          {...(view.mine && carried ? { onSpot: (spot: rules.Spot) => setDown(carried, spot) } : {})}
          {...(view.mine
            ? {
                onTile: (spot: rules.Spot) => {
                  reset();
                  setTarget(spot);
                  setSheet('pieces');
                },
              }
            : {})}
          onBoard={() => {
            if (view.mine && carried?.kind === 'collectible') return setDown(carried, { auto: true });
            const open = sheet === 'pins';
            reset();
            if (!open) setSheet('pins');
          }}
          onStamps={() => {
            const open = sheet === 'stamps';
            reset();
            if (!open) setSheet('stamps');
          }}
          onStamp={(who) => {
            const same = stampOf === who;
            reset();
            if (!same) setStampOf(who);
          }}
        />

        <header className="rm-top">
          <Leave />
          <div className="rm-plate">
            <h1 className="rm-name" {...(view.owner.handle.length > 12 ? { 'data-long': '' } : {})}>
              {view.mine || view.keptOn ? 'Your room' : `@${view.owner.handle}`}
            </h1>
            {own && own.kept.length > 0 ? (
              <button type="button" className="rm-term rm-term--key" onClick={() => (sheet === 'kept' ? reset() : (reset(), setSheet('kept')))} aria-label={`${view.term}. Look back at a kept room`}>
                {view.term}
                <Sprite name="undo" size={12} />
              </button>
            ) : (
              <p className="rm-term">{view.term}</p>
            )}
            {view.instagram && !view.keptOn ? (
              <a className="rm-ig" href={`https://www.instagram.com/${encodeURIComponent(view.instagram)}/`} target="_blank" rel="noopener noreferrer nofollow">
                IG @{view.instagram}
              </a>
            ) : null}
            {view.own?.party ? (
              <Link className="rm-party" href="/shop" aria-label={`${view.own.party.name} party, to ${day(view.own.party.until)}. Open the shop`}>
                <Sprite name="snow" size={16} />
                {view.own.party.name}
              </Link>
            ) : null}
          </div>
          {view.keptOn ? (
            <button
              type="button"
              className="rm-key rm-now"
              onClick={() => {
                reset();
                setKeptTerm(null);
              }}
            >
              Now
            </button>
          ) : view.mine && player ? (
            <Link className="rm-purse" href="/shop" aria-label="Your tickets. Open the shop">
              <Tickets amount={player.tickets} />
            </Link>
          ) : (
            <Link className="rm-round" href="/room" aria-label="Your room">
              <Sprite name="bed" size={20} />
            </Link>
          )}
        </header>

        <div className="rm-bottom">
          <p className="rm-line" role="status">
            {line}
          </p>

          {shown && !carried && !sheet ? (
            <div className="rm-card">
              <span className="rm-card-art">
                <ItemArt art={shown.art} />
              </span>
              {view.mine ? <p className="rm-small">{historyLine(shown)}</p> : null}
              {view.mine && standing.has(shown.id) ? (
                <span className="rm-card-keys">
                  {shown.kind === 'collectible' ? null : (
                    <button
                      type="button"
                      className="rm-key"
                      disabled={busy}
                      onClick={() => {
                        setSheet(null);
                        setCarrying(shown.id);
                      }}
                    >
                      Move
                    </button>
                  )}
                  <button
                    type="button"
                    className="rm-key rm-key--quiet"
                    disabled={busy}
                    onClick={() => {
                      reset();
                      void act(() => api('DELETE', `/api/v1/room/placements/${encodeURIComponent(shown.id)}`));
                    }}
                  >
                    Put away
                  </button>
                </span>
              ) : null}
            </div>
          ) : null}

          {stamp && !sheet ? (
            <div className="rm-card">
              <span className="rm-card-art" style={{ color: STAMP_INK[stamp.stamp] }}>
                <Sprite name={stamp.stamp} size={32} />
              </span>
              <span className="rm-card-keys">
                <Link className="rm-key rm-key--quiet" href={`/room/${encodeURIComponent(stamp.by.handle)}`}>
                  {view.mine ? 'Visit back' : 'Visit'}
                </Link>
                {view.mine ? (
                  <button
                    type="button"
                    className="rm-key rm-key--quiet"
                    disabled={busy}
                    onClick={() => {
                      reset();
                      void act(() => api('DELETE', `/api/v1/room/stamps/${encodeURIComponent(stamp.by.handle)}`));
                    }}
                  >
                    Take down
                  </button>
                ) : null}
              </span>
            </div>
          ) : null}

          {carried ? (
            <button type="button" className="rm-key rm-key--quiet" onClick={reset}>
              Never mind
            </button>
          ) : null}

          {!view.mine && !view.keptOn && view.myStamp === null && !stamp && !sheet ? (
            <div className="rm-ink" role="group" aria-label="Leave a stamp">
              {rules.STAMPS.map((id) => (
                <button key={id} type="button" className="rm-stamp" style={{ color: STAMP_INK[id] }} aria-label={`Stamp: ${id}`} disabled={busy} onClick={() => void act(() => api('POST', `/api/v1/rooms/${encodeURIComponent(view.owner.handle)}/stamp`, { stamp: id }))}>
                  <Sprite name={id} size={24} />
                </button>
              ))}
            </div>
          ) : null}

          {view.mine && own && !carried && !sheet && !shown && !stamp ? (
            <nav className="rm-dock" aria-label="Your room">
              <button type="button" className="rm-dock-key" onClick={() => setSheet('pieces')} {...(firstVisit ? { 'data-first': '' } : {})}>
                <span className="rm-round">
                  <Sprite name="chest" size={24} />
                  {tray.length > 0 ? <span className="rm-count">{tray.length}</span> : null}
                </span>
                Pieces
              </button>
              <button type="button" className="rm-dock-key" onClick={() => setSheet('paint')}>
                <span className="rm-round">
                  <Sprite name="bucket" size={24} />
                </span>
                Paint
              </button>
              <button type="button" className="rm-dock-key" onClick={() => setSheet('door')}>
                <span className="rm-round">
                  <Sprite name={ENTRY[own.entry].icon} size={24} />
                </span>
                Door
              </button>
              <button type="button" className="rm-dock-key" onClick={() => setSheet('grow')}>
                <span className="rm-round">
                  <Sprite name="plus" size={24} />
                </span>
                Grow
              </button>
            </nav>
          ) : null}

          {sheet === 'pieces' && view.mine ? (
            <Sheet title="Pieces" onClose={reset}>
              {tray.length > 0 ? (
                <ul className="rm-tray" aria-label="Not in the room yet">
                  {tray.map((item) => (
                    <li key={item.id}>
                      <button type="button" className="rm-slot" aria-label={`Place ${item.name}`} disabled={busy} onClick={() => choose(item)}>
                        <ItemArt art={item.art} />
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="rm-small">Everything you own is out. The shop has more.</p>
              )}
              <div className="rm-row">
                <Link className="rm-key rm-key--quiet" href="/shop">
                  Shop
                </Link>
                {asking ? (
                  <span className="rm-ask" role="alertdialog" aria-label="Clear the room?">
                    <span className="rm-small">Everything goes back to your locker.</span>
                    <button
                      type="button"
                      className="rm-key rm-key--bad"
                      disabled={busy}
                      onClick={() => {
                        reset();
                        void act(() => api('POST', '/api/v1/room/clear', {}));
                      }}
                    >
                      Clear it
                    </button>
                    <button type="button" className="rm-key rm-key--quiet" onClick={() => setAsking(false)}>
                      Keep it
                    </button>
                  </span>
                ) : view.standing.length > 0 ? (
                  <button type="button" className="rm-key rm-key--quiet" onClick={() => setAsking(true)}>
                    Clear room
                  </button>
                ) : null}
              </div>
            </Sheet>
          ) : null}

          {sheet === 'paint' && own ? (
            <Sheet title="Paint" onClose={reset}>
              {(['floor', 'wallpaper'] as const).map((kind) => {
                const mine = paint.filter((i) => i.kind === kind);
                return (
                  <div key={kind} className="rm-shelf">
                    <h3 className="rm-label">{kind === 'floor' ? 'Floor' : 'Walls'}</h3>
                    {mine.length > 0 ? (
                      <ul className="rm-tray rm-tray--swatches">
                        {mine.map((item) => {
                          const on = (kind === 'floor' ? own.floorId : own.wallpaperId) === item.id;
                          return (
                            <li key={item.id}>
                              <button type="button" className="rm-slot" data-kind={kind} aria-pressed={on} aria-label={`${item.name}, ${kind}`} disabled={busy} onClick={() => void act(() => api('PUT', `/api/v1/room/${kind}`, { itemId: on ? null : item.id }))}>
                                <ItemArt art={item.art} />
                              </button>
                            </li>
                          );
                        })}
                      </ul>
                    ) : (
                      <Link className="rm-key rm-key--quiet" href="/shop">
                        Shop
                      </Link>
                    )}
                  </div>
                );
              })}
            </Sheet>
          ) : null}

          {sheet === 'door' ? (
            <Sheet title="Who can visit" onClose={reset}>
              <DoorSheet view={view} act={act} busy={busy} />
            </Sheet>
          ) : null}

          {sheet === 'grow' ? (
            <Sheet title="More room" onClose={reset}>
              <GrowSheet view={view} act={act} busy={busy} />
            </Sheet>
          ) : null}

          {sheet === 'kept' && own ? (
            <Sheet title="Kept rooms" onClose={reset}>
              <div className="rm-choices">
                {own.kept.map((k) => (
                  <button
                    key={k.term}
                    type="button"
                    className="rm-choice"
                    onClick={() => {
                      reset();
                      setKeptTerm(k.term);
                    }}
                  >
                    <Sprite name="bed" size={16} />
                    {k.name}
                  </button>
                ))}
              </div>
              <p className="rm-small">Your room as it stood on the last day of classes.</p>
            </Sheet>
          ) : null}

          {sheet === 'stamps' ? (
            <Sheet title="Stamps" onClose={reset}>
              <ul className="rm-pins">
                {view.stamps.map((left) => (
                  <li key={left.by.handle} className="rm-pinned">
                    <span className="rm-card-art" style={{ color: STAMP_INK[left.stamp] }}>
                      <Sprite name={left.stamp} size={32} />
                    </span>
                    <span>
                      <Link href={`/room/${encodeURIComponent(left.by.handle)}`}>
                        <strong>@{left.by.handle}</strong>
                      </Link>
                      <span className="rm-small">{day(left.day)}</span>
                    </span>
                    {view.mine ? (
                      <button
                        type="button"
                        className="rm-round rm-round--small"
                        disabled={busy}
                        aria-label={`Take down the stamp from @${left.by.handle}`}
                        onClick={() => void act(() => api('DELETE', `/api/v1/room/stamps/${encodeURIComponent(left.by.handle)}`))}
                      >
                        <Sprite name="cross" size={16} />
                      </button>
                    ) : null}
                  </li>
                ))}
              </ul>
            </Sheet>
          ) : null}

          {sheet === 'pins' ? (
            <Sheet title="Corkboard" onClose={reset}>
              {pins.length > 0 ? (
                <ul className="rm-pins">
                  {pins.map((pin) => (
                    <li key={pin.id} className="rm-pinned">
                      <span className="rm-card-art">
                        <ItemArt art={pin.art} />
                      </span>
                      <span>
                        <strong>{pin.name}</strong>
                        {view.mine ? <span className="rm-small">{historyLine(pin)}</span> : null}
                      </span>
                      {view.mine ? (
                        <button
                          type="button"
                          className="rm-round rm-round--small"
                          disabled={busy}
                          aria-label={`Unpin ${pin.name}`}
                          onClick={() => void act(() => api('DELETE', `/api/v1/room/placements/${encodeURIComponent(pin.id)}`))}
                        >
                          <Sprite name="cross" size={16} />
                        </button>
                      ) : null}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="rm-small">{view.mine ? 'Pins come from drops around campus. Scan one and it lands here.' : 'No pins yet.'}</p>
              )}
            </Sheet>
          ) : null}
        </div>
      </>
    );
  }

  return (
    <div className="rm rm-game" style={roomStyle('room')}>
      <title>{`${data && data.closed === undefined && !data.mine ? `@${data.owner.handle}` : whose === 'Your room' ? 'Room' : whose} · Afterclass`}</title>
      {body}
    </div>
  );
}

/** The page at /room/<handle>. */
export function VisitRoom(): ReactElement {
  const { handle } = useParams<{ handle: string }>();
  return <RoomPage handle={decodeURIComponent(handle)} />;
}
