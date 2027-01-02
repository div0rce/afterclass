'use client';

// apps/web — the daily game's room (docs/DAILY.md): today's five prompts one at a time on the
// server's clock, the result with a tile per prompt, what the campus said yesterday, and the boards.
// Art first (docs/DESIGN.md): each screen is one picture, one number or one prompt, and one button.
// The clock shown is a picture of the server's deadline: the server alone decides whether an answer
// was in time. A visitor with no account can play at a campus named in the link; that game lives
// under a token only this browser holds, and a campus account that signs in the same day keeps it.
import './daily.css';
import { useCallback, useEffect, useRef, useState, type CSSProperties, type FormEvent, type ReactElement } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { daily } from '@quad/core';
import { api, useApi } from './api';
import { usePlayer } from './player';
import { PushAsk, RemindAsk } from './app';
import { AskScene, DailyScene, DozeScene } from './daily-art';
import { How, howSeen } from './howto';
import { QuitKey, quitTo, useInPlay } from './in-play';
import { Sprite } from './pixels';
import { useStepBack } from './shell';
import { Gate, Notice, Pills, Section, SignInLink, Tickets, roomStyle } from './ui';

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

/**
 * The link a result is shared with: the daily page at the player's campus, tagged so the visit counter
 * (docs/ANALYTICS.md, Visit) can tell a visit that came from a shared result from any other.
 */
export const shareUrl = (origin: string, campus: string): string => `${origin}/daily?campus=${encodeURIComponent(campus)}&utm_source=daily&utm_medium=share`;

/** Where this tab keeps the tags of the link it arrived by until a game starts. Never sent anywhere but with that start. */
export const SOURCE_STORE = 'daily:from';
const TAG = /^[a-z0-9][a-z0-9._-]{0,39}$/;

/**
 * The campaign tags on the address this page was opened with, when it has a source: what a start
 * sends so a game begun from a shared result can be counted (docs/DAILY.md §8). The API keeps only
 * tags from its own short list.
 */
export function linkSource(search: string): { readonly source: string; readonly medium?: string } | null {
  const q = new URLSearchParams(search);
  const source = q.get('utm_source')?.toLowerCase() ?? '';
  const medium = q.get('utm_medium')?.toLowerCase() ?? '';
  if (!TAG.test(source)) return null;
  return TAG.test(medium) ? { source, medium } : { source };
}

function keepSource(search: string): void {
  const from = linkSource(search);
  if (!from) return;
  try {
    window.sessionStorage.setItem(SOURCE_STORE, JSON.stringify(from));
  } catch {
    // Storage is off: the game plays, and this start is counted without a source.
  }
}

/** The kept tags. They stay until a start succeeds (`dropSource`), so a start that failed and is tried again still says where it came from. */
function readSource(): { readonly source?: string; readonly medium?: string } {
  try {
    const raw = window.sessionStorage.getItem(SOURCE_STORE);
    if (!raw) return {};
    const from = JSON.parse(raw) as { source?: unknown; medium?: unknown };
    return typeof from.source === 'string' ? linkSource(`utm_source=${encodeURIComponent(from.source)}${typeof from.medium === 'string' ? `&utm_medium=${encodeURIComponent(from.medium)}` : ''}`) ?? {} : {};
  } catch {
    return {};
  }
}

/** A game began: a second game in this tab did not come from that link. */
function dropSource(): void {
  try {
    window.sessionStorage.removeItem(SOURCE_STORE);
  } catch {
    // Storage is off: nothing was kept.
  }
}

/** Hand a result over: the share sheet where there is one, else the clipboard. What happened, for the page to say. */
async function hand(text: string, url: string): Promise<'shared' | 'cancelled' | 'copied' | 'failed'> {
  if (typeof navigator.share === 'function') {
    try {
      await navigator.share({ text, url });
      return 'shared';
    } catch (err) {
      // The player closed the sheet: not an error, and not a share.
      if (err instanceof Error && err.name === 'AbortError') return 'cancelled';
    }
  }
  try {
    await navigator.clipboard.writeText(`${text}\n${url}`);
    return 'copied';
  } catch {
    return 'failed';
  }
}

