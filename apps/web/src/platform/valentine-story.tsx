'use client';

// apps/web — Valentine's story as it is played (docs/VALENTINE.md §3): who it is with, a scene a day, the
// short version, and the minute at the bus stop that teaches it. What is said and how a day ends are in
// @quad/core (`valentine` story.ts) and the pictures in valentine-story-art.tsx; this file plays them, and
// hands what was done to the room (valentine-room.tsx), which sends it. A day played again is for the ending
// alone and is sent nowhere.
import './valentine-story.css';
import { useEffect, useRef, useState, type CSSProperties, type ReactElement, type ReactNode, type RefObject } from 'react';
import { character, valentine } from '@quad/core';
import { Whole } from './character';
import { Coach } from './first-play';
import { CoachMark } from './first-play-ui';
import { QuitKey, useInPlay } from './in-play';
import { Sprite } from './pixels';
import { LESSON, STOP, goOn, pick as practisePick, startPractice, type Practice } from './valentine-lesson';
import { PASSENGER, StoryPicture, cameraOf, lookOf, sceneOf, touchOf, type Scene as Shot, type Touch } from './valentine-story-art';

type Gender = valentine.Gender;
type Answers = valentine.Answers;

const INTO: Readonly<Record<Gender, string>> = { man: 'Men', woman: 'Women', nonbinary: 'Nonbinary people' };

/** How long a fresh set of keys ignores a press, so a double tap never answers a moment nobody has read. */
const SETTLE_MS = 350;

/** What a day is called: the first one by the campus's own route, where it has one. */
export const sceneName = (scene: valentine.Scene, route: string | null): string => (scene.place === 'bus' && route ? `On the ${route}` : scene.name);

/** Who a player's story is with. Before they have picked, the first of the cast stands in, so nothing is ever without a name. */
export const withOf = (answers: Answers): valentine.Cast => valentine.castOf(answers) ?? valentine.CAST[0]!;

/** How close the two of them are, out of ten. */
export function Hearts({ of }: { readonly of: number }): ReactElement {
  return (
    <p className="vr-hearts" role="img" aria-label={`${of} of ${valentine.HEARTS} hearts`}>
      {Array.from({ length: valentine.HEARTS }, (_, i) => (
        <svg key={i} viewBox="0 0 9 8" shapeRendering="crispEdges" aria-hidden="true" data-on={i < of ? '' : undefined}>
          <path className="vr-heart-ink" d="M1 0H4V1H5V0H8V1H9V4H8V5H7V6H6V7H5V8H4V7H3V6H2V5H1V4H0V1H1Z" />
          <path className="vr-heart-in" d="M1 1H4V2H5V1H8V4H7V5H6V6H5V7H4V6H3V5H2V4H1Z" />
        </svg>
      ))}
    </p>
  );
}

/** What they text you once you are home. */
export const Text = ({ from, children }: { readonly from: string; readonly children: ReactNode }): ReactElement => (
  <p className="vr-text">
    <b>{from}</b>
    <span>{children}</span>
  </p>
);

/** The picture in its window. It is wider than the stage on purpose, so the layout check leaves it alone. */
export const Window = ({ shot, near = false, touch = null, onTouch }: { readonly shot: Shot; readonly near?: boolean; readonly touch?: Touch | null; readonly onTouch?: (means: string) => void }): ReactElement => (
  <div className="vr-window" data-layout="free" data-near={near ? '' : undefined} style={{ '--cam': cameraOf(shot) } as CSSProperties}>
    <StoryPicture scene={shot} touch={touch} {...(onTouch ? { onTouch } : {})} />
  </div>
);

export interface StageProps {
  readonly title: string;
  readonly count?: string;
  readonly shot: Shot;
  readonly near?: boolean;
  readonly line: string;
  readonly small?: string;
  readonly note?: string;
  readonly busy?: boolean;
  /** The keys on screen are new and not listening yet. */
  readonly fresh?: boolean;
  /** What can be done here. None while something is being looked at. */
  readonly acts?: readonly string[];
  readonly onAct?: (option: number) => void;
  readonly touch?: Touch | null;
  readonly onTouch?: (means: string) => void;
  /** Leaving now throws something away: what it costs. */
  readonly quit?: { readonly cost: string; readonly onQuit: () => void } | null;
  /** Between the line and the keys: hearts, a text. */
  readonly children?: ReactNode;
  readonly keys?: ReactNode;
  readonly over?: ReactNode;
  readonly stage?: RefObject<HTMLElement | null>;
  /** The minute at the stop: the coach's note stands over the name. */
  readonly taught?: boolean;
}

