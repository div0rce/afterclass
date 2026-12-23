'use client';

// apps/web — the events room: what is on, what is coming, and one event up close with its rules,
// its clock, who is in and how it stands. Where an event stands is the server's word; the clock
// here only counts down to the next moment the server named, then asks again.
import './events.css';
import { useEffect, useState, type ReactElement, type ReactNode } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import type { platform } from '@quad/core';
import { useApi } from './api';
import { countdownParts } from './countdown';
import { ItemArt, Sprite } from './pixels';
import { usePlayer } from './player';
import { Toast, ordinal, seg, timeAgo, useAct, useConfirm } from './social';
import { SlotLine } from './sponsor-line';
import { Empty, Gate, Notice, Pills, PlayerChip, Room, Section, Tickets } from './ui';

type Summary = platform.EventSummary;
type Detail = platform.EventDetail;
type Entrant = platform.EventEntrant;

export const STATE_LABEL: Readonly<Record<platform.EventState, string>> = {
  draft: 'Draft',
  upcoming: 'Announced',
  registration: 'Entries open',
  closed: 'Entries closed',
  live: 'Live',
  ended: 'Results pending',
  completed: 'Finished',
  cancelled: 'Cancelled',
};

const ENTRY_STATUS: Readonly<Record<platform.EventEntryStatus, string>> = { registered: 'In', withdrawn: 'Withdrawn', forfeit: 'Forfeit', disqualified: 'Disqualified' };

export const nameOf = (entrant: Entrant | undefined): string => (entrant?.card ? (entrant.card.displayName ?? `@${entrant.card.handle}`) : (entrant?.guild?.name ?? 'Gone'));

export function roundName(round: number, rounds: number): string {
  return round === rounds ? 'Final' : round === rounds - 1 ? 'Semifinals' : round === rounds - 2 ? 'Quarterfinals' : `Round ${round}`;
}

export const moment = (iso: string): string => new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const utcDay = (day: string): string => new Date(day).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });

/** The next moment an event is waiting for, and what to call the wait. */
function nextMoment(event: Summary): { readonly label: string; readonly at: string } | null {
  switch (event.state) {
    case 'upcoming':
      return { label: 'Entries open in', at: event.registrationOpensAt };
    case 'registration':
      return { label: 'Entries close in', at: event.registrationClosesAt };
    case 'closed':
      return { label: 'Starts in', at: event.startsAt };
    case 'live':
      return { label: 'Ends in', at: event.endsAt };
    default:
      return null;
  }
}

function whenLine(event: Summary, now: number): string {
  switch (event.state) {
    case 'upcoming':
      return `Entries open ${timeAgo(event.registrationOpensAt, now)}`;
    case 'registration':
      return `Entries close ${timeAgo(event.registrationClosesAt, now)}`;
    case 'closed':
      return `Starts ${timeAgo(event.startsAt, now)}`;
    case 'live':
      return `Ends ${timeAgo(event.endsAt, now)}`;
    case 'ended':
      return 'Over. Results soon';
    case 'completed':
      return `Finished ${timeAgo(event.endsAt, now)}`;
    case 'cancelled':
      return 'Cancelled';
    default:
      return 'Draft';
  }
}

// ---- The list ----------------------------------------------------------------------------------------

/** One event as a ticket stub: what kind on the stub, what and when on the body. */
export function EventCard({ event, now, href }: { readonly event: Summary; readonly now: number; readonly href: string }): ReactElement {
  const top = event.prizes.find((prize) => prize.rank === 1) ?? event.prizes[0];
  return (
    <Link className="ev-card" data-state={event.state} href={href}>
      <span className="ev-stub">
        <Sprite name={event.format === 'bracket' ? 'bracket' : 'trophy'} size={30} />
        <span>{event.format === 'bracket' ? 'Bracket' : 'Top score'}</span>
      </span>
      <span className="ev-card-body">
        <span className="ev-kicker">
          {event.state === 'live' ? <span className="ev-live">Live</span> : null}
          {event.game?.name ?? 'Afterclass'} · {event.entryKind === 'guild' ? 'Guilds' : 'Solo'}
          {event.inviteOnly ? ' · Invite only' : ''}
        </span>
        <strong className="ev-card-title">{event.title}</strong>
        <span className="ev-when">{whenLine(event, now)}</span>
        <span className="ev-facts">
          <span>
            {event.entries.toLocaleString('en-US')}
            {event.capacity ? ` of ${event.capacity.toLocaleString('en-US')}` : ''} in
          </span>
          {top && top.tickets > 0 ? (
            <span>
              1st wins <Tickets amount={top.tickets} />
            </span>
          ) : null}
          {top?.item ? <span>{top.item.name}</span> : null}
          {event.entered ? <span className="ev-in">You are in</span> : null}
        </span>
      </span>
    </Link>
  );
}

