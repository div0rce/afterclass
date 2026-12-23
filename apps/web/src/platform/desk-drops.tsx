'use client';

// apps/web — the staff Drops room (docs/DROPS.md §4): make a launch code, print its sticker, watch its
// real claim count, end it. The sticker is the thing staff came for, so each drop is shown as its sticker.
// Making and ending are an admin's; a moderator can read and print.
//
// A tag drop (§8) shows the link to write to its tag in place of a sticker, and a rotating drop shows
// the screen a staff phone holds up. Seasons (§9) and The Hunt (§11) are made here too.
import './admin.css';
import './desk-drops.css';
import { useEffect, useRef, useState, type ReactElement } from 'react';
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

const KIND_LABEL: Readonly<Record<drops.DropKind, string>> = { code: 'Printed code', tag: 'NFC tag', rotating: 'Rotating code' };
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

/** A tag drop on the desk: the link that goes on its tag, and how many taps the tag has signed. */
function TagCard({ drop }: { readonly drop: drops.StaffDropRow }): ReactElement {
  const [copied, setCopied] = useState(false);
  return (
    <div className="dd-sticker dd-tag">
      <p className="dd-sticker-stamp">
        <span>NFC tag</span>
        {stamp(drop.startsAt)}
      </p>
      <p className="dd-tag-taps">
        <strong>{(drop.taps ?? 0).toLocaleString('en-US')}</strong> taps signed
      </p>
      <p className="dd-sticker-name">{drop.name}</p>
      <button
        type="button"
        className="ac-btn ac-btn--small ac-btn--paper"
        onClick={() => {
          void navigator.clipboard.writeText(drop.tagTemplate ?? '').then(() => setCopied(true));
        }}
      >
        {copied ? 'Copied' : 'Copy the tag link'}
      </button>
      <p className="dd-sticker-letters">Its two keys come from the server: docs/DROPS.md §8.</p>
    </div>
  );
}

/** The seconds left on a rotating code that turns at `turnsAt` on this phone's clock, at `now`. Never below zero. */
export const secondsLeft = (turnsAt: number, now: number): number => Math.max(0, Math.ceil((turnsAt - now) / 1000));

/**
 * When a code turns, on this phone's own clock: the time it arrived plus what the server said is left.
 * The server's clock time is never compared with the phone's, so a phone that is minutes off still
 * turns on time. An answer with no usable time left is asked again in a second, not at once.
 */
export const turnsAt = (leftMs: unknown, arrived: number): number => arrived + (typeof leftMs === 'number' && Number.isFinite(leftMs) ? Math.min(Math.max(leftMs, 1000), drops.ROTATE_SECONDS * 1000) : 1000);

/** The screen a staff phone holds up at an event: the code now, and a new one when it turns. */
function Rotating({ drop, origin, onClose }: { readonly drop: drops.StaffDropRow; readonly origin: string; readonly onClose: () => void }): ReactElement {
  const [code, setCode] = useState<{ readonly code: string; readonly turnsAt: number } | null>(null);
  const [error, setError] = useState('');
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    let active = true;
    // When the code on screen turns, and whether the next one is already on its way.
    let nextAt = 0;
    let asking = false;
    const tick = (): void => {
      setNow(Date.now());
      if (asking || Date.now() < nextAt) return;
      asking = true;
      void api<drops.RotatingCode>('GET', `/api/v1/staff/drops/${seg(drop.id)}/rotating`).then((res) => {
        asking = false;
        if (!active) return;
        setError(res.ok ? '' : res.message);
        // A refusal is asked again in a few seconds, not on every tick.
        nextAt = res.ok && res.data ? turnsAt(res.data.leftMs, Date.now()) : Date.now() + 5000;
        setCode(res.ok && res.data ? { code: res.data.code, turnsAt: nextAt } : null);
      });
    };
    tick();
    const timer = window.setInterval(tick, 500);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [drop.id]);
  const left = code ? secondsLeft(code.turnsAt, now) : 0;
  // A real modal dialog: focus stays on this screen, the desk under it cannot be reached, Escape closes it.
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!ref.current?.open) ref.current?.showModal();
  }, []);
  return (
    <dialog ref={ref} className="dd-rotating" aria-label={`The code for ${drop.name}`} onClose={onClose}>
      <p className="dd-rotating-name">{drop.name}</p>
      <div className="dd-rotating-code">{code ? <Qr text={drops.rotatingUrl(origin, drop.code, code.code)} label={`The code for ${drop.name}, for the next ${left} seconds`} /> : null}</div>
      {error ? <Notice tone="bad">{error}</Notice> : <p className="dd-rotating-left">{code ? `New code in ${left}s` : 'Loading…'}</p>}
      <button type="button" className="ac-btn ac-btn--paper" onClick={() => ref.current?.close()} autoFocus>
        Done
      </button>
    </dialog>
  );
}

