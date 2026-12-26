'use client';

// apps/web — the tray a thing in the shop comes up on (docs/FRONTEND.md §9d-3): what it looks like on
// you or on a stand, its price, and the keys that buy it. Buying takes two presses. The page sends the
// price the player was shown and the server charges its own, or refuses when the two differ.
import { useLayoutEffect, useRef, useState, type PointerEvent as Touch, type ReactElement, type ReactNode } from 'react';
import Link from 'next/link';
import type { platform } from '@quad/core';
import { api, type ApiResult } from './api';
import { How } from './howto';
import { feel } from './native';
import { Avatar, ItemArt, Pixels, Sprite } from './pixels';
import type { Player } from './player';
import { closing, FREEZE, Good, n, rankOf, type Freeze } from './shopfront';
import { SignInLink, Tickets } from './ui';
import { rarityOf, wearing } from './wardrobe';

// ---- The tray itself ----------------------------------------------------------------------------------

/** How far a tray is pulled down before letting go puts it away. */
const PULL_PX = 96;
const CLOSE_MS = 180;

/**
 * A tray from the bottom of the screen: pulled down, tapped outside, Escape or any key on it marked
 * `data-close` puts it away. At a desk it is a box in the middle.
 */
function Tray({ labelledBy, onClose, children }: { readonly labelledBy: string; readonly onClose: () => void; readonly children: ReactNode }): ReactElement {
  const dialog = useRef<HTMLDialogElement>(null);
  const pull = useRef<{ readonly id: number; readonly y: number } | null>(null);
  // showModal() traps focus, closes on Escape and hands focus back to the thing on the shelf.
  useLayoutEffect(() => {
    dialog.current?.showModal();
  }, []);
  const close = (): void => {
    const el = dialog.current;
    if (!el || el.dataset['going'] !== undefined) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return el.close();
    el.dataset['going'] = '';
    window.setTimeout(() => el.close(), CLOSE_MS);
  };
  const letGo = (event: Touch<HTMLElement>): void => {
    if (pull.current?.id !== event.pointerId) return;
    const far = event.type === 'pointerup' && event.clientY - pull.current.y > PULL_PX;
    pull.current = null;
    delete dialog.current?.dataset['held'];
    if (far) return close();
    dialog.current?.style.setProperty('--pull', '0px');
  };
  return (
    <dialog
      ref={dialog}
      className="sp-tray"
      aria-labelledby={labelledBy}
      onClose={onClose}
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
      onClick={(event) => {
        // The dialog element itself is only its backdrop: everything seen is inside the panel.
        if (event.target === event.currentTarget || (event.target instanceof Element && event.target.closest('[data-close]'))) close();
      }}
    >
      <div className="sp-panel">
        <div
          className="sp-grip"
          onPointerDown={(event) => {
            if (event.button !== 0 || (event.target instanceof Element && event.target.closest('button, a'))) return;
            pull.current = { id: event.pointerId, y: event.clientY };
            if (dialog.current) dialog.current.dataset['held'] = '';
            event.currentTarget.setPointerCapture(event.pointerId);
          }}
          onPointerMove={(event) => {
            if (pull.current?.id !== event.pointerId) return;
            dialog.current?.style.setProperty('--pull', `${Math.max(0, event.clientY - pull.current.y)}px`);
          }}
          onPointerUp={letGo}
          onPointerCancel={letGo}
        >
          <span aria-hidden="true" />
          <button type="button" className="sp-shut" data-close="" aria-label="Close">
            <Sprite name="cross" size={16} />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}

// ---- Buying -------------------------------------------------------------------------------------------

export type Step = 'look' | 'sure' | 'short' | 'done';

/**
 * Whether an answer settles a purchase. No answer, or a fault at the server, may still have charged: the
 * same key is kept, so pressing again is answered with that purchase and not charged for a second.
 */
export const settled = (res: Pick<ApiResult<unknown>, 'ok' | 'status'>): boolean => res.ok || (res.status >= 400 && res.status < 500);

interface Buying {
  readonly step: Step;
  readonly busy: boolean;
  readonly error: string;
  readonly missing: number;
  /** What is left in tickets once it is bought. */
  readonly left: number;
  readonly onBuy: () => void;
  readonly onSpend: () => void;
  readonly onBack: () => void;
}

/** The two steps of buying one thing, with one key to the purchase however often it is pressed. */
function useBuying(price: number, tickets: number, send: (key: string) => Promise<ApiResult<{ readonly balance: number }>>, onChange: () => void): Buying {
  const key = useRef('');
  const [step, setStep] = useState<Step>('look');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [missing, setMissing] = useState(0);
  const [left, setLeft] = useState(0);
  const spend = async (): Promise<void> => {
    key.current ||= crypto.randomUUID();
    setBusy(true);
    setError('');
    const res = await send(key.current);
    setBusy(false);
    if (settled(res)) key.current = '';
    feel(res.ok ? 'win' : 'fail');
    if (res.ok && res.data) {
      setLeft(res.data.balance);
      setStep('done');
    } else if (res.details?.['reason'] === 'insufficient') {
      setMissing(Number(res.details['price']) - Number(res.details['balance']));
      setStep('short');
    } else {
      setError(res.message);
      if (settled(res)) setStep('look');
    }
    if (settled(res)) onChange();
  };
  return {
    step,
    busy,
    error,
    missing,
    left,
    onBuy: () => {
      setError('');
      if (price > tickets) {
        feel('warn');
        setMissing(price - tickets);
        return setStep('short');
      }
      if (price === 0) return void spend();
      setStep('sure');
    },
    onSpend: () => void spend(),
    onBack: () => {
      setError('');
      setStep('look');
    },
  };
}

const Bill = ({ price }: { readonly price: number }): ReactElement => <span className="sp-bill">{price === 0 ? 'Free' : <Tickets amount={price} />}</span>;

/**
 * The price and one key; then the key that spends. The second is never where the first was, so a quick
 * double tap lands on Back.
 */
export function BuyKeys({ price, tickets, step, busy, onBuy, onSpend, onBack }: Pick<Buying, 'step' | 'busy' | 'onBuy' | 'onSpend' | 'onBack'> & { readonly price: number; /** Null for a visitor, who has none to spend. */ readonly tickets: number | null }): ReactElement {
  if (tickets === null) {
    return (
      <div className="sp-keys">
        <Bill price={price} />
        <SignInLink className="sp-key" />
      </div>
    );
  }
  if (step === 'sure') {
    return (
      <>
        <p className="sp-say" role="status">
          You have {n(tickets)}. After, {n(tickets - price)}.
        </p>
        <div className="sp-keys" data-step="sure">
          <button type="button" className="sp-key" disabled={busy} onClick={onSpend}>
            {busy ? 'Buying…' : `Spend ${n(price)}`}
          </button>
          <button type="button" className="sp-key sp-key--quiet" disabled={busy} onClick={onBack}>
            Back
          </button>
        </div>
      </>
    );
  }
  return (
    <div className="sp-keys">
      <Bill price={price} />
      <button type="button" className="sp-key" disabled={busy} onClick={onBuy}>
        {busy ? 'Buying…' : price === 0 ? 'Get it' : 'Buy'}
      </button>
    </div>
  );
}

/** Not enough: how many are missing, what pays the most, and the way to it. */
export function Short({ missing, earn, onBack }: { readonly missing: number; readonly earn: platform.WalletResponse['earn']; readonly onBack: () => void }): ReactElement {
  return (
    <>
      <p className="sp-say" role="status">
        You need {n(missing)} more {missing === 1 ? 'ticket' : 'tickets'}.
      </p>
      {earn.length > 0 ? (
        <ul className="sp-earn">
          {[...earn]
            .sort((a, b) => b.tickets - a.tickets)
            .slice(0, 3)
            .map((way) => (
              <li key={way.id}>
                <span>{way.label}</span>
                <Tickets amount={way.tickets} sign />
              </li>
            ))}
        </ul>
      ) : null}
      <p>Tickets come from playing. Tickets are not sold on their own.</p>
      <div className="sp-keys">
        <button type="button" className="sp-key sp-key--quiet" onClick={onBack}>
          Back
        </button>
        <Link className="sp-key" href="/arcade">
          Find a game
        </Link>
      </div>
    </>
  );
}

// ---- A thing from the shelves -------------------------------------------------------------------------

/** Where a thing goes once it is yours: worn, stood in the room, flown by a crew, or only kept. */
export function placeOf(item: Pick<platform.ShopItem, 'kind' | 'slot' | 'id'>): { readonly wear: true } | { readonly href: string; readonly label: string } {
  if (item.slot) return { wear: true };
  if (['furniture', 'wall', 'floor', 'wallpaper'].includes(item.kind)) return { href: `/room?try=${encodeURIComponent(item.id)}`, label: 'Put it in your room' };
  if (item.kind === 'emblem') return { href: '/guilds', label: 'Your crew' };
  return { href: '/locker', label: 'Your locker' };
}

const roomy = (item: Pick<platform.ShopItem, 'kind'>): boolean => ['furniture', 'wall', 'floor', 'wallpaper'].includes(item.kind);

/** What a thing looks like up close: on you when it is worn, in front of their banner, over their name; on the shelf when it is not. */
export function Picture({ item, card }: { readonly item: Pick<platform.ShopItem, 'kind' | 'art'>; readonly card: platform.PlayerCard | null }): ReactElement {
  if (card && (item.kind === 'frame' || item.kind === 'title' || item.kind === 'banner')) {
    const on = wearing(card, undefined, item);
    const title = item.kind === 'title' && item.art.type === 'title' ? item.art : null;
    return (
      <div className="sp-view" data-mirror="">
        {on.banner ? <span className="sp-behind">{on.banner.type === 'pixels' ? <Pixels art={on.banner} cover /> : <ItemArt art={on.banner} />}</span> : null}
        <Avatar card={on.card} size={112} />
        <p className="sp-plate">
          <span>{card.displayName ?? `@${card.handle}`}</span>
          {on.card.title ? (
            <span className="ac-title" style={title?.color ? { color: title.color } : undefined}>
              {on.card.title}
            </span>
          ) : null}
        </p>
      </div>
    );
  }
  return (
    <div className="sp-view">
      <Good item={item} card={card} box={{ w: 192, h: 128 }} />
    </div>
  );
}

/** Its name, what it is in a word, and what there is to know about it. */
function Says({ name, how, rank, line, facts }: { readonly name: string; readonly how?: ReactNode; readonly rank?: { readonly text: string; readonly color: string }; readonly line?: string | undefined; readonly facts: readonly ReactNode[] }): ReactElement {
  return (
    <div className="sp-says">
      <div className="sp-named">
        <h2 id="sp-tray-name">{name}</h2>
        {how}
      </div>
      <ul>
        {rank ? <li style={{ color: rank.color }}>{rank.text}</li> : null}
        {facts.map((fact, i) => (
          <li key={i}>{fact}</li>
        ))}
      </ul>
      {line ? <p>{line}</p> : null}
    </div>
  );
}

function ItemOffer({
  item,
  player,
  wallet,
  now,
  onChange,
  onReport,
}: {
  readonly item: platform.ShopItem;
  readonly player: Player | null;
  readonly wallet: platform.WalletResponse | null;
  readonly now: number;
  /** Something changed on the server (a purchase, or a refusal that means the shelf moved): load again. */
  readonly onChange: () => void;
  readonly onReport: () => void;
}): ReactElement {
  const price = item.price ?? 0;
  const tickets = player ? (wallet?.balance ?? player.tickets) : null;
  const buying = useBuying(price, tickets ?? 0, (key) => api<platform.BuyItemResponse>('POST', `/api/v1/shop/${encodeURIComponent(item.id)}/buy`, { expectedPrice: price }, { 'Idempotency-Key': key }), onChange);
  const [putting, setPutting] = useState(false);
  const [worn, setWorn] = useState(false);
  const [error, setError] = useState('');
  const wear = async (): Promise<void> => {
    if (!item.slot) return;
    setPutting(true);
    setError('');
    const res = await api('PUT', `/api/v1/locker/equipped/${encodeURIComponent(item.slot)}`, { itemId: item.id });
    setPutting(false);
    if (!res.ok) return setError(res.message);
    setWorn(true);
    onChange();
  };

  const facts: ReactNode[] = [];
  if (item.left !== undefined && item.left > 0) facts.push(`${n(item.left)} left`);
  if (item.until) facts.push(closing(item.until, now));
  if (item.creator) facts.push(<>by <Link href={`/u/${encodeURIComponent(item.creator)}`}>@{item.creator}</Link></>);

  const yours = buying.step === 'done' || item.owned === true;
  const place = placeOf(item);
  let keys: ReactElement;
  if (yours) {
    const said = worn ? 'You are wearing it.' : buying.step === 'done' ? `It's yours. ${n(buying.left)} tickets left.` : 'Yours.';
    keys = (
      <>
        <p className="sp-say sp-say--good" role="status">
          <Sprite name="check" size={18} /> {said}
        </p>
        <div className="sp-keys">
          <button type="button" className={worn ? 'sp-key' : 'sp-key sp-key--quiet'} data-close="">
            Done
          </button>
          {worn ? null : 'wear' in place ? (
            <button type="button" className="sp-key" disabled={putting} onClick={() => void wear()}>
              {putting ? 'Putting it on…' : 'Wear it'}
            </button>
          ) : (
            <Link className="sp-key" href={place.href}>
              {place.label}
            </Link>
          )}
        </div>
      </>
    );
  } else if (item.price === null) {
    keys = <p className="sp-say">Earned, not sold.{item.earnedBy ? ` ${item.earnedBy}.` : ''}</p>;
  } else if (item.left === 0) {
    keys = <p className="sp-say">Sold out.</p>;
  } else if (buying.step === 'short') {
    keys = <Short missing={buying.missing} earn={wallet?.earn ?? []} onBack={buying.onBack} />;
  } else {
    keys = (
      <>
        {player && roomy(item) && buying.step === 'look' ? (
          <Link className="sp-key sp-key--quiet sp-key--whole" href={`/room?try=${encodeURIComponent(item.id)}`}>
            Try it in your room
          </Link>
        ) : null}
        <BuyKeys {...buying} price={price} tickets={tickets} />
      </>
    );
  }
  return (
    <>
      <Picture item={item} card={player?.card ?? null} />
      <Says name={item.name} rank={{ text: rankOf(item), color: rarityOf(item.rarity).color }} line={item.description} facts={facts} />
      {error || buying.error ? (
        <p className="sp-say sp-say--bad" role="alert">
          {error || buying.error}
        </p>
      ) : null}
      {keys}
      {/* A student made this one: anyone but its maker can flag it for staff to look at. */}
      {item.creator && player && item.creator !== player.card.handle ? (
        <button type="button" className="sp-flag" onClick={onReport}>
          Report this item
        </button>
      ) : null}
    </>
  );
}

function FreezeOffer({ freeze, tickets, earn, onChange }: { readonly freeze: Freeze; readonly tickets: number; readonly earn: platform.WalletResponse['earn']; readonly onChange: () => void }): ReactElement {
  const buying = useBuying(freeze.price, tickets, (key) => api<platform.BuyFreezeResponse>('POST', '/api/v1/streak/freezes', { expectedPrice: freeze.price }, { 'Idempotency-Key': key }), onChange);
  const full = freeze.held >= freeze.max;
  let keys: ReactElement;
  if (buying.step === 'done' || full) {
    keys = (
      <>
        <p className="sp-say sp-say--good" role="status">
          <Sprite name="check" size={18} /> {buying.step === 'done' ? `It's yours. ${n(buying.left)} tickets left.` : `You hold ${freeze.max}, the most.`}
        </p>
        <div className="sp-keys">
          <button type="button" className="sp-key" data-close="">
            Done
          </button>
        </div>
      </>
    );
  } else if (buying.step === 'short') keys = <Short missing={buying.missing} earn={earn} onBack={buying.onBack} />;
  else keys = <BuyKeys {...buying} price={freeze.price} tickets={tickets} />;
  return (
    <>
      <div className="sp-view">
        <span className="sp-ice">
          <Sprite name="snow" size={108} />
        </span>
      </div>
      {/* When one is spent, how many can be held and how a streak earns them: the streak's own cards, only when asked for here. */}
      <Says name="Streak freeze" how={<How id="streak" unasked={false} />} line="Covers one missed day, by itself." facts={[`You hold ${freeze.held} of ${freeze.max}`]} />
      {buying.error ? (
        <p className="sp-say sp-say--bad" role="alert">
          {buying.error}
        </p>
      ) : null}
      {keys}
    </>
  );
}

/** The tray, with whatever was tapped on it: an item's id, or the freeze. */
export function ShopTray({
  open,
  items,
  freeze,
  player,
  wallet,
  now,
  onClose,
  onChange,
  onReport,
}: {
  readonly open: string;
  readonly items: readonly platform.ShopItem[];
  readonly freeze: Freeze | null;
  readonly player: Player | null;
  readonly wallet: platform.WalletResponse | null;
  readonly now: number;
  readonly onClose: () => void;
  readonly onChange: () => void;
  readonly onReport: (item: platform.ShopItem) => void;
}): ReactElement | null {
  // The last one may sell while it is being looked at: the tray keeps what it opened on.
  const [first] = useState(() => items.find((i) => i.id === open));
  const item = items.find((i) => i.id === open) ?? first;
  if (open === FREEZE ? !freeze || !player : !item) return null;
  return (
    <Tray labelledBy="sp-tray-name" onClose={onClose}>
      {open === FREEZE && freeze && player ? (
        <FreezeOffer freeze={freeze} tickets={wallet?.balance ?? player.tickets} earn={wallet?.earn ?? []} onChange={onChange} />
      ) : item ? (
        <ItemOffer item={item} player={player} wallet={wallet} now={now} onChange={onChange} onReport={() => onReport(item)} />
      ) : null}
    </Tray>
  );
}
