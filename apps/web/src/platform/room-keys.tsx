'use client';

// apps/web — what a player presses in the room (docs/ROOM.md §12): the dock of keys along the bottom,
// five places wide with the way out always in the first one, the one-row strips that open in its place,
// and the four keys that slide a picked piece a step. They only draw and report a press; what a press
// does is room.tsx's, and what it may do is the server's.
import { useEffect, useRef, type CSSProperties, type ReactElement, type ReactNode } from 'react';
import Link from 'next/link';
import { art, room as rules } from '@quad/core';
import { useWayBack } from './motion';
import { Avatar, ItemArt, Sprite, type SpriteName } from './pixels';
import { Tickets } from './ui';

export const STAMP_INK: Readonly<Record<rules.StampId, string>> = { star: '#ffd635', heart: '#ff4d8f', bolt: '#51e9f4', crown: '#ff7a1a', flame: '#f0384c', snow: '#c2fbff' };
export const ENTRY: Readonly<Record<rules.Entry, { readonly label: string; readonly icon: SpriteName }>> = {
  friends: { label: 'Friends', icon: 'heart' },
  campus: { label: 'Campus', icon: 'eye' },
  nobody: { label: 'Nobody', icon: 'lock' },
};
const EXPANSION: Readonly<Record<rules.Expansion, string>> = { loft: 'Loft', nook: 'Desk nook' };

// ---- The dock ----------------------------------------------------------------------------------------

interface DockKey {
  /** What it says under it. */
  readonly label: string;
  readonly icon: SpriteName;
  /** Drawn in place of the icon, in a key wide enough for it (a price). */
  readonly face?: ReactNode;
  /** Its place in the dock, 1 to 5, and how many it takes up. */
  readonly at: number;
  readonly span?: number;
  /** The one key the dock is for. */
  readonly go?: boolean;
  /** Which way the arrow points. */
  readonly way?: Way;
  readonly count?: number;
  readonly first?: boolean;
  readonly ink?: string;
  readonly disabled?: boolean;
  /** Set on a key that opens something: whether it is open. */
  readonly open?: boolean;
  /** Read out in place of the label, where the label is too short to say it. */
  readonly says?: string;
  readonly onPress?: () => void;
  readonly href?: string;
  /** The link leaves Afterclass. */
  readonly away?: boolean;
}

type Way = 'ne' | 'se' | 'sw' | 'down';

/**
 * The keys along the bottom. The dock is five places wide on every screen of the room, so a key does
 * not move when the keys beside it change. The first place, the bottom left corner, is the way out
 * (`leave`), and the one key a dock is for ends it on the right. A dock that puts
 * something down has no way out and leaves that place to a key that keeps the dock as it is, or to
 * nothing: a second tap on Lock, Put away or Buy never walks out of the room.
 */
export function Dock({ name, keys, leave = false }: { readonly name: string; readonly keys: readonly DockKey[]; /** An address when the way out always goes to one page. */ readonly leave?: boolean | string }): ReactElement {
  return (
    <nav className="rm-dock" aria-label={name}>
      {leave ? <Leave {...(typeof leave === 'string' ? { to: leave } : {})} /> : null}
      {keys.map((key) => {
        const place: CSSProperties = { gridColumn: `${key.at} / span ${key.span ?? 1}` };
        const inside = (
          <>
            <span className={`rm-round${key.go ? ' rm-round--go' : ''}`} {...(key.ink ? { style: { color: key.ink } } : {})}>
              {key.face ?? <Sprite name={key.icon} size={24} {...(key.way ? { className: `rm-way-${key.way}` } : {})} />}
              {key.count ? <span className="rm-count">{key.count}</span> : null}
            </span>
            {key.label}
          </>
        );
        const says = { ...(key.says ? { 'aria-label': key.says } : {}), ...((key.span ?? 1) > 1 ? { 'data-wide': '' } : {}) };
        if (key.href && key.away) {
          return (
            <a key={key.label} className="rm-dock-key" style={place} href={key.href} target="_blank" rel="noopener noreferrer nofollow" {...says}>
              {inside}
            </a>
          );
        }
        if (key.href) {
          return (
            <Link key={key.label} className="rm-dock-key" style={place} href={key.href} {...says}>
              {inside}
            </Link>
          );
        }
        return (
          <button key={key.label} type="button" className="rm-dock-key" style={place} disabled={key.disabled} onClick={key.onPress} {...(key.first ? { 'data-first': '' } : {})} {...(key.open !== undefined ? { 'aria-expanded': key.open } : {})} {...says}>
            {inside}
          </button>
        );
      })}
    </nav>
  );
}

