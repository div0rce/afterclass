'use client';

// apps/web — the RPS room (docs/RPS.md): tournaments, a bracket, your match, and everyone else's
// matches to watch and call. A move leaves this page only as a hash until both players have
// committed; the salt that opens it stays in this tab (sessionStorage) until the reveal.
// Keyboard: R, P and S play a move; every control is a real button.
import './feed.css';
import './rps.css';
import { useCallback, useEffect, useState, type ReactElement } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { rps, type quick } from '@quad/core';
import { api, useApi } from './api';
import { MatchScene } from './feed-art';
import { Card } from './feed-card';
import { feel } from './feed-juice';
import { leftLine, useMatch } from './feed-match';
import { How } from './howto';
import { QuitKey, useInPlay } from './in-play';
import { usePlayer } from './player';
import { Empty, Gate, Notice, Room, Section, roomStyle } from './ui';

type View = rps.RpsTournamentView;
type Live = rps.RpsLiveMatch;

const MOVE_LABEL: Readonly<Record<rps.Move, string>> = { rock: 'Rock', paper: 'Paper', scissors: 'Scissors' };
const MOVE_GLYPH: Readonly<Record<rps.Move, string>> = { rock: '✊', paper: '✋', scissors: '✌' };
const KEYS: Readonly<Record<string, rps.Move>> = { r: 'rock', p: 'paper', s: 'scissors' };
const STATUS: Readonly<Record<rps.TournamentStatus, string>> = { open: 'Entries open', live: 'Live', done: 'Finished' };
const STANDING: Readonly<Record<rps.RpsStanding, string>> = {
  entered: "You're in. Waiting for the start.",
  playing: 'Your match is on.',
  waiting: 'You won. Waiting for your next opponent.',
  spectating: 'Watching. Call the winners below.',
  champion: 'Champion.',
};

/** Where you stand, in words. Only a live tournament has matches to watch or winners to call. */
export function standingLine(status: View['status'], standing: rps.RpsStanding, out: boolean): string {
  if (standing !== 'spectating' || status === 'open') return STANDING[standing];
  if (status !== 'live') return 'This one is over.';
  return out ? "You're out. You're watching the matches still being played." : STANDING.spectating;
}

const pct = (n: number, d: number): string => (d ? `${Math.round((100 * n) / d)}%` : '–');
const roundName = (round: number, rounds: number): string => (round === rounds ? 'Final' : round === rounds - 1 ? 'Semifinals' : `Round ${round}`);

