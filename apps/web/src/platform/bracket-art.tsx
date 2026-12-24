// apps/web — the bracket's picture: the whole field as a tree, drawn in code (docs/DESIGN.md §2).
// Each side of the draw runs inward to the final in the middle. A leaf is an entry in its own
// colour; an entry that is out goes hollow, and a decided matchup carries its winner's colour
// inward. Pure and style-free, so the share image draws the same tree.
import type { ReactElement } from 'react';
import { vote } from '@quad/core';

const INK = '#0b0d1c';
const W = 400;
const H = 240;
const PAD = 12;

export interface TreeMatchup {
  readonly round: number;
  readonly slot: number;
  readonly a: string | null;
  readonly b: string | null;
  readonly winner: string | null;
}

/** A field with nothing decided, in the palette's colours: the picture for a page with no bracket to show. */
export function blankField(size: number): { entries: Array<{ id: string; color: string }>; matchups: TreeMatchup[] } {
  const entries = Array.from({ length: size }, (_, i) => ({ id: `e${i}`, color: vote.PALETTE[i % vote.PALETTE.length] as string }));
  const matchups: TreeMatchup[] = [];
  for (let round = 1; size / 2 ** round >= 1; round++) {
    for (let slot = 0; slot < size / 2 ** round; slot++) {
      matchups.push({ round, slot, a: round === 1 ? (entries[slot * 2]?.id ?? null) : null, b: round === 1 ? (entries[slot * 2 + 1]?.id ?? null) : null, winner: null });
    }
  }
  return { entries, matchups };
}

/** Where things sit: x by round from the outer edge inward, y by the leaves a matchup covers. */
export function layout(rounds: number): { leaf: number; col: number; x: (round: number, right: boolean) => number; y: (round: number, slotInSide: number) => number } {
  const leaves = 2 ** (rounds - 1); // per side
  const leaf = (H - 2 * PAD) / leaves;
  const col = (W / 2 - PAD - 28) / Math.max(1, rounds - 1);
  return {
    leaf,
    col,
    x: (round, right) => (right ? W - PAD - round * col : PAD + round * col),
    y: (round, slotInSide) => PAD + (slotInSide + 0.5) * 2 ** round * leaf,
  };
}

export function BracketTree({
  entries,
  matchups,
  quiet = false,
  width,
  height,
}: {
  readonly entries: ReadonlyArray<{ readonly id: string; readonly color: string }>;
  readonly matchups: readonly TreeMatchup[];
  /** Drawn faint: the page has no bracket to show. */
  readonly quiet?: boolean;
  readonly width?: number;
  readonly height?: number;
}): ReactElement {
  const rounds = Math.max(1, ...matchups.map((m) => m.round));
  const color = new Map(entries.map((e) => [e.id, e.color]));
  const { leaf, x, y } = layout(rounds);
  const box = Math.min(leaf - 2, 14);
  const half = (round: number): number => 2 ** (rounds - round) / 2; // matchups per side in a round
  const out = new Set(matchups.flatMap((m) => (m.winner ? [m.a, m.b].filter((id) => id !== null && id !== m.winner) : [])));
  const final = matchups.find((m) => m.round === rounds);
  const shapes: ReactElement[] = [];
  for (const m of matchups) {
    if (m.round === rounds) continue;
    const right = m.slot >= half(m.round);
    const s = right ? m.slot - half(m.round) : m.slot;
    const [yTop, yBottom, yMid] = [y(m.round - 1, s * 2), y(m.round - 1, s * 2 + 1), y(m.round, s)];
    const [from, to] = [x(m.round - 1, right), x(m.round, right)];
    shapes.push(<path key={`l${m.round}:${m.slot}`} d={`M${from} ${yTop}H${to}V${yBottom}H${from}`} fill="none" stroke={INK} strokeWidth={2} strokeLinejoin="round" />);
    if (m.round === 1) {
      for (const [id, at] of [[m.a, yTop], [m.b, yBottom]] as const) {
        const gone = id !== null && out.has(id);
        shapes.push(
          <rect key={`e${m.slot}:${at}`} x={from - (right ? 0 : box)} y={at - box / 2} width={box} height={box} rx={3} fill={gone || id === null ? 'none' : (color.get(id) ?? '#fff')} stroke={INK} strokeWidth={2} opacity={gone ? 0.45 : 1} />,
        );
      }
    }
    const won = m.winner ? color.get(m.winner) : undefined;
    shapes.push(<circle key={`w${m.round}:${m.slot}`} cx={to} cy={yMid} r={m.round === rounds - 1 ? 7 : 5} fill={won ?? '#fff'} stroke={INK} strokeWidth={2} />);
  }
  const champion = final?.winner ? color.get(final.winner) : undefined;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} width={width} height={height} aria-hidden="true" focusable="false" opacity={quiet ? 0.35 : 1} style={{ display: 'block' }}>
      {rounds > 1 ? <path d={`M${x(rounds - 1, false)} ${H / 2}H${x(rounds - 1, true)}`} stroke={INK} strokeWidth={2} /> : null}
      {shapes}
      {/* The cup the two sides run to: filled in the winner's colour once there is one. */}
      <g transform={`translate(${W / 2} ${H / 2})`}>
        <path d="M-18 -22H18V-8C18 4 10 12 0 12C-10 12 -18 4 -18 -8Z" fill={champion ?? '#fff'} stroke={INK} strokeWidth={3} strokeLinejoin="round" />
        <path d="M-18 -16H-26V-10C-26 -4 -22 0 -16 0M18 -16H26V-10C26 -4 22 0 16 0" fill="none" stroke={INK} strokeWidth={3} strokeLinecap="round" />
        <path d="M-4 12V20H-12V26H12V20H4V12" fill={INK} stroke={INK} strokeWidth={3} strokeLinejoin="round" />
      </g>
    </svg>
  );
}
