'use client';

// The market: players trade Workshop items made at their school, for tickets (docs/WORKSHOP.md §8).
// Every price, fee, count and limit here is what the server sent. A buy sends the most the player
// will pay; the server picks the listing and charges its own price.
import '@/platform/shop.css';
import '@/platform/workshop.css';
import '@/platform/market.css';
import { useEffect, useRef, useState, type ReactElement, type ReactNode, type RefObject } from 'react';
import Link from 'next/link';
import { platform } from '@quad/core';
import { api, useApi } from '@/platform/api';
import { ItemArt, Sprite } from '@/platform/pixels';
import { usePlayer } from '@/platform/player';
import { timeAgo } from '@/platform/social';
import { Empty, Gate, Notice, Room, Section, Tickets } from '@/platform/ui';
import { KIND_LABEL, Tile } from '@/platform/wardrobe';

const pct = (bps: number): string => `${(bps / 100).toLocaleString('en-US')}%`;
const n = (v: number): string => v.toLocaleString('en-US');

const STATUS: Readonly<Record<platform.MarketListingStatus, { readonly label: string; readonly tone: 'wait' | 'good' | 'bad' | 'off' }>> = {
  open: { label: 'Listed', tone: 'wait' },
  frozen: { label: 'Held by staff', tone: 'bad' },
  sold: { label: 'Sold', tone: 'good' },
  cancelled: { label: 'Taken down', tone: 'off' },
};

/** A dialog that opens itself and calls `onClose` however it is closed. */
function useDialog(): RefObject<HTMLDialogElement | null> {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  return ref;
}

function Frame({ item, step = 'look', onClose, children }: { readonly item: platform.MarketItemView; readonly step?: string; readonly onClose: () => void; readonly children: ReactNode }): ReactElement {
  const dialog = useDialog();
  return (
    <dialog
      ref={dialog}
      className="ac-dialog sh-dialog"
      aria-labelledby="mk-dialog-name"
      data-step={step}
      onClose={onClose}
      onClick={(event) => {
        if (event.target === event.currentTarget) dialog.current?.close();
      }}
    >
      <div>
        <button type="button" className="sh-close" onClick={() => dialog.current?.close()} aria-label="Close">
          <Sprite name="cross" size={18} />
        </button>
        <div className={`wr-art wr-art--${item.kind} sh-dialog-art`}>
          <ItemArt art={item.art} />
        </div>
        <div>
          <p className="wr-rarity">Workshop {KIND_LABEL[item.kind].toLowerCase()}</p>
          <h2 id="mk-dialog-name">{item.name}</h2>
          {item.creator ? (
            <p className="ac-dim">
              Drawn by <Link href={`/u/${encodeURIComponent(item.creator)}`}>@{item.creator}</Link>
            </p>
          ) : null}
        </div>
        {children}
      </div>
    </dialog>
  );
}

/** One item's order book, best first, and the two steps that buy the best ask you can take. */
function Book({ book, balance, rules, onClose, onChange }: {
  readonly book: platform.MarketBook;
  readonly balance: number;
  readonly rules: platform.MarketRules;
  readonly onClose: () => void;
  readonly onChange: () => void;
}): ReactElement {
  // One key per buy, kept across retries: a lost answer is answered again, not charged again.
  const key = useRef('');
  const [step, setStep] = useState<'look' | 'confirm' | 'done'>('look');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [after, setAfter] = useState(0);
  // The best ask you may take: not yours, and not from an account linked to you (the server says which).
  const best = book.asks.find((a) => !a.mine && !a.linked);

  async function confirm(): Promise<void> {
    if (!best) return;
    setBusy(true);
    setError('');
    const res = await api<platform.MarketBuyResponse>('POST', '/api/v1/market/buy', { itemId: book.item.id, maxPrice: best.price }, { 'Idempotency-Key': key.current });
    setBusy(false);
    if (res.ok && res.data) {
      setAfter(res.data.balance);
      setStep('done');
    } else {
      setError(res.message);
      setStep('look');
    }
    onChange();
  }

  let action: ReactElement | null = null;
  if (step === 'done') {
    action = (
      <div className="sh-step" role="status">
        <p className="sh-done">
          <Sprite name="check" size={22} /> {book.item.name} is yours.
        </p>
        <p className="ac-dim">
          You have <Tickets amount={after} /> left.
        </p>
        <Link className="ac-btn ac-btn--wide" href="/locker">
          Open your locker
        </Link>
      </div>
    );
  } else if (step === 'confirm' && best) {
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
            <dt>From @{best.seller}</dt>
            <dd>− {n(best.price)}</dd>
          </div>
          <div className="sh-sum-after">
            <dt>After</dt>
            <dd>
              <Tickets amount={balance - best.price} />
            </dd>
          </div>
        </dl>
        <button type="button" className="ac-btn ac-btn--wide" onClick={() => void confirm()} disabled={busy}>
          {busy ? 'Buying…' : `Confirm, spend ${n(best.price)}`}
        </button>
        <button type="button" className="ac-btn ac-btn--quiet ac-btn--wide" onClick={() => setStep('look')} disabled={busy}>
          Back
        </button>
      </div>
    );
  } else if (best) {
    action = (
      <div className="sh-step">
        {best.price > balance ? (
          <Notice tone="bad">You need {n(best.price - balance)} more tickets for the lowest price you can buy at.</Notice>
        ) : (
          <button
            type="button"
            className="ac-btn ac-btn--wide"
            onClick={() => {
              key.current = crypto.randomUUID();
              setStep('confirm');
            }}
          >
            Buy for <Tickets amount={best.price} />
          </button>
        )}
      </div>
    );
  }

  return (
    <Frame item={book.item} step={step} onClose={onClose}>
      {step === 'done' ? null : (
        <>
      <ol className="mk-asks" aria-label="Listings, lowest price first">
        {book.asks.map((ask) => (
          <li key={ask.id} data-mine={ask.mine ? '' : undefined}>
            <Tickets amount={ask.price} />
            <span className="ac-dim">{ask.mine ? 'Yours' : ask.linked ? `@${ask.seller}, linked to you` : `@${ask.seller}`}</span>
            <span className="ac-dim ac-small">{timeAgo(ask.at)}</span>
          </li>
        ))}
      </ol>
      <p className="ac-hint">
        You pay the price shown. The seller gets it less the house fee of {pct(rules.feeBps)}.
        {book.asks.some((a) => a.linked) ? ' Accounts linked to yours cannot trade with you, so their listings are passed over.' : ''}
      </p>
        </>
      )}
      {error ? <Notice tone="bad">{error}</Notice> : null}
      {action}
    </Frame>
  );
}

