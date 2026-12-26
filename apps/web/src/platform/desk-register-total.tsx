'use client';

// apps/web — staff type in what a shop on another register counted itself (docs/SPONSORS.md §19): the
// orders and dollars on its own discount report for a month. The API refuses a month a connected
// register counts.
import { useState, type ReactElement } from 'react';
import { platform } from '@quad/core';
import { api } from './api';
import { Notice } from './ui';

/** "1,204.50" or "$1204.5" as cents, or null when it is not an amount of dollars. */
export function dollarsToCents(raw: string): number | null {
  const text = raw.trim().replace(/^\$/, '').replace(/,(?=\d{3}(\D|$))/g, '');
  return /^\d{1,7}(\.\d{1,2})?$/.test(text) ? Math.round(Number(text) * 100) : null;
}

export function RegisterTotal({ sponsors, onSaved }: { readonly sponsors: readonly platform.StaffSponsor[]; readonly onSaved: () => void }): ReactElement | null {
  const [f, setF] = useState({ sponsorId: '', month: '', orders: '', dollars: '' });
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ tone: 'good' | 'bad'; text: string } | null>(null);
  if (sponsors.length === 0) return null;
  const save = (): void => {
    const cents = dollarsToCents(f.dollars);
    if (cents === null) return setNote({ tone: 'bad', text: 'Give the dollars as a number, like 512.40.' });
    setBusy(true);
    setNote(null);
    void api('POST', `/api/v1/staff/sponsors/${encodeURIComponent(f.sponsorId)}/register-total`, { month: f.month, orders: Number(f.orders), cents }).then((res) => {
      setBusy(false);
      if (!res.ok) return setNote({ tone: 'bad', text: res.message });
      setNote({ tone: 'good', text: 'Saved.' });
      onSaved();
    });
  };
  return (
    <form
      className="ac-form ad-event-form"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <p className="ac-hint ad-span">On another register? Type in what the shop&apos;s own discount report says for Afterclass. Saving a month again replaces it.</p>
      <label className="ac-field">
        <span>Shop</span>
        <select className="ac-input" value={f.sponsorId} onChange={(e) => setF({ ...f, sponsorId: e.target.value })} required>
          <option value="">Pick one</option>
          {sponsors.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
      </label>
      <label className="ac-field">
        <span>Month</span>
        <input className="ac-input" value={f.month} placeholder="2027-02" pattern="20[0-9]{2}-(0[1-9]|1[0-2])" title="Year and month, like 2027-02" onChange={(e) => setF({ ...f, month: e.target.value })} required />
      </label>
      <label className="ac-field">
        <span>Orders</span>
        <input className="ac-input" value={f.orders} inputMode="numeric" pattern="[0-9]{1,6}" title="A whole number" onChange={(e) => setF({ ...f, orders: e.target.value })} required />
      </label>
      <label className="ac-field">
        <span>Dollars, after the discount</span>
        <input className="ac-input" value={f.dollars} inputMode="decimal" placeholder="512.40" onChange={(e) => setF({ ...f, dollars: e.target.value })} required />
      </label>
      {note ? (
        <div className="ad-span">
          <Notice tone={note.tone}>{note.text}</Notice>
        </div>
      ) : null}
      <button type="submit" className="ac-btn ac-btn--small" disabled={busy}>
        Save the month
      </button>
    </form>
  );
}
