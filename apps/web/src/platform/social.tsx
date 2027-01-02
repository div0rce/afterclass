'use client';

// apps/web — what the social rooms share: saying when something happened, doing something about a
// player or a guild, a row's menu, a confirmation, and a guild's emblem.
import { useEffect, useId, useRef, useState, type CSSProperties, type ReactElement, type ReactNode } from 'react';
import { platform } from '@quad/core';
import { api, type ApiResult } from './api';
import { Pixels, Sprite, patternStyle, type SpriteName } from './pixels';
import { Notice } from './ui';

const RELATIVE = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });
const DAY_MS = 86_400_000;

/** "just now", "5 minutes ago", "yesterday", then a date. */
export function timeAgo(iso: string, now: number = Date.now()): string {
  const seconds = Math.round((Date.parse(iso) - now) / 1000);
  const ago = Math.abs(seconds);
  if (ago < 60) return 'just now';
  if (ago < 3600) return RELATIVE.format(Math.trunc(seconds / 60), 'minute');
  if (ago < 86_400) return RELATIVE.format(Math.trunc(seconds / 3600), 'hour');
  if (ago < 7 * 86_400) return RELATIVE.format(Math.trunc(seconds / 86_400), 'day');
  return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

/** "Nov 2026" from a YYYY-MM-DD day. */
export function monthOf(day: string): string {
  return new Date(day).toLocaleDateString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' });
}

/** A day the server sent (YYYY-MM-DD, counted in UTC) as "today", "yesterday" or "Nov 28". */
export function dayLabel(day: string, now: number = Date.now()): string {
  const days = Math.round((Date.parse(new Date(now).toISOString().slice(0, 10)) - Date.parse(day)) / DAY_MS);
  if (days <= 0) return 'today';
  if (days === 1) return 'yesterday';
  return new Date(day).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC', ...(days > 300 ? { year: 'numeric' } : {}) });
}

/** 1st, 2nd, 3rd, 11th. */
export const ordinal = platform.ordinal;

export interface Said {
  readonly tone: 'good' | 'bad';
  readonly text: string;
}

/**
 * Do something on the server and report it: which control is busy (`busy` is the key you passed),
 * what to tell the player (`said`, shown for a few seconds), and a reload of whatever the page shows
 * once it worked. `done` is the good news, or a function of the answer when the answer decides it.
 */
export type Act = <T = unknown>(
  key: string,
  method: 'POST' | 'PATCH' | 'PUT' | 'DELETE',
  path: string,
  body?: unknown,
  done?: string | ((data: T | null) => string),
) => Promise<ApiResult<T>>;

export function useAct(after?: () => void | Promise<void>): { readonly busy: string | null; readonly said: Said | null; readonly act: Act } {
  const [busy, setBusy] = useState<string | null>(null);
  const [said, setSaid] = useState<Said | null>(null);
  useEffect(() => {
    if (!said) return undefined;
    const timer = setTimeout(() => setSaid(null), said.tone === 'bad' ? 7000 : 4500);
    return () => clearTimeout(timer);
  }, [said]);
  const act: Act = async (key, method, path, body, done) => {
    setBusy(key);
    const res = await api<never>(method, path, body);
    setBusy(null);
    const good = typeof done === 'function' ? done(res.data) : done;
    setSaid(res.ok ? (good ? { tone: 'good', text: good } : null) : { tone: 'bad', text: res.message });
    if (res.ok) await after?.();
    return res;
  };
  return { busy, said, act };
}

/** What just happened, floating above the tab bar so it shows wherever on the page the player is. */
export function Toast({ said }: { readonly said: Said | null }): ReactElement {
  return (
    <div className="ac-toast" aria-live="polite">
      {said ? <Notice tone={said.tone}>{said.text}</Notice> : null}
    </div>
  );
}

/** A path segment for a username or a guild's address. */
export const seg = encodeURIComponent;

/** The button that moves a friendship forward from wherever it stands. Friends get no button here. */
export function FriendButton({
  handle,
  relation,
  act,
  busy,
  small = false,
}: {
  readonly handle: string;
  readonly relation: platform.Relation;
  readonly act: Act;
  readonly busy: string | null;
  readonly small?: boolean;
}): ReactElement | null {
  const size = small ? ' ac-btn--small' : '';
  const waiting = busy !== null;
  // In a row the button says one word on a phone; its full name is always there for a screen reader.
  const say = (word: string, rest: string): ReactElement => <span>{word}{small ? <span className="ac-wide">{rest}</span> : rest}</span>;
  if (relation === 'none') {
    return (
      <button
        type="button"
        className={`ac-btn${size}`}
        disabled={waiting}
        aria-label={`Add @${handle} as a friend`}
        onClick={() =>
          void act<{ status: string }>('add:' + handle, 'POST', '/api/v1/friends/requests', { handle }, (data) =>
            data?.status === 'friends' ? `You and @${handle} are friends.` : `Request sent to @${handle}.`,
          )
        }
      >
        <Sprite name="plus" size={14} />
        {say('Add', ' friend')}
      </button>
    );
  }
  if (relation === 'outgoing') {
    return (
      <button
        type="button"
        className={`ac-btn ac-btn--quiet${size}`}
        disabled={waiting}
        aria-label={`Cancel your request to @${handle}`}
        onClick={() => void act('cancel:' + handle, 'DELETE', `/api/v1/friends/requests/${seg(handle)}`, undefined, 'Request cancelled.')}
      >
        {say('Cancel', ' request')}
      </button>
    );
  }
  if (relation === 'incoming') {
    return (
      <>
        <button
          type="button"
          className={`ac-btn${size}`}
          disabled={waiting}
          aria-label={`Accept @${handle} as a friend`}
          onClick={() => void act('accept:' + handle, 'POST', `/api/v1/friends/requests/${seg(handle)}/accept`, undefined, `You and @${handle} are friends.`)}
        >
          Accept
        </button>
        <button
          type="button"
          className={`ac-btn ac-btn--quiet${size}`}
          disabled={waiting}
          aria-label={`Decline the request from @${handle}`}
          onClick={() => void act('decline:' + handle, 'DELETE', `/api/v1/friends/requests/${seg(handle)}`)}
        >
          Decline
        </button>
      </>
    );
  }
  return null;
}

/**
 * The "more" menu on a row or a profile: a native popover, so Escape and a tap outside close it.
 * On a phone it rises from the bottom; on a wider screen it opens under its button.
 */
export function Menu({ label, icon, children }: { readonly label: string; /** Drawn on the button in place of the three dots. */ readonly icon?: SpriteName; readonly children: ReactNode }): ReactElement {
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button ref={button} type="button" className="ac-more" popoverTarget={id} aria-label={label}>
        {icon ? (
          <Sprite name={icon} size={20} />
        ) : (
          <svg width="18" height="18" viewBox="0 0 9 9" shapeRendering="crispEdges" aria-hidden="true">
            <path d="M0 3h2v2H0zM3.5 3h2v2h-2zM7 3h2v2H7z" fill="currentColor" />
          </svg>
        )}
      </button>
      <div
        id={id}
        popover="auto"
        className="ac-menu ac-menu--more"
        onBeforeToggle={(event) => {
          const menu = event.currentTarget;
          const at = button.current?.getBoundingClientRect();
          if (!at || event.newState !== 'open') return;
          // On a phone the stylesheet makes it a sheet; anything set here earlier must not fight that.
          const wide = window.matchMedia('(min-width: 860px)').matches;
          // Hung from the button's right edge; above it when the button sits low on the screen.
          const below = at.bottom < window.innerHeight * 0.62;
          menu.style.right = wide ? `${Math.max(12, window.innerWidth - at.right)}px` : '';
          menu.style.top = !wide ? '' : below ? `${at.bottom + 8}px` : 'auto';
          menu.style.bottom = !wide ? '' : below ? 'auto' : `${window.innerHeight - at.top + 8}px`;
        }}
        onClick={(event) => {
          if ((event.target as HTMLElement).closest('button, a')) event.currentTarget.hidePopover();
        }}
      >
        <p className="ac-menu-title">{label}</p>
        {children}
      </div>
    </>
  );
}

