'use client';

// The shop: spend tickets on things to wear. Every price, count and closing time on this page is
// what the server sent. The page shows them; it never works one out, and it never sends a price.
import '@/platform/shop.css';
import { useEffect, useRef, useState, type CSSProperties, type ReactElement } from 'react';
import Link from 'next/link';
import type { platform } from '@quad/core';
import { api, useApi } from '@/platform/api';
import { ItemArt, Sprite } from '@/platform/pixels';
import { usePlayer, type Player } from '@/platform/player';
import { useReport } from '@/platform/social';
import { FreezeOffer } from '@/platform/streak';
import { Empty, Gate, Notice, Pills, Room, Section, SignInLink, Tickets } from '@/platform/ui';
import { BigCard, KIND_LABEL, KINDS, Tile, rarityOf, wearing } from '@/platform/wardrobe';

type Shelf = platform.ShopShelf | 'all';

const SHELF_LABEL: Readonly<Record<Shelf, string>> = {
  all: 'Everything',
  featured: 'Featured',
  new: 'New',
  limited: 'Limited',
  community: 'Made by students',
  game: 'Game skins',
  profile: 'Profile',
  guild: 'Guild',
  collectibles: 'Collectibles',
};
/** Shelves in the order they are offered. Featured items have the window to themselves. */
const SHELVES: readonly Shelf[] = ['all', 'new', 'limited', 'profile', 'game', 'guild', 'collectibles', 'community'];

/** "Ends in 2 days", from the closing time the server sent. */
function endsIn(until: string, now: number): string {
  const left = Date.parse(until) - now;
  const days = Math.floor(left / 86_400_000);
  if (days >= 1) return `Ends in ${days} ${days === 1 ? 'day' : 'days'}`;
  const hours = Math.max(1, Math.ceil(left / 3_600_000));
  return `Ends in ${hours} ${hours === 1 ? 'hour' : 'hours'}`;
}

/** The line under an item's name: what it costs, or why it has no price for you. */
function Status({ item, now }: { readonly item: platform.ShopItem; readonly now: number }): ReactElement {
  if (item.owned) {
    return (
      <span className="sh-owned">
        <Sprite name="check" size={14} /> Owned
      </span>
    );
  }
  if (item.price === null) return <span className="ac-dim">Earned, not sold</span>;
  const note = item.left === 0 ? 'Sold out' : item.left !== undefined ? `${item.left} left` : item.until ? endsIn(item.until, now) : null;
  return (
    <>
      {item.price === 0 ? <span className="sh-free">Free</span> : <Tickets amount={item.price} />}
      {note ? <span className="sh-note">{note}</span> : null}
    </>
  );
}

/** The balance, in the marquee. */
function Purse({ balance, wallet }: { readonly balance: number; readonly wallet: platform.WalletResponse | null }): ReactElement {
  return (
    <div className="sh-purse">
      <span>Your tickets</span>
      <strong>
        <Sprite name="ticket" size={30} />
        {balance.toLocaleString('en-US')}
      </strong>
      {wallet ? (
        <span>
          {wallet.today.earned} of {wallet.today.cap} earned by playing today
        </span>
      ) : null}
    </div>
  );
}

type Step = 'look' | 'confirm' | 'done' | 'short';