/** The way out: the room covers the whole screen, so it carries its own, in the dock's first place. */
function Leave({ to }: { readonly to?: string }): ReactElement {
  // Back to the screen the room was opened from (platform/motion.tsx), not always the feed.
  const back = useWayBack();
  return (
    <Link className="rm-dock-key rm-leave" style={{ gridColumn: 1 }} href={to ?? back} aria-label="Leave the room">
      <span className="rm-round">
        <Sprite name="undo" size={24} />
      </span>
      Leave
    </Link>
  );
}

/** What the owner opens their room's rows with: the one opened most in the corner, the one opened least beside the way out. */
export function OwnDock({ entry, pieces, first, onOpen }: { readonly entry: rules.Entry; readonly pieces: number; readonly first: boolean; readonly onOpen: (strip: 'pieces' | 'paint' | 'door' | 'grow') => void }): ReactElement {
  return (
    <Dock
      name="Your room"
      leave
      keys={[
        { label: 'Grow', icon: 'plus', at: 2, onPress: () => onOpen('grow') },
        { label: 'Door', icon: ENTRY[entry].icon, at: 3, onPress: () => onOpen('door') },
        { label: 'Paint', icon: 'bucket', at: 4, onPress: () => onOpen('paint') },
        { label: 'Pieces', icon: 'chest', at: 5, count: pieces, first, onPress: () => onOpen('pieces') },
      ]}
    />
  );
}

/**
 * A picked piece: turn it, up to the loft or down, put it away, lock it. The keys keep their places from
 * one piece to the next. For something from the shop that is only being tried (`offer`), the lock is what
 * buys it. Buying takes two presses unless it is free, and the key that spends is not where the first one
 * was, so a double tap spends nothing; nor is it where Leave comes back once the piece is theirs.
 */
export function PieceDock({
  name,
  offer,
  loft,
  turns,
  busy,
  onAway,
  onLift,
  onLock,
  onTurn,
  onBuy,
  onSpend,
  onBack,
}: {
  readonly name: string;
  readonly offer: { readonly price: number; readonly tickets: number; readonly sure: boolean } | null;
  /** Where the piece is, in a room with a loft it could stand on. */
  readonly loft: 'up' | 'down' | null;
  readonly turns: boolean;
  readonly busy: boolean;
  readonly onAway: () => void;
  readonly onLift: () => void;
  readonly onLock: () => void;
  readonly onTurn: () => void;
  readonly onBuy: () => void;
  readonly onSpend: () => void;
  readonly onBack: () => void;
}): ReactElement {
  if (offer?.sure) {
    return (
      <Dock
        name={name}
        keys={[
          { label: `Spend ${offer.price.toLocaleString('en-US')}`, icon: 'ticket', at: 2, span: 2, go: true, disabled: busy, onPress: onSpend },
          { label: 'Back', icon: 'undo', at: 4, span: 2, disabled: busy, onPress: onBack },
        ]}
      />
    );
  }
  const keys: DockKey[] = [
    ...(turns ? [{ label: 'Turn', icon: 'redo', at: 1, span: loft ? 1 : 2, disabled: busy, onPress: onTurn } as const] : []),
    ...(loft ? [{ label: loft === 'up' ? 'Floor' : 'Loft', icon: 'corner', way: loft === 'up' ? 'sw' : 'ne', at: 2, disabled: busy, onPress: onLift } as const] : []),
    { label: offer ? 'Put back' : 'Put away', icon: offer ? 'cross' : 'chest', at: 3, disabled: busy, onPress: onAway },
    offer
      ? { label: offer.price === 0 ? 'Get it' : 'Buy', icon: 'ticket', face: offer.price === 0 ? 'Free' : <Tickets amount={offer.price} />, at: 4, span: 2, go: true, disabled: busy || offer.price > offer.tickets, onPress: onBuy }
      : { label: 'Lock', icon: 'lock', at: 4, span: 2, go: true, onPress: onLock },
  ];
  return <Dock name={name} keys={keys} />;
}