export function MenuItem({ icon, tone, onClick, children }: { readonly icon?: Parameters<typeof Sprite>[0]['name']; readonly tone?: 'bad'; readonly onClick: () => void; readonly children: ReactNode }): ReactElement {
  return (
    <button type="button" className={tone === 'bad' ? 'ac-menu-out ac-menu-item ac-menu-item--bad' : 'ac-menu-out ac-menu-item'} onClick={onClick}>
      {icon ? <Sprite name={icon} size={18} /> : null}
      {children}
    </button>
  );
}

export interface Question {
  readonly title: string;
  readonly body?: ReactNode;
  /** The button that goes ahead, named for what it does ("Remove friend"). */
  readonly action: string;
  readonly tone?: 'bad';
  readonly run: () => unknown;
}

/** Ask before something that is hard to take back. Render `dialog` once; call `ask` from anywhere. */
export function useConfirm(): { readonly ask: (question: Question) => void; readonly dialog: ReactElement } {
  const [question, setQuestion] = useState<Question | null>(null);
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (question && !ref.current?.open) ref.current?.showModal();
  }, [question]);
  const dialog = (
    <dialog ref={ref} className="ac-dialog" onClose={() => setQuestion(null)}>
      {question ? (
        <div>
          <h2>{question.title}</h2>
          {question.body ? <p className="ac-dim">{question.body}</p> : null}
          <div className="ac-actions">
            <button
              type="button"
              className={question.tone === 'bad' ? 'ac-btn ac-btn--bad' : 'ac-btn'}
              onClick={() => {
                ref.current?.close();
                void question.run();
              }}
            >
              {question.action}
            </button>
            <button type="button" className="ac-btn ac-btn--quiet" onClick={() => ref.current?.close()}>
              Cancel
            </button>
          </div>
        </div>
      ) : null}
    </dialog>
  );
  return { ask: setQuestion, dialog };
}

