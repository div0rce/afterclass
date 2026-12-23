'use client';

// apps/web — the staff Drops room (docs/DROPS.md §4): make a launch code, print its sticker, watch its
// real claim count, end it. The sticker is the thing staff came for, so each drop is shown as its sticker.
// Making and ending are an admin's; a moderator can read and print.
import './admin.css';
import './desk-drops.css';
import { useState, type ReactElement } from 'react';
import { drops } from '@quad/core';
import { api, useApi } from './api';
import { DeskRoom, useAsk } from './desk';
import { stamp } from './drop';
import { ItemArt } from './pixels';
import { usePlayer } from './player';
import { Qr } from './qr';
import { Toast, seg, useAct } from './social';
import { Empty, Gate, Notice, Section } from './ui';

const two = (n: number): string => String(n).padStart(2, '0');
/** A moment as a datetime-local field shows it: this device's own time. */
const toField = (d: Date): string => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}T${two(d.getHours())}:${two(d.getMinutes())}`;
const toIso = (field: string): string => (field && !Number.isNaN(Date.parse(field)) ? new Date(field).toISOString() : '');
const WHEN = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

const STATE_LABEL: Readonly<Record<drops.DropState, string>> = { upcoming: 'Opens later', live: 'Live now', ended: 'Ended' };

/** How many stickers go on one printed page: two across, two down on Letter paper, each about 3 inches wide. */
export const STICKERS_PER_SHEET = 4;

/** The window of a drop in this device's time, as one line. */
export function windowLine(startsAt: string, endsAt: string): string {
  return WHEN.formatRange(new Date(startsAt), new Date(endsAt));
}

/** One sticker: the code a phone scans, what it gives, and the same code in letters for a camera that will not read it. */
function Sticker({ drop, origin }: { readonly drop: drops.StaffDropRow; readonly origin: string }): ReactElement {
  return (
    <div className="dd-sticker">
      <p className="dd-sticker-stamp">
        <span>Afterclass</span>
        {stamp(drop.startsAt)}
      </p>
      <div className="dd-sticker-code">
        <Qr text={drops.stickerUrl(origin, drop.code)} label={`QR code for ${drop.name}`} />
      </div>
      <p className="dd-sticker-name">{drop.name}</p>
      <p className="dd-sticker-how">Scan it. It&apos;s yours.</p>
      <p className="dd-sticker-letters">
        afterclass.lol/d · <span>{drops.printedCode(drop.code)}</span>
      </p>
    </div>
  );
}

function NewDrop({ items, shops, onMade }: { readonly items: readonly drops.DropItem[]; readonly shops: drops.StaffDropsResponse['shops']; readonly onMade: () => void }): ReactElement {
  const [name, setName] = useState('');
  const [place, setPlace] = useState('');
  const [itemId, setItemId] = useState('');
  const [shopId, setShopId] = useState('');
  const [startsAt, setStartsAt] = useState(() => toField(new Date()));
  const [endsAt, setEndsAt] = useState(() => toField(new Date(Date.now() + 7 * 86_400_000)));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const picked = items.find((i) => i.id === itemId);
  return (
    <form
      className="ac-form ad-event-form"
      onSubmit={(e) => {
        e.preventDefault();
        setBusy(true);
        setError('');
        const body: drops.NewDropCommand = { name, place, itemId, startsAt: toIso(startsAt), endsAt: toIso(endsAt), ...(shopId ? { sponsorId: shopId } : {}) };
        void api('POST', '/api/v1/staff/drops', body).then((res) => {
          setBusy(false);
          if (!res.ok) return setError(res.message);
          setName('');
          setPlace('');
          onMade();
        });
      }}
    >
      <label className="ac-field">
        <span>Name on the sticker</span>
        <input className="ac-input" value={name} onChange={(e) => setName(e.target.value)} maxLength={drops.NAME_MAX} placeholder="Launch week: Easton Ave" required />
      </label>
      <label className="ac-field">
        <span>Where it is</span>
        <input className="ac-input" value={place} onChange={(e) => setPlace(e.target.value)} maxLength={drops.PLACE_MAX} placeholder="The counter at a shop on Easton Ave" required />
      </label>
      <label className="ac-field">
        <span>Item it gives (earned only, never sold)</span>
        <select className="ac-input" value={itemId} onChange={(e) => setItemId(e.target.value)} required>
          <option value="">Pick one</option>
          {items.map((i) => (
            <option key={i.id} value={i.id}>
              {i.name} · {i.rarity}
            </option>
          ))}
        </select>
      </label>
      {picked ? (
        <div className="dd-picked" aria-hidden="true">
          <ItemArt art={picked.art} />
        </div>
      ) : null}
      {shops.length > 0 ? (
        <label className="ac-field">
          <span>Shop it sits in (its visits go on the shop&apos;s report)</span>
          <select className="ac-input" value={shopId} onChange={(e) => setShopId(e.target.value)}>
            <option value="">No shop</option>
            {shops.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      <label className="ac-field">
        <span>Opens</span>
        <input className="ac-input" type="datetime-local" value={startsAt} onChange={(e) => setStartsAt(e.target.value)} required />
      </label>
      <label className="ac-field">
        <span>Closes ({drops.MAX_DAYS} days at most)</span>
        <input className="ac-input" type="datetime-local" value={endsAt} onChange={(e) => setEndsAt(e.target.value)} required />
      </label>
      {error ? (
        <div className="ad-span">
          <Notice tone="bad">{error}</Notice>
        </div>
      ) : null}
      <div className="ad-span">
        <button type="submit" className="ac-btn" disabled={busy}>
          Make the code
        </button>
      </div>
    </form>
  );
}

function DropsDesk(): ReactElement {
  const { player } = usePlayer();
  const admin = player?.role === 'admin';
  const list = useApi<drops.StaffDropsResponse>('/api/v1/staff/drops');
  const { busy, said, act } = useAct(list.reload);
  const { ask, dialog } = useAsk();
  const [printing, setPrinting] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const data = list.data;
  // A sticker carries the address of the site it was printed from: the page staff are on.
  const origin = typeof window === 'undefined' ? '' : window.location.origin;
  const sheet = data?.drops.find((d) => d.id === printing);

  const print = (id: string): void => {
    setPrinting(id);
    // The sheet has to be on the page before the print dialog reads it.
    requestAnimationFrame(() => requestAnimationFrame(() => window.print()));
  };

  const copy = async (d: drops.StaffDropRow): Promise<void> => {
    await navigator.clipboard.writeText(drops.stickerUrl(origin, d.code));
    setCopied(d.id);
  };

  return (
    <>
      <Gate loading={data === undefined} error={list.error}>
        {data ? (
          <>
            <Section title="Codes">
              {data.drops.length === 0 ? (
                <Empty icon="flag" title="No codes yet">
                  {admin ? 'Make the first one below. It gets a sticker you can print.' : 'An admin makes the first one.'}
                </Empty>
              ) : (
                <ul className="dd-list">
                  {data.drops.map((d) => (
                    <li key={d.id} className="dd-drop" data-state={d.state}>
                      <Sticker drop={d} origin={origin} />
                      <div className="dd-facts">
                        <span className="ad-state" data-state={d.state === 'upcoming' ? 'draft' : d.state}>
                          {STATE_LABEL[d.state]}
                        </span>
                        <p className="dd-count">
                          <strong>{d.claimed.toLocaleString('en-US')}</strong> claimed
                        </p>
                        <p className="dd-where">
                          {d.item.name} · {d.place}
                          {d.shop ? ` · ${d.shop.name}` : ''}
                        </p>
                        <p className="dd-when">{windowLine(d.startsAt, d.endsAt)}</p>
                        <div className="ac-actions">
                          <button type="button" className="ac-btn ac-btn--small" onClick={() => print(d.id)}>
                            Print {STICKERS_PER_SHEET} stickers
                          </button>
                          <button type="button" className="ac-btn ac-btn--small ac-btn--quiet" onClick={() => void copy(d)}>
                            {copied === d.id ? 'Copied' : 'Copy link'}
                          </button>
                          {admin && d.state !== 'ended' ? (
                            <button
                              type="button"
                              className="ac-btn ac-btn--small ac-btn--quiet"
                              disabled={busy !== null}
                              onClick={() =>
                                ask({
                                  title: `End "${d.name}" now?`,
                                  body: 'Its stickers stop working at once and it cannot be opened again. Everyone who claimed keeps the item.',
                                  action: 'End it',
                                  tone: 'bad',
                                  run: () => act(d.id, 'POST', `/api/v1/staff/drops/${seg(d.id)}/end`, {}, 'Ended.'),
                                })
                              }
                            >
                              End
                            </button>
                          ) : null}
                        </div>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </Section>
            {admin ? (
              <Section title="New code">
                {data.items.length === 0 ? <p className="ac-hint">There is no earned-only collectible to give yet. Add one to the catalog first.</p> : <NewDrop items={data.items} shops={data.shops} onMade={list.reload} />}
              </Section>
            ) : null}
            {sheet ? (
              <div className="dd-sheet" aria-hidden="true">
                {Array.from({ length: STICKERS_PER_SHEET }, (_, i) => (
                  <Sticker key={i} drop={sheet} origin={origin} />
                ))}
              </div>
            ) : null}
          </>
        ) : null}
      </Gate>
      <Toast said={said} />
      {dialog}
    </>
  );
}

export function DeskDropsRoom(): ReactElement {
  return (
    <DeskRoom title="Drops" lede="Codes on stickers. One claim per account, counted for real." icon="flag">
      <DropsDesk />
    </DeskRoom>
  );
}
