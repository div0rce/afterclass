'use client';

// apps/web — first run: the first minute of Afterclass. It opens on the tour (tour.tsx), a reel of
// cards that shows every part of the place, for a visitor and a new account alike. Then a new account
// picks a name and its class (graduation year, and whether they are 18 or older: two taps), and may
// pick a look and bring friends. Everything after the class can be skipped, and the player card they
// are building stays in view the whole way.
import './start.css';
import { useEffect, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { platform } from '@quad/core';
import { signOut } from '@/auth/auth-client';
import { api, useApi } from './api';
import { ShareLink } from './invite';
import { Texts } from './texts';
import { Avatar, ItemArt, Sprite } from './pixels';
import { usePlayer, type Player } from './player';
import { Finale, Tour, toured } from './tour';
import { Gate, Notice, Tickets, roomStyle } from './ui';

/**
 * The steps, in order. `name` and `class` are required, and so is `phone` where texts can be sent (the
 * server will not finish first run without them); every other step shows Skip. `look` and `phone`
 * are left out when there is nothing to offer (see <Flow>).
 */
const STEPS = ['name', 'class', 'look', 'phone', 'friends'] as const;
type Step = (typeof STEPS)[number];

const COPY: Readonly<Record<Step, { readonly title: string; readonly lede: string }>> = {
  name: { title: 'Pick your name', lede: 'This is how every player sees you, in every game.' },
  class: { title: 'Pick your class', lede: 'The year you graduate.' },
  look: { title: 'Pick a look', lede: 'A starter, on the house. Swap it whenever you like.' },
  phone: { title: 'Verify your phone', lede: 'Needed to finish: one account per player. It earns tickets, and no texts are sent unless you switch them on.' },
  friends: { title: 'Bring friends?', lede: 'Up to you. Nothing is locked behind it.' },
};

const SHAPE = /^[a-zA-Z0-9_-]{3,24}$/;
type Starter = platform.OnboardingResponse['starters'][number];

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

/**
 * First run is over, finished or skipped: the API marks it (and pays for it) once however often
 * this runs, and says where to go and what it paid. Answers with that, or with what went wrong.
 */
async function complete(next: string | null): Promise<platform.CompleteOnboardingResponse | string> {
  const res = await api<platform.CompleteOnboardingResponse>('POST', '/api/v1/account/onboarding/complete', next ? { next } : {});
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

/** The way on, and Skip beside it: every step after the name has both. */
function Actions({ label, busy, onSkip }: { readonly label: ReactNode; readonly busy: boolean; readonly onSkip: () => void }): ReactElement {
  return (
    <div className="st-actions">
      <button type="submit" className="ac-btn" disabled={busy}>
        {busy ? 'One moment…' : label}
      </button>
      <button type="button" className="ac-btn ac-btn--quiet" disabled={busy} onClick={onSkip}>
        Skip
      </button>
    </div>
  );
}

function NameStep({
  player,
  draft,
  onDraft,
  onDone,
}: {
  readonly player: Player;
  readonly draft: string;
  readonly onDraft: (value: string) => void;
  readonly onDone: () => void;
}): ReactElement {
  const { refresh } = usePlayer();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const wanted = draft.trim().replace(/^@/, '');
  const fits = SHAPE.test(wanted);
  const found = useAvailability(wanted, player.card.handle);

  async function save(event: React.FormEvent): Promise<void> {
    event.preventDefault();
    if (!fits) {
      setProblem('Use 3 to 24 letters, numbers, underscores or hyphens.');
      return;
    }
    if (wanted !== player.card.handle) {
      setBusy(true);
      setProblem('');
      const res = await api<platform.AccountResponse>('PATCH', '/api/v1/account', { handle: wanted });
      if (!res.ok) {
        setBusy(false);
        setProblem(res.status === 409 ? `@${wanted} is taken. Try another.` : res.message);
        return;
      }
      await refresh();
    }
    onDone();
  }

  // One line under the field, changing as they type: the rule, then whether the name is free.
  let hint: ReactNode = '3 to 24 letters, numbers, underscores or hyphens. You can change it later.';
  let tone = '';
  if (wanted && !fits) hint = wanted.length < 3 ? 'A little longer: at least 3 characters.' : 'Only letters, numbers, underscores and hyphens.';
  else if (fits && found === 'taken') [hint, tone] = [`@${wanted} is taken. Try another.`, 'bad'];
  else if (fits && (found === 'free' || wanted === player.card.handle)) [hint, tone] = [`@${wanted} is free.`, 'good'];
  else if (fits) hint = 'Checking…';

  return (
    <form className="st-step st-name" onSubmit={(e) => void save(e)} noValidate>
      <label htmlFor="st-handle">Username</label>
      <input
        id="st-handle"
        className="ac-input"
        name="handle"
        value={draft}
        onChange={(e) => {
          onDraft(e.target.value);
          setProblem('');
        }}
        autoComplete="username"
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        enterKeyHint="go"
        maxLength={24}
        placeholder="scarletknight"
        aria-describedby="st-name-hint"
        data-tone={tone || undefined}
        required
      />
      <span id="st-name-hint" className={tone ? `ac-hint st-hint st-hint--${tone}` : 'ac-hint st-hint'} aria-live="polite">
        {tone === 'good' ? <Sprite name="check" size={14} /> : null}
        {hint}
      </span>
      {problem ? <Notice tone="bad">{problem}</Notice> : null}
      {/* On a phone this sits on the field's own row (see start.css), clear of any keyboard. */}
      <button type="submit" className="ac-btn" disabled={busy}>
        {busy ? 'Saving…' : 'Continue'}
      </button>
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
function ClassStep({ player, years, onDone }: { readonly player: Player; readonly years: readonly number[]; readonly onDone: () => void }): ReactElement {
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
        <button type="button" className="st-later" onClick={() => setAll(true)}>
          Later than {shown.at(-1)}
        </button>
      )}
      <fieldset className="st-age">
        <legend>Are you 18 or older?</legend>
        {([true, false] as const).map((answer) => (
          <label key={String(answer)} className="st-age-key">
            <input type="radio" name="adult" className="ac-sr" checked={adult === answer} onChange={() => setAdult(answer)} />
            <span>{answer ? '18 or older' : 'Under 18'}</span>
          </label>
        ))}
      </fieldset>
      {problem ? <Notice tone="bad">{problem}</Notice> : null}
      <button type="submit" className="ac-btn st-class-go" disabled={busy}>
        {busy ? 'Saving…' : 'Continue'}
      </button>
    </form>
  );
}

function LookStep({
  player,
  starters,
  pick,
  onPick,
  onDone,
}: {
  readonly player: Player;
  readonly starters: readonly Starter[];
  readonly pick: Starter | null;
  readonly onPick: (starter: Starter | null) => void;
  readonly onDone: () => void;
}): ReactElement {
  const { refresh } = usePlayer();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');

  async function wear(event: React.FormEvent): Promise<void> {
    event.preventDefault();
    if (pick) {
      setBusy(true);
      setProblem('');
      const res = await api('POST', '/api/v1/account/onboarding/avatar', { itemId: pick.id });
      if (!res.ok) {
        setBusy(false);
        setProblem(res.message);
        return;
      }
      await refresh();
    }
    onDone();
  }

  return (
    <form className="st-step" onSubmit={(e) => void wear(e)}>
      <fieldset className="st-looks">
        <legend className="ac-sr">Starter avatars</legend>
        {[null, ...starters].map((starter) => (
          <label key={starter?.id ?? ''} className="st-look">
            <input type="radio" name="look" className="ac-sr" checked={(pick?.id ?? '') === (starter?.id ?? '')} onChange={() => onPick(starter)} />
            <span className="st-look-art">{starter ? <ItemArt art={starter.art} /> : <Avatar card={{ handle: player.card.handle }} size={64} />}</span>
            <span className="st-look-name">{starter ? starter.name : 'Your mark'}</span>
          </label>
        ))}
      </fieldset>
      {problem ? <Notice tone="bad">{problem}</Notice> : null}
      <Actions label={pick ? `Wear ${pick.name}` : 'Keep my mark'} busy={busy} onSkip={onDone} />
    </form>
  );
}

/**
 * The same phone form as settings. It has forms of its own, so this step is not one. There is no
 * way past it but a verified number: the server refuses to end first run without one.
 */
function PhoneStep({ onDone }: { readonly onDone: () => void }): ReactElement {
  const { player } = usePlayer();
  return (
    <div className="st-step">
      <Texts bare />
      {player?.phoneVerified ? (
        // Kept in view: the switches above it are optional reading, the way on is not.
        <div className="st-actions st-actions--stick">
          <button type="button" className="ac-btn" onClick={onDone}>
            Continue
          </button>
        </div>
      ) : null}
    </div>
  );
}

function FriendsStep({ player, busy, onDone }: { readonly player: Player; readonly busy: boolean; readonly onDone: () => void }): ReactElement {
  const { refresh } = usePlayer();
  const invites = useApi<platform.InvitesResponse>('/api/v1/invites');
  const data = invites.data;
  const [problem, setProblem] = useState('');
  const [emailMe, setEmailMe] = useState(player.consents.releaseEmail);

  // Saved the moment it is ticked, so what the box shows is what is stored. A failed save unticks it.
  async function email(wanted: boolean): Promise<void> {
    setEmailMe(wanted);
    const res = await api('PATCH', '/api/v1/account', { consents: { releaseEmail: wanted } });
    setProblem(res.ok ? '' : res.message);
    if (res.ok) await refresh();
    else setEmailMe(!wanted);
  }

  return (
    <form
      className="st-step"
      onSubmit={(e) => {
        e.preventDefault();
        onDone();
      }}
    >
      {data ? (
        <div className="ac-card">
          <p>
            You get <Tickets amount={data.lifetime.perFriend} sign /> and they get <Tickets amount={data.lifetime.welcome} sign /> when a friend joins through your link and plays.
          </p>
          <ShareLink link={data.links.game ?? data.links.platform} surface="start" message="Come play on Afterclass with me:" />
        </div>
      ) : data === null ? (
        <p className="ac-dim">Your invite link is not loading right now. It will be waiting under You, then Invite.</p>
      ) : (
        <p className="ac-loading" role="status">
          Loading…
        </p>
      )}
      <label className="ac-check">
        <input type="checkbox" checked={emailMe} onChange={(e) => void email(e.target.checked)} />
        <span>
          Tell me when a new game comes out
          <small>One notification and one email per new game.</small>
        </span>
      </label>
      {problem ? <Notice tone="bad">{problem}</Notice> : null}
      <Actions label="Done" busy={busy} onSkip={onDone} />
    </form>
  );
}

function Flow({ player, offer, phone, next }: { readonly player: Player; readonly offer: platform.OnboardingResponse | null; readonly phone: boolean; readonly next: string | null }): ReactElement {
  const named = !platform.isPlaceholderHandle(player.card.handle);
  const starters = offer?.starters ?? [];
  // No free avatars in the catalog, or no way to text a code: the step is simply not there. An
  // account that finished first run before a name was asked for has only the name left to pick.
  const steps = player.onboarded ? STEPS.filter((s) => s === 'name') : STEPS.filter((s) => (s !== 'look' || starters.length > 0) && (s !== 'phone' || phone));

  // A brand-new account carries a placeholder name; nobody should have to delete it first.
  const [draft, setDraft] = useState(named ? player.card.handle : '');
  const [pick, setPick] = useState<Starter | null>(null);
  const [at, setAt] = useState(recall);
  const [leaving, setLeaving] = useState(false);
  const [problem, setProblem] = useState('');
  // The tour comes first, once per browser. Where the browser cannot say, an account that already
  // has its name has been past it.
  const [touring, setTouring] = useState(() => !(toured() ?? named));
  // First run has just ended here: what the server answered, shown on the last screen before leaving.
  const [done, setDone] = useState<platform.CompleteOnboardingResponse | null>(null);

  // Without a name there is only the first step, whatever a stale tab remembers. With one, carry on
  // where this tab left off, or just after the name.
  // A tab left on the phone step comes back with the number verified and that step gone: go on from it.
  const resumed: Step = named ? (steps.find((s) => s === at) ?? (at === 'phone' ? 'friends' : (steps[1] ?? 'name'))) : 'name';
  // Nothing after the phone step opens until the number is verified, whatever the tab remembers.
  const verified: Step = phone && !player.phoneVerified && steps.indexOf(resumed) > steps.indexOf('phone') ? 'phone' : resumed;
  // The same for the class step: an account that has not answered it goes no further.
  const answered = player.details.graduationYear !== null && player.details.age !== null;
  const step: Step = !answered && steps.indexOf(verified) > steps.indexOf('class') ? 'class' : verified;
  const index = steps.indexOf(step);

  function onward(): void {
    // An account that only had its name to pick is on its way out already (the effect below).
    if (player.onboarded) return;
    const following = steps[index + 1];
    setProblem('');
    if (following) {
      remember(following);
      setAt(following);
      return;
    }
    setLeaving(true);
    void complete(next).then((ended) => {
      setLeaving(false);
      if (typeof ended === 'string') setProblem(ended);
      else setDone(ended);
    });
  }

  // Someone who has been through first run already has no business here: send them on. The last
  // screen, once it is showing, leaves by its own key.
  const onboarded = player.onboarded && named;
  const ending = done !== null;
  useEffect(() => {
    if (onboarded && !ending) void complete(next).then((ended) => (typeof ended === 'string' ? setProblem(ended) : leave(ended)));
  }, [onboarded, ending, next]);

  // A new step starts at its heading, for a keyboard and a screen reader alike.
  const heading = useRef<HTMLHeadingElement>(null);
  const place = touring ? 'tour' : step;
  const shown = useRef(place);
  useEffect(() => {
    if (shown.current !== place) heading.current?.focus();
    shown.current = place;
  }, [place]);

  if (done) return <Finale card={player.card} granted={done.granted} onGo={() => leave(done)} />;
  if (onboarded && !problem) return <p className="ac-loading" role="status">Taking you to the game…</p>;
  if (touring && !onboarded) return <Tour visitor={false} last={named ? 'Continue' : 'Pick your name'} onDone={() => setTouring(false)} />;

  const handle = step === 'name' ? draft.trim().replace(/^@/, '') || 'you' : player.card.handle;
  const card: platform.PlayerCard = { ...player.card, handle, ...(step === 'look' && pick ? { avatar: pick.art } : {}) };

  return (
    <div className="st-flow">
      <header className="st-head">
        <div className="st-progress">
          <ol className="st-pips" aria-hidden="true">
            {steps.map((s, i) => (
              <li key={s} className={i < index ? 'is-done' : i === index ? 'is-here' : undefined} />
            ))}
          </ol>
          <span>
            Step {index + 1} of {steps.length}
          </span>
          {/* The one way out of first run that is not its end. */}
          <button type="button" className="st-out" onClick={() => void out()}>
            Sign out
          </button>
        </div>
        <h1 ref={heading} tabIndex={-1}>
          {COPY[step].title}
        </h1>
        <p>{COPY[step].lede}</p>
      </header>

      <aside className="st-card" aria-label="Your player card">
        {/* Re-keyed so the card answers every change with a small pop. */}
        <span key={`${handle}:${pick?.id ?? ''}`} className="st-pop">
          <Avatar card={card} size={72} />
        </span>
        <span className="st-card-text">
          <strong>@{handle}</strong>
          {step === 'name' ? <span className="st-card-sub">Your mark is drawn from your name</span> : null}
          {step !== 'name' && player.details.graduationYear ? <span className="st-card-sub">Class of {player.details.graduationYear}</span> : null}
          {offer && offer.reward > 0 ? (
            <span className="st-card-prize">
              <Tickets amount={offer.reward} sign />
              <span>when you finish</span>
            </span>
          ) : null}
        </span>
      </aside>

      <div key={step} className="st-body">
        {step === 'name' ? <NameStep player={player} draft={draft} onDraft={setDraft} onDone={onward} /> : null}
        {step === 'class' ? <ClassStep player={player} years={offer?.years.length ? offer.years : platform.graduationYears(new Date())} onDone={onward} /> : null}
        {step === 'look' ? <LookStep player={player} starters={starters} pick={pick} onPick={setPick} onDone={onward} /> : null}
        {step === 'phone' ? <PhoneStep onDone={onward} /> : null}
        {step === 'friends' ? <FriendsStep player={player} busy={leaving} onDone={onward} /> : null}
        {problem ? <Notice tone="bad">{problem}</Notice> : null}
      </div>
    </div>
  );
}

/** A visitor gets the tour, ending on a seat to sign in to. Once seen, it opens on the seat. */
function Welcome({ next }: { readonly next: string | null }): ReactElement {
  const [seen] = useState(() => toured() === true);
  return <Tour visitor next={next} seen={seen} />;
}

export function Start({ next }: { readonly next: string | null }): ReactElement {
  const { player } = usePlayer();
  const offer = useApi<platform.OnboardingResponse>(player ? '/api/v1/account/onboarding' : null);
  // Asked once, here: the phone step exists only where a code can be texted and no number is on file.
  const texts = useApi<platform.NotificationPreferencesResponse>(player ? '/api/v1/notifications/preferences' : null);
  return (
    <div className="st" style={roomStyle('account')}>
      <title>Start · Afterclass</title>
      {player === null ? (
        <Welcome next={next} />
      ) : (
        <Gate loading={player === undefined || offer.data === undefined || texts.data === undefined}>
          {player ? <Flow player={player} offer={offer.data ?? null} phone={texts.data?.available === true && !texts.data.phone.verified} next={next} /> : null}
        </Gate>
      )}
    </div>
  );
}