/** Put one of your Workshop items up for sale, with the fee and what you get said up front. */
function Sell({ item, rules, onClose, onChange }: {
  readonly item: platform.MarketItemView;
  readonly rules: platform.MarketRules;
  readonly onClose: () => void;
  readonly onChange: () => void;
}): ReactElement {
  const [price, setPrice] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);
  const amount = Number(price);
  const valid = Number.isInteger(amount) && amount >= rules.minPrice && amount <= rules.maxPrice;
  const fee = valid ? platform.marketFee(amount, rules.feeBps) : 0;

  async function submit(): Promise<void> {
    setBusy(true);
    setError('');
    const res = await api('POST', '/api/v1/market/listings', { itemId: item.id, price: amount });
    setBusy(false);
    if (res.ok) {
      setDone(true);
      onChange();
    } else setError(res.message);
  }

  return (
    <Frame item={item} step={done ? 'done' : 'look'} onClose={onClose}>
      {done ? (
        <div className="sh-step" role="status">
          <p className="sh-done">
            <Sprite name="check" size={22} /> Listed for {n(amount)} tickets.
          </p>
          <p className="ac-dim">It is off your profile until it sells or you take it down.</p>
        </div>
      ) : (
        <form
          className="sh-step"
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <label className="ac-field">
            <span>Price in tickets</span>
            <input
              className="ac-input"
              type="number"
              inputMode="numeric"
              min={rules.minPrice}
              max={rules.maxPrice}
              step={1}
              value={price}
              onChange={(event) => setPrice(event.target.value)}
              placeholder={`${n(rules.minPrice)} to ${n(rules.maxPrice)}`}
            />
          </label>
          <dl className="sh-sum">
            <div>
              <dt>Buyer pays</dt>
              <dd>{valid ? n(amount) : '–'}</dd>
            </div>
            <div>
              <dt>House fee, {pct(rules.feeBps)}</dt>
              <dd>{valid ? `− ${n(fee)}` : '–'}</dd>
            </div>
            <div className="sh-sum-after">
              <dt>You get</dt>
              <dd>{valid ? <Tickets amount={amount - fee} /> : '–'}</dd>
            </div>
          </dl>
          {error ? <Notice tone="bad">{error}</Notice> : null}
          <button type="submit" className="ac-btn ac-btn--wide" disabled={busy || !valid}>
            {busy ? 'Listing…' : 'List it'}
          </button>
          <p className="ac-hint">While it is listed you cannot wear it. Take it down any time before it sells.</p>
        </form>
      )}
    </Frame>
  );
}

function Mine({ listings, onChange }: { readonly listings: readonly platform.MarketListingView[]; readonly onChange: () => void }): ReactElement {
  const [error, setError] = useState('');
  async function cancel(id: string): Promise<void> {
    const res = await api('DELETE', `/api/v1/market/listings/${encodeURIComponent(id)}`);
    setError(res.ok ? '' : res.message);
    onChange();
  }
  return (
    <>
      {error ? <Notice tone="bad">{error}</Notice> : null}
      <ul className="ac-rows">
        {listings.map((l) => {
          const status = STATUS[l.status];
          return (
            <li key={l.id} className="ac-row ws-item">
              <span className={`ws-thumb ws-thumb--${l.item.kind}`}>
                <ItemArt art={l.item.art} />
              </span>
              <span className="ac-player-text">
                <span className="ac-player-name">{l.item.name}</span>
                <span className="ac-player-sub">
                  {n(l.price)} tickets · {timeAgo(l.closedAt ?? l.at)}
                </span>
              </span>
              <span className="ws-status" data-tone={status.tone}>
                {status.label}
              </span>
              <p className="ws-sales">
                House fee {n(l.fee)} · you {l.status === 'sold' ? 'got' : 'get'}
                <Tickets amount={l.price - l.fee} />
              </p>
              {l.status === 'open' ? (
                <button type="button" className="ac-btn ac-btn--small ac-btn--quiet" onClick={() => void cancel(l.id)}>
                  Take down
                </button>
              ) : null}
            </li>
          );
        })}
      </ul>
    </>
  );
}

