'use client';

// apps/web — first run (docs/FRONTEND.md §9b): one flow, left to right, from the first open into the app. You
// see what Afterclass is on the way home from class, sign in to the seat that is kept for you on the bus, say who
// you are and get to your room. No game is explained here: each does that itself the first time it is opened.
// Signing in is a step, so /signin and /start draw the same screens; /signin only opens on the email.
// Everything happens in one scene (first-scene.tsx) that stays on screen the whole way; first.tsx slides the steps
// under it.
import Link from 'next/link';
import { useEffect, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { platform } from '@quad/core';
import { afterSignIn, signOut } from '@/auth/auth-client';
import { api, useApi } from './api';
import { Bones, First, Keys, type View } from './first';
import { leaveFor, useWasOn } from './first-back';
import { PIECE_KEYS, PLACES, piecesBy, placeAt, useBeat, useCalm, type Piece, type Place } from './first-beat';
import { PIECE_NAME, PieceArt, type SceneProps } from './first-scene';
import { feel } from './feed-juice';
import { Maker } from './maker';
import { backInApp } from './native';
import { Sprite } from './pixels';
import { usePlayer, type Player } from './player';
import { FOURTH } from './regulars';
import { stepAt, stepsFor, unfinished, type Step } from './setup';
import { shareLink } from './share';
import { CodeStep, EmailStep, markPending, usePending } from './sign-in';
import { Texts } from './texts';
import { Notice, Tickets } from './ui';
import { hasBefore, type Trail } from './ways-back';

const SHAPE = /^[a-zA-Z0-9_-]{3,24}$/;

// Where the player is in the flow is kept in this browser until first run ends, so someone who
// closes the app halfway comes back to the step they left. Storage can be switched off entirely;
// then they resume just after the name.
const KEY = 'ac.start.step';
function recall(): string | null {
  try {
    return window.localStorage.getItem(KEY);
  } catch {
    return null;
  }
}
function remember(step: Step | null): void {
  try {
    if (step) window.localStorage.setItem(KEY, step);
    else window.localStorage.removeItem(KEY);
  } catch {
    /* nothing to keep it in */
  }
}

/** The email as far as it was typed, for whoever stops to read the Terms. Kept by this page alone: a reload forgets it. */
let typedEmail = '';
const keepEmail = (value: string): void => {
  typedEmail = value;
};

/** Where Afterclass opens, for whoever came from nowhere in particular. */
const HOME = '/feed';

/**
 * First run is over: the API marks it (and pays for it) once however often this runs, and says where to
 * go and what it paid. Answers with that, or with what went wrong.
 */
async function complete(next: string | null): Promise<platform.CompleteOnboardingResponse | string> {
  const res = await api<platform.CompleteOnboardingResponse>('POST', '/api/v1/account/onboarding/complete', { next: next ?? HOME });
  if (!res.ok || !res.data) return res.message;
  remember(null);
  return res.data;
}

/** Out without finishing: the account keeps its place, and the next sign-in opens first run again. */
async function out(): Promise<void> {
  await signOut();
  window.location.assign('/start');
}

/**
 * Back from sign-in, opened by its own door: to the screen it was opened from, in the iPhone app or on the
 * site. Answers false when it was opened from nowhere, and nothing has moved.
 */
async function backToWhereTheyWere(): Promise<boolean> {
  if (await backInApp()) return true;
  if (!hasBefore((window as { navigation?: Trail }).navigation)) return false;
  window.history.back();
  return true;
}

/** On to where first run was headed. The API checked this destination; it may be a game's own site. */
const leave = (done: platform.CompleteOnboardingResponse): void => void leaveFor(done.next);

/** How long everybody laughs along with what you did before the next step comes by itself. */
const CHEER_MS = 1500;

/** Runs something once, a moment from now; asking again starts the moment over, and leaving forgets it. */
function useSoon(): (what: () => void) => void {
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  return (what) => {
    clearTimeout(timer.current);
    timer.current = setTimeout(what, CHEER_MS);
  };
}

/** Is this name free? Asked a beat after the typing stops. Saving is still what decides. */
function useAvailability(wanted: string, mine: string): 'free' | 'taken' | null {
  const [seen, setSeen] = useState<{ readonly name: string; readonly taken: boolean } | null>(null);
  useEffect(() => {
    if (!SHAPE.test(wanted) || wanted === mine) return undefined;
    const timer = setTimeout(() => {
      void api<platform.PlayerProfile>('GET', `/api/v1/players/${encodeURIComponent(wanted)}`).then((res) => {
        if (res.ok || res.status === 404) setSeen({ name: wanted, taken: res.ok && res.data?.relation !== 'self' });
      });
    }, 350);
    return () => clearTimeout(timer);
  }, [wanted, mine]);
  return seen?.name === wanted ? (seen.taken ? 'taken' : 'free') : null;
}

/* ---- The opening -------------------------------------------------------------------------------------------- */

/** What Afterclass is, a line for each place on the way home, set in rows. */
export const LINES: Readonly<Record<Place, readonly string[]>> = {
  stop: ['Class', 'is out.'],
  bus: ['A new', 'game every', 'week.'],
  room: ['And a room', 'that’s yours.'],
};
const ALL_LINES = PLACES.map((place) => LINES[place].join(' ')).join(' ');

/** The opening, a place at a time. Whoever asked for less motion stays on the bus and is told all of it at once. */
function useOpening(): SceneProps {
  const { place, into } = placeAt(useBeat());
  if (useCalm()) return { place: 'bus', seat: 'open', line: <span className="fs-line fs-line--whole">{ALL_LINES}</span> };
  return {
    place,
    seat: 'open',
    pieces: piecesBy(into),
    round: true,
    line: (
      <span className="fs-line">
        {LINES[place].map((row) => (
          <span key={row}>{row}</span>
        ))}
      </span>
    ),
  };
}

/** One way on, for somebody new and for somebody coming back: the email after it knows which. */
function WelcomeStep({ onDone }: { readonly onDone: () => void }): ReactElement {
  return (
    <div className="st-step">
      <Keys>
        <button type="button" className="st-key" onClick={onDone}>
          Hop on
        </button>
      </Keys>
      <p className="st-fine">Been here before? Same way in.</p>
    </div>
  );
}

/* ---- Who you are ------------------------------------------------------------------------------------------ */

/** What a step has to say when it is the last one and first run would not end: the same key asks again. */
interface Ending {
  readonly leaving: boolean;
  readonly failed: string;
}

export function NameStep({ player, draft, leaving, failed, onDraft, onDone }: Ending & { readonly player: Player; readonly draft: string; readonly onDraft: (value: string) => void; readonly onDone: () => void }): ReactElement {
  const { refresh } = usePlayer();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const fits = SHAPE.test(draft);
  const found = useAvailability(draft, player.card.handle);

  async function save(event: React.FormEvent): Promise<void> {
    event.preventDefault();
    if (!fits) {
      setProblem('Use 3 to 24 letters, numbers, underscores or hyphens.');
      return;
    }
    if (draft !== player.card.handle) {
      setBusy(true);
      setProblem('');
      const res = await api<platform.AccountResponse>('PATCH', '/api/v1/account', { handle: draft });
      if (!res.ok) {
        setBusy(false);
        setProblem(res.status === 409 ? `@${draft} is taken. Try another.` : res.message);
        return;
      }
      await refresh();
      setBusy(false);
    }
    onDone();
  }

  // One short line under the field, changing as they type: what is missing, then whether the name is free.
  let hint: ReactNode = 'Everyone sees this. You can change it later.';
  let tone = '';
  if (draft && !fits) hint = draft.length < 3 ? 'Three characters or more.' : 'Letters, numbers, _ and - only.';
  else if (fits && found === 'taken') [hint, tone] = ['Taken. Try another.', 'bad'];
  else if (fits && (found === 'free' || draft === player.card.handle)) [hint, tone] = ["It's yours.", 'good'];
  else if (fits) hint = 'Checking…';

  return (
    <form className="st-step" onSubmit={(e) => void save(e)} noValidate>
      <div className="st-at" data-tone={tone || undefined}>
        <span aria-hidden="true">@</span>
        <input
          id="st-handle"
          name="handle"
          value={draft}
          onChange={(e) => {
            onDraft(e.target.value.trim().replace(/^@/, ''));
            setProblem('');
          }}
          autoComplete="username"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="go"
          maxLength={24}
          placeholder="yourname"
          aria-label="Username"
          aria-describedby="st-name-hint"
          data-first
          required
        />
        {tone === 'good' ? <Sprite name="check" size={22} /> : null}
      </div>
      {problem || failed ? (
        <Notice tone="bad">{problem || failed}</Notice>
      ) : (
        <span id="st-name-hint" className={tone ? `st-hint st-hint--${tone}` : 'st-hint'} aria-live="polite">
          {hint}
        </span>
      )}
      <Keys>
        <button type="submit" className="st-key" disabled={busy || leaving}>
          {busy || leaving ? 'Saving…' : 'Continue'}
        </button>
      </Keys>
      <p className="st-fine">
        <button type="button" className="st-link" onClick={() => void out()}>
          Sign out
        </button>
      </p>
    </form>
  );
}

/** One class year as a felt pennant on the string: the year is the artwork. */
function Pennant({ year }: { readonly year: number }): ReactElement {
  return (
    <svg className="st-pennant" viewBox="0 0 72 88" aria-hidden="true">
      <path className="st-pennant-shade" d="M10 14h60v44L40 84 10 58z" />
      <path className="st-pennant-felt" d="M6 10h60v44L36 80 6 54z" />
      <path className="st-pennant-band" d="M6 10h60v10H6z" />
      <text x="36" y="50" textAnchor="middle">
        {`’${String(year).slice(-2)}`}
      </text>
    </svg>
  );
}

/** The line that Afterclass is for adults (docs/adr/0059-eighteen-and-over.md), for a screen that does not have the email's. */
const AgeLine = (): ReactElement => (
  <p className="st-fine">
    By going on you confirm you’re 18 or older and agree to the <Link href="/terms">Terms</Link>.
  </p>
);

/**
 * Graduation year (docs/PROFILES.md "Details"). The server will not end first run without it, so there is no
 * Skip here. They went past the 18 and over line at the email, and that is recorded with it. Somebody who came
 * back to this step in a later sitting may have signed in before there was one: `line` shows it to them here.
 */
function ClassStep({ player, years, line, onDone }: { readonly player: Player; readonly years: readonly number[]; readonly line: boolean; readonly onDone: () => void }): ReactElement {
  const { refresh } = usePlayer();
  const [year, setYear] = useState<number | null>(player.details.graduationYear);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  // Four fit a phone's width at a size worth tapping; the later classes come up on request.
  const [all, setAll] = useState(year !== null && years.indexOf(year) > 3);
  const shown = all ? years : years.slice(0, 4);

  async function save(event: React.FormEvent): Promise<void> {
    event.preventDefault();
    if (year === null) {
      setProblem('Pick the year you graduate.');
      return;
    }
    setBusy(true);
    setProblem('');
    const res = await api<platform.AccountResponse>('PATCH', '/api/v1/account', { graduationYear: year, ageLine: true });
    if (!res.ok) {
      setBusy(false);
      setProblem(res.message);
      return;
    }
    await refresh();
    onDone();
  }

  return (
    <form className="st-step" onSubmit={(e) => void save(e)} noValidate>
      <fieldset className="st-years">
        <legend className="ac-sr">Graduation year</legend>
        {shown.map((y) => (
          <label key={y} className="st-year">
            <input
              type="radio"
              name="year"
              className="ac-sr"
              checked={year === y}
              onChange={() => {
                setYear(y);
                setProblem('');
              }}
            />
            <Pennant year={y} />
            <span className="ac-sr">Class of {y}</span>
          </label>
        ))}
      </fieldset>
      {all ? null : (
        <button type="button" className="st-link st-later" onClick={() => setAll(true)}>
          Later than {shown.at(-1)}
        </button>
      )}
      {problem ? <Notice tone="bad">{problem}</Notice> : null}
      <Keys>
        <button type="submit" className="st-key" disabled={busy}>
          {busy ? 'Saving…' : 'Continue'}
        </button>
      </Keys>
      {line ? <AgeLine /> : null}
    </form>
  );
}

/**
 * For an account from before Afterclass was 18 and over, once, the next time it opens the app. One that had said
 * it is under 18 is told, and keeps everything as it is: going on does not change what it said.
 */
export function LineStep({ minor, leaving, failed, onDone }: Ending & { readonly minor: boolean; readonly onDone: () => void }): ReactElement {
  const { refresh } = usePlayer();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  async function pass(): Promise<void> {
    setBusy(true);
    setProblem('');
    const res = await api<platform.AccountResponse>('PATCH', '/api/v1/account', { ageLine: true });
    setBusy(false);
    if (!res.ok) {
      setProblem(res.message);
      return;
    }
    await refresh();
    onDone();
  }
  return (
    <div className="st-step">
      {minor ? <p className="st-hint">You told us you’re under 18. Your account stays just as it is.</p> : null}
      {problem || failed ? <Notice tone="bad">{problem || failed}</Notice> : null}
      <Keys>
        <button type="button" className="st-key" disabled={busy || leaving} onClick={() => void pass()}>
          {busy || leaving ? 'One moment…' : minor ? 'OK' : 'I’m 18 or older'}
        </button>
      </Keys>
      {minor ? null : <AgeLine />}
      <p className="st-fine">
        <button type="button" className="st-link" onClick={() => void out()}>
          Sign out
        </button>
      </p>
    </div>
  );
}

/** The character maker, filling the screen. Skip keeps the character their name gave them. */
function LookStep({ player, onDone }: { readonly player: Player; readonly onDone: () => void }): ReactElement {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);
  return (
    <Maker
      player={player}
      title="Make it you"
      heading={heading}
      lead={
        <button type="button" className="ch-skip" onClick={onDone}>
          Skip
        </button>
      }
      onDone={onDone}
    />
  );
}