/** Any one moment of the story, as drawn: where you are, what just happened, and what you can do. It holds nothing itself. */
export function StoryStage({ title, count, shot, near = false, line, small, note = '', busy = false, fresh = false, acts = [], onAct = () => undefined, touch = null, onTouch, quit = null, children, keys, over, stage, taught = false }: StageProps): ReactElement {
  return (
    <section ref={stage} className={taught ? 'vl-stage vl-stage--play vr vr--stop' : 'vl-stage vl-stage--play vr'} aria-busy={busy}>
      <h1 className="vl-name">Valentine</h1>
      {quit ? (
        <QuitKey className="vr-quit" label="Leave" cost={quit.cost} onQuit={quit.onQuit}>
          <Sprite name="cross" size={18} />
        </QuitKey>
      ) : null}
      <p className="vl-bar">
        <span>{title}</span>
        {count ? <span className="vl-count">{count}</span> : null}
      </p>
      <Window shot={shot} near={near} touch={touch} {...(onTouch ? { onTouch } : {})} />
      <div className="vl-front vr-front">
        <p className="vl-line" role="status">
          {line}
        </p>
        {small ? <p className="vl-small">{small}</p> : null}
        {children}
        {note ? (
          <p className="vl-note" role="alert">
            {note}
          </p>
        ) : null}
        {acts.length > 0 ? (
          <div className="vr-acts" role="group" aria-label={line} data-pairs={acts.length > 3 ? '' : undefined}>
            {acts.map((say, i) => (
              <button
                key={say}
                type="button"
                className="vr-act"
                aria-disabled={fresh || busy || undefined}
                onClick={() => {
                  if (!fresh && !busy) onAct(i);
                }}
                {...(i === 0 ? { 'data-first': '' } : {})}
              >
                {say}
              </button>
            ))}
          </div>
        ) : null}
        {keys ? <div className="vl-keys">{keys}</div> : null}
      </div>
      {over}
    </section>
  );
}

/** One key of a story stage that waits out a double tap. */
const Key = ({ onPress, fresh, first = false, quiet = false, small = false, disabled = false, children }: { readonly onPress: () => void; readonly fresh: boolean; readonly first?: boolean; readonly quiet?: boolean; readonly small?: boolean; readonly disabled?: boolean; readonly children: ReactNode }): ReactElement => (
  <button type="button" className={quiet ? (small ? 'vl-key vl-key--quiet vl-key--small' : 'vl-key vl-key--quiet') : 'vl-key'} aria-disabled={fresh || undefined} disabled={disabled} onClick={() => (fresh ? undefined : onPress())} {...(first ? { 'data-first': '' } : {})}>
    {children}
  </button>
);

/** Keys that have just changed listen after a moment, and a keyboard goes on from the first of them. `stage` is what they are looked for in. */
function useFresh(at: unknown, stage: RefObject<HTMLElement | null>): readonly [boolean, () => void] {
  const [fresh, setFresh] = useState(false);
  const moved = useRef(false);
  useEffect(() => {
    if (!moved.current) return undefined;
    stage.current?.querySelector<HTMLElement>('[data-first]')?.focus({ preventScroll: true });
    const timer = setTimeout(() => setFresh(false), SETTLE_MS);
    return () => clearTimeout(timer);
  }, [at, stage]);
  return [
    fresh,
    () => {
      moved.current = true;
      setFresh(true);
    },
  ];
}

/** A stage that either end of the screen cuts is brought to the top, so no key has to be looked for. */
function useInView(stage: RefObject<HTMLElement | null>, on: unknown): void {
  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    const { top, bottom } = el.getBoundingClientRect();
    // The tabs stand over the foot of a phone's screen.
    const tabs = document.querySelector('.ac-tabs')?.getBoundingClientRect();
    if (top < 0 || bottom > (tabs?.height ? tabs.top : window.innerHeight)) el.scrollIntoView({ block: 'start' });
  }, [stage, on]);
}

