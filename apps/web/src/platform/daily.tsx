'use client';

// apps/web — the daily game's room (docs/DAILY.md): today's five prompts one at a time on the
// server's clock, the result with a square per prompt, what the campus said yesterday, and the boards.
// The clock shown is a picture of the server's deadline: the server alone decides whether an answer
// was in time. A visitor with no account can play at a campus named in the link; that game lives
// under a token only this browser holds, and a campus account that signs in the same day keeps it.
import './daily.css';
import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactElement } from 'react';
import { useSearchParams } from 'next/navigation';
import { daily } from '@quad/core';
import { api, useApi } from './api';
import { usePlayer } from './player';
import { Empty, Gate, Notice, Pills, Room, Section, SignInLink, Tickets } from './ui';

type State = daily.DailyState;
type Started = State & { readonly guestToken?: string };

/** Where this browser keeps a guest game's token. One per campus; a new day's game replaces it. */
export const guestStore = (campus: string): string => `daily:guest:${campus}`;
const SLUG = /^[a-z0-9-]{2,40}$/;
const TOKEN = /^[A-Za-z0-9_-]{32}$/;

/** The campus a visitor's link names, when it is shaped like one. The server decides whether it exists. */
export function campusOf(search: string): string | null {
  const slug = new URLSearchParams(search).get('campus')?.toLowerCase() ?? '';
  return SLUG.test(slug) ? slug : null;
}

/** Whole seconds left before `deadline`, never below zero and never above the prompt's allowance. */
export function secondsLeft(deadline: string, now: number, allowance: number): number {
  const left = Math.ceil((Date.parse(deadline) - now) / 1000);
  return Number.isFinite(left) ? Math.min(allowance, Math.max(0, left)) : 0;
}

/** The query a request carries: nothing for an account, the campus and this browser's token for a visitor. */
export function seatQuery(campus: string | null, token: string | null): string {
  if (!campus) return '';
  const q = new URLSearchParams({ campus });
  if (token && TOKEN.test(token)) q.set('guest', token);
  return `?${q.toString()}`;
}

/** The link a result is shared with: the daily page at the player's campus. */
export const shareUrl = (origin: string, campus: string): string => `${origin}/daily?campus=${encodeURIComponent(campus)}`;

function readToken(campus: string): string | null {
  try {
    const token = window.localStorage.getItem(guestStore(campus));
    return token && TOKEN.test(token) ? token : null;
  } catch {
    return null;
  }
}

function writeToken(campus: string, token: string | null): void {
  try {
    if (token) window.localStorage.setItem(guestStore(campus), token);
    else window.localStorage.removeItem(guestStore(campus));
  } catch {
    // Storage is off (private mode): the game still plays in this tab, it just cannot be kept.
  }
}