/**
 * The same phone form as settings. It has forms of its own, so this step is not one. There is no
 * way past it but a verified number: the server refuses to end first run without one.
 */
export function PhoneStep({ leaving, failed, onDone }: Ending & { readonly onDone: () => void }): ReactElement {
  const { player } = usePlayer();
  return (
    <div className="st-step">
      <p className="st-hint">One account per player. No texts unless you switch them on.</p>
      <Texts bare />
      {failed ? <Notice tone="bad">{failed}</Notice> : null}
      <Keys>
        {player?.phoneVerified ? (
          <button type="button" className="st-key" disabled={leaving} onClick={onDone}>
            {leaving ? 'One moment…' : 'Continue'}
          </button>
        ) : null}
      </Keys>
    </div>
  );
}

/* ---- Your room ------------------------------------------------------------------------------------------------ */

/** Your room, tried: tap a piece and it drops in. They are the ones a new room is given. */
export function RoomStep({ pieces, leaving, failed, onPlace, onDone }: Ending & {
  readonly pieces: readonly Piece[];
  readonly onPlace: (pieces: readonly Piece[]) => void;
  readonly onDone: () => void;
}): ReactElement {
  const soon = useSoon();
  return (
    <div className="st-step">
      <div className="st-picks" role="group" aria-label="Put something in your room">
        {PIECE_KEYS.map((piece) => (
          <button
            key={piece}
            type="button"
            className="st-pick"
            aria-label={PIECE_NAME[piece]}
            aria-pressed={pieces.includes(piece)}
            onClick={() => {
              feel('mark');
              const now = pieces.includes(piece) ? pieces.filter((p) => p !== piece) : [...pieces, piece];
              onPlace(now);
              // Everything is in: that is a room.
              if (now.length === PIECE_KEYS.length) soon(onDone);
            }}
          >
            <PieceArt kind={piece} />
          </button>
        ))}
      </div>
      {failed ? <Notice tone="bad">{failed}</Notice> : <p className="st-hint">These are yours. So is the bed.</p>}
      <Keys>
        <button type="button" className={pieces.length ? 'st-key' : 'st-key st-key--quiet'} disabled={leaving} onClick={onDone}>
          {leaving ? 'One moment…' : pieces.length ? 'Done' : 'Skip'}
        </button>
      </Keys>
    </div>
  );
}