// ---- Who it is with ----

export interface WhoProps {
  readonly into: readonly Gender[];
  /** Nobody has said yet who they are into, so that is asked first. */
  readonly asking: boolean;
  readonly picked: number | null;
  readonly busy?: boolean;
  readonly note?: string;
  readonly onInto?: (into: readonly Gender[]) => void;
  readonly onAsked?: () => void;
  readonly onPick?: (who: number) => void;
  readonly onGo?: () => void;
  readonly onLeave?: () => void;
}

/** Picking who is across the aisle: who you are into, and then one of the people that leaves. */
export function WhoStage({ into, asking, picked, busy = false, note = '', onInto = () => undefined, onAsked = () => undefined, onPick = () => undefined, onGo = () => undefined, onLeave = () => undefined }: WhoProps): ReactElement {
  const who = picked === null ? null : (valentine.CAST[picked] ?? null);
  return (
    <section className="vl-stage vl-stage--play vr">
      <h1 className="vl-name">Valentine</h1>
      {asking ? (
        <div className="vl-card" data-kind="join">
          <p className="vl-prompt">I am into</p>
          <div className="vl-opts" role="group" aria-label="I am into">
            {valentine.GENDERS.map((g) => (
              <button key={g} type="button" className="vl-opt" aria-pressed={into.includes(g)} onClick={() => onInto(into.includes(g) ? into.filter((v) => v !== g) : [...into, g])}>
                <span className="vl-opt-text">{INTO[g]}</span>
              </button>
            ))}
          </div>
        </div>
      ) : (
        <>
          <p className="vl-prompt">Who’s across from you?</p>
          <div className="vr-cast" role="group" aria-label="Who’s across from you?">
            {valentine.castFor(into).map((c) => (
              <button key={c.id} type="button" className="vr-who" aria-pressed={who === c} onClick={() => onPick(valentine.CAST.indexOf(c))}>
                <Whole look={lookOf(c)} {...(who === c ? { over: { eyes: 5, mouth: 4 } } : {})} crop={[4, 2, 32, 36]} />
                <b>{c.name}</b>
              </button>
            ))}
          </div>
        </>
      )}
      <div className="vl-front">
        {asking ? null : (
          <p className="vl-line" role="status">
            {who ? who.hint : 'Look up.'}
          </p>
        )}
        <p className="vl-small">{asking ? 'Pick all that fit. This is not saved.' : 'They’re made up. Your match won’t be.'}</p>
        {note ? (
          <p className="vl-note" role="alert">
            {note}
          </p>
        ) : null}
        <div className="vl-keys">
          {asking ? (
            <button type="button" className="vl-key" disabled={into.length === 0} onClick={onAsked}>
              Get on
            </button>
          ) : (
            <button type="button" className="vl-key" disabled={busy || who === null} onClick={onGo}>
              {who ? `Look at ${who.name}` : 'Pick one'}
            </button>
          )}
          <button type="button" className="vl-key vl-key--quiet" onClick={onLeave}>
            Back
          </button>
        </div>
      </div>
    </section>
  );
}

/** `into`: what they said when they joined; null for somebody who has not, who is asked and nothing of it is kept. */
export function Who({ into: joined, busy, note, onWho, onLeave }: { readonly into: readonly Gender[] | null; readonly busy: boolean; readonly note: string; readonly onWho: (who: number) => void; readonly onLeave: () => void }): ReactElement {
  const [into, setInto] = useState<readonly Gender[]>(joined ?? []);
  const [asking, setAsking] = useState(joined === null);
  const [picked, setPicked] = useState<number | null>(null);
  return (
    <WhoStage
      into={into}
      asking={asking}
      picked={picked}
      busy={busy}
      note={note}
      onInto={setInto}
      onAsked={() => setAsking(false)}
      onPick={setPicked}
      onGo={() => (picked === null ? undefined : onWho(picked))}
      onLeave={() => {
        if (asking || joined !== null) return onLeave();
        setPicked(null);
        return setAsking(true);
      }}
    />
  );
}

// ---- A day ----

/** One scene as far as it has got. `after`: the last thing done is still being looked at. */
export interface SceneAt {
  readonly seat: valentine.Seat;
  readonly picks: readonly number[];
  readonly after: boolean;
}