function NewSeason({ items, onMade }: { readonly items: readonly drops.DropItem[]; readonly onMade: () => void }): ReactElement {
  const [name, setName] = useState('');
  const [bonusItemId, setBonusItemId] = useState('');
  const [hunt, setHunt] = useState(false);
  const [startsAt, setStartsAt] = useState(() => toField(new Date()));
  const [endsAt, setEndsAt] = useState(() => toField(new Date(Date.now() + 28 * 86_400_000)));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="ac-form ad-event-form"
      onSubmit={(e) => {
        e.preventDefault();
        setBusy(true);
        setError('');
        const body: drops.NewSeasonCommand = { name, bonusItemId, hunt, startsAt: toIso(startsAt), endsAt: toIso(endsAt) };
        void api('POST', '/api/v1/staff/drop-seasons', body).then((res) => {
          setBusy(false);
          if (!res.ok) return setError(res.message);
          setName('');
          onMade();
        });
      }}
    >
      <label className="ac-field">
        <span>Name of the set</span>
        <input className="ac-input" value={name} onChange={(e) => setName(e.target.value)} maxLength={drops.SEASON_NAME_MAX} placeholder="Spring 2027 Easton set" required />
      </label>
      <label className="ac-field">
        <span>Item for finding them all (earned only)</span>
        <select className="ac-input" value={bonusItemId} onChange={(e) => setBonusItemId(e.target.value)} required>
          <option value="">Pick one</option>
          {items.map((i) => (
            <option key={i.id} value={i.id}>
              {i.name} · {i.rarity}
            </option>
          ))}
        </select>
      </label>
      <label className="ac-field">
        <span>Opens</span>
        <input className="ac-input" type="datetime-local" value={startsAt} onChange={(e) => setStartsAt(e.target.value)} required />
      </label>
      <label className="ac-field">
        <span>Closes ({drops.SEASON_MAX_DAYS} days at most)</span>
        <input className="ac-input" type="datetime-local" value={endsAt} onChange={(e) => setEndsAt(e.target.value)} required />
      </label>
      <label className="dd-check ad-span">
        <input type="checkbox" checked={hunt} onChange={(e) => setHunt(e.target.checked)} />
        <span>This is The Hunt: the week&apos;s game, Monday to Friday on the campus clock</span>
      </label>
      {error ? (
        <div className="ad-span">
          <Notice tone="bad">{error}</Notice>
        </div>
      ) : null}
      <div className="ad-span">
        <button type="submit" className="ac-btn" disabled={busy}>
          Make the season
        </button>
      </div>
    </form>
  );
}

