'use client';

// apps/web — editing your profile in place (docs/PROFILES.md §5): your name, the line about you, and its
// look (§5b): a color and the cut of the card. The tray opens in the card it edits, so every word and every
// pick is seen the way others will see it before it is kept. The name and the line are anyone's; keeping a
// look is Afterclass+'s, and the server decides that (PATCH /api/v1/account answers 403 plus_required).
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

/** What is being tried on in the tray: the words as typed, and the look. */
export interface ProfileDraft {
  readonly displayName: string;
  readonly bio: string;
  readonly look: platform.ProfileLook;
}

export const draftOf = (profile: platform.PlayerProfile): ProfileDraft => ({ displayName: profile.card.displayName ?? '', bio: profile.bio ?? '', look: profile.look ?? {} });

/** The card as it will stand with the draft kept. An emptied name goes back to the username, an emptied line away. */
export function withDraft(profile: platform.PlayerProfile, draft: ProfileDraft | null): platform.PlayerProfile {
  if (!draft) return profile;
  const { displayName: _name, ...card } = profile.card;
  const { bio: _bio, look: _look, ...rest } = profile;
  const name = draft.displayName.trim();
  const bio = draft.bio.trim();
  return { ...rest, card: { ...card, ...(name ? { displayName: name } : {}) }, ...(bio ? { bio } : {}), look: draft.look };
}

/** What a save sends: the words always, the look only from someone who may keep one. */
export const draftBody = (draft: ProfileDraft, member: boolean): platform.UpdateAccountCommand => ({ displayName: draft.displayName.trim(), bio: draft.bio.trim(), ...(member ? lookBody(draft.look) : {}) });

const BIO = 160;

/**
 * The tray under your own name. `draft` is what the card shows now; every change goes to `onTry`. Anyone
 * saves their words; a color or a cut someone without Afterclass+ tries on shows the way there.
 */
export function EditTray({
  draft,
  own,
  plus,
  onTry,
  onSaved,
  onClose,
}: {
  readonly draft: ProfileDraft;
  /** The color the page has with no look. */
  readonly own: string;
  readonly plus: boolean;
  readonly onTry: (draft: ProfileDraft) => void;
  readonly onSaved: () => void;
  readonly onClose: () => void;
}): ReactElement {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The server's word that this account is not a subscriber, should the page's copy of it be stale.
  const [refused, setRefused] = useState(false);
  const { look } = draft;
  const change = (next: Partial<ProfileDraft>): void => {
    setError(null);
    onTry({ ...draft, ...next });
  };
  const pick = (next: platform.ProfileLook): void => change({ look: next });
  const member = plus && !refused;
  async function save(): Promise<void> {
    setBusy(true);
    const res = await api('PATCH', '/api/v1/account', draftBody(draft, member));
    setBusy(false);
    if (res.ok) return onSaved();
    if (res.status === 403 && member) return setRefused(true);
    setError(res.message);
  }

  return (
    <form
      className="pc-edit"
      aria-label="Edit your profile"
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <label className="pc-edit-field">
        <span>Name</span>
        <input className="ac-input" value={draft.displayName} maxLength={40} autoComplete="off" disabled={busy} onChange={(e) => change({ displayName: e.target.value })} />
      </label>
      <label className="pc-edit-field">
        <span>
          About you <span aria-hidden="true">{BIO - draft.bio.length}</span>
        </span>
        <textarea className="ac-input" rows={3} value={draft.bio} maxLength={BIO} disabled={busy} onChange={(e) => change({ bio: e.target.value })} />
      </label>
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
      {!member && (look.color || look.card) ? (
        <Link className="ac-btn pf-plus-key" href="/plus">
          <Sprite name="plus" size={16} /> Keep this look with Afterclass+
        </Link>
      ) : null}
      <div className="pf-tray-keys">
        <button type="submit" className="ac-btn" disabled={busy}>
          {busy ? 'Saving…' : 'Save'}
        </button>
        <button type="button" className="ac-btn ac-btn--quiet" disabled={busy} onClick={onClose}>
          Cancel
        </button>
      </div>
    </form>
  );
}