export interface DayStageProps {
  readonly day: number;
  readonly route: string | null;
  readonly at: SceneAt;
  readonly you: string;
  readonly answers: Answers;
  /** This is the time through that counts. */
  readonly first: boolean;
  /** What counts of it has reached the server. */
  readonly saved: boolean;
  /** How the campus answered the day's key moment, once it is known. */
  readonly split?: readonly number[] | null;
  /** How many picks it started with: a key moment the short version already has. */
  readonly began?: number;
  /** Another day is open after this one. */
  readonly more?: boolean;
  readonly busy?: boolean;
  readonly note?: string;
  readonly fresh?: boolean;
  readonly onPick?: (option: number) => void;
  readonly onNext?: () => void;
  readonly onRetry?: () => void;
  readonly onAgain?: () => void;
  readonly onMore?: () => void;
  readonly onLeave?: () => void;
}

/** A scene with a choice made and moments left: leaving now throws those choices away, so it is in play. */
export const playing = (day: number, at: Pick<SceneAt, 'picks'>, began = 0): boolean => at.picks.length > began && at.picks.length < valentine.STORY[day - 1]!.moments.length;

/** "Hold the look. 41% of campus did too.", for what they did in the day's key moment. */
export function shareLine(day: number, option: number | undefined, split: readonly number[] | null): string | null {
  const choice = valentine.STORY[day - 1]?.moments[0]?.choices[option ?? -1];
  return choice && split ? `${choice.told}. ${split[option!] ?? 0}% of campus did too.` : null;
}

const none = (): undefined => undefined;

/** Any one state of a day, as drawn. */
export function DayStage({ day, route, at, you, answers, first, saved, split = null, began = 0, more = false, busy = false, note = '', fresh = false, onPick = none, onNext = none, onRetry = none, onAgain = none, onMore = none, onLeave = none }: DayStageProps): ReactElement {
  const scene = valentine.STORY[day - 1]!;
  const who = withOf(answers);
  const { seat, picks, after } = at;
  const count = scene.moments.length;
  const ended = after ? null : valentine.endOf(scene, picks, answers);
  const index = after || ended ? picks.length - 1 : picks.length;
  const moment = scene.moments[index]!;
  const mine = { ...answers, ...Object.fromEntries(picks.map((option, i) => [scene.moments[i]!.card, option])) };
  const say = (line: valentine.Line): string => valentine.read(line, seat, who.name);
  const line = ended ? ended.line : after ? say(moment.choices[picks[index]!]!.then) : say(valentine.opening(moment, mine));
  const shot = sceneOf({ day, seat, rider: lookOf(who), you, route, picks, after, answers });
  const open = !ended && !after;
  const quiet = open && picks.length <= began;
  const unsaved = ended !== null && first && !saved;
  const share = ended && first ? shareLine(day, answers[scene.moments[0]!.card], split) : null;
  const small = ended ? ended.why : '';
  return (
    <StoryStage
      title={`Day ${day}. ${sceneName(scene, route)}`}
      count={`${index + 1}/${count}`}
      shot={shot}
      near={day === 1 && open && index === 0 && !shot.you}
      line={line}
      {...(small ? { small } : {})}
      note={note}
      busy={busy}
      fresh={fresh}
      acts={open ? moment.choices.map((c) => say(c.say)) : []}
      onAct={onPick}
      touch={open && !fresh ? touchOf(moment.card, seat) : null}
      onTouch={(means) => (fresh || busy ? undefined : onPick(valentine.optionOf(moment, means)))}
      // From the first choice to the last, leaving throws the scene away (docs/VALENTINE.md §3): the one way
      // out asks first (in-play.tsx). Before the first choice the Back key leaves at no cost.
      quit={playing(day, at, began) ? { cost: 'This day starts over.', onQuit: onLeave } : null}
      keys={
        ended ? (
          unsaved ? (
            <>
              <Key onPress={onRetry} fresh={false} disabled={busy} first>
                {busy ? 'Saving…' : 'Try again'}
              </Key>
              <Key onPress={onLeave} fresh={fresh} quiet>
                Back
              </Key>
            </>
          ) : (
            <>
              <Key onPress={more ? onMore : onLeave} fresh={fresh} first>
                {more ? 'Next day' : 'Done'}
              </Key>
              <Key onPress={onAgain} fresh={fresh} quiet small>
                Other side
              </Key>
            </>
          )
        ) : after ? (
          <Key onPress={onNext} fresh={fresh} first>
            Next
          </Key>
        ) : quiet ? (
          <>
            <button type="button" className="vl-key vl-key--quiet vl-key--small" onClick={onLeave}>
              Back
            </button>
            {first ? null : <span className="vl-small">Only the first time counts.</span>}
          </>
        ) : null
      }
    >
      {ended && !unsaved ? (
        <>
          {first ? <Hearts of={valentine.heartsOf(answers)} /> : null}
          <Text from={who.name}>{scene.text[who.voice]}</Text>
          {share ? <p className="vl-small">{share}</p> : null}
        </>
      ) : null}
    </StoryStage>
  );
}

