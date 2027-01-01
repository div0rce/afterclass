'use client';

// apps/web — a household's page (docs/HOUSEHOLD.md §7): the room the roommates share, their chores this
// week, the shopping list and who paid what. The room is the page's art; everything under it is a tap
// away and opens where it is. The page never says who is behind: a chore that slipped is only the dust in
// the room. Every change is the server's to make: it answers with the page as it then stands.
import './room.css';
import './household.css';
import { useEffect, useId, useRef, useState, type ChangeEvent, type FormEvent, type ReactElement, type ReactNode } from 'react';
import Link from 'next/link';
import { household as rules, type platform } from '@quad/core';
import { api, remember, useApi } from './api';
import { ChoreArt, JAR_INK, JarArt, RoomState } from './household-art';
import { shrink } from './household-photo';
import { feel } from './native';
import { Avatar, Sprite } from './pixels';
import { usePlayer } from './player';
import { RoomPicture } from './room-scene';
import { Toast, type Said } from './social';
import { Empty, Gate, Notice, PlayerChip, roomStyle, Section, Tickets } from './ui';

type Card = platform.PlayerCard;
const PATH = '/api/v1/household';
/** How often an open page looks for what a roommate did. */
const LOOK_MS = 30_000;
/** How many costs show before the rest are asked for. */
const COSTS = 5;

// ---- Words and numbers ---------------------------------------------------------------------------------

const dateOf = (day: string): Date => new Date(`${day}T12:00:00Z`);
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
const LONG_DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const;
export const dayName = (day: string, today: string): string => (day === today ? 'Today' : WEEKDAYS[dateOf(day).getUTCDay()]!);

