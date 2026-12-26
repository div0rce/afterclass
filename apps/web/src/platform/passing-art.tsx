// apps/web — passing's artwork (docs/PASSING.md §9), drawn in code on one grid with the characters: the
// hallway between classes, with whoever is in it. One unit is one cell of a character, so nothing in the
// scene is finer or coarser than the people. Light comes from the upper left. The iPhone app draws the
// same hallway from the same numbers: Corridor.swift is written from this file by passing.test.tsx.
import type { ReactElement } from 'react';
import { character } from '@quad/core';
import { Person } from './character';

export const HALL_W = 196;
export const HALL_H = 160;

const INK = character.INK;
export const WALL = '#232a63';
const SEAM = '#1c2254';
const SKIRT = '#141838';
const FLOOR = '#a0562b';
const PLANK = '#7d4220';
const LAMP = '#ffe27a';

/** One flat block: x, y, width, height, color, and how solid it is when it is not. */
type Block = readonly [x: number, y: number, w: number, h: number, fill: string, opacity?: number];

/** The empty hallway, back to front. */
export const HALL: readonly Block[] = [
  [0, 0, HALL_W, 112, WALL],
  ...Array.from({ length: 7 }, (_, i): Block => [i * 28 + 14, 0, 2, 112, SEAM]),
  [0, 108, HALL_W, 6, SKIRT],
  [0, 114, HALL_W, 46, FLOOR],
  [0, 114, HALL_W, 2, '#c47a45'],
  ...Array.from({ length: 7 }, (_, i): Block => [i * 28 + 4, 116, 2, 44, PLANK]),
  // The door, open, with its light on the boards.
  [14, 16, 52, 98, INK],
  [18, 20, 44, 94, LAMP],
  [22, 24, 36, 90, '#fff3c4'],
  [62, 20, 16, 94, PLANK],
  [62, 20, 16, 4, '#5e3118'],
  [74, 68, 2, 6, '#ffcc00'],
  [18, 116, 60, 16, LAMP],
  [18, 132, 76, 28, LAMP, 0.35],
  // The board, with its hard shadow.
  [106, 24, 72, 48, INK],
  [104, 22, 72, 48, INK],
  [106, 24, 68, 44, '#c98d5e'],
  [112, 30, 16, 20, '#f7f4ea'],
  [132, 28, 14, 14, '#51e9f4'],
  [132, 48, 14, 14, '#ff4d8f'],
  [152, 34, 14, 24, '#b6f03c'],
  [118, 28, 4, 4, '#d00f36'],
  [158, 32, 4, 4, '#d00f36'],
];

/** Where people stand, the first of them first: the middle of the person, and their soles. */
export const SPOTS: readonly (readonly [x: number, feet: number])[] = [
  [98, 146], [54, 148], [142, 148], [22, 144], [174, 144], [76, 130], [120, 130], [34, 128], [160, 128],
];
/** Soles to the middle of the face, in cells. */
const FACE_UP = 33;

/** The hallway with `looks` standing in it, as many as fit. */
export function Hallway({ looks }: { readonly looks: readonly string[] }): ReactElement {
  const people = looks.slice(0, SPOTS.length).map((look, i) => ({ look, x: SPOTS[i]![0], feet: SPOTS[i]![1], key: i }));
  people.sort((a, b) => a.feet - b.feet);
  return (
    <svg className="pg-hall" viewBox={`0 0 ${HALL_W} ${HALL_H}`} shapeRendering="crispEdges" aria-hidden="true" focusable="false">
      {HALL.map(([x, y, width, height, fill, opacity], i) => (
        <rect key={i} x={x} y={y} width={width} height={height} fill={fill} opacity={opacity} />
      ))}
      {people.map(({ look, x, feet, key }) => (
        <g key={key}>
          <path d={`M${x - 10} ${feet - 1}h20v2h-20zM${x - 8} ${feet + 1}h18v1h-18z`} fill={INK} opacity="0.3" />
          <Person look={look} x={x} y={feet - FACE_UP} r={12} />
        </g>
      ))}
    </svg>
  );
}