export interface DayProps {
  readonly day: number;
  readonly seat: valentine.Seat;
  readonly route: string | null;
  readonly you: string;
  readonly answers: Answers;
  readonly more: boolean;
  readonly split: readonly number[] | null;
  readonly busy: boolean;
  readonly note: string;
  /** Send a day's first time through. */
  readonly onScene: (day: number, picks: readonly number[]) => void;
  readonly onMore: () => void;
  readonly onLeave: () => void;
}

/** One day, and again as often as they like: the first time from their own side, then from each in turn. */
export function Day({ day, seat, route, you, answers, more, split, busy, note, onScene, onMore, onLeave }: DayProps): ReactElement {
  const scene = valentine.STORY[day - 1]!;
  const saved = valentine.roundsDone(answers).includes(day);
  /** Whether this time through is the one that counts. Decided as it starts, so its own saving does not change it. */
  const [first, setFirst] = useState(!saved);
  // The short version may have this day's key moment already. It stands, so the day goes on from there.
  const key = answers[scene.moments[0]!.card];
  const [start] = useState<readonly number[]>(!saved && key !== undefined && valentine.isOption(scene.moments[0]!.card, key) ? [key] : []);
  const [at, setAt] = useState<SceneAt>({ seat: saved ? valentine.otherSeat(seat) : seat, picks: start, after: start.length > 0 });
  const began = first ? start.length : 0;
  const stage = useRef<HTMLDivElement>(null);
  const [fresh, settle] = useFresh(at, stage);
  useInPlay(playing(day, at, began));
  useInView(stage, first);
  const move = (next: SceneAt): void => {
    settle();
    setAt(next);
  };
  return (
    <div ref={stage} className="vr-ride">
      <DayStage
        day={day}
        route={route}
        at={at}
        you={you}
        answers={answers}
        first={first}
        saved={saved}
        split={split}
        began={began}
        more={more}
        busy={busy}
        note={note}
        fresh={fresh}
        onPick={(option) => {
          const picks = [...at.picks, option];
          const last = picks.length === scene.moments.length;
          // The last thing done is looked at too, unless the day ends on it.
          move({ ...at, picks, after: !last || scene.moments[picks.length - 1]!.choices[option]!.then !== '' });
          if (last && first) onScene(day, picks);
        }}
        onNext={() => move({ ...at, after: false })}
        onRetry={() => onScene(day, at.picks)}
        onAgain={() => {
          setFirst(false);
          move({ seat: valentine.otherSeat(at.seat), picks: [], after: false });
        }}
        onMore={onMore}
        onLeave={onLeave}
      />
    </div>
  );
}

// ---- The short version ----

