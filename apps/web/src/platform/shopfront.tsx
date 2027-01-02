'use client';

// apps/web — the shop as a place (docs/FRONTEND.md §9d-3). It is one screen that never scrolls as a
// page: a row of aisles along the top, the aisles themselves side by side to be swiped through, and in
// each one the goods standing on shelves with their price hung under them. A tap brings a thing up on a
// tray from the bottom, on you or on a stand, with the one key that buys it. Every price, count and
// closing time here is what the server sent: the page shows them, never works one out, never sends one
// the player was not shown.
import './shopfront.css';
import { useEffect, useRef, useState, type CSSProperties, type ReactElement } from 'react';
import Link from 'next/link';
import type { art, platform } from '@quad/core';
import { feel } from './native';
import { Avatar, ItemArt, Pixels, Sprite, type SpriteName } from './pixels';
import type { Player } from './player';
import { KIND_LABEL, rarityOf, wearing } from './wardrobe';

// ---- What stands where --------------------------------------------------------------------------------

export type AisleKey = 'window' | 'room' | 'paint' | 'frames' | 'banners' | 'titles' | 'quad' | 'crews' | 'finds' | 'students' | 'yours';

/** The aisles from left to right. The window has a bit of everything and what is leaving soon; the last has what they own already. */
export const AISLES: ReadonlyArray<{ readonly key: AisleKey; readonly label: string; readonly icon: SpriteName }> = [
  { key: 'window', label: 'Window', icon: 'star' },
  { key: 'room', label: 'Furniture', icon: 'chair' },
  { key: 'paint', label: 'Paint', icon: 'bucket' },
  { key: 'frames', label: 'Frames', icon: 'person' },
  { key: 'banners', label: 'Banners', icon: 'banner' },
  { key: 'titles', label: 'Titles', icon: 'crown' },
  { key: 'quad', label: 'Quad', icon: 'corner' },
  { key: 'crews', label: 'Crews', icon: 'flag' },
  { key: 'finds', label: 'Finds', icon: 'trophy' },
  { key: 'students', label: 'Students', icon: 'pencil' },
  { key: 'yours', label: 'Owned', icon: 'check' },
];

const AISLE_OF: Readonly<Record<art.ItemKind, AisleKey>> = {
  furniture: 'room',
  wall: 'room',
  floor: 'paint',
  wallpaper: 'paint',
  avatar: 'frames',
  frame: 'frames',
  banner: 'banners',
  title: 'titles',
  reticle: 'quad',
  emblem: 'crews',
  collectible: 'finds',
};

/** The aisle a thing stands in. What a student made has one of its own, whatever it is. */
export const aisleOf = (item: Pick<platform.ShopItem, 'kind' | 'shelves'>): AisleKey => (item.shelves.includes('community') ? 'students' : AISLE_OF[item.kind]);

/** Things that can still be bought first, the cheapest nearest; then what is yours, then what is gone, then what is only earned. */
export function shelved<T extends Pick<platform.ShopItem, 'price' | 'owned' | 'left'>>(items: readonly T[]): T[] {
  const rank = (i: T): number => (i.owned ? 1 : i.price === null ? 3 : i.left === 0 ? 2 : 0);
  return [...items].sort((a, b) => rank(a) - rank(b) || (a.price ?? 0) - (b.price ?? 0));
}

/** The aisles that have something on their shelves, each with its goods in the order they stand. */
export function stock(items: readonly platform.ShopItem[]): { readonly key: AisleKey; readonly label: string; readonly icon: SpriteName; readonly items: readonly platform.ShopItem[] }[] {
  return AISLES.map((aisle) => ({
    ...aisle,
    // The window keeps the order the shop dressed it in.
    items: aisle.key === 'window' ? items.filter((i) => i.shelves.includes('featured')) : aisle.key === 'yours' ? items.filter((i) => i.owned) : shelved(items.filter((i) => aisleOf(i) === aisle.key)),
  })).filter((aisle) => aisle.key === 'window' || aisle.items.length > 0);
}