export const dollars = (cents: number): string => {
  const whole = cents % 100 === 0;
  return (cents / 100).toLocaleString('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: whole ? 0 : 2 });
};

/** What somebody typed as an amount, in cents: "12", "$12.50", "1,200". Null when it is not one. */
export function centsOf(typed: string): number | null {
  const clean = typed.replace(/[\s$,]/g, '');
  if (!/^(\d+\.?\d{0,2}|\.\d{1,2})$/.test(clean)) return null;
  const cents = Math.round(Number(clean) * 100);
  return rules.isCents(cents) ? cents : null;
}

/** The one line under the room: what the week is worth, or what it already earned. */
export function weekLine({ list, buff }: Pick<rules.HouseholdView, 'list' | 'buff'>): string {
  if (buff.until) return `Everyone earns ${buff.percent}% more tickets from playing until ${new Date(buff.until).toLocaleDateString('en-US', { weekday: 'long' })}.`;
  if (list.total === 0) return `${rules.COMMON.length} chores, shared out fairly. Change any of them after.`;
  if (list.canBeWhole) return `Finish all ${list.total} and everyone earns ${buff.percent}% more tickets for ${buff.days} days.`;
  return list.next ? `A new week starts ${LONG_DAYS[dateOf(list.next).getUTCDay()]!}.` : '';
}

const named = (who: string, me: string): string => (who === me ? 'You' : `@${who}`);

// ---- Small pieces --------------------------------------------------------------------------------------

/** What every part of the page is handed: the page as it stands and the one way to change it. */
interface Home {
  readonly home: rules.HouseholdView;
  readonly busy: string | null;
  readonly act: Act;
}
/** Ask for a change. The answer is the page after it; `said` is what to say when it worked. */
type Act = (key: string, method: 'POST' | 'PUT' | 'DELETE', path: string, body?: unknown, said?: string | ((page: rules.DoneResponse) => string)) => Promise<boolean>;

/** Roommates to choose from, by face. */
function Faces({ label, people, me, on, one = false, onChange }: { readonly label: string; readonly people: readonly Card[]; readonly me: string; readonly on: readonly string[]; /** Only one of them. */ readonly one?: boolean; readonly onChange: (on: string[]) => void }): ReactElement {
  return (
    <div className="hh-faces" role="group" aria-label={label}>
      <span className="hh-label">{label}</span>
      <span className="hh-face-row">
        {people.map((p) => {
          const is = on.includes(p.handle);
          return (
            <button key={p.handle} type="button" className="hh-face" aria-pressed={is} onClick={() => onChange(one ? [p.handle] : is ? on.filter((h) => h !== p.handle) : [...on, p.handle])}>
              <Avatar card={p} size={40} />
              <span>{p.handle === me ? 'You' : p.handle}</span>
            </button>
          );
        })}
      </span>
    </div>
  );
}

function Who({ home, handle, size = 32 }: { readonly home: rules.HouseholdView; readonly handle: string; readonly size?: number }): ReactElement | null {
  const card = [...home.people, ...home.moved].find((p) => p.handle === handle);
  return card ? <Avatar card={card} size={size} /> : null;
}

/** One line to type in and the key that sends it: a roommate's username, something to buy. */
function OneLine({ label, placeholder, button, max, at, busy, onSend }: { readonly label: string; readonly placeholder: string; readonly button: string; readonly max: number; readonly at?: boolean; readonly busy: boolean; readonly onSend: (text: string) => Promise<boolean> }): ReactElement {
  const [text, setText] = useState('');
  const id = useId();
  const send = async (e: FormEvent): Promise<void> => {
    e.preventDefault();
    const clean = text.trim();
    if (clean && !busy && (await onSend(clean))) setText('');
  };
  return (
    <form className="hh-line" onSubmit={(e) => void send(e)}>
      <label className="ac-sr" htmlFor={id}>
        {label}
      </label>
      <input id={id} className="ac-input" value={text} maxLength={max} placeholder={placeholder} autoComplete="off" enterKeyHint={at ? 'send' : 'done'} {...(at ? { autoCapitalize: 'none', spellCheck: false } : {})} onChange={(e) => setText(e.target.value)} />
      <button type="submit" className="ac-btn" disabled={busy || text.trim() === ''}>
        {button}
      </button>
    </form>
  );
}

// ---- The room on top -----------------------------------------------------------------------------------

const NIGHT: rules.SharedRoom['sky'] = { season: 'fall', light: 'night' };

/** The shared room, drawn, with what the week stands at under it. */
function Stage({ room, people, href, children }: { readonly room: rules.SharedRoom | null; readonly people: readonly Card[]; readonly href?: string; readonly children: ReactNode }): ReactElement {
  // A home whose room has not come yet waits for it, so nothing pops in; nobody's home yet is an empty one.
  const drawn = room ?? { layout: rules.LAYOUT, sky: NIGHT, floor: null, wallpaper: null, standing: [], items: [], people, dust: 0 as const, shine: false };
  const owner = people[0];
  return (
    <section className="hh-stage">
      <div className="hh-room">
        {owner && (room || !href) ? <RoomPicture room={{ ...drawn, owner }} people={drawn.people} extra={<RoomState dust={drawn.dust} shine={drawn.shine} />} sides={8} /> : null}
        {href ? (
          <Link className="hh-decorate" href={href}>
            <Sprite name="chest" size={16} />
            Decorate
          </Link>
        ) : null}
      </div>
      <div className="hh-front">{children}</div>
    </section>
  );
}

function Week({ home, busy, act }: Home): ReactElement {
  const { done, total } = home.list;
  return (
    <>
      {total > 0 ? (
        <div className="hh-week">
          <p className="hh-count">
            <b>{done}</b> of {total} done
          </p>
          <span className="hh-pips" aria-hidden="true">
            {Array.from({ length: total }, (_, i) => (
              <i key={i} {...(i < done ? { 'data-on': '' } : {})} />
            ))}
          </span>
        </div>
      ) : null}
      <p className="hh-say">{weekLine(home)}</p>
      {home.list.chores.length === 0 && total === 0 ? (
        <button type="button" className="ac-btn hh-main" disabled={busy !== null} onClick={() => void act('list', 'POST', '/list')}>
          Make our list
        </button>
      ) : null}
    </>
  );
}

// ---- Chores --------------------------------------------------------------------------------------------

/** The photo of a chore: who it is for, what the checker said, and a thumb from whoever likes it. */
function Photo({ photo, name, busy, act }: { readonly photo: rules.PhotoView; readonly name: string } & Pick<Home, 'busy' | 'act'>): ReactElement {
  const at = `/photos/${encodeURIComponent(photo.id)}`;
  return (
    <figure className="hh-photo">
      {/* eslint-disable-next-line @next/next/no-img-element -- read with the player's cookie, kept by nobody: not one for the image optimizer */}
      <img src={`${PATH}${at}`} alt={`Photo of ${name.toLowerCase()}`} />
      <figcaption>
        {photo.says ? <p className="hh-says">{photo.says}</p> : null}
        {photo.mine ? (
          <>
            {photo.thumbs > 0 ? <span className="hh-thumbs">{photo.thumbs === 1 ? '1 thumbs up' : `${photo.thumbs} thumbs up`}</span> : null}
            <button type="button" className="ac-btn ac-btn--quiet" disabled={busy !== null} onClick={() => void act('photo', 'DELETE', at)}>
              Delete photo
            </button>
          </>
        ) : (
          <button type="button" className="ac-btn ac-btn--quiet" aria-pressed={photo.liked} disabled={busy !== null} onClick={() => (feel('pick'), void act('thumb', photo.liked ? 'DELETE' : 'PUT', `${at}/thumb`))}>
            <Sprite name="heart" size={16} className={photo.liked ? 'hh-liked' : ''} />
            {photo.thumbs > 0 ? `Nice, ${photo.thumbs}` : 'Nice'}
          </button>
        )}
      </figcaption>
    </figure>
  );
}

/** Take or pick a photo and put it on a chore. Only ever a wish: nothing else waits for it. */
function Camera({ turn, busy, act, tell }: { readonly turn: rules.TurnView; readonly tell: (said: Said) => void } & Pick<Home, 'busy' | 'act'>): ReactElement {
  const [making, setMaking] = useState(false);
  const picked = async (e: ChangeEvent<HTMLInputElement>): Promise<void> => {
    const file = e.target.files?.[0];
    e.target.value = ''; // the same photo can be picked again
    if (!file) return;
    setMaking(true);
    const jpeg = await shrink(file);
    if (jpeg) await act('photo', 'PUT', `/turns/${encodeURIComponent(turn.id)}/photo`, { jpeg }, 'Your roommates can see it for 7 days.');
    else tell({ tone: 'bad', text: 'That photo did not work. Try another.' });
    setMaking(false);
  };
  return (
    <label className="ac-btn ac-btn--quiet hh-camera" aria-disabled={busy !== null || making}>
      <Sprite name="camera" size={16} />
      {making ? 'Adding' : 'Photo'}
      <input className="ac-sr" type="file" accept="image/*" disabled={busy !== null || making} onChange={(e) => void picked(e)} />
    </label>
  );
}

/** One chore on its day. A tap opens it where it is. */
function Turn({ turn, open, onOpen, home, busy, act, tell }: Home & { readonly turn: rules.TurnView; readonly open: boolean; readonly onOpen: (open: boolean) => void; readonly tell: (said: Said) => void }): ReactElement {
  const [helpers, setHelpers] = useState<readonly string[]>([home.me]);
  const [trading, setTrading] = useState(false);
  const panel = useId();
  const at = `/turns/${encodeURIComponent(turn.id)}`;
  const mine = turn.who === home.me;
  const lit = turn.done ?? (turn.who ? [turn.who] : []);
  // Mine to offer for it: turns still open, not this one.
  const offers = mine || turn.done ? [] : home.list.turns.filter((t) => t.who === home.me && !t.done && !t.swap);
  const finish = async (): Promise<void> => {
    const ok = await act('done', 'POST', `${at}/done`, { helpers }, (page) => {
      if (page.whole) return 'The whole week is done. The room shines.';
      if (page.tickets > 0) return `+${page.tickets} tickets`;
      return helpers.includes(home.me) ? `Done. ${home.pays.perDay} chores a day pay tickets.` : 'Done.';
    });
    if (ok) {
      feel('win');
      onOpen(false);
    }
  };
  const sub = turn.done ? (turn.done.length > 0 ? turn.done.map((h) => named(h, home.me)).join(', ') : 'Done') : `${dayName(turn.day, home.today)} · ${turn.who ? named(turn.who, home.me) : 'Anyone'}`;
  return (
    <li className="hh-turn" {...(turn.done ? { 'data-done': '' } : {})} {...(mine && !turn.done ? { 'data-mine': '' } : {})}>
      <button type="button" className="hh-row" aria-expanded={open} aria-controls={panel} onClick={() => onOpen(!open)}>
        <span className="hh-art">
          <ChoreArt common={turn.common} />
        </span>
        <span className="hh-what">
          <span className="hh-name">{turn.name}</span>
          <span className="hh-sub">{sub}</span>
        </span>
        {turn.photo ? <Sprite name="camera" size={16} className="hh-has" /> : null}
        <span className="hh-who">
          {lit.slice(0, 3).map((h) => (
            <Who key={h} home={home} handle={h} />
          ))}
        </span>
        {turn.done ? <Sprite name="check" size={16} className="hh-tick" /> : null}
      </button>
      {open ? (
        <div className="hh-panel" id={panel}>
          {turn.photo ? <Photo photo={turn.photo} name={turn.name} busy={busy} act={act} /> : null}
          {turn.done ? null : <Faces label="Who did it?" people={home.people} me={home.me} on={helpers} onChange={setHelpers} />}
          <div className="hh-keys">
            {turn.done ? null : (
              <button type="button" className="ac-btn" disabled={busy !== null || helpers.length === 0} onClick={() => void finish()}>
                Done
                <Tickets amount={home.pays.tickets} sign />
              </button>
            )}
            {turn.photo ? null : <Camera turn={turn} busy={busy} act={act} tell={tell} />}
            {offers.length > 0 && !turn.swap ? (
              <button type="button" className="ac-btn ac-btn--quiet" aria-expanded={trading} onClick={() => setTrading(!trading)}>
                Swap
              </button>
            ) : null}
          </div>
          {trading && offers.length > 0 ? (
            <div className="hh-chips" role="group" aria-label={`Which of yours for ${turn.name}?`}>
              <span className="hh-label">You do {turn.name.toLowerCase()}. They do:</span>
              {offers.map((t) => (
                <button key={t.id} type="button" className="hh-chip" disabled={busy !== null} onClick={() => void act('swap', 'POST', `${at}/swap`, { for: t.id }, `Asked ${turn.who ? named(turn.who, home.me) : 'them'}.`).then((ok) => ok && setTrading(false))}>
                  {t.name}, {t.day === home.today ? 'today' : dayName(t.day, home.today)}
                </button>
              ))}
            </div>
          ) : null}
          {turn.swap?.by === home.me ? (
            <div className="hh-keys">
              <span className="hh-sub">You asked to swap it for {turn.swap.forName.toLowerCase()}.</span>
              <button type="button" className="ac-btn ac-btn--quiet" disabled={busy !== null} onClick={() => void act('swap', 'DELETE', `${at}/swap`)}>
                Take it back
              </button>
            </div>
          ) : null}
        </div>
      ) : null}
    </li>
  );
}

/** A roommate asked to trade: yes or no, at the top where it is seen. */
function SwapAsk({ turn, home, busy, act }: Home & { readonly turn: rules.TurnView & { readonly swap: NonNullable<rules.TurnView['swap']> } }): ReactElement {
  const at = `/turns/${encodeURIComponent(turn.id)}/swap`;
  return (
    <li className="hh-ask">
      <Who home={home} handle={turn.swap.by} size={40} />
      <p>
        @{turn.swap.by} will do your {turn.name.toLowerCase()} if you do their {turn.swap.forName.toLowerCase()}.
      </p>
      <div className="hh-keys">
        <button type="button" className="ac-btn" disabled={busy !== null} onClick={() => void act('swap', 'PUT', at, {}, 'Swapped.')}>
          Swap
        </button>
        <button type="button" className="ac-btn ac-btn--quiet" disabled={busy !== null} onClick={() => void act('swap', 'DELETE', at)}>
          Keep mine
        </button>
      </div>
    </li>
  );
}

/** The list as it comes round each week: take one off, put one on. */
function EditList({ home, busy, act }: Home): ReactElement {
  const [weekday, setWeekday] = useState(rules.weekdayOf(home.today));
  const on = new Set(home.list.chores.map((c) => c.common));
  const left = rules.COMMON.filter((c) => !on.has(c.id));
  return (
    <div className="hh-edit">
      <ul className="hh-list">
        {home.list.chores.map((c) => (
          <li key={c.id} className="hh-row hh-row--flat">
            <span className="hh-art">
              <ChoreArt common={c.common} />
            </span>
            <span className="hh-what">
              <span className="hh-name">{c.name}</span>
              <span className="hh-sub">Every {LONG_DAYS[c.weekday]}</span>
            </span>
            <button type="button" className="hh-x" aria-label={`Take ${c.name} off the list`} disabled={busy !== null} onClick={() => void act('chore', 'DELETE', `/chores/${encodeURIComponent(c.id)}`)}>
              <Sprite name="cross" size={16} />
            </button>
          </li>
        ))}
      </ul>
      <div className="hh-add">
        <div className="hh-days" role="group" aria-label="Which day?">
          {WEEKDAYS.map((name, i) => (
            <button key={name} type="button" className="hh-day" aria-pressed={weekday === i} aria-label={LONG_DAYS[i]} onClick={() => setWeekday(i)}>
              {name}
            </button>
          ))}
        </div>
        {left.length > 0 ? (
          <div className="hh-chips">
            {left.map((c) => (
              <button key={c.id} type="button" className="hh-chip" disabled={busy !== null} onClick={() => void act('chore', 'POST', '/chores', { common: c.id, weekday })}>
                <Sprite name="plus" size={16} />
                {c.name}
              </button>
            ))}
          </div>
        ) : null}
        <OneLine label="Another chore" placeholder="Water the plants" button="Add" max={rules.NAME_MAX} busy={busy !== null} onSend={(name) => act('chore', 'POST', '/chores', { name, weekday })} />
      </div>
    </div>
  );
}

function Chores({ tell, ...at }: Home & { readonly tell: (said: Said) => void }): ReactElement | null {
  const { home } = at;
  const [open, setOpen] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  if (home.list.chores.length === 0 && home.list.total === 0) return null;
  const asks = home.list.turns.flatMap((t) => (t.swap && t.swap.by !== home.me ? [{ ...t, swap: t.swap }] : []));
  const turns = [...home.list.turns].sort((a, b) => Number(a.done !== null) - Number(b.done !== null));
  return (
    <Section
      title="Chores"
      action={
        <button type="button" className="ac-btn ac-btn--quiet" aria-expanded={editing} onClick={() => setEditing(!editing)}>
          {editing ? 'Done' : 'Edit'}
        </button>
      }
    >
      {editing ? (
        <EditList {...at} />
      ) : (
        <ul className="hh-list">
          {asks.map((t) => (
            <SwapAsk key={`ask ${t.id}`} turn={t} {...at} />
          ))}
          {turns.map((t) => (
            <Turn key={t.id} turn={t} open={open === t.id} onOpen={(is) => setOpen(is ? t.id : null)} tell={tell} {...at} />
          ))}
          {turns.length === 0 ? <li className="hh-none">Nothing left this week.</li> : null}
        </ul>
      )}
    </Section>
  );
}

// ---- Groceries -----------------------------------------------------------------------------------------

function Groceries({ home, busy, act }: Home): ReactElement {
  const { open, got, often } = home.groceries;
  const row = (g: { readonly id: string; readonly name: string }, is: boolean): ReactElement => (
    <li key={g.id} className="hh-item">
      <button type="button" className="hh-buy" role="checkbox" aria-checked={is} disabled={busy !== null} onClick={() => (feel('pick'), void act('grocery', 'PUT', `/groceries/${encodeURIComponent(g.id)}`, { got: !is }))}>
        <span className="hh-box">{is ? <Sprite name="check" size={16} /> : null}</span>
        <span className="hh-name">{g.name}</span>
      </button>
      {is ? null : (
        <button type="button" className="hh-x" aria-label={`Take ${g.name} off the list`} disabled={busy !== null} onClick={() => void act('grocery', 'DELETE', `/groceries/${encodeURIComponent(g.id)}`)}>
          <Sprite name="cross" size={16} />
        </button>
      )}
    </li>
  );
  return (
    <Section title="Groceries">
      <OneLine label="Something to buy" placeholder="Oat milk" button="Add" max={rules.NAME_MAX} busy={busy !== null} onSend={(name) => act('grocery', 'POST', '/groceries', { name })} />
      {often.length > 0 ? (
        <div className="hh-chips" role="group" aria-label="Bought often">
          {often.map((name) => (
            <button key={name} type="button" className="hh-chip" disabled={busy !== null} onClick={() => void act('grocery', 'POST', '/groceries', { name })}>
              <Sprite name="plus" size={16} />
              {name}
            </button>
          ))}
        </div>
      ) : null}
      {open.length + got.length > 0 ? (
        <ul className="hh-list">
          {open.map((g) => row(g, false))}
          {got.map((g) => row(g, true))}
        </ul>
      ) : null}
    </Section>
  );
}

// ---- Money ---------------------------------------------------------------------------------------------

const JAR_NAME: Readonly<Record<rules.Jar, string>> = { food: 'Food', bills: 'Bills', fun: 'Fun' };

/** What a jar says under it. */
export function jarLine({ budget, spent }: Pick<rules.JarView, 'budget' | 'spent'>): string {
  if (budget === 0) return spent > 0 ? `${dollars(spent)} spent` : 'Set a budget';
  return spent <= budget ? `${dollars(budget - spent)} left` : `${dollars(spent - budget)} over`;
}

function Budget({ jar, busy, act, onDone }: { readonly jar: rules.JarView; readonly onDone: () => void } & Pick<Home, 'busy' | 'act'>): ReactElement {
  const [text, setText] = useState(jar.budget > 0 ? String(jar.budget / 100) : '');
  const cents = text.trim() === '' || Number(text) === 0 ? 0 : centsOf(text);
  const id = useId();
  return (
    <form
      className="hh-line"
      onSubmit={(e) => {
        e.preventDefault();
        if (cents !== null) void act('jar', 'PUT', `/jars/${jar.jar}`, { cents }).then((ok) => ok && onDone());
      }}
    >
      <label htmlFor={id} className="hh-label">
        {JAR_NAME[jar.jar]}, dollars a month
      </label>
      <input id={id} className="ac-input" inputMode="decimal" autoComplete="off" enterKeyHint="done" maxLength={9} value={text} placeholder="0" onChange={(e) => setText(e.target.value)} />
      <button type="submit" className="ac-btn" disabled={busy !== null || cents === null}>
        Save
      </button>
    </form>
  );
}

function AddCost({ home, busy, act, onDone }: Home & { readonly onDone: () => void }): ReactElement {
  const everyone = home.people.map((p) => p.handle);
  const [what, setWhat] = useState('');
  const [amount, setAmount] = useState('');
  const [jar, setJar] = useState<rules.Jar>('food');
  const [paidBy, setPaidBy] = useState(home.me);
  const [people, setPeople] = useState<readonly string[]>(everyone);
  // Names this cost, so an answer lost on the way and a second press never write it twice.
  const [key] = useState(() => crypto.randomUUID());
  const cents = centsOf(amount);
  const ready = what.trim() !== '' && cents !== null && people.length > 0;
  return (
    <form
      className="ac-card hh-cost"
      onSubmit={(e) => {
        e.preventDefault();
        if (ready && busy === null) void act('cost', 'POST', '/costs', { what: what.trim(), jar, cents, paidBy, for: people, key }).then((ok) => ok && onDone());
      }}
    >
      <div className="hh-two">
        <label className="ac-field">
          <span>What was it?</span>
          <input className="ac-input" value={what} maxLength={rules.NAME_MAX} autoComplete="off" enterKeyHint="next" placeholder="Pizza" onChange={(e) => setWhat(e.target.value)} />
        </label>
        <label className="ac-field">
          <span>Dollars</span>
          <input className="ac-input" value={amount} inputMode="decimal" maxLength={10} autoComplete="off" enterKeyHint="done" placeholder="0.00" onChange={(e) => setAmount(e.target.value)} />
        </label>
      </div>
      <div className="hh-chips" role="group" aria-label="Which jar?">
        {rules.JARS.map((j) => (
          <button key={j} type="button" className="hh-chip" aria-pressed={jar === j} onClick={() => setJar(j)}>
            <i className="hh-dot" style={{ background: JAR_INK[j][0] }} />
            {JAR_NAME[j]}
          </button>
        ))}
      </div>
      <Faces label="Who paid?" people={home.people} me={home.me} on={[paidBy]} one onChange={([who]) => who && setPaidBy(who)} />
      <Faces label="Split between" people={home.people} me={home.me} on={people} onChange={setPeople} />
      <div className="hh-keys">
        <button type="submit" className="ac-btn" disabled={!ready || busy !== null}>
          Add it
        </button>
        {cents !== null && people.length > 1 ? <span className="hh-sub">{dollars(Math.round(cents / people.length))} each</span> : null}
      </div>
    </form>
  );
}

function Settle({ home, busy, act }: Home): ReactElement {
  // Names each payment until the server says it has it: an answer lost on the way and a second press write it once.
  const keys = useRef(new Map<string, string>());
  const pay = async (p: rules.Payment): Promise<void> => {
    const at = `${p.from} ${p.to} ${p.cents}`;
    const key = keys.current.get(at) ?? crypto.randomUUID();
    keys.current.set(at, key);
    if (await act('pay', 'POST', '/paybacks', { ...p, key }, 'Written down.')) keys.current.delete(at);
  };
  return (
    <ul className="hh-list">
      {home.money.settle.map((p) => {
        const mine = p.from === home.me || p.to === home.me;
        return (
          <li key={`${p.from} ${p.to}`} className="hh-owe" {...(mine ? { 'data-mine': '' } : {})}>
            <span className="hh-pair">
              <Who home={home} handle={p.from} />
              <Sprite name="redo" size={16} className="hh-to" />
              <Who home={home} handle={p.to} />
            </span>
            <span className="hh-what">
              <span className="hh-name">{dollars(p.cents)}</span>
              <span className="hh-sub">
                {named(p.from, home.me)} to {p.to === home.me ? 'you' : `@${p.to}`}
              </span>
            </span>
            {mine ? (
              <button type="button" className="ac-btn ac-btn--quiet" disabled={busy !== null} onClick={() => void pay(p)}>
                Paid
              </button>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

function Money({ home, busy, act }: Home): ReactElement {
  const at = { home, busy, act };
  const { costs, settle, jars } = home.money;
  const [jar, setJar] = useState<rules.Jar | null>(null);
  const [adding, setAdding] = useState(false);
  const [all, setAll] = useState(false);
  const shown = jars.find((j) => j.jar === jar);
  return (
    <Section
      title="Money"
      action={
        <button type="button" className="ac-btn ac-btn--quiet" aria-expanded={adding} onClick={() => setAdding(!adding)}>
          {adding ? 'Close' : 'Add a cost'}
        </button>
      }
    >
      {adding ? <AddCost {...at} onDone={() => setAdding(false)} /> : null}
      <div className="hh-jars">
        {jars.map((j) => (
          <button key={j.jar} type="button" className="hh-jar" aria-expanded={jar === j.jar} onClick={() => setJar(jar === j.jar ? null : j.jar)}>
            <span className="hh-jar-art">
              <JarArt jar={j.jar} level={rules.jarLevel(j.budget, j.spent)} />
            </span>
            <span className="hh-name">{JAR_NAME[j.jar]}</span>
            <span className="hh-sub">{jarLine(j)}</span>
          </button>
        ))}
      </div>
      {shown ? <Budget key={shown.jar} jar={shown} busy={busy} act={act} onDone={() => setJar(null)} /> : null}
      {settle.length > 0 ? <Settle {...at} /> : costs.length > 0 ? <p className="hh-none">All settled up.</p> : null}
      {costs.length > 0 ? (
        <ul className="hh-list">
          {costs.slice(0, all ? undefined : COSTS).map((c) => (
            <li key={c.id} className="hh-row hh-row--flat">
              <Who home={home} handle={c.paidBy} />
              <span className="hh-what">
                <span className="hh-name">{c.what}</span>
                <span className="hh-sub">
                  {c.jar ? `${named(c.paidBy, home.me)} paid, for ${c.for.length}` : `${named(c.paidBy, home.me)} to ${c.for.map((h) => (h === home.me ? 'you' : `@${h}`)).join(', ')}`}
                </span>
              </span>
              <span className="hh-sum">{dollars(c.cents)}</span>
              {c.mine ? (
                <button type="button" className="hh-x" aria-label={`Take off ${c.what}, ${dollars(c.cents)}`} disabled={busy !== null} onClick={() => void act('cost', 'DELETE', `/costs/${encodeURIComponent(c.id)}`)}>
                  <Sprite name="cross" size={16} />
                </button>
              ) : null}
            </li>
          ))}
          {!all && costs.length > COSTS ? (
            <li>
              <button type="button" className="ac-btn ac-btn--quiet ac-btn--wide" onClick={() => setAll(true)}>
                Show {costs.length - COSTS} more
              </button>
            </li>
          ) : null}
        </ul>
      ) : null}
    </Section>
  );
}

// ---- Roommates -----------------------------------------------------------------------------------------

const Ask = ({ busy, act }: Pick<Home, 'busy' | 'act'>): ReactElement => (
  <OneLine label="A roommate's username" placeholder="Their username" button="Ask" max={25} at busy={busy !== null} onSend={(handle) => act('ask', 'POST', '/invites', { handle }, `Asked @${handle.replace(/^@/, '')}.`)} />
);

function Asked({ home, busy, act }: Home): ReactElement | null {
  if (home.asked.length === 0) return null;
  return (
    <ul className="hh-list">
      {home.asked.map((p) => (
        <li key={p.handle} className="hh-row hh-row--flat">
          <PlayerChip card={p} sub="Asked" />
          <button type="button" className="hh-x" aria-label={`Take back asking @${p.handle}`} disabled={busy !== null} onClick={() => void act('ask', 'DELETE', `/invites/${encodeURIComponent(p.handle)}`)}>
            <Sprite name="cross" size={16} />
          </button>
        </li>
      ))}
    </ul>
  );
}

function MoveOut({ busy, act }: Pick<Home, 'busy' | 'act'>): ReactElement {
  const [sure, setSure] = useState(false);
  if (!sure) {
    return (
      <button type="button" className="ac-btn ac-btn--quiet hh-out" onClick={() => setSure(true)}>
        Move out
      </button>
    );
  }
  return (
    <div className="ac-card" role="alertdialog" aria-label="Move out?">
      <p>Your things come with you and your photos are deleted. What you owe each other stays on their list.</p>
      <div className="hh-keys">
        <button type="button" className="ac-btn ac-btn--bad" disabled={busy !== null} onClick={() => void act('leave', 'POST', '/leave')}>
          Move out
        </button>
        <button type="button" className="ac-btn ac-btn--quiet" onClick={() => setSure(false)}>
          Stay
        </button>
      </div>
    </div>
  );
}

function Roommates({ home, busy, act }: Home): ReactElement {
  return (
    <Section title="Roommates">
      <ul className="hh-list">
        {home.people.map((p) => (
          <li key={p.handle} className="hh-row hh-row--flat">
            <PlayerChip card={p} />
          </li>
        ))}
      </ul>
      <Asked home={home} busy={busy} act={act} />
      {home.people.length + home.asked.length < rules.MAX_PEOPLE ? <Ask busy={busy} act={act} /> : null}
      <MoveOut busy={busy} act={act} />
    </Section>
  );
}

/** Somebody asked this player in. */
function Invites({ invites, busy, act }: { readonly invites: rules.HouseholdResponse['invites'] } & Pick<Home, 'busy' | 'act'>): ReactElement | null {
  if (invites.length === 0) return null;
  return (
    <ul className="hh-list">
      {invites.map((i) => (
        <li key={i.id} className="hh-ask">
          <span className="hh-who">
            {i.people.slice(0, 4).map((p) => (
              <Avatar key={p.handle} card={p} size={40} />
            ))}
          </span>
          <p>@{i.by.handle} asked you to move in.</p>
          <div className="hh-keys">
            <button type="button" className="ac-btn" disabled={busy !== null} onClick={() => void act('join', 'POST', `/invitations/${encodeURIComponent(i.id)}`, {}, 'You moved in.')}>
              Move in
            </button>
            <button type="button" className="ac-btn ac-btn--quiet" disabled={busy !== null} onClick={() => void act('join', 'DELETE', `/invitations/${encodeURIComponent(i.id)}`)}>
              No thanks
            </button>
          </div>
        </li>
      ))}
    </ul>
  );
}

// ---- The page ------------------------------------------------------------------------------------------

/** The page from what is known, with no request of its own, so every state can be drawn in a test. */
export function HomeView({ page, room, self, busy, act, tell }: { readonly page: rules.HouseholdResponse; readonly room: rules.SharedRoom | null; readonly self: Card; readonly tell: (said: Said) => void } & Pick<Home, 'busy' | 'act'>): ReactElement {
  const { home, invites } = page;
  if (!home || home.people.length < rules.MIN_PEOPLE) {
    return (
      <>
        <Stage room={home ? room : null} people={home?.people ?? [self]} {...(home ? { href: '/home/room' } : {})}>
          <p className="hh-big">Who do you live with?</p>
          <p className="hh-say">One room, one chore list and one tab for the groceries.</p>
          <Ask busy={busy} act={act} />
          {home ? <Asked home={home} busy={busy} act={act} /> : null}
        </Stage>
        <Invites invites={invites} busy={busy} act={act} />
        {home ? (
          <>
            {home.money.settle.length > 0 ? <Settle home={home} busy={busy} act={act} /> : null}
            <MoveOut busy={busy} act={act} />
          </>
        ) : null}
      </>
    );
  }
  const at = { home, busy, act };
  return (
    <>
      <Stage room={room} people={home.people} href="/home/room">
        <Week {...at} />
      </Stage>
      <div className="hh-cols">
        <div className="hh-col">
          <Chores {...at} tell={tell} />
          <Groceries {...at} />
        </div>
        <div className="hh-col">
          <Money {...at} />
          <Roommates {...at} />
          <Invites invites={invites} busy={busy} act={act} />
        </div>
      </div>
    </>
  );
}

function Mine({ self }: { readonly self: Card }): ReactElement {
  const loaded = useApi<rules.HouseholdResponse>(PATH);
  const room = useApi<rules.SharedRoom>(loaded.data?.home ? `${PATH}/room` : null);
  // What the last change answered with, until the page is read again.
  const [fresh, setFresh] = useState<{ readonly of: unknown; readonly page: rules.HouseholdResponse } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [said, setSaid] = useState<Said | null>(null);
  const acting = useRef(false);
  const page = fresh && fresh.of === loaded.data ? fresh.page : loaded.data;
  const { reload } = loaded;
  const reloadRoom = room.reload;

  useEffect(() => {
    const timer = setInterval(() => {
      if (document.hidden || acting.current) return;
      reload();
      reloadRoom();
    }, LOOK_MS);
    return () => clearInterval(timer);
  }, [reload, reloadRoom]);
  useEffect(() => {
    if (!said) return undefined;
    const timer = setTimeout(() => setSaid(null), said.tone === 'bad' ? 7000 : 4500);
    return () => clearTimeout(timer);
  }, [said]);

  const act: Act = async (key, method, path, body, then) => {
    if (acting.current) return false;
    acting.current = true;
    setBusy(key);
    const res = await api<rules.DoneResponse>(method, `${PATH}${path}`, method === 'DELETE' ? undefined : (body ?? {}));
    acting.current = false;
    setBusy(null);
    if (!res.ok || !res.data) {
      feel('warn');
      setSaid({ tone: 'bad', text: res.message });
      // Somebody got there first, or the day turned: show what is true now.
      if (res.status === 404 || res.status === 409) reload();
      return false;
    }
    const next = { home: res.data.home, invites: res.data.invites };
    remember(PATH, next);
    setFresh({ of: loaded.data, page: next });
    const text = typeof then === 'function' ? then(res.data) : then;
    setSaid(text ? { tone: 'good', text } : null);
    // Who lives in the room, its dust and its shine follow from what was just done.
    if (['list', 'done', 'chore', 'join', 'ask', 'leave'].includes(key)) {
      if (!loaded.data?.home !== !next.home) reload();
      reloadRoom();
    }
    return true;
  };

  if (loaded.status === 404) return <Empty icon="home" title="Not open yet">Roommates move in here soon.</Empty>;
  if (!page) return <Gate loading={!loaded.error} error={loaded.error}>{null}</Gate>;
  return (
    <>
      {loaded.error ? <Notice tone="bad">{loaded.error}</Notice> : null}
      <HomeView page={page} room={room.data ?? null} self={self} busy={busy} act={act} tell={setSaid} />
      <Toast said={said} />
    </>
  );
}

export function HouseholdPage(): ReactElement {
  const { player } = usePlayer();
  return (
    <div className="ac-room hh" style={roomStyle('household')}>
      <title>Home · Afterclass</title>
      <h1 className="ac-sr">Home</h1>
      <Gate loading={player === undefined} signedOut={player === null}>
        {player ? <Mine self={player.card} /> : null}
      </Gate>
    </div>
  );
}
