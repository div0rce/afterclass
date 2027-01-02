'use client';

// apps/web — the guild pieces two pages share: the form a guild is founded and edited with (its
// emblem designer included) and the row a guild is listed as. Also the guild log's lines in words.
import { useState, type CSSProperties, type ReactElement } from 'react';
import Link from 'next/link';
import { platform } from '@quad/core';
import { useApi } from './api';
import { ItemArt, Sprite } from './pixels';
import { GuildEmblem, guildBanner, seg } from './social';

const { DEFAULT_GUILD_EMBLEM, GUILD_COLORS, GUILD_PATTERNS, GUILD_SHAPES, GUILD_UNLOCK_COLORS } = platform;

export const VISIBILITY: ReadonlyArray<{ readonly value: platform.GuildVisibility; readonly label: string; readonly detail: string; readonly short: string }> = [
  { value: 'public', label: 'Anyone can join', detail: 'Players walk straight in.', short: 'Open' },
  { value: 'request', label: 'Ask to join', detail: 'An officer approves each player.', short: 'Ask to join' },
  { value: 'invite', label: 'Invite only', detail: 'Hidden from the list. Members invite their friends.', short: 'Invite only' },
];

const COLOR_NAMES: Readonly<Record<string, string>> = {
  '#f7f4ea': 'Paper', '#0b0d1c': 'Ink', '#cc0033': 'Scarlet', '#ff4d8f': 'Pink', '#ff7a1a': 'Orange', '#ffd635': 'Gold',
  '#b6f03c': 'Lime', '#0fa697': 'Teal', '#51e9f4': 'Cyan', '#2743ff': 'Blue', '#c77dff': 'Violet', '#8a8fb5': 'Slate',
  ...Object.fromEntries(GUILD_UNLOCK_COLORS.map((u) => [u.color, u.name])),
};

export const colorName = (color: string): string => COLOR_NAMES[color] ?? color;

/** Every emblem color with the guild level that unlocks it (1 for the stock ones). */
export const SWATCHES = [...GUILD_COLORS.map((color) => ({ color, level: 1 })), ...GUILD_UNLOCK_COLORS];

export type Emblem = Pick<platform.GuildEmblem, 'shape' | 'fg' | 'bg' | 'pattern' | 'itemId' | 'art'>;

export interface GuildDraft {
  readonly name: string;
  readonly tag: string;
  readonly description: string;
  readonly visibility: platform.GuildVisibility;
  readonly emblem: Emblem;
}

export function draftOf(guild?: platform.GuildSummary): GuildDraft {
  const emblem = guild?.emblem ?? DEFAULT_GUILD_EMBLEM;
  return {
    name: guild?.name ?? '',
    tag: guild?.tag ?? '',
    description: guild?.description ?? '',
    visibility: guild?.visibility ?? 'public',
    emblem,
  };
}