export default function MarketPage(): ReactElement {
  const { player, refresh } = usePlayer();
  const market = useApi<platform.MarketResponse>(player ? '/api/v1/market' : null);
  const wallet = useApi<platform.WalletResponse>(player ? '/api/v1/wallet' : null);
  // The dialog keeps what it opened on: a buy that takes an item's last listing, or a listing that takes
  // it off "Sell yours", removes it from the reloaded page, and the dialog must stay to say it worked.
  const [open, setOpen] = useState<{ readonly kind: 'buy'; readonly book: platform.MarketBook } | { readonly kind: 'sell'; readonly item: platform.MarketItemView } | null>(null);
  const data = market.data;
  const balance = wallet.data?.balance ?? player?.tickets ?? 0;

  function changed(): void {
    market.reload();
    wallet.reload();
    void refresh();
  }

  const book = open?.kind === 'buy' ? (data?.books.find((b) => b.item.id === open.book.item.id) ?? open.book) : undefined;
  const selling = open?.kind === 'sell' ? open.item : undefined;

  return (
    <Room
      room="market"
      lede={`Trade Workshop items drawn at your school, for tickets. The house keeps ${data ? pct(data.rules.feeBps) : 'a share'} of each sale. Tickets are not sold on their own and cannot be cashed out.`}
      aside={
        player ? (
          <div className="sh-purse">
            <span>Your tickets</span>
            <strong>
              <Sprite name="ticket" size={30} />
              {n(balance)}
            </strong>
          </div>
        ) : null
      }
    >
      <Gate loading={player === undefined || (player !== null && data === undefined)} signedOut={player === null} error={market.status === 404 ? '' : market.error}>
        {market.status === 404 ? (
          <Empty icon="chest" title="The market is not open">
            Nothing can be listed or bought here right now. Your Workshop items and any listings you had stay as they are.
          </Empty>
        ) : data ? (
          <>
            {data.coolingUntil ? (
              <Notice>New accounts trade after {data.rules.coolingDays} days. You can from {new Date(data.coolingUntil).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}.</Notice>
            ) : null}
            <Section title="For sale">
              {data.books.length === 0 ? (
                <Empty icon="chest" title="Nothing listed yet">
                  When someone lists a Workshop item, it shows up here, lowest price first.
                </Empty>
              ) : (
                <ul className="wr-grid">
                  {data.books.map((b) => (
                    <li key={b.item.id}>
                      <Tile item={{ ...b.item, rarity: 'common' }} onClick={() => setOpen({ kind: 'buy', book: b })}>
                        <Tickets amount={b.asks[0]?.price ?? 0} />
                        <span className="sh-note">{n(b.listed)} listed</span>
                      </Tile>
                    </li>
                  ))}
                </ul>
              )}
            </Section>
            <Section title="Sell yours">
              {data.sellable.length === 0 ? (
                <Empty icon="pencil" title="Nothing to sell" action={<Link className="ac-btn ac-btn--small" href="/workshop">Open the Workshop</Link>}>
                  Workshop items you own can be listed here. First-party shop items and prizes stay yours.
                </Empty>
              ) : (
                <ul className="wr-grid">
                  {data.sellable.map((item) => (
                    <li key={item.id}>
                      <Tile item={{ ...item, rarity: 'common' }} onClick={() => setOpen({ kind: 'sell', item })}>
                        <span className="ac-dim">Set a price</span>
                      </Tile>
                    </li>
                  ))}
                </ul>
              )}
              <p className="ac-hint">
                Today: {data.today.listed} of {data.rules.listsPerDay} listings, {data.today.bought} of {data.rules.buysPerDay} buys. Prices from {n(data.rules.minPrice)} to {n(data.rules.maxPrice)} tickets.
              </p>
            </Section>
            {data.listings.length > 0 ? (
              <Section title="Your listings">
                <Mine listings={data.listings} onChange={changed} />
              </Section>
            ) : null}
          </>
        ) : null}
      </Gate>
      {book && data ? <Book key={book.item.id} book={book} balance={balance} rules={data.rules} onClose={() => setOpen(null)} onChange={changed} /> : null}
      {selling && data ? <Sell key={selling.id} item={selling} rules={data.rules} onClose={() => setOpen(null)} onChange={changed} /> : null}
    </Room>
  );
}