/** A stamp on the wall: go see who left it, or take it down. */
export function StampDock({ stamp, mine, busy, onTakeDown, onDone }: { readonly stamp: rules.RoomStamp; readonly mine: boolean; readonly busy: boolean; readonly onTakeDown: () => void; readonly onDone: () => void }): ReactElement {
  return (
    <Dock
      name={`Stamp from @${stamp.by.handle}`}
      leave
      keys={[
        { label: 'Done', icon: 'check', at: 2, onPress: onDone },
        ...(mine ? [{ label: 'Take down', icon: 'eraser', at: 3, disabled: busy, onPress: onTakeDown } as const] : []),
        { label: mine ? 'Visit back' : 'Visit', icon: 'bed', at: mine ? 4 : 3, span: mine ? 2 : 3, go: true, href: `/room/${encodeURIComponent(stamp.by.handle)}` },
      ]}
    />
  );
}

/** Someone else's room: leave a stamp, see their Instagram, go home. Staff looking in leave no mark. */
export function VisitDock({ view, stamping, busy, onStamp }: { readonly view: Pick<rules.RoomView, 'owner' | 'instagram' | 'myStamp'>; readonly stamping: boolean; readonly busy: boolean; readonly onStamp: () => void }): ReactElement {
  const wide = view.instagram ? { at: 4, span: 2 } : { at: 3, span: 3 };
  const keys: DockKey[] = [{ label: 'My room', icon: 'bed', at: 2, href: '/room' }];
  if (view.instagram) keys.push({ label: 'Insta', icon: 'camera', at: 3, says: `Instagram: @${view.instagram}`, href: `https://www.instagram.com/${encodeURIComponent(view.instagram)}/`, away: true });
  if (view.myStamp) keys.push({ label: 'Stamped', icon: view.myStamp, ink: STAMP_INK[view.myStamp], ...wide, disabled: true });
  else if (view.myStamp === null) keys.push({ label: 'Stamp', icon: 'star', ...wide, go: true, disabled: busy, open: stamping, onPress: onStamp });
  return <Dock name={`The room of @${view.owner.handle}`} keys={keys} leave />;
}

/** A room kept at the end of a term: nothing in it moves, and one key goes back to the room as it is. */
export function KeptDock({ term, onNow }: { readonly term: string; readonly onNow: () => void }): ReactElement {
  return <Dock name={term} keys={[{ label: 'Now', icon: 'clock', at: 4, span: 2, go: true, onPress: onNow }]} leave />;
}

const STEPS_ON: Readonly<Record<'floor' | 'wall', ReadonlyArray<{ readonly says: string; readonly by: readonly [number, number]; readonly icon: SpriteName; readonly way?: Way }>>> = {
  floor: [
    { says: 'Slide up and left', by: [-1, 0], icon: 'corner' },
    { says: 'Slide up and right', by: [0, -1], icon: 'corner', way: 'ne' },
    { says: 'Slide down and left', by: [0, 1], icon: 'corner', way: 'sw' },
    { says: 'Slide down and right', by: [1, 0], icon: 'corner', way: 'se' },
  ],
  wall: [
    { says: 'Slide left along the wall', by: [-1, 0], icon: 'corner' },
    { says: 'Slide up', by: [0, -1], icon: 'up' },
    { says: 'Slide down', by: [0, 1], icon: 'up', way: 'down' },
    { says: 'Slide right along the wall', by: [1, 0], icon: 'corner', way: 'se' },
  ],
};

/** Four keys over the dock: one step of the picked piece along each side of the floor, or of the wall. */
export function StepKeys({ on, onStep }: { readonly on: rules.Surface; readonly onStep: (dx: number, dy: number) => void }): ReactElement {
  return (
    <div className="rm-nudge" role="group" aria-label="Slide it a step">
      {STEPS_ON[on === 'wall' ? 'wall' : 'floor'].map(({ says, by, icon, way }) => (
        <button key={says} type="button" className="rm-round rm-round--small" onClick={() => onStep(by[0], by[1])} aria-label={says}>
          <Sprite name={icon} size={16} {...(way ? { className: `rm-way-${way}` } : {})} />
        </button>
      ))}
    </div>
  );
}

// ---- The strips --------------------------------------------------------------------------------------

/**
 * One row where the dock was, scrolled sideways, so the room stays in view over it. `over` is a line of
 * keys on top of the row. It closes on the right: on the left, a second tap would land on Leave.
 */
