'use client';

// apps/web — the staff desk: one door per job, and the rooms behind them. Nothing here decides who
// is staff: every request is checked again by the API, and a player who opens these pages gets its
// refusals. What staff do is written to the staff record, which the Activity room reads back.
import './shop.css';
import './admin.css';
import { useEffect, useRef, useState, type ReactElement, type ReactNode } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { platform, type clubs as clubRules } from '@quad/core';
import { api, useApi, type Loaded } from './api';
import { ItemArt, Sprite, type SpriteName } from './pixels';
import { usePlayer } from './player';
import type { RoomKey } from './rooms';
import { Toast, seg, timeAgo, useAct, type Said } from './social';
import { Empty, Gate, Notice, Pills, PlayerChip, Room, Section, Tickets, roomStyle } from './ui';
import { KIND_LABEL } from './wardrobe';
import { GrowthDesk } from './desk-growth';
import { BoardDesk } from './desk-board';
import { SittingsDesk } from './desk-sittings';
import { LiveOpsDesk } from './desk-liveops';

const count = (n: number): string => n.toLocaleString('en-US');
/** Cents, always two places; a fraction of a cent reads as under one. */
const usd = (n: number): string => (n > 0 && n < 0.01 ? '<$0.01' : n.toLocaleString('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 2 }));
const percent = (rate: number | null): string => (rate === null ? 'too few to say' : `${(rate * 100).toFixed(1)}%`);
/** A username as typed: with or without the @, any case. */
const handleOf = (typed: string): string => typed.trim().replace(/^@/, '').toLowerCase();

export const isAdmin = (role: string): boolean => role === 'admin' || role === 'operator';

// ---- The frame every desk room shares ------------------------------------------------------------------

/** A room of the desk. Shows nothing but a locked door to anyone the account says is not staff. */
export function DeskRoom({
  title,
  lede,
  icon,
  adminOnly = false,
  back = true,
  children,
}: {
  readonly title: string;
  readonly lede: string;
  readonly icon: SpriteName;
  readonly adminOnly?: boolean;
  readonly back?: boolean;
  readonly children: ReactNode;
}): ReactElement {
  const { player } = usePlayer();
  const staff = player !== null && player !== undefined && player.role !== 'participant';
  return (
    <Room room="admin" title={title} lede={lede} icon={icon}>
      <Gate loading={player === undefined} signedOut={player === null}>
        {!staff ? (
          <Empty icon="lock" title="Staff only">
            This desk is for moderators and admins.
          </Empty>
        ) : adminOnly && !isAdmin(player.role) ? (
          <Empty
            icon="lock"
            title="Admins only"
            action={
              <Link className="ac-btn" href="/admin">
                Back to the desk
              </Link>
            }
          >
            Moderators cannot open this one. Ask an admin.
          </Empty>
        ) : (
          <>
            {back ? (
              <p className="ad-crumbs">
                <Link href="/admin">Staff desk</Link>
              </p>
            ) : null}
            {children}
          </>
        )}
      </Gate>
    </Room>
  );
}

// ---- Asking before acting: a reason, and the switches that go with it ----------------------------------

export interface Ask {
  readonly title: string;
  readonly body?: ReactNode;
  /** The button that goes ahead, named for what it does. */
  readonly action: string;
  readonly tone?: 'bad';
  /** When set, a reason must be typed; this is the question above the box. */
  readonly reason?: string;
  readonly checks?: ReadonlyArray<{ readonly key: string; readonly label: string; readonly detail?: string }>;
  readonly run: (reason: string, checked: ReadonlySet<string>) => unknown;
}

/** One dialog for every step that needs a second look. Render `dialog` once; call `ask` from anywhere. */
export function useAsk(): { readonly ask: (question: Ask) => void; readonly dialog: ReactElement } {
  const [question, setQuestion] = useState<Ask | null>(null);
  const [reason, setReason] = useState('');
  const [checked, setChecked] = useState<ReadonlySet<string>>(new Set());
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (question && !ref.current?.open) ref.current?.showModal();
  }, [question]);
  const dialog = (
    <dialog
      ref={ref}
      className="ac-dialog"
      onClose={() => {
        setQuestion(null);
        setReason('');
        setChecked(new Set());
      }}
    >
      {question ? (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            ref.current?.close();
            void question.run(reason.trim(), checked);
          }}
        >
          <h2>{question.title}</h2>
          {question.body ? <p className="ac-dim">{question.body}</p> : null}
          {question.reason ? (
            <label className="ac-field">
              <span>{question.reason}</span>
              <textarea className="ac-input" value={reason} onChange={(event) => setReason(event.target.value)} maxLength={300} required />
            </label>
          ) : null}
          {question.checks?.map((check) => (
            <label key={check.key} className="ac-check">
              <input
                type="checkbox"
                checked={checked.has(check.key)}
                onChange={(event) => {
                  const next = new Set(checked);
                  if (event.target.checked) next.add(check.key);
                  else next.delete(check.key);
                  setChecked(next);
                }}
              />
              <span>
                {check.label}
                {check.detail ? <small>{check.detail}</small> : null}
              </span>
            </label>
          ))}
          <div className="ac-actions">
            <button type="submit" className={question.tone === 'bad' ? 'ac-btn ac-btn--bad' : 'ac-btn'}>
              {question.action}
            </button>
            <button type="button" className="ac-btn ac-btn--quiet" onClick={() => ref.current?.close()}>
              Cancel
            </button>
          </div>
        </form>
      ) : null}
    </dialog>
  );
  return { ask: setQuestion, dialog };
}

// ---- Activity: what staff did, read back from the record -----------------------------------------------

const DID: Readonly<Record<string, string>> = {
  'report.resolve': 'Handled',
  'report.dismiss': 'Dismissed',
  'guild.suspend': 'Suspended crew',
  'guild.restore': 'Restored crew',
  'guild.disband': 'Disbanded crew',
  'workshop.approve': 'Approved',
  'workshop.reject': 'Rejected',
  'workshop.remove': 'Took down',
  'market.freeze': 'Held the listing of',
  'market.release': 'Released the listing of',
  'market.cancel': 'Ended the listing of',
  'event.create': 'Created event',
  'event.update': 'Edited event',
  'event.publish': 'Published event',
  'event.cancel': 'Cancelled event',
  'event.disqualify': 'Disqualified from',
  'event.forfeit': 'Recorded a forfeit in',
  'event.reinstate': 'Reinstated in',
  'event.report': 'Recorded a match in',
  'event.finalize': 'Made results final for',
  'tickets.adjust': 'Adjusted tickets of',
  'tickets.refund': 'Refunded',
  'scores.exclude': 'Took off the boards',
  'scores.restore': 'Put back on the boards',
  'school.approve': 'Approved school',
  'school.reject': 'Rejected school',
  'school.reopen': 'Reopened school',
  'school.mark_eligible': 'Marked eligible',
  'school.update': 'Edited school',
  'school.verify': 'Verified school',
};

const ACTION_ROOM: Readonly<Record<string, RoomKey>> = { report: 'friends', guild: 'guilds', workshop: 'workshop', market: 'market', event: 'events', tickets: 'shop', scores: 'scores', school: 'schools' };

/** A list read a page at a time: the first page, then older pages on asking, until there are none. */
function useMore<R extends { readonly nextCursor: string | null }, L>(path: string, loaded: Loaded<R>, rows: (page: R) => readonly L[]) {
  // Kept with the first page it continues: a reload starts the list over.
  const [extra, setExtra] = useState<{ readonly of: R; readonly lines: readonly L[]; readonly next: string | null } | null>(null);
  const [busy, setBusy] = useState(false);
  const more = extra && extra.of === loaded.data ? extra : null;
  const next = more ? more.next : (loaded.data?.nextCursor ?? null);
  async function load(): Promise<void> {
    const first = loaded.data;
    if (!first || !next) return;
    setBusy(true);
    const res = await api<R>('GET', `${path}${path.includes('?') ? '&' : '?'}before=${encodeURIComponent(next)}`);
    setBusy(false);
    if (res.ok && res.data) setExtra({ of: first, lines: [...(more?.lines ?? []), ...rows(res.data)], next: res.data.nextCursor });
  }
  const button = next ? (
    <button type="button" className="ac-btn ac-btn--quiet ad-more" disabled={busy} onClick={() => void load()}>
      {busy ? 'Loading…' : 'Older'}
    </button>
  ) : null;
  return { lines: [...(loaded.data ? rows(loaded.data) : []), ...(more?.lines ?? [])], button };
}

