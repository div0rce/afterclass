'use client';

// apps/web — Valentine's room once it is switched on (docs/VALENTINE.md §4). One stage, phone first: where
// the two of you are today, how close you are, and a day to play. The story itself is valentine-story.tsx.
// Joining is its own step with its own words: who you are, who you are into, what you want, and the one
// contact your match is handed. On the fourteenth the real one is in the seat beside you, or the stage says
// plainly that there is none.
//
// The page decides nothing. Who may play, which days are open, whether an answer counted, who is
// in the pool and what a match may see all come from the server (GET /api/v1/valentine); the page
// only shows the last thing the server said and asks again when it could have changed.
import { useEffect, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { valentine } from '@quad/core';
import { api } from './api';
import { ReplayKey, useFirstPlay } from './first-play-ui';
import { usePlayer } from './player';
import { setupAddress } from './setup';
import { useConfirm, useReport } from './social';
import { SignInLink } from './ui';
import { ValentineHeart, type OtherHalf } from './valentine-art';
import { LESSON } from './valentine-lesson';
import { Day, Hearts, PracticeStop, Short, Text, Who, Window, sceneName, withOf, yourLook } from './valentine-story';
import { lookOf, reunionOf, sceneOf, waitingOf } from './valentine-story-art';

type View = valentine.ValentineView;
type Contact = valentine.Contact;

const DAY = new Intl.DateTimeFormat('en-US', { month: 'long', day: 'numeric', timeZone: 'UTC' });

/** "January 31", from a campus day. */
export const dayLabel = (day: string): string => DAY.format(new Date(`${day}T12:00:00Z`));

/** "February 14", the day a moment falls on by the reader's own clock (or the zone a test names). */
export function dateLabel(at: string, timeZone?: string): string {
  return new Intl.DateTimeFormat('en-US', { month: 'long', day: 'numeric', ...(timeZone ? { timeZone } : {}) }).format(new Date(at));
}

/** "February 14 at 10:00 AM", on the reader's own clock (or the zone a test names). */
export function momentLabel(at: string, timeZone?: string): string {
  const time = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', ...(timeZone ? { timeZone } : {}) }).format(new Date(at));
  return `${dateLabel(at, timeZone)} at ${time}`;
}

/** A contact as a match is handed it: where it is, what to call it, and a link that opens it. */
export function reach(contact: Contact): { readonly where: string; readonly label: string; readonly href: string } {
  if (contact.kind === 'instagram') return { where: 'Instagram', label: `@${contact.value}`, href: `https://www.instagram.com/${encodeURIComponent(contact.value)}/` };
  if (contact.kind === 'snapchat') return { where: 'Snapchat', label: contact.value, href: `https://www.snapchat.com/add/${encodeURIComponent(contact.value)}` };
  const us = /^\+1(\d{3})(\d{3})(\d{4})$/.exec(contact.value);
  return { where: 'Text', label: us ? `(${us[1]}) ${us[2]}-${us[3]}` : contact.value, href: `sms:${contact.value}` };
}

/** Why there is no match, in the engine's three cases. Each is said as it is. */
export const NO_MATCH: Readonly<Record<valentine.Unmatched, string>> = {
  nobody: 'Nobody in the pool fit who you are into, both ways.',
  low: 'Some players fit. None played enough like you to call it a match.',
  taken: 'Your closest fits were closer to someone else.',
};

/** How soon a pairing that is due is asked for again: the pass that makes it runs once a minute. */
const RETRY_MS = 20_000;
/** A browser timer holds about 24 days; a wait longer than that is left to the next visit. */
const TIMER_MAX_MS = 2_000_000_000;

/**
 * When an open page should ask the server again, in milliseconds from `now`; null for never. At campus
 * midnight while the days bring games, at the moment matches come out, and then every few seconds
 * until the player's campus has been paired.
 */
export function refreshIn(view: Pick<View, 'phase' | 'season' | 'standing' | 'match' | 'turnsAt'> | null, now: number): number | null {
  if (!view) return null;
  const next = view.phase === 'matching' ? view.season.revealAt : view.turnsAt;
  if (next !== undefined) {
    const until = Date.parse(next) - now;
    if (Number.isNaN(until) || until > TIMER_MAX_MS) return null;
    return until > 0 ? until + 1000 : RETRY_MS;
  }
  return view.phase === 'revealed' && view.standing === 'player' && view.match === undefined ? RETRY_MS : null;
}

const GENDER_LABEL: Readonly<Record<valentine.Gender, readonly [one: string, many: string]>> = {
  man: ['Man', 'Men'],
  woman: ['Woman', 'Women'],
  nonbinary: ['Nonbinary', 'Nonbinary people'],
};
const GOAL_LABEL: Readonly<Record<valentine.Goal, string>> = { casual: 'Casual', serious: 'Serious', open: 'Open to either' };
const CONTACT_LABEL: Readonly<Record<valentine.ContactKind, readonly [label: string, mine: string, hint: string]>> = {
  instagram: ['Instagram', 'My Instagram', '@handle'],
  snapchat: ['Snapchat', 'My Snapchat', 'username'],
  phone: ['Number', 'My number', '(732) 555-0100'],
};

/** Said on the screen that joins, above its key. Each half is something the server does (docs/VALENTINE.md §5). */
export const PRIVACY = `How you played picks your match. The two of you see up to ${['no', 'one', 'two', 'three', 'four'][valentine.BOTH_MAX] ?? valentine.BOTH_MAX} things you both did. Who you are into is never shown.`;

/** What joining asks, one thing to a screen. Nothing is sent until the last one. */
export interface JoinDraft {
  readonly gender: valentine.Gender | null;
  readonly into: readonly valentine.Gender[];
  readonly goal: valentine.Goal | null;
  readonly kind: valentine.ContactKind;
  readonly value: string;
}

/** Who I am, who I am into, what I want, where my match reaches me, and the handle or number itself. */
export const JOIN_STEPS = 5;

/** A draft to start from: empty for a new player, what they said last time for one changing it. */
export const draftOf = (entry: valentine.Entry | null): JoinDraft => ({
  gender: entry?.gender ?? null,
  into: entry ? [...entry.into] : [],
  goal: entry?.goal ?? null,
  kind: entry?.contact.kind ?? 'instagram',
  value: entry?.contact.value ?? '',
});

/** Whether a step has what it asks for, so the key under it can be pressed. */
export function stepDone(step: number, draft: JoinDraft): boolean {
  if (step === 0) return draft.gender !== null;
  if (step === 1) return draft.into.length > 0;
  if (step === 2) return draft.goal !== null;
  if (step === 3) return true;
  return draft.value.trim().length > 0;
}

/** A draft as the server is sent it. `shown` says the player was told, on the screen that asked, where the contact goes. */
export const entryOf = (draft: JoinDraft): Record<string, unknown> => ({ gender: draft.gender, into: draft.into, goal: draft.goal, contact: { kind: draft.kind, value: draft.value }, shown: true });

/** Where in the room the player is: the front of it, the minute at the stop, a day, the short version, or joining. */
export type Screen = { readonly at: 'home' } | { readonly at: 'practice' } | { readonly at: 'day'; readonly day: number } | { readonly at: 'short' } | { readonly at: 'join' };

/** The key moment just answered, kept on the stage with the campus's split until the player moves on. */
export interface Held {
  readonly card: string;
  readonly split: readonly number[] | null;
}

/** Everything a press in the room can ask for. The room draws; these talk to the server. */
export interface Handlers {
  /** Move to a screen of the room. */
  readonly go: (screen: Screen) => void;
  /** The minute at the stop is played, or skipped: on to the first day. */
  readonly practised: () => void;
  /** Who the story is with. */
  readonly who: (who: number) => void;
  /** Answer one key moment of the short version. */
  readonly pick: (card: string, option: number) => void;
  /** Send a day's first time through. */
  readonly scene: (day: number, picks: readonly number[]) => void;
  /** Leave the answered moment: on to the next one, or home after the last. */
  readonly next: (last: boolean) => void;
  readonly join: (entry: Record<string, unknown>) => void;
  readonly leave: () => void;
  readonly block: (handle: string) => void;
  readonly reload: () => void;
}

const IDLE: Handlers = { go: () => undefined, practised: () => undefined, who: () => undefined, pick: () => undefined, scene: () => undefined, next: () => undefined, join: () => undefined, leave: () => undefined, block: () => undefined, reload: () => undefined };

/** The stage a state with no picture of its own stands on: the name, the heart, and the ink counter with the one line. */
function Stage({ done, begun, other, line, small, children, busy = false }: { readonly done?: readonly number[]; readonly begun?: readonly number[]; readonly other?: OtherHalf; readonly line: ReactNode; readonly small?: ReactNode; readonly children?: ReactNode; readonly busy?: boolean }): ReactElement {
  return (
    <section className="vl-stage" aria-busy={busy}>
      <h1 className="vl-name">Valentine</h1>
      <div className="vl-art">
        <ValentineHeart {...(done ? { done } : {})} {...(begun ? { begun } : {})} {...(other ? { other } : {})} />
      </div>
      <div className="vl-front">
        <p className="vl-line" role="status">
          {line}
        </p>
        {small ? <p className="vl-small">{small}</p> : null}
        {children}
      </div>
    </section>
  );
}

interface Option {
  readonly id: string;
  readonly label: string;
  readonly on: boolean;
  readonly pick: () => void;
}

/**
 * One screen of joining, a card to a question: asked directly, never read from how someone
 * played. The last screen takes the contact, and the counter under it says where that goes.
 */
export function JoinStep({ step, draft, editing = false, busy = false, note = '', onDraft = () => undefined, onNext = () => undefined, onBack = () => undefined }: { readonly step: number; readonly draft: JoinDraft; readonly editing?: boolean; readonly busy?: boolean; readonly note?: string; readonly onDraft?: (draft: JoinDraft) => void; readonly onNext?: () => void; readonly onBack?: () => void }): ReactElement {
  const last = step >= JOIN_STEPS - 1;
  const [prompt, options]: readonly [string, readonly Option[]] =
    step === 0
      ? ['I am', valentine.GENDERS.map((g) => ({ id: g, label: GENDER_LABEL[g][0], on: draft.gender === g, pick: () => onDraft({ ...draft, gender: g }) }))]
      : step === 1
        ? ['I am into', valentine.GENDERS.map((g) => ({ id: g, label: GENDER_LABEL[g][1], on: draft.into.includes(g), pick: () => onDraft({ ...draft, into: draft.into.includes(g) ? draft.into.filter((v) => v !== g) : [...draft.into, g] }) }))]
        : step === 2
          ? ['Looking for', valentine.GOALS.map((g) => ({ id: g, label: GOAL_LABEL[g], on: draft.goal === g, pick: () => onDraft({ ...draft, goal: g }) }))]
          : step === 3
            ? // A handle is not a number: what was typed for one place is not carried to another.
              ['My match gets my', valentine.CONTACT_KINDS.map((k) => ({ id: k, label: CONTACT_LABEL[k][0], on: draft.kind === k, pick: () => onDraft(draft.kind === k ? draft : { ...draft, kind: k, value: '' }) }))]
            : [CONTACT_LABEL[draft.kind][1], []];
  const key = (
    <button type={last ? 'submit' : 'button'} {...(last ? { form: 'vl-join' } : { onClick: onNext })} className="vl-key" disabled={busy || !stepDone(step, draft)}>
      {last ? (editing ? 'Save' : 'Join') : 'Next'}
    </button>
  );
  return (
    <section className="vl-stage vl-stage--play">
      <h1 className="vl-name">Valentine</h1>
      <p className="vl-bar">
        <span>Get matched</span>
        <span className="vl-count">
          {Math.min(step, JOIN_STEPS - 1) + 1}/{JOIN_STEPS}
        </span>
      </p>
      {last ? (
        <form
          id="vl-join"
          className="vl-card"
          data-kind="contact"
          onSubmit={(event) => {
            event.preventDefault();
            if (!busy && stepDone(step, draft)) onNext();
          }}
        >
          <label className="vl-prompt" htmlFor="vl-contact">
            {prompt}
          </label>
          <input
            id="vl-contact"
            className="vl-input"
            placeholder={CONTACT_LABEL[draft.kind][2]}
            value={draft.value}
            maxLength={40}
            autoCapitalize="none"
            autoCorrect="off"
            autoComplete="off"
            spellCheck={false}
            inputMode={draft.kind === 'phone' ? 'tel' : 'text'}
            enterKeyHint="done"
            onChange={(e) => onDraft({ ...draft, value: e.target.value })}
          />
        </form>
      ) : (
        <div className="vl-card" data-kind="join">
          <p className="vl-prompt">{prompt}</p>
          <div className="vl-opts" role="group" aria-label={prompt}>
            {options.map((option) => (
              <button key={option.id} type="button" className="vl-opt" aria-pressed={option.on} onClick={option.pick}>
                <span className="vl-opt-text">{option.label}</span>
              </button>
            ))}
          </div>
        </div>
      )}
      <div className="vl-front">
        {last ? <p className="vl-line">Only your match sees it.</p> : null}
        {last ? <p className="vl-small">{PRIVACY}</p> : step === 1 ? <p className="vl-small">Pick all that fit.</p> : null}
        {note ? (
          <p className="vl-note" role="alert">
            {note}
          </p>
        ) : null}
        <div className="vl-keys">
          {key}
          <button type="button" className="vl-key vl-key--quiet" onClick={onBack}>
            Back
          </button>
        </div>
      </div>
    </section>
  );
}

/** Joining, a screen at a time. Back from the first screen leaves without sending anything. */
function JoinFlow({ entry, busy, note, onJoin, onLeave }: { readonly entry: valentine.Entry | null; readonly busy: boolean; readonly note: string; readonly onJoin: (entry: Record<string, unknown>) => void; readonly onLeave: () => void }): ReactElement {
  const [step, setStep] = useState(0);
  const [draft, setDraft] = useState<JoinDraft>(() => draftOf(entry));
  return (
    <JoinStep
      step={step}
      draft={draft}
      editing={entry !== null}
      busy={busy}
      // A refusal is about what was sent, so it stands on the screen that sends.
      note={step === JOIN_STEPS - 1 ? note : ''}
      onDraft={setDraft}
      onNext={() => (step < JOIN_STEPS - 1 ? setStep(step + 1) : onJoin(entryOf(draft)))}
      onBack={() => (step > 0 ? setStep(step - 1) : onLeave())}
    />
  );
}

export interface RoomProps {
  readonly tagline: string;
  readonly state: 'loading' | 'ready' | 'closed' | 'error';
  /** What the server last said. Null while loading, closed or failed. */
  readonly view: View | null;
  readonly error?: string;
  readonly screen?: Screen;
  readonly held?: Held | null;
  /** How the campus answered the key moment of the day just played. */
  readonly split?: readonly number[] | null;
  /** The minute at the stop has not been played on this browser yet. */
  readonly lesson?: boolean;
  readonly busy?: boolean;
  /** Something the server refused, said in its own words. */
  readonly note?: string;
  /** The reader's own character: the one on the bus. */
  readonly look?: string | undefined;
  readonly on?: Handlers;
}

/** The room as drawn from what the server said and where the player is in it. It holds no state of the game. */
export function ValentineScreen({ tagline, state, view, error = '', screen = { at: 'home' }, held = null, split = null, lesson = false, busy = false, note = '', look, on = IDLE }: RoomProps): ReactElement {
  const confirm = useConfirm();
  const reporting = useReport();
  const home = (): void => on.go({ at: 'home' });

  if (state === 'loading' || (state === 'ready' && !view)) return <Stage line="Loading…" busy />;
  if (state === 'closed') return <Stage line="Closed for now." small={tagline} />;
  if (state === 'error' || !view) {
    return (
      <Stage line={error || 'Something went wrong. Try again.'}>
        <div className="vl-keys">
          <button type="button" className="vl-key" onClick={on.reload}>
            Try again
          </button>
        </div>
      </Stage>
    );
  }

  const { season, phase } = view;
  if (phase === 'soon') return <Stage line={`Opens ${dayLabel(season.firstDay)}.`} small={tagline} />;

  if (view.standing === 'visitor') {
    return (
      <Stage line="Sign in to play." small={tagline}>
        <div className="vl-keys">
          <SignInLink className="vl-key" />
        </div>
      </Stage>
    );
  }
  if (view.standing === 'age') {
    return (
      <Stage line="Valentine is 18 and over." small="Say so once, then you’re in.">
        <div className="vl-keys">
          <a className="vl-key" href={setupAddress('/valentine')}>
            Go on
          </a>
        </div>
      </Stage>
    );
  }
  if (view.standing === 'minor') return <Stage line="Valentine is 18 and over." small="The rest of the arcade is yours." />;

  const answers = view.answers ?? {};
  const entry = view.entry ?? null;
  const done = valentine.roundsDone(answers);
  const begun = valentine.roundsBegun(answers);
  const missing = valentine.missingAnchors(answers);
  /** Whether the server holds anything of theirs: a player who only played may take it back too. */
  const given = valentine.givenOf(answers, entry) > 0;

  const leave = (): void =>
    confirm.ask({
      title: 'Leave Valentine?',
      body: entry ? 'Your story and the contact you gave are deleted. A match stops seeing you.' : 'Your story is deleted.',
      action: 'Leave',
      tone: 'bad',
      run: on.leave,
    });
  const leaveKey = (
    <button type="button" className="vl-key vl-key--quiet vl-key--small" disabled={busy} onClick={leave}>
      Leave
    </button>
  );

  if (phase === 'open' && screen.at === 'join') {
    return (
      <>
        <JoinFlow entry={entry} busy={busy} note={note} onJoin={on.join} onLeave={home} />
        {confirm.dialog}
      </>
    );
  }

  const you = yourLook(look);
  const seat = view.seat ?? 'on';
  const route = view.route ?? null;
  const picked = valentine.castOf(answers) !== null;
  const today = view.round;

  if (phase === 'open') {
    const up = valentine.nextScene(answers, today);
    const day = screen.at === 'day' && valentine.mayPlay(screen.day, today) ? screen.day : null;
    if (screen.at === 'practice') return <PracticeStop you={you} route={route} onDone={on.practised} onSkip={on.practised} />;
    const card = screen.at === 'short' ? (held?.card ?? missing[0]?.id ?? null) : null;
    if ((day !== null || card !== null) && !picked) return <Who into={entry?.into ?? null} busy={busy} note={note} onWho={on.who} onLeave={home} />;
    if (day !== null) {
      return <Day key={day} day={day} seat={seat} route={route} you={you} answers={answers} more={up !== null && up !== day} split={split} busy={busy} note={note} onScene={on.scene} onMore={() => on.go({ at: 'day', day: up ?? day })} onLeave={home} />;
    }
    if (card !== null) {
      return <Short card={card} seat={seat} route={route} you={you} answers={answers} split={held?.split ?? null} answered={held !== null} busy={busy} note={note} onPick={(option) => on.pick(card, option)} onNext={() => on.next(missing.length === 0)} onLeave={home} />;
    }

    const who = withOf(answers);
    const showing = valentine.STORY[(up ?? today) - 1]!;
    const last = valentine.STORY[Math.max(0, ...done) - 1];
    const line = up ? `Day ${up}. ${sceneName(showing, route)}.` : 'Done for today.';
    const rest = up ? '' : today < valentine.GAME_DAYS ? `Day ${today + 1} opens at midnight.` : 'That was the last day.';
    const play = up ? (
      <button type="button" className="vl-key" onClick={() => on.go(lesson ? { at: 'practice' } : { at: 'day', day: up })}>
        Play
      </button>
    ) : null;
    const second = play ? 'vl-key vl-key--quiet vl-key--small' : 'vl-key';
    return (
      <>
        <section className="vl-stage vr vr--home">
          <h1 className="vl-name">Valentine</h1>
          <ReplayKey title="How to play" onReplay={() => on.go({ at: 'practice' })} />
          <Window shot={picked ? sceneOf({ day: showing.day, seat, rider: lookOf(who), you, route, picks: [], after: false }) : waitingOf({ you, route })} />
          <div className="vl-front vr-front">
            <p className="vl-line" role="status">
              {line}
            </p>
            {note || rest ? <p className="vl-small">{note || rest}</p> : null}
            {picked ? <Hearts of={valentine.heartsOf(answers)} /> : null}
            <div className="vl-keys">
              {play}
              {!entry ? (
                <button type="button" className={second} onClick={() => on.go({ at: 'join' })}>
                  Get matched
                </button>
              ) : missing.length > 0 ? (
                <button type="button" className={second} onClick={() => on.go({ at: 'short' })}>
                  Short version
                </button>
              ) : null}
            </div>
            <p className="vl-small">
              {!entry ? 'Playing does not sign you up. If you join, how you played picks your match.' : missing.length > 0 ? `${missing.length} ${missing.length === 1 ? 'day' : 'days'} left to be in the pool. The short version is one moment of each.` : `You are in. Matches come out ${dateLabel(season.revealAt)}.`}
            </p>
            {last && picked ? <Text from={who.name}>{last.text[who.voice]}</Text> : null}
            {done.length > 0 ? (
              <ul className="vr-days" aria-label="Play a day again">
                {valentine.STORY.map((s) => (
                  <li key={s.day}>
                    <button type="button" className="vr-day" aria-label={`Day ${s.day}. ${sceneName(s, route)}`} disabled={s.day > today} {...(done.includes(s.day) ? { 'data-done': '' } : {})} onClick={() => on.go({ at: 'day', day: s.day })}>
                      {s.day}
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
            {given ? (
              <div className="vl-keys">
                {entry ? (
                  <button type="button" className="vl-key vl-key--quiet vl-key--small" onClick={() => on.go({ at: 'join' })}>
                    Change
                  </button>
                ) : null}
                {leaveKey}
              </div>
            ) : null}
          </div>
        </section>
        {confirm.dialog}
      </>
    );
  }

  if (phase === 'matching') {
    const inPool = entry !== null && missing.length === 0;
    const when = momentLabel(season.revealAt);
    return (
      <>
        <Stage done={done} begun={begun} line={inPool ? `Matches come out ${when}.` : 'The last bus is gone.'} small={note || (inPool ? 'You are in.' : entry ? 'You joined without playing every day, so you are not in the pool.' : `Matches come out ${when} for players who joined.`)}>
          {given ? <div className="vl-keys">{leaveKey}</div> : null}
        </Stage>
        {confirm.dialog}
      </>
    );
  }

  const match = view.match;
  if (!match) return <Stage done={done} begun={begun} line="Matching…" small="Give it a minute." busy />;

  if (match.state === 'matched') {
    const theirs = reach(match.contact);
    const block = (): void =>
      confirm.ask({
        title: `Block @${match.handle}?`,
        body: 'They stop seeing your contact, and you stop seeing theirs.',
        action: 'Block',
        tone: 'bad',
        run: () => on.block(match.handle),
      });
    return (
      <>
        <section className="vl-stage vl-stage--play vr">
          <h1 className="vl-name">Valentine</h1>
          <p className="vl-bar">
            <span>You look up. So do they.</span>
          </p>
          <Window shot={reunionOf({ you, them: match.look, route })} />
          <div className="vl-front vr-front">
            <p className="vl-line" role="status">{`@${match.handle}`}</p>
            <p className="vl-small">{note || `You played ${match.agreed} of ${match.shared} moments the same way.`}</p>
            <div className="vl-keys">
              <a className="vl-key" href={theirs.href} {...(match.contact.kind === 'phone' ? {} : { target: '_blank', rel: 'noopener noreferrer nofollow' })}>
                {theirs.where}: {theirs.label}
              </a>
            </div>
            {match.both.length > 0 ? (
              <ul className="vl-both" aria-label="You both did">
                {match.both.map((b) => (
                  <li key={`${b.prompt}|${b.answer}`}>
                    {b.prompt ? <span className="vl-small">{b.prompt}</span> : null}
                    <span>{b.answer}</span>
                  </li>
                ))}
              </ul>
            ) : null}
            <p className="vl-small">{match.both.length > 0 ? 'They see your handle and character, the contact you chose and these same moments.' : 'They see your handle and character, and the contact you chose.'}</p>
            <div className="vl-keys">
              <button type="button" className="vl-key vl-key--quiet vl-key--small" onClick={() => reporting.report('player', match.handle, `@${match.handle}`)}>
                Report
              </button>
              <button type="button" className="vl-key vl-key--quiet vl-key--small" onClick={block}>
                Block
              </button>
              {leaveKey}
            </div>
          </div>
        </section>
        {confirm.dialog}
        {reporting.dialog}
      </>
    );
  }

  const [line, small] =
    match.state === 'gone'
      ? ['Your match is no longer here.', 'Nothing of yours is shown to them.']
      : match.state === 'none'
        ? ['No match this year.', NO_MATCH[match.reason]]
        : ['You were not in the pool.', entry ? 'You joined without playing every day.' : given ? 'You played without joining.' : 'You did not join.'];
  return (
    <>
      <Stage done={done} begun={begun} other="none" line={line} small={note || small}>
        {given ? <div className="vl-keys">{leaveKey}</div> : null}
      </Stage>
      {confirm.dialog}
    </>
  );
}

/**
 * The room for whoever is signed in. A tab can change hands (someone else signs in from another one),
 * so the room is keyed by its reader: a half-filled form, a card on the stage and a reply still on its
 * way all go with the player they belonged to.
 */
export function ValentinePlay({ tagline }: { readonly tagline: string }): ReactElement {
  const { player } = usePlayer();
  return <Room key={player ? `${player.card.handle}|${player.joinedAt}` : ''} tagline={tagline} />;
}

/** One reader's room with its data: asks the server who is looking, and sends each press back to it. */
function Room({ tagline }: { readonly tagline: string }): ReactElement {
  const { player } = usePlayer();
  const [view, setView] = useState<View | null>(null);
  const [state, setState] = useState<RoomProps['state']>('loading');
  const [error, setError] = useState('');
  const [turn, setTurn] = useState(0);
  const [asOf, setAsOf] = useState(0);
  const [screen, setScreen] = useState<Screen>({ at: 'home' });
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const [held, setHeld] = useState<Held | null>(null);
  const [split, setSplit] = useState<readonly number[] | null>(null);
  const first = useFirstPlay(LESSON, true);
  /** Whether the server has answered yet, so a later reload that fails leaves the room up. */
  const shown = useRef(false);
  /** Counts every write twice, as it goes out and as its answer comes back, so a read can tell that one crossed it. */
  const writes = useRef(0);

  useEffect(() => {
    if (player === undefined) return undefined;
    let active = true;
    const before = writes.current;
    void api<View>('GET', '/api/v1/valentine').then((res) => {
      if (!active) return;
      // Read before the player's last press was stored: showing it would take that press back. Read again.
      if (writes.current !== before) {
        setTurn((t) => t + 1);
        return;
      }
      // A background reload that fails keeps what is on screen; the next one tries again.
      if (!res.ok && res.status !== 404 && shown.current) {
        setAsOf(Date.now());
        return;
      }
      shown.current = res.ok;
      setView(res.ok ? res.data : null);
      setState(res.ok ? 'ready' : res.status === 404 ? 'closed' : 'error');
      setError(res.ok || res.status === 404 ? '' : res.message);
      setAsOf(Date.now());
    });
    return () => {
      active = false;
    };
  }, [player, turn]);

  // A page left open moves on when the day turns, when matches come out, and once the campus has been paired.
  useEffect(() => {
    const wait = refreshIn(view, Date.now());
    if (wait === null) return undefined;
    const timer = setTimeout(() => setTurn((t) => t + 1), wait);
    return () => clearTimeout(timer);
  }, [view, asOf]);

  const reload = (): void => setTurn((t) => t + 1);
  /** What this page knows the player has given. The server holding less means they left since, and saves nothing more from here. */
  const had = valentine.givenOf(view?.answers ?? {}, view?.entry ?? null);
  const go = (next: Screen): void => {
    setHeld(null);
    setSplit(null);
    setNote('');
    setScreen(next);
  };

  /** Send one press to the server. False when it was refused: the refusal is on the stage in the server's words. */
  async function send<T>(method: 'POST' | 'PUT' | 'PATCH', path: string, body?: unknown): Promise<T | true | false> {
    setBusy(true);
    setNote('');
    writes.current += 1;
    const res = await api<T>(method, path, body);
    writes.current += 1;
    setBusy(false);
    if (!res.ok) {
      setNote(res.message);
      return false;
    }
    return res.data ?? true;
  }

  const on: Handlers = {
    go,
    reload,
    next: (last) => (last ? go({ at: 'home' }) : setHeld(null)),
    practised: () => {
      first.seen();
      const up = valentine.nextScene(view?.answers ?? {}, view?.round ?? 0);
      go(up ? { at: 'day', day: up } : { at: 'home' });
    },
    who: (who) =>
      void send<valentine.WhoResponse>('POST', '/api/v1/valentine/who', { who, had }).then((res) => {
        if (typeof res === 'boolean') return res ? undefined : reload();
        setView((known) => (known ? { ...known, answers: res.answers } : known));
        return undefined;
      }),
    pick: (card, option) =>
      void send<valentine.AnswerResponse>('POST', '/api/v1/valentine/answer', { card, option, had }).then((res) => {
        // Refused: the season may have closed, so show what the server has.
        if (typeof res === 'boolean') return res ? undefined : reload();
        setHeld({ card, split: res.split });
        setView((known) => (known ? { ...known, answers: res.answers } : known));
        return undefined;
      }),
    scene: (day, picks) =>
      void send<valentine.SceneResponse>('POST', '/api/v1/valentine/scene', { day, picks, had }).then((res) => {
        if (typeof res === 'boolean') return res ? undefined : reload();
        setSplit(res.split);
        setView((known) => (known ? { ...known, answers: res.answers } : known));
        return undefined;
      }),
    join: (entry) =>
      void send<View>('POST', '/api/v1/valentine/join', { ...entry, had }).then((res) => {
        // Refused: the form stays up with the reason, over whatever the server has now.
        if (typeof res === 'boolean') return res ? undefined : reload();
        setView(res);
        // Straight into the short version when that is what stands between them and the pool.
        setScreen(valentine.ready(res.answers ?? {}) ? { at: 'home' } : { at: 'short' });
        return undefined;
      }),
    leave: () =>
      void send('POST', '/api/v1/valentine/leave').then((left) => {
        if (left === false) return;
        setHeld(null);
        setScreen({ at: 'home' });
        reload();
      }),
    block: (handle) => void send('PUT', `/api/v1/blocks/${encodeURIComponent(handle)}`).then(reload),
  };

  return <ValentineScreen tagline={tagline} state={state} view={view} error={error} screen={screen} held={held} split={split} lesson={first.due} busy={busy} note={note} look={player?.card.look} on={on} />;
}
