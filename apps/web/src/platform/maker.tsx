'use client';

// apps/web — the character maker (docs/CHARACTER.md §4): the player on a stage in their own color, and
// under it a sheet of stickers, every one of them the player themselves with that one thing changed. A group
// (Face) is picked by its picture and a part of it (Mouth) by its name. Used by its own page (/character) and
// by first run. What is offered where is in maker-rules.ts.
import './character.css';
import { useEffect, useId, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactElement, type ReactNode, type Ref } from 'react';
import { character, type platform } from '@quad/core';
import { api } from './api';
import { Face, Whole, picksOf, tileOf, type Over } from './character';
import { BLINK, CHEER, GROUPS, SHUT, back, draft, keep, now, nudged, opened, parts, picked, settle, step, type GroupKey, type Nudge, type Part, type Steps } from './maker-rules';
import { bleed } from './native';
import { Sprite } from './pixels';
import { Selfie } from './selfie';
import { usePlayer, type Player } from './player';
import { Notice } from './ui';

const CHEER_MS = 700;

const wait = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));
const calm = (): boolean => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** The floor under them, stepped like everything else here: rows of [down, half width]. */
const FLOOR = [[-3, 9], [-2, 13], [-1, 15], [0, 16], [1, 15], [2, 13], [3, 9]] as const;

function Stage({ look, near, cheer }: { readonly look: string; readonly near: boolean; readonly cheer: boolean }): ReactElement {
  const eyes = picksOf(look).eyes;
  return (
    <div className="ch-stage" role="img" aria-label="Your character" {...(near ? { 'data-near': '' } : {})}>
      <div className="ch-stand">
        <svg className="ac-pixels ch-floor" viewBox="0 0 40 54" shapeRendering="crispEdges" aria-hidden="true">
          <path d={FLOOR.map(([dy, half]) => `M${20 - half} ${50 + dy}h${half * 2}v1h-${half * 2}z`).join('')} fill={character.INK} opacity="0.22" />
        </svg>
        {/* Re-keyed, so the character answers every change with a small hop. */}
        <div key={cheer ? 'cheer' : look} className={cheer ? 'ch-hop ch-hop--cheer' : 'ch-hop'}>
          <Whole look={look} {...(cheer ? { over: CHEER } : {})} />
          {cheer || SHUT.includes(eyes) ? null : (
            <span className="ch-blink" data-look="live">
              <Whole look={look} over={BLINK} />
            </span>
          )}
        </div>
      </div>
    </div>
  );
}

/** A cut of a player. The icon is square and ends at the shoulders; anything lower comes from the whole picture. */
function Cut({ look, crop, over }: { readonly look: string; readonly crop: readonly [number, number, number, number]; readonly over?: Over | undefined }): ReactElement {
  const more = over ? { over } : {};
  return crop[1] + crop[3] <= character.ICON ? <Face look={look} crop={crop} {...more} /> : <Whole look={look} crop={crop} {...more} />;
}