function ActivityList({ limit, paged = false }: { readonly limit: number; readonly paged?: boolean }): ReactElement {
  const path = `/api/v1/staff/activity?limit=${limit}`;
  const log = useApi<platform.StaffActivityResponse>(path);
  const { lines: entries, button } = useMore(path, log, (page) => page.entries);
  return (
    <Gate loading={log.data === undefined} error={log.error}>
      {entries.length === 0 ? (
        <Empty icon="clock" title="Nothing on the record yet">
          The first thing staff do here shows up on this list.
        </Empty>
      ) : (
        <ol className="ac-rows">
          {entries.map((entry) => (
            <li key={entry.id} className="ac-row ad-log" style={roomStyle(ACTION_ROOM[entry.action.split('.')[0] ?? ''] ?? 'admin')}>
              <span className="ad-log-mark" />
              <span className="ac-player-text">
                <span className="ad-log-what">
                  {DID[entry.action] ?? entry.action} <strong>{entry.target}</strong>
                </span>
                {entry.reason ? <span className="ad-log-why">“{entry.reason}”</span> : null}
                <span className="ac-player-sub">
                  {entry.by ? `@${entry.by} · ` : ''}
                  <time dateTime={entry.at}>{timeAgo(entry.at)}</time>
                </span>
              </span>
            </li>
          ))}
        </ol>
      )}
      {paged ? button : null}
    </Gate>
  );
}

// ---- The desk itself: one door per job -----------------------------------------------------------------

interface Door {
  readonly key: string;
  readonly href: string;
  readonly label: string;
  readonly what: string;
  readonly icon: SpriteName;
  /** The room whose color the door wears. */
  readonly room: RoomKey;
  readonly admin?: boolean;
  /** A page of the game's own host: a full page load, so routing sends it there. */
  readonly game?: boolean;
}

const DOORS: readonly Door[] = [
  { key: 'reports', href: '/admin/reports', label: 'Reports', what: 'Players, crews and shop items someone flagged.', icon: 'eye', room: 'friends' },
  // Quad's own queue is a page of the game (MODERATION.md): a moderator had no door to it, only an admin by way of Quad rules.
  { key: 'quad-reports', href: '/moderation', label: 'Quad reports', what: 'Pixels someone flagged on the canvas.', icon: 'eye', room: 'games', game: true },
  { key: 'guilds', href: '/admin/guilds', label: 'Crews', what: 'Look up any crew to suspend, restore or disband it.', icon: 'banner', room: 'guilds' },
  { key: 'clubs', href: '/admin/clubs', label: 'Clubs', what: 'Crews that say they are a real club or house. Check, then mark.', icon: 'flag', room: 'whats-on' },
  { key: 'workshop', href: '/admin/workshop', label: 'Workshop', what: 'Drawings waiting to go on sale, and what is on the shelf.', icon: 'pencil', room: 'workshop' },
  { key: 'events', href: '/admin/events', label: 'Events', what: 'Set one up, run it, make its results final.', icon: 'flag', room: 'events' },
  { key: 'tickets', href: '/admin/tickets', label: 'Tickets', what: "A player's ledger. Grant, take back, refund.", icon: 'ticket', room: 'shop', admin: true },
  { key: 'scores', href: '/admin/scores', label: 'Scores', what: 'Who is off the boards, and why.', icon: 'trophy', room: 'scores' },
  { key: 'schools', href: '/admin/schools', label: 'Schools', what: 'Campuses students asked for.', icon: 'shield', room: 'schools' },
  { key: 'ambassadors', href: '/admin/ambassadors', label: 'Ambassadors', what: 'Applications to be a campus ambassador, and who is one.', icon: 'crown', room: 'ambassadors', admin: true },
  { key: 'sponsors', href: '/admin/sponsors', label: 'Sponsors', what: 'Presented-by lines: write one, approve another admin’s, see the counts.', icon: 'star', room: 'shop', admin: true },
  { key: 'daily', href: '/admin/daily', label: 'Daily', what: 'The prompt bank and the answers nobody listed.', icon: 'pencil', room: 'daily' },
  { key: 'bracket', href: '/admin/bracket', label: 'Bracket', what: 'The field players vote down to one. Write it, put it on.', icon: 'bracket', room: 'bracket' },
  { key: 'valentine', href: '/admin/valentine', label: 'Valentine', what: 'How many are playing, and how the pairing went.', icon: 'heart', room: 'valentine' },
  { key: 'drops', href: '/admin/drops', label: 'Drops', what: 'Codes on stickers: make one, print it, see who claimed.', icon: 'flag', room: 'drop' },
  { key: 'bar', href: '/admin/bar', label: 'Hit bar', what: 'Eleven numbers against the levels set before launch.', icon: 'trophy', room: 'scores', admin: true },
  { key: 'board', href: '/admin/board', label: 'Money board', what: 'Every dollar, what earned it, and what the brain picked today.', icon: 'star', room: 'plus', admin: true },
  { key: 'growth', href: '/admin/growth', label: 'Growth', what: 'Who signs up, plays and comes back. Counts with ranges.', icon: 'star', room: 'scores', admin: true },
  { key: 'visits', href: '/admin/visits', label: 'Visits', what: 'How long a visit runs, where it goes and where it ends.', icon: 'clock', room: 'scores', admin: true },
  { key: 'liveops', href: '/admin/liveops', label: 'LiveOps', what: 'The term calendar and what happens on each date.', icon: 'clock', room: 'events' },
  { key: 'money', href: '/admin/money', label: 'Money gates', what: 'What may sell. One admin records evidence, another approves.', icon: 'lock', room: 'plus', admin: true },
  { key: 'plus', href: '/admin/plus', label: 'Afterclass+', what: 'Subscribers at your school, counted from Stripe’s records.', icon: 'plus', room: 'plus', admin: true },
  { key: 'texts', href: '/admin/texts', label: 'Texts', what: 'What was sent and what it cost. Estimates.', icon: 'mail', room: 'invite', admin: true },
  { key: 'quad', href: '/moderation/quad', label: 'Quad rules', what: 'The emergency switch, events, abilities and their numbers.', icon: 'gear', room: 'games', admin: true, game: true },
  { key: 'activity', href: '/admin/activity', label: 'Activity', what: 'Everything staff did here, newest first.', icon: 'clock', room: 'admin' },
];

function Doors({ admin }: { readonly admin: boolean }): ReactElement {
  const reports = useApi<platform.StaffReportsResponse>('/api/v1/staff/reports');
  const applications = useApi<platform.StaffAmbassadorsResponse>(admin ? '/api/v1/staff/ambassadors?status=pending' : null);
  const queue = useApi<platform.StaffWorkshopResponse>('/api/v1/staff/workshop');
  const sponsors = useApi<platform.StaffSponsorsResponse>(admin ? '/api/v1/staff/sponsors' : null);
  const events = useApi<platform.StaffEventsResponse>('/api/v1/staff/events');
  const clubs = useApi<ClubAsks>('/api/v1/staff/clubs');
  // What is waiting behind a door, when the door has a queue.
  const waiting: Readonly<Record<string, readonly [number, string] | undefined>> = {
    reports: reports.data ? [reports.data.reports.length, 'open'] : undefined,
    clubs: clubs.data ? [clubs.data.asks.length, 'to check'] : undefined,
    workshop: queue.data ? [queue.data.items.length, 'to review'] : undefined,
    events: events.data ? [events.data.events.filter((e) => e.state === 'ended').length, 'need results'] : undefined,
    ambassadors: applications.data ? [applications.data.ambassadors.length, 'to review'] : undefined,
    sponsors: sponsors.data ? [sponsors.data.placements.filter((p) => p.state === 'draft' && !p.mine && (sponsors.data?.operator || p.campus !== null)).length, 'to approve'] : undefined,
  };
  return (
    <>
      <ul className="ad-doors">
        {DOORS.filter((door) => admin || !door.admin).map((door) => {
          const line = waiting[door.key];
          const inside = (
            <>
              <span className="ad-door-icon">
                <Sprite name={door.icon} size={26} />
              </span>
              <span className="ad-door-text">
                <strong>{door.label}</strong>
                <span>{door.what}</span>
              </span>
              {line && line[0] > 0 ? (
                <span className="ad-door-count">
                  <b>{count(line[0])}</b> {line[1]}
                </span>
              ) : null}
            </>
          );
          return (
            <li key={door.key}>
              {door.game ? (
                <a className="ad-door" href={door.href} style={roomStyle(door.room)}>
                  {inside}
                </a>
              ) : (
                <Link className="ad-door" href={door.href} style={roomStyle(door.room)}>
                  {inside}
                </Link>
              )}
            </li>
          );
        })}
      </ul>
      <Section
        title="Lately"
        action={
          <Link className="ac-btn ac-btn--small ac-btn--quiet" href="/admin/activity">
            All activity
          </Link>
        }
      >
        <ActivityList limit={6} />
      </Section>
    </>
  );
}