const dayLabel = (day: string): string => new Date(`${day}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });

function PromptCard({ prompt, busy, onAnswer }: { readonly prompt: daily.DailyPromptView; readonly busy: boolean; readonly onAnswer: (text: string) => void }): ReactElement {
  const [text, setText] = useState('');
  const [left, setLeft] = useState(() => secondsLeft(prompt.deadline, Date.now(), prompt.seconds));
  const typed = useRef('');
  const sent = useRef(false);

  const send = useCallback(
    (value: string) => {
      if (sent.current) return;
      sent.current = true;
      onAnswer(value);
    },
    [onAnswer],
  );

  useEffect(() => {
    const tick = (): void => {
      const now = secondsLeft(prompt.deadline, Date.now(), prompt.seconds);
      setLeft(now);
      // Time is up: whatever is typed goes in. The server decides whether it made it.
      if (now === 0) send(typed.current);
    };
    tick();
    const timer = window.setInterval(tick, 250);
    return () => window.clearInterval(timer);
  }, [prompt.deadline, prompt.seconds, send]);

  const submit = (event: FormEvent): void => {
    event.preventDefault();
    send(text);
  };

  return (
    <form className="daily-card" onSubmit={submit}>
      <p className="daily-step">
        <span>
          {prompt.position} of {prompt.of}
          {prompt.kind === 'opinion' ? ' · Opinion' : ''}
        </span>
        <span className="daily-clock" role="timer" aria-label={`${left} seconds left`} data-low={left <= 5 ? '' : undefined}>
          {left}s
        </span>
      </p>
      <div className="daily-bar" aria-hidden="true">
        <span style={{ width: `${(100 * left) / prompt.seconds}%` }} />
      </div>
      <h2 className="daily-prompt">{prompt.text}</h2>
      <label className="daily-label" htmlFor="daily-answer">
        Your answer
      </label>
      <input
        id="daily-answer"
        className="ac-input daily-input"
        value={text}
        onChange={(event) => {
          typed.current = event.target.value;
          setText(event.target.value);
        }}
        maxLength={daily.MAX_ANSWER_LENGTH}
        autoComplete="off"
        autoCapitalize="off"
        spellCheck={false}
        enterKeyHint="send"
        autoFocus
        disabled={busy}
      />
      <button type="submit" className="ac-btn" disabled={busy || text.trim().length === 0}>
        Lock it in
      </button>
      <p className="ac-small ac-dim">The fewer people who say it, the more it&apos;s worth. One answer, no going back.</p>
    </form>
  );
}

function Result({ state, campusSlug, onShared }: { readonly state: State; readonly campusSlug: string; readonly onShared: () => void }): ReactElement | null {
  const [note, setNote] = useState('');
  const result = state.result;
  if (!result) return null;
  const share = async (): Promise<void> => {
    const url = shareUrl(window.location.origin, campusSlug);
    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({ text: result.share, url });
        onShared();
        return;
      } catch (err) {
        // The player closed the sheet: not an error, and not a share.
        if (err instanceof Error && err.name === 'AbortError') return;
      }
    }
    try {
      await navigator.clipboard.writeText(`${result.share}\n${url}`);
      setNote('Copied. Paste it anywhere.');
      onShared();
    } catch {
      setNote("Couldn't copy that. Select the result and copy it by hand.");
    }
  };
  return (
    <Section title={`${dayLabel(result.day)} · ${result.settled ? 'Final' : 'So far'}`}>
      <div className="daily-result">
        <p className="daily-score">
          <strong>{result.score}</strong>
          <span className="daily-squares" aria-hidden="true">
            {result.answers.map((a) => daily.square(a.points)).join('')}
          </span>
        </p>
        {result.settled && result.rank !== undefined && result.topPercent !== undefined ? (
          <p>
            #{result.rank} of {result.players} · Top {result.topPercent}% at {state.campus}
          </p>
        ) : state.guest ? null : (
          <p className="ac-dim">
            {result.players} {result.players === 1 ? 'player' : 'players'} so far. Scores are final at midnight, when everyone&apos;s answers are in.
          </p>
        )}
        <ol className="daily-answers">
          {result.answers.map((a) => (
            <li key={a.position}>
              <span className="daily-answer-prompt">{a.prompt}</span>
              <span className="daily-answer-line">
                <span>{a.answer ?? a.typed ?? 'No answer'}</span>
                <strong>{a.points}</strong>
              </span>
              <span className="ac-small ac-dim">
                {a.addedLate
                  ? 'You were right. We added it.'
                  : a.unlisted
                    ? "Not on the list. We'll take a look before midnight."
                    : a.typed === null
                      ? 'Time ran out.'
                      : a.count !== undefined && a.players !== undefined
                        ? `${a.count} of ${a.players} said this`
                        : ''}
              </span>
            </li>
          ))}
        </ol>
        {state.guest ? (
          <div className="daily-keep">
            <p>Playing as a guest: this score isn&apos;t kept or ranked. Sign in with your {state.campus} email today and it&apos;s yours.</p>
            <SignInLink />
          </div>
        ) : (
          <>
            <p className="daily-paid">
              <Tickets amount={result.tickets.play} sign /> for playing
              {result.tickets.score !== null ? (
                <>
                  {' · '}
                  <Tickets amount={result.tickets.score} sign /> for your score
                </>
              ) : (
                <> · up to {state.pays.scoreMax} more at midnight</>
              )}
            </p>
            <button type="button" className="ac-btn" onClick={() => void share()}>
              Share result
            </button>
            {note ? (
              <p className="ac-small" role="status">
                {note}
              </p>
            ) : null}
          </>
        )}
      </div>
    </Section>
  );
}

const SCOPES: ReadonlyArray<{ readonly value: daily.DailyBoardScope; readonly label: string }> = [
  { value: 'campus', label: 'Campus' },
  { value: 'friends', label: 'Friends' },
  { value: 'crew', label: 'My guild' },
];

function Yesterday(): ReactElement | null {
  const [scope, setScope] = useState<daily.DailyBoardScope>('campus');
  const day = useApi<daily.DailyDayView>('/api/v1/daily/days/latest');
  const board = useApi<daily.DailyBoard>(day.data ? `/api/v1/daily/board?scope=${scope}&day=${day.data.day}` : null);
  if (!day.data) return null;
  return (
    <>
      <Section title={`What the campus said · ${dayLabel(day.data.day)}`}>
        <ol className="daily-splits">
          {day.data.prompts.map((p) => (
            <li key={p.position} className="daily-split">
              <h3>{p.text}</h3>
              {p.split.length ? (
                <ul>
                  {p.split.slice(0, 5).map((row) => (
                    <li key={row.answer}>
                      <span className="daily-split-bar" style={{ width: `${p.players ? (100 * row.count) / p.players : 0}%` }} aria-hidden="true" />
                      <span className="daily-split-name">{row.answer}</span>
                      <span className="daily-split-count">{row.count}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="ac-small ac-dim">Nobody landed an answer on the list.</p>
              )}
              <p className="ac-small ac-dim">
                {p.players} {p.players === 1 ? 'player' : 'players'}
                {p.split.length > 5 ? ` · ${p.split.length - 5} more answers` : ''}
              </p>
            </li>
          ))}
        </ol>
      </Section>
      <Section title="Standings" action={<Pills label="Whose scores" options={SCOPES} value={scope} onChange={setScope} />}>
        {board.data && board.data.rows.length ? (
          <ol className="daily-board">
            {board.data.rows.map((row) => (
              <li key={row.handle} data-you={row.you ? '' : undefined}>
                <span>#{row.rank}</span>
                <span>@{row.handle}</span>
                <strong>{row.score}</strong>
              </li>
            ))}
          </ol>
        ) : board.data ? (
          <p className="ac-dim">{scope === 'campus' ? 'Nobody is on this board yet.' : scope === 'friends' ? 'None of your friends played that day.' : 'Nobody in your guild played that day.'}</p>
        ) : null}
      </Section>
    </>
  );
}

export function DailyRoom(): ReactElement {
  const { player } = usePlayer();
  const search = useSearchParams();
  const linked = campusOf(search.toString());
  // A visitor plays at the campus the link names; an account plays at its own.
  const campus = player ? null : linked;
  const [token, setToken] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [state, setState] = useState<State | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [late, setLate] = useState(false);
  const [missing, setMissing] = useState(false);

  const load = useCallback(async (seat: string): Promise<void> => {
    const res = await api<State>('GET', `/api/v1/daily${seat}`);
    setMissing(res.status === 404);
    setError(res.ok || res.status === 404 ? '' : res.message);
    setState(res.ok ? res.data : null);
    setReady(true);
  }, []);

  useEffect(() => {
    if (player === undefined) return;
    let active = true;
    void (async () => {
      if (player) {
        // A guest game from today in this browser becomes the account's, once. Whatever the server
        // answers (kept, none left, already played), the token has done its job.
        const slug = player.university.slug;
        const held = readToken(slug);
        if (held) {
          await api('POST', '/api/v1/daily/claim', { guest: held });
          writeToken(slug, null);
        }
        if (active) await load('');
        return;
      }
      if (!campus) {
        setReady(true);
        return;
      }
      const held = readToken(campus);
      setToken(held);
      if (active) await load(seatQuery(campus, held));
    })();
    return () => {
      active = false;
    };
  }, [player, campus, load]);

  const who = campus ? { campus, ...(token ? { guest: token } : {}) } : {};

  const start = async (): Promise<void> => {
    setBusy(true);
    setLate(false);
    const res = await api<Started>('POST', '/api/v1/daily/start', who);
    setBusy(false);
    if (!res.ok || !res.data) {
      setError(res.message);
      return;
    }
    if (campus && res.data.guestToken) {
      writeToken(campus, res.data.guestToken);
      setToken(res.data.guestToken);
    }
    setError('');
    setState(res.data);
  };

  const answer = async (position: number, text: string): Promise<void> => {
    setBusy(true);
    const res = await api<daily.DailyAnswerResponse>('POST', '/api/v1/daily/answer', { position, text, ...who });
    setBusy(false);
    if (res.ok && res.data) {
      setLate(res.data.late);
      setError('');
      setState(res.data.state);
      return;
    }
    // The prompt closed before the answer landed (or another tab answered it): show where the game is.
    if (res.status !== 409) setError(res.message);
    await load(seatQuery(campus, token));
  };

  const campusSlug = player ? player.university.slug : (campus ?? '');
  const lede = 'Five prompts. Twenty seconds each. Say what nobody else will.';
  const signedOutNoCampus = player === null && !campus;

  return (
    <Room room="daily" lede={lede}>
      <Gate loading={player === undefined || !ready} error={error} signedOut={signedOutNoCampus}>
        {missing || !state || state.status === 'closed' ? (
          <Empty icon="clock" title={missing ? "The daily game isn't open here yet" : 'No game today'}>
            {missing ? 'It opens on your campus when it is released.' : 'Today has no prompts. Check back tomorrow.'}
          </Empty>
        ) : (
          <>
            {late ? <Notice tone="info">That one came in after the clock. It counts as no answer.</Notice> : null}
            {state.status === 'ready' ? (
              <div className="daily-card daily-card--start">
                <h2 className="daily-prompt">Today&apos;s five are up</h2>
                <p>
                  {state.prompts} prompts, {state.seconds} seconds each. One go a day, the same prompts for everyone at {state.campus}.
                </p>
                {state.guest ? (
                  <p className="ac-small ac-dim">You&apos;re not signed in, so this game is a guest game: it isn&apos;t kept or ranked unless you sign in with a {state.campus} email today.</p>
                ) : (
                  <p className="ac-small ac-dim">
                    Playing pays <Tickets amount={state.pays.play} />, and up to {state.pays.scoreMax} more for your score at midnight.
                  </p>
                )}
                <button type="button" className="ac-btn" disabled={busy} onClick={() => void start()}>
                  Start
                </button>
              </div>
            ) : null}
            {state.status === 'playing' && state.prompt ? (
              <PromptCard key={state.prompt.position} prompt={state.prompt} busy={busy} onAnswer={(text) => void answer(state.prompt?.position ?? 0, text)} />
            ) : null}
            {state.status === 'playing' && !state.prompt ? (
              <div className="daily-card daily-card--start">
                <h2 className="daily-prompt">Time ran out on that one</h2>
                <p>The next prompt starts its clock when you&apos;re ready.</p>
                <button type="button" className="ac-btn" disabled={busy} onClick={() => void start()}>
                  Next prompt
                </button>
              </div>
            ) : null}
            {state.status === 'done' ? <Result state={state} campusSlug={campusSlug} onShared={() => void api('POST', '/api/v1/daily/shared')} /> : null}
            {player ? <Yesterday /> : null}
          </>
        )}
      </Gate>
    </Room>
  );
}
