'use client';

// apps/web — the staff Sponsors room (docs/SPONSORS.md): make a sponsor, write a placement, and have a
// second admin approve it before it can go live. Counts are the true aggregate views, clicks and
// deals taken and activated. Staff read or download the monthly report here.
// Every refusal (a banned category, the maker approving their own) comes from the API.
import { ShopLooks } from './desk-shop-look';
import { SlotRoom } from './desk-slots';
import './admin.css';
import { useState, type ReactElement } from 'react';
import { platform } from '@quad/core';
import { api, useApi } from './api';
import { DeskRoom, useAsk } from './desk';
import { RegisterTotal } from './desk-register-total';
import { Table } from './desk-growth';
import { Toast, seg, useAct } from './social';
import { SlotLineView } from './sponsor-line';
import { Empty, Gate, Notice, Section } from './ui';

const count = (n: number): string => n.toLocaleString('en-US');
const two = (n: number): string => String(n).padStart(2, '0');
/** A moment as a datetime-local field shows it: this device's own time. */
const toField = (d: Date): string => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}T${two(d.getHours())}:${two(d.getMinutes())}`;
const toIso = (field: string): string => (field && !Number.isNaN(Date.parse(field)) ? new Date(field).toISOString() : '');
const WHEN = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const span = (p: platform.StaffPlacement): string => WHEN.formatRange(new Date(p.startsAt), new Date(p.endsAt));

const STATE_LABEL: Readonly<Record<platform.PlacementState, string>> = {
  draft: 'Draft: needs a second admin',
  unpaid: 'Approved, waiting for payment',
  scheduled: 'Approved, starts later',
  live: 'Live now',
  ended: 'Ended',
};

const SLOT_LABEL: Readonly<Record<platform.PlacementSlot, string>> = { game: 'Weekly game card', event: 'An event', feed: 'Feed card' };
const INVOICE_LABEL: Readonly<Record<platform.InvoiceStatus, string>> = { creating: 'Not sent yet', open: 'Sent, not paid', paid: 'Paid', void: 'Void', uncollectible: 'Marked uncollectible' };
const DAY = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
const BANNED = Object.values(platform.BANNED_SPONSOR_CATEGORIES).join(', ');

function NewSponsor({ onMade }: { readonly onMade: () => void }): ReactElement {
  const [name, setName] = useState('');
  const [category, setCategory] = useState('');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="ac-form ad-event-form"
      onSubmit={(e) => {
        e.preventDefault();
        setBusy(true);
        setError('');
        void api('POST', '/api/v1/staff/sponsors', { name, category, notes }).then((res) => {
          setBusy(false);
          if (!res.ok) return setError(res.message);
          setName('');
          setNotes('');
          onMade();
        });
      }}
    >
      <label className="ac-field">
        <span>Business name</span>
        <input className="ac-input" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} required />
      </label>
      <label className="ac-field">
        <span>Category</span>
        <select className="ac-input" value={category} onChange={(e) => setCategory(e.target.value)} required>
          <option value="">Pick one</option>
          {platform.SPONSOR_CATEGORIES.map((c) => (
            <option key={c.value} value={c.value}>
              {c.label}
            </option>
          ))}
        </select>
      </label>
      <label className="ac-field ad-span">
        <span>Notes for staff (never shown to players; no personal contact details)</span>
        <input className="ac-input" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={300} />
      </label>
      <p className="ac-hint ad-span">Never accepted: {BANNED}.</p>
      {error ? (
        <div className="ad-span">
          <Notice tone="bad">{error}</Notice>
        </div>
      ) : null}
      <div className="ad-span">
        <button type="submit" className="ac-btn" disabled={busy}>
          Add sponsor
        </button>
      </div>
    </form>
  );
}

/** Dollars as typed, in whole cents. */
const cents = (dollars: string): number => Math.round(Number(dollars) * 100);

function NewPlacement({ sponsors, operator, onMade }: { readonly sponsors: readonly platform.StaffSponsor[]; readonly operator: boolean; readonly onMade: () => void }): ReactElement {
  const [now] = useState(() => new Date());
  const [f, setF] = useState({ sponsorId: '', slot: 'game' as platform.PlacementSlot, weight: '1', billing: 'free' as platform.PlacementBilling, event: '', campus: '', text: '', link: 'https://', image: '', coupon: '', minimum: '', starts: toField(now), ends: toField(new Date(now.getTime() + 7 * 86_400_000)) });
  const set = (patch: Partial<typeof f>): void => setF((old) => ({ ...old, ...patch }));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const sponsor = sponsors.find((s) => s.id === f.sponsorId);
  return (
    <form
      className="ac-form ad-event-form"
      onSubmit={(e) => {
        e.preventDefault();
        setBusy(true);
        setError('');
        const command = {
          sponsorId: f.sponsorId, slot: f.slot, text: f.text, link: f.link, startsAt: toIso(f.starts), endsAt: toIso(f.ends),
          ...(f.slot === 'event' ? { event: f.event } : {}), ...(f.image ? { image: f.image } : {}), ...(operator ? { campus: f.campus } : {}),
          ...(f.coupon.trim() ? { coupon: f.coupon, ...(f.minimum ? { couponMinCents: cents(f.minimum) } : {}) } : {}), ...(f.slot === 'feed' ? { weight: Number(f.weight) } : {}), billing: f.billing,
        };
        void api('POST', '/api/v1/staff/sponsor-placements', command).then((res) => {
          setBusy(false);
          if (!res.ok) return setError(res.message);
          set({ text: '' });
          onMade();
        });
      }}
    >
      <label className="ac-field">
        <span>Sponsor</span>
        <select className="ac-input" value={f.sponsorId} onChange={(e) => set({ sponsorId: e.target.value })} required>
          <option value="">Pick one</option>
          {sponsors.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
      </label>
      <label className="ac-field">
        <span>Slot</span>
        <select className="ac-input" value={f.slot} onChange={(e) => set({ slot: e.target.value as platform.PlacementSlot })}>
          {platform.PLACEMENT_SLOTS.map((s) => (
            <option key={s} value={s}>
              {SLOT_LABEL[s]}
            </option>
          ))}
        </select>
      </label>
      {f.slot === 'feed' ? (
        <label className="ac-field">
          <span>Shares bought (1 to {platform.FEED_WEIGHT_MAX}): its part of the feed&apos;s sponsor slots</span>
          <input className="ac-input" type="number" min={1} max={platform.FEED_WEIGHT_MAX} step={1} value={f.weight} onChange={(e) => set({ weight: e.target.value })} required />
        </label>
      ) : null}
      <label className="ac-field">
        <span>Paid for</span>
        <select className="ac-input" value={f.billing} onChange={(e) => set({ billing: e.target.value as platform.PlacementBilling })}>
          <option value="free">Free: a spot we are giving</option>
          <option value="invoice">By invoice: shows only once it is paid</option>
          <option value="plan">By the shop&apos;s plan: shows while the plan is paid</option>
        </select>
      </label>
      {f.slot === 'event' ? (
        <label className="ac-field">
          <span>Event address (the part after /events/)</span>
          <input className="ac-input" value={f.event} onChange={(e) => set({ event: e.target.value })} maxLength={80} required />
        </label>
      ) : null}
      {operator ? (
        <label className="ac-field">
          <span>Campus id (empty: every campus)</span>
          <input className="ac-input" value={f.campus} onChange={(e) => set({ campus: e.target.value })} maxLength={40} />
        </label>
      ) : null}
      <label className="ac-field ad-span">
        <span>The line (after &quot;Presented by {sponsor?.name ?? 'the sponsor'}&quot;)</span>
        <input className="ac-input" value={f.text} onChange={(e) => set({ text: e.target.value })} minLength={3} maxLength={140} required />
      </label>
      <label className="ac-field">
        <span>Link (https)</span>
        <input className="ac-input" type="url" value={f.link} onChange={(e) => set({ link: e.target.value })} maxLength={500} required />
      </label>
      <label className="ac-field">
        <span>Image (optional, a file under /sponsors/)</span>
        <input className="ac-input" value={f.image} onChange={(e) => set({ image: e.target.value })} placeholder="/sponsors/name.png" maxLength={100} />
      </label>
      <label className="ac-field ad-span">
        <span>The deal (optional)</span>
        <input className="ac-input" value={f.coupon} onChange={(e) => set({ coupon: e.target.value })} placeholder="Free syrup with any stack" minLength={3} maxLength={platform.COUPON_OFFER_MAX} />
      </label>
      <label className="ac-field">
        <span>Minimum order in dollars (the owner decides)</span>
        <input className="ac-input" type="number" min={1} max={500} step={0.01} value={f.minimum} required={Boolean(f.coupon.trim())} disabled={!f.coupon.trim()} onChange={(e) => set({ minimum: e.target.value })} placeholder="18" />
      </label>
      <label className="ac-field">
        <span>Starts</span>
        <input className="ac-input" type="datetime-local" value={f.starts} onChange={(e) => set({ starts: e.target.value })} required />
      </label>
      <label className="ac-field">
        <span>Ends</span>
        <input className="ac-input" type="datetime-local" value={f.ends} onChange={(e) => set({ ends: e.target.value })} required />
      </label>
      {sponsor && f.text.trim().length >= 3 ? (
        <div className="ad-span">
          <p className="ac-hint">{f.slot === 'feed' ? 'The words on the card (the card is drawn around them):' : 'What players will see:'}</p>
          <SlotLineView
            line={{ kind: 'sponsor', id: 'preview', sponsor: sponsor.name, text: f.text.trim(), href: '#', ...(platform.isCreativePath(f.image) ? { image: f.image } : {}), ...(f.coupon.trim().length >= 3 ? { coupon: platform.dealText(f.coupon.trim(), platform.isDealMinimum(cents(f.minimum)) ? cents(f.minimum) : null) } : {}) }}
          />
        </div>
      ) : null}
      {error ? (
        <div className="ad-span">
          <Notice tone="bad">{error}</Notice>
        </div>
      ) : null}
      <div className="ad-span">
        <button type="submit" className="ac-btn" disabled={busy || sponsors.length === 0}>
          Save as draft
        </button>
        <p className="ac-hint">A draft shows nowhere. Another admin has to approve it, and then it goes live in its window.</p>
      </div>
    </form>
  );
}

/** Bill a shop for one placement: Stripe makes the invoice and emails it. The email is asked for once per shop. */
function Bill({ p, onSent }: { readonly p: platform.StaffPlacement; readonly onSent: () => void }): ReactElement {
  const [amount, setAmount] = useState('');
  const [email, setEmail] = useState('');
  const [said, setSaid] = useState<{ tone: 'good' | 'bad'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="ac-form ad-event-form"
      onSubmit={(e) => {
        e.preventDefault();
        setBusy(true);
        setSaid(null);
        void api<platform.InvoiceResponse>('POST', '/api/v1/staff/sponsor-invoices', { sponsorId: p.sponsor.id, placementIds: [p.id], amount, ...(email.trim() ? { email } : {}) }).then((res) => {
          setBusy(false);
          if (!res.ok || !res.data) return setSaid({ tone: 'bad', text: res.message });
          setSaid(res.data.invoice.status === 'creating' ? { tone: 'bad', text: 'Saved, but Stripe did not answer. Send it again from Invoices below.' } : { tone: 'good', text: 'Invoice sent.' });
          onSent();
        });
      }}
    >
      <label className="ac-field">
        <span>Amount in dollars</span>
        <input className="ac-input" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="249" maxLength={12} required />
      </label>
      <label className="ac-field">
        <span>Shop&apos;s billing email (first invoice only; kept by Stripe, not here)</span>
        <input className="ac-input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} maxLength={254} autoComplete="off" />
      </label>
      <div className="ad-span">
        <button type="submit" className="ac-btn ac-btn--small" disabled={busy}>
          Send invoice
        </button>
        <p className="ac-hint">Due in {platform.INVOICE_DUE_DAYS} days. The placement shows only after Stripe says it is paid.</p>
      </div>
      {said ? (
        <div className="ad-span">
          <Notice tone={said.tone}>{said.text}</Notice>
        </div>
      ) : null}
    </form>
  );
}

function Placement({ p, operator, busy, billing, approve, end, reload }: { readonly p: platform.StaffPlacement; readonly operator: boolean; readonly busy: boolean; readonly billing: platform.StaffSponsorsResponse['billing']; readonly approve: () => void; readonly end: () => void; readonly reload: () => void }): ReactElement {
  const owed = p.billing === 'invoice' && p.state !== 'ended' && (!p.invoice || p.invoice.status === 'void');
  // A placement for every campus is the operator's: an admin sees it but the API refuses their buttons.
  const open = p.state !== 'ended' && (operator || p.campus !== null);
  return (
    <li className="ac-card ad-report" data-state={p.state}>
      <p className="ad-report-head">
        <span className="ac-tag">{STATE_LABEL[p.state]}</span>
        <span className="ac-dim ac-small">{span(p)}</span>
      </p>
      <p>
        <strong>{p.sponsor.name}</strong> · {SLOT_LABEL[p.slot]}
        {p.event ? ` /events/${p.event}` : ''} · {p.campus ?? 'every campus'}
      </p>
      <blockquote className="ad-quote">{p.text}</blockquote>
      <p className="ac-dim ac-small">
        {p.link} · made by @{p.createdBy}
        {p.reviewedBy ? `, approved by @${p.reviewedBy}` : ''}
      </p>
      {p.coupon ? <p className="ac-small">Deal: {platform.dealText(p.coupon, p.couponMinCents)}</p> : null}
      <p className="ac-small">
        {p.slot === 'feed' ? `${count(p.weight)} ${p.weight === 1 ? 'share' : 'shares'} · ` : ''}
        {p.billing === 'free'
          ? 'Free spot'
          : p.billing === 'plan'
            ? 'On while the shop\'s plan is paid'
            : p.invoice
            ? `Invoice ${platform.invoiceMoney(p.invoice.amountCents)}: ${INVOICE_LABEL[p.invoice.status]}${p.invoice.paidAt ? ` ${DAY.format(new Date(p.invoice.paidAt))}` : ''}`
            : 'By invoice: not billed yet'}
      </p>
      <p className="ac-small">
        <b>{count(p.views)}</b> views · <b>{count(p.clicks)}</b> clicks
        {p.coupon ? (
          <>
            {' '}
            · <b>{count(p.claimed)}</b> deals taken · <b>{count(p.redeemed)}</b> activated
          </>
        ) : null}
      </p>
      {open ? (
        <div className="ac-actions">
          {p.state === 'draft' ? (
            p.mine ? (
              <span className="ac-dim ac-small">You made this one, so another admin approves it.</span>
            ) : (
              <button type="button" className="ac-btn ac-btn--small" disabled={busy} onClick={approve}>
                Approve
              </button>
            )
          ) : null}
          <button type="button" className="ac-btn ac-btn--small ac-btn--bad" disabled={busy} onClick={end}>
            {p.state === 'draft' ? 'Throw away' : 'End now'}
          </button>
        </div>
      ) : null}
      {open && owed ? billing.open ? <Bill p={p} onSent={reload} /> : <p className="ac-hint">Invoices are off: {billing.why}</p> : null}
    </li>
  );
}

/** Every invoice, newest first: what was sent, what Stripe says of it, and the two things staff can still do. */
function Invoices({ rows, busy, send, drop }: { readonly rows: readonly platform.StaffInvoice[]; readonly busy: boolean; readonly send: (i: platform.StaffInvoice) => void; readonly drop: (i: platform.StaffInvoice) => void }): ReactElement {
  if (rows.length === 0) return <p className="ac-hint">No invoice has been made. A shop is billed from its placement above.</p>;
  return (
    <ul className="ad-stack">
      {rows.map((i) => (
        <li key={i.id} className="ac-card ad-report" data-state={i.status}>
          <p className="ad-report-head">
            <span className="ac-tag">{INVOICE_LABEL[i.status]}</span>
            <span className="ac-dim ac-small">{DAY.format(new Date(i.paidAt ?? i.sentAt ?? i.createdAt))}</span>
          </p>
          <p>
            <strong>{i.sponsor.name}</strong> · {platform.invoiceMoney(i.amountCents)} · due in {count(i.dueDays)} days
          </p>
          <p className="ac-dim ac-small">
            {i.memo} · {count(i.placements.length)} {i.placements.length === 1 ? 'placement' : 'placements'} · made by @{i.createdBy}
          </p>
          {i.url ? (
            <p className="ac-small">
              <a href={i.url} rel="noopener noreferrer" target="_blank">
                Open it at Stripe
              </a>
            </p>
          ) : null}
          {i.status === 'creating' || i.status === 'open' || i.status === 'uncollectible' ? (
            <div className="ac-actions">
              {i.status === 'creating' ? (
                <button type="button" className="ac-btn ac-btn--small" disabled={busy} onClick={() => send(i)}>
                  Send again
                </button>
              ) : null}
              <button type="button" className="ac-btn ac-btn--small ac-btn--bad" disabled={busy} onClick={() => drop(i)}>
                {i.status === 'creating' ? 'Discard' : 'Void'}
              </button>
            </div>
          ) : null}
        </li>
      ))}
    </ul>
  );
}

const PLAN_LABEL: Readonly<Record<platform.PlanStatus, string>> = { pending: 'Not paid yet', active: 'Running', past_due: 'Card failed', ended: 'Ended' };

/** What a plan is doing now, in one line. */
export function planSays(p: platform.StaffPlan): string {
  const price = p.amountCents && p.currency ? platform.planPriceText({ amountCents: p.amountCents, currency: p.currency }) : null;
  const parts = [p.interval === 'month' ? 'Monthly' : 'Yearly'];
  if (price) parts.push(`${price} a ${p.interval}`);
  parts.push(p.live ? `deal on${p.liveUntil ? ` until ${DAY.format(new Date(p.liveUntil))}` : ''}` : 'deal off');
  if (p.pausedUntil) parts.push(`paused until ${DAY.format(new Date(p.pausedUntil))}`);
  if (p.cancelAtPeriodEnd && p.status !== 'ended') parts.push('set to end');
  return parts.join(' · ');
}

/** The two addresses a shop needs, shown once: neither can be read back later. */
function PlanLinks({ made }: { readonly made: platform.PlanLinkResponse }): ReactElement {
  const [copied, setCopied] = useState('');
  const copy = (label: string, url: string): void => void navigator.clipboard.writeText(url).then(() => setCopied(label), () => setCopied(''));
  return (
    <div className="ac-card ad-report" data-state="live">
      <p>
        <strong>Send these to {made.plan.sponsor.name} now.</strong> They are shown once.
      </p>
      {made.payUrl ? (
        <button type="button" className="ac-btn ac-btn--small" onClick={() => copy('pay', made.payUrl ?? '')}>
          {copied === 'pay' ? 'Copied' : 'Copy the payment link'}
        </button>
      ) : made.plan.status === 'pending' ? (
        <p className="ac-small">The shop pays from its own link below.</p>
      ) : null}
      <button type="button" className="ac-btn ac-btn--small" onClick={() => copy('manage', made.manageUrl)}>
        {copied === 'manage' ? 'Copied' : 'Copy the shop\'s own link'}
      </button>
      <p className="ac-dim ac-small">The shop&apos;s own link is where it pays, cancels and changes its card. Anyone with it can do those things.</p>
    </div>
  );
}

function Plans({ data, onChange, end, pause }: { readonly data: platform.StaffSponsorsResponse; readonly onChange: () => void; readonly end: (p: platform.StaffPlan) => void; readonly pause: (p: platform.StaffPlan, months: number) => void }): ReactElement {
  const { plans, planSales: sales, sponsors, operator } = data;
  const [f, setF] = useState({ sponsorId: '', interval: (sales.prices.month ? 'month' : 'year') as platform.PlanInterval, email: '' });
  const [made, setMade] = useState<platform.PlanLinkResponse | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const send = (path: string, body: Record<string, unknown>): void => {
    setBusy(true);
    setError('');
    void api<platform.PlanLinkResponse>('POST', path, body).then((res) => {
      setBusy(false);
      if (!res.ok || !res.data) return setError(res.message);
      setMade(res.data);
      setF((had) => ({ ...had, sponsorId: '', email: '' }));
      onChange();
    });
  };
  const priceOf = (i: platform.PlanInterval): string => platform.planPriceText(sales.prices[i]) ?? '';
  return (
    <div className="ad-stack">
      {made ? <PlanLinks made={made} /> : null}
      {plans.length === 0 ? <p className="ac-hint">No shop has a plan yet.</p> : null}
      <ul className="ad-stack">
        {plans.map((p) => (
          <li key={p.id} className="ac-card ad-report" data-state={p.live ? 'live' : p.status === 'pending' ? 'draft' : p.status}>
            <p className="ad-report-head">
              <span className="ac-tag">{PLAN_LABEL[p.status]}</span>
              <span className="ac-dim ac-small">opened by @{p.createdBy}</span>
            </p>
            <p>
              <strong>{p.sponsor.name}</strong>
            </p>
            <p className="ac-small">{planSays(p)}</p>
            <div className="ac-actions">
              <button type="button" className="ac-btn ac-btn--small" disabled={busy} onClick={() => send(`/api/v1/staff/sponsor-plans/${seg(p.id)}/link`, {})}>
                New link for the shop
              </button>
              {p.pausedUntil && p.status !== 'ended' ? (
                <button type="button" className="ac-btn ac-btn--small" disabled={busy} onClick={() => pause(p, 0)}>
                  Start charging again
                </button>
              ) : p.interval === 'month' && p.status === 'active' && !p.cancelAtPeriodEnd ? (
                <label className="ac-small">
                  Shop asked to pause:{' '}
                  <select className="ac-input" value="" disabled={busy} aria-label={`Pause ${p.sponsor.name}`} onChange={(e) => pause(p, Number(e.target.value))}>
                    <option value="">months</option>
                    {Array.from({ length: platform.PLAN_PAUSE_MONTHS_MAX }, (_, i) => i + 1).map((n) => (
                      <option key={n} value={n}>
                        {n}
                      </option>
                    ))}
                  </select>
                </label>
              ) : null}
              {operator && (p.status === 'active' || p.status === 'past_due') ? (
                <button type="button" className="ac-btn ac-btn--small ac-btn--bad" disabled={busy} onClick={() => end(p)}>
                  End now
                </button>
              ) : null}
            </div>
          </li>
        ))}
      </ul>
      {!sales.open ? (
        <p className="ac-hint">Plans are not on sale: {sales.why}</p>
      ) : (
        <form
          className="ac-form ad-event-form"
          onSubmit={(e) => {
            e.preventDefault();
            send('/api/v1/staff/sponsor-plans', { sponsorId: f.sponsorId, interval: f.interval, ...(f.email.trim() ? { email: f.email.trim() } : {}) });
          }}
        >
          <label className="ac-field">
            <span>Shop</span>
            <select className="ac-input" value={f.sponsorId} required onChange={(e) => setF({ ...f, sponsorId: e.target.value })}>
              <option value="">Pick a shop</option>
              {sponsors.map((sp) => (
                <option key={sp.id} value={sp.id}>
                  {sp.name}
                </option>
              ))}
            </select>
          </label>
          <label className="ac-field">
            <span>Pays</span>
            <select className="ac-input" value={f.interval} onChange={(e) => setF({ ...f, interval: e.target.value as platform.PlanInterval })}>
              {sales.prices.month ? <option value="month">Monthly, {priceOf('month')} a month</option> : null}
              {sales.prices.year ? <option value="year">Yearly, {priceOf('year')} a year</option> : null}
            </select>
          </label>
          <label className="ac-field">
            <span>Shop&apos;s email for receipts (first time only; kept by Stripe, not here)</span>
            <input className="ac-input" type="email" inputMode="email" autoComplete="off" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />
          </label>
          {error ? <Notice tone="bad">{error}</Notice> : null}
          <button type="submit" className="ac-btn" disabled={busy || !f.sponsorId}>
            Open a plan
          </button>
          <p className="ac-hint">Nothing is charged here. The shop pays on Stripe&apos;s page, and its deal turns on when Stripe says the payment went through.</p>
        </form>
      )}
    </div>
  );
}

/** What each shop is told of a settled month, ready to send, and what was left out of it. */
export function Proofs({ proofs }: { readonly proofs: readonly platform.StaffProof[] }): ReactElement {
  if (proofs.length === 0) return <p className="ac-hint">Nothing yet. A month is written {platform.PROOF_SETTLE_DAYS} days after it ends.</p>;
  return (
    <ul className="ad-proofs">
      {proofs.map((p) => (
        <li key={`${p.month}.${p.sponsor.id}.${p.campus ?? ''}`} className="ac-card ad-report">
          <p>{p.says}</p>
          <p className="ac-hint">
            {p.visits > 0 ? `${count(p.tapped)} of ${count(p.visits)} visits were taps at the counter. ` : ''}
            {p.setAside.length > 0 ? `Left out: ${p.setAside.map((s) => `${platform.SET_ASIDE_SAYS[s.why].toLowerCase()} ${count(s.n)}`).join(', ')}.` : 'Nothing left out.'}
          </p>
        </li>
      ))}
    </ul>
  );
}

function ProofRoom(): ReactElement {
  const read = useApi<platform.StaffProofResponse>('/api/v1/staff/sponsor-proof');
  return (
    <Gate loading={read.data === undefined} error={read.error}>
      <Proofs proofs={read.data?.proofs ?? []} />
    </Gate>
  );
}

const usd = (cents: number): string => platform.invoiceMoney(cents);
/** Dollars or a percent as typed, in hundredths. Null for anything that is not one, an empty box included. */
const hundredths = (typed: string): number | null => (/^\d{1,6}(\.\d{1,2})?$/.test(typed.trim()) ? Math.round(Number(typed) * 100) : null);
const typed = (n: number): string => (n % 100 === 0 ? String(n / 100) : (n / 100).toFixed(2));

/** What a plan has to cost at so many shops, and where today's price stands. */
export function Floors({ floor }: { readonly floor: platform.ShopFloorResponse }): ReactElement {
  if (!floor.costs) return <p className="ac-hint">Not known until every cost below is given.</p>;
  return (
    <>
      {floor.prices.map((p) => (
        <Notice key={p.interval} tone={p.covers === null || p.under ? 'bad' : 'good'}>
          {usd(p.cents)} a {p.interval}{' '}
          {p.covers === null ? 'never covers the costs: Stripe keeps all of it.' : `covers the costs once ${count(p.covers)} ${p.covers === 1 ? 'shop pays' : 'shops pay'} it.`}
          {p.under ? ' With the shops paying now, it is under the floor.' : ''}
        </Notice>
      ))}
      <Table
        head={['Shops paying', 'Least a month', 'Least a year']}
        rows={floor.floors.map((r) => ({ key: String(r.shops), cells: [<th key="s" scope="row">{count(r.shops)}{r.now ? ' (now)' : ''}</th>, <td key="m" className="ad-num">{usd(r.month)}</td>, <td key="y" className="ad-num">{usd(r.year)}</td>] }))}
      />
    </>
  );
}

/** The costs, as dollars and percents. Every box is asked for: a blank one is not a zero. */
function Costs({ had, onSaved }: { readonly had: platform.ShopCosts | null; readonly onSaved: () => void }): ReactElement {
  const [f, setF] = useState<Readonly<Record<string, string>>>(() =>
    had ? { ...Object.fromEntries(platform.COST_LINES.map(({ key }) => [key, typed(had.monthly[key])])), feePercent: typed(had.feeBps), feeCents: String(had.feeCents), margin: typed(had.marginBps) } : {},
  );
  const [said, setSaid] = useState<{ tone: 'good' | 'bad'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const box = (key: string, label: string): ReactElement => (
    <label key={key} className="ac-field">
      <span>{label}</span>
      <input className="ac-input" inputMode="decimal" autoComplete="off" value={f[key] ?? ''} maxLength={9} required onChange={(e) => setF({ ...f, [key]: e.target.value })} />
    </label>
  );
  return (
    <form
      className="ac-form ad-event-form"
      onSubmit={(e) => {
        e.preventDefault();
        setBusy(true);
        setSaid(null);
        const cents = (f['feeCents'] ?? '').trim();
        const sent = {
          monthly: Object.fromEntries(platform.COST_LINES.map(({ key }) => [key, hundredths(f[key] ?? '')])),
          feeBps: hundredths(f['feePercent'] ?? ''), feeCents: /^\d+$/.test(cents) ? Number(cents) : null, marginBps: hundredths(f['margin'] ?? ''),
        };
        void api('PUT', '/api/v1/staff/shop-floor', sent).then((res) => {
          setBusy(false);
          setSaid(res.ok ? { tone: 'good', text: 'Saved.' } : { tone: 'bad', text: res.message });
          if (res.ok) onSaved();
        });
      }}
    >
      {platform.COST_LINES.map(({ key, label }) => box(key, `${label}, dollars a month`))}
      {box('feePercent', "Stripe's part of a payment, percent")}
      {box('feeCents', "Stripe's part of a payment, cents on top")}
      {box('margin', 'Keep over cost, percent')}
      {said ? (
        <div className="ad-span">
          <Notice tone={said.tone}>{said.text}</Notice>
        </div>
      ) : null}
      <div className="ad-span">
        <button type="submit" className="ac-btn" disabled={busy}>
          Save the costs
        </button>
        <p className="ac-hint">From real bills. Only the operator sees this. It changes no price.</p>
      </div>
    </form>
  );
}

function FloorRoom(): ReactElement {
  const read = useApi<platform.ShopFloorResponse>('/api/v1/staff/shop-floor');
  return (
    <Gate loading={read.data === undefined} error={read.error}>
      {read.data ? (
        <>
          <Floors floor={read.data} />
          <Costs had={read.data.costs} onSaved={read.reload} />
        </>
      ) : null}
    </Gate>
  );
}

/** Per sponsor per month, summed from the day counters. The CSV is the same rows. */
function Report(): ReactElement {
  const report = useApi<platform.SponsorReportResponse>('/api/v1/staff/sponsor-report?months=12');
  const rows = report.data?.rows ?? [];
  return (
    <Gate loading={report.data === undefined} error={report.error}>
      <p className="ac-hint">
        Each count is on the calendar day at the campus it was counted at (signed-out views: UTC). A drop visit is one account claiming a drop at the shop; a repeat is one that had claimed another of its drops before. Activated is not a sale. Register sales are orders with the shop&apos;s Afterclass discount, read from its register or, marked (shop), told to us. Months with nothing counted are left out.{' '}
        <a href="/api/v1/staff/sponsor-report?months=12&format=csv" download>
          Download CSV
        </a>
      </p>
      {rows.length === 0 ? (
        <p className="ac-hint">Nothing counted for a sponsor in the last 12 months.</p>
      ) : (
        <Table
          head={['Month', 'Sponsor', 'Shown', 'Tapped', 'Deals taken', 'Activated', 'Register sales', 'Register dollars', 'Drop visits', 'Repeat visits']}
          rows={rows.map((r) => ({
            key: `${r.month}.${r.sponsor.id}`,
            cells: [
              <td key="m">{r.month}</td>,
              <th key="s" scope="row" className="ad-wrap">
                {r.sponsor.name}
              </th>,
              <td key="v" className="ad-num">
                {count(r.views)}
              </td>,
              <td key="c" className="ad-num">
                {count(r.clicks)}
              </td>,
              <td key="k" className="ad-num">
                {count(r.claimed)}
              </td>,
              <td key="r" className="ad-num">
                {count(r.redeemed)}
              </td>,
              <td key="o" className="ad-num">
                {r.sales ? count(r.sales.orders) : '–'}
              </td>,
              <td key="$" className="ad-num">
                {r.sales ? `${platform.salesDollars(r.sales.cents)}${r.sales.source === 'shop' ? ' (shop)' : ''}` : '–'}
              </td>,
              <td key="d" className="ad-num">
                {count(r.visits)}
              </td>,
              <td key="p" className="ad-num">
                {count(r.repeats)}
              </td>,
            ],
          }))}
        />
      )}
    </Gate>
  );
}

function SponsorsDesk(): ReactElement {
  const list = useApi<platform.StaffSponsorsResponse>('/api/v1/staff/sponsors');
  const { busy, said, act } = useAct(list.reload);
  const { ask, dialog } = useAsk();
  const [told, setTold] = useState(0);
  const data = list.data;
  const placements = data?.placements ?? [];
  return (
    <>
      <Gate loading={data === undefined} error={list.error}>
        {data ? (
          <>
            <Section title="Placements">
              {placements.length === 0 ? (
                <Empty icon="star" title="No placements yet">
                  Until one is live, every slot shows a line from Afterclass.
                </Empty>
              ) : (
                <ul className="ad-stack">
                  {placements.map((p) => (
                    <Placement
                      key={p.id}
                      p={p}
                      operator={data.operator}
                      busy={busy !== null}
                      billing={data.billing}
                      reload={list.reload}
                      approve={() =>
                        ask({
                          title: `Approve ${p.sponsor.name}?`,
                          body: `It goes live ${new Date(p.startsAt) <= new Date() ? 'now' : 'when its window opens'}, labelled "Sponsored", until ${new Date(p.endsAt).toLocaleString('en-US')}.`,
                          action: 'Approve',
                          run: () => act(p.id, 'POST', `/api/v1/staff/sponsor-placements/${seg(p.id)}/approve`, {}, 'Approved.'),
                        })
                      }
                      end={() =>
                        ask({
                          title: p.state === 'draft' ? 'Throw this draft away?' : `End ${p.sponsor.name}'s placement now?`,
                          body: 'It comes off every page at once and cannot be brought back. Its counts are kept.',
                          action: p.state === 'draft' ? 'Throw away' : 'End it',
                          tone: 'bad',
                          reason: 'Why (kept on the staff record)',
                          run: (why) => act(p.id, 'POST', `/api/v1/staff/sponsor-placements/${seg(p.id)}/end`, { reason: why }, 'Ended.'),
                        })
                      }
                    />
                  ))}
                </ul>
              )}
            </Section>
            <Section title="How each shop looks">
              <ShopLooks sponsors={data.sponsors} onSaved={list.reload} />
            </Section>
            <Section title="Shop plans">
              <Plans
                data={data}
                onChange={list.reload}
                pause={(p, months) =>
                  ask({
                    title: months ? `Pause ${p.sponsor.name} for ${months} month${months === 1 ? '' : 's'}?` : `Start charging ${p.sponsor.name} again?`,
                    body: months ? 'Only for a shop that asked. Stripe stops charging, the deal goes off when the paid month ends, and charging starts again by itself after the pause.' : 'Stripe charges the shop again, and its code is back on once that payment goes through.',
                    action: months ? 'Pause it' : 'Start again',
                    tone: 'bad',
                    reason: 'Why (kept on the staff record)',
                    run: (why) => act(p.id, 'POST', `/api/v1/staff/sponsor-plans/${seg(p.id)}/${months ? 'pause' : 'resume'}`, months ? { months, reason: why } : { reason: why }, months ? 'Paused.' : 'Started again.'),
                  })
                }
                end={(p) =>
                  ask({
                    title: `End ${p.sponsor.name}'s plan now?`,
                    body: 'Its deal goes off at once and Stripe stops charging. This cannot be undone, and any refund is made in Stripe. A shop that only wants to stop renewing cancels from its own link.',
                    action: 'End it now',
                    tone: 'bad',
                    reason: 'Why (kept on the staff record)',
                    run: (why) => act(p.id, 'POST', `/api/v1/staff/sponsor-plans/${seg(p.id)}/end`, { reason: why }, 'Ended.'),
                  })
                }
              />
            </Section>
            <Section title="Extra feed shares">
              <SlotRoom sponsors={data.sponsors} />
            </Section>
            {data.operator ? (
              <Section title="The least a plan can cost">
                <FloorRoom />
              </Section>
            ) : null}
            <Section title="Invoices">
              <Invoices
                rows={data.invoices}
                busy={busy !== null}
                send={(i) => void act(i.id, 'POST', `/api/v1/staff/sponsor-invoices/${seg(i.id)}/send`, {}, 'Invoice sent.')}
                drop={(i) =>
                  ask({
                    title: i.status === 'creating' ? 'Discard this invoice?' : `Void ${i.sponsor.name}'s invoice?`,
                    body: i.status === 'creating' ? 'It was never sent. Its placement can be billed again.' : 'The shop can no longer pay it, and this cannot be undone. Its placement stays hidden until a new invoice is paid.',
                    action: i.status === 'creating' ? 'Discard' : 'Void it',
                    tone: 'bad',
                    reason: 'Why (kept on the staff record)',
                    run: (why) => act(i.id, 'POST', `/api/v1/staff/sponsor-invoices/${seg(i.id)}/void`, { reason: why }, i.status === 'creating' ? 'Discarded.' : 'Voided.'),
                  })
                }
              />
            </Section>
            <Section title="What shops are told">
              <ProofRoom />
            </Section>
            <Section title="Monthly report">
              <Report key={told} />
              <RegisterTotal sponsors={data.sponsors} onSaved={() => setTold((n) => n + 1)} />
            </Section>
            <Section title="New placement">
              {data.sponsors.length === 0 ? <p className="ac-hint">Add a sponsor first.</p> : null}
              <NewPlacement sponsors={data.sponsors} operator={data.operator} onMade={list.reload} />
            </Section>
            <Section title="New sponsor">
              <NewSponsor onMade={list.reload} />
            </Section>
            <Section title="House lines">
              <p className="ac-hint">Shown wherever no sponsor is live, one a day in turn. Counted the same way, so you can compare.</p>
              <Table
                head={['Line', 'Views', 'Clicks']}
                rows={data.house.map((h) => ({ key: h.id, cells: [<th key="t" scope="row" className="ad-wrap">{h.text}</th>, <td key="v" className="ad-num" data-look="live">{count(h.views)}</td>, <td key="c" className="ad-num">{count(h.clicks)}</td>] }))}
              />
            </Section>
          </>
        ) : null}
      </Gate>
      <Toast said={said} />
      {dialog}
    </>
  );
}

export function DeskSponsorsRoom(): ReactElement {
  return (
    <DeskRoom title="Sponsors" lede="Presented-by lines, always labelled. One admin writes, another approves." icon="star" adminOnly>
      <SponsorsDesk />
    </DeskRoom>
  );
}