export function Desk(): ReactElement {
  const { player } = usePlayer();
  return (
    <DeskRoom title="Staff desk" lede="Moderators and admins only. Everything done here goes on the record." icon="shield" back={false}>
      <Doors admin={player ? isAdmin(player.role) : false} />
    </DeskRoom>
  );
}

// ---- Reports -------------------------------------------------------------------------------------------

const REASON: Readonly<Record<platform.ReportReason, string>> = {
  name: 'The name',
  abuse: 'Harassment or hate',
  impersonation: 'Impersonation',
  copyright: "Someone else's work",
  spam: 'Spam',
  other: 'Something else',
};

/** The words that take a shop item down, shared by the reports queue and the workshop shelf. */
function takeDown(name: string, admin: boolean, hideOnly = false): Pick<Ask, 'title' | 'body' | 'action' | 'tone' | 'reason' | 'checks'> {
  return {
    title: hideOnly ? `Hide ${name} everywhere?` : `Take ${name} down?`,
    body: 'It leaves the shop. Players who own it keep it unless you choose otherwise below. Open reports about it are closed.',
    action: hideOnly ? 'Hide it' : 'Take it down',
    tone: 'bad',
    reason: 'What the creator is told',
    checks: [
      ...(hideOnly ? [] : [{ key: 'hide', label: 'Hide it everywhere', detail: 'It stops being drawn on cards and profiles too.' }]),
      ...(admin ? [{ key: 'refund', label: 'Refund everyone who bought it', detail: 'Each buyer gets their tickets back and the item leaves their locker.' }] : []),
    ],
  };
}

type GuildStep = 'suspend' | 'restore' | 'disband';

/** The question before a staff step on a guild, from a report or from a look-up. */
function guildAsk(name: string, step: GuildStep, run: (reason: string) => unknown): Ask {
  return {
    title: `${step === 'suspend' ? 'Suspend' : step === 'restore' ? 'Restore' : 'Disband'} ${name}?`,
    body:
      step === 'suspend'
        ? 'It disappears from lists and its page until it is restored. Members stay.'
        : step === 'disband'
          ? 'Every member is released and the crew is gone for good.'
          : 'It goes back on the lists as it was.',
    action: step === 'suspend' ? 'Suspend' : step === 'restore' ? 'Restore' : 'Disband',
    ...(step === 'restore' ? {} : { tone: 'bad' as const }),
    reason: 'Why (kept on the record)',
    run,
  };
}