function NewDrop({ items, shops, seasons, signed, onMade }: { readonly items: readonly drops.DropItem[]; readonly shops: drops.StaffDropsResponse['shops']; readonly seasons: readonly drops.StaffSeasonRow[]; readonly signed: boolean; readonly onMade: () => void }): ReactElement {
  const [kind, setKind] = useState<drops.DropKind>('code');
  const [seasonId, setSeasonId] = useState('');
  const [rareItemId, setRareItemId] = useState('');
  const [rareOneIn, setRareOneIn] = useState('20');
  const [hint, setHint] = useState('');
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
        const body: drops.NewDropCommand = {
          name, place, itemId, startsAt: toIso(startsAt), endsAt: toIso(endsAt), kind,
          ...(shopId ? { sponsorId: shopId } : {}),
          ...(seasonId ? { seasonId } : {}),
          ...(hint.trim() ? { hint } : {}),
          ...(rareItemId ? { rareItemId, rareOneIn: Number(rareOneIn) } : {}),
        };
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
        <span>Hint for the feed (what to look for, never where)</span>
        <input className="ac-input" value={hint} onChange={(e) => setHint(e.target.value)} maxLength={drops.HINT_MAX} placeholder="It's behind something that steams." />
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
        <span>How it is claimed</span>
        <select className="ac-input" value={kind} onChange={(e) => setKind(e.target.value as drops.DropKind)}>
          {drops.DROP_KINDS.map((k) => (
            <option key={k} value={k} disabled={k !== 'code' && !signed}>
              {KIND_LABEL[k]}
            </option>
          ))}
        </select>
      </label>
      <label className="ac-field">
        <span>Season it belongs to</span>
        <select className="ac-input" value={seasonId} onChange={(e) => setSeasonId(e.target.value)}>
          <option value="">None</option>
          {seasons
            .filter((s) => s.state !== 'ended')
            .map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
        </select>
      </label>
      <label className="ac-field">
        <span>Rare colour a claim may roll</span>
        <select className="ac-input" value={rareItemId} onChange={(e) => setRareItemId(e.target.value)}>
          <option value="">None</option>
          {items
            .filter((i) => i.id !== itemId)
            .map((i) => (
              <option key={i.id} value={i.id}>
                {i.name} · {i.rarity}
              </option>
            ))}
        </select>
      </label>
      {rareItemId ? (
        <label className="ac-field">
          <span>Its odds: 1 in (shown to players)</span>
          <input className="ac-input" type="number" min={drops.RARE_MIN} max={drops.RARE_MAX} step={1} value={rareOneIn} onChange={(e) => setRareOneIn(e.target.value)} required />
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
  const [showing, setShowing] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const data = list.data;
  // A sticker carries the address of the site it was printed from: the page staff are on.
  const origin = typeof window === 'undefined' ? '' : window.location.origin;
  const sheet = data?.drops.find((d) => d.id === printing);
  const shown = data?.drops.find((d) => d.id === showing);
  const seasonName = (id: string | null): string => data?.seasons.find((s) => s.id === id)?.name ?? '';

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
                      {d.kind === 'tag' ? <TagCard drop={d} /> : d.kind === 'rotating' ? <div className="dd-sticker dd-tag"><p className="dd-sticker-stamp"><span>Rotating code</span>{stamp(d.startsAt)}</p><p className="dd-sticker-name">{d.name}</p><p className="dd-sticker-how">Shown on a staff phone.</p></div> : <Sticker drop={d} origin={origin} />}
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
                        {d.seasonId ? <p className="dd-when">In {seasonName(d.seasonId)}</p> : null}
                        {d.hint ? <p className="dd-when">Hint: {d.hint}</p> : null}
                        {d.rare ? (
                          <p className="dd-when">
                            {d.rare.name}: 1 in {d.rare.oneIn.toLocaleString('en-US')}, rolled {d.rare.found.toLocaleString('en-US')}
                          </p>
                        ) : null}
                        <div className="ac-actions">
                          {d.kind === 'code' ? (
                            <>
                              <button type="button" className="ac-btn ac-btn--small" onClick={() => print(d.id)}>
                                Print {STICKERS_PER_SHEET} stickers
                              </button>
                              <button type="button" className="ac-btn ac-btn--small ac-btn--quiet" onClick={() => void copy(d)}>
                                {copied === d.id ? 'Copied' : 'Copy link'}
                              </button>
                            </>
                          ) : null}
                          {d.kind === 'rotating' && d.state === 'live' ? (
                            <button type="button" className="ac-btn ac-btn--small" onClick={() => setShowing(d.id)}>
                              Show the code
                            </button>
                          ) : null}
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
                {data.items.length === 0 ? <p className="ac-hint">There is no earned-only collectible to give yet. Add one to the catalog first.</p> : <NewDrop items={data.items} shops={data.shops} seasons={data.seasons} signed={data.signed} onMade={list.reload} />}
              </Section>
            ) : null}
            <Section title="Seasons">
              {data.seasons.length === 0 ? (
                <Empty icon="flag" title="No seasons yet">
                  A season is a set of spots open together, with an item for finding them all.
                </Empty>
              ) : (
                <ul className="dd-seasons">
                  {data.seasons.map((s) => (
                    <li key={s.id} data-state={s.state}>
                      <span className="ad-state" data-state={s.state === 'upcoming' ? 'draft' : s.state}>
                        {STATE_LABEL[s.state]}
                      </span>
                      <p className="dd-season-name">
                        {s.name}
                        {s.hunt ? ' · The Hunt' : ''}
                      </p>
                      <p className="dd-when">{windowLine(s.startsAt, s.endsAt)}</p>
                      <p className="dd-where">
                        {s.spots.toLocaleString('en-US')} {s.spots === 1 ? 'spot' : 'spots'} · {s.fullSets.toLocaleString('en-US')} full {s.fullSets === 1 ? 'set' : 'sets'} · gives {s.bonus.name}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
              {admin && data.items.length > 0 ? <NewSeason items={data.items} onMade={list.reload} /> : null}
            </Section>
            {shown ? <Rotating drop={shown} origin={origin} onClose={() => setShowing(null)} /> : null}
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
    <DeskRoom title="Drops" lede="Codes, tags and seasons. One claim per account, counted for real." icon="flag">
      <DropsDesk />
    </DeskRoom>
  );
}
