'use client';

// apps/web — the look of a profile page (docs/PROFILES.md §5b): its color and the cut of its card.
// Anyone can try one on their own page; keeping it is Afterclass+'s, and the server decides that
// (PATCH /api/v1/account answers 403 plus_required). The tray opens in the page, under the card it
// paints, so every pick is seen on the real thing before it is kept.
import './profile-look.css';
import { useState, type CSSProperties, type ReactElement } from 'react';
import Link from 'next/link';
import { platform } from '@quad/core';
import { api } from './api';
import { Sprite } from './pixels';
import { Notice } from './ui';

const { PROFILE_CARDS, PROFILE_COLORS } = platform;

export const COLOR_NAME: Record<platform.ProfileColor, string> = {
  ticket: 'Ticket gold', ice: 'Ice', rose: 'Rose', cobalt: 'Cobalt', teal: 'Teal', ember: 'Ember',
  mint: 'Mint', red: 'Red', grape: 'Grape', lime: 'Lime', paper: 'Paper',
};
export const CARD_NAME: Record<platform.ProfileCard, string> = { ticket: 'Ticket stub', photo: 'Photo corners', marquee: 'Marquee' };

/** The page's color: the look's when one is picked, otherwise the player's own. */
export function lookAccent(look: platform.ProfileLook | undefined, own: string): string {
  return look?.color ? PROFILE_COLORS[look.color] : own;
}

/** The same look, or none, as the body of a save: what is not picked is taken off. */
export const lookBody = (look: platform.ProfileLook): { look: platform.ProfileLookPatch } => ({ look: { color: look.color ?? null, card: look.card ?? null } });

/**
 * The tray of colors and cuts under your own card. `look` is what the page shows now; every pick goes
 * to `onTry`. A subscriber saves; anyone else is shown the way to Afterclass+, whose page has the price.
 */
export function LookTray({
  look,
  own,
  plus,
  onTry,
  onSaved,
  onClose,
}: {
  readonly look: platform.ProfileLook;
  /** The color the page has with no look. */
  readonly own: string;
  readonly plus: boolean;
  readonly onTry: (look: platform.ProfileLook) => void;
  readonly onSaved: () => void;
  readonly onClose: () => void;
}): ReactElement {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The server's word that this account is not a subscriber, should the page's copy of it be stale.
  const [refused, setRefused] = useState(false);
  const pick = (next: platform.ProfileLook): void => {
    setError(null);
    onTry(next);
  };
  async function save(): Promise<void> {
    setBusy(true);
    const res = await api('PATCH', '/api/v1/account', lookBody(look));
    setBusy(false);
    if (res.ok) return onSaved();
    if (res.status === 403) return setRefused(true);
    setError(res.message);
  }

  const member = plus && !refused;
  return (
    <section className="ac-card pf-tray" aria-label="Style your profile">
      {/* Real radio buttons: the arrow keys move the pick. They rest while a save is on its way, so what is
          kept is what is on screen. */}
      <fieldset className="pf-swatches" aria-label="Color" disabled={busy}>
        <input type="radio" name="pf-color" checked={!look.color} aria-label="Your own color" className="pf-swatch pf-swatch--own" style={{ '--pf-c': own } as CSSProperties} onChange={() => pick(look.card ? { card: look.card } : {})} />
        {(Object.keys(PROFILE_COLORS) as platform.ProfileColor[]).map((color) => (
          <input
            key={color}
            type="radio"
            name="pf-color"
            checked={look.color === color}
            aria-label={COLOR_NAME[color]}
            className="pf-swatch"
            style={{ '--pf-c': PROFILE_COLORS[color] } as CSSProperties}
            onChange={() => pick({ ...look, color })}
          />
        ))}
      </fieldset>
      <fieldset className="pf-cuts" aria-label="Card" disabled={busy}>
        <span className="pf-cut">
          <input type="radio" name="pf-card" checked={!look.card} aria-label="Plain" onChange={() => pick(look.color ? { color: look.color } : {})} />
          <span className="pf-cut-art" />
        </span>
        {PROFILE_CARDS.map((card) => (
          <span key={card} className="pf-cut">
            <input type="radio" name="pf-card" checked={look.card === card} aria-label={CARD_NAME[card]} onChange={() => pick({ ...look, card })} />
            <span className="pf-cut-art" data-card={card} />
          </span>
        ))}
      </fieldset>
      {error ? <Notice tone="bad">{error}</Notice> : null}
      <div className="pf-tray-keys">
        {member ? (
          <button type="button" className="ac-btn" disabled={busy} onClick={() => void save()}>
            {busy ? 'Saving…' : 'Save'}
          </button>
        ) : (
          <Link className="ac-btn pf-plus-key" href="/plus">
            <Sprite name="plus" size={16} /> Keep it with Afterclass+
          </Link>
        )}
        <button type="button" className="ac-btn ac-btn--quiet" disabled={busy} onClick={onClose}>
          {member ? 'Cancel' : 'Close'}
        </button>
      </div>
    </section>
  );
}
