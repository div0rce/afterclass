'use client';

// apps/web — first run (docs/FRONTEND.md §9b): one flow, left to right, from the first open to the first
// game. You finish a picture on Quad, sign in to the seat that is kept for you, say who you are, and try the
// daily and your room with one tap each. Signing in is a step of it, so /signin and /start draw the same
// screens; /signin only opens on the email. Everything happens in one lounge (lounge.tsx) that stays on
// screen the whole way; first.tsx slides the steps under it.
import { useEffect, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { character, platform } from '@quad/core';
import { afterSignIn, signOut } from '@/auth/auth-client';
import { api, useApi } from './api';
import { Bones, First, Keys, type View } from './first';
import { feel } from './feed-juice';
import { PIECE_KEYS, PieceArt, TOPPING_NAMES, ToppingArt, pieceName, quad, type Piece, type Topping } from './lounge-art';
import { THEIRS } from './lounge';
import { Maker } from './maker';
import { Sprite } from './pixels';
import { usePlayer, type Player } from './player';
import { stepAt, stepsFor, unfinished, type Step } from './setup';
import { shareLink } from './share';
import { CodeStep, EmailStep, markPending, usePending } from './sign-in';
import { Texts } from './texts';
import { Notice, Tickets } from './ui';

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

/** On to where first run was headed. The API checked this destination; it may be a game's own site. */
function leave(done: platform.CompleteOnboardingResponse): void {
  window.location.assign(done.next);
}

/** How long everybody cheers for what you did before the next step comes by itself. */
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

/* ---- One pixel -------------------------------------------------------------------------------------------- */

const PAINTS = ['Red', 'Gold', 'Green', 'Sky', 'Violet', 'Pink'] as const;

/** The whole game in one tap: a picture everybody is making, and the pixel that is missing is yours. */
function PixelStep({ mine, onPaint, onDone }: { readonly mine: string | null; readonly onPaint: (color: string) => void; readonly onDone: () => void }): ReactElement {
  const soon = useSoon();
  return (
    <div className="st-step">
      <div className="st-paints" role="group" aria-label="Pick a color for your pixel">
        {PAINTS.map((name) => (
          <button
            key={name}
            type="button"
            className="st-paint"
            style={{ background: quad(name) }}
            aria-label={name}
            aria-pressed={mine === quad(name)}
            onClick={() => {
              feel('mark');
              onPaint(quad(name));
              soon(onDone);
            }}
          />
        ))}
      </div>
      <p className="st-fine">
        <button type="button" className="st-link" onClick={onDone}>
          I have an account
        </button>
      </p>
    </div>
  );
}

/* ---- Who you are ------------------------------------------------------------------------------------------ */

function NameStep({ player, draft, onDraft, onDone }: { readonly player: Player; readonly draft: string; readonly onDraft: (value: string) => void; readonly onDone: () => void }): ReactElement {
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
      {problem ? (
        <Notice tone="bad">{problem}</Notice>
      ) : (
        <span id="st-name-hint" className={tone ? `st-hint st-hint--${tone}` : 'st-hint'} aria-live="polite">
          {hint}
        </span>
      )}
      <Keys>
        <button type="submit" className="st-key" disabled={busy}>
          {busy ? 'Saving…' : 'Continue'}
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

/**
 * Graduation year and the age answer (docs/PROFILES.md "Details"): two taps, saved together. The
 * server will not end first run without both, so there is no Skip here.
 */
function ClassStep({ player, years, onBack, onDone }: { readonly player: Player; readonly years: readonly number[]; readonly onBack: () => void; readonly onDone: () => void }): ReactElement {
  const { refresh } = usePlayer();
  const [year, setYear] = useState<number | null>(player.details.graduationYear);
  const [adult, setAdult] = useState<boolean | null>(player.details.age === null ? null : player.details.age === 'adult');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  // Four fit a phone's width at a size worth tapping; the later classes come up on request.
  const [all, setAll] = useState(year !== null && years.indexOf(year) > 3);
  const shown = all ? years : years.slice(0, 4);

  async function save(event: React.FormEvent): Promise<void> {
    event.preventDefault();
    if (year === null || adult === null) {
      setProblem(year === null ? 'Pick the year you graduate.' : 'Say if you are 18 or older.');
      return;
    }
    setBusy(true);
    setProblem('');
    const res = await api<platform.AccountResponse>('PATCH', '/api/v1/account', { graduationYear: year, adult });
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
            <input type="radio" name="year" className="ac-sr" checked={year === y} onChange={() => setYear(y)} />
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
      <fieldset className="st-age">
        <legend className="ac-sr">Are you 18 or older?</legend>
        {([true, false] as const).map((answer) => (
          <label key={String(answer)} className="st-age-key">
            <input type="radio" name="adult" className="ac-sr" checked={adult === answer} onChange={() => setAdult(answer)} />
            <span>{answer ? '18 or older' : 'Under 18'}</span>
          </label>
        ))}
      </fieldset>
      {problem ? <Notice tone="bad">{problem}</Notice> : null}
      <Keys back={onBack}>
        <button type="submit" className="st-key" disabled={busy}>
          {busy ? 'Saving…' : 'Continue'}
        </button>
      </Keys>
    </form>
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
function PhoneStep({ onBack, onDone }: { readonly onBack: (() => void) | undefined; readonly onDone: () => void }): ReactElement {
  const { player } = usePlayer();
  return (
    <div className="st-step">
      <p className="st-hint">One account per player. No texts unless you switch them on.</p>
      <Texts bare />
      <Keys back={onBack}>
        {player?.phoneVerified ? (
          <button type="button" className="st-key" onClick={onDone}>
            Continue
          </button>
        ) : null}
      </Keys>
    </div>
  );
}

/* ---- Two games, one tap each -------------------------------------------------------------------------------- */

const TOPPINGS = Object.keys(TOPPING_NAMES) as readonly Topping[];

/** The daily's one rule, tried: everybody on the couch has given the same answer. */
function DailyStep({ yours, onAnswer, onBack, onDone }: { readonly yours: Topping | null; readonly onAnswer: (kind: Topping) => void; readonly onBack: () => void; readonly onDone: () => void }): ReactElement {
  const soon = useSoon();
  return (
    <div className="st-step">
      <div className="st-picks" role="group" aria-label="Name a pizza topping. Your friends all say pepperoni.">
        {TOPPINGS.map((kind) => (
          <button
            key={kind}
            type="button"
            className="st-pick"
            aria-label={TOPPING_NAMES[kind]}
            aria-pressed={yours === kind}
            onClick={() => {
              feel(kind === THEIRS ? 'wrong' : 'right');
              onAnswer(kind);
              if (kind !== THEIRS) soon(onDone);
            }}
          >
            <ToppingArt kind={kind} />
          </button>
        ))}
      </div>
      <p className="st-hint" role="status">
        {yours === null ? 'The Daily: five questions, every day.' : yours === THEIRS ? 'Everyone said that. Try another.' : 'Nobody else said that!'}
      </p>
      <Keys back={onBack}>
        <button type="button" className="st-key st-key--quiet" onClick={onDone}>
          {yours !== null && yours !== THEIRS ? 'Next' : 'Skip'}
        </button>
      </Keys>
    </div>
  );
}

/** Your room, tried: tap a piece and it drops in. They are the ones a new room is given. */
function RoomStep({ pieces, busy, problem, onPlace, onBack, onDone }: {
  readonly pieces: readonly Piece[];
  readonly busy: boolean;
  readonly problem: string;
  readonly onPlace: (pieces: readonly Piece[]) => void;
  readonly onBack: () => void;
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
            aria-label={pieceName(piece)}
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
      {problem ? <Notice tone="bad">{problem}</Notice> : <p className="st-hint">These are yours. So is the bed.</p>}
      <Keys back={onBack}>
        <button type="button" className={pieces.length ? 'st-key' : 'st-key st-key--quiet'} disabled={busy} onClick={onDone}>
          {busy ? 'One moment…' : pieces.length ? 'Done' : 'Skip'}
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
  /** Whether the daily is on. Nobody is taught a game they cannot open. */
  readonly daily?: boolean;
}

const WAIT: View = { screen: 'wait', title: '', body: <Bones />, lounge: { channel: { on: 'boards' }, seat: 'open' } };

export function Start({ next, door = false, placeholder = 'you@school.edu', known = false, daily = true }: StartProps): ReactElement {
  const { player, refresh } = usePlayer();
  const offer = useApi<platform.OnboardingResponse>(player ? '/api/v1/account/onboarding' : null);
  // Asked once, here: the phone step exists only where a code can be texted and no number is on file.
  const texts = useApi<platform.NotificationPreferencesResponse>(player ? '/api/v1/notifications/preferences' : null);
  const phone = texts.data?.available === true && !texts.data.phone.verified;

  // Before there is an account.
  const pending = usePending();
  const [mine, setMine] = useState<string | null>(null);
  const boards = { on: 'boards', mine } as const;
  const [asked, setAsked] = useState(door);
  const [email, setEmail] = useState('');
  const [sentTo, setSentTo] = useState('');
  const waiting = sentTo !== '' || pending;
  // The code was right: the code step stays up, busy, until everything the next one needs is here.
  const [entered, setEntered] = useState(false);

  // With an account.
  const [draft, setDraft] = useState<string | null>(null);
  const [at, setAt] = useState<string | null>(null);
  // The steps an account that comes back already through first run is asked, or null for a new one. Decided
  // once, so a step does not vanish under the player the moment it is answered.
  const [back, setBack] = useState<readonly Step[] | null | undefined>(undefined);
  const [topping, setTopping] = useState<Topping | null>(null);
  const [pieces, setPieces] = useState<readonly Piece[]>([]);
  const [cheer, setCheer] = useState(0);
  const [leaving, setLeaving] = useState(false);
  const [problem, setProblem] = useState('');
  // First run has just ended here: what the server answered, shown on the last screen before leaving.
  const [done, setDone] = useState<platform.CompleteOnboardingResponse | null>(null);
  const ending = useRef(false);

  const ready = player ? offer.data !== undefined && texts.data !== undefined : false;
  const named = player ? !platform.isPlaceholderHandle(player.card.handle) : false;
  if (player && ready && back === undefined) setBack(player.onboarded ? stepsFor({ onboarded: true, named }, { phone, daily }) : null);
  const steps = back ?? stepsFor({ onboarded: false, named }, { phone, daily });

  // Someone who has been through first run and is missing nothing has no business here: send them on. The
  // last screen, once it is showing, leaves by its own key.
  const settled = player !== null && player !== undefined && !done && !entered && !unfinished({ onboarded: player.onboarded, handle: player.card.handle }) && (door || back?.length === 0);
  useEffect(() => {
    if (!settled) return;
    markPending(false); // signed in some other way (the link): the code this tab waited for is spent
    if (door) window.location.replace(afterSignIn({ onboarded: true, next }, '/'));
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
      window.location.replace(afterSignIn(answer, next ?? HOME));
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
        lounge: { channel: boards, seat: 'nobody' },
        body: (
          <CodeStep
            sentTo={sentTo}
            next={next}
            onBack={() => {
              setSentTo('');
              setAsked(true);
              markPending(false);
            }}
            onIn={(answer) => void signedIn(answer)}
          />
        ),
      };
    }
    if (asked) {
      return {
        screen: 'email',
        title: 'Your seat is open.',
        along: along(1),
        lounge: { channel: boards, seat: 'open' },
        body: (
          <EmailStep
            email={email}
            placeholder={placeholder}
            next={next}
            back={door ? '/' : () => setAsked(false)}
            onEmail={setEmail}
            onSent={() => {
              setSentTo(email.trim());
              markPending(true);
            }}
          />
        ),
      };
    }
    return {
      screen: 'pixel',
      title: 'One pixel is yours.',
      along: along(0),
      lounge: { channel: { on: 'pixel', mine }, seat: 'open' },
      body: (
        <PixelStep
          mine={mine}
          onPaint={(color) => {
            setMine(color);
            setCheer((n) => n + 1);
          }}
          onDone={() => setAsked(true)}
        />
      ),
    };
  }

  function account(who: Player): View {
    // Which step is showing (setup.ts): never past a name, a phone or a class that is still owed.
    const step = stepAt(steps, at ?? recall(), { named, phoneVerified: who.phoneVerified, answered: who.details.graduationYear !== null && who.details.age !== null });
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
        else if (back) leave(ended);
        else setDone(ended);
      });
    };
    const onward = (): void => {
      const following = steps[index + 1];
      if (following) go(following);
      else finish();
    };
    const before = steps[index - 1];
    const onBack = before ? () => go(before) : undefined;
    // An account back for one thing has no way to go: no line of steps for it.
    const along = back && back.length < 2 ? undefined : { at: (back ? 0 : 2) + index, of: (back ? 0 : 2) + steps.length };
    const card = who.card;
    const seat = { look: card.look };

    if (done) {
      return {
        screen: 'in',
        title: `You're in, @${card.handle}.`,
        lounge: { channel: boards, seat, party: true },
        body: <InStep player={who} granted={done.granted} onGo={() => leave(done)} />,
      };
    }
    if (step === 'look') return { screen: 'look', title: '', body: null, lounge: { channel: boards, seat }, over: <LookStep player={who} onDone={onward} /> };
    if (step === 'name') {
      const typed = draft ?? (named ? card.handle : '');
      return {
        screen: 'name',
        title: 'Pick your name',
        along,
        // Their own character when they have made one; until then a name has a face of its own.
        lounge: { channel: boards, near: true, seat: typed === '' ? 'nobody' : { look: who.characterMade ? card.look : character.called(typed) } },
        tag: typed || undefined,
        body: <NameStep player={who} draft={typed} onDraft={setDraft} onDone={onward} />,
      };
    }
    if (step === 'class') {
      return {
        screen: 'class',
        title: 'Pick your class',
        along,
        lounge: { channel: boards, seat },
        tag: card.handle,
        body: <ClassStep player={who} years={offer.data?.years.length ? offer.data.years : platform.graduationYears(new Date())} onBack={onBack ?? (() => go('name'))} onDone={onward} />,
      };
    }
    if (step === 'phone') {
      return { screen: 'phone', title: 'Verify your phone', along, lounge: { channel: boards, seat }, body: <PhoneStep onBack={onBack} onDone={onward} /> };
    }
    if (step === 'daily') {
      return {
        screen: 'daily',
        title: 'Say what nobody else says.',
        along,
        lounge: { channel: { on: 'daily', yours: topping }, seat },
        body: (
          <DailyStep
            yours={topping}
            onAnswer={(kind) => {
              setTopping(kind);
              if (kind !== THEIRS) setCheer((n) => n + 1);
            }}
            onBack={onBack ?? (() => go('name'))}
            onDone={onward}
          />
        ),
      };
    }
    return {
      screen: 'room',
      title: 'This room is yours.',
      along,
      lounge: { channel: { on: 'room', look: card.look, pieces }, seat },
      body: (
        <RoomStep
          pieces={pieces}
          busy={leaving}
          problem={problem}
          onPlace={(now) => {
            setPieces(now);
            if (now.length === PIECE_KEYS.length) setCheer((n) => n + 1);
          }}
          onBack={onBack ?? (() => go('name'))}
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
    if (!ready || back === undefined) return entered ? visitor() : WAIT;
    return account(player);
  }

  const shown = view();
  return <First view={{ ...shown, lounge: { ...shown.lounge, cheer } }} />;
}