/** What can be wrong, in the order it is offered. */
export const REASONS: ReadonlyArray<readonly [platform.ReportReason, string]> = [
  ['name', 'Their name'],
  ['abuse', 'Harassment or hate'],
  ['impersonation', 'Pretending to be someone else'],
  ['spam', 'Spam'],
  ['copyright', "Uses someone else's work"],
  ['other', 'Something else'],
];

/** Report a player or a guild to the moderators. */
export function useReport(): { readonly report: (targetType: platform.ReportTarget, target: string, label: string) => void; readonly dialog: ReactElement } {
  const [target, setTarget] = useState<{ type: platform.ReportTarget; id: string; label: string } | null>(null);
  const [reason, setReason] = useState<platform.ReportReason>('abuse');
  const [note, setNote] = useState('');
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | string>('idle');
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (target && !ref.current?.open) ref.current?.showModal();
  }, [target]);
  async function send(): Promise<void> {
    if (!target) return;
    setState('sending');
    const command: platform.ReportContentCommand = { targetType: target.type, target: target.id, reason, ...(note.trim() ? { note: note.trim() } : {}) };
    const res = await api('POST', '/api/v1/reports/content', command);
    setState(res.ok ? 'sent' : res.message);
  }
  // A shop item has a name too, but its drawing is what gets reported; only people and guilds offer it.
  const reasons = target?.type === 'item' ? REASONS.filter(([value]) => value !== 'name') : REASONS;
  const dialog = (
    <dialog
      ref={ref}
      className="ac-dialog"
      onClose={() => {
        setTarget(null);
        setState('idle');
        setNote('');
        setReason('abuse');
      }}
    >
      {target ? (
        state === 'sent' ? (
          <div>
            <h2>Report sent</h2>
            <p className="ac-dim">A moderator will look at {target.label}. They are not told who reported them.</p>
            <div className="ac-actions">
              <button type="button" className="ac-btn" onClick={() => ref.current?.close()}>
                Done
              </button>
            </div>
          </div>
        ) : (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void send();
            }}
          >
            <h2>Report {target.label}</h2>
            <fieldset className="ac-reasons">
              <legend className="ac-legend">What is wrong?</legend>
              {reasons.map(([value, label]) => (
                <label key={value} className="ac-check">
                  <input type="radio" name="reason" checked={reason === value} onChange={() => setReason(value)} />
                  <span>{label}</span>
                </label>
              ))}
            </fieldset>
            <label className="ac-field">
              <span>Anything a moderator should know (optional)</span>
              <textarea className="ac-input" value={note} onChange={(event) => setNote(event.target.value)} maxLength={500} />
            </label>
            {state !== 'idle' && state !== 'sending' ? <Notice tone="bad">{state}</Notice> : null}
            <div className="ac-actions">
              <button type="submit" className="ac-btn" disabled={state === 'sending'}>
                {state === 'sending' ? 'Sending…' : 'Send report'}
              </button>
              <button type="button" className="ac-btn ac-btn--quiet" onClick={() => ref.current?.close()}>
                Cancel
              </button>
            </div>
          </form>
        )
      ) : null}
    </dialog>
  );
  return { report: (type, id, label) => setTarget({ type, id, label }), dialog };
}

// ---- Guild colors ------------------------------------------------------------------------------------

/** The guild's banner: its pattern in its own color, toned so a name set on top still reads. */
export function guildBanner(emblem: platform.GuildEmblem): CSSProperties {
  return patternStyle({ type: 'pattern', pattern: emblem.pattern, colors: [emblem.bg, `color-mix(in srgb, ${emblem.bg} 74%, ${emblem.fg})`, emblem.fg] });
}

function luma(hex: string): number {
  const n = parseInt(hex.slice(1), 16);
  return 0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255);
}

/** Black or paper, whichever reads on a color. */
export function inkOn(hex: string): string {
  return luma(hex) > 150 ? '#0b0d1c' : '#f7f4ea';
}

/** A color fit to light a button on the night background: itself, unless it is nearly as dark. */
export function lit(hex: string, otherwise = '#f7f4ea'): string {
  return /^#[0-9a-f]{6}$/i.test(hex) && luma(hex) >= 60 ? hex : otherwise;
}

export function GuildEmblem({ emblem, size = 56 }: { readonly emblem: platform.GuildEmblem; readonly size?: number }): ReactElement {
  return (
    <span className="ac-emblem" style={{ '--size': `${size}px`, background: emblem.bg, color: emblem.fg } as CSSProperties} aria-hidden="true">
      {emblem.art?.type === 'pixels' ? <Pixels art={emblem.art} /> : <Sprite name={emblem.shape} size="62%" />}
    </span>
  );
}