export function Strip({ name, onClose, over, wraps = false, children }: { /** More than fits goes on a second row: nothing in it is out of sight. */ readonly wraps?: boolean; readonly name: string; readonly onClose: () => void; readonly over?: ReactNode; readonly children: ReactNode }): ReactElement {
  return (
    <section className="rm-strip" aria-label={name} data-wraps={wraps ? '' : undefined}>
      {over ? <div className="rm-over">{over}</div> : null}
      <ul className="rm-tray">{children}</ul>
      <button type="button" className="rm-round rm-round--small" onClick={onClose} aria-label="Close">
        <Sprite name="cross" size={16} />
      </button>
    </section>
  );
}

/** A break in the row: what is yours on one side, what is for sale on the other. */
const Rule = (): ReactElement => <li className="rm-rule" aria-hidden="true" />;

/** What it costs, on a yellow ticket; dim when the player does not have that many. */
function Price({ price, short }: { readonly price: number; readonly short: boolean }): ReactElement {
  return (
    <span className="rm-tag" {...(short ? { 'data-short': '' } : {})}>
      {price === 0 ? 'Free' : price.toLocaleString('en-US')}
    </span>
  );
}

const forTickets = (price: number): string => (price === 0 ? 'free' : `${price.toLocaleString('en-US')} ${price === 1 ? 'ticket' : 'tickets'}`);

interface Shelf {
  readonly items: readonly rules.ForSale[];
  readonly tickets: number;
  readonly onTry: (item: rules.ForSale) => void;
  /** Only when the shop did not answer: ask it again. */
  readonly onRetry?: () => void;
}

/** First in the row when the shop did not answer, where no length of row can hide it: a key that asks again. */
function Unread({ shelf, alone }: { readonly shelf: Shelf; readonly alone: boolean }): ReactElement | null {
  if (!shelf.onRetry) return null;
  return (
    <>
      <li>
        <button type="button" className="rm-slot rm-slot--named" aria-label="Try again: the shop" onClick={shelf.onRetry}>
          <Sprite name="ticket" size={24} />
          Try again
        </button>
      </li>
      {alone ? null : <Rule />}
    </>
  );
}

/** What the shop has for the room, one slot each: a tap tries it where it would go. */
function Shelved({ shelf, on }: { readonly shelf: Shelf; readonly on?: string | null }): ReactNode {
  return shelf.items.map((item) => (
    <li key={item.id}>
      <button type="button" className="rm-slot" data-kind={item.kind} aria-label={`Try ${item.name}, ${forTickets(item.price)}`} {...(on !== undefined ? { 'aria-pressed': on === item.id } : {})} onClick={() => shelf.onTry(item)}>
        <ItemArt art={art.onShelf(item.art)} />
        <Price price={item.price} short={item.price > shelf.tickets} />
      </button>
    </li>
  ));
}

/** Pieces: the ones not in the room yet, the eraser that clears it, then the ones for sale. */
export function PiecesStrip({
  tray,
  shelf,
  atShelf,
  canClear,
  asking,
  busy,
  onAsk,
  onClear,
  onChoose,
  onClose,
}: {
  readonly tray: readonly rules.RoomItem[];
  readonly shelf: Shelf;
  /** Opened by the ticket purse: the row starts at what is for sale. */
  readonly atShelf: boolean;
  readonly canClear: boolean;
  readonly asking: boolean;
  readonly busy: boolean;
  readonly onAsk: (asking: boolean) => void;
  readonly onClear: () => void;
  readonly onChoose: (item: rules.RoomItem) => void;
  readonly onClose: () => void;
}): ReactElement {
  const start = useRef<HTMLSpanElement | null>(null);
  const stocked = shelf.items.length > 0;
  useEffect(() => {
    if (atShelf && stocked) start.current?.scrollIntoView({ inline: 'start', block: 'nearest' });
  }, [atShelf, stocked]);
  return (
    <Strip
      name="Pieces"
      onClose={onClose}
      over={
        asking ? (
          <span className="rm-ask" role="alertdialog" aria-label="Put everything away?">
            <span className="rm-ask-line">Put everything away?</span>
            <button type="button" className="rm-key rm-key--bad" disabled={busy} onClick={onClear}>
              Clear it
            </button>
            <button type="button" className="rm-key rm-key--quiet" onClick={() => onAsk(false)}>
              Keep it
            </button>
          </span>
        ) : null
      }
    >
      <Unread shelf={shelf} alone={tray.length === 0 && !canClear} />
      {tray.map((item) => (
        <li key={item.id}>
          <button type="button" className="rm-slot" aria-label={`Place ${item.name}`} disabled={busy} onClick={() => onChoose(item)}>
            <ItemArt art={art.onShelf(item.art)} />
          </button>
        </li>
      ))}
      {canClear ? (
        <li>
          <button type="button" className="rm-slot rm-slot--key" aria-label="Clear the room" aria-expanded={asking} disabled={busy} onClick={() => onAsk(!asking)}>
            <Sprite name="eraser" size={24} />
          </button>
        </li>
      ) : null}
      {stocked ? (
        <li className="rm-rule" aria-hidden="true">
          <span ref={start} />
        </li>
      ) : null}
      <Shelved shelf={shelf} />
    </Strip>
  );
}