const SHARE_NOTE = { shared: '', cancelled: '', copied: 'Copied. Paste it anywhere.', failed: "Couldn't copy that. Select the result and copy it by hand." } as const;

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

/**
 * What leaving costs while today's game is in play, and null when it is not (docs/DAILY.md §1). The game
 * waits where it was until the campus's midnight; a prompt on the clock does not.
 */
export function quitCost(state: Pick<State, 'status' | 'prompt'> | null | undefined): string | null {
  if (state?.status !== 'playing') return null;
  return state.prompt ? 'The prompt on the clock gets no answer.' : 'The rest wait for you until midnight.';
}

const dayLabel = (day: string): string => new Date(`${day}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });

/** The stage while the first prompt is on its way: its dots and its crowd, so nothing moves when it lands. */
function Opening(): ReactElement {
  return (
    <section className="daily-stage" data-screen="play" aria-busy="true" style={{ '--left': 1 } as CSSProperties}>
      <div className="daily-top">
        <ol className="daily-dots" aria-hidden="true">
          {Array.from({ length: daily.PROMPTS_PER_DAY }, (_, i) => (
            <li key={i} data-state={i === 0 ? 'now' : 'next'} />
          ))}
        </ol>
      </div>
      <p className="ac-sr" role="status">
        Getting your first prompt
      </p>
      <AskScene />
    </section>
  );
}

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
    <form className="daily-stage" data-screen="play" data-low={left <= daily.lowSeconds(prompt.seconds) ? '' : undefined} style={{ '--left': left / prompt.seconds } as CSSProperties} onSubmit={submit}>
      <div className="daily-top">
        <ol className="daily-dots" aria-label={`Prompt ${prompt.position} of ${prompt.of}`}>
          {Array.from({ length: prompt.of }, (_, i) => (
            <li key={i} data-state={i + 1 < prompt.position ? 'done' : i + 1 === prompt.position ? 'now' : 'next'} />
          ))}
        </ol>
        <span className="daily-clock" role="timer" aria-label={`${left} seconds left`}>
          {left}
        </span>
      </div>
      <div className="daily-ask">
        {prompt.kind === 'opinion' ? <p className="daily-tag">Opinion</p> : null}
        <h2 className="daily-prompt">{prompt.text}</h2>
      </div>
      {/* The answer box is the player's speech bubble: its tail points at them in the crowd below. */}
      <div className="daily-entry">
        <label className="ac-sr" htmlFor="daily-answer">
          Your answer
        </label>
        <input
          id="daily-answer"
          className="daily-input"
          value={text}
          onChange={(event) => {
            typed.current = event.target.value;
            setText(event.target.value);
          }}
          maxLength={daily.MAX_ANSWER_LENGTH}
          placeholder="Your answer"
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          enterKeyHint="send"
          autoFocus
          disabled={busy}
        />
        <button type="submit" className="daily-key" disabled={busy || text.trim().length === 0}>
          Lock in
        </button>
      </div>
      <AskScene />
    </form>
  );
}

/** What one answer came to, in a few words. */
export function answerNote(a: daily.DailyAnswerView): string {
  if (a.addedLate) return 'You were right. We added it.';
  if (a.unlisted) return 'Not on the list yet. We check before midnight.';
  if (a.typed === null) return 'Time ran out.';
  return a.count !== undefined && a.players !== undefined ? `${a.count} of ${a.players} said this` : '';
}

/** Where the score stands on campus: the share of the field in the better half, the place itself below it. */
export function DailyPlace({ result, campus }: { readonly result: Pick<daily.DailyResult, 'rank' | 'topPercent' | 'players' | 'settled'>; readonly campus: string }): ReactElement {
  const place = `#${result.rank} of ${result.players}`;
  const end = result.settled ? '' : ' so far · Final at midnight';
  return result.topPercent === undefined ? (
    <>
      <strong>{place}</strong> at {campus}
      {end}
    </>
  ) : (
    <>
      <strong>Top {result.topPercent}%</strong> at {campus}
      {result.settled ? ` · ${place}` : end}
    </>
  );
}

