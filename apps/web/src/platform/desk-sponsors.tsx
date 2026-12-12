'use client';

// apps/web — the staff Sponsors room (docs/SPONSORS.md): make a sponsor, write a placement, and have a
// second admin approve it before it can go live. Counts are the true aggregate views, clicks and coupon
// codes claimed and redeemed. Staff redeem a code here, and read or download the monthly report.
// Every refusal (a banned category, the maker approving their own, a code used twice) comes from the API.
import './admin.css';
import { useState, type ReactElement } from 'react';
import { platform } from '@quad/core';
import { api, useApi } from './api';
import { DeskRoom, useAsk } from './desk';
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
  scheduled: 'Approved, starts later',
  live: 'Live now',
  ended: 'Ended',
};

const SLOT_LABEL: Readonly<Record<platform.SponsorSlot, string>> = { game: 'Weekly game card', event: 'An event' };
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

function NewPlacement({ sponsors, operator, onMade }: { readonly sponsors: readonly platform.StaffSponsor[]; readonly operator: boolean; readonly onMade: () => void }): ReactElement {
  const [now] = useState(() => new Date());
  const [f, setF] = useState({ sponsorId: '', slot: 'game' as platform.SponsorSlot, event: '', campus: '', text: '', link: 'https://', image: '', coupon: '', starts: toField(now), ends: toField(new Date(now.getTime() + 7 * 86_400_000)) });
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
          ...(f.coupon.trim() ? { coupon: f.coupon } : {}),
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
        <select className="ac-input" value={f.slot} onChange={(e) => set({ slot: e.target.value as platform.SponsorSlot })}>
          {platform.SPONSOR_SLOTS.map((s) => (
            <option key={s} value={s}>
              {SLOT_LABEL[s]}
            </option>
          ))}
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
        <span>Coupon offer (optional): each signed-in player can claim one code for it</span>
        <input className="ac-input" value={f.coupon} onChange={(e) => set({ coupon: e.target.value })} placeholder="Free syrup with any stack" minLength={3} maxLength={platform.COUPON_OFFER_MAX} />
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
          <p className="ac-hint">What players will see:</p>
          <SlotLineView
            line={{ kind: 'sponsor', id: 'preview', sponsor: sponsor.name, text: f.text.trim(), href: '#', ...(platform.isCreativePath(f.image) ? { image: f.image } : {}), ...(f.coupon.trim().length >= 3 ? { coupon: f.coupon.trim() } : {}) }}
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

function Placement({ p, operator, busy, approve, end }: { readonly p: platform.StaffPlacement; readonly operator: boolean; readonly busy: boolean; readonly approve: () => void; readonly end: () => void }): ReactElement {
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
      {p.coupon ? <p className="ac-small">Coupon offer: {p.coupon}</p> : null}
      <p className="ac-small">
        <b>{count(p.views)}</b> views · <b>{count(p.clicks)}</b> clicks
        {p.coupon ? (
          <>
            {' '}
            · <b>{count(p.claimed)}</b> codes claimed · <b>{count(p.redeemed)}</b> redeemed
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
    </li>
  );
}

/** Mark a code used. One Idempotency-Key per code typed, so a double tap or a retry redeems it once. */
function Redeem(): ReactElement {
  const [code, setCode] = useState('');
  const [key, setKey] = useState(() => crypto.randomUUID());
  const [said, setSaid] = useState<{ tone: 'good' | 'bad'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="ac-form ad-event-form"
      onSubmit={(e) => {
        e.preventDefault();
        setBusy(true);
        void api<platform.RedeemResponse>('POST', '/api/v1/staff/coupons/redeem', { code }, { 'Idempotency-Key': key }).then((res) => {
          setBusy(false);
          if (!res.ok || !res.data) return setSaid({ tone: 'bad', text: res.message });
          setSaid({ tone: 'good', text: `${res.data.code} redeemed: ${res.data.sponsor}, ${res.data.offer}.` });
          setCode('');
          setKey(crypto.randomUUID());
        });
      }}
    >
      <label className="ac-field">
        <span>Code the player shows</span>
        <input
          className="ac-input"
          value={code}
          onChange={(e) => {
            setCode(e.target.value);
            setKey(crypto.randomUUID());
          }}
          placeholder="ABCDE-23456"
          autoCapitalize="characters"
          autoComplete="off"
          spellCheck={false}
          maxLength={20}
          required
        />
      </label>
      <div className="ad-span">
        <button type="submit" className="ac-btn" disabled={busy}>
          Mark redeemed
        </button>
        <p className="ac-hint">A code works once. Codes claimed by players at your campus only.</p>
      </div>
      {said ? (
        <div className="ad-span">
          <Notice tone={said.tone}>{said.text}</Notice>
        </div>
      ) : null}
    </form>
  );
}

/** Per sponsor per month, summed from the day counters. The CSV is the same rows. */
function Report(): ReactElement {
  const report = useApi<platform.SponsorReportResponse>('/api/v1/staff/sponsor-report?months=12');
  const rows = report.data?.rows ?? [];
  return (
    <Gate loading={report.data === undefined} error={report.error}>
      <p className="ac-hint">
        Each count is on the calendar day at the campus it was counted at (signed-out views: UTC). Months with nothing counted are left out.{' '}
        <a href="/api/v1/staff/sponsor-report?months=12&format=csv" download>
          Download CSV
        </a>
      </p>
      {rows.length === 0 ? (
        <p className="ac-hint">Nothing counted for a sponsor in the last 12 months.</p>
      ) : (
        <Table
          head={['Month', 'Sponsor', 'Views', 'Clicks', 'Codes claimed', 'Redeemed']}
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
            <Section title="Redeem a coupon code">
              <Redeem />
            </Section>
            <Section title="Monthly report">
              <Report />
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
                rows={data.house.map((h) => ({ key: h.id, cells: [<th key="t" scope="row" className="ad-wrap">{h.text}</th>, <td key="v" className="ad-num">{count(h.views)}</td>, <td key="c" className="ad-num">{count(h.clicks)}</td>] }))}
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
