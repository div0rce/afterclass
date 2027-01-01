'use client';

// apps/web — Valentine's room once it is switched on (docs/VALENTINE.md §5). One stage, phone first:
// the heart fills a band for each day's game played, a day's game is a handful of cards answered with
// one press each, and the same cards are the questionnaire a match is made from. Joining is its own
// step with its own words: who you are, who you are into, what you want, and the one contact your
// match is handed. On the fourteenth the stage shows the match, or says plainly that there is none.
//
// The page decides nothing. Who may play, which cards are open, whether an answer counted, who is
// in the pool and what a match may see all come from the server (GET /api/v1/valentine); the page
// only shows the last thing the server said and asks again when it could have changed.
import { useEffect, useRef, useState, type CSSProperties, type ReactElement, type ReactNode } from 'react';
import { character, valentine } from '@quad/core';
import { api } from './api';
import { Whole, type Over } from './character';
import { How } from './howto';
import { usePlayer } from './player';
import { useConfirm, useReport } from './social';
import { SignInLink } from './ui';
import { ValentineHeart, type OtherHalf } from './valentine-art';
import { Ride } from './valentine-ride';

type View = valentine.ValentineView;
type Round = valentine.Round;
type Card = valentine.Card;
type Answers = valentine.Answers;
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

/** The cards of a deck the player has not answered yet, in order. */
export const cardsLeft = (cards: readonly Card[], answers: Answers): readonly Card[] => cards.filter((c) => !valentine.isOption(c.id, answers[c.id]));