/* ---- You are in ---------------------------------------------------------------------------------------------- */

/**
 * The last screen. `granted` is the server's own count of what it just paid (nothing the second time), so
 * no ticket is shown that was not given. The way on is first and always works; the rest is an offer.
 */
export function InStep({ player, granted, onGo }: { readonly player: Player; readonly granted: number; readonly onGo: () => void }): ReactElement {
  const { refresh } = usePlayer();
  const invites = useApi<platform.InvitesResponse>('/api/v1/invites').data ?? null;
  const [copied, setCopied] = useState(false);
  const [emailMe, setEmailMe] = useState(player.consents.releaseEmail);
  const [problem, setProblem] = useState('');

  // Saved the moment it is switched, so what it shows is what is stored. A failed save switches it back.
  async function email(wanted: boolean): Promise<void> {
    setEmailMe(wanted);
    const res = await api('PATCH', '/api/v1/account', { consents: { releaseEmail: wanted } });
    setProblem(res.ok ? '' : res.message);
    if (res.ok) await refresh();
    else setEmailMe(!wanted);
  }

  return (
    <div className="st-step">
      {granted > 0 ? (
        <p className="st-paid">
          <Tickets amount={granted} sign /> to spend in the shop
        </p>
      ) : null}
      <Keys>
        <button type="button" className="st-key" onClick={onGo}>
          Start playing
        </button>
      </Keys>
      {invites ? (
        <button
          type="button"
          className="st-key st-key--quiet"
          onClick={() => void shareLink('start', 'Come play on Afterclass with me:', invites.links.game ?? invites.links.platform).then((r) => setCopied(r === 'copied'))}
        >
          {copied ? 'Link copied' : 'Bring a friend'}
          <Tickets amount={invites.lifetime.perFriend} sign />
        </button>
      ) : null}
      <label className="ac-check st-news">
        <input type="checkbox" role="switch" checked={emailMe} onChange={(e) => void email(e.target.checked)} />
        <span>Tell me when a new game comes out</span>
      </label>
      {problem ? <Notice tone="bad">{problem}</Notice> : null}
    </div>
  );
}