/** Paint: the floors as they lie and the walls as they lean, yours and then the ones for sale. */
export function PaintStrip({
  paint,
  own,
  shelf,
  trying,
  busy,
  over,
  onPaint,
  onClose,
}: {
  readonly paint: readonly rules.RoomItem[];
  readonly own: Pick<NonNullable<rules.RoomView['own']>, 'floorId' | 'wallpaperId'>;
  readonly shelf: Shelf;
  readonly trying: string | null;
  readonly busy: boolean;
  /** The one being tried: its name and the key that buys it. */
  readonly over: ReactNode;
  readonly onPaint: (item: rules.RoomItem, on: boolean) => void;
  readonly onClose: () => void;
}): ReactElement {
  return (
    <Strip name="Paint" onClose={onClose} over={over}>
      <Unread shelf={shelf} alone={paint.length === 0} />
      {paint.map((item) => {
        const on = !trying && (item.kind === 'floor' ? own.floorId : own.wallpaperId) === item.id;
        return (
          <li key={item.id}>
            <button type="button" className="rm-slot" data-kind={item.kind} aria-pressed={on} aria-label={`${item.name}, ${item.kind}`} disabled={busy} onClick={() => onPaint(item, on)}>
              <ItemArt art={item.art} />
            </button>
          </li>
        );
      })}
      {paint.length > 0 && shelf.items.length > 0 ? <Rule /> : null}
      <Shelved shelf={shelf} on={trying} />
    </Strip>
  );
}

/** What room of the week means for a room that can be picked: whose doors it opens, and until when. */
export function weekLine(mine: boolean): string {
  return mine ? 'Yours is the room of the week. Campus can visit until Monday.' : 'If yours is room of the week, campus can visit until Monday.';
}

/** Who may come in, the hall the room is in, the room of the week, and who has been by. */
export function DoorStrip({ own, hall, busy, onEntry, onHall, onClose }: { readonly own: NonNullable<rules.RoomView['own']>; readonly hall: string | null; readonly busy: boolean; readonly onEntry: (entry: rules.Entry) => void; readonly onHall: () => void; readonly onClose: () => void }): ReactElement {
  const week = own.week && !own.week.mine ? own.week.card : null;
  return (
    <Strip name="Who can visit" onClose={onClose}>
      {rules.ENTRIES.map((entry) => (
        <li key={entry}>
          <button type="button" className="rm-slot rm-slot--named" aria-pressed={own.entry === entry} disabled={busy} onClick={() => onEntry(entry)}>
            <Sprite name={ENTRY[entry].icon} size={24} />
            {ENTRY[entry].label}
          </button>
        </li>
      ))}
      <Rule />
      <li>
        <button type="button" className="rm-slot rm-slot--named" aria-label={`Hall, where you live: ${hall ?? 'pick your building'}`} onClick={onHall}>
          <Sprite name="home" size={24} />
          Hall
        </button>
      </li>
      {week || own.visitors.length > 0 ? <Rule /> : null}
      {week ? (
        <li>
          <Link className="rm-chip" href={`/room/${encodeURIComponent(week.handle)}`} aria-label={`Room of the week: @${week.handle}`}>
            <Sprite name="star" size={24} className="rm-star" />
            <Avatar card={week} size={32} />@{week.handle}
          </Link>
        </li>
      ) : null}
      {own.visitors.map((v) => (
        <li key={v.card.handle}>
          <Link className="rm-chip" href={`/room/${encodeURIComponent(v.card.handle)}`}>
            <Avatar card={v.card} size={32} />@{v.card.handle}
          </Link>
        </li>
      ))}
    </Strip>
  );
}