async function sha256(text: string): Promise<string> {
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function salt(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(18));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

const secretKey = (matchId: string, round: number): string => `rps:${matchId}:${round}`;

function useStaff(): boolean {
  const { player } = usePlayer();
  return !!player && player.role !== 'participant';
}

function Predictions({ record }: { readonly record: rps.PredictionRecord }): ReactElement {
  return (
    <Section title="Your calls">
      <div className="rps-calls">
        <p>
          <strong>{record.points}</strong> {record.points === 1 ? 'point' : 'points'} · {pct(record.correct, record.settled)} right ({record.correct} of {record.settled})
        </p>
        <p className="ac-small ac-dim">Points count your right calls and nothing else. They can&apos;t be spent, sent, bought or swapped for anything.</p>
      </div>
    </Section>
  );
}

const Arcade = ({ className }: { readonly className: string }): ReactElement => (
  <Link className={className} href="/arcade">
    Open the arcade
  </Link>
);

/** One hand: three throws, how it went, and the next one. */
function Hand({ left, onAgain }: { readonly left: number; readonly onAgain: (left: number) => void }): ReactElement {
  const [after, setAfter] = useState<number | null>(null);
  const match = useMatch({ left }, (result) => {
    setAfter(result.left);
    feel(result.state !== 'played' || result.score.outcome === 'drew' ? 'tap' : result.score.outcome === 'won' ? 'right' : 'wrong');
  });
  return (
    <Card room="rps" kind="match" word="RPS" scene={match.scene} {...(match.opponent ? { people: [match.opponent] } : {})}>
      {match.info}
      {after === null ? null : after > 0 ? (
        <button type="button" className="fd-key" onClick={() => onAgain(after)}>
          Again
        </button>
      ) : (
        <Arcade className="fd-key" />
      )}
    </Card>
  );
}

/**
 * The feed's quick match (docs/FEED.md §7.6), one hand after another: there is always somebody to
 * play here, whether or not a tournament is on.
 */
export function QuickMatch({ left: start }: { readonly left: number }): ReactElement {
  const [{ hand, left }, setHand] = useState({ hand: 0, left: start });
  return (
    <div className="rps-quick">
      {left > 0 ? (
        <Hand key={hand} left={left} onAgain={(now) => setHand({ hand: hand + 1, left: now })} />
      ) : (
        <Card room="rps" kind="match" word="RPS" scene={<MatchScene opponent={null} />}>
          <h2 className="fd-line">{leftLine(0)}</h2>
          <Arcade className="fd-key" />
        </Card>
      )}
    </div>
  );
}

/** The campus's tournaments, and the caller's record of calls once there is something in it. `alone`: nothing else on the page can be played. */
function Tournaments({ data, staff, alone, act }: { readonly data: rps.RpsHome; readonly staff: boolean; readonly alone: boolean; readonly act: (path: string, body?: unknown) => Promise<void> }): ReactElement {
  return (
    <>
      {data.tournaments.length || staff || alone ? (
        <Section title="Tournaments" action={staff ? <button type="button" className="ac-btn ac-btn--small" onClick={() => void act('/api/v1/staff/rps/tournaments', { bestOf: 3 })}>New tournament</button> : undefined}>
          {data.tournaments.length ? (
            <ul className="rps-list">
              {data.tournaments.map((t) => (
                <li key={t.id} className="rps-card">
                  <Link href={`/rps/${t.id}`} className="rps-card-link">
                    <span className={`rps-status rps-status--${t.status}`}>{STATUS[t.status]}</span>
                    <span>
                      Best of {t.bestOf} · {t.entrants} {t.entrants === 1 ? 'player' : 'players'}
                    </span>
                  </Link>
                  <span className="rps-card-actions">
                    {t.status === 'open' ? (
                      <button type="button" className={`ac-btn ac-btn--small${t.joined ? ' ac-btn--quiet' : ''}`} onClick={() => void act(`/api/v1/rps/tournaments/${t.id}/${t.joined ? 'leave' : 'join'}`)}>
                        {t.joined ? 'Leave' : 'Join'}
                      </button>
                    ) : null}
                    {staff && t.status === 'open' ? (
                      <button type="button" className="ac-btn ac-btn--small ac-btn--paper" onClick={() => void act(`/api/v1/staff/rps/tournaments/${t.id}/start`)}>
                        Start
                      </button>
                    ) : null}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <Empty icon="bracket" title="No tournaments yet" action={alone ? <Arcade className="ac-btn" /> : null} />
          )}
        </Section>
      ) : null}
      {data.tournaments.length || data.predictions.settled ? <Predictions record={data.predictions} /> : null}
    </>
  );
}

export function RpsHomeRoom(): ReactElement {
  const { player } = usePlayer();
  const home = useApi<rps.RpsHome>(player ? '/api/v1/rps' : null);
  const hands = useApi<quick.QuickHome>(player ? '/api/v1/quick' : null);
  const staff = useStaff();
  const [note, setNote] = useState('');
  const act = async (path: string, body?: unknown): Promise<void> => {
    const res = await api('POST', path, body);
    setNote(res.ok ? '' : res.message);
    home.reload();
  };
  const data = home.data;
  const waiting = player === undefined || (!!player && (data === undefined || hands.data === undefined));
  const match = hands.data?.open ? (
    <div className="rps-door">
      <QuickMatch key={hands.data.left} left={hands.data.left} />
      <How id="rps" data={hands.data} last="Play" corner />
    </div>
  ) : null;
  const brackets = data?.open ? (
    <>
      {note ? <Notice tone="bad">{note}</Notice> : null}
      <Tournaments data={data} staff={staff} alone={!match} act={act} />
    </>
  ) : null;

  // A tournament to join or watch comes first. Without one the match is the page.
  if (!waiting && match && !data?.tournaments.some((t) => t.status !== 'done')) {
    return (
      <div className="ac-room" style={roomStyle('rps')}>
        <title>RPS · Afterclass</title>
        <h1 className="ac-sr">RPS</h1>
        {match}
        {brackets}
      </div>
    );
  }
  return (
    <Room room="rps" lede="Rock, paper, scissors. Brackets, best of three, and free calls on every match.">
      <Gate loading={waiting} error={home.error} signedOut={player === null}>
        {brackets ?? <Empty icon="bracket" title="RPS isn't open on your campus yet" action={<Arcade className="ac-btn" />} />}
        {match}
      </Gate>
    </Room>
  );
}

/** Your match: pick a move, and the page commits it, then reveals it once both players have committed. */
function MyMatch({ mine, onChange }: { readonly mine: NonNullable<View['mine']>; readonly onChange: () => void }): ReactElement {
  const m = mine.live.match;
  const seat = mine.seat;
  const other = (1 - seat) as rps.Seat;
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const committed = m.committed[seat];
  // A match on its clocks is not left by accident: a round missed goes to the other player (docs/FRONTEND.md §9h).
  useInPlay(m.phase !== 'done');

  const play = useCallback(
    async (move: rps.Move): Promise<void> => {
      if (busy || committed || m.phase !== 'commit') return;
      setBusy(true);
      const s = salt();
      sessionStorage.setItem(secretKey(m.id, m.round), JSON.stringify({ move, salt: s }));
      const res = await api('POST', `/api/v1/rps/matches/${m.id}/commit`, { round: m.round, commit: await sha256(rps.commitText(m.id, m.round, seat, move, s)) });
      setError(res.ok ? '' : res.message);
      setBusy(false);
      onChange();
    },
    [busy, committed, m.id, m.phase, m.round, seat, onChange],
  );

  // Both committed: open your own commitment with the salt this tab kept.
  useEffect(() => {
    if (m.phase !== 'reveal' || m.revealed[seat]) return;
    const kept = sessionStorage.getItem(secretKey(m.id, m.round));
    if (!kept) return;
    const { move, salt: s } = JSON.parse(kept) as { move: rps.Move; salt: string };
    void api('POST', `/api/v1/rps/matches/${m.id}/reveal`, { round: m.round, move, salt: s }).then((res) => {
      if (res.ok) sessionStorage.removeItem(secretKey(m.id, m.round));
      else setError(res.message);
      onChange();
    });
  }, [m.id, m.phase, m.round, m.revealed, seat, onChange]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.metaKey || event.ctrlKey || event.altKey || (event.target as HTMLElement | null)?.closest('input, textarea')) return;
      const move = KEYS[event.key.toLowerCase()];
      if (move) void play(move);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [play]);

  const you = seat === 0 ? mine.live.a : mine.live.b;
  const them = seat === 0 ? mine.live.b : mine.live.a;
  const status = m.phase === 'done' ? 'Match over' : committed ? (m.committed[other] ? 'Revealing…' : `Locked in. Waiting for @${them.handle}.`) : 'Pick your move';
  return (
    <Section title={`Your match · round ${m.round}`}>
      <div className="rps-match">
        <p className="rps-score" aria-live="polite">
          <span>@{you.handle}</span> <strong>{m.wins[seat]}</strong> – <strong>{m.wins[other]}</strong> <span>@{them.handle}</span>
        </p>
        <p className="rps-phase" role="status">{status}</p>
        <div className="rps-moves" role="group" aria-label="Your move">
          {rps.MOVES.map((move) => (
            <button key={move} type="button" className="rps-move" disabled={busy || committed || m.phase !== 'commit'} onClick={() => void play(move)} aria-keyshortcuts={move[0]?.toUpperCase()}>
              <span aria-hidden="true">{MOVE_GLYPH[move]}</span>
              {MOVE_LABEL[move]} <kbd>{move[0]?.toUpperCase()}</kbd>
            </button>
          ))}
        </div>
        {error ? <Notice tone="bad">{error}</Notice> : null}
        <Rounds match={m} />
        <p className="ac-small ac-dim">First to {Math.ceil(m.bestOf / 2)}. Miss a deadline and the round goes to the other player.</p>
        {m.phase === 'done' ? null : (
          <QuitKey
            className="ac-btn ac-btn--quiet ac-btn--small rps-quit"
            label="Give up"
            cost="This match goes to the other player."
            disabled={busy}
            onQuit={() => {
              void api('POST', `/api/v1/rps/matches/${m.id}/forfeit`).then((res) => {
                setError(res.ok ? '' : res.message);
                onChange();
              });
            }}
          />
        )}
      </div>
    </Section>
  );
}

function Rounds({ match }: { readonly match: rps.MatchView }): ReactElement | null {
  if (!match.rounds.length) return null;
  return (
    <ol className="rps-rounds">
      {match.rounds.map((r, i) => (
        <li key={i}>
          {r.moves.map((mv) => (mv ? MOVE_GLYPH[mv] : '·')).join(' vs ')} <span className="ac-dim">{r.by === 'play' ? '' : r.by}</span>
        </li>
      ))}
    </ol>
  );
}

function Watch({ view, onChange }: { readonly view: View; readonly onChange: () => void }): ReactElement {
  const { player } = usePlayer();
  const [error, setError] = useState('');
  const predict = async (live: Live, pick: rps.Seat): Promise<void> => {
    const res = await api('POST', `/api/v1/rps/matches/${live.match.id}/predict`, { pick });
    setError(res.ok ? '' : res.message);
    onChange();
  };
  const others = view.live.filter((l) => l.a.handle !== player?.card.handle && l.b.handle !== player?.card.handle);
  return (
    <Section title="Live matches">
      {error ? <Notice tone="bad">{error}</Notice> : null}
      {others.length ? (
        <ul className="rps-live">
          {others.map((l) => {
            const called = view.predictions[l.match.id];
            return (
              <li key={l.match.id} className="rps-live-card">
                <p className="rps-score">
                  <span>@{l.a.handle}</span> <strong>{l.match.wins[0]}</strong> – <strong>{l.match.wins[1]}</strong> <span>@{l.b.handle}</span>
                </p>
                <Rounds match={l.match} />
                {called !== undefined ? (
                  <p className="ac-small">You called @{(called === 0 ? l.a : l.b).handle}.</p>
                ) : l.predictable ? (
                  <div className="rps-call" role="group" aria-label="Call the winner">
                    <button type="button" className="ac-btn ac-btn--small ac-btn--quiet" onClick={() => void predict(l, 0)}>@{l.a.handle} wins</button>
                    <button type="button" className="ac-btn ac-btn--small ac-btn--quiet" onClick={() => void predict(l, 1)}>@{l.b.handle} wins</button>
                  </div>
                ) : (
                  <p className="ac-small ac-dim">Calls closed.</p>
                )}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="ac-dim">No other matches being played right now.</p>
      )}
    </Section>
  );
}

function Bracket({ view }: { readonly view: View }): ReactElement {
  const rounds = Array.from({ length: view.rounds }, (_, i) => i + 1);
  const side = (s: rps.RpsSide | null, won: boolean): ReactElement => <span className={`rps-side${won ? ' rps-side--won' : ''}`}>{s ? `@${s.handle}` : '—'}</span>;
  return (
    <Section title="Bracket">
      <div className="rps-bracket" tabIndex={0} role="region" aria-label="Bracket">
        {rounds.map((r) => (
          <div key={r} className="rps-round">
            <h3>{roundName(r, view.rounds)}</h3>
            <ol>
              {view.bracket
                .filter((s) => s.round === r)
                .map((s) => (
                  <li key={s.slot} className="rps-slot">
                    {side(s.a, !!s.winner && s.winner === s.a?.userId)}
                    {side(s.b, !!s.winner && s.winner === s.b?.userId)}
                  </li>
                ))}
            </ol>
          </div>
        ))}
      </div>
    </Section>
  );
}

/** Fewest milliseconds between two reads the stream asks for. */
export const RELOAD_MS = 1_000;

/**
 * `run` at most once every `ms`: the first call runs at once, calls inside the window fold into one
 * run at its end. Nothing is dropped: the last call is always followed by a run.
 */
export function throttle(run: () => void, ms: number, now: () => number = Date.now): { (): void; cancel: () => void } {
  let last = -Infinity;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const fire = (): void => {
    timer = undefined;
    last = now();
    run();
  };
  const call = (): void => {
    if (timer !== undefined) return;
    timer = setTimeout(fire, Math.max(0, last + ms - now()));
  };
  return Object.assign(call, { cancel: () => clearTimeout(timer) });
}

/** The part of EventSource the room uses. */
export type Source = Pick<EventSource, 'onmessage' | 'onerror' | 'close'>;

/**
 * Follow a tournament's live stream; returns the way to stop. Any frame means something moved, so read
 * again, at most once a second however many matches move (the read budget is per player). `hello`
 * counts too: it says the stream is up, so anything that moved between the first read and subscribing
 * is read now. If the stream fails, poll.
 */
export function watch(id: string, reload: () => void, knockedOut: () => void, open: (url: string) => Source = (url) => new EventSource(url)): () => void {
  let poll: ReturnType<typeof setInterval> | undefined;
  const refresh = throttle(reload, RELOAD_MS);
  const source = open(`/api/v1/rps/tournaments/${id}/stream`);
  source.onmessage = (event) => {
    const frame = JSON.parse(event.data as string) as rps.RpsFrame;
    if (frame.type === 'spectate') knockedOut();
    refresh();
  };
  source.onerror = () => {
    source.close();
    poll ??= setInterval(reload, 3_000);
  };
  return () => {
    source.close();
    refresh.cancel();
    if (poll) clearInterval(poll);
  };
}

export function RpsTournamentRoom(): ReactElement {
  const { id } = useParams<{ id: string }>();
  const { player } = usePlayer();
  const view = useApi<View>(player ? `/api/v1/rps/tournaments/${id}` : null);
  const reload = view.reload;
  const [out, setOut] = useState(false);

  useEffect(() => (player ? watch(id, reload, () => setOut(true)) : undefined), [id, player, reload]);

  const v = view.data;
  return (
    <Room room="rps" title="RPS" lede={v ? `${STATUS[v.status]} · best of ${v.bestOf} · ${v.entrants} players` : undefined}>
      <Gate loading={player === undefined || (!!player && v === undefined)} error={view.error} signedOut={player === null}>
        {v ? (
          <>
            <p className="rps-standing" role="status">{standingLine(v.status, v.standing, out)}</p>
            {v.mine ? <MyMatch mine={v.mine} onChange={reload} /> : null}
            {v.status === 'live' ? <Watch view={v} onChange={reload} /> : null}
            {v.bracket.length ? <Bracket view={v} /> : null}
            <p>
              <Link href="/rps" className="ac-link">All tournaments</Link>
            </p>
          </>
        ) : null}
      </Gate>
    </Room>
  );
}
