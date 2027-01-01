'use client';

// apps/web — somebody in the scene first run happens in (first-scene.tsx, docs/FRONTEND.md §9b): a player's own
// character, lit like the place they are in (@quad/core `character.relief`). Painted on a canvas, since a lit
// picture has far more colors than the flat one has shapes. Each is worked out once and kept.
import { useLayoutEffect, useRef, type CSSProperties, type ReactElement } from 'react';
import { character } from '@quad/core';
import { nobodyWhole, picksOf, type Over } from './character';

/** A picture of somebody, in the drawing's pixels: 40 cells by 54, three pixels to a cell. */
export const PERSON = { w: 120, h: 162 } as const;
/** The row their seat is on, and the row their soles are on. */
const ROW: Readonly<Record<character.Pose, number>> = { sit: 46, play: 46, laugh: 46, cheer: 46, stand: 53 };

/** The light in the bus at sunset, and under the string of lights in a dorm room. The iPhone app has the same two. */
export const LIGHTS = {
  bus: { lit: '#fff0dc', body: '#f0cfc8', shade: '#a884b4', rim: '#ffc48a', from: 1 },
  room: { lit: '#fff0dc', body: '#d6cfe8', shade: '#8a8ac8', rim: '#ffe0b0', from: 1 },
} as const satisfies Readonly<Record<string, character.Light>>;

const kept = new Map<string, ImageData>();
/** Every face the friends make fits, and a good deal of typing a name. */
const KEEP = 160;

function lit(who: string, pose: character.Pose, over: Over | undefined, light: keyof typeof LIGHTS): ImageData {
  const key = `${light}${pose}${who}${over ? JSON.stringify(over) : ''}`;
  const known = kept.get(key);
  if (known) return known;
  const picture = who === 'nobody' ? nobodyWhole(pose) : character.figure({ ...picksOf(who), ...over }, 'big', pose);
  const { w, h, rgba } = character.relief(picture, LIGHTS[light]);
  const made = new ImageData(new Uint8ClampedArray(rgba), w, h);
  if (kept.size >= KEEP) kept.clear();
  kept.set(key, made);
  return made;
}

export interface SomebodyProps {
  /** A look, or 'nobody' for somebody without a name yet. */
  readonly who: string;
  /** Where they sit or stand, from the middle of the drawing. */
  readonly at: readonly [number, number];
  readonly pose: character.Pose;
  readonly over?: Over | undefined;
  readonly light: keyof typeof LIGHTS;
  readonly className?: string;
}

export function Somebody({ who, at, pose, over, light, className }: SomebodyProps): ReactElement {
  const ref = useRef<HTMLCanvasElement>(null);
  const face = over ? JSON.stringify(over) : '';
  useLayoutEffect(() => {
    ref.current?.getContext('2d')?.putImageData(lit(who, pose, face ? (JSON.parse(face) as Over) : undefined, light), 0, 0);
  }, [who, pose, face, light]);
  const place = { '--x': at[0] - PERSON.w / 2, '--y': at[1] - ROW[pose] * 3, '--w': PERSON.w, '--h': PERSON.h } as CSSProperties;
  return <canvas ref={ref} className={className ? `fs-at fs-person ${className}` : 'fs-at fs-person'} width={PERSON.w} height={PERSON.h} style={place} data-who={who} data-pose={pose} />;
}