function Swatches({ legend, value, other, level, onChange }: { readonly legend: string; readonly value: string; readonly other: string; readonly level: number; readonly onChange: (color: string) => void }): ReactElement {
  return (
    <fieldset className="ac-picker">
      <legend className="ac-legend">{legend}</legend>
      <div className="ac-swatches ac-swatches--colors">
        {SWATCHES.map(({ color, level: needs }) => {
          // The server refuses a locked color too; this only shows what the guild is working towards.
          const locked = needs > level && value !== color;
          const name = colorName(color);
          return (
            <label key={color} className={locked ? 'ac-pick ac-pick--locked' : 'ac-pick'} title={locked ? `${name}: unlocks at crew level ${needs}` : name}>
              {/* The two colors must differ, or the emblem would vanish into its banner. */}
              <input type="radio" name={legend} checked={value === color} disabled={other === color || locked} onChange={() => onChange(color)} />
              {/* The level is on the swatch itself: a title tooltip never shows on a phone. */}
              <span style={{ background: color }}>
                {locked ? (
                  <small className="ac-pick-lock" aria-hidden="true">
                    <Sprite name="lock" size={10} />L{needs}
                  </small>
                ) : null}
              </span>
              <span className="ac-sr">{locked ? `${name}, unlocks at crew level ${needs}` : name}</span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}

/** Design an emblem from the fixed shapes, colors and patterns: it can be loud, never offensive. */
export function EmblemPicker({
  value,
  onChange,
  owned = [],
  level = 1,
}: {
  readonly value: Emblem;
  readonly onChange: (emblem: Emblem) => void;
  /** The guild's level: colors above it show locked. */
  readonly level?: number;
  /** Emblems from the shop that the guild's owner holds: drawn in place of a shape. */
  readonly owned?: readonly platform.LockerItem[];
}): ReactElement {
  return (
    <div className="ac-stack">
      <div className="ac-emblem-preview" style={guildBanner(value)}>
        <GuildEmblem emblem={value} size={72} />
      </div>
      <fieldset className="ac-picker">
        <legend className="ac-legend">Emblem</legend>
        <div className="ac-swatches">
          {GUILD_SHAPES.map((shape) => (
            <label key={shape} className="ac-pick ac-pick--shape">
              {/* Back to a stock shape: the shop emblem comes off. */}
              <input type="radio" name="shape" checked={!value.itemId && value.shape === shape} onChange={() => onChange({ shape, fg: value.fg, bg: value.bg, pattern: value.pattern })} />
              <span>
                <Sprite name={shape} size={22} />
              </span>
              <span className="ac-sr">{shape}</span>
            </label>
          ))}
          {owned.map((item) => (
            <label key={item.id} className="ac-pick ac-pick--shape" title={item.name}>
              <input type="radio" name="shape" checked={value.itemId === item.id} onChange={() => onChange({ ...value, itemId: item.id, art: item.art })} />
              <span>
                <ItemArt art={item.art} />
              </span>
              <span className="ac-sr">{item.name}, from your locker</span>
            </label>
          ))}
        </div>
      </fieldset>
      <Swatches legend="Emblem color" value={value.fg} other={value.bg} level={level} onChange={(fg) => onChange({ ...value, fg })} />
      <Swatches legend="Banner color" value={value.bg} other={value.fg} level={level} onChange={(bg) => onChange({ ...value, bg })} />
      {level < 5 ? <p className="ac-hint">Locked colors show the crew level that unlocks them (L3, L5). They change how it looks, nothing else.</p> : null}
      <fieldset className="ac-picker">
        <legend className="ac-legend">Banner pattern</legend>
        <div className="ac-swatches">
          {GUILD_PATTERNS.map((pattern) => (
            <label key={pattern} className="ac-pick ac-pick--pattern">
              <input type="radio" name="pattern" checked={value.pattern === pattern} onChange={() => onChange({ ...value, pattern })} />
              <span style={guildBanner({ ...value, pattern })} />
              <span className="ac-sr">{pattern}</span>
            </label>
          ))}
        </div>
      </fieldset>
    </div>
  );
}

/**
 * The fields of a guild. `full` is the owner's form (name, tag, who can join); without it only what
 * an officer with the edit permission may change is shown (the words and the look).
 */
export function GuildFields({ draft, onChange, full, level = 1 }: { readonly draft: GuildDraft; readonly onChange: (draft: GuildDraft) => void; readonly full: boolean; readonly level?: number }): ReactElement {
  const [look, setLook] = useState(false);
  // Only the owner's own emblems can be flown (the server checks), so only the owner's form offers them.
  const locker = useApi<platform.LockerResponse>(full && look ? '/api/v1/locker' : null);
  return (
    <>
      {full ? (
        <div className="ac-name-tag">
          <label className="ac-field">
            <span>Name</span>
            <input className="ac-input" value={draft.name} onChange={(e) => onChange({ ...draft, name: e.target.value })} minLength={3} maxLength={32} required placeholder="Night Shift" />
          </label>
          <label className="ac-field">
            <span>Tag</span>
            <input
              className="ac-input"
              value={draft.tag}
              onChange={(e) => onChange({ ...draft, tag: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '') })}
              minLength={2}
              maxLength={5}
              required
              placeholder="NITE"
              autoCapitalize="characters"
              spellCheck={false}
            />
          </label>
          <p className="ac-hint">The tag sits next to every member’s name: 2 to 5 letters or numbers.</p>
        </div>
      ) : null}
      <label className="ac-field">
        <span>What you are about (optional)</span>
        <textarea className="ac-input" value={draft.description} onChange={(e) => onChange({ ...draft, description: e.target.value })} maxLength={200} />
      </label>
      {full ? (
        <fieldset className="ac-picker">
          <legend className="ac-legend">Who can join</legend>
          {VISIBILITY.map((v) => (
            <label key={v.value} className="ac-check">
              <input type="radio" name="visibility" checked={draft.visibility === v.value} onChange={() => onChange({ ...draft, visibility: v.value })} />
              <span>
                {v.label}
                <small>{v.detail}</small>
              </span>
            </label>
          ))}
        </fieldset>
      ) : null}
      {look ? (
        <>
          <EmblemPicker value={draft.emblem} onChange={(emblem) => onChange({ ...draft, emblem })} owned={locker.data?.items.emblem ?? []} level={level} />
          {full ? (
            <p className="ac-hint">
              Emblems you buy in the <Link href="/shop#crews">shop</Link> show up here.
            </p>
          ) : null}
        </>
      ) : (
        <div className="ac-look">
          <div className="ac-emblem-preview" style={guildBanner(draft.emblem)}>
            <GuildEmblem emblem={draft.emblem} size={56} />
          </div>
          <button type="button" className="ac-btn ac-btn--small ac-btn--quiet" onClick={() => setLook(true)}>
            Design the emblem
          </button>
        </div>
      )}
    </>
  );
}

/** A guild in a list: its colors, its name, how big and how well it is doing this week. */
/**
 * Why a pairing suggestion is on the list, in the counts the server stored (docs/PAIRING.md): days
 * both sides played in the look-back window, and games both played.
 */
export function overlapLine(o: { readonly sharedDays: number; readonly sharedGames: number }): string {
  if (o.sharedDays === 0) return 'No shared play days yet';
  const days = `${o.sharedDays} shared play ${o.sharedDays === 1 ? 'day' : 'days'}`;
  return o.sharedGames > 1 ? `${days} · ${o.sharedGames} shared games` : days;
}

/** The line under a suggestion list that says how it is ordered. */
export const overlapHint = (lookbackDays: number): string => `Ordered by days you both played in the last ${lookbackDays} days, then by games you both play.`;

export function GuildRow({ guild, note }: { readonly guild: platform.GuildSummary; readonly note?: string }): ReactElement {
  const open = VISIBILITY.find((v) => v.value === guild.visibility);
  return (
    <Link className="ac-row ac-guild-row" href={`/guilds/${seg(guild.slug)}`} style={{ '--guild': guild.emblem.bg } as CSSProperties}>
      <GuildEmblem emblem={guild.emblem} size={48} />
      <span className="ac-player-text">
        <span className="ac-player-name">
          <span>{guild.name}</span>
          {guild.tag ? <span className="ac-tag">{guild.tag}</span> : null}
        </span>
        <span className="ac-player-sub">
          {guild.members}/{guild.capacity} members · {guild.members >= guild.capacity ? 'Full' : (open?.short ?? '')}
        </span>
        {note ? <span className="ac-player-sub">{note}</span> : null}
      </span>
      <span className="ac-row-end ac-guild-score">
        <span className="ac-score">{guild.weekScore.toLocaleString('en-US')}</span>
        <span className="ac-dim ac-small">this week</span>
      </span>
    </Link>
  );
}

const weekOf = (at: string): string => new Date(at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });

/** Level, this week's challenge, the streak and the closed weeks: all from stored results, never estimated. */
export function GuildProgress({ progression: p }: { readonly progression: platform.GuildProgression }): ReactElement {
  const floor = platform.guildLevelXp(p.level);
  return (
    <div className="ac-stack">
      <div className="ac-level">
        <p>
          <strong>Level {p.level}</strong>
          <span className="ac-dim ac-small">
            {' '}
            {p.xp.toLocaleString('en-US')} / {p.nextLevelXp.toLocaleString('en-US')} xp
          </span>
        </p>
        <progress className="ac-meter" max={p.nextLevelXp - floor} value={p.xp - floor} aria-label={`Progress to level ${p.level + 1}`} />
      </div>
      <dl className="ac-stats ac-stats--wide ac-stats--three">
        <div>
          <dt>This week’s challenge</dt>
          <dd>
            {Math.min(p.challenge.members, p.challenge.target)}
            <small> of {p.challenge.target}</small>
            {p.challenge.met ? <span className="ac-tag">met</span> : null}
          </dd>
        </div>
        <div>
          <dt>Streak</dt>
          <dd>
            {p.streak}
            <small> {p.streak === 1 ? 'week' : 'weeks'}</small>
          </dd>
        </div>
        <div>
          <dt>Weekly podiums</dt>
          <dd>{p.podiums}</dd>
        </div>
      </dl>
      <p className="ac-hint">
        The challenge: {p.challenge.target} {p.challenge.target === 1 ? 'member scores' : 'members score'} this week. Each closed week adds its score to the crew’s xp. Levels unlock emblem colors and change nothing else.
      </p>
      {p.weeks.length > 0 ? (
        <details className="ac-fold">
          <summary>Past weeks ({p.weeks.length})</summary>
          <ul className="ac-rows">
            {p.weeks.map((w) => (
              <li key={w.weekStart} className="ac-row ac-row--line">
                <span className="ac-rank">#{w.rank}</span>
                <span className="ac-player-text">
                  <span className="ac-player-name">Week of {weekOf(w.weekStart)}</span>
                  <span className="ac-player-sub">{w.challengeMet ? 'Challenge met' : 'Challenge missed'}</span>
                </span>
                <span className="ac-row-end ac-score">{w.score.toLocaleString('en-US')}</span>
              </li>
            ))}
          </ul>
        </details>
      ) : (
        <p className="ac-hint">No closed weeks yet. The first one is stored when this week ends.</p>
      )}
    </div>
  );
}

/** A podium finish, in an event or a closed week. */
export function trophyLine(t: platform.GuildTrophy): { readonly title: string; readonly href?: string } {
  return t.kind === 'event' ? { title: t.title, href: `/events/${seg(t.event)}` } : { title: `Week of ${weekOf(t.at)}` };
}

/** One line of a guild's members-only log, in words. */
export function logLine(entry: platform.GuildLogEntry): string {
  const actor = entry.actor ? `@${entry.actor}` : 'Someone';
  const target = entry.target ? `@${entry.target}` : 'a player';
  switch (entry.type) {
    case 'created':
      return `${actor} started the crew`;
    case 'joined':
      return entry.actor && entry.target && entry.actor !== entry.target ? `${target} joined on ${actor}’s invitation` : `${target} joined`;
    case 'approved':
      return `${actor} let ${target} in`;
    case 'invited':
      return `${actor} invited ${target}`;
    case 'left':
      return `${actor} left`;
    case 'removed':
      return `${actor} removed ${target}`;
    case 'promoted':
      return `${actor} made ${target} an officer`;
    case 'demoted':
      return `${actor} made ${target} a member again`;
    case 'transferred':
      return `${actor} handed the crew to ${target}`;
    case 'edited':
      return `${actor} changed the crew`;
    case 'suspended':
      return 'A moderator suspended the crew';
    case 'restored':
      return 'A moderator restored the crew';
    case 'club_asked':
      return `${actor} asked staff to check this crew is real`;
    case 'club_marked':
      return 'Staff checked the crew is real';
    case 'club_refused':
      return 'Staff took the club mark off or could not confirm it';
    case 'door_on':
      return `${actor} opened the house’s door to players`;
    case 'door_off':
      return `${actor} shut the house’s door`;
    case 'event_posted':
      return `${actor} posted an event`;
    case 'event_cancelled':
      return `${actor} took an event down`;
    case 'member_carried_over':
      return `${target} came over from Quad’s crews`;
    case 'membership_kept_as_history':
      return `${target} was in this crew on Quad and moved on to another`;
    default:
      return entry.type;
  }
}