function Result({ state, campusSlug, onShared }: { readonly state: State; readonly campusSlug: string; readonly onShared: () => void }): ReactElement | null {
  const [note, setNote] = useState('');
  const result = state.result;
  if (!result) return null;
  const share = async (): Promise<void> => {
    const how = await hand(result.share, shareUrl(window.location.origin, campusSlug));
    setNote(SHARE_NOTE[how]);
    if (how === 'shared' || how === 'copied') onShared();
  };
  return (
    <>
      <section className="daily-stage" data-screen="done" aria-label={`Your result, ${dayLabel(result.day)}`}>
        <How id="daily" data={state} corner />
        <p className="daily-total">
          <span className="ac-sr">Score </span>
          <strong>{result.score}</strong>
        </p>
        <ol className="daily-tiles" aria-hidden="true">
          {result.answers.map((a, i) => (
            <li key={a.position} data-tier={daily.tier(a.points)} style={{ '--i': i } as CSSProperties}>
              {a.points}
            </li>
          ))}
        </ol>
        <DailyScene />
        <div className="daily-front">
        <p className="daily-place">
          {result.rank !== undefined ? (
            <DailyPlace result={result} campus={state.campus} />
          ) : state.guest ? (
            <>{dayLabel(result.day)} · Guest game</>
          ) : (
            <>
              {dayLabel(result.day)} · {result.players} {result.players === 1 ? 'player' : 'players'} so far · Final at midnight
            </>
          )}
        </p>
        {state.guest ? (
          <div className="daily-keep">
            <p>Sign in with your {state.campus} email today to keep this score.</p>
            <SignInLink className="daily-key" />
          </div>
        ) : (
          <div className="daily-keep">
            <button type="button" className="daily-key" onClick={() => void share()}>
              Share
            </button>
            <p className="daily-paid">
              <Tickets amount={result.tickets.play} sign />
              {result.tickets.score !== null ? (
                <>
                  {' + '}
                  <Tickets amount={result.tickets.score} sign />
                </>
              ) : (
                <> now · up to {state.pays.scoreMax} more at midnight</>
              )}
            </p>
            {note ? (
              <p className="daily-small" role="status">
                {note}
              </p>
            ) : null}
            {/* Until the score settles there is something to wait for, so this is where push is offered. */}
            {result.settled ? null : <PushAsk />}
            {/* Inside the iPhone app, which has no web push: a reminder held on the phone. */}
            {result.settled ? null : <RemindAsk opensAt={state.closesAt} />}
          </div>
        )}
        </div>
      </section>
      <ol className="daily-answers">
        {result.answers.map((a) => (
          <li key={a.position}>
            <span className="daily-tile" data-tier={daily.tier(a.points)}>
              {a.points}
            </span>
            <span className="daily-answer">
              <strong>{a.answer ?? a.typed ?? 'No answer'}</strong>
              <span>{a.prompt}</span>
              {answerNote(a) ? <span>{answerNote(a)}</span> : null}
            </span>
          </li>
        ))}
      </ol>
    </>
  );
}

const SCOPES: ReadonlyArray<{ readonly value: daily.DailyBoardScope; readonly label: string }> = [
  { value: 'campus', label: 'Campus' },
  { value: 'friends', label: 'Friends' },
  { value: 'crew', label: 'My crew' },
];

/** The player's own settled day: the tiles, the final place, and a key that shares it. Nothing when they did not play it. */
function Settled({ day, campus, campusSlug }: { readonly day: string; readonly campus: string; readonly campusSlug: string }): ReactElement | null {
  const mine = useApi<daily.DailyResult>(`/api/v1/daily/results/${day}`);
  const [note, setNote] = useState('');
  const result = mine.data;
  if (!result?.settled) return null;
  const share = async (): Promise<void> => {
    const how = await hand(result.share, shareUrl(window.location.origin, campusSlug));
    setNote(SHARE_NOTE[how]);
    if (how === 'shared' || how === 'copied') void api('POST', '/api/v1/daily/shared', { day });
  };
  return (
    <section className="daily-final" aria-label={`Your final result, ${dayLabel(day)}`}>
      <ol className="daily-final-tiles" aria-hidden="true">
        {result.answers.map((a) => (
          <li key={a.position} className="daily-tile" data-tier={daily.tier(a.points)}>
            {a.points}
          </li>
        ))}
      </ol>
      <p className="daily-final-place">
        <strong>{result.score}</strong>
        {result.topPercent !== undefined ? (
          <span>
            {dayLabel(day)} · Top {result.topPercent}% at {campus}
          </span>
        ) : result.rank !== undefined ? (
          <span>
            {dayLabel(day)} · #{result.rank} of {result.players}
          </span>
        ) : (
          <span>{dayLabel(day)}</span>
        )}
      </p>
      <button type="button" className="daily-key" onClick={() => void share()}>
        Share
      </button>
      {note ? (
        <p className="daily-small" role="status">
          {note}
        </p>
      ) : null}
    </section>
  );
}

