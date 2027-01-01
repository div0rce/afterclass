'use client';

// apps/web — what's on across the campus, the hall race, and a club's own corner of its crew page
// (docs/CLUBS.md). How many are going is a number here and nowhere a list; the same for who counts for a hall.
import './clubs.css';
import { useEffect, useRef, useState, type FormEvent, type ReactElement } from 'react';
import Link from 'next/link';
import { clubs as rules, platform } from '@quad/core';
import { api, useApi } from './api';
import { EventPicture, PICTURE } from './club-art';
import { dayName, goingLine, myRaceLine, raceLine, timeOf } from './club-words';
import { Sprite } from './pixels';
import { usePlayer } from './player';
import { Menu, MenuItem, Toast, seg, useAct, useConfirm, useReport, type Act } from './social';
import { Gate, Notice, Section, SignInLink, roomStyle } from './ui';

// ---- One event -------------------------------------------------------------------------------------

function EventCard({ event: e, zone, day, act, busy, ask, report }: {
  readonly event: rules.ClubEvent;
  readonly zone: string;
  /** Said on a crew's page, where events are not under a day. */
  readonly day?: string;
  readonly act: Act;
  readonly busy: string | null;
  readonly ask: ReturnType<typeof useConfirm>['ask'];
  readonly report: ReturnType<typeof useReport>['report'];
}): ReactElement {
  return (
    <li className="wo-card">
      <EventPicture id={e.picture} />
      <div className="wo-what">
        <h3>{e.title}</h3>
        <p className="wo-when">
          {day ? `${day}, ` : ''}
          {timeOf(e.at, zone)}, {e.place}
        </p>
        {day ? null : (
          <Link className="wo-club" href={`/guilds/${seg(e.club.slug)}`}>
            {e.club.name}
          </Link>
        )}
      </div>
      <div className="wo-go">
        <button
          type="button" className="wo-key" aria-pressed={e.mine} disabled={busy !== null}
          onClick={() => void act(`going:${e.id}`, 'PUT', `/api/v1/clubs/events/${seg(e.id)}/going`, { going: !e.mine })}
        >
          {e.mine ? <Sprite name="check" size={16} /> : null} Going
        </button>
        <span className="wo-small">{goingLine(e.going)}</span>
        <span className="wo-more">
          <Menu label={e.title}>
            {e.yours ? (
              <MenuItem
                tone="bad"
                onClick={() => ask({ title: `Take down ${e.title}?`, body: 'It leaves the page for everyone who said Going.', action: 'Take it down', tone: 'bad', run: () => act(`cancel:${e.id}`, 'DELETE', `/api/v1/clubs/events/${seg(e.id)}`, undefined, 'Taken down.') })}
              >
                Take it down
              </MenuItem>
            ) : (
              <MenuItem onClick={() => report('club_event', e.id, e.title)}>Report event</MenuItem>
            )}
          </Menu>
        </span>
      </div>
    </li>
  );
}

// ---- Posting ---------------------------------------------------------------------------------------

function PostEvent({ slug, today, onClose, onPosted }: { readonly slug: string; readonly today: string; readonly onClose: () => void; readonly onPosted: () => void }): ReactElement {
  const ref = useRef<HTMLDialogElement>(null);
  const [picture, setPicture] = useState<rules.Picture>('music');
  const [state, setState] = useState<{ busy: boolean; error: string }>({ busy: false, error: '' });
  useEffect(() => {
    if (!ref.current?.open) ref.current?.showModal();
  }, []);
  async function send(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setState({ busy: true, error: '' });
    const res = await api('POST', `/api/v1/clubs/${seg(slug)}/events`, { title: form.get('title'), place: form.get('place'), at: `${String(form.get('day'))}T${String(form.get('time'))}`, picture });
    if (!res.ok) return setState({ busy: false, error: res.message });
    onPosted();
    ref.current?.close();
  }
  return (
    <dialog ref={ref} className="ac-dialog ac-dialog--sheet" onClose={onClose}>
      <form onSubmit={(e) => void send(e)}>
        <h2>Post an event</h2>
        <label className="ac-field">
          <span>What</span>
          <input className="ac-input" name="title" minLength={3} maxLength={rules.TITLE_MAX} required autoComplete="off" />
        </label>
        <label className="ac-field">
          <span>Where</span>
          <input className="ac-input" name="place" minLength={2} maxLength={rules.PLACE_MAX} required autoComplete="off" />
        </label>
        <div className="wo-at">
          <label className="ac-field">
            <span>Day</span>
            <input className="ac-input" type="date" name="day" min={today} max={platform.addDays(today, rules.AHEAD_DAYS)} required />
          </label>
          <label className="ac-field">
            <span>Time</span>
            <input className="ac-input" type="time" name="time" required />
          </label>
        </div>
        <fieldset className="wo-pics">
          <legend className="ac-legend">Picture</legend>
          {rules.PICTURES.map((id) => (
            <button key={id} type="button" className="wo-pick" aria-pressed={picture === id} aria-label={PICTURE[id].label} onClick={() => setPicture(id)}>
              <EventPicture id={id} />
            </button>
          ))}
        </fieldset>
        {state.error ? <Notice tone="bad">{state.error}</Notice> : null}
        <div className="ac-actions">
          <button type="submit" className="ac-btn" disabled={state.busy}>
            {state.busy ? 'Posting…' : 'Post'}
          </button>
          <button type="button" className="ac-btn ac-btn--quiet" onClick={() => ref.current?.close()}>
            Cancel
          </button>
        </div>
      </form>
    </dialog>
  );
}