/** One item up close, and the two steps that buy it. */
function Preview({
  item,
  player,
  wallet,
  now,
  onClose,
  onChange,
  onReport,
}: {
  readonly onReport: () => void;
  readonly item: platform.ShopItem;
  readonly player: Player | null;
  readonly wallet: platform.WalletResponse | null;
  readonly now: number;
  readonly onClose: () => void;
  /** Something changed on the server (a purchase, a refusal that means the shelf moved): load again. */
  readonly onChange: () => void;
}): ReactElement {
  const dialog = useRef<HTMLDialogElement>(null);
  // One key per purchase, kept across retries: a request whose answer was lost is answered again, not charged again.
  const key = useRef('');
  const [step, setStep] = useState<Step>('look');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [missing, setMissing] = useState(0);
  const [after, setAfter] = useState(0);
  const [worn, setWorn] = useState(false);

  // showModal() traps focus, closes on Escape and hands focus back to the tile when it closes.
  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  const price = item.price ?? 0;
  const balance = wallet?.balance ?? player?.tickets ?? 0;
  const rarity = rarityOf(item.rarity);
  const tried = player && item.slot && item.kind !== 'reticle' ? wearing(player.card, undefined, item) : null;
  const close = (): void => dialog.current?.close();

  function begin(): void {
    setError('');
    if (price > balance) {
      setMissing(price - balance);
      setStep('short');
      return;
    }
    key.current = crypto.randomUUID();
    setStep('confirm');
  }

  async function confirm(): Promise<void> {
    setBusy(true);
    setError('');
    const res = await api<platform.BuyItemResponse>('POST', `/api/v1/shop/${encodeURIComponent(item.id)}/buy`, { expectedPrice: price }, { 'Idempotency-Key': key.current });
    setBusy(false);
    if (res.ok && res.data) {
      setAfter(res.data.balance);
      setStep('done');
      onChange();
      return;
    }
    if (res.details?.['reason'] === 'insufficient') {
      setMissing(Number(res.details['price']) - Number(res.details['balance']));
      setStep('short');
    } else {
      setError(res.message);
    }
    if (res.status === 409 || res.status === 410) onChange();
  }

  async function wear(): Promise<void> {
    if (!item.slot) return;
    setBusy(true);
    setError('');
    const res = await api('PUT', `/api/v1/locker/equipped/${encodeURIComponent(item.slot)}`, { itemId: item.id });
    setBusy(false);
    if (res.ok) {
      setWorn(true);
      onChange();
    } else {
      setError(res.message);
    }
  }

  const equip = item.slot ? (
    worn ? (
      <Notice tone="good">You are wearing it.</Notice>
    ) : (
      <button type="button" className="ac-btn ac-btn--wide" onClick={() => void wear()} disabled={busy}>
        {busy ? 'Putting it on…' : 'Wear it now'}
      </button>
    )
  ) : null;

  let action: ReactElement;
  if (step === 'done') {
    action = (
      <div className="sh-step" role="status">
        <p className="sh-done">
          <Sprite name="check" size={22} /> {item.name} is yours.
        </p>
        <p className="ac-dim">
          {price > 0 ? (
            <>
              You have <Tickets amount={after} /> left.
            </>
          ) : (
            'It is in your locker.'
          )}
        </p>
        {equip}
        <button type="button" className="ac-btn ac-btn--quiet ac-btn--wide" onClick={close}>
          Keep shopping
        </button>
      </div>
    );
  } else if (step === 'confirm') {
    action = (
      <div className="sh-step">
        <dl className="sh-sum">
          <div>
            <dt>Your tickets</dt>
            <dd>
              <Tickets amount={balance} />
            </dd>
          </div>
          <div>
            <dt>{item.name}</dt>
            <dd>{price === 0 ? 'Free' : `− ${price.toLocaleString('en-US')}`}</dd>
          </div>
          <div className="sh-sum-after">
            <dt>After</dt>
            <dd>
              <Tickets amount={balance - price} />
            </dd>
          </div>
        </dl>
        <button type="button" className="ac-btn ac-btn--wide" onClick={() => void confirm()} disabled={busy}>
          {busy ? 'Buying…' : price === 0 ? 'Confirm' : `Confirm, spend ${price.toLocaleString('en-US')}`}
        </button>
        <button type="button" className="ac-btn ac-btn--quiet ac-btn--wide" onClick={() => setStep('look')} disabled={busy}>
          Back
        </button>
      </div>
    );
  } else if (step === 'short') {
    action = (
      <div className="sh-step">
        <Notice tone="bad">
          You need {missing.toLocaleString('en-US')} more {missing === 1 ? 'ticket' : 'tickets'}.
        </Notice>
        {wallet && wallet.earn.length > 0 ? (
          <>
            <p className="sh-earn-head">Ways to earn</p>
            <ul className="sh-earn">
              {wallet.earn.map((way) => (
                <li key={way.id}>
                  <span>{way.label}</span>
                  <Tickets amount={way.tickets} sign />
                </li>
              ))}
            </ul>
            <p className="ac-dim ac-small">
              Playing has earned you {wallet.today.earned} of {wallet.today.cap} tickets today.
            </p>
          </>
        ) : null}
        <Link className="ac-btn ac-btn--wide" href="/arcade">
          Find a game
        </Link>
        <button type="button" className="ac-btn ac-btn--quiet ac-btn--wide" onClick={() => setStep('look')}>
          Back
        </button>
      </div>
    );
  } else if (item.owned) {
    action = (
      <div className="sh-step">
        <p className="sh-done">
          <Sprite name="check" size={22} /> You own this.
        </p>
        {equip}
        <Link className="ac-btn ac-btn--quiet ac-btn--wide" href="/locker">
          Open your locker
        </Link>
      </div>
    );
  } else if (item.price === null) {
    action = (
      <div className="sh-step">
        <Notice>Earned, not sold.{item.earnedBy ? ` ${item.earnedBy}.` : ''}</Notice>
      </div>
    );
  } else if (item.left === 0) {
    action = (
      <div className="sh-step">
        <Notice>Sold out.</Notice>
      </div>
    );
  } else if (!player) {
    action = (
      <div className="sh-step">
        <p className="ac-dim">Sign in to buy this. Tickets come from playing.</p>
        <SignInLink className="ac-btn ac-btn--wide" />
      </div>
    );
  } else {
    action = (
      <div className="sh-step">
        <button type="button" className="ac-btn ac-btn--wide" onClick={begin}>
          {price === 0 ? (
            'Get it free'
          ) : (
            <>
              Buy for <Tickets amount={price} />
            </>
          )}
        </button>
      </div>
    );
  }

  return (
    <dialog
      ref={dialog}
      className="ac-dialog sh-dialog"
      aria-labelledby="sh-dialog-name"
      data-step={step}
      style={{ '--rarity': rarity.color } as CSSProperties}
      onClose={onClose}
      onClick={(event) => {
        // The dialog element itself is only its backdrop: everything visible is inside the panel.
        if (event.target === event.currentTarget) close();
      }}
    >
      <div>
        <button type="button" className="sh-close" onClick={close} aria-label="Close">
          <Sprite name="cross" size={18} />
        </button>
        <div className={`wr-art wr-art--${item.kind} sh-dialog-art`}>
          <ItemArt art={item.art} />
        </div>
        <div>
          <p className="wr-rarity">
            {rarity.label} {KIND_LABEL[item.kind].toLowerCase()}
          </p>
          <h2 id="sh-dialog-name">{item.name}</h2>
          {item.description ? <p>{item.description}</p> : null}
        </div>
        <ul className="sh-facts">
          {item.creator ? (
            <li>
              Made by <Link href={`/u/${encodeURIComponent(item.creator)}`}>@{item.creator}</Link>
            </li>
          ) : null}
          {item.gameId === 'quad' ? <li>For Quad</li> : null}
          {item.left !== undefined ? <li>{item.left === 0 ? 'Sold out' : `${item.left} left`}</li> : null}
          {item.until ? <li>{endsIn(item.until, now)}</li> : null}
          {item.kind === 'emblem' ? <li>Flown by a guild you lead</li> : null}
          {item.kind === 'collectible' ? <li>For keeping, not wearing</li> : null}
        </ul>
        {tried ? <BigCard card={tried.card} banner={tried.banner} caption={worn ? 'You, wearing it' : 'How you would look'} /> : null}
        {error ? <Notice tone="bad">{error}</Notice> : null}
        {action}
        {/* A student made this one: anyone but its maker can flag it for staff to look at. */}
        {item.creator && player && item.creator !== player.card.handle ? (
          <button type="button" className="ac-link ac-dim ac-small" onClick={onReport}>
            Report this item
          </button>
        ) : null}
      </div>
    </dialog>
  );
}