/** The round the main key plays: today's while it has a card left, otherwise the earliest open round that does. */
export function nextRound(rounds: readonly Round[], today: number, answers: Answers): Round | null {
  const open = rounds.filter((r) => cardsLeft(r.cards, answers).length > 0);
  return open.find((r) => r.day === today) ?? open[0] ?? null;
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
  low: 'Some players fit. None answered enough like you to call it a match.',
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
export const PRIVACY = `Your answers pick your match. The two of you see up to ${['no', 'one', 'two', 'three', 'four'][valentine.BOTH_MAX] ?? valentine.BOTH_MAX} you both gave. Who you are into is never shown.`;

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

export type Screen = { readonly at: 'home' } | { readonly at: 'round'; readonly day: number } | { readonly at: 'survey' } | { readonly at: 'join' };

/** The card just answered, kept on the stage with the campus's split until the player moves on. */
export interface Held {
  readonly card: string;
  readonly split: readonly number[] | null;
}

/** Everything a press in the room can ask for. The room draws; these talk to the server. */
export interface Handlers {
  /** Move to a screen of the room. */
  readonly go: (screen: Screen) => void;
  readonly pick: (card: Card, option: number) => void;
  /** Send a finished first ride on the bus. */
  readonly ride: (picks: readonly number[]) => void;
  /** Leave the answered card: on to the next one, or home when the deck is done. */
  readonly next: (last: boolean) => void;
  readonly join: (entry: Record<string, unknown>) => void;
  readonly leave: () => void;
  readonly age: (adult: boolean) => void;
  readonly block: (handle: string) => void;
  readonly reload: () => void;
}

const IDLE: Handlers = { go: () => undefined, pick: () => undefined, ride: () => undefined, next: () => undefined, join: () => undefined, leave: () => undefined, age: () => undefined, block: () => undefined, reload: () => undefined };

/** How a matched pair looks at it: happy, whatever face their player usually wears. */
const GLAD: Over = { eyes: 5, mouth: 4 };

/** The stage every state stands on: the name, the heart (with the pair in front of it once there is one), and the ink counter with the one line. */
function Stage({ done, begun, other, pair, line, small, how, children, busy = false }: { readonly done?: readonly number[]; readonly begun?: readonly number[]; readonly other?: OtherHalf; readonly pair?: readonly string[]; readonly line: ReactNode; readonly small?: ReactNode; readonly how?: ReactNode; readonly children?: ReactNode; readonly busy?: boolean }): ReactElement {
  return (
    <section className="vl-stage" aria-busy={busy}>
      <h1 className="vl-name">Valentine</h1>
      {how}
      <div className="vl-art">
        <ValentineHeart {...(done ? { done } : {})} {...(begun ? { begun } : {})} {...(other ? { other } : {})} />
        {pair ? (
          <div className="vl-pair">
            {pair.map((look, i) => (
              <Whole key={i} look={look} over={GLAD} />
            ))}
          </div>
        ) : null}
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

/** One card, by its game: a flag to call, one of two, a reply to send, a night to plan. */
function CardFace({ card, kind, picked, split, busy, onPick }: { readonly card: Card; readonly kind: valentine.GameKind; readonly picked: number | undefined; readonly split: readonly number[] | null; readonly busy: boolean; readonly onPick: (option: number) => void }): ReactElement {
  const answered = picked !== undefined;
  return (
    <div className="vl-card" data-kind={kind}>
      {card.prompt ? <p className={kind === 'text' ? 'vl-said' : 'vl-prompt'}>{card.prompt}</p> : null}
      <div className="vl-opts" role="group" aria-label={card.prompt || 'Pick one'}>
        {card.options.map((option, i) => (
          <button
            key={option}
            type="button"
            className="vl-opt"
            {...(kind === 'flag' ? { 'data-tone': i === 0 ? 'good' : 'bad' } : {})}
            aria-pressed={picked === i}
            disabled={busy || answered}
            style={split ? ({ '--share': `${split[i] ?? 0}%` } as CSSProperties) : undefined}
            onClick={() => onPick(i)}
          >
            <span className="vl-opt-text">{option}</span>
            {split ? <span className="vl-share">{split[i] ?? 0}%</span> : null}
          </button>
        ))}
      </div>
    </div>
  );
}

interface Option {
  readonly id: string;
  readonly label: string;
  readonly on: boolean;
  readonly pick: () => void;
}

/**
 * One screen of joining, drawn like a card of the game: asked directly, never read from how someone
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
  readonly busy?: boolean;
  /** Something the server refused, said in its own words. */
  readonly note?: string;
  /** The reader's own character, to stand beside their match's. */
  readonly look?: string | undefined;
  readonly on?: Handlers;
}

/** The room as drawn from what the server said and where the player is in it. It holds no state of the game. */
export function ValentineScreen({ tagline, state, view, error = '', screen = { at: 'home' }, held = null, busy = false, note = '', look, on = IDLE }: RoomProps): ReactElement {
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
      <Stage line="Valentine is 18 and over." small={note || 'Are you 18 or older?'}>
        <div className="vl-keys">
          <button type="button" className="vl-key" disabled={busy} onClick={() => on.age(true)}>
            18 or older
          </button>
          <button type="button" className="vl-key vl-key--quiet" disabled={busy} onClick={() => on.age(false)}>
            Under 18
          </button>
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
      body: entry ? 'Your answers and the contact you gave are deleted. A match stops seeing you.' : 'Your answers are deleted.',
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

  const round = screen.at === 'round' ? (view.rounds ?? []).find((r) => r.day === screen.day) : undefined;
  if (round?.kind === 'ride' && view.ride) {
    return <Ride day={round.day} ride={view.ride} into={entry?.into ?? null} you={look ?? character.STARTERS[0]!} ridden={valentine.ridden(answers)} busy={busy} note={note} onRide={on.ride} onLeave={home} />;
  }
  const deck = phase !== 'open' ? null : round ? round.cards : screen.at === 'survey' ? (view.survey ?? []) : null;
  if (deck) {
    const left = cardsLeft(deck, answers);
    const current = held ? deck.find((c) => c.id === held.card) : left[0];
    if (current) {
      const kind = valentine.kindOf(current.id);
      const at = deck.length - left.length + (held ? 0 : 1);
      const picked = answers[current.id];
      return (
        <section className="vl-stage vl-stage--play">
          <h1 className="vl-name">Valentine</h1>
          <p className="vl-bar">
            <span>{round ? `Day ${round.day}. ${round.name}` : 'Short survey'}</span>
            <span className="vl-count">
              {at}/{deck.length}
            </span>
          </p>
          <CardFace card={current} kind={kind} picked={valentine.isOption(current.id, picked) ? picked : undefined} split={held?.card === current.id ? held.split : null} busy={busy} onPick={(option) => on.pick(current, option)} />
          <div className="vl-front">
            {note ? (
              <p className="vl-note" role="alert">
                {note}
              </p>
            ) : null}
            <div className="vl-keys">
              {held ? (
                <button type="button" className="vl-key" onClick={() => on.next(left.length === 0)}>
                  {left.length === 0 ? 'Done' : 'Next'}
                </button>
              ) : null}
              <button type="button" className="vl-key vl-key--quiet" onClick={home}>
                Back
              </button>
            </div>
          </div>
        </section>
      );
    }
  }

  if (phase === 'open') {
    const up = nextRound(view.rounds ?? [], view.round, answers);
    const play = up ? (
      <button type="button" className="vl-key" onClick={() => on.go({ at: 'round', day: up.day })}>
        Play
      </button>
    ) : null;
    const line = up ? `Day ${up.day}. ${up.name}.` : 'Done for today.';
    const rest = up ? (up.day < view.round ? 'Still open.' : '') : view.round < valentine.GAME_DAYS ? 'The next game opens at midnight.' : 'That was the last game.';
    const second = play ? 'vl-key vl-key--quiet' : 'vl-key';
    return (
      <>
        <Stage done={done} begun={begun} line={line} small={note || rest} how={<How id="valentine" data={view} corner />}>
          <div className="vl-keys">
            {play}
            {!entry ? (
              <button type="button" className={second} onClick={() => on.go({ at: 'join' })}>
                Get matched
              </button>
            ) : missing.length > 0 ? (
              <button type="button" className={second} onClick={() => on.go({ at: 'survey' })}>
                Finish the survey
              </button>
            ) : null}
          </div>
          <p className="vl-small">{!entry ? 'Playing does not sign you up. If you join, your answers pick your match.' : missing.length > 0 ? `${missing.length} left to be in the pool.` : `You are in. Matches come out ${dateLabel(season.revealAt)}.`}</p>
          {given ? (
            <div className="vl-keys">
              {view.ride && valentine.ridden(answers) ? (
                <button type="button" className="vl-key vl-key--quiet vl-key--small" onClick={() => on.go({ at: 'round', day: valentine.RIDE_DAY })}>
                  Ride again
                </button>
              ) : null}
              {entry ? (
                <button type="button" className="vl-key vl-key--quiet vl-key--small" onClick={() => on.go({ at: 'join' })}>
                  Change
                </button>
              ) : null}
              {leaveKey}
            </div>
          ) : null}
        </Stage>
        {confirm.dialog}
      </>
    );
  }

  if (phase === 'matching') {
    const inPool = entry !== null && missing.length === 0;
    const when = momentLabel(season.revealAt);
    return (
      <>
        <Stage done={done} begun={begun} line={inPool ? `Matches come out ${when}.` : 'The games are over.'} small={note || (inPool ? 'You are in.' : entry ? 'You joined without finishing the survey, so you are not in the pool.' : `Matches come out ${when} for players who joined.`)}>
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
        <Stage done={done} begun={begun} other="matched" {...(look ? { pair: [look, match.look] } : {})} line={`@${match.handle}`} small={note || `${match.agreed} of ${match.shared} the same.`}>
          <div className="vl-keys">
            <a className="vl-key" href={theirs.href} {...(match.contact.kind === 'phone' ? {} : { target: '_blank', rel: 'noopener noreferrer nofollow' })}>
              {theirs.where}: {theirs.label}
            </a>
          </div>
          {match.both.length > 0 ? (
            <ul className="vl-both" aria-label="You both picked">
              {match.both.map((b) => (
                <li key={`${b.prompt}|${b.answer}`}>
                  {b.prompt ? <span className="vl-small">{b.prompt}</span> : null}
                  <span>{b.answer}</span>
                </li>
              ))}
            </ul>
          ) : null}
          <p className="vl-small">{match.both.length > 0 ? 'They see your handle and character, the contact you chose and these same picks.' : 'They see your handle and character, and the contact you chose.'}</p>
          <div className="vl-keys">
            <button type="button" className="vl-key vl-key--quiet vl-key--small" onClick={() => reporting.report('player', match.handle, `@${match.handle}`)}>
              Report
            </button>
            <button type="button" className="vl-key vl-key--quiet vl-key--small" onClick={block}>
              Block
            </button>
            {leaveKey}
          </div>
        </Stage>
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
        : ['You were not in the pool.', entry ? 'You joined without finishing the survey.' : given ? 'You played without joining.' : 'You did not join.'];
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
  const { player, refresh } = usePlayer();
  const [view, setView] = useState<View | null>(null);
  const [state, setState] = useState<RoomProps['state']>('loading');
  const [error, setError] = useState('');
  const [turn, setTurn] = useState(0);
  const [asOf, setAsOf] = useState(0);
  const [screen, setScreen] = useState<Screen>({ at: 'home' });
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const [held, setHeld] = useState<Held | null>(null);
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
    pick: (card, option) =>
      void send<valentine.AnswerResponse>('POST', '/api/v1/valentine/answer', { card: card.id, option, had }).then((res) => {
        // Refused: the day may have turned or the games closed, so show what the server has.
        if (typeof res === 'boolean') return res ? undefined : reload();
        setHeld({ card: card.id, split: res.split });
        setView((known) => (known ? { ...known, answers: res.answers } : known));
        return undefined;
      }),
    ride: (picks) =>
      void send<valentine.RideResponse>('POST', '/api/v1/valentine/ride', { picks, had }).then((res) => {
        if (typeof res === 'boolean') return res ? undefined : reload();
        setView((known) => (known ? { ...known, answers: res.answers } : known));
        return undefined;
      }),
    join: (entry) =>
      void send<View>('POST', '/api/v1/valentine/join', { ...entry, had }).then((res) => {
        // Refused: the form stays up with the reason, over whatever the server has now.
        if (typeof res === 'boolean') return res ? undefined : reload();
        setView(res);
        // Straight into the short survey when it is what stands between them and the pool.
        setScreen(valentine.ready(res.answers ?? {}) ? { at: 'home' } : { at: 'survey' });
        return undefined;
      }),
    leave: () =>
      void send('POST', '/api/v1/valentine/leave').then((left) => {
        if (left === false) return;
        setHeld(null);
        setScreen({ at: 'home' });
        reload();
      }),
    age: (adult) =>
      void send('PATCH', '/api/v1/account', { adult }).then(async (said) => {
        if (said === false) return;
        await refresh();
        reload();
      }),
    block: (handle) => void send('PUT', `/api/v1/blocks/${encodeURIComponent(handle)}`).then(reload),
  };

  return <ValentineScreen tagline={tagline} state={state} view={view} error={error} screen={screen} held={held} busy={busy} note={note} look={player?.card.look} on={on} />;
}
