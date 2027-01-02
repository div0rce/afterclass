// apps/web — who stands on the arcade's stage and what they say there (docs/FRONTEND.md §9i, ADR-0066).
// A rule with no drawing in it, so the page, its tests and the iPhone app (Rules/Lineup.swift, `StageStand`)
// work one answer out of the same facts. The server still decides the note (POST /api/v1/next, ADR-0021);
// this only says where it is shown.
import type { platform } from '@quad/core';

/** Who is playing, as far as the page knows: signed in, signed out, or not heard yet. */
export type Who = 'in' | 'out' | 'loading';

/** The notes a character says for themselves. A sponsor's line is never one: it keeps its labelled ticket. */
export type Said = Exclude<platform.NextCard, { readonly kind: 'sponsor_offer' }>;

export interface Stand {
  /**
   * On the stage: the player's own character, the grey stand-in of a visitor, or `wait`, the place kept
   * while a returning player's account is read, so nobody is shown a stranger first. Null: no stage.
   */
  readonly figure: 'you' | 'nobody' | 'wait' | null;
  /** The note the character says from the stage. Null: they idle. */
  readonly says: Said | null;
  /**
   * What stands off the stage: a sponsor's ticket over it, the places of Quad Pulse by it (each its own
   * link, ADR-0022), or the whole band where no game is on a stage to say it from.
   */
  readonly off: 'ticket' | 'places' | 'band' | null;
}

/** Quad Pulse's places: only a territory note that lists some. */
export function placesOf(card: platform.NextCard | null): platform.PulseCard | null {
  return card?.kind === 'territory' && card.pulse && card.pulse.regions.length > 0 ? card.pulse : null;
}

/** A note that can be shown: one about Quad needs Quad's address to send the player to. */
function shown(card: platform.NextCard | null, quad: boolean): platform.NextCard | null {
  if (!card) return null;
  return (card.kind === 'play_quad' || card.kind === 'territory') && !quad ? null : card;
}

export function stand({
  stage,
  who,
  hint = false,
  card,
  quad,
}: {
  /** A game is on the stage this week. */
  readonly stage: boolean;
  readonly who: Who;
  /** The request came with a session, so a player is likely on their way in. */
  readonly hint?: boolean;
  /** The server's note for this visit. Only a signed-in player has one. */
  readonly card: platform.NextCard | null;
  /** Quad can be played, so a note about it has somewhere to go. */
  readonly quad: boolean;
}): Stand {
  const note = who === 'in' ? shown(card, quad) : null;
  if (!stage) return { figure: null, says: null, off: note ? (note.kind === 'sponsor_offer' ? 'ticket' : 'band') : null };
  const figure = who === 'in' ? 'you' : who === 'out' || !hint ? 'nobody' : 'wait';
  if (!note) return { figure, says: null, off: null };
  if (note.kind === 'sponsor_offer') return { figure, says: null, off: 'ticket' };
  return { figure, says: note, off: placesOf(note) ? 'places' : null };
}