function Yesterday({ campus, campusSlug }: { readonly campus: string; readonly campusSlug: string }): ReactElement | null {
  const [scope, setScope] = useState<daily.DailyBoardScope>('campus');
  const day = useApi<daily.DailyDayView>('/api/v1/daily/days/latest');
  const board = useApi<daily.DailyBoard>(day.data ? `/api/v1/daily/board?scope=${scope}&day=${day.data.day}` : null);
  if (!day.data) return null;
  return (
    <>
      <Settled key={day.data.day} day={day.data.day} campus={campus} campusSlug={campusSlug} />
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
                <p className="daily-small">Nobody landed an answer on the list.</p>
              )}
              <p className="daily-small">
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
          <p className="daily-small">{scope === 'campus' ? 'Nobody is on this board yet.' : scope === 'friends' ? 'None of your friends played that day.' : 'Nobody in your crew played that day.'}</p>
        ) : null}
      </Section>
    </>
  );
}

/** How the game is played over another screen (daily-here.tsx): the campus a visitor plays at, and who hears how it stands. */
export interface Here {
  readonly campus: string | null;
  readonly onState: (state: State) => void;
}

/**
 * A player's first time at the game, as far as this browser knows: its cards are shown before a clock
 * runs (docs/FRONTEND.md §9b-3). Somebody with no account came to play a friend's link, and plays.
 */
export const firstTime = (player: unknown): boolean => Boolean(player) && howSeen('daily') === false;

/**
 * The game. On its page it opens on its artwork and a Start key. Played `here`, over the screen its
 * key was pressed on, that press was the start: the first prompt is asked for at once. The one press
 * that starts nothing by itself is a player's first: the game says what it is, and "Play" starts it.
 */
