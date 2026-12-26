'use client';

// apps/web — the slot book on the Sponsors desk (docs/SPONSORS.md §18): next week's extra feed shares and the
// shops bidding for them. What each shop gets is the API's answer; this draws it and sends bids.
import { useState, type ReactElement } from 'react';
import { feed, platform } from '@quad/core';
import { api, useApi } from './api';
import { Table } from './desk-growth';
import { Gate, Notice } from './ui';

const DAY = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const usd = (cents: number): string => platform.invoiceMoney(cents);
const cents = (typed: string): number | null => (/^\d{1,4}(\.\d{1,2})?$/.test(typed.trim()) ? Math.round(Number(typed) * 100) : null);
const weekOf = (week: string): string => `the week of ${DAY.format(new Date(`${week}T00:00:00Z`))}`;

export function SlotWeekView({ week, closed }: { readonly week: feed.SlotWeek; readonly closed: boolean }): ReactElement {
  const sold = week.lines.reduce((n, l) => n + l.gets, 0);
  return (
    <>
      <p>
        <strong>{closed ? 'Running now' : 'On sale'}: {weekOf(week.week)}.</strong> {sold} of {week.shares} shares {closed ? 'sold' : 'spoken for'}, from {usd(week.least)} each.
      </p>
      {week.lines.length === 0 ? (
        <p className="ac-hint">No bids.</p>
      ) : (
        <Table
          head={['Shop', 'Asked', 'Bid', closed ? 'Got' : 'Gets', 'Pays']}
          rows={week.lines.map((l) => ({ key: l.sponsor.id, cells: [<th key="s" scope="row" className="ad-wrap">{l.sponsor.name}</th>, <td key="a" className="ad-num">{l.shares}</td>, <td key="b" className="ad-num">{usd(l.cents)}</td>, <td key="g" className="ad-num">{l.gets}</td>, <td key="p" className="ad-num">{usd(l.pays)}</td>] }))}
        />
      )}
    </>
  );
}

export function SlotBook({ book, sponsors, onChange }: { readonly book: feed.SlotBookResponse; readonly sponsors: readonly platform.StaffSponsor[]; readonly onChange: () => void }): ReactElement {
  const [f, setF] = useState({ sponsorId: '', shares: '', dollars: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const next = book.next;
  const send = (): void => {
    const shares = /^\d+$/.test(f.shares.trim()) ? Number(f.shares) : null;
    setBusy(true);
    setError('');
    void (next
      ? api('PUT', '/api/v1/staff/slot-book/bids', { sponsorId: f.sponsorId, shares, cents: cents(f.dollars) })
      : api('POST', '/api/v1/staff/slot-book', { shares, least: cents(f.dollars) })
    ).then((res) => {
      setBusy(false);
      if (!res.ok) return setError(res.message);
      setF({ sponsorId: '', shares: '', dollars: '' });
      onChange();
    });
  };
  return (
    <>
      {book.running ? <SlotWeekView week={book.running} closed /> : null}
      {next ? <SlotWeekView week={next} closed={false} /> : null}
      {!book.open ? (
        <p className="ac-hint">Bidding opens at {feed.SLOT_BOOK_SHOPS} paying shops. This campus has {book.paying}, so there is room for all of them.</p>
      ) : (
        <form
          className="ac-form ad-event-form"
          onSubmit={(e) => {
            e.preventDefault();
            send();
          }}
        >
          {next ? (
            <label className="ac-field">
              <span>Shop</span>
              <select className="ac-input" value={f.sponsorId} required onChange={(e) => setF({ ...f, sponsorId: e.target.value })}>
                <option value="">Pick a shop</option>
                {sponsors.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          <label className="ac-field">
            <span>{next ? `Shares, up to ${platform.FEED_WEIGHT_MAX} (0 takes the bid back)` : `Shares to sell, up to ${feed.SLOT_SHARES_MAX}`}</span>
            <input className="ac-input" inputMode="numeric" autoComplete="off" value={f.shares} maxLength={2} required onChange={(e) => setF({ ...f, shares: e.target.value })} />
          </label>
          <label className="ac-field">
            <span>{next ? 'Bid for one share, dollars' : 'The least one can go for, dollars'}</span>
            <input className="ac-input" inputMode="decimal" autoComplete="off" value={f.dollars} maxLength={7} required onChange={(e) => setF({ ...f, dollars: e.target.value })} />
          </label>
          {error ? (
            <div className="ad-span">
              <Notice tone="bad">{error}</Notice>
            </div>
          ) : null}
          <div className="ad-span">
            <button type="submit" className="ac-btn" disabled={busy}>
              {next ? 'Write the bid down' : `Sell ${weekOf(book.nextWeek)}`}
            </button>
            {next ? <p className="ac-hint">Highest bid first, then earliest. A shop pays its own bid, only for the shares it gets. Then make its placement with that many shares and bill it.</p> : null}
          </div>
        </form>
      )}
    </>
  );
}

export function SlotRoom({ sponsors }: { readonly sponsors: readonly platform.StaffSponsor[] }): ReactElement {
  const read = useApi<feed.SlotBookResponse>('/api/v1/staff/slot-book');
  return (
    <Gate loading={read.data === undefined} error={read.error}>
      {read.data ? <SlotBook book={read.data} sponsors={sponsors} onChange={read.reload} /> : null}
    </Gate>
  );
}
