// apps/web — a player's character, drawn (docs/CHARACTER.md §3). The art and the rules are in @quad/core
// `character`; this file only turns a look into SVG. A picture is worked out once per look and kept, so a
// board of fifty players, or one player on ten screens, costs one drawing each.
import type { ReactElement } from 'react';
import { character } from '@quad/core';

/** Changes laid over a look for one picture: a frown for the one who lost, closed eyes for a blink. */
export type Over = Partial<Record<character.Field, number>>;
type Kind = 'icon' | 'big' | 'room';
interface Drawn {
  readonly w: number;
  readonly h: number;
  readonly paths: readonly { readonly fill: string; readonly d: string }[];
}

/**
 * A look as picks. A page a little older than the server can meet a pick it has no art for: that player
 * is drawn as a starting character until the page is reloaded, never as nothing.
 */
export function picksOf(look: string): character.Picks {
  return character.parse(look) ?? character.parse(character.STARTERS[0]!)!;
}

const kept = new Map<string, Drawn>();
/** Enough for a full board and a maker's whole tab; then the map starts over. */
const KEEP = 600;

function drawn(kind: Kind, look: string, over?: Over): Drawn {
  const key = `${kind}${look}${over ? JSON.stringify(over) : ''}`;
  const known = kept.get(key);
  if (known) return known;
  const picks = over ? { ...picksOf(look), ...over } : picksOf(look);
  const picture = kind === 'icon' ? character.icon(picks) : character.figure(picks, kind);
  const made = { w: picture.w, h: picture.h, paths: character.paths(picture) };
  if (kept.size >= KEEP) kept.clear();
  kept.set(key, made);
  return made;
}

const Cells = ({ of }: { readonly of: Drawn }): ReactElement => (
  <>
    {of.paths.map(({ fill, d }) => (
      <path key={fill} d={d} fill={fill} />
    ))}
  </>
);

/** Part of a picture, in its own cells: x, y, width, height. */
export type Crop = readonly [number, number, number, number];

function Picture({ of, crop, className }: { readonly of: Drawn; readonly crop?: Crop | undefined; readonly className?: string | undefined }): ReactElement {
  return (
    <svg className={className ? `ac-pixels ${className}` : 'ac-pixels'} viewBox={(crop ?? [0, 0, of.w, of.h]).join(' ')} shapeRendering="crispEdges" aria-hidden="true" focusable="false">
      <Cells of={of} />
    </svg>
  );
}

/** Head and shoulders, 40 cells square: what an avatar shows. */
export function Face({ look, over, crop, className }: { readonly look: string; readonly over?: Over; readonly crop?: Crop | undefined; readonly className?: string }): ReactElement {
  return <Picture of={drawn('icon', look, over)} crop={crop} className={className} />;
}

/** The whole person, 40 cells wide and 54 tall. */
export function Whole({ look, over, crop, className }: { readonly look: string; readonly over?: Over; readonly crop?: Crop | undefined; readonly className?: string }): ReactElement {
  return <Picture of={drawn('big', look, over)} crop={crop} className={className} />;
}

/**
 * The person on the dorm room's own pixels, one cell to one of the room's (docs/ROOM.md §2). Give it a
 * box 20 by 28 with row 26, their soles, on the middle of a tile. The room draws their shadow with every
 * other one and lights the scene as a whole, so nothing here is shaded or changes with the hour.
 */
export function RoomPerson({ look }: { readonly look: string }): ReactElement {
  const of = drawn('room', look);
  return (
    <svg className="ac-pixels ch-room" viewBox="0 0 20 28" shapeRendering="crispEdges" aria-hidden="true" focusable="false">
      <Cells of={of} />
    </svg>
  );
}

/** The head as it shows in a window across the way, on the room's pixels. */
export function RoomHead({ look }: { readonly look: string }): ReactElement {
  return <Picture of={drawn('room', look)} crop={[1, 1, 18, 17]} />;
}

/**
 * A person inside another drawing: the middle of their face at x, y, and `r` about half the width of
 * their head. The rest of them runs down behind whatever stands in front.
 */
export function Person({ look, x, y, r, over }: { readonly look: string; readonly x: number; readonly y: number; readonly r: number; readonly over?: Over | undefined }): ReactElement {
  const of = drawn('big', look, over);
  const cell = r / 12;
  return (
    <g transform={`translate(${x - 20 * cell} ${y - 21 * cell}) scale(${cell})`} shapeRendering="crispEdges">
      <Cells of={of} />
    </g>
  );
}

/** The color behind a player's face, and their own color wherever a page needs one. */
export const tileOf = (look: string): string => character.tile(picksOf(look));