/** Any guild by its address, reported or not: a suspended one included, so it can be restored. */
function GuildsDesk(): ReactElement {
  const [typed, setTyped] = useState('');
  const [slug, setSlug] = useState<string | null>(null);
  const guild = useApi<platform.GuildDetail>(slug ? `/api/v1/guilds/${seg(slug)}` : null);
  const { busy, said, act } = useAct(guild.reload);
  const { ask, dialog } = useAsk();
  const g = guild.data;
  const step = (name: string, at: string, which: GuildStep): void =>
    ask(guildAsk(name, which, (reason) => act(which, 'POST', `/api/v1/staff/guilds/${seg(at)}/${which}`, { reason }, `${name}: done.`)));
  return (
    <>
      <form
        className="ad-lookup"
        onSubmit={(event) => {
          event.preventDefault();
          // The address as typed, or pasted from the guild's page.
          setSlug(typed.trim().replace(/^.*\/guilds\//, '').replace(/\/.*$/, '').toLowerCase() || null);
        }}
      >
        <label className="ac-field">
          <span>Crew address</span>
          <input className="ac-input" value={typed} onChange={(event) => setTyped(event.target.value)} placeholder="night-owls" autoCapitalize="none" autoComplete="off" spellCheck={false} maxLength={120} required />
        </label>
        <button type="submit" className="ac-btn">
          Look up
        </button>
      </form>
      {slug === null ? (
        <Empty icon="banner" title="Which crew?">
          Type the part of its address after /guilds/. Suspended crews show here too, so they can be restored.
        </Empty>
      ) : (
        <Gate loading={g === undefined} error={guild.error}>
          {g ? (
            <div className="ac-card ad-report">
              <span className="ad-shown-text">
                <strong>
                  {g.name} {g.tag ? <span className="ac-tag">{g.tag}</span> : null}
                </strong>
                <span className="ac-dim ac-small">
                  Crew · {g.status} · {count(g.members)} members
                </span>
                {g.description ? <span>{g.description}</span> : null}
              </span>
              <div className="ac-actions">
                {g.status === 'active' ? (
                  <button type="button" className="ac-btn ac-btn--small ac-btn--bad" disabled={busy !== null} onClick={() => step(g.name, g.slug, 'suspend')}>
                    Suspend
                  </button>
                ) : null}
                {g.status === 'suspended' ? (
                  <button type="button" className="ac-btn ac-btn--small" disabled={busy !== null} onClick={() => step(g.name, g.slug, 'restore')}>
                    Restore
                  </button>
                ) : null}
                <button type="button" className="ac-btn ac-btn--small ac-btn--quiet" disabled={busy !== null} onClick={() => step(g.name, g.slug, 'disband')}>
                  Disband
                </button>
                <Link className="ac-btn ac-btn--small ac-btn--quiet" href={`/guilds/${seg(g.slug)}`}>
                  Open crew
                </Link>
              </div>
            </div>
          ) : null}
        </Gate>
      )}
      <Toast said={said} />
      {dialog}
    </>
  );
}

// ---- Crews that say they are a real club or house (docs/CLUBS.md) ----------------------------------------

interface ClubAsks {
  readonly asks: readonly clubRules.ClubAsk[];
}

function ClubsDesk(): ReactElement {
  const queue = useApi<ClubAsks>('/api/v1/staff/clubs');
  const { busy, said, act } = useAct(queue.reload);
  const { ask, dialog } = useAsk();
  const mark = (crew: clubRules.ClubAsk, kind: clubRules.ClubKind | 'crew'): void =>
    ask({
      title: kind === 'crew' ? `Say no to ${crew.name}?` : `Mark ${crew.name} as a real ${kind}?`,
      body: kind === 'crew' ? 'It stays a crew. Its officers can ask again.' : kind === 'house' ? 'Its officers can post events and open its door in Not on the List.' : 'Its officers can post events the whole campus sees.',
      action: kind === 'crew' ? 'Say no' : 'Mark it',
      ...(kind === 'crew' ? { tone: 'bad' as const } : {}),
      reason: kind === 'crew' ? 'Why not' : 'How you checked',
      run: (reason) => act(crew.slug, 'POST', `/api/v1/staff/clubs/${seg(crew.slug)}`, { kind, reason }, `${crew.name}: done.`),
    });
  return (
    <Gate loading={queue.data === undefined} error={queue.error}>
      {queue.data?.asks.length ? (
        <ul className="ad-stack">
          {queue.data.asks.map((crew) => (
            <li key={crew.slug} className="ac-card ad-report">
              <span className="ad-shown-text">
                <strong>{crew.name}</strong>
                <span className="ac-dim ac-small">
                  Says it is a {crew.kind} · {crew.members === 1 ? '1 member' : `${count(crew.members)} members`} · asked {timeAgo(crew.at)}
                </span>
                {crew.description ? <span>{crew.description}</span> : null}
              </span>
              <div className="ac-actions">
                <button type="button" className="ac-btn ac-btn--small" disabled={busy !== null} onClick={() => mark(crew, crew.kind)}>
                  It’s a real {crew.kind}
                </button>
                <button type="button" className="ac-btn ac-btn--small ac-btn--quiet" disabled={busy !== null} onClick={() => mark(crew, 'crew')}>
                  Say no
                </button>
                <Link className="ac-btn ac-btn--small ac-btn--quiet" href={`/guilds/${seg(crew.slug)}`}>
                  Open crew
                </Link>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <Empty icon="flag" title="Nobody is asking">
          A crew that says it is a real club or house waits here until someone checks.
        </Empty>
      )}
      <Toast said={said} />
      {dialog}
    </Gate>
  );
}

/** The reported thing itself, so staff judge what they can see and not a name. */
function ReportThing({ report }: { readonly report: platform.StaffReport }): ReactElement {
  const { item, guild, card, event } = report;
  return (
    <div className="ad-shown">
      {item ? (
        <>
          <span className={`wr-art wr-art--${item.kind} ad-art`}>
            <ItemArt art={item.art} label={item.name} />
          </span>
          <span className="ad-shown-text">
            <strong>{item.name}</strong>
            <span className="ac-dim ac-small">
              {KIND_LABEL[item.kind]} · {item.status === undefined ? '' : `${item.status === 'active' ? 'in the shop' : item.status} · `}{item.creator ? `drawn by @${item.creator}` : 'from the catalog'}
            </span>
            {item.description ? <span>{item.description}</span> : null}
          </span>
        </>
      ) : guild ? (
        <span className="ad-shown-text">
          <strong>
            {guild.name} {guild.tag ? <span className="ac-tag">{guild.tag}</span> : null}
          </strong>
          <span className="ac-dim ac-small">Crew{guild.status ? ` · ${guild.status}` : ''}</span>
          {guild.description ? <span>{guild.description}</span> : null}
        </span>
      ) : event ? (
        <span className="ad-shown-text">
          <strong>{event.title}</strong>
          <span className="ac-dim ac-small">
            Event by {event.club} · {event.place} · {new Date(event.startsAt).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' })}
            {event.status && event.status !== 'live' ? ' · already down' : ''}
          </span>
        </span>
      ) : card ? (
        <PlayerChip card={card} size={48} />
      ) : (
        <span className="ac-dim">{report.label} is gone. Nothing is left to act on.</span>
      )}
    </div>
  );
}

/**
 * Sentinel's suggestion on a report (docs/SENTINEL.md §4): what it would say and why, the evidence it
 * points to and the policy version that produced it. On a report in S-01's held-back half, only the version.
 */
function SentinelNote({ view }: { readonly view: platform.SentinelView }): ReactElement {
  const policy = <code className="ad-sentinel-policy">{view.policy}</code>;
  if (!view.shown) {
    return (
      <p className="ad-sentinel ac-dim ac-small" data-verdict="held">
        Sentinel&apos;s suggestion is held back on this report, so staff decisions with and without it can be compared (S-01). Policy {policy}
      </p>
    );
  }
  const e = view.evidence;
  return (
    <div className="ad-sentinel" data-verdict={view.verdict}>
      <p className="ad-sentinel-head">
        <strong>{view.verdict === 'flag' ? 'Sentinel: likely breaks the rules' : 'Sentinel: nothing beyond this report'}</strong>
        <span className="ac-dim ac-small">A suggestion. You decide.</span>
      </p>
      {view.why && view.why.length > 0 ? (
        <ul className="ad-sentinel-why">
          {view.why.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      ) : null}
      <details className="ac-small">
        <summary>Evidence and policy</summary>
        <dl className="ad-sentinel-evidence">
          <dt>Policy</dt>
          <dd>{policy}</dd>
          <dt>Name rule</dt>
          <dd>
            {e?.rule ? (
              <>
                <span>breaks {e.rule.id}</span> <code>{e.rule.version}</code>
              </>
            ) : (
              'none broken'
            )}
          </dd>
          <dt>Name check</dt>
          <dd>
            {e?.ucompute ? (
              <>
                <span>flagged {e.ucompute.category}</span> <code>{e.ucompute.version}</code>
              </>
            ) : (
              'no flag'
            )}
          </dd>
          <dt>Open reports</dt>
          <dd>{e && e.reports.length > 0 ? e.reports.map((id) => <code key={id}>{id}</code>) : 'none'}</dd>
          <dt>Upheld before</dt>
          <dd>{e && e.upheld.length > 0 ? e.upheld.map((id) => <code key={id}>{id}</code>) : 'none'}</dd>
        </dl>
      </details>
    </div>
  );
}

const PILES: ReadonlyArray<{ readonly value: 'open' | 'second'; readonly label: string }> = [
  { value: 'open', label: 'Open' },
  { value: 'second', label: 'Second look' },
];

function Reports(): ReactElement {
  const { player } = usePlayer();
  const admin = player ? isAdmin(player.role) : false;
  const [pile, setPile] = useState<'open' | 'second'>('open');
  return (
    <>
      {admin ? <Pills label="Which reports" options={PILES} value={pile} onChange={setPile} /> : null}
      {admin && pile === 'second' ? <SecondLook /> : <OpenReports admin={admin} />}
    </>
  );
}

/**
 * S-01's adjudication (docs/EXPERIMENTS.md): decided reports, each shown as staff judged it, without its
 * status, how it was decided, by whom, or what Sentinel said. Never one this admin decided or saw while open.
 */
function SecondLook(): ReactElement {
  const queue = useApi<platform.StaffReportsResponse>('/api/v1/staff/second-look');
  const { busy, said, act } = useAct(queue.reload);
  const list = queue.data?.reports ?? [];
  const look = (report: platform.StaffReport, verdict: platform.SecondLookLabel): void =>
    void act(report.id, 'POST', `/api/v1/staff/second-look/${seg(report.id)}`, { look: verdict }, 'Recorded.');
  return (
    <Gate loading={queue.data === undefined} error={queue.error}>
      <p className="ac-dim ac-small">
        Decided reports you did not see while they were open, picked in a fixed order, shown as staff judged them and without the decision. Say whether the thing breaks the rules. Your answer is the label staff decisions are checked against; it changes nothing on the report.
      </p>
      {list.length === 0 ? (
        <Empty icon="check" title="Nothing to look at">
          Decided reports you neither decided nor saw while open show up here.
        </Empty>
      ) : (
        <ul className="ad-stack">
          {list.map((report) => (
            <li key={report.id} className="ac-card ad-report" data-reason={report.reason}>
              <p className="ad-report-head">
                <span className="ad-reason">{REASON[report.reason]}</span>
                <span className="ac-dim ac-small">
                  <time dateTime={report.at}>{timeAgo(report.at)}</time>
                </span>
              </p>
              <ReportThing report={report} />
              {report.note ? <blockquote className="ad-quote">{report.note}</blockquote> : null}
              <div className="ac-actions">
                <button type="button" className="ac-btn ac-btn--small ac-btn--bad" disabled={busy !== null} onClick={() => look(report, 'breaks')}>
                  Breaks the rules
                </button>
                <button type="button" className="ac-btn ac-btn--small ac-btn--quiet" disabled={busy !== null} onClick={() => look(report, 'fine')}>
                  Fine
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
      <Toast said={said} />
    </Gate>
  );
}

function OpenReports({ admin }: { readonly admin: boolean }): ReactElement {
  const reports = useApi<platform.StaffReportsResponse>('/api/v1/staff/reports');
  const { busy, said, act } = useAct(reports.reload);
  const { ask, dialog } = useAsk();
  const list = reports.data?.reports ?? [];
  const close = (report: platform.StaffReport, status: 'resolved' | 'dismissed'): void =>
    void act(report.id, 'POST', `/api/v1/staff/reports/${seg(report.id)}`, { status }, status === 'resolved' ? 'Marked as handled.' : 'Dismissed.');
  const guildStep = (report: platform.StaffReport, step: GuildStep): void =>
    ask(guildAsk(report.label, step, (reason) => act(report.id, 'POST', `/api/v1/staff/guilds/${seg(report.target)}/${step}`, { reason }, `${report.label}: done.`)));

  return (
    <Gate loading={reports.data === undefined} error={reports.error}>
      {list.length === 0 ? (
        <Empty icon="check" title="Nothing waiting">
          When a player flags someone, a crew or a shop item, it lands here with the thing itself shown.
        </Empty>
      ) : (
        <ul className="ad-stack">
          {list.map((report) => {
            const { item, guild, card, event } = report;
            const live = item !== undefined && item.source === 'community' && (item.status === 'active' || item.status === 'retired');
            return (
              <li key={report.id} className="ac-card ad-report" data-reason={report.reason}>
                <p className="ad-report-head">
                  <span className="ad-reason">{REASON[report.reason]}</span>
                  <span className="ac-dim ac-small">
                    {report.reporter ? `@${report.reporter} · ` : ''}
                    <time dateTime={report.at}>{timeAgo(report.at)}</time>
                  </span>
                </p>
                <ReportThing report={report} />
                {report.note ? <blockquote className="ad-quote">{report.note}</blockquote> : null}
                {report.sentinel ? <SentinelNote view={report.sentinel} /> : null}
                <div className="ac-actions">
                  {live && item ? (
                    <button
                      type="button"
                      className="ac-btn ac-btn--small ac-btn--bad"
                      disabled={busy !== null}
                      onClick={() =>
                        ask({
                          ...takeDown(item.name, admin),
                          run: (note, checked) =>
                            act(report.id, 'POST', `/api/v1/staff/workshop/${seg(report.target)}/remove`, { note, hide: checked.has('hide'), refund: checked.has('refund') }, `${item.name} is down.`),
                        })
                      }
                    >
                      Take it down
                    </button>
                  ) : null}
                  {event && event.status === 'live' ? (
                    <button
                      type="button"
                      className="ac-btn ac-btn--small ac-btn--bad"
                      disabled={busy !== null}
                      onClick={() =>
                        ask({
                          title: `Take ${event.title} down?`, body: 'It leaves What’s on and the feed. Open reports about it are closed.', action: 'Take it down', tone: 'bad', reason: 'Why',
                          run: (reason) => act(report.id, 'POST', `/api/v1/staff/club-events/${seg(report.target)}/remove`, { reason }, `${event.title} is down.`),
                        })
                      }
                    >
                      Take it down
                    </button>
                  ) : null}
                  {guild && guild.status === 'active' ? (
                    <button type="button" className="ac-btn ac-btn--small ac-btn--bad" disabled={busy !== null} onClick={() => guildStep(report, 'suspend')}>
                      Suspend
                    </button>
                  ) : null}
                  {guild && guild.status === 'suspended' ? (
                    <button type="button" className="ac-btn ac-btn--small" disabled={busy !== null} onClick={() => guildStep(report, 'restore')}>
                      Restore
                    </button>
                  ) : null}
                  {guild && guild.status !== 'disbanded' ? (
                    <button type="button" className="ac-btn ac-btn--small ac-btn--quiet" disabled={busy !== null} onClick={() => guildStep(report, 'disband')}>
                      Disband
                    </button>
                  ) : null}
                  {guild ? (
                    <Link className="ac-btn ac-btn--small ac-btn--quiet" href={`/guilds/${seg(report.target)}`}>
                      Open crew
                    </Link>
                  ) : null}
                  {card ? (
                    <Link className="ac-btn ac-btn--small ac-btn--quiet" href={`/u/${seg(card.handle)}`}>
                      Open profile
                    </Link>
                  ) : null}
                  <button type="button" className="ac-btn ac-btn--small ac-btn--paper" disabled={busy !== null} onClick={() => close(report, 'resolved')}>
                    Handled
                  </button>
                  <button type="button" className="ac-btn ac-btn--small ac-btn--quiet" disabled={busy !== null} onClick={() => close(report, 'dismissed')}>
                    Nothing wrong
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <Toast said={said} />
      {dialog}
    </Gate>
  );
}

// ---- Workshop review -----------------------------------------------------------------------------------

const SHELF: ReadonlyArray<{ readonly value: platform.WorkshopStatus; readonly label: string }> = [
  { value: 'pending', label: 'To review' },
  { value: 'active', label: 'In the shop' },
  { value: 'rejected', label: 'Rejected' },
  { value: 'retired', label: 'Off the shelf' },
  { value: 'removed', label: 'Removed' },
];

function WorkshopQueue(): ReactElement {
  const { player } = usePlayer();
  const admin = player ? isAdmin(player.role) : false;
  const [status, setStatus] = useState<platform.WorkshopStatus>('pending');
  const queue = useApi<platform.StaffWorkshopResponse>(`/api/v1/staff/workshop?status=${status}`);
  const { busy, said, act } = useAct(queue.reload);
  const { ask, dialog } = useAsk();
  const items = queue.data?.items ?? [];
  const at = (id: string, step: string): string => `/api/v1/staff/workshop/${seg(id)}/${step}`;
  return (
    <>
      <Pills label="Which drawings" options={SHELF} value={status} onChange={setStatus} />
      <Gate loading={queue.data === undefined} error={queue.error}>
        {items.length === 0 ? (
          <Empty icon="pencil" title={status === 'pending' ? 'The queue is clear' : 'Nothing here'}>
            {status === 'pending' ? 'New drawings from players wait here until someone looks at them.' : 'No drawings in this pile.'}
          </Empty>
        ) : (
          <ul className="ad-pieces">
            {items.map((item) => (
              <li key={item.id} className="ac-card ad-piece">
                <div className="ad-piece-art">
                  <span className={`wr-art wr-art--${item.kind} ad-art ad-art--big`}>
                    <ItemArt art={item.art} label={item.name} />
                  </span>
                  {/* The size it is really seen at: a drawing can read differently small. */}
                  <span className={`wr-art wr-art--${item.kind} ad-art ad-art--small`}>
                    <ItemArt art={item.art} />
                  </span>
                </div>
                <div className="ad-shown-text">
                  <strong className="ad-piece-name">{item.name}</strong>
                  <span className="ac-dim ac-small">
                    {KIND_LABEL[item.kind]} · {item.creator ? <Link href={`/u/${seg(item.creator)}`}>@{item.creator}</Link> : 'creator gone'} · sent {timeAgo(item.submittedAt)}
                  </span>
                  {item.description ? <span>{item.description}</span> : <span className="ac-dim">No description.</span>}
                  <span className="ad-facts">
                    <Tickets amount={item.price} />
                    {status === 'pending' ? null : (
                      <>
                        <span>{count(item.sold)} sold</span>
                        <span>{count(item.owners)} own it</span>
                      </>
                    )}
                    {item.reports > 0 ? (
                      <Link className="ad-flag" href="/admin/reports">
                        {count(item.reports)} open {item.reports === 1 ? 'report' : 'reports'}
                      </Link>
                    ) : null}
                  </span>
                  {item.note ? <blockquote className="ad-quote">{item.note}</blockquote> : null}
                </div>
                <div className="ac-actions">
                  {item.status === 'pending' ? (
                    <>
                      <button
                        type="button"
                        className="ac-btn ac-btn--small"
                        disabled={busy !== null}
                        onClick={() =>
                          ask({
                            title: `Put ${item.name} on sale?`,
                            body: `It goes on the Community shelf at ${count(item.price)} tickets under @${item.creator ?? 'its creator'}, who is told.`,
                            action: 'Approve',
                            run: () => act(item.id, 'POST', at(item.id, 'approve'), {}, `${item.name} is in the shop.`),
                          })
                        }
                      >
                        Approve
                      </button>
                      <button
                        type="button"
                        className="ac-btn ac-btn--small ac-btn--bad"
                        disabled={busy !== null}
                        onClick={() =>
                          ask({
                            title: `Reject ${item.name}?`,
                            body: 'It is never listed. The creator reads your note and can draw it again.',
                            action: 'Reject',
                            tone: 'bad',
                            reason: 'What the creator is told',
                            run: (note) => act(item.id, 'POST', at(item.id, 'reject'), { note }, `${item.name} was rejected.`),
                          })
                        }
                      >
                        Reject
                      </button>
                    </>
                  ) : null}
                  {item.status === 'active' || item.status === 'retired' ? (
                    <button
                      type="button"
                      className="ac-btn ac-btn--small ac-btn--bad"
                      disabled={busy !== null}
                      onClick={() =>
                        ask({
                          ...takeDown(item.name, admin, item.status === 'retired'),
                          run: (note, checked) =>
                            act(item.id, 'POST', at(item.id, 'remove'), { note, hide: item.status === 'retired' || checked.has('hide'), refund: checked.has('refund') }, `${item.name} is down.`),
                        })
                      }
                    >
                      {item.status === 'retired' ? 'Hide everywhere' : 'Take it down'}
                    </button>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Gate>
      <Toast said={said} />
      {dialog}
    </>
  );
}

// ---- Tickets (admins) ----------------------------------------------------------------------------------

function TicketsDesk(): ReactElement {
  const [typed, setTyped] = useState('');
  const [handle, setHandle] = useState<string | null>(null);
  const [delta, setDelta] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<Said | null>(null);
  const [extra, setExtra] = useState<{ readonly of: string; readonly lines: readonly platform.StaffLedgerLine[]; readonly next: string | null } | null>(null);
  // One key per adjustment as typed: a double tap, or a retry after a lost answer, lands once.
  const key = useRef('');
  const path = handle ? `/api/v1/staff/ledger?handle=${seg(handle)}&limit=20` : null;
  const ledger = useApi<platform.StaffLedgerResponse>(path);
  const { ask, dialog } = useAsk();
  const data = ledger.data;
  const more = extra && extra.of === path ? extra : null;
  const lines = [...(data?.data ?? []), ...(more?.lines ?? [])];
  const next = more ? more.next : (data?.page.nextCursor ?? null);
  const amount = Number(delta);

  async function send<T>(work: Promise<{ ok: boolean; message: string; data: T | null }>, done: (data: T | null) => string): Promise<void> {
    setBusy(true);
    const res = await work;
    setBusy(false);
    setSaid(res.ok ? { tone: 'good', text: done(res.data) } : { tone: 'bad', text: res.message });
    if (!res.ok) return;
    setExtra(null);
    ledger.reload();
  }

  async function adjust(): Promise<void> {
    if (!data) return;
    key.current ||= crypto.randomUUID();
    const command: platform.AdjustTicketsCommand = { handle: data.handle, delta: amount, reason: reason.trim() };
    await send(api<platform.AdjustTicketsResponse>('POST', '/api/v1/staff/tickets', command, { 'Idempotency-Key': key.current }), (answer) => {
      key.current = '';
      setDelta('');
      setReason('');
      return `Done. @${data.handle} now has ${count(answer?.balance ?? 0)} tickets.`;
    });
  }

  async function loadMore(): Promise<void> {
    if (!path || !next) return;
    setBusy(true);
    const res = await api<platform.StaffLedgerResponse>('GET', `${path}&before=${encodeURIComponent(next)}`);
    setBusy(false);
    if (res.ok && res.data) setExtra({ of: path, lines: [...(more?.lines ?? []), ...res.data.data], next: res.data.page.nextCursor });
    else setSaid({ tone: 'bad', text: res.message });
  }

  return (
    <>
      <form
        className="ad-lookup"
        onSubmit={(event) => {
          event.preventDefault();
          setSaid(null);
          setHandle(handleOf(typed) || null);
        }}
      >
        <label className="ac-field">
          <span>Player</span>
          <input className="ac-input" value={typed} onChange={(event) => setTyped(event.target.value)} placeholder="username" autoCapitalize="none" autoComplete="off" spellCheck={false} maxLength={40} required />
        </label>
        <button type="submit" className="ac-btn">
          Look up
        </button>
      </form>

      {handle === null ? (
        <Empty icon="ticket" title="Whose tickets?">
          Type a username to read every ticket that player earned or spent, and who was behind each staff line.
        </Empty>
      ) : (
        <Gate loading={data === undefined} error={ledger.error}>
          {data ? (
            <div className="ac-cols">
              <Section title={`@${data.handle}'s ledger`}>
                <dl className="ad-purse">
                  <div>
                    <dt>Balance</dt>
                    <dd>
                      <Sprite name="ticket" size={24} />
                      {count(data.balance)}
                    </dd>
                  </div>
                  <div>
                    <dt>Earned in all</dt>
                    <dd>{count(data.lifetimeEarned)}</dd>
                  </div>
                </dl>
                {lines.length === 0 ? (
                  <p className="ac-dim">No tickets have moved yet.</p>
                ) : (
                  <ol className="ac-rows">
                    {lines.map((line) => (
                      <li key={line.id} className="ac-row ad-line">
                        <span className="ad-amount" data-sign={line.amount < 0 ? 'minus' : 'plus'}>
                          {line.amount > 0 ? '+' : '−'}
                          {count(Math.abs(line.amount))}
                        </span>
                        <span className="ac-player-text">
                          <span className="ad-line-memo">{line.memo ?? line.kind}</span>
                          <span className="ac-player-sub">
                            {line.kind} · {timeAgo(line.at)}
                            {line.by ? ` · by @${line.by}` : ''} · balance {count(line.balance)}
                          </span>
                        </span>
                        {line.itemId ? (
                          <button
                            type="button"
                            className="ac-btn ac-btn--small ac-btn--quiet"
                            disabled={busy}
                            onClick={() => {
                              const itemId = line.itemId ?? '';
                              ask({
                                title: `Refund ${line.memo ?? 'this purchase'}?`,
                                body: `@${data.handle} gets ${count(Math.abs(line.amount))} tickets back and the item leaves their locker. A purchase is refunded once.`,
                                action: 'Refund',
                                reason: 'Why (the player sees this)',
                                run: (why) => {
                                  const command: platform.RefundItemCommand = { handle: data.handle, itemId, reason: why };
                                  return send(api<platform.RefundItemResponse>('POST', '/api/v1/staff/refunds', command), (answer) => `Refunded ${count(answer?.refunded ?? 0)} tickets.`);
                                },
                              });
                            }}
                          >
                            Refund
                          </button>
                        ) : null}
                      </li>
                    ))}
                  </ol>
                )}
                {next ? (
                  <button type="button" className="ac-btn ac-btn--quiet ad-more" disabled={busy} onClick={() => void loadMore()}>
                    {busy ? 'Loading…' : 'Older lines'}
                  </button>
                ) : null}
              </Section>

              <Section title="Give or take">
                <form
                  className="ac-card ac-form"
                  onSubmit={(event) => {
                    event.preventDefault();
                    void adjust();
                  }}
                >
                  <label className="ac-field">
                    <span>Tickets</span>
                    <input
                      className="ac-input"
                      type="number"
                      inputMode="numeric"
                      step={1}
                      value={delta}
                      onChange={(event) => {
                        key.current = '';
                        setDelta(event.target.value);
                      }}
                      placeholder="50, or -50 to take back"
                      required
                    />
                    <span className="ac-hint">A minus sign takes tickets away. A balance never goes below zero.</span>
                  </label>
                  <label className="ac-field">
                    <span>Why</span>
                    <input
                      className="ac-input"
                      value={reason}
                      onChange={(event) => {
                        key.current = '';
                        setReason(event.target.value);
                      }}
                      maxLength={120}
                      required
                    />
                    <span className="ac-hint">The player reads this in their own history. Your name is kept on the staff record.</span>
                  </label>
                  <button type="submit" className="ac-btn ac-btn--wide" disabled={busy || !Number.isInteger(amount) || amount === 0 || reason.trim() === ''}>
                    {amount < 0 ? `Take ${count(Math.abs(amount))} from @${data.handle}` : `Give ${Number.isInteger(amount) ? count(amount) : ''} to @${data.handle}`}
                  </button>
                </form>
              </Section>
            </div>
          ) : null}
        </Gate>
      )}
      <Toast said={said} />
      {dialog}
    </>
  );
}

// ---- Scores --------------------------------------------------------------------------------------------

function ScoresDesk(): ReactElement {
  const off = useApi<platform.StaffExclusionsResponse>('/api/v1/staff/scores/exclusions');
  const { lines: list, button: older } = useMore('/api/v1/staff/scores/exclusions', off, (page) => page.exclusions);
  const boards = useApi<platform.ScoreBoardsResponse>('/api/v1/scores/boards');
  const { busy, said, act } = useAct(off.reload);
  const { ask, dialog } = useAsk();
  const [typed, setTyped] = useState('');
  const [board, setBoard] = useState('*');
  const [reason, setReason] = useState('');
  const boardName = (id: string): string => (id === '*' ? 'Every board' : (boards.data?.boards.find((b) => b.id === id)?.name ?? id));
  const at = (handle: string): string => `/api/v1/staff/scores/exclusions/${seg(handle)}`;

  async function remove(): Promise<void> {
    const handle = handleOf(typed);
    const res = await act('add', 'PUT', at(handle), { board, reason: reason.trim() }, `@${handle} is off ${boardName(board).toLowerCase()}.`);
    if (!res.ok) return;
    setTyped('');
    setReason('');
  }

  return (
    <div className="ac-cols">
      <Section title="Off the boards">
        <Gate loading={off.data === undefined} error={off.error}>
          {list.length === 0 ? (
            <Empty icon="trophy" title="Everyone is on the boards">
              A player taken off a board for cheating or abuse is listed here until someone puts them back.
            </Empty>
          ) : (
            <ul className="ac-rows">
              {list.map((row) => (
                <li key={`${row.handle}:${row.board}`} className="ac-row">
                  <span className="ac-player-text ad-grow">
                    <span className="ac-player-name">
                      <Link href={`/u/${seg(row.handle)}`}>@{row.handle}</Link>
                      <span className="ac-tag">{boardName(row.board)}</span>
                    </span>
                    <span className="ad-log-why">“{row.reason}”</span>
                    <span className="ac-player-sub">
                      {row.by ? `by @${row.by} · ` : ''}
                      {timeAgo(row.at)}
                    </span>
                  </span>
                  <button
                    type="button"
                    className="ac-btn ac-btn--small ac-btn--quiet"
                    disabled={busy !== null}
                    onClick={() =>
                      ask({
                        title: `Put @${row.handle} back?`,
                        body: `Their scores count again on ${boardName(row.board).toLowerCase()}.`,
                        action: 'Put back',
                        reason: 'Why (kept on the record)',
                        run: (why) => act(row.handle, 'DELETE', at(row.handle), { board: row.board, reason: why }, `@${row.handle} is back.`),
                      })
                    }
                  >
                    Put back
                  </button>
                </li>
              ))}
            </ul>
          )}
          {older}
        </Gate>
      </Section>

      <Section title="Take a player off">
        <form
          className="ac-card ac-form"
          onSubmit={(event) => {
            event.preventDefault();
            void remove();
          }}
        >
          <label className="ac-field">
            <span>Player</span>
            <input className="ac-input" value={typed} onChange={(event) => setTyped(event.target.value)} placeholder="username" autoCapitalize="none" autoComplete="off" spellCheck={false} maxLength={40} required />
          </label>
          <label className="ac-field">
            <span>Board</span>
            <select className="ac-input" value={board} onChange={(event) => setBoard(event.target.value)}>
              <option value="*">Every board</option>
              {boards.data?.boards.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.game ? `${b.game.name}: ${b.name}` : b.name}
                </option>
              ))}
            </select>
          </label>
          <label className="ac-field">
            <span>Why</span>
            <input className="ac-input" value={reason} onChange={(event) => setReason(event.target.value)} maxLength={300} required />
            <span className="ac-hint">Their plays are kept. They just stop being ranked, here and in events on that game.</span>
          </label>
          <button type="submit" className="ac-btn ac-btn--bad ac-btn--wide" disabled={busy !== null}>
            Take off the board
          </button>
        </form>
      </Section>
      <Toast said={said} />
      {dialog}
    </div>
  );
}

// ---- Texts (admins): counts and estimates, never a phone number ----------------------------------------

const DAYS: ReadonlyArray<{ readonly value: string; readonly label: string }> = [
  { value: '7', label: '7 days' },
  { value: '30', label: '30 days' },
  { value: '90', label: '90 days' },
];

/** "eventStarting" as "Event starting". */
const words = (kind: string): string => kind.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[._]/g, ' ').replace(/^./, (c) => c.toUpperCase()).replace(/ ./g, (c) => c.toLowerCase());

/** Why a text was held back, finishing "Not sent: 2 …". */
const HELD: Readonly<Record<string, string>> = { no_phone: 'had no phone', stopped: 'had replied STOP', category_off: 'had this kind off' };

function TextsDesk(): ReactElement {
  const [days, setDays] = useState('30');
  const stats = useApi<platform.StaffTextStatsResponse>(`/api/v1/staff/texts/stats?days=${days}`);
  const data = stats.data;
  return (
    <>
      <Notice>Every number here is a count or an estimate. No phone number or message reaches this page.</Notice>
      <Pills label="Period" options={DAYS} value={days} onChange={setDays} />
      <Gate loading={data === undefined} error={stats.error}>
        {data ? (
          <>
            <dl className="ad-purse">
              <div>
                <dt>Spent today (estimate)</dt>
                <dd>{usd(data.budget.spentTodayUsd)}</dd>
                <dd className="ad-purse-sub">of {usd(data.budget.dailyUsd)} a day</dd>
              </div>
              <div>
                <dt>Spent this month (estimate)</dt>
                <dd>{usd(data.budget.spentMonthUsd)}</dd>
                <dd className="ad-purse-sub">of {usd(data.budget.monthlyUsd)} a month</dd>
              </div>
            </dl>
            {data.kinds.every((kind) => kind.requested === 0) ? (
              <Empty icon="mail" title="No texts in this period">
                A text is only sent to a player who verified a phone and turned that kind on.
              </Empty>
            ) : (
              <ul className="ad-stack">
                {data.kinds
                  .filter((kind) => kind.requested > 0)
                  .map((kind) => {
                    const held = Object.entries(kind.suppressed).filter(([, n]) => n > 0);
                    // A code text carries no link, and nobody is meant to come back because of one.
                    const code = kind.kind === 'verify_code';
                    const tiles: ReadonlyArray<readonly [string, string, string?]> = [
                      ['Asked for', count(kind.requested)],
                      ['Sent', count(kind.sent)],
                      ['Delivered', count(kind.delivered)],
                      ['Failed', count(kind.failed)],
                      ...(code ? [] : [['Opened the link', count(kind.clicks), percent(kind.clickRate)] as const]),
                      ['Replied STOP', count(kind.stops)],
                      ['Cost (estimate)', usd(kind.costUsd)],
                    ];
                    return (
                      <li key={kind.kind} className="ac-card">
                        <h3>{words(kind.kind)}</h3>
                        <dl className="ad-counts">
                          {tiles.map(([label, value, note]) => (
                            <div key={label}>
                              <dt>{label}</dt>
                              <dd>{value}</dd>
                              {note ? <dd className="ad-counts-note">{note}</dd> : null}
                            </div>
                          ))}
                        </dl>
                        {held.length > 0 ? <p className="ac-dim ac-small">Not sent: {held.map(([why, n]) => `${count(n)} ${HELD[why] ?? words(why).toLowerCase()}`).join(', ')}.</p> : null}
                        {code ? null : kind.effect.sent.texts + kind.effect.holdout.texts === 0 ? (
                          <p className="ac-dim ac-small">No texts sent yet, so no estimate.</p>
                        ) : (
                          <div className="ad-estimate">
                            <strong>Did it bring players back? An estimate.</strong>
                            <span>
                              With a text: {count(kind.effect.sent.played)} of {count(kind.effect.sent.texts)} played within a day ({percent(kind.effect.sent.rate)}).
                            </span>
                            <span>
                              Held back on purpose ({data.holdoutPercent}%): {count(kind.effect.holdout.played)} of {count(kind.effect.holdout.texts)} played ({percent(kind.effect.holdout.rate)}).
                            </span>
                            <span>
                              Difference: {kind.effect.difference === null ? 'too few texts to say' : `${(kind.effect.difference * 100).toFixed(1)} points`}
                              {kind.effect.costPerReturnUsd === null ? '' : `, about ${usd(kind.effect.costPerReturnUsd)} per player who came back`}.
                            </span>
                            <span className="ac-dim ac-small">Two small groups compared. This does not prove a text caused anything.</span>
                          </div>
                        )}
                      </li>
                    );
                  })}
              </ul>
            )}
          </>
        ) : null}
      </Gate>
    </>
  );
}

// ---- Afterclass+ ---------------------------------------------------------------------------------------

function PlusDesk(): ReactElement {
  const loaded = useApi<platform.StaffPlusResponse>('/api/v1/staff/plus');
  const data = loaded.data;
  const tiles: ReadonlyArray<readonly [string, number]> = data
    ? [
        ['Subscribed now', data.active],
        ['Of those, cancelling', data.cancelling],
        ['Payment failing', data.pastDue],
        ['Ever subscribed', data.ever],
        ['Starter packs sold', data.catalogue.starterPacks],
        ['Season passes sold', data.catalogue.seasonPasses],
        ['Drops sold', data.catalogue.drops],
        ['Refunded or disputed', data.catalogue.revoked],
      ]
    : [];
  return (
    <>
      <Notice>Counts of players at your school, kept in step with Stripe: subscriptions, then store purchases paid and kept. Load-test accounts are never counted. No name or payment detail reaches this page.</Notice>
      <Gate loading={data === undefined} error={loaded.error}>
        <dl className="ad-counts">
          {tiles.map(([label, n]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{count(n)}</dd>
            </div>
          ))}
        </dl>
      </Gate>
    </>
  );
}

// ---- Ambassadors ---------------------------------------------------------------------------------------

const AMB_STATES = [
  { value: 'pending', label: 'To review' },
  { value: 'active', label: 'Ambassadors' },
  { value: 'declined', label: 'Declined' },
  { value: 'removed', label: 'Ended' },
] as const;

function AmbassadorsDesk(): ReactElement {
  const [status, setStatus] = useState<platform.AmbassadorState>('pending');
  const [term, setTerm] = useState(''); // '' is the current term, the server's default
  const path = `/api/v1/staff/ambassadors?status=${status}${term ? `&term=${encodeURIComponent(term)}` : ''}`;
  const list = useApi<platform.StaffAmbassadorsResponse>(path);
  const { busy, said, act } = useAct(list.reload);
  const { ask, dialog } = useAsk();
  const step = (id: string, action: 'approve' | 'decline' | 'remove', reason: string, done: string) =>
    act(id, 'POST', `/api/v1/staff/ambassadors/${seg(id)}/${action}`, reason ? { reason } : {}, done);
  const rows = list.data?.ambassadors ?? [];
  return (
    <>
      <Pills label="Which ambassadors" value={status} onChange={setStatus} options={AMB_STATES} />
      {list.data && list.data.terms.length > 1 ? (
        <label className="ac-field">
          <span>Term</span>
          <select className="ac-input" value={term || list.data.term} onChange={(event) => setTerm(event.target.value)}>
            {list.data.terms.map((t) => (
              <option key={t} value={t}>
                {platformTerm(t)}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      <Gate loading={list.data === undefined} error={list.error}>
        {rows.length === 0 ? (
          <Empty icon="crown" title={status === 'pending' ? 'No applications waiting' : 'Nobody here'}>
            Players apply from the Ambassadors page with a short reason. Approving starts counting their invite link for the term; it never pays money.
          </Empty>
        ) : (
          <ul className="ad-stack">
            {rows.map((row) => (
              <li key={row.id} className="ac-card ad-report">
                <p className="ad-report-head">
                  <span className="ac-tag">{platformTerm(row.term)}</span>
                  <span className="ac-dim ac-small">
                    applied <time dateTime={row.appliedAt}>{timeAgo(row.appliedAt)}</time>
                  </span>
                </p>
                <PlayerChip card={row.card} size={48} />
                <blockquote className="ad-quote">{row.reason}</blockquote>
                {row.numbers ? (
                  <p className="ac-dim ac-small">
                    Link opened {count(row.numbers.opens)} · {count(row.numbers.signups)} signed up · {count(row.numbers.played)} played
                  </p>
                ) : null}
                <div className="ac-actions">
                  {row.status === 'pending' ? (
                    <>
                      <button
                        type="button"
                        className="ac-btn ac-btn--small"
                        disabled={busy !== null}
                        onClick={() =>
                          ask({
                            title: `Make @${row.card.handle} an ambassador?`,
                            body: 'Their invite link starts counting now, until the term ends. They get the badge and earn tickets for students who play.',
                            action: 'Approve',
                            run: () => step(row.id, 'approve', '', `@${row.card.handle} is an ambassador.`),
                          })
                        }
                      >
                        Approve
                      </button>
                      <button
                        type="button"
                        className="ac-btn ac-btn--small ac-btn--quiet"
                        disabled={busy !== null}
                        onClick={() =>
                          ask({
                            title: `Decline @${row.card.handle}?`,
                            body: 'They are told the application was not accepted, without your reason. They can apply again next term.',
                            action: 'Decline',
                            tone: 'bad',
                            reason: 'Why (kept on the staff record)',
                            run: (why) => step(row.id, 'decline', why, 'Declined.'),
                          })
                        }
                      >
                        Decline
                      </button>
                    </>
                  ) : null}
                  {row.status === 'active' ? (
                    <button
                      type="button"
                      className="ac-btn ac-btn--small ac-btn--bad"
                      disabled={busy !== null}
                      onClick={() =>
                        ask({
                          title: `End @${row.card.handle}'s ambassadorship?`,
                          body: 'The badge goes, their link stops counting for the program and no certificate is issued. Tickets they earned stay theirs.',
                          action: 'End it',
                          tone: 'bad',
                          reason: 'Why (kept on the staff record)',
                          run: (why) => step(row.id, 'remove', why, 'Ended.'),
                        })
                      }
                    >
                      End ambassadorship
                    </button>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Gate>
      <Toast said={said} />
      {dialog}
    </>
  );
}

/** "Fall 2026" from a term label. */
const platformTerm = (label: string): string => platform.termByLabel(label)?.name ?? label;

// ---- Which room a path opens ---------------------------------------------------------------------------

const ROOMS_OF_DESK: Readonly<Record<string, { readonly title: string; readonly lede: string; readonly icon: SpriteName; readonly adminOnly?: boolean; readonly body: () => ReactElement }>> = {
  reports: { title: 'Reports', lede: 'What players flagged, with the thing itself in front of you.', icon: 'eye', body: Reports },
  guilds: { title: 'Crews', lede: 'Any crew by its address, reported or not. Each step needs a reason.', icon: 'banner', body: GuildsDesk },
  clubs: { title: 'Clubs', lede: 'A mark says staff checked. Ask for proof before you give one.', icon: 'flag', body: ClubsDesk },
  workshop: { title: 'Workshop review', lede: 'Look at every drawing before it is sold. You cannot review your own.', icon: 'pencil', body: WorkshopQueue },
  tickets: { title: 'Tickets', lede: 'Every ticket a player earned or spent. Each change needs a reason.', icon: 'ticket', adminOnly: true, body: TicketsDesk },
  scores: { title: 'Scores', lede: 'Take a player off a board, or put them back. Their plays are never deleted.', icon: 'trophy', body: ScoresDesk },
  ambassadors: { title: 'Ambassadors', lede: 'Approve or decline applications. Every number is counted from invite records.', icon: 'crown', adminOnly: true, body: AmbassadorsDesk },
  board: { title: 'Money board', lede: 'What came in, why it moved and what nobody has measured. Totals, never a person.', icon: 'star', adminOnly: true, body: BoardDesk },
  growth: { title: 'Growth', lede: 'Sign-ups, first plays and returns, by week, source and invite.', icon: 'star', adminOnly: true, body: GrowthDesk },
  visits: { title: 'Visits', lede: 'How long a visit runs, where it goes and where it ends.', icon: 'clock', adminOnly: true, body: SittingsDesk },
  liveops: { title: 'LiveOps', lede: 'Finals study breaks, quiet breaks and term dates, from the campus calendar.', icon: 'clock', body: LiveOpsDesk },
  plus: { title: 'Afterclass+', lede: 'How many players subscribe, cancel or have a failing payment.', icon: 'plus', adminOnly: true, body: PlusDesk },
  texts: { title: 'Texts', lede: 'What was sent, what it cost and whether it seemed to help.', icon: 'mail', adminOnly: true, body: TextsDesk },
  activity: { title: 'Activity', lede: 'Who did what, to what, and why. Newest first.', icon: 'clock', body: () => <ActivityList limit={100} paged /> },
};

export function DeskSection(): ReactElement {
  const { section } = useParams<{ section: string }>();
  const room = ROOMS_OF_DESK[section];
  if (!room) {
    return (
      <DeskRoom title="Staff desk" lede="There is no room by that name." icon="shield">
        <Empty
          icon="lock"
          title="No such room"
          action={
            <Link className="ac-btn" href="/admin">
              Back to the desk
            </Link>
          }
        />
      </DeskRoom>
    );
  }
  const Body = room.body;
  return (
    <DeskRoom title={room.title} lede={room.lede} icon={room.icon} {...(room.adminOnly ? { adminOnly: true } : {})}>
      <Body />
    </DeskRoom>
  );
}