export default function ShopPage(): ReactElement {
  const { player, refresh } = usePlayer();
  const shop = useApi<platform.ShopResponse>('/api/v1/shop');
  const wallet = useApi<platform.WalletResponse>(player ? '/api/v1/wallet' : null);
  const [shelf, setShelf] = useState<Shelf>('all');
  const [open, setOpen] = useState<string | null>(null);
  const reporting = useReport();
  // Read the clock once: "ends in" stays put while the page is open.
  const [now] = useState(() => Date.now());

  const items = shop.data?.items ?? [];
  const featured = items.filter((item) => item.shelves.includes('featured'));
  const offered = SHELVES.filter((s) => s === 'all' || items.some((item) => item.shelves.includes(s)));
  // A shelf can empty out while the page is open (the last item on it closed): fall back to everything.
  const active = offered.includes(shelf) ? shelf : 'all';
  const shown = active === 'all' ? items : items.filter((item) => item.shelves.includes(active));
  const selected = items.find((item) => item.id === open);

  function changed(): void {
    shop.reload();
    wallet.reload();
    void refresh();
  }

  return (
    <Room
      room="shop"
      lede="Things to wear and streak freezes, bought with the tickets you earn by playing. Tickets are not sold on their own."
      aside={player ? <Purse balance={wallet.data?.balance ?? player.tickets} wallet={wallet.data ?? null} /> : player === null ? <SignInLink /> : null}
    >
      <Gate loading={shop.data === undefined} error={shop.error}>
        {items.length === 0 ? (
          <Empty icon="ticket" title="The shelves are empty">
            The shop is being stocked. Come back soon.
          </Empty>
        ) : (
          <>
            {featured.length > 0 && active === 'all' ? (
              <Section title="In the window">
                <div className="sh-window">
                  {featured.map((item) => (
                    <button key={item.id} type="button" className="sh-feature" style={{ '--rarity': rarityOf(item.rarity).color } as CSSProperties} onClick={() => setOpen(item.id)}>
                      <span className={`wr-art wr-art--${item.kind}`}>
                        <ItemArt art={item.art} />
                      </span>
                      <span className="sh-feature-text">
                        <span className="wr-rarity">
                          {rarityOf(item.rarity).label} {KIND_LABEL[item.kind].toLowerCase()}
                        </span>
                        <span className="sh-feature-name">{item.name}</span>
                        {item.description ? <span className="ac-dim">{item.description}</span> : null}
                        <span className="wr-line">
                          <Status item={item} now={now} />
                        </span>
                      </span>
                    </button>
                  ))}
                </div>
              </Section>
            ) : null}
            {player && active === 'all' ? (
              <Section title="Streak">
                <FreezeOffer onBought={changed} />
              </Section>
            ) : null}
            <Section
              title="Shelves"
              action={
                player ? (
                  <Link className="ac-btn ac-btn--small ac-btn--quiet" href="/market">
                    Player market
                  </Link>
                ) : null
              }
            >
              <Pills label="Shelves" options={offered.map((value) => ({ value, label: SHELF_LABEL[value] }))} value={active} onChange={setShelf} />
              {/* Everything is a lot: it reads by kind. A named shelf is short enough to be one grid. */}
              {(active === 'all' ? KINDS : [null]).map((group) => {
                const row = group ? shown.filter((item) => item.kind === group.value) : shown;
                return row.length === 0 ? null : (
                  <div key={group?.value ?? active} className="sh-kind">
                    {group ? <h3>{group.label}</h3> : null}
                    <ul className="wr-grid">
                      {row.map((item) => (
                        <li key={item.id}>
                          <Tile item={item} onClick={() => setOpen(item.id)}>
                            <Status item={item} now={now} />
                          </Tile>
                        </li>
                      ))}
                    </ul>
                  </div>
                );
              })}
            </Section>
          </>
        )}
      </Gate>
      {selected ? (
        <Preview
          key={selected.id}
          item={selected}
          player={player ?? null}
          wallet={wallet.data ?? null}
          now={now}
          onClose={() => setOpen(null)}
          onChange={changed}
          onReport={() => reporting.report('item', selected.id, selected.name)}
        />
      ) : null}
      {reporting.dialog}
    </Room>
  );
}
