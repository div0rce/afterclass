'use client';

// apps/web — the guild pieces two pages share: the form a guild is founded and edited with (its
// emblem designer included) and the row a guild is listed as. Also the guild log's lines in words.
import { useState, type CSSProperties, type ReactElement } from 'react';
import Link from 'next/link';
import { platform } from '@quad/core';
import { useApi } from './api';
import { ItemArt, Sprite } from './pixels';
import { GuildEmblem, guildBanner, seg } from './social';

const { DEFAULT_GUILD_EMBLEM, GUILD_COLORS, GUILD_PATTERNS, GUILD_SHAPES } = platform;

export const VISIBILITY: ReadonlyArray<{ readonly value: platform.GuildVisibility; readonly label: string; readonly detail: string; readonly short: string }> = [
  { value: 'public', label: 'Anyone can join', detail: 'Players walk straight in.', short: 'Open' },
  { value: 'request', label: 'Ask to join', detail: 'An officer approves each player.', short: 'Ask to join' },
  { value: 'invite', label: 'Invite only', detail: 'Hidden from the list. Members invite their friends.', short: 'Invite only' },
];

const COLOR_NAMES: Readonly<Record<string, string>> = {
  '#f7f4ea': 'Paper', '#0b0d1c': 'Ink', '#cc0033': 'Scarlet', '#ff4d8f': 'Pink', '#ff7a1a': 'Orange', '#ffd635': 'Gold',
  '#b6f03c': 'Lime', '#0fa697': 'Teal', '#51e9f4': 'Cyan', '#2743ff': 'Blue', '#c77dff': 'Violet', '#8a8fb5': 'Slate',
};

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

function Swatches({ legend, value, other, onChange }: { readonly legend: string; readonly value: string; readonly other: string; readonly onChange: (color: string) => void }): ReactElement {
  return (
    <fieldset className="ac-picker">
      <legend className="ac-legend">{legend}</legend>
      <div className="ac-swatches">
        {GUILD_COLORS.map((color) => (
          <label key={color} className="ac-pick" title={COLOR_NAMES[color]}>
            {/* The two colors must differ, or the emblem would vanish into its banner. */}
            <input type="radio" name={legend} checked={value === color} disabled={other === color} onChange={() => onChange(color)} />
            <span style={{ background: color }} />
            <span className="ac-sr">{COLOR_NAMES[color] ?? color}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** Design an emblem from the fixed shapes, colors and patterns: it can be loud, never offensive. */
export function EmblemPicker({
  value,
  onChange,
  owned = [],
}: {
  readonly value: Emblem;
  readonly onChange: (emblem: Emblem) => void;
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
      <Swatches legend="Emblem color" value={value.fg} other={value.bg} onChange={(fg) => onChange({ ...value, fg })} />
      <Swatches legend="Banner color" value={value.bg} other={value.fg} onChange={(bg) => onChange({ ...value, bg })} />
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
export function GuildFields({ draft, onChange, full }: { readonly draft: GuildDraft; readonly onChange: (draft: GuildDraft) => void; readonly full: boolean }): ReactElement {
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
          <EmblemPicker value={draft.emblem} onChange={(emblem) => onChange({ ...draft, emblem })} owned={locker.data?.items.emblem ?? []} />
          {full ? (
            <p className="ac-hint">
              Emblems you buy in the <Link href="/shop">shop</Link> show up here.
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
export function GuildRow({ guild }: { readonly guild: platform.GuildSummary }): ReactElement {
  const open = VISIBILITY.find((v) => v.value === guild.visibility);
  return (
    <Link className="ac-row ac-guild-row" href={`/guilds/${seg(guild.slug)}`} style={{ '--guild': guild.emblem.bg } as CSSProperties}>
      <GuildEmblem emblem={guild.emblem} size={48} />
      <span className="ac-player-text">
        <span className="ac-player-name">
          {guild.name}
          {guild.tag ? <span className="ac-tag">{guild.tag}</span> : null}
        </span>
        <span className="ac-player-sub">
          {guild.members}/{guild.capacity} members · {guild.members >= guild.capacity ? 'Full' : (open?.short ?? '')}
        </span>
      </span>
      <span className="ac-row-end ac-guild-score">
        <span className="ac-score">{guild.weekScore.toLocaleString('en-US')}</span>
        <span className="ac-dim ac-small">this week</span>
      </span>
    </Link>
  );
}

/** One line of a guild's members-only log, in words. */
export function logLine(entry: platform.GuildLogEntry): string {
  const actor = entry.actor ? `@${entry.actor}` : 'Someone';
  const target = entry.target ? `@${entry.target}` : 'a player';
  switch (entry.type) {
    case 'created':
      return `${actor} started the guild`;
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
      return `${actor} handed the guild to ${target}`;
    case 'edited':
      return `${actor} changed the guild`;
    case 'suspended':
      return 'A moderator suspended the guild';
    case 'restored':
      return 'A moderator restored the guild';
    case 'member_carried_over':
      return `${target} came over from Quad’s guilds`;
    case 'membership_kept_as_history':
      return `${target} was in this guild on Quad and moved on to another`;
    default:
      return entry.type;
  }
}