/** What the loan asks of a player, or what taking one means: one line over the strip. */
export function growLine(own: Pick<NonNullable<rules.RoomView['own']>, 'loan' | 'next'>): string {
  if (own.loan) return 'Half of what you earn playing goes here. No interest, no deadline.';
  return own.next ? 'Yours right away. Half of what you earn playing pays it off.' : '';
}

/** More room: the loan being paid, or the next one to take. */
export function GrowStrip({ own, busy, onGrow, onClose }: { readonly own: NonNullable<rules.RoomView['own']>; readonly busy: boolean; readonly onGrow: (expansion: rules.Expansion) => void; readonly onClose: () => void }): ReactElement {
  const { loan, next } = own;
  return (
    <Strip name="More room" onClose={onClose}>
      {loan ? (
        <li className="rm-wide">
          <div className="rm-loan" role="img" aria-label={`${EXPANSION[loan.expansion]} loan: ${loan.paid} of ${loan.amount} tickets paid`}>
            <span className="rm-loan-bar" style={{ width: `${(loan.paid / loan.amount) * 100}%` }} />
            <span className="rm-loan-n">
              {EXPANSION[loan.expansion]} {loan.paid.toLocaleString('en-US')} / {loan.amount.toLocaleString('en-US')}
            </span>
          </div>
        </li>
      ) : null}
      {next ? (
        <li className="rm-wide">
          <button type="button" className="rm-key" disabled={busy} onClick={() => onGrow(next.expansion)}>
            Add a {EXPANSION[next.expansion].toLowerCase()} <Tickets amount={next.amount} />
          </button>
        </li>
      ) : null}
      {!loan && !next ? <li className="rm-wide">As big as it gets.</li> : null}
    </Strip>
  );
}

/** The rooms kept at the end of each term. */
export function KeptStrip({ kept, onOpen, onClose }: { readonly kept: NonNullable<rules.RoomView['own']>['kept']; readonly onOpen: (term: string) => void; readonly onClose: () => void }): ReactElement {
  return (
    <Strip name="Kept rooms" onClose={onClose}>
      {kept.map((k) => (
        <li key={k.term}>
          <button type="button" className="rm-chip" onClick={() => onOpen(k.term)}>
            <Sprite name="bed" size={24} />
            {k.name}
          </button>
        </li>
      ))}
    </Strip>
  );
}

/** Every stamp on the wall, when there are more than it shows. */
export function StampsStrip({ stamps, onOpen, onClose }: { readonly stamps: readonly rules.RoomStamp[]; readonly onOpen: (handle: string) => void; readonly onClose: () => void }): ReactElement {
  return (
    <Strip name="Stamps" onClose={onClose}>
      {stamps.map((left) => (
        <li key={left.by.handle}>
          <button type="button" className="rm-chip" onClick={() => onOpen(left.by.handle)} aria-label={`Stamp from @${left.by.handle}`}>
            <span className="rm-mark" style={{ color: STAMP_INK[left.stamp] }}>
              <Sprite name={left.stamp} size={24} />
            </span>
            @{left.by.handle}
          </button>
        </li>
      ))}
    </Strip>
  );
}

/** The corkboard up close. */
export function Pins({ pins, onOpen }: { readonly pins: readonly rules.RoomItem[]; readonly onOpen: (itemId: string) => void }): ReactElement {
  return (
    <>
      {pins.map((pin) => (
        <li key={pin.id}>
          <button type="button" className="rm-slot" onClick={() => onOpen(pin.id)} aria-label={pin.name}>
            <ItemArt art={art.onShelf(pin.art)} />
          </button>
        </li>
      ))}
    </>
  );
}

/** Somebody else's corkboard: what they have pinned to it. */
export function PinsStrip({ pins, onOpen, onClose }: { readonly pins: readonly rules.RoomItem[]; readonly onOpen: (itemId: string) => void; readonly onClose: () => void }): ReactElement {
  return (
    <Strip name="Corkboard" onClose={onClose}>
      <Pins pins={pins} onOpen={onOpen} />
      {pins.length === 0 ? <li className="rm-wide">No pins yet.</li> : null}
    </Strip>
  );
}
