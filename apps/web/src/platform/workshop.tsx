'use client';

// apps/web — the workshop: draw a cosmetic in pixels, see it worn, name it, price it and send it to
// staff. Nothing is uploaded: what leaves this page is a palette and rows of characters, and the
// server checks all of it again. A drawing lives in this browser until it is sent.
import './shop.css';
import './workshop.css';
import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactElement } from 'react';
import Link from 'next/link';
import { art, platform } from '@quad/core';
import { useApi } from './api';
import { CLEAR, PALETTE, blank, commit, fill, isBlank, redo, startHistory, stroke, toArt, toGrid, undo, type Grid, type History } from './editor';
import { ItemArt, Pixels, Sprite, type SpriteName } from './pixels';
import { usePlayer, type Player } from './player';
import { GuildEmblem, Toast, timeAgo, useAct } from './social';
import { Empty, Gate, Pills, Room, Section, Tickets } from './ui';
import { BigCard, KIND_LABEL, Tile, wearing } from './wardrobe';

type Kind = 'avatar' | 'banner' | 'emblem' | 'collectible';
type Tool = 'pencil' | 'eraser' | 'fill';
type Cell = readonly [number, number];

const KINDS: ReadonlyArray<{ readonly value: Kind; readonly label: string; readonly use: string }> = [
  { value: 'avatar', label: 'Avatar', use: 'A face, worn on every card and board.' },
  { value: 'banner', label: 'Banner', use: 'The strip across the top of a profile.' },
  { value: 'emblem', label: 'Emblem', use: 'A badge a guild can fly.' },
  { value: 'collectible', label: 'Collectible', use: 'For keeping in a locker, not wearing.' },
];

const TOOLS: ReadonlyArray<{ readonly value: Tool; readonly label: string; readonly icon: SpriteName }> = [
  { value: 'pencil', label: 'Pencil', icon: 'pencil' },
  { value: 'eraser', label: 'Eraser', icon: 'eraser' },
  { value: 'fill', label: 'Fill', icon: 'bucket' },
];

const STATUS: Readonly<Record<platform.WorkshopStatus, { readonly label: string; readonly tone: 'wait' | 'good' | 'bad' | 'off' }>> = {
  pending: { label: 'Waiting for review', tone: 'wait' },
  active: { label: 'In the shop', tone: 'good' },
  rejected: { label: 'Not approved', tone: 'bad' },
  retired: { label: 'Off the shelf', tone: 'off' },
  removed: { label: 'Removed', tone: 'bad' },
};

const sizeOf = (kind: Kind): { readonly w: number; readonly h: number } => art.PIXEL_LIMITS[kind] ?? { w: 16, h: 16 };
const perKind = <T,>(make: (kind: Kind) => T): Record<Kind, T> => ({ avatar: make('avatar'), banner: make('banner'), emblem: make('emblem'), collectible: make('collectible') });

// ---- The draft, kept in this browser -----------------------------------------------------------------

const STORE = 'afterclass.workshop.draft';

interface Draft {
  readonly kind: Kind;
  readonly name: string;
  readonly description: string;
  readonly price: string;
  readonly grids: Record<Kind, Grid>;
}

/** Whatever was stored, read as a draft. Anything missing or strange comes back blank. */
function loadDraft(): Draft {
  let saved: Record<string, unknown> = {};
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(STORE) ?? '{}');
    if (parsed && typeof parsed === 'object') saved = parsed as Record<string, unknown>;
  } catch {
    // A draft that cannot be read is a blank one.
  }
  const text = (key: string, max: number): string => {
    const stored = saved[key];
    return typeof stored === 'string' ? stored.slice(0, max) : '';
  };
  const grids = (saved['grids'] && typeof saved['grids'] === 'object' ? saved['grids'] : {}) as Record<string, unknown>;
  return {
    kind: KINDS.find((k) => k.value === saved['kind'])?.value ?? 'avatar',
    name: text('name', 32),
    description: text('description', 140),
    price: text('price', 6),
    grids: perKind((kind) => toGrid(grids[kind], sizeOf(kind).w, sizeOf(kind).h)),
  };
}

// ---- The bench: canvas, colours, tools, preview and the form ------------------------------------------