/** What a link into the shop asks for (`/shop#<this>`): a thing by its id, with the aisle it stands in, or an aisle by its key. */
export function askedFor(hash: string, items: readonly platform.ShopItem[]): { readonly aisle: AisleKey; readonly item?: string } | null {
  let name: string;
  try {
    name = decodeURIComponent(hash.replace(/^#/, ''));
  } catch {
    return null;
  }
  if (name === FREEZE) return { aisle: 'window', item: FREEZE };
  const item = items.find((i) => i.id === name);
  if (item) return { aisle: aisleOf(item), item: item.id };
  const aisle = stock(items).find((a) => a.key === name);
  return aisle ? { aisle: aisle.key } : null;
}

/** On the counter under the window: what runs out or leaves, and can still be had. The window's own are not said twice. */
export const leaving = (items: readonly platform.ShopItem[]): platform.ShopItem[] =>
  shelved(items.filter((i) => !i.owned && i.price !== null && i.left !== 0 && (i.left !== undefined || i.until !== undefined) && !i.shelves.includes('featured')));

/** "2 days left", from the closing time the server sent. */
export function closing(until: string, now: number): string {
  const left = Date.parse(until) - now;
  const days = Math.floor(left / 86_400_000);
  if (days >= 1) return `${days} ${days === 1 ? 'day' : 'days'} left`;
  const hours = Math.max(1, Math.ceil(left / 3_600_000));
  return `${hours} ${hours === 1 ? 'hour' : 'hours'} left`;
}

export const n = (amount: number): string => amount.toLocaleString('en-US');

/** What hangs under a thing: its price, or why it has none for you. */
export function tagOf(item: Pick<platform.ShopItem, 'price' | 'owned' | 'left'>, tickets: number | null): { readonly text: string; readonly tone: 'price' | 'short' | 'owned' | 'off' } {
  if (item.owned) return { text: 'Yours', tone: 'owned' };
  if (item.price === null) return { text: 'Earned', tone: 'off' };
  if (item.left === 0) return { text: 'Sold out', tone: 'off' };
  return { text: item.price === 0 ? 'Free' : n(item.price), tone: tickets !== null && item.price > tickets ? 'short' : 'price' };
}

/** What a thing is, in a word: "Epic frame". Only a game's own name keeps its capital. */
export const rankOf = (item: Pick<platform.ShopItem, 'kind' | 'rarity'>): string => `${rarityOf(item.rarity).label} ${KIND_LABEL[item.kind].replace(/^[A-Z](?!uad\b)/, (first) => first.toLowerCase())}`;

/** The same, said aloud with the thing's name. */
export function spoken(item: Pick<platform.ShopItem, 'name' | 'kind' | 'rarity' | 'price' | 'owned' | 'left' | 'until'>, now: number): string {
  const price = item.owned ? 'yours' : item.price === null ? 'earned, not sold' : item.left === 0 ? 'sold out' : item.price === 0 ? 'free' : `${n(item.price)} ${item.price === 1 ? 'ticket' : 'tickets'}`;
  const last = item.owned || item.price === null || item.left === 0 ? '' : item.left !== undefined ? `, ${n(item.left)} left` : item.until ? `, ${closing(item.until, now)}` : '';
  return `${item.name}, ${rankOf(item)}, ${price}${last}`;
}

// ---- Drawing a thing ----------------------------------------------------------------------------------

/**
 * How many pixels one cell of a drawing takes in a box: the same whole number for every cell, so a
 * sprite is never blurred or uneven. A drawing finer than the box goes by halves. It is read off the
 * whole canvas the thing was drawn on, so things of one kind come out in one size of pixel.
 */
export function cellSize(rows: readonly string[], box: { readonly w: number; readonly h: number }, most = Infinity): number {
  const cell = Math.min(box.w / (rows[0]?.length || 1), box.h / Math.max(1, rows.length));
  return Math.min(most, cell >= 1 ? Math.floor(cell) : cell >= 0.5 ? 0.5 : cell);
}

/** A drawing without the empty rows and columns round it, so that what stands on a shelf touches it. */
export function snug(rows: readonly string[]): readonly string[] {
  const used = rows.map((row) => /[^.]/.test(row));
  const tall = rows.slice(used.indexOf(true), used.lastIndexOf(true) + 1);
  const left = Math.min(...tall.map((row) => row.search(/[^.]/)).filter((x) => x >= 0));
  const right = Math.max(...tall.map((row) => row.replace(/\.+$/, '').length));
  return tall.length === 0 ? rows : tall.map((row) => row.slice(left, right));
}

/** Pixels to a cell of the room, for a piece on a shelf: one size for all of them, so a bed is bigger than a plant. A drawing finer than the room has that many of its own cells in one. */
export const PIECE_CELL = 2;

/** A thing as it stands: a sprite at whole pixels, a frame round the player's own face, the rest in a box of its kind. */
export function Good({ item, card, box, most }: { readonly item: Pick<platform.ShopItem, 'kind' | 'art'>; readonly card: platform.PlayerCard | null; readonly box: { readonly w: number; readonly h: number }; readonly most?: number }): ReactElement {
  if (item.kind === 'frame' && card) return <Avatar card={wearing(card, undefined, item).card} size={Math.round(Math.min(box.w, box.h) * 0.68)} />;
  if (item.art.type === 'pixels') {
    const rows = snug(item.art.rows);
    const cell = cellSize(item.art.rows, item.kind === 'banner' ? { w: box.w * 1.5, h: box.h } : box, most === undefined ? undefined : most / (item.art.fine ?? 1));
    return (
      <span className="sp-good" style={{ width: (rows[0]?.length ?? 0) * cell, height: rows.length * cell }}>
        <Pixels art={{ ...item.art, rows }} />
      </span>
    );
  }
  return (
    <span className={`sp-good sp-good--${item.kind}`} style={{ '--box': `${Math.min(box.w, box.h)}px` } as CSSProperties}>
      <ItemArt art={item.art} />
    </span>
  );
}

/** The striped awning over the window, in the same flat pixels as everything under it. */
function Awning(): ReactElement {
  const stripes = Array.from({ length: 40 }, (_, i) => i);
  return (
    <svg className="sp-awning" viewBox="0 0 320 14" preserveAspectRatio="xMidYMin slice" shapeRendering="crispEdges" aria-hidden="true" focusable="false">
      {stripes.map((i) => {
        const color = i % 2 === 0 ? '#ffd635' : '#f7f4ea';
        const shade = i % 2 === 0 ? '#c99a00' : '#b9b8c9';
        return (
          <g key={i} transform={`translate(${i * 8} 0)`}>
            <path d="M0 0h8v11H0zM1 11h6v1H1zM2 12h4v1H2z" fill={color} />
            <path d="M0 9h8v2H0zM1 11h6v1H1zM2 12h4v1H2z" fill={shade} />
          </g>
        );
      })}
    </svg>
  );
}

function Tag({ text, tone }: { readonly text: string; readonly tone: string }): ReactElement {
  return (
    <span className="sp-tag" data-tone={tone}>
      {text}
    </span>
  );
}

/** One place on a shelf: the thing, and its tag on the edge of the board. */
function Slot({ item, card, tickets, now, onOpen }: { readonly item: platform.ShopItem; readonly card: platform.PlayerCard | null; readonly tickets: number | null; readonly now: number; readonly onOpen: (id: string) => void }): ReactElement {
  const wide = item.kind === 'banner' || item.kind === 'title';
  const last = !item.owned && item.price !== null && item.left !== 0 ? (item.left !== undefined ? `${n(item.left)} left` : item.until ? closing(item.until, now) : '') : '';
  return (
    <li {...(wide ? { 'data-wide': '' } : {})}>
      <button type="button" className="sp-slot" data-item={item.id} aria-label={spoken(item, now)} onClick={() => onOpen(item.id)}>
        {last ? <span className="sp-last">{last}</span> : null}
        <Good item={item} card={card} box={{ w: 112, h: last ? 72 : 100 }} {...(item.kind === 'furniture' || item.kind === 'wall' ? { most: PIECE_CELL } : {})} />
        <Tag {...tagOf(item, tickets)} />
      </button>
    </li>
  );
}

// ---- The store ----------------------------------------------------------------------------------------

export interface Freeze {
  readonly price: number;
  readonly held: number;
  readonly max: number;
}

/** The freeze's own name on the tray and in the address (`/shop#freezes`). */
export const FREEZE = 'freezes';

/** The aisles, side by side. The one in view is the only one a key or a screen reader can reach. */
export function Store({
  items,
  freeze,
  player,
  tickets,
  now,
  show = null,
  onOpen,
}: {
  readonly items: readonly platform.ShopItem[];
  readonly freeze: Freeze | null;
  readonly player: Player | null;
  readonly tickets: number | null;
  readonly now: number;
  /** The aisle a link asked for: the shop opens on it. */
  readonly show?: AisleKey | null;
  readonly onOpen: (id: string) => void;
}): ReactElement {
  const floor = useRef<HTMLDivElement>(null);
  const row = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState<AisleKey>('window');
  /** The aisle a key is on its way to: those it passes are not where the player went. */
  const heading = useRef<AisleKey | null>(null);
  /** The aisle last lit, read before the page has drawn it: two scrolls in one frame are one arrival. */
  const lit = useRef<AisleKey>('window');
  const aisles = stock(items);
  const card = player?.card ?? null;
  const counter = leaving(items);

  /** Which aisle the floor has come to rest on, read off where it is scrolled to. */
  const settle = (): void => {
    const el = floor.current;
    if (!el || el.clientWidth === 0) return;
    const here = aisles[Math.round(el.scrollLeft / el.clientWidth)];
    if (!here || (heading.current && heading.current !== here.key)) return;
    heading.current = null;
    if (here.key === lit.current) return;
    lit.current = here.key;
    feel('pick');
    setAt(here.key);
  };
  /** A finger on the floor, or the end of the walk: from here on the player decides where it goes. */
  const arrived = (): void => {
    heading.current = null;
    settle();
  };
  const goTo = (key: AisleKey): void => {
    const el = floor.current;
    const index = aisles.findIndex((a) => a.key === key);
    if (!el || index < 0) return;
    heading.current = key;
    lit.current = key;
    setAt(key);
    // Only a step to the next aisle is walked: a jump across the store is a cut, not a blur of shelves.
    const near = Math.abs(index - el.scrollLeft / Math.max(1, el.clientWidth)) <= 1.5;
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    el.scrollTo({ left: index * el.clientWidth, behavior: near && !calm ? 'smooth' : 'auto' });
  };
  // A link to a shelf opens the shop there.
  useEffect(() => {
    if (show && show !== lit.current) goTo(show);
    // Only a new ask moves the floor: the aisles are drawn again with every answer.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [show]);
  // The lit key is kept in sight, with its neighbour showing beside it.
  useEffect(() => {
    const strip = row.current;
    const key = strip?.querySelector<HTMLElement>('[aria-selected="true"]');
    if (strip && key) strip.scrollTo({ left: key.offsetLeft - (strip.clientWidth - key.offsetWidth) / 2, behavior: 'smooth' });
  }, [at]);

  return (
    <>
      <div
        ref={row}
        className="sp-aisles"
        role="tablist"
        aria-label="Aisles"
        onKeyDown={(event) => {
          const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
          const next = step ? aisles[aisles.findIndex((a) => a.key === at) + step] : undefined;
          if (!next) return;
          event.preventDefault();
          goTo(next.key);
          row.current?.querySelector<HTMLElement>(`#sp-key-${next.key}`)?.focus({ preventScroll: true });
        }}
      >
        {aisles.map((a) => (
          <button key={a.key} id={`sp-key-${a.key}`} type="button" role="tab" aria-selected={a.key === at} aria-controls={`sp-${a.key}`} tabIndex={a.key === at ? 0 : -1} onClick={() => goTo(a.key)}>
            <Sprite name={a.icon} size={20} />
            {a.label}
          </button>
        ))}
      </div>
      <div ref={floor} className="sp-floor" onScroll={settle} onScrollEnd={arrived} onWheel={arrived} onTouchStart={arrived}>
        {aisles.map((a) => (
          <section key={a.key} id={`sp-${a.key}`} className="sp-aisle" role="tabpanel" aria-labelledby={`sp-key-${a.key}`} inert={a.key !== at}>
            {a.key === 'window' ? (
              <div className="sp-front">
                <Awning />
                {a.items.length > 0 ? (
                  <ul className="sp-window">
                    {a.items.map((item) => (
                      <li key={item.id}>
                        <button type="button" className="sp-stand" data-item={item.id} aria-label={spoken(item, now)} onClick={() => onOpen(item.id)}>
                          <Good item={item} card={card} box={{ w: 112, h: 112 }} />
                          <span className="sp-block">
                            <Tag {...tagOf(item, tickets)} />
                          </span>
                          <span className="sp-name">{item.name}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>
            ) : null}
            {a.key !== 'window' || counter.length > 0 || freeze ? (
              <ul className="sp-shelves">
                {a.key === 'window' && freeze ? (
                  <li>
                    <button
                      type="button"
                      className="sp-slot"
                      data-item={FREEZE}
                      aria-label={freeze.held >= freeze.max ? `Streak freeze, you hold ${freeze.held}, the most` : `Streak freeze, ${n(freeze.price)} tickets, you hold ${freeze.held} of ${freeze.max}`}
                      onClick={() => onOpen(FREEZE)}
                    >
                      <span className="sp-ice">
                        <Sprite name="snow" size={54} />
                      </span>
                      <Tag {...(freeze.held >= freeze.max ? { text: `${freeze.held} of ${freeze.max}`, tone: 'owned' } : { text: n(freeze.price), tone: tickets !== null && freeze.price > tickets ? 'short' : 'price' })} />
                    </button>
                  </li>
                ) : null}
                {(a.key === 'window' ? counter : a.items).map((item) => (
                  <Slot key={item.id} item={item} card={card} tickets={tickets} now={now} onOpen={onOpen} />
                ))}
              </ul>
            ) : null}
            {a.key === 'students' ? (
              <Link className="sp-key sp-more" href="/workshop">
                Draw your own
              </Link>
            ) : null}
            {a.key === 'yours' ? (
              <Link className="sp-key sp-more" href="/locker">
                Open your locker
              </Link>
            ) : null}
          </section>
        ))}
      </div>
    </>
  );
}

/** The store with nothing on its shelves: while it opens, when it did not, or when there is nothing to sell. */
export function Bare({ line, onRetry }: { readonly line?: string; readonly onRetry?: () => void }): ReactElement {
  return (
    <>
      <div className="sp-aisles" aria-hidden="true">
        {AISLES.slice(0, 6).map((a) => (
          <span key={a.key} />
        ))}
      </div>
      <div className="sp-aisle sp-bare" {...(line ? {} : { role: 'status', 'aria-label': 'Opening the shop' })}>
        <Awning />
        {line ? (
          <div role="alert">
            <p>{line}</p>
            {onRetry ? (
              <button type="button" className="sp-key sp-key--whole" onClick={onRetry}>
                Try again
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
    </>
  );
}
