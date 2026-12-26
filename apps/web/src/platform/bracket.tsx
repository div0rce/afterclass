'use client';

// apps/web — the campus bracket's room (docs/BRACKET.md): a field of campus things voted down to
// one, a round a day. Art first (docs/DESIGN.md): the stage is either one matchup, two slabs to
// press, or the whole field drawn as a tree. A vote is sent once and the server decides whether it
// counted; the split shown after it is the server's count. A visitor can look at a campus named in
// the link; voting takes an account.
import './bracket.css';
import { useEffect, useRef, useState, type CSSProperties, type ReactElement } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { vote } from '@quad/core';
import { api } from './api';
import { How } from './howto';
import { usePlayer } from './player';
import { BracketTree, blankField } from './bracket-art';
import { Gate, Notice, SignInLink, roomStyle } from './ui';

type View = vote.BracketView;
type Matchup = vote.BracketMatchup;

const SLUG = /^[a-z0-9-]{2,40}$/;

/** The campus a visitor's link names, when it is shaped like one. The server decides whether it exists. */
export function campusOf(search: string): string | null {
  const slug = new URLSearchParams(search).get('campus')?.toLowerCase() ?? '';
  return SLUG.test(slug) ? slug : null;
}

/** A side's share of a matchup's votes, as whole percents that add to 100. Even with no votes. */
export function split(votesA: number, votesB: number): readonly [number, number] {
  const total = votesA + votesB;
  if (total === 0) return [50, 50];
  const a = Math.round((100 * votesA) / total);
  return [a, 100 - a];
}

/** "6h", "40m": how long until `at`, for the line under the round's name. Empty once it has passed. */
/** How soon a waiting round is asked for again: the closing pass runs once a minute. */
const RETRY_MS = 20_000;
/** A browser timer holds about 24 days; a wait longer than that is left to the next visit. */
const TIMER_MAX_MS = 2_000_000_000;

/**
 * When an open page should ask the server again, in milliseconds from `now`; null for never. At the
 * moment voting starts or today's round closes, and then every few seconds while the next round's
 * matchups are still being decided, so a page left open moves on by itself.
 */
export function refreshIn(view: Pick<View, 'state' | 'at' | 'round' | 'matchups'> | null, now: number): number | null {
  if (!view || (view.state !== 'soon' && view.state !== 'voting')) return null;
  const waiting = view.state === 'voting' && !(view.matchups ?? []).some((m) => m.round === view.round && m.a !== null && m.b !== null);
  if (waiting) return RETRY_MS;
  if (!view.at) return null;
  const until = Date.parse(view.at) - now;
  if (Number.isNaN(until) || until > TIMER_MAX_MS) return null;
  // A second past the deadline, so the server's clock has passed it too; a deadline already behind is a round still closing.
  return until > 0 ? until + 1000 : RETRY_MS;
}

export function timeLeft(at: string, now: number): string {
  const ms = Date.parse(at) - now;
  if (!Number.isFinite(ms) || ms <= 0) return '';
  const minutes = Math.ceil(ms / 60_000);
  if (minutes >= 48 * 60) return `${Math.floor(minutes / 1440)}d`;
  return minutes >= 60 ? `${Math.floor(minutes / 60)}h` : `${minutes}m`;
}

/** Today's matchups this player can still vote on, in draw order. */
export function ballot(view: View): Matchup[] {
  return (view.matchups ?? []).filter((m) => m.round === view.round && m.a !== null && m.b !== null && m.winner === null && m.pick === undefined);
}

export const shareUrl = (origin: string, campus: string): string => `${origin}/bracket?campus=${encodeURIComponent(campus)}&utm_source=bracket&utm_medium=share`;

const dayName = (at: string): string => new Date(at).toLocaleDateString('en-US', { weekday: 'long' });

function Slab({
  entry,
  share,
  picked,
  tag,
  won,
  lost,
  onPick,
  disabled,
}: {
  readonly entry: vote.BracketEntry;
  /** The side's percent, once it may be shown. */
  readonly share?: number;
  readonly picked?: boolean;
  /** A word under the name: the winner's slab says so. */
  readonly tag?: string;
  readonly won?: boolean;
  readonly lost?: boolean;
  readonly onPick?: () => void;
  readonly disabled?: boolean;
}): ReactElement {
  const body = (
    <>
      <span className="bk-seed">{entry.seed}</span>
      <span className="bk-entry">{entry.name}</span>
      {share !== undefined ? <span className="bk-share">{share}%</span> : null}
      {picked || tag ? <span className="bk-yours">{picked ? 'Your call' : tag}</span> : null}
    </>
  );
  const style = { '--c': entry.color, ...(share !== undefined ? { '--share': share / 100 } : {}) } as CSSProperties;
  const state = { 'data-open': share === undefined ? '' : undefined, 'data-picked': picked ? '' : undefined, 'data-won': won ? '' : undefined, 'data-lost': lost ? '' : undefined };
  return onPick ? (
    <button type="button" className="bk-slab" style={style} disabled={disabled} onClick={onPick} aria-label={`Vote for ${entry.name}`} {...state}>
      {body}
    </button>
  ) : (
    <div className="bk-slab" style={style} {...state}>
      {body}
    </div>
  );
}

