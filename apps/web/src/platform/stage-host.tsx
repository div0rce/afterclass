'use client';

// apps/web — the character on the arcade's stage (docs/FRONTEND.md §9i, ADR-0066). They stand on the
// week's game's card always: the player's own character, or a grey stand-in for a visitor. With nothing
// to say they idle, and blink. The server's note for this visit (ADR-0021) is theirs to say, in a bubble
// beside them that is the key. on-stage.ts says who stands and what is said; next-card.tsx words it and
// draws what stays off the stage.
import './on-stage.css';
import { useState, type CSSProperties, type ReactElement } from 'react';
import { NobodyWhole, Whole } from './character';
import { followsLink, noteOf, useNext, type Note } from './next-card';
import type { Stand } from './on-stage';
import { BLINK } from './regulars';

/** The figure: whole, on the card's edge. A link only with somewhere to go, and never a second stop for a keyboard. */
function You({ figure, look, note }: { readonly figure: NonNullable<Stand['figure']>; readonly look: string | null; readonly note: Note | null }): ReactElement {
  const drawn =
    figure === 'you' && look ? (
      <>
        <Whole look={look} {...(note?.over ? { over: note.over } : {})} className="os-whole" />
        {/* Pressed, they are back to their own face. With their own face on, they blink. */}
        {note?.over ? note.href ? <Whole look={look} className="os-whole os-glad" /> : null : <Whole look={look} over={BLINK} className="os-whole os-blink" />}
      </>
    ) : figure === 'wait' ? null : (
      // A visitor, or a player whose own character could not be read: somebody stands there all the same.
      <NobodyWhole className="os-whole" />
    );
  return note?.href ? (
    <a className="os-you" href={note.href} tabIndex={-1} aria-hidden="true">
      {drawn}
    </a>
  ) : (
    <span className="os-you" aria-hidden="true">
      {drawn}
    </span>
  );
}

/** The stage's character for a stand already worked out. Null without a stage. */
export function StageHostView({
  stand,
  look,
  quadUrl,
  quadOnTop = false,
  arriving = false,
  rose = false,
  onAct,
}: {
  readonly stand: Stand;
  /** The player's own character. A visitor has none. */
  readonly look: string | null;
  readonly quadUrl: string | null;
  readonly quadOnTop?: boolean;
  /** The note came after the page did: the bubble opens its own room. */
  readonly arriving?: boolean;
  /** The character came after the page did: they come up from behind the card. */
  readonly rose?: boolean;
  readonly onAct?: () => void;
}): ReactElement | null {
  const { figure, says } = stand;
  if (!figure) return null;
  const note = says && look ? noteOf(says, { quadUrl, quadOnTop }) : null;
  // Any link here counts as following the note: the bubble, or the character pressed instead.
  const acted = (e: { type: string; button: number; target: EventTarget | null }): void => {
    if (onAct && followsLink(e)) onAct();
  };
  const key = note?.go ? <span className="os-go">{note.go}</span> : null;
  const inside = note ? (
    <>
      {/* A game's key comes first: on a phone it stands beside the game's name, over its line (on-stage.css). */}
      {note.game ? key : null}
      {note.picture}
      <span className="os-text">{note.words}</span>
      {note.game ? null : key}
    </>
  ) : null;
  return (
    <div
      className="os-host"
      data-figure={figure}
      data-says={note && says ? says.kind : undefined}
      data-rose={rose || undefined}
      {...(note?.color ? { style: { '--note': note.color } as CSSProperties } : {})}
      onClickCapture={acted}
      onAuxClickCapture={acted}
    >
      <You figure={figure} look={look} note={note} />
      {note ? (
        <aside className="os-note" aria-label="What next" data-arriving={arriving || undefined}>
          <div className="os-note-in">
            {note.href ? (
              <a className="os-say" href={note.href}>
                {inside}
              </a>
            ) : (
              <div className="os-say">{inside}</div>
            )}
            {note.fine ? <p className="os-fine">{note.fine}</p> : null}
          </div>
        </aside>
      ) : null}
    </div>
  );
}

/** The character on this page's stage, as the page's one note has it (next-card.tsx, NextProvider). */
export function StageHost(): ReactElement | null {
  const { stand, look, quadUrl, quadOnTop, arriving, act } = useNext();
  // A place kept while the account was read: whoever takes it comes up from behind the card.
  const [waited] = useState(stand.figure === 'wait');
  return <StageHostView stand={stand} look={look} quadUrl={quadUrl} quadOnTop={quadOnTop} arriving={arriving} rose={waited && stand.figure !== 'wait'} onAct={act} />;
}