/** One key moment of the short version, asked or just answered. */
export function ShortStage({ card, seat, route, you, answers, split, answered, busy = false, note = '', fresh = false, onPick = none, onNext = none, onLeave = none }: { readonly card: string; readonly seat: valentine.Seat; readonly route: string | null; readonly you: string; readonly answers: Answers; readonly split: readonly number[] | null; readonly answered: boolean; readonly busy?: boolean; readonly note?: string; readonly fresh?: boolean; readonly onPick?: (option: number) => void; readonly onNext?: () => void; readonly onLeave?: () => void }): ReactElement {
  const { scene, moment } = valentine.momentOf(card)!;
  const who = withOf(answers);
  const say = (line: valentine.Line): string => valentine.read(line, seat, who.name);
  const option = answers[card];
  const picks = answered && option !== undefined ? [option] : [];
  const share = answered ? shareLine(scene.day, option, split) : null;
  return (
    <StoryStage
      title={`Day ${scene.day}. ${sceneName(scene, route)}`}
      count={`${scene.day}/${valentine.GAME_DAYS}`}
      shot={sceneOf({ day: scene.day, seat, rider: lookOf(who), you, route, picks, after: answered })}
      line={answered && option !== undefined ? say(moment.choices[option]!.then) : say(moment.at)}
      {...(share ? { small: share } : {})}
      note={note}
      busy={busy}
      fresh={fresh}
      acts={answered ? [] : moment.choices.map((c) => say(c.say))}
      onAct={onPick}
      keys={
        <>
          {answered ? (
            <Key onPress={onNext} fresh={fresh} first>
              {valentine.ready(answers) ? 'Done' : 'Next'}
            </Key>
          ) : null}
          <button type="button" className={answered ? 'vl-key vl-key--quiet' : 'vl-key vl-key--quiet vl-key--small'} onClick={onLeave}>
            Back
          </button>
        </>
      }
    />
  );
}

/** The fourteen key moments in a row, each sent as it is answered. */
export function Short(props: Omit<Parameters<typeof ShortStage>[0], 'fresh'>): ReactElement {
  const stage = useRef<HTMLDivElement>(null);
  const at = `${props.card}|${props.answered}`;
  const [fresh, settle] = useFresh(at, stage);
  useInView(stage, '');
  return (
    <div ref={stage} className="vr-ride">
      <ShortStage
        {...props}
        fresh={fresh}
        onNext={() => {
          settle();
          props.onNext?.();
        }}
      />
    </div>
  );
}

// ---- The first play ----

/** The picture at the stop: somebody who is not in the story, and no rain yet. */
const stopShot = (s: Practice, you: string, route: string | null): Shot => ({
  ...sceneOf({ day: 7, seat: 'on', rider: PASSENGER, you, route, picks: [], after: false }),
  mood: s.after ? STOP[s.picks.length - 1]!.choices[s.picks[s.picks.length - 1]!]!.mood : 'look',
  props: ['dry'],
});

/** A minute at the bus stop: two things to do, with a coach. It is left at no cost at any time. */
export function PracticeStop({ you, route, onDone, onSkip }: { readonly you: string; readonly route: string | null; readonly onDone: () => void; readonly onSkip: () => void }): ReactElement {
  const stage = useRef<HTMLElement>(null);
  const [round] = useState(() => ({ state: startPractice(), coach: new Coach(LESSON) }));
  const [, draw] = useState(0);
  const { state, coach } = round;
  // The coach starts looking once the stage is up, and again after every press.
  const see = (): void => {
    coach.see(state, performance.now());
    draw((n) => n + 1);
  };
  useEffect(() => {
    const first = requestAnimationFrame((now) => {
      coach.see(state, now);
      draw((n) => n + 1);
    });
    return () => cancelAnimationFrame(first);
  }, [coach, state]);
  useInView(stage, '');
  const index = Math.min(state.after ? state.picks.length - 1 : state.picks.length, STOP.length - 1);
  const moment = STOP[index]!;
  const words = (line: valentine.Line): string => valentine.read(line, 'on', '');
  return (
    <StoryStage
      stage={stage}
      taught
      title="The bus stop"
      shot={stopShot(state, you, route)}
      line={words(state.after ? moment.choices[state.picks[index]!]!.then : moment.at)}
      acts={state.after ? [] : moment.choices.map((c) => words(c.say))}
      onAct={(option) => {
        practisePick(state, option);
        see();
      }}
      keys={
        state.after && state.picks.length < STOP.length ? (
          <Key
            onPress={() => {
              goOn(state);
              see();
            }}
            fresh={false}
            first
          >
            Next
          </Key>
        ) : null
      }
      over={
        <CoachMark
          coach={coach}
          // A new object each time, so the coach's line looks again for what it points at.
          state={{ ...state }}
          stage={stage}
          last="Get on the bus"
          onPlay={onDone}
          onSkip={() => {
            coach.skip();
            onSkip();
          }}
        />
      }
    />
  );
}

/** The look a player's own character has, or a starting one's for a player the page has no look of. */
export const yourLook = (look: string | undefined): string => look ?? character.STARTERS[0]!;