function Bench({ player, data, onSent }: { readonly player: Player; readonly data: platform.WorkshopResponse; readonly onSent: () => void }): ReactElement {
  // This component only mounts in the browser (the room waits for the player first), so reading the
  // stored draft while it starts cannot disagree with a server render.
  const [first] = useState(loadDraft);
  const [kind, setKind] = useState<Kind>(first.kind);
  const [name, setName] = useState(first.name);
  const [description, setDescription] = useState(first.description);
  const [price, setPrice] = useState(first.price);
  const [histories, setHistories] = useState<Record<Kind, History>>(() => perKind((k) => startHistory(first.grids[k])));
  const [tool, setTool] = useState<Tool>('pencil');
  const [color, setColor] = useState(1);
  const [mirror, setMirror] = useState(false);
  // A stroke in progress: drawn as it goes, recorded as one step when the finger lifts.
  const [shown, setShown] = useState<Grid | null>(null);
  const live = useRef<Grid | null>(null);
  const last = useRef<Cell | null>(null);
  const [cursor, setCursor] = useState<Cell | null>(null);
  const { busy, said, act } = useAct(onSent);

  const { w, h } = sizeOf(kind);
  const history = histories[kind];
  const grid = shown ?? history.present;
  const made = toArt(grid);
  const value = tool === 'eraser' ? CLEAR : color;

  useEffect(() => {
    try {
      window.localStorage.setItem(STORE, JSON.stringify({ kind, name, description, price, grids: perKind((k) => histories[k].present) }));
    } catch {
      // No storage (private window, full disk): the drawing still works, it just is not kept.
    }
  }, [kind, name, description, price, histories]);

  const change = (step: (history: History) => History): void => setHistories((all) => ({ ...all, [kind]: step(all[kind]) }));
  const record = (next: Grid): void => change((past) => commit(past, next));

  function cellAt(event: PointerEvent<HTMLDivElement>): Cell {
    const box = event.currentTarget.getBoundingClientRect();
    return [Math.floor(((event.clientX - box.left) / box.width) * w), Math.floor(((event.clientY - box.top) / box.height) * h)];
  }

  function down(event: PointerEvent<HTMLDivElement>): void {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    const at = cellAt(event);
    setCursor(null);
    if (tool === 'fill') {
      record(fill(history.present, at[0], at[1], value, mirror));
      return;
    }
    // Keep the stroke even when the finger slides off the canvas.
    event.currentTarget.setPointerCapture(event.pointerId);
    last.current = at;
    live.current = stroke(history.present, at, at, value, mirror);
    setShown(live.current);
  }

  function move(event: PointerEvent<HTMLDivElement>): void {
    const from = last.current;
    if (!from || !live.current) return;
    const at = cellAt(event);
    if (at[0] === from[0] && at[1] === from[1]) return;
    last.current = at;
    live.current = stroke(live.current, from, at, value, mirror);
    setShown(live.current);
  }

  function lift(): void {
    if (live.current) record(live.current);
    live.current = null;
    last.current = null;
    setShown(null);
  }

  // The same drawing without a pointer: arrows move a cursor, space or enter uses the tool there.
  function key(event: KeyboardEvent<HTMLDivElement>): void {
    const [x, y] = cursor ?? [0, 0];
    const steps: Readonly<Record<string, Cell>> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    const by = steps[event.key];
    if (by) {
      event.preventDefault();
      setCursor(cursor ? [Math.min(w - 1, Math.max(0, x + by[0])), Math.min(h - 1, Math.max(0, y + by[1]))] : [0, 0]);
    } else if (event.key === ' ' || event.key === 'Enter') {
      event.preventDefault();
      setCursor([x, y]);
      record(tool === 'fill' ? fill(history.present, x, y, value, mirror) : stroke(history.present, [x, y], [x, y], value, mirror));
    }
  }

  const amount = Number(price);
  const { minPrice, maxPrice, maxPending, shareBps } = data.limits;
  const priced = Number.isInteger(amount) && amount >= minPrice && amount <= maxPrice;
  const full = data.pending >= maxPending;
  const named = name.trim().length >= 3;
  const missing = full
    ? `You have ${data.pending} waiting for review. That is the most at one time.`
    : !made
      ? 'Draw something first.'
      : !named
        ? 'Give it a name of at least 3 letters.'
        : !priced
          ? `Set a price from ${minPrice.toLocaleString('en-US')} to ${maxPrice.toLocaleString('en-US')} tickets.`
          : '';

  async function send(): Promise<void> {
    if (!made || missing) return;
    const command: platform.SubmitWorkshopItemCommand = { kind, name: name.trim(), price: amount, art: made, ...(description.trim() ? { description: description.trim() } : {}) };
    const res = await act('send', 'POST', '/api/v1/workshop', command, `${name.trim()} is with staff. You will hear back in your inbox.`);
    if (!res.ok) return;
    // Sent: the bench is clear for the next one.
    change(() => startHistory(blank(w, h)));
    setName('');
    setDescription('');
  }

  const tried = made && (kind === 'avatar' || kind === 'banner') ? wearing(player.card, undefined, { kind, art: made }) : null;

  return (
    <div className="ws-bench">
      <div className="ws-draw">
        <Pills label="What to draw" options={KINDS} value={kind} onChange={setKind} />
        <p className="ac-dim ac-small">
          {KINDS.find((k) => k.value === kind)?.use} {w} by {h} pixels.
        </p>
        <div
          className="ws-canvas"
          style={{ '--w': w, '--h': h } as CSSProperties}
          role="application"
          tabIndex={0}
          aria-label={`Your ${KIND_LABEL[kind].toLowerCase()}, ${w} by ${h} pixels. Arrow keys move, space paints.`}
          data-tool={tool}
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={lift}
          onPointerCancel={lift}
          onKeyDown={key}
          onBlur={() => setCursor(null)}
        >
          {made ? <Pixels art={made} /> : null}
          {mirror ? <span className="ws-axis" /> : null}
          {cursor ? <span className="ws-cursor" style={{ '--x': cursor[0], '--y': cursor[1] } as CSSProperties} /> : null}
        </div>

        <div className="ws-palette" role="group" aria-label="Colour">
          {PALETTE.map((hex, index) => (
            <button
              key={hex}
              type="button"
              className="ws-swatch"
              style={{ background: hex }}
              aria-label={`Colour ${index + 1}`}
              aria-pressed={color === index && tool !== 'eraser'}
              onClick={() => {
                setColor(index);
                if (tool === 'eraser') setTool('pencil');
              }}
            />
          ))}
        </div>

        <div className="ws-tools" role="toolbar" aria-label="Tools">
          {TOOLS.map((t) => (
            <button key={t.value} type="button" className="ws-tool" aria-pressed={tool === t.value} onClick={() => setTool(t.value)}>
              <Sprite name={t.icon} size={20} />
              {t.label}
            </button>
          ))}
          <button type="button" className="ws-tool" aria-pressed={mirror} onClick={() => setMirror(!mirror)}>
            <Sprite name="mirror" size={20} />
            Mirror
          </button>
          <button type="button" className="ws-tool" disabled={history.past.length === 0} onClick={() => change(undo)}>
            <Sprite name="undo" size={20} />
            Undo
          </button>
          <button type="button" className="ws-tool" disabled={history.future.length === 0} onClick={() => change(redo)}>
            <Sprite name="redo" size={20} />
            Redo
          </button>
          <button type="button" className="ws-tool" disabled={isBlank(history.present)} onClick={() => record(blank(w, h))}>
            <Sprite name="cross" size={20} />
            Clear
          </button>
        </div>
      </div>

      <div className="ws-side">
        <div className="ac-card ws-preview">
          <h3>How it looks</h3>
          {made ? (
            <>
              {tried ? <BigCard card={tried.card} banner={tried.banner} caption="How you would look" /> : null}
              {kind === 'emblem' ? (
                <p className="ws-flown">
                  <GuildEmblem emblem={{ ...platform.DEFAULT_GUILD_EMBLEM, art: made }} size={64} />
                  <GuildEmblem emblem={{ ...platform.DEFAULT_GUILD_EMBLEM, bg: '#2743ff', art: made }} size={40} />
                  <span className="ac-dim ac-small">Flown by a guild, on its own colour.</span>
                </p>
              ) : null}
              <div className="ws-shelf">
                <Tile item={{ kind, art: made, name: name.trim() || 'No name yet', rarity: 'common' }}>{priced ? <Tickets amount={amount} /> : 'No price yet'}</Tile>
                <span className="ac-dim ac-small">On the Community shelf, with your username under it.</span>
              </div>
            </>
          ) : (
            <p className="ac-dim">Put a few pixels down and it shows up here, worn.</p>
          )}
        </div>

        <form
          className="ac-card ac-form"
          onSubmit={(event) => {
            event.preventDefault();
            void send();
          }}
        >
          <label className="ac-field">
            <span>Name</span>
            <input className="ac-input" value={name} onChange={(event) => setName(event.target.value)} minLength={3} maxLength={32} placeholder="Night Owl" autoComplete="off" />
          </label>
          <label className="ac-field">
            <span>A line about it (optional)</span>
            <input className="ac-input" value={description} onChange={(event) => setDescription(event.target.value)} maxLength={140} autoComplete="off" />
          </label>
          <label className="ac-field">
            <span>Price in tickets</span>
            <input
              className="ac-input"
              type="number"
              inputMode="numeric"
              min={minPrice}
              max={maxPrice}
              step={1}
              value={price}
              onChange={(event) => setPrice(event.target.value)}
              placeholder={`${minPrice} to ${maxPrice}`}
            />
            <span className="ac-hint">
              {priced ? (
                <>
                  You earn <Tickets amount={Math.floor((amount * shareBps) / 10_000)} /> each time someone buys it.
                </>
              ) : (
                `You keep ${shareBps / 100}% of every sale, in tickets.`
              )}
            </span>
          </label>
          <button type="submit" className="ac-btn ac-btn--wide" disabled={busy !== null || missing !== ''}>
            {busy ? 'Sending…' : 'Send to staff'}
          </button>
          <p className="ac-hint" role="status">
            {missing || `Staff look at every drawing before it is sold. ${data.pending} of ${maxPending} waiting.`}
          </p>
        </form>
      </div>
      <Toast said={said} />
    </div>
  );
}