function Duel({
  matchup,
  entries,
  busy,
  onVote,
}: {
  readonly matchup: Matchup;
  readonly entries: ReadonlyMap<string, vote.BracketEntry>;
  readonly busy: boolean;
  readonly onVote?: (entryId: string) => void;
}): ReactElement | null {
  const [a, b] = [entries.get(matchup.a ?? ''), entries.get(matchup.b ?? '')];
  if (!a || !b) return null;
  const shown = matchup.votesA !== undefined && matchup.votesB !== undefined ? split(matchup.votesA, matchup.votesB) : null;
  const side = (entry: vote.BracketEntry, share: number | undefined): ReactElement => (
    <Slab
      entry={entry}
      {...(share !== undefined ? { share } : {})}
      picked={matchup.pick === entry.id}
      won={matchup.winner === entry.id}
      lost={matchup.winner !== null && matchup.winner !== entry.id}
      {...(onVote && matchup.pick === undefined && matchup.winner === null ? { onPick: () => onVote(entry.id) } : {})}
      disabled={busy}
    />
  );
  return (
    <div className="bk-duel">
      {side(a, shown?.[0])}
      <span className="bk-vs" aria-hidden="true">
        vs
      </span>
      {side(b, shown?.[1])}
    </div>
  );
}

function Field({ view, entries }: { readonly view: View; readonly entries: ReadonlyMap<string, vote.BracketEntry> }): ReactElement {
  const rounds = view.rounds ?? 0;
  const byRound = Array.from({ length: rounds }, (_, i) => (view.matchups ?? []).filter((m) => m.round === i + 1 && m.a !== null && m.b !== null)).filter((list) => list.length > 0);
  return (
    <section className="bk-field" aria-label="The field">
      {byRound.reverse().map((list) => {
        const round = list[0]?.round ?? 1;
        return (
          <div key={round} className="bk-round">
            <h2 className="bk-h">{vote.roundName(round, rounds)}</h2>
            <ul className="bk-pairs">
              {list.map((m) => (
                <li key={m.slot}>
                  <Duel matchup={m} entries={entries} busy />
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </section>
  );
}

export function BracketRoom(): ReactElement {
  const { player } = usePlayer();
  const search = useSearchParams();
  const linked = campusOf(search.toString());
  // A visitor looks at the campus the link names; an account sees its own.
  const campus = player ? null : linked;
  const [view, setView] = useState<View | null>(null);
  const [ready, setReady] = useState(false);
  const [missing, setMissing] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  /** The matchup just voted on, kept on the stage with its split until the player moves on. */
  const [held, setHeld] = useState<string | null>(null);
  /** When the page last heard from the server: what "time left" is measured from. */
  const [asOf, setAsOf] = useState(0);

  const [turn, setTurn] = useState(0);
  /** Whose bracket is on screen: the reader and campus it was loaded for, or null when none is. */
  const shown = useRef<string | null>(null);
  // The account by its handle and the moment it joined: the player object itself is replaced whenever the tab regains focus.
  const reader = `${player ? `${player.card.handle}|${player.joinedAt}` : ''}|${campus ?? ''}`;

  useEffect(() => {
    if (player === undefined || (!player && !campus)) return undefined;
    let active = true;
    void api<View>('GET', `/api/v1/bracket${campus ? `?campus=${encodeURIComponent(campus)}` : ''}`).then((res) => {
      if (!active) return;
      // A background reload that fails (a dropped connection) keeps what is on screen, and the timer tries
      // again. Only for the same reader at the same campus: one player's calls are never left up for the next.
      if (!res.ok && res.status !== 404 && shown.current === reader) {
        setAsOf(Date.now());
        return;
      }
      shown.current = res.ok ? reader : null;
      setMissing(res.status === 404);
      setError(res.ok || res.status === 404 ? '' : res.message);
      setView(res.ok ? res.data : null);
      setAsOf(Date.now());
      setReady(true);
    });
    return () => {
      active = false;
    };
  }, [player, campus, turn, reader]);

  // A page left open moves on when voting starts, when today's round closes, and once the next one is ready.
  useEffect(() => {
    const wait = refreshIn(view, Date.now());
    if (wait === null) return undefined;
    const timer = setTimeout(() => setTurn((t) => t + 1), wait);
    return () => clearTimeout(timer);
  }, [view, asOf]);

  const entries = new Map((view?.entries ?? []).map((e) => [e.id, e]));
  const todays = view ? (view.matchups ?? []).filter((m) => m.round === view.round && m.a !== null && m.b !== null) : [];
  const open = view?.state === 'voting' ? ballot(view) : [];
  const heldMatchup = held ? todays.find((m) => `${m.round}:${m.slot}` === held) : undefined;
  const current = heldMatchup ?? open[0];
  const rounds = view?.rounds ?? 0;

  const castVote = async (m: Matchup, entryId: string): Promise<void> => {
    if (!view?.id) return;
    setBusy(true);
    setNote('');
    const res = await api<vote.BracketVoteResponse>('POST', '/api/v1/bracket/vote', { id: view.id, round: m.round, slot: m.slot, entry: entryId });
    setBusy(false);
    if (!res.ok || !res.data) {
      setNote(res.message);
      // The round may have closed, or this was voted on in another tab: show what the server has.
      setTurn((t) => t + 1);
      return;
    }
    const voted = res.data.matchup;
    setHeld(`${voted.round}:${voted.slot}`);
    setView({ ...view, matchups: (view.matchups ?? []).map((x) => (x.round === voted.round && x.slot === voted.slot ? voted : x)) });
  };

  const share = async (): Promise<void> => {
    const slug = player?.university.slug ?? campus ?? '';
    const winner = entries.get(view?.winner ?? '')?.name ?? '';
    const text = `${winner} won ${view?.title ?? 'the bracket'}.`;
    const url = shareUrl(window.location.origin, slug);
    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({ text, url });
        return;
      } catch (err) {
        // The player closed the sheet: not an error, and not a share.
        if (err instanceof Error && err.name === 'AbortError') return;
      }
    }
    try {
      await navigator.clipboard.writeText(`${text}\n${url}`);
      setNote('Copied. Paste it anywhere.');
    } catch {
      setNote("Couldn't copy that.");
    }
  };

  const blank = blankField(32);
  const tree = view?.entries && view.matchups ? <BracketTree entries={view.entries} matchups={view.matchups} /> : <BracketTree {...blank} quiet />;
  const winner = entries.get(view?.winner ?? '');
  const left = view?.at ? timeLeft(view.at, asOf) : '';
  const voting = view?.state === 'voting';
  const lastRound = voting && view.round === rounds;

  let line = '';
  if (missing) line = 'Not open on this campus yet.';
  else if (!view || view.state === 'none') line = 'No bracket this week.';
  else if (view.state === 'soon') line = `Voting opens ${view.at ? dayName(view.at) : 'soon'}.`;
  else if (view.state === 'done') line = `${(view.votes ?? 0).toLocaleString('en-US')} ${view.votes === 1 ? 'vote' : 'votes'} from ${(view.voters ?? 0).toLocaleString('en-US')} ${view.voters === 1 ? 'player' : 'players'}.`;
  else if (!player) line = 'Sign in to vote.';
  else if (!current) line = lastRound ? 'Your votes are in. The winner lands at midnight.' : 'Your votes are in. Next round at midnight.';

  const signedOutNoCampus = player === null && !campus;
  return (
    <div className="ac-room bk" style={roomStyle('bracket')}>
      <title>The Bracket · Afterclass</title>
      <Gate loading={player === undefined || (!signedOutNoCampus && !ready)} error={error} signedOut={signedOutNoCampus}>
        <section className="bk-stage" data-screen={view?.state === 'done' ? 'done' : current && player ? 'vote' : 'tree'}>
          <header className="bk-top">
            <h1 className="bk-name">{view?.title ?? 'The Bracket'}</h1>
            {voting ? (
              <p className="bk-meta">
                <strong>{vote.roundName(view.round ?? 1, rounds)}</strong>
                {current && player ? ` · ${todays.length - open.length + (heldMatchup ? 0 : 1)} of ${todays.length}` : ''}
                {left ? ` · ${left} left` : ''}
              </p>
            ) : null}
          </header>
          {view && player && (view.state === 'soon' || view.state === 'voting') ? <How id="bracket" data={view} corner /> : null}
          {view?.state === 'done' && winner ? (
            <div className="bk-crown">
              <Slab entry={winner} tag="Winner" won />
              {tree}
            </div>
          ) : voting && player && current ? (
            <Duel matchup={current} entries={entries} busy={busy} onVote={(entryId) => void castVote(current, entryId)} />
          ) : (
            <div className="bk-tree">{tree}</div>
          )}
          <div className="bk-front">
            {line ? <p className="bk-line">{line}</p> : null}
            {view?.state === 'done' && view.called && view.called.of > 0 ? (
              <p className="bk-small">
                You called <strong>{view.called.right}</strong> of {view.called.of}.
              </p>
            ) : null}
            {voting && player && heldMatchup ? (
              <button type="button" className="bk-key" onClick={() => setHeld(null)}>
                {open.length > 0 ? 'Next' : 'Done'}
              </button>
            ) : null}
            {voting && player && current && !heldMatchup ? <p className="bk-line">Pick one.</p> : null}
            {voting && !player ? <SignInLink className="bk-key" /> : null}
            {missing || !view || view.state === 'none' || view.state === 'soon' ? (
              <Link className="bk-key" href="/arcade">
                Open the arcade
              </Link>
            ) : null}
            {view?.state === 'done' ? (
              <button type="button" className="bk-key" onClick={() => void share()}>
                Share
              </button>
            ) : null}
          </div>
        </section>
        {note ? <Notice tone="info">{note}</Notice> : null}
        {view && view.state !== 'none' ? <Field view={view} entries={entries} /> : null}
      </Gate>
    </div>
  );
}