// ---- The hall race ---------------------------------------------------------------------------------

export function Race({ race, today, act, busy }: { readonly race: rules.HallRace; readonly today: string; readonly act: Act; readonly busy: string | null }): ReactElement {
  const most = Math.max(1, ...race.halls.map((h) => h.total));
  const mine = race.mine;
  return (
    <section className="wo-race" aria-labelledby="wo-race-name">
      <header className="wo-race-head">
        <h2 id="wo-race-name" className="wo-race-name">
          Hall race
        </h2>
        <p className="wo-line">{raceLine(race, today)}</p>
      </header>
      {race.halls.length > 0 ? (
        <ol className="wo-halls">
          {race.halls.map((h) => (
            <li key={h.id} data-mine={mine?.hall?.id === h.id ? '' : undefined}>
              <span className="wo-rank">{h.rank}</span>
              <span className="wo-hall">
                <strong>{h.name}</strong>
                <span className="wo-bar" aria-hidden="true">
                  <span style={{ width: `${Math.max(4, (100 * h.total) / most)}%` }} />
                </span>
                <span className="wo-small">{h.players.toLocaleString('en-US')} playing</span>
              </span>
              <span className="wo-total" aria-label={`${h.total} tickets`}>{h.total.toLocaleString('en-US')}</span>
            </li>
          ))}
        </ol>
      ) : race.state === 'over' ? null : (
        <p className="wo-empty">A hall goes up once 10 people there count.</p>
      )}
      {mine ? (
        <div className="wo-mine">
          <p className="wo-small">{myRaceLine(mine)}</p>
          {!mine.hall ? (
            race.state === 'over' ? null : (
              <Link className="wo-key" href="/room">
                Pick your hall
              </Link>
            )
          ) : race.state === 'over' && !mine.counting ? null : (
            <button
              type="button" role="switch" aria-checked={mine.counting} className="wo-key" disabled={busy !== null}
              onClick={() => void act('count', 'PUT', '/api/v1/halls/count', { on: !mine.counting })}
            >
              {mine.counting ? 'Stop counting me' : 'Count me'}
            </button>
          )}
        </div>
      ) : null}
    </section>
  );
}

// ---- The page --------------------------------------------------------------------------------------

export function WhatsOn({ open }: { readonly open: boolean }): ReactElement {
  const { player } = usePlayer();
  const loaded = useApi<rules.WhatsOnResponse>(open && player ? '/api/v1/whats-on' : null);
  const { busy, said, act } = useAct(loaded.reload);
  const { ask, dialog: confirm } = useConfirm();
  const { report, dialog: reporting } = useReport();
  const [posting, setPosting] = useState(false);
  const on = loaded.data;
  const day = (d: NonNullable<rules.WhatsOnResponse['days']>[number], all: rules.WhatsOnResponse): ReactElement => (
    <section key={d.day} className="wo-day" aria-label={dayName(d.day, all.today)}>
      <h2>{dayName(d.day, all.today)}</h2>
      {d.events.length > 0 ? (
        <ul className="wo-list">
          {d.events.map((e) => (
            <EventCard key={e.id} event={e} zone={all.zone} act={act} busy={busy} ask={ask} report={report} />
          ))}
        </ul>
      ) : (
        <p className="wo-empty">{(all.days?.length ?? 0) > 1 ? 'Nothing today.' : 'Nothing posted yet. Clubs put their events here.'}</p>
      )}
    </section>
  );
  return (
    <div className="ac-room wo" style={roomStyle('whats-on')}>
      <title>What&apos;s on · Afterclass</title>
      <header className="wo-head">
        <h1 className="wo-name">What&apos;s on</h1>
        {on?.post ? (
          <button type="button" className="wo-key" onClick={() => setPosting(true)}>
            Post an event
          </button>
        ) : null}
      </header>
      {!open ? (
        <div className="wo-none">
          <p className="wo-line">Not open yet.</p>
          <Link className="wo-key" href="/arcade">
            Back to the arcade
          </Link>
        </div>
      ) : player === null ? (
        <div className="wo-none">
          <span className="wo-fan" aria-hidden="true">
            <EventPicture id="food" />
            <EventPicture id="music" />
            <EventPicture id="games" />
          </span>
          <p className="wo-line">Everything your campus has on, today first.</p>
          <SignInLink className="wo-key" />
        </div>
      ) : (
        <Gate loading={player === undefined || on === undefined} error={loaded.error}>
          {on ? (
            <div className="wo-page" data-race={on.race ? '' : undefined}>
              {on.days?.[0] ? day(on.days[0], on) : null}
              {on.race ? <Race race={on.race} today={on.today} act={act} busy={busy} /> : null}
              <div className="wo-days">
                {on.days?.slice(1).map((d) => day(d, on))}
                {on.crew ? <YourCrew crew={on.crew} act={act} busy={busy} /> : null}
              </div>
            </div>
          ) : null}
        </Gate>
      )}
      {posting && on?.post ? <PostEvent slug={on.post.slug} today={on.today} onClose={() => setPosting(false)} onPosted={loaded.reload} /> : null}
      {confirm}
      {reporting}
      <Toast said={said} />
    </div>
  );
}