export function Events(): ReactElement {
  const { player } = usePlayer();
  const events = useApi<platform.EventsResponse>(player ? '/api/v1/events' : null);
  // Read the clock once: "in 3 hours" stays put while the page is open.
  const [now] = useState(() => Date.now());
  const data = events.data;
  const shelves: ReadonlyArray<readonly [string, readonly Summary[]]> = data
    ? [
        ['Live now', data.live],
        ['Coming up', data.upcoming],
        ['Finished', data.past],
      ]
    : [];
  const none = data !== null && data !== undefined && shelves.every(([, list]) => list.length === 0);
  return (
    <Room room="events" lede="Free competitions on your campus. Enter, play, win tickets and things to wear.">
      <Gate loading={player === undefined || (player !== null && data === undefined)} signedOut={player === null} error={events.error}>
        {none ? (
          <Empty
            icon="flag"
            title="Nothing on the board yet"
            action={
              <Link className="ac-btn" href="/scores">
                See the scores
              </Link>
            }
          >
            The next event is announced here, and in your inbox once you enter. Until then the scoreboards never close.
          </Empty>
        ) : null}
        {shelves.map(([title, list]) =>
          list.length === 0 ? null : (
            <Section key={title} title={title}>
              <ul className="ev-list">
                {list.map((event) => (
                  <li key={event.slug}>
                    <EventCard event={event} now={now} href={`/events/${seg(event.slug)}`} />
                  </li>
                ))}
              </ul>
            </Section>
          ),
        )}
      </Gate>
    </Room>
  );
}

// ---- One event ---------------------------------------------------------------------------------------

/** The server's clock, ticking. When it reaches `target` it calls `onReach` once: the event has moved on. */
function useServerClock(serverNow: string, target: string | undefined, onReach: () => void): number {
  const start = Date.parse(serverNow);
  const [tick, setTick] = useState<{ readonly from: string; readonly now: number } | null>(null);
  useEffect(() => {
    const skew = start - Date.now();
    const goal = target ? Date.parse(target) : Infinity;
    let reached = false;
    const id = setInterval(() => {
      const now = Date.now() + skew;
      setTick({ from: serverNow, now });
      if (now >= goal && !reached) {
        reached = true;
        onReach();
      }
    }, 1000);
    return () => clearInterval(id);
  }, [serverNow, start, target, onReach]);
  return tick && tick.from === serverNow ? tick.now : start;
}

const two = (n: number): string => String(n).padStart(2, '0');

function Clock({ label, at, now }: { readonly label: string; readonly at: string; readonly now: number }): ReactElement {
  const left = countdownParts(at, now);
  const cells: ReadonlyArray<readonly [string, string]> = [
    [two(left.days), 'days'],
    [two(left.hours), 'hours'],
    [two(left.minutes), 'min'],
    [two(left.seconds), 'sec'],
  ];
  return (
    <div className="ev-clock">
      <span className="ev-clock-label">{label}</span>
      <time className="ev-digits" dateTime={at} aria-label={`${left.days} days ${left.hours} hours ${left.minutes} minutes`}>
        {cells.map(([value, unit]) => (
          <span key={unit} aria-hidden="true">
            <b>{value}</b>
            {unit}
          </span>
        ))}
      </time>
    </div>
  );
}

const STEPS: ReadonlyArray<{ readonly label: string; readonly states: readonly platform.EventState[] }> = [
  { label: 'Entries', states: ['upcoming', 'registration'] },
  { label: 'Play', states: ['closed', 'live'] },
  { label: 'Results', states: ['ended', 'completed'] },
];

