'use client';

// apps/web — the character maker (docs/CHARACTER.md §4): the player on a stage in their own color, and
// under it a sheet of stickers, every one of them the player themselves with that one thing changed. Used
// by its own page (/character) and by first run. What is offered where is in maker-rules.ts.
import './character.css';
import { useEffect, useId, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactElement, type ReactNode, type Ref } from 'react';
import { character, type platform } from '@quad/core';
import { api } from './api';
import { Face, Whole, picksOf, tileOf, type Over } from './character';
import { TABS, back, draft, keep, now, picked, step, type Section, type Steps, type Tab, type TabKey } from './maker-rules';
import { Sprite } from './pixels';
import { Selfie } from './selfie';
import { usePlayer, type Player } from './player';
import { Notice } from './ui';

/** Eyes with no lids left to close: Happy, Line and Wink. */
const SHUT = [5, 6, 8];
/** What the character does when it is saved. */
const CHEER: Over = { eyes: 5, mouth: 4 };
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
              <Whole look={look} over={{ eyes: 6 }} />
            </span>
          )}
        </div>
      </div>
    </div>
  );
}

/** Part of a player. The icon is square and ends at the shoulders; anything lower comes from the whole picture. */
function Part({ look, crop, over }: { readonly look: string; readonly crop: readonly [number, number, number, number]; readonly over?: Over | undefined }): ReactElement {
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

/** A section: its name (unless the tab has just said it), its colors, and its options. */
function Group({ section, plain, look, onPick }: { readonly section: Section; readonly plain: boolean; readonly look: string; readonly onPick: (look: string) => void }): ReactElement | null {
  const picks = picksOf(look);
  const { field, label, as, crop, over, color } = section;
  const gone = section.gone?.(picks) ?? false;
  if (gone && !color) return null;
  const swatches = character.swatches(field, picks);
  const same = { look, onPick };
  return (
    <section className="ch-group" aria-label={label} style={crop ? ({ '--shape': `${crop[2]} / ${crop[3]}` } as CSSProperties) : undefined}>
      {plain ? null : <h2>{label}</h2>}
      {color ? (
        <div className="ch-ink">
          <Options {...same} field={color.field} label={color.label} off={color.off?.(picks) ?? false} className="ch-colors ch-colors--row">
            {(i) => ({ color: character.swatches(color.field, picks)?.[i] })}
          </Options>
        </div>
      ) : null}
      {gone ? null : (
        <Options {...same} field={field} label={label} className={as === 'colors' ? 'ch-colors' : as === 'backs' ? 'ch-grid ch-grid--faces' : 'ch-grid'}>
          {(i) => (as === 'colors' ? { color: swatches?.[i] } : as === 'backs' ? { color: swatches?.[i], art: <Face look={look} /> } : { art: <Part look={look} crop={crop!} over={{ ...over, [field]: i }} /> })}
        </Options>
      )}
    </section>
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

function Tabs({ look, at, id, onOpen }: { readonly look: string; readonly at: TabKey; readonly id: string; readonly onOpen: (key: TabKey) => void }): ReactElement {
  const row = useRef<HTMLDivElement>(null);
  const picks = picksOf(look);

  // One stop for the Tab key; the arrows move along the row, as in any set of tabs.
  function along(event: KeyboardEvent): void {
    const i = TABS.findIndex((t) => t.key === at);
    const to = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: TABS.length - 1 }[event.key];
    const next = to === undefined ? undefined : TABS[(to + TABS.length) % TABS.length];
    if (!next) return;
    event.preventDefault();
    onOpen(next.key);
    row.current?.querySelector<HTMLElement>(`[data-tab="${next.key}"]`)?.focus();
  }

  return (
    <div ref={row} className="ch-tabs" role="tablist" aria-label="Parts of your character" onKeyDown={along}>
      {TABS.map((tab) => (
        <button
          key={tab.key}
          type="button"
          role="tab"
          id={`${id}-${tab.key}`}
          data-tab={tab.key}
          className="ch-tab"
          aria-selected={tab.key === at}
          aria-controls={`${id}-sheet`}
          tabIndex={tab.key === at ? 0 : -1}
          onClick={(e) => {
            onOpen(tab.key);
            e.currentTarget.scrollIntoView({ inline: 'center', block: 'nearest', behavior: calm() ? 'auto' : 'smooth' });
          }}
        >
          <span className="ch-tab-art" data-of={tab.key} style={tab.art ? undefined : { background: character.SKIN[picks.skin] }}>
            {tab.art ? <Part look={look} crop={tab.art.crop} over={tab.art.over?.(picks)} /> : null}
          </span>
          {tab.label}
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

function Sheet({ tab, look, id, onPick, onOpen, onPhoto }: { readonly tab: Tab; readonly look: string; readonly id: string; readonly onPick: (look: string) => void; readonly onOpen: (key: TabKey) => void; readonly onPhoto: () => void }): ReactElement {
  // Opening a tab brings what is worn now into view, however far down it is.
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
    <div ref={sheet} className="ch-sheet" role="tabpanel" id={`${id}-sheet`} aria-labelledby={`${id}-${tab.key}`}>
      {tab.key === 'start' ? <Starters look={look} onPick={onPick} onPhoto={onPhoto} /> : null}
      {tab.sections.map((section) => (
        <Group key={section.field} section={section} plain={section.label === tab.label} look={look} onPick={onPick} />
      ))}
      {tab.key === 'hair' && character.covered(picksOf(look)).hair ? <Covered onOpen={() => onOpen('headwear')} /> : null}
    </div>
  );
}

/**
 * The maker itself. `lead` is the way out without saving and `title` what stands between it and Save.
 * `onDone` runs once the character is saved, or at once when there was nothing to save.
 */
export function Maker({ player, title, lead, heading, onDone }: { readonly player: Player; readonly title: ReactNode; readonly lead: ReactNode; readonly heading?: Ref<HTMLHeadingElement>; readonly onDone: () => void }): ReactElement {
  const { refresh } = usePlayer();
  const handle = player.card.handle;
  const saved = player.card.look;
  const [steps, setSteps] = useState<Steps>(() => step([saved], draft(handle) ?? saved));
  const [at, setAt] = useState<TabKey>(player.characterMade ? 'hair' : 'start');
  const [busy, setBusy] = useState(false);
  const [cheer, setCheer] = useState(false);
  const [problem, setProblem] = useState('');
  const [posing, setPosing] = useState(false);
  const id = useId();
  const look = now(steps);
  const tab = TABS.find((t) => t.key === at)!;
  const finished = look === saved && player.characterMade;

  function go(next: Steps): void {
    setProblem('');
    setSteps(next);
    keep(handle, now(next) === saved ? null : now(next));
  }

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
    keep(handle, null);
    setCheer(true);
    await Promise.all([refresh(), wait(calm() ? 0 : CHEER_MS)]);
    onDone();
  }

  return (
    <div className="ch-maker" style={{ '--tile': tileOf(look) } as CSSProperties} {...(tab.near ? { 'data-near': '' } : {})}>
      <header className="ch-top">
        {lead}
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
      <Stage look={look} near={tab.near && !cheer} cheer={cheer} />
      <div className="ch-tools">
        <button type="button" className="ch-round" aria-label="Undo" disabled={busy || steps.length < 2} onClick={() => go(back(steps))}>
          <Sprite name="undo" size={20} />
        </button>
        <button type="button" className="ch-round" aria-label="Shuffle" disabled={busy} onClick={() => go(step(steps, character.shuffle(Math.random)))}>
          <Sprite name="dice" size={20} />
        </button>
      </div>
      {/* What is being saved is what is on the screen: nothing can be picked until the answer is back. */}
      <section className="ch-panel" aria-label="Choices" inert={busy}>
        {problem ? <Notice tone="bad">{problem}</Notice> : null}
        <Tabs look={look} at={at} id={id} onOpen={setAt} />
        <Sheet key={at} tab={tab} look={look} id={id} onPick={(next) => go(step(steps, next))} onOpen={setAt} onPhoto={() => setPosing(true)} />
      </section>
      {posing ? (
        <Selfie
          look={look}
          onClose={() => setPosing(false)}
          onPick={(next) => {
            // Their colors are on; the hair was a guess, so that is the tab to go on with.
            go(step(steps, next));
            setPosing(false);
            setAt('hair');
          }}
        />
      ) : null}
    </div>
  );
}