/** One field's options as a set of radio keys: swatches, or the player with each of them. */
function Options({ field, label, look, onPick, off = false, className, children }: {
  readonly field: character.Field;
  readonly label: string;
  readonly look: string;
  readonly onPick: (look: string) => void;
  readonly off?: boolean;
  readonly className: string;
  /** What an option shows, and the color it sits on. */
  readonly children: (option: number) => { readonly art?: ReactNode; readonly color?: string | undefined };
}): ReactElement {
  const name = useId();
  const picks = picksOf(look);
  return (
    <fieldset className="ch-part" disabled={off}>
      <legend className="ac-sr">{label}</legend>
      <div className={className}>
        {character.OPTIONS[field].map((option, i) => {
          const { art, color } = children(i);
          return (
            <label key={option} className={art ? (color ? 'ch-option ch-option--back' : 'ch-option') : 'ch-color'} style={color ? { background: color } : undefined}>
              <input type="radio" name={name} className="ac-sr" checked={picks[field] === i} onChange={() => onPick(picked(look, field, i))} />
              <span className="ac-sr">{option}</span>
              {art}
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}

/** One part: its colors, and its options. */
function Choices({ part, look, onPick }: { readonly part: Part; readonly look: string; readonly onPick: (look: string) => void }): ReactElement {
  const picks = picksOf(look);
  const { field, label, as, crop, over } = part;
  const color = part.color?.(picks);
  const swatches = character.swatches(field, picks);
  const same = { look, onPick };
  return (
    <div className="ch-group" style={crop ? ({ '--shape': `${crop[2]} / ${crop[3]}` } as CSSProperties) : undefined}>
      {color ? (
        <div className="ch-ink">
          <Options {...same} field={color.field} label={color.label} off={color.off?.(picks) ?? false} className="ch-colors ch-colors--row">
            {(i) => ({ color: character.swatches(color.field, picks)?.[i] })}
          </Options>
        </div>
      ) : null}
      {part.gone?.(picks) ? null : (
        <Options {...same} field={field} label={label} className={as === 'colors' ? 'ch-colors' : as === 'backs' ? 'ch-grid ch-grid--faces' : 'ch-grid'}>
          {(i) => (as === 'colors' ? { color: swatches?.[i] } : as === 'backs' ? { color: swatches?.[i], art: <Face look={look} /> } : { art: <Cut look={look} crop={crop!} over={{ ...over, [field]: i }} /> })}
        </Options>
      )}
    </div>
  );
}

function Starters({ look, onPick, onPhoto }: { readonly look: string; readonly onPick: (look: string) => void; readonly onPhoto: () => void }): ReactElement {
  const name = useId();
  return (
    <fieldset className="ch-part">
      <legend className="ac-sr">Start from someone</legend>
      <div className="ch-grid ch-grid--faces">
        <button type="button" className="ch-option ch-option--photo" onClick={onPhoto}>
          <Sprite name="camera" size={36} />
          Your photo
        </button>
        {character.STARTERS.map((starter, i) => (
          <label key={starter} className="ch-option ch-option--back" style={{ background: tileOf(starter) }}>
            <input type="radio" name={name} className="ac-sr" checked={look === starter} onChange={() => onPick(starter)} />
            <span className="ac-sr">Person {i + 1}</span>
            <Face look={starter} />
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** A row of tabs: the groups, or the parts of one. One stop for the Tab key; the arrows move along the row. */
function Tabs<K extends string>({ label, of, at, id, sheet, className, onOpen, children }: {
  readonly label: string;
  readonly of: readonly { readonly key: K }[];
  readonly at: K;
  readonly id: string;
  /** The panel they open. */
  readonly sheet: string;
  readonly className: string;
  readonly onOpen: (key: K) => void;
  readonly children: (i: number) => ReactNode;
}): ReactElement {
  const row = useRef<HTMLDivElement>(null);

  // What is open is in view, in a row that is wider than the screen.
  useEffect(() => {
    const box = row.current;
    const on = box?.querySelector<HTMLElement>('[aria-selected=true]');
    if (box && on) box.scrollTo({ left: on.offsetLeft - (box.clientWidth - on.offsetWidth) / 2, behavior: calm() ? 'auto' : 'smooth' });
  }, [at]);

  function along(event: KeyboardEvent): void {
    const i = of.findIndex((t) => t.key === at);
    const to = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: of.length - 1 }[event.key];
    const next = to === undefined ? undefined : of[(to + of.length) % of.length];
    if (!next) return;
    event.preventDefault();
    onOpen(next.key);
    row.current?.querySelector<HTMLElement>(`[data-tab="${next.key}"]`)?.focus();
  }

  return (
    <div ref={row} className={className} role="tablist" aria-label={label} onKeyDown={along}>
      {of.map(({ key }, i) => (
        <button key={key} type="button" role="tab" id={`${id}-${key}`} data-tab={key} aria-selected={key === at} aria-controls={sheet} tabIndex={key === at ? 0 : -1} onClick={() => onOpen(key)}>
          {children(i)}
        </button>
      ))}
    </div>
  );
}

/** The hair of someone whose headwear covers it. It is still there to pick, one key away. */
function Covered({ onOpen }: { readonly onOpen: () => void }): ReactElement {
  return (
    <p className="ch-covered">
      Your headwear covers your hair.
      <button type="button" className="ch-key" onClick={onOpen}>
        Headwear
      </button>
    </p>
  );
}

/** What is under the rows, and scrolls. Re-keyed for each part, so it opens with what is worn now in view. */
function Sheet({ children, ...panel }: { readonly children: ReactNode; readonly id?: string; readonly role?: 'tabpanel'; readonly 'aria-labelledby'?: string }): ReactElement {
  const sheet = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const box = sheet.current;
    const worn = box?.querySelector('.ch-group')?.querySelector<HTMLElement>('.ch-option:has(input:checked)');
    if (!box) return;
    const down = worn ? worn.offsetTop + worn.offsetHeight - box.clientHeight + 24 : 0;
    box.scrollTop = Math.max(0, down);
    for (const row of box.querySelectorAll<HTMLElement>('.ch-colors--row')) {
      const on = row.querySelector<HTMLElement>(':has(input:checked)');
      if (on) row.scrollLeft = on.offsetLeft - row.offsetLeft - row.clientWidth / 2 + on.offsetWidth / 2;
    }
  }, []);
  return (
    <div ref={sheet} className="ch-sheet" {...panel}>
      {children}
    </div>
  );
}

/**
 * Two keys beside the face that move a part of it a step at a time: the mouth up and down, the eyes closer
 * and wider. At its end a key stays where it is and goes quiet, so a keyboard does not lose its place.
 */
function Move({ nudge, look, onPick }: { readonly nudge: Nudge; readonly look: string; readonly onPick: (look: string) => void }): ReactElement {
  return (
    <div className="ch-move" role="group" aria-label={nudge.label}>
      {nudge.keys.map(({ label, icon }, i) => {
        const next = nudged(look, nudge, i === 0 ? -1 : 1);
        return (
          <button key={icon} type="button" aria-label={label} aria-disabled={next === null} onClick={() => (next ? onPick(next) : undefined)}>
            <Sprite name={icon} size={20} />
          </button>
        );
      })}
      <span className="ac-sr" role="status">
        {character.OPTIONS[nudge.field][picksOf(look)[nudge.field]]}
      </span>
    </div>
  );
}

/**
 * The maker itself. `lead` is the way out without saving: bottom left on a phone, where the way back is on
 * every page, and top left on a wide screen. `title` stands beside Save.
 * `onDone` runs once the character is saved, or at once when there was nothing to save.
 */
export function Maker({ player, title, lead, heading, onDone }: { readonly player: Player; readonly title: ReactNode; readonly lead: ReactNode; readonly heading?: Ref<HTMLHeadingElement>; readonly onDone: () => void }): ReactElement {
  const { refresh } = usePlayer();
  const handle = player.card.handle;
  const saved = player.card.look;
  const [steps, setSteps] = useState<Steps>(() => step([saved], draft(handle) ?? saved));
  const [at, setAt] = useState<GroupKey>(player.characterMade ? 'hair' : 'start');
  // The part each group was left on, so going back to a group goes back to it.
  const [left, setLeft] = useState<Partial<Record<GroupKey, character.Field>>>({});
  const [busy, setBusy] = useState(false);
  const [cheer, setCheer] = useState(false);
  const [problem, setProblem] = useState('');
  const [posing, setPosing] = useState(false);
  const id = useId();
  const look = now(steps);
  const picks = picksOf(look);
  const group = GROUPS.find((g) => g.key === at)!;
  const part = opened(group, picks, left[at]);
  const there = parts(group, picks);
  const near = part?.near ?? false;
  const finished = look === saved && player.characterMade;

  // In the iPhone app the maker is the whole screen, so their color goes under the island (character.css pads for it).
  useEffect(() => {
    bleed(true);
    return () => bleed(false);
  }, []);

  // The way out works during a save. Whoever took it is somewhere else by the time the answer comes.
  const here = useRef(true);
  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
    };
  }, []);

  function go(next: Steps): void {
    setProblem('');
    setSteps(next);
    keep(handle, now(next) === saved ? null : now(next));
  }

  const pick = (next: string): void => go(step(steps, next));

  async function save(): Promise<void> {
    if (finished) return onDone();
    setBusy(true);
    setProblem('');
    const res = await api<platform.SaveCharacter>('PUT', '/api/v1/account/character', { look });
    if (!res.ok) {
      setBusy(false);
      setProblem(res.message);
      return;
    }
    settle(handle, look);
    setCheer(true);
    await Promise.all([refresh(), wait(calm() ? 0 : CHEER_MS)]);
    if (here.current) onDone();
  }

  return (
    <div className="ch-maker" style={{ '--tile': tileOf(look) } as CSSProperties} {...(near ? { 'data-near': '' } : {})}>
      <div className="ch-lead">{lead}</div>
      <header className="ch-top">
        <div className="ch-title">
          {typeof title === 'string' ? (
            <h1 ref={heading} tabIndex={-1}>
              {title}
            </h1>
          ) : (
            title
          )}
        </div>
        <button type="button" className="ch-save" disabled={busy} onClick={() => void save()}>
          {finished ? 'Done' : 'Save'}
        </button>
      </header>
      <Stage look={look} near={near && !cheer} cheer={cheer} />
      <div className="ch-tools">
        <button type="button" className="ch-round" aria-label="Undo" disabled={busy || steps.length < 2} onClick={() => go(back(steps))}>
          <Sprite name="undo" size={20} />
        </button>
        <button type="button" className="ch-round" aria-label="Shuffle" disabled={busy} onClick={() => go(step(steps, character.shuffle(Math.random)))}>
          <Sprite name="dice" size={20} />
        </button>
      </div>
      {part?.nudge && !busy ? <Move nudge={part.nudge} look={look} onPick={pick} /> : null}
      {/* What is being saved is what is on the screen: nothing can be picked until the answer is back. */}
      <section className="ch-panel" aria-label="Choices" inert={busy}>
        {problem ? <Notice tone="bad">{problem}</Notice> : null}
        <Tabs label="Your character" of={GROUPS} at={at} id={`${id}-group`} sheet={`${id}-of`} className="ch-tabs" onOpen={setAt}>
          {(i) => {
            const { key, label, art } = GROUPS[i]!;
            return (
              <>
                <span className="ch-tab-art" data-of={key} style={art ? undefined : { background: character.SKIN[picks.skin] }}>
                  {art ? <Cut look={look} crop={art.crop} over={art.over?.(picks)} /> : null}
                </span>
                {label}
              </>
            );
          }}
        </Tabs>
        <div className="ch-of" role="tabpanel" id={`${id}-of`} aria-labelledby={`${id}-group-${at}`}>
          {part ? (
            <>
              <Tabs key={`parts of ${at}`} label={group.label} of={there.map((p) => ({ key: p.field }))} at={part.field} id={`${id}-part`} sheet={`${id}-sheet`} className="ch-parts" onOpen={(field) => setLeft({ ...left, [at]: field })}>
                {(i) => <span>{there[i]!.label}</span>}
              </Tabs>
              <Sheet key={part.field} role="tabpanel" id={`${id}-sheet`} aria-labelledby={`${id}-part-${part.field}`}>
                <Choices part={part} look={look} onPick={pick} />
                {part.field === 'hair' && part.gone?.(picks) ? (
                  <Covered
                    onOpen={() => {
                      setLeft({ ...left, hair: 'hat' });
                      document.getElementById(`${id}-part-hat`)?.focus();
                    }}
                  />
                ) : null}
              </Sheet>
            </>
          ) : (
            <Sheet key={at}>
              <Starters look={look} onPick={pick} onPhoto={() => setPosing(true)} />
            </Sheet>
          )}
        </div>
      </section>
      {posing ? (
        <Selfie
          look={look}
          onClose={() => setPosing(false)}
          onPick={(next) => {
            // Their colors are on; the hair was a guess, so that is the part to go on with.
            pick(next);
            setPosing(false);
            setLeft({ ...left, hair: 'hair' });
            setAt('hair');
          }}
        />
      ) : null}
    </div>
  );
}