/** Entries, play, results: where along that the event is. */
function Track({ state }: { readonly state: platform.EventState }): ReactElement {
  const at = STEPS.findIndex((step) => step.states.includes(state));
  return (
    <ol className="ev-track" aria-label="Where this event is">
      {STEPS.map((step, index) => (
        <li key={step.label} {...(index === at ? { 'aria-current': 'step' as const } : {})} data-done={index < at || state === 'completed' ? '' : undefined}>
          {step.label}
        </li>
      ))}
    </ol>
  );
}

/** The rules, in the words a friend would use. Every line comes from what the server sent. */
function rulesOf(event: Detail): string[] {
  const game = event.game?.name ?? 'the game';
  const unit = event.unit ?? 'points';
  const lines = ['Free to enter. Nothing to pay and no cash to win: prizes are tickets and things to wear.'];
  lines.push(
    event.entryKind === 'guild'
      ? 'Guilds enter as one team. An owner or an officer puts the guild in, and can take it out again until entries close.'
      : 'One entry each. You can withdraw until entries close.',
  );
  if (event.format === 'leaderboard') {
    if (event.window) {
      const days = event.window.from === event.window.to ? `on ${utcDay(event.window.from)}` : `from ${utcDay(event.window.from)} to ${utcDay(event.window.to)}`;
      lines.push(`Your score is your ${unit} in ${game} ${days}. Days are counted in UTC.`);
    }
    if (event.guildScoring) {
      lines.push(`A guild's score adds up its ${event.guildScoring.top} best members, each counted up to ${event.guildScoring.memberCap.toLocaleString('en-US')} ${unit}.`);
    }
    lines.push('Most at the end wins. A tie shares the place, and everyone on it wins that place.');
  } else {
    lines.push('Single elimination: lose once and you are out.');
    lines.push('The bracket is drawn when entries close. If the numbers are uneven, the top seeds skip the first round.');
    lines.push('Staff record the result of each match.');
  }
  if (event.eligibility.minAccountAgeDays) lines.push(`Your account must be at least ${event.eligibility.minAccountAgeDays} ${event.eligibility.minAccountAgeDays === 1 ? 'day' : 'days'} old.`);
  if (event.eligibility.mustHavePlayed) lines.push(`You must have played ${game} before you enter.`);
  if (event.inviteOnly) lines.push('Invite only: enter with the access code staff gave you. Each code lets in as many as staff set, until it expires.');
  if (event.capacity) lines.push(`Room for ${event.capacity.toLocaleString('en-US')} ${event.entryKind === 'guild' ? 'guilds' : 'players'}. First come, first in.`);
  return lines;
}

function refusalOf(event: Detail): ReactNode {
  const guild = event.viewer.guild?.name ?? 'your guild';
  switch (event.viewer.refusal) {
    case 'no_guild':
      return (
        <>
          This one is for guilds. <Link href="/guilds">Join or found one</Link> to get in.
        </>
      );
    case 'not_officer':
      return `Only an owner or an officer can enter ${guild}. Ask one of yours.`;
    case 'too_new':
      return `Your account is too new for this one. It needs to be ${event.eligibility.minAccountAgeDays ?? 1} days old.`;
    case 'not_played':
      return (
        <>
          Play {event.game?.name ?? 'the game'} once, then come back. <Link href="/arcade">Find it here</Link>.
        </>
      );
    case 'full':
      return 'Every spot is taken.';
    case 'not_open':
      return event.state === 'upcoming' ? 'Entries are not open yet.' : event.state === 'cancelled' ? null : 'Entries are closed.';
    default:
      return null;
  }
}

function Who({ entrant }: { readonly entrant: Entrant }): ReactElement {
  if (entrant.card) return <PlayerChip card={entrant.card} />;
  if (!entrant.guild) return <span className="ac-player ac-dim">Gone</span>;
  return (
    <Link className="ac-player" href={`/guilds/${seg(entrant.guild.slug)}`}>
      <span className="ev-guild">
        <Sprite name="banner" size={20} />
      </span>
      <span className="ac-player-text">
        <span className="ac-player-name">
          <span>{entrant.guild.name}</span>
          {entrant.guild.tag ? (
            <span className="ac-tag" title="Guild tag">
              {entrant.guild.tag}
            </span>
          ) : null}
        </span>
      </span>
    </Link>
  );
}