// ---- On a crew's own page ---------------------------------------------------------------------------

type Dialogs = { readonly act: Act; readonly busy: string | null };

/** A crew's officers say it is a real club or house, and staff check. */
function AskStaff({ slug, asked, act, busy }: Dialogs & { readonly slug: string; readonly asked?: rules.ClubKind | undefined }): ReactElement {
  if (asked) return <p className="wo-small">Staff are checking you’re a real {asked}.</p>;
  return (
    <div className="wo-ask">
      <p className="wo-small">Staff check first. Then you can post events.</p>
      <div className="ac-actions">
        {(['club', 'house'] as const).map((kind) => (
          <button key={kind} type="button" className="ac-btn ac-btn--small" disabled={busy !== null} onClick={() => void act(`ask:${kind}`, 'POST', `/api/v1/clubs/${seg(slug)}/ask`, { kind }, 'Asked. Staff will check.')}>
            We’re a {kind}
          </button>
        ))}
      </div>
    </div>
  );
}

/** A house's own door in Not on the List. */
function DoorSwitch({ slug, open, act, busy }: Dialogs & { readonly slug: string; readonly open: boolean }): ReactElement {
  return (
    <div className="wo-mine">
      <p className="wo-small">{open ? 'Players can try your door in Not on the List.' : 'Let players try your door in Not on the List.'}</p>
      <button type="button" role="switch" aria-checked={open} className="wo-key" disabled={busy !== null} onClick={() => void act('door', 'PUT', `/api/v1/clubs/${seg(slug)}/door`, { on: !open })}>
        {open ? 'Shut the door' : 'Open the door'}
      </button>
    </div>
  );
}

/** The reader's own crew on What's on: the iPhone app's crew page is its own, so its officers do both here too. */
export function YourCrew({ crew, act, busy }: Dialogs & { readonly crew: NonNullable<rules.WhatsOnResponse['crew']> }): ReactElement | null {
  if (crew.kind !== 'crew' && crew.door === null) return null;
  return (
    <section className="wo-crew" aria-label={crew.name}>
      <h2>{crew.kind === 'crew' ? `Is ${crew.name} a real club or house?` : crew.name}</h2>
      {crew.kind === 'crew' ? <AskStaff slug={crew.slug} asked={crew.asked} act={act} busy={busy} /> : <DoorSwitch slug={crew.slug} open={crew.door === true} act={act} busy={busy} />}
    </section>
  );
}

/** What a crew has on, and what its officers can do about it: ask to be checked, post, work the door. */
export function ClubCorner({ slug, club, act, busy, ask, report, reload }: {
  readonly slug: string;
  readonly club: rules.ClubStanding;
  readonly act: Act;
  readonly busy: string | null;
  readonly ask: ReturnType<typeof useConfirm>['ask'];
  readonly report: ReturnType<typeof useReport>['report'];
  readonly reload: () => void;
}): ReactElement | null {
  const [posting, setPosting] = useState(false);
  if (club.kind === 'crew') {
    if (!club.officer) return null;
    return (
      <Section title="A real club or house?">
        <AskStaff slug={slug} asked={club.asked} act={act} busy={busy} />
      </Section>
    );
  }
  return (
    <Section
      title="What’s on"
      action={
        club.officer && club.left > 0 ? (
          <button type="button" className="ac-btn ac-btn--small" onClick={() => setPosting(true)}>
            Post an event
          </button>
        ) : undefined
      }
    >
      {club.events.length > 0 ? (
        <ul className="wo-list">
          {club.events.map((e) => (
            <EventCard key={e.id} event={e} zone={club.zone} day={dayName(platform.localDay(new Date(e.at), club.zone), club.today)} act={act} busy={busy} ask={ask} report={report} />
          ))}
        </ul>
      ) : (
        <p className="wo-empty">Nothing coming up.</p>
      )}
      {club.officer && club.door !== null ? <DoorSwitch slug={slug} open={club.door} act={act} busy={busy} /> : null}
      {posting ? <PostEvent slug={slug} today={club.today} onClose={() => setPosting(false)} onPosted={reload} /> : null}
    </Section>
  );
}