/* ---- The flow -------------------------------------------------------------------------------------------------- */

export interface StartProps {
  /** Where the link that led here wants to end up. Checked by the page, and again by the API. */
  readonly next: string | null;
  /** /signin: the flow opens on the email, for somebody who came to sign in. */
  readonly door?: boolean;
  /** An address of the right shape for this host. */
  readonly placeholder?: string;
  /** The request carried a sign-in cookie, so there may be an account to wait for before anything is drawn. */
  readonly known?: boolean;
}

const WAIT: View = { screen: 'wait', title: '', body: <Bones />, scene: { place: 'bus', seat: 'open' } };

export function Start({ next, door = false, placeholder = 'you@school.edu', known = false }: StartProps): ReactElement {
  const { player, refresh } = usePlayer();
  const offer = useApi<platform.OnboardingResponse>(player ? '/api/v1/account/onboarding' : null);
  // Asked once, here: the phone step exists only where a code can be texted and no number is on file.
  const texts = useApi<platform.NotificationPreferencesResponse>(player ? '/api/v1/notifications/preferences' : null);
  const phone = texts.data?.available === true && !texts.data.phone.verified;

  // Before there is an account.
  const pending = usePending();
  const opening = useOpening();
  // On the email: they went on to it (or back to the opening), or came in by its door, or came back to it
  // from reading the Terms.
  const [asked, setAsked] = useState<boolean | null>(null);
  const wasAsked = useWasOn('email');
  const [email, setEmail] = useState(() => typedEmail);
  useEffect(() => keepEmail(email), [email]);
  const [sentTo, setSentTo] = useState('');
  const waiting = sentTo !== '' || pending;
  // The code was right: the code step stays up, busy, until everything the next one needs is here.
  const [entered, setEntered] = useState(false);

  // With an account.
  const [draft, setDraft] = useState<string | null>(null);
  const [at, setAt] = useState<string | null>(null);
  // The steps an account that comes back already through first run is asked, or null for a new one. Decided
  // once, so a step does not vanish under the player the moment it is answered.
  const [missing, setMissing] = useState<readonly Step[] | null | undefined>(undefined);
  const [pieces, setPieces] = useState<readonly Piece[]>([]);
  const [cheer, setCheer] = useState(0);
  const [leaving, setLeaving] = useState(false);
  const [problem, setProblem] = useState('');
  // First run has just ended here: what the server answered, shown on the last screen before leaving.
  const [done, setDone] = useState<platform.CompleteOnboardingResponse | null>(null);
  const ending = useRef(false);

  const ready = player ? offer.data !== undefined && texts.data !== undefined : false;
  const named = player ? !platform.isPlaceholderHandle(player.card.handle) : false;
  if (player && ready && missing === undefined) setMissing(player.onboarded ? stepsFor({ onboarded: true, named, ageLine: player.details.ageLine }, { phone }) : null);
  const steps = missing ?? stepsFor({ onboarded: false, named, ageLine: true }, { phone });

  // Someone who has been through first run and is missing nothing has no business here: send them on. The
  // last screen, once it is showing, leaves by its own key.
  const settled = player !== null && player !== undefined && !done && !entered && !unfinished({ onboarded: player.onboarded, handle: player.card.handle, ageLine: player.details.ageLine }) && (door || missing?.length === 0);
  useEffect(() => {
    if (!settled) return;
    markPending(false); // signed in some other way (the link): the code this tab waited for is spent
    if (door) void leaveFor(afterSignIn({ onboarded: true, next }, '/'));
    else void complete(next).then((ended) => (typeof ended === 'string' ? setProblem(ended) : leave(ended)));
  }, [settled, door, next]);

  // Signed in, but the account did not load (the connection dropped at that moment): keep asking for it.
  const stuck = entered && !player;
  useEffect(() => {
    if (!stuck) return undefined;
    const timer = setInterval(() => void refresh(), 2500);
    return () => clearInterval(timer);
  }, [stuck, refresh]);

  /** The code was right. A player goes on to where they were headed; a new account carries on from here. */
  async function signedIn(answer: platform.ConfirmSignInResponse): Promise<void> {
    if (answer.onboarded) {
      void leaveFor(afterSignIn(answer, next ?? HOME));
      return;
    }
    setEntered(true);
    // A reload from here on opens first run, not the way in. Nothing is loaded: these are the same screens.
    window.history.replaceState(window.history.state, '', next ? `/start?next=${encodeURIComponent(next)}` : '/start');
    await refresh();
  }

  function visitor(): View {
    const along = (n: number): View['along'] => (door ? undefined : { at: n, of: 2 + steps.length });
    if (waiting || entered) {
      return {
        screen: 'code',
        title: 'Check your email.',
        along: along(1),
        scene: { place: 'bus', seat: 'nobody' },
        back: () => {
          setSentTo('');
          if (!door) setAsked(true);
          markPending(false);
        },
        body: <CodeStep sentTo={sentTo} next={next} onIn={(answer) => void signedIn(answer)} />,
      };
    }
    if (asked ?? (door || wasAsked)) {
      return {
        screen: 'email',
        title: 'Your seat is open.',
        along: along(1),
        scene: { place: 'bus', seat: 'open' },
        back: () => {
          if (door && asked === null) void backToWhereTheyWere().then((gone) => (gone ? undefined : setAsked(false)));
          else setAsked(false);
        },
        body: (
          <EmailStep
            email={email}
            placeholder={placeholder}
            next={next}
            onEmail={setEmail}
            onSent={() => {
              setSentTo(email.trim());
              markPending(true);
            }}
          />
        ),
      };
    }
    const sit = (): void => {
      feel('tap');
      setAsked(true);
    };
    return {
      screen: 'welcome',
      title: ALL_LINES,
      along: along(0),
      scene: opening,
      full: true,
      onScene: sit,
      body: <WelcomeStep onDone={sit} />,
    };
  }

  function account(who: Player): View {
    // Which step is showing (setup.ts): never past a name, a phone or a class that is still owed.
    const step = stepAt(steps, at ?? recall(), {
      ageLine: who.details.ageLine,
      named,
      phoneVerified: who.phoneVerified,
      answered: who.details.graduationYear !== null && who.details.ageLine,
    });
    const index = steps.indexOf(step);
    const go = (to: Step): void => {
      setProblem('');
      remember(to);
      setAt(to);
    };
    const finish = (): void => {
      // Once: a second answer would say that nothing was paid, which is true of the second time only.
      if (ending.current) return;
      ending.current = true;
      setLeaving(true);
      setProblem('');
      void complete(next).then((ended) => {
        ending.current = false;
        setLeaving(false);
        if (typeof ended === 'string') setProblem(ended);
        // An account that came back for what it was missing had its welcome the first time: straight on.
        else if (missing) leave(ended);
        else setDone(ended);
      });
    };
    const onward = (): void => {
      const following = steps[index + 1];
      if (following) go(following);
      else finish();
    };
    const before = steps[index - 1];
    const back = before ? () => go(before) : undefined;
    const end = { leaving, failed: problem };
    // An account back for one thing has no way to go: no line of steps for it.
    const along = missing && missing.length < 2 ? undefined : { at: (missing ? 0 : 2) + index, of: (missing ? 0 : 2) + steps.length };
    const card = who.card;
    // On the bus the seat is kept warm until they have made somebody; in their room it is them.
    const seat = { look: card.look };
    const aboard = who.characterMade ? seat : { look: FOURTH };

    if (done) {
      return {
        screen: 'in',
        title: `You're in, @${card.handle}.`,
        scene: { place: 'room', seat, pieces: PIECE_KEYS, round: true, party: true },
        body: <InStep player={who} granted={done.granted} onGo={() => leave(done)} />,
      };
    }
    if (step === 'line') {
      const minor = who.details.age === 'minor';
      return {
        screen: 'line',
        title: minor ? 'Afterclass is now 18 and over.' : 'Afterclass is 18 and over.',
        along,
        scene: { place: 'bus', seat: aboard },
        body: <LineStep minor={minor} {...end} onDone={onward} />,
      };
    }
    if (step === 'look') return { screen: 'look', title: '', back, body: null, scene: { place: 'bus', seat: aboard }, over: <LookStep player={who} onDone={onward} /> };
    if (step === 'name') {
      const typed = draft ?? (named ? card.handle : '');
      return {
        screen: 'name',
        title: 'Pick your name',
        along,
        scene: { place: 'bus', near: true, seat: typed === '' ? 'nobody' : aboard },
        tag: typed || undefined,
        back,
        body: <NameStep player={who} draft={typed} {...end} onDraft={setDraft} onDone={onward} />,
      };
    }
    if (step === 'class') {
      return {
        screen: 'class',
        title: 'Pick your class',
        along,
        scene: { place: 'bus', seat: aboard },
        tag: card.handle,
        body: <ClassStep player={who} years={offer.data?.years.length ? offer.data.years : platform.graduationYears(new Date())} line={!entered && !who.details.ageLine} onDone={onward} />,
        back,
      };
    }
    if (step === 'phone') {
      return { screen: 'phone', title: 'Verify your phone', along, scene: { place: 'bus', seat: aboard }, back, body: <PhoneStep {...end} onDone={onward} /> };
    }
    return {
      screen: 'room',
      title: 'This room is yours.',
      along,
      scene: { place: 'room', seat, pieces },
      back,
      body: (
        <RoomStep
          pieces={pieces}
          {...end}
          onPlace={(now) => {
            setPieces(now);
            if (now.length === PIECE_KEYS.length) setCheer((n) => n + 1);
          }}
          onDone={finish}
        />
      ),
    };
  }

  function view(): View {
    if (!player) return player === undefined && known ? WAIT : visitor();
    if (settled) {
      if (!problem) return WAIT;
      return {
        ...WAIT,
        title: 'Almost there.',
        body: (
          <div className="st-step">
            <Notice tone="bad">{problem}</Notice>
            <Keys>
              <a className="st-key" href={HOME}>
                Start playing
              </a>
            </Keys>
          </div>
        ),
      };
    }
    if (!ready || missing === undefined) return entered ? visitor() : WAIT;
    return account(player);
  }

  const shown = view();
  return <First view={{ ...shown, scene: { ...shown.scene, cheer } }} />;
}