export function Prize({ prize }: { readonly prize: platform.EventPrize }): ReactElement {
  return (
    <span className="ev-prize">
      {prize.tickets > 0 ? <Tickets amount={prize.tickets} /> : null}
      {prize.item ? (
        <span className="ev-prize-item">
          <span>
            <ItemArt art={prize.item.art} />
          </span>
          {prize.item.name}
        </span>
      ) : null}
    </span>
  );
}

/** Everyone in, best first once there is a score. After the end, each place shows what it won. */
function Standings({ event }: { readonly event: Detail }): ReactElement {
  const final = event.state === 'completed';
  return (
    <ol className="ac-rows">
      {event.entrants.map((entrant) => {
        const prize = final && entrant.rank ? event.prizes.find((p) => p.rank === entrant.rank) : undefined;
        const you = entrant.id === event.viewer.entryId;
        return (
          <li key={entrant.id} className={you ? 'ac-row ev-row ac-row--you' : 'ac-row ev-row'} data-first={final && entrant.rank === 1 ? '' : undefined}>
            {entrant.rank ? (
              <span className="ac-rank">
                <span className="ac-sr">Rank </span>
                {entrant.rank}
              </span>
            ) : null}
            <Who entrant={entrant} />
            <span className="ac-row-end">
              {entrant.status !== 'registered' ? <span className="ev-out">{ENTRY_STATUS[entrant.status]}</span> : null}
              {prize ? <Prize prize={prize} /> : null}
              {entrant.score !== undefined ? (
                <span className="ac-score">
                  {entrant.score.toLocaleString('en-US')}
                  <span className="ac-sr">{` ${event.unit ?? 'points'}`}</span>
                </span>
              ) : null}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

/** The bracket: one round at a time on a phone, every round side by side when there is room. */
export function Bracket({
  bracket,
  entrants,
  you,
  action,
}: {
  readonly bracket: NonNullable<Detail['bracket']>;
  readonly entrants: readonly Entrant[];
  readonly you?: string | undefined;
  /** Staff: what can be done about one match. */
  readonly action?: (match: platform.EventMatch) => ReactNode;
}): ReactElement {
  const rounds = Array.from({ length: bracket.rounds }, (_, i) => i + 1);
  const [picked, setPicked] = useState<number | null>(null);
  // Open on the round being played: the first one with a match still to decide.
  const current = rounds.find((r) => bracket.matches.some((m) => m.round === r && m.status !== 'decided')) ?? bracket.rounds;
  const open = picked ?? current;
  const byId = new Map(entrants.map((e) => [e.id, e]));
  const side = (match: platform.EventMatch, id: string | undefined, score: number | undefined): ReactElement => {
    const entrant = id ? byId.get(id) : undefined;
    return (
      <span className="ev-side" data-won={id !== undefined && match.winner === id ? '' : undefined} data-you={id !== undefined && id === you ? '' : undefined}>
        {entrant?.seed ? <span className="ev-seed">{entrant.seed}</span> : null}
        <span className="ev-side-name">{id ? nameOf(entrant) : match.round === 1 ? 'Bye' : 'To be decided'}</span>
        {score !== undefined ? <span className="ac-score">{score}</span> : null}
        {id !== undefined && match.winner === id ? <Sprite name="check" size={14} /> : null}
      </span>
    );
  };
  return (
    <div className="ev-bracket-wrap">
      {bracket.rounds > 1 ? (
        <div className="ev-round-pick">
          <Pills label="Round" options={rounds.map((r) => ({ value: String(r), label: roundName(r, bracket.rounds) }))} value={String(open)} onChange={(v) => setPicked(Number(v))} />
        </div>
      ) : null}
      <div className="ev-bracket">
        {rounds.map((round) => (
          <section key={round} className="ev-round" data-open={round === open ? '' : undefined}>
            <h3>{roundName(round, bracket.rounds)}</h3>
            <ol>
              {bracket.matches
                .filter((m) => m.round === round)
                .sort((a, b) => a.slot - b.slot)
                .map((match) => (
                  <li key={match.slot} className="ev-match" data-status={match.status}>
                    {side(match, match.a, match.scoreA)}
                    {side(match, match.b, match.scoreB)}
                    {action?.(match)}
                  </li>
                ))}
            </ol>
          </section>
        ))}
      </div>
    </div>
  );
}

function Stage({ event, reload, staff }: { readonly event: Detail; readonly reload: () => void; readonly staff: boolean }): ReactElement {
  const next = nextMoment(event);
  const now = useServerClock(event.now, next?.at, reload);
  const { busy, said, act } = useAct(reload);
  const confirm = useConfirm();
  const at = `/api/v1/events/${seg(event.slug)}/enter`;
  const { viewer } = event;
  const team = event.entryKind === 'guild' ? (viewer.guild?.name ?? 'your guild') : null;
  const refusal = refusalOf(event);
  const needsCode = viewer.refusal?.startsWith('code_') === true;
  const [code, setCode] = useState('');
  const mine = event.entrants.find((entrant) => entrant.id === viewer.entryId);
  const ranked = event.entrants.some((entrant) => entrant.rank !== undefined);

  return (
    <>
      <div className="ev-stage" data-state={event.state}>
        <div className="ev-stage-main">
          <Track state={event.state} />
          {next ? (
            <Clock label={next.label} at={next.at} now={now} />
          ) : (
            <p className="ev-verdict">
              {event.state === 'completed'
                ? 'Final results are in.'
                : event.state === 'ended'
                  ? 'Over. Staff are checking the results.'
                  : event.state === 'cancelled'
                    ? 'This event was cancelled.'
                    : 'A draft. Only staff can see it.'}
            </p>
          )}
        </div>
        <div className="ev-entry">
          {viewer.status === 'registered' ? (
            <>
              <p className="ev-entered">
                <Sprite name="check" size={20} /> {team ? `${team} is in` : 'You are in'}
                {mine?.rank ? ` · ${ordinal(mine.rank)} place` : ''}
              </p>
              {viewer.canWithdraw ? (
                <button
                  type="button"
                  className="ac-btn ac-btn--quiet ac-btn--small"
                  disabled={busy !== null}
                  onClick={() =>
                    confirm.ask({
                      title: team ? `Take ${team} out?` : 'Withdraw?',
                      body: 'You can come back in while entries are open, if there is still room.',
                      action: 'Withdraw',
                      tone: 'bad',
                      run: () => act('leave', 'DELETE', at, undefined, team ? `${team} is out.` : 'You are out.'),
                    })
                  }
                >
                  Withdraw
                </button>
              ) : null}
            </>
          ) : viewer.status === 'disqualified' || viewer.status === 'forfeit' ? (
            <Notice tone="bad">
              {viewer.status === 'disqualified' ? 'Staff disqualified this entry.' : 'This entry forfeited.'}
              {mine?.note ? ` ${mine.note}` : ''}
            </Notice>
          ) : viewer.canEnter ? (
            <>
              <button type="button" className="ac-btn ac-btn--wide ev-enter" disabled={busy !== null} onClick={() => void act('enter', 'POST', at, undefined, team ? `${team} is in. Good luck.` : 'You are in. Good luck.')}>
                {busy === 'enter' ? 'Entering…' : team ? `Enter ${team}` : 'Enter'}
              </button>
              <span className="ac-hint">Free. You can withdraw until entries close.</span>
            </>
          ) : needsCode ? (
            <form
              className="ev-code"
              onSubmit={(e) => {
                e.preventDefault();
                void act('enter', 'POST', at, { code } satisfies platform.EnterEventCommand, team ? `${team} is in. Good luck.` : 'You are in. Good luck.');
              }}
            >
              <label className="ac-field">
                <span className="ev-code-label">
                  <Sprite name="lock" size={14} /> Invite only. Your access code
                </span>
                <input
                  className="ac-input ev-code-input"
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  placeholder="ABCD-EFGH-JKMN"
                  autoComplete="off"
                  autoCapitalize="characters"
                  spellCheck={false}
                  maxLength={20}
                  required
                />
              </label>
              <button type="submit" className="ac-btn ac-btn--wide ev-enter" disabled={busy !== null || code.trim() === ''}>
                {busy === 'enter' ? 'Checking…' : team ? `Enter ${team}` : 'Enter'}
              </button>
              <span className="ac-hint">Free. You can withdraw until entries close and come back without a new code.</span>
            </form>
          ) : refusal ? (
            <p className="ev-refusal">{refusal}</p>
          ) : null}
          {staff ? (
            <Link className="ac-btn ac-btn--paper ac-btn--small" href={`/admin/events/${seg(event.slug)}`}>
              <Sprite name="shield" size={14} /> Run this event
            </Link>
          ) : null}
        </div>
      </div>

      <div className="ac-cols">
        <div className="ac-stack">
          {event.bracket ? (
            <Section title="Bracket">
              <Bracket bracket={event.bracket} entrants={event.entrants} you={viewer.entryId} />
            </Section>
          ) : null}
          <Section title={event.state === 'completed' ? 'Final results' : ranked ? 'Standings' : `Who is in (${event.entries.toLocaleString('en-US')})`}>
            {event.entrants.length === 0 ? (
              <Empty icon="flag" title="Nobody yet">
                {viewer.canEnter ? 'Be the first one in.' : 'Entrants show up here as they enter.'}
              </Empty>
            ) : (
              <Standings event={event} />
            )}
          </Section>
        </div>

        <div className="ac-stack">
          {event.prizes.length > 0 ? (
            <Section title="Prizes">
              <ol className="ev-prizes">
                {event.prizes.map((prize) => (
                  <li key={prize.rank} data-rank={prize.rank}>
                    <span className="ev-place">{ordinal(prize.rank)}</span>
                    <Prize prize={prize} />
                  </li>
                ))}
              </ol>
            </Section>
          ) : null}
          <Section title="How it works">
            <ul className="ac-card ev-rules">
              {rulesOf(event).map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </Section>
          <Section title="When">
            <dl className="ac-card ev-times">
              {(
                [
                  ['Entries open', event.registrationOpensAt],
                  ['Entries close', event.registrationClosesAt],
                  ['Starts', event.startsAt],
                  ['Ends', event.endsAt],
                ] as const
              ).map(([label, iso]) => (
                <div key={label} data-past={Date.parse(iso) <= now ? '' : undefined}>
                  <dt>{label}</dt>
                  <dd>
                    <time dateTime={iso}>{moment(iso)}</time>
                  </dd>
                </div>
              ))}
            </dl>
          </Section>
        </div>
      </div>
      <Toast said={said} />
      {confirm.dialog}
    </>
  );
}

export function EventRoom(): ReactElement {
  const { slug } = useParams<{ slug: string }>();
  const { player } = usePlayer();
  const event = useApi<Detail>(player ? `/api/v1/events/${seg(slug)}` : null);
  const data = event.data;
  const kind = data ? `${data.game?.name ?? 'Afterclass'} · ${data.format === 'bracket' ? 'Bracket' : 'Leaderboard'} · ${data.entryKind === 'guild' ? 'Guilds' : 'Solo'}` : '';
  return (
    <Room room="events" title={data?.title ?? 'Event'} icon={data?.format === 'bracket' ? 'bracket' : 'trophy'} lede={data ? data.description || kind : ''}>
      <Gate loading={player === undefined || (player !== null && data === undefined)} signedOut={player === null}>
        {data ? (
          <>
            <p className="ev-crumbs">
              <Link href="/events">All events</Link>
              <span>{kind}</span>
            </p>
            {/* The event's slot: a labelled "Presented by" line, or one of ours (docs/SPONSORS.md). */}
            <SlotLine slot="event" event={slug} />
            <Stage event={data} reload={event.reload} staff={player !== null && player !== undefined && player.role !== 'participant'} />
          </>
        ) : (
          <Empty
            icon="flag"
            title={event.status === 404 ? 'No such event' : 'Could not load this event'}
            action={
              <Link className="ac-btn" href="/events">
                All events
              </Link>
            }
          >
            {event.status === 404 ? 'It may have been renamed or taken down.' : event.error}
          </Empty>
        )}
      </Gate>
    </Room>
  );
}