export function DailyRoom({ here }: { readonly here?: Here } = {}): ReactElement {
  const { player } = usePlayer();
  const search = useSearchParams();
  const linked = here ? here.campus : campusOf(search.toString());
  // A visitor plays at the campus the link names; an account plays at its own.
  const campus = player ? null : linked;
  const [token, setToken] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [state, setState] = useState<State | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [late, setLate] = useState(false);
  const [missing, setMissing] = useState(false);
  const inPlace = here !== undefined;
  // The press that opened the game starts it once. Coming back to the tab later only reads where it stands.
  const begun = useRef(false);
  // Holds the keyboard between prompts: a phone puts it away when the box it was typing in goes.
  const hold = useRef<HTMLInputElement>(null);

  const begin = useCallback(async (seat: { readonly campus?: string; readonly guest?: string }, wanted: () => boolean = () => true): Promise<void> => {
    const res = await api<Started>('POST', '/api/v1/daily/start', { ...seat, ...readSource() });
    if (!wanted()) return;
    setMissing(res.status === 404);
    setReady(true);
    if (!res.ok || !res.data) {
      setError(res.status === 404 ? '' : res.message);
      return;
    }
    dropSource();
    if (seat.campus && res.data.guestToken) {
      writeToken(seat.campus, res.data.guestToken);
      setToken(res.data.guestToken);
    }
    setError('');
    setState(res.data);
  }, []);

  /** `wanted` is asked once the answer is in: one for an account that has since left is dropped. */
  const load = useCallback(async (seat: string, wanted: () => boolean = () => true): Promise<void> => {
    const res = await api<State>('GET', `/api/v1/daily${seat}`);
    if (!wanted()) return;
    setMissing(res.status === 404);
    setError(res.ok || res.status === 404 ? '' : res.message);
    setState(res.ok ? res.data : null);
    setReady(true);
  }, []);

  // The account by its campus and handle: the player object itself is replaced each time the account is
  // read again, and a game being played must not be loaded over because of it.
  const seated = player ? `${player.university.slug}/${player.card.handle}` : player;
  useEffect(() => {
    if (seated === undefined) return;
    let active = true;
    const first = (): boolean => {
      const go = inPlace && !begun.current && !firstTime(player);
      begun.current = true;
      return go;
    };
    void (async () => {
      if (seated) {
        // A guest game from today in this browser becomes the account's, once. Whatever the server
        // answers (kept, none left, already played), the token has done its job.
        const slug = seated.slice(0, seated.indexOf('/'));
        const held = readToken(slug);
        if (held) {
          await api('POST', '/api/v1/daily/claim', { guest: held });
          writeToken(slug, null);
        }
        if (active) await (first() ? begin({}, () => active) : load('', () => active));
        return;
      }
      if (!campus) {
        setReady(true);
        return;
      }
      const held = readToken(campus);
      setToken(held);
      if (active) await (first() ? begin({ campus, ...(held ? { guest: held } : {}) }, () => active) : load(seatQuery(campus, held), () => active));
    })();
    return () => {
      active = false;
    };
  }, [seated, campus, load, begin, inPlace]);

  // A page left open past midnight holds yesterday's game: coming back asks again. Never over a game in
  // play, and an answer that lands after Start was pressed is dropped, so nothing is loaded over a prompt.
  const still = ready && !busy && state?.status !== 'playing';
  const seat = seated ? '' : campus ? seatQuery(campus, token) : null;
  useEffect(() => {
    if (!still || seat === null) return undefined;
    let active = true;
    const again = (): void =>
      void api<State>('GET', `/api/v1/daily${seat}`).then((res) => {
        if (!active || !res.ok) return;
        setMissing(false);
        setError('');
        setState(res.data);
      });
    window.addEventListener('focus', again);
    window.addEventListener('pageshow', again);
    return () => {
      active = false;
      window.removeEventListener('focus', again);
      window.removeEventListener('pageshow', again);
    };
  }, [still, seat, seated]); // seated: two accounts share the empty seat, and one's answer is never shown to the other

  // The link's tags are read while the address still has them (the arrival counter takes them off).
  const arrived = useRef(search.toString());
  useEffect(() => keepSource(arrived.current), []);

  const who = campus ? { campus, ...(token ? { guest: token } : {}) } : {};

  const start = async (): Promise<void> => {
    setBusy(true);
    setLate(false);
    await begin(who);
    setBusy(false);
  };

  // Whoever put the game over their screen hears how it stands, to say so when it closes.
  const tell = here?.onState;
  useEffect(() => {
    if (state) tell?.(state);
  }, [state, tell]);

  const answer = async (position: number, text: string): Promise<void> => {
    if (position < (state?.prompts ?? 0)) hold.current?.focus({ preventScroll: true });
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

  /** Start, from a key: the focus moves inside the press, which is what brings a phone's keyboard up. */
  const play = (): void => {
    hold.current?.focus({ preventScroll: true });
    void start();
  };

  const campusSlug = player ? player.university.slug : (campus ?? '');
  const signedOutNoCampus = player === null && !campus;

  // In play from the first prompt to the result: the bars are away and Back asks (in-play.tsx). The game
  // stays where it is without the player, so its quit is leaving the page, the way the back key would.
  const cost = quitCost(state);
  useInPlay(cost !== null);
  const stepBack = useStepBack();

  if (inPlace && !state && !missing && !signedOutNoCampus) {
    return (
      <div className="ac-room daily" style={roomStyle('daily')}>
        <input ref={hold} className="ac-sr daily-hold" aria-label="Next answer" autoComplete="off" />
        {error ? (
          <section className="daily-stage" data-screen="start">
            <h1 className="daily-name">Daily</h1>
            <DozeScene />
            <div className="daily-front">
              <p className="daily-line" role="alert">{error}</p>
              <button type="button" className="daily-key daily-key--big" disabled={busy} onClick={() => void start()}>
                Try again
              </button>
            </div>
          </section>
        ) : (
          <Opening />
        )}
      </div>
    );
  }

  return (
    <div className="ac-room daily" style={roomStyle('daily')}>
      {inPlace ? null : <title>Daily · Afterclass</title>}
      {state?.status === 'playing' || state?.status === 'ready' ? <input ref={hold} className="ac-sr daily-hold" aria-label="Next answer" autoComplete="off" tabIndex={-1} /> : null}
      <Gate loading={player === undefined || !ready} error={error} signedOut={signedOutNoCampus}>
        {missing || !state || state.status === 'closed' ? (
          <>
            <section className="daily-stage" data-screen="start">
              <h1 className="daily-name">Daily</h1>
              <DozeScene />
              <div className="daily-front">
                <p className="daily-line">{missing ? 'Not open on this campus yet.' : 'No game today. Back tomorrow.'}</p>
                <Link className="daily-key" href="/arcade">
                  Open the arcade
                </Link>
              </div>
            </section>
            {player && !missing && !inPlace ? <Yesterday key={state?.day} campus={state?.campus ?? player.university.title} campusSlug={campusSlug} /> : null}
          </>
        ) : (
          <>
            {state.status === 'ready' ? (
              <section className="daily-stage" data-screen="start">
                <h1 className="daily-name">Daily</h1>
                <How id="daily" data={state} unasked={!state.guest} last="Play" onLast={play} corner />
                <DailyScene />
                <div className="daily-front">
                  <p className="daily-line">Say what nobody else says.</p>
                  <ul className="daily-facts">
                    <li>
                      <strong>{state.prompts}</strong> prompts
                    </li>
                    <li>
                      <strong>{state.seconds}</strong> seconds each
                    </li>
                    {state.guest ? null : (
                      <li>
                        <strong>
                          <Tickets amount={state.pays.play} sign />
                        </strong>{' '}
                        to play
                      </li>
                    )}
                  </ul>
                  <button type="button" className="daily-key daily-key--big" disabled={busy} onClick={play}>
                    Start
                  </button>
                  {state.guest ? <p className="daily-small">Guest game. Sign in with a {state.campus} email today to keep your score.</p> : null}
                </div>
              </section>
            ) : (
              <h1 className="ac-sr">Daily</h1>
            )}
            {late ? <Notice tone="info">That one came in after the clock. It counts as no answer.</Notice> : null}
            {cost !== null ? (
              <div className="daily-play">
                {/* One key for the whole game, outside the prompt's own card, so its question stays up from
                    prompt to prompt. Played over another screen, that screen's cross is the key (daily-here.tsx). */}
                {inPlace ? null : (
                  <QuitKey className="daily-quit" cost={cost} onQuit={() => quitTo(() => void stepBack())}>
                    <Sprite name="cross" size={20} />
                  </QuitKey>
                )}
                {state.prompt ? (
                  <PromptCard key={state.prompt.position} prompt={state.prompt} busy={busy} onAnswer={(text) => void answer(state.prompt?.position ?? 0, text)} />
                ) : (
                  <section className="daily-stage" data-screen="play" data-low="" style={{ '--left': 0 } as CSSProperties}>
                    <div className="daily-top">
                      <span />
                      <span className="daily-clock">0</span>
                    </div>
                    <h2 className="daily-prompt">Time ran out.</h2>
                    <div className="daily-entry">
                      <button type="button" className="daily-key" disabled={busy} onClick={() => void start()}>
                        Next prompt
                      </button>
                    </div>
                    <AskScene />
                  </section>
                )}
              </div>
            ) : null}
            {state.status === 'done' ? <Result state={state} campusSlug={campusSlug} onShared={() => void api('POST', '/api/v1/daily/shared')} /> : null}
            {player && state.status !== 'playing' && !inPlace ? <Yesterday key={state.day} campus={state.campus} campusSlug={campusSlug} /> : null}
          </>
        )}
      </Gate>
    </div>
  );
}