// ---- What you have sent ------------------------------------------------------------------------------

function Sent({ items }: { readonly items: readonly platform.WorkshopSubmission[] }): ReactElement {
  const live = items.filter((item) => item.status === 'active').length;
  const sold = items.reduce((sum, item) => sum + item.sold, 0);
  const earned = items.reduce((sum, item) => sum + item.earned, 0);
  return (
    <>
      <dl className="ws-totals">
        <div>
          <dt>In the shop</dt>
          <dd>{live.toLocaleString('en-US')}</dd>
        </div>
        <div>
          <dt>Sold</dt>
          <dd>{sold.toLocaleString('en-US')}</dd>
        </div>
        <div>
          <dt>Tickets earned</dt>
          <dd>
            <Sprite name="ticket" size={22} />
            {earned.toLocaleString('en-US')}
          </dd>
        </div>
      </dl>
      <ul className="ac-rows">
        {items.map((item) => {
          const status = STATUS[item.status];
          return (
            <li key={item.id} className="ac-row ws-item">
              <span className={`ws-thumb ws-thumb--${item.kind}`}>
                <ItemArt art={item.art} />
              </span>
              <span className="ac-player-text">
                <span className="ac-player-name">{item.name}</span>
                <span className="ac-player-sub">
                  {KIND_LABEL[item.kind]} · {item.price.toLocaleString('en-US')} tickets · sent {timeAgo(item.submittedAt)}
                </span>
              </span>
              <span className="ws-status" data-tone={status.tone}>
                {status.label}
              </span>
              {item.note ? <p className="ws-note">Staff said: {item.note}</p> : null}
              {item.status === 'pending' || item.status === 'rejected' ? null : (
                <p className="ws-sales">
                  {item.sold.toLocaleString('en-US')} sold
                  <Tickets amount={item.earned} sign />
                </p>
              )}
            </li>
          );
        })}
      </ul>
    </>
  );
}

export function Workshop(): ReactElement {
  const { player } = usePlayer();
  const mine = useApi<platform.WorkshopResponse>(player ? '/api/v1/workshop' : null);
  const data = mine.data;
  return (
    <Room room="workshop" lede="Draw something to wear. If staff approve it, the shop sells it and you earn tickets on every sale.">
      <Gate loading={player === undefined || (player !== null && data === undefined)} signedOut={player === null} error={mine.error}>
        {player && data ? (
          <>
            <Bench player={player} data={data} onSent={mine.reload} />
            <Section
              title="What you have sent"
              action={
                <Link className="ac-btn ac-btn--small ac-btn--quiet" href="/shop">
                  Open the shop
                </Link>
              }
            >
              {data.items.length === 0 ? (
                <Empty icon="pencil" title="Nothing sent yet">
                  Your drawings land here once you send them, with what staff said and what they have earned.
                </Empty>
              ) : (
                <Sent items={data.items} />
              )}
            </Section>
          </>
        ) : null}
      </Gate>
    </Room>
  );
}
