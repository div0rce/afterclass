// apps/web — everything Afterclass draws in pixels: the icon set, cosmetic art, and players' faces.
// Art is data (see @quad/core `art`): a palette-indexed grid or a few style tokens. This file is the
// only renderer, so nothing a player made is ever interpreted as markup.
import type { CSSProperties, ReactElement } from 'react';
import type { art as Art, platform } from '@quad/core';
import { Face, tileOf } from './character';

// ---- Icons: one 9x9 family, drawn in the current text color --------------------------------------

export const SPRITES = {
  pad: ['...###...', '...#.#...', '...#.#...', '####.####', '#.......#', '####.####', '...#.#...', '...#.#...', '...###...'],
  ticket: ['.........', '#########', '#########', '.###.###.', '.##...##.', '.###.###.', '#########', '#########', '.........'],
  chest: ['.#######.', '#########', '#.......#', '#########', '#...#...#', '#..###..#', '#...#...#', '#.......#', '#########'],
  trophy: ['.#######.', '##.###.##', '#..###..#', '##.###.##', '.#.###.#.', '...###...', '....#....', '...###...', '..#####..'],
  heart: ['.........', '.##...##.', '####.####', '#########', '#########', '.#######.', '..#####..', '...###...', '....#....'],
  banner: ['#########', '#.......#', '#..###..#', '#..###..#', '#.......#', '#.......#', '#...#...#', '#..#.#..#', '###...###'],
  flag: ['##.......', '#######..', '#########', '#########', '#######..', '##.......', '##.......', '##.......', '##.......'],
  star: ['....#....', '....#....', '...###...', '#########', '.#######.', '..#####..', '..##.##..', '.##...##.', '.#.....#.'],
  mail: ['.........', '#########', '##.....##', '#.#...#.#', '#..#.#..#', '#...#...#', '#.......#', '#########', '.........'],
  pencil: ['......##.', '.....####', '....####.', '...####..', '..####...', '.####....', '##.#.....', '###......', '##.......'],
  bell: ['....#....', '...###...', '..#####..', '..#####..', '..#####..', '.#######.', '#########', '.........', '...###...'],
  gear: ['...###...', '.#.###.#.', '.#######.', '###...###', '###...###', '###...###', '.#######.', '.#.###.#.', '...###...'],
  shield: ['#########', '#########', '##.###.##', '##.###.##', '#########', '.#######.', '.#######.', '..#####..', '....#....'],
  person: ['...###...', '..#####..', '..#####..', '...###...', '.........', '.#######.', '#########', '#########', '#########'],
  crown: ['.........', '#...#...#', '#...#...#', '##.###.##', '#########', '#########', '#########', '.........', '#########'],
  check: ['.........', '........#', '.......##', '......##.', '#....##..', '##..##...', '.####....', '..##.....', '.........'],
  plus: ['.........', '...###...', '...###...', '.#######.', '.#######.', '.#######.', '...###...', '...###...', '.........'],
  minus: ['.........', '.........', '.........', '.#######.', '.#######.', '.#######.', '.........', '.........', '.........'],
  camera: ['...###...', '.#######.', '#########', '###...###', '##.###.##', '##.###.##', '###...###', '#########', '.#######.'],
  cross: ['.........', '.##...##.', '.###.###.', '..#####..', '...###...', '..#####..', '.###.###.', '.##...##.', '.........'],
  lock: ['..#####..', '.##...##.', '.#.....#.', '.#.....#.', '#########', '####.####', '###...###', '####.####', '#########'],
  clock: ['..#####..', '.#.....#.', '#...#...#', '#...#...#', '#...###.#', '#.......#', '#.......#', '.#.....#.', '..#####..'],
  bolt: ['.....###.', '....###..', '...###...', '..######.', '.######..', '...###...', '..###....', '.###.....', '.##......'],
  eye: ['.........', '..#####..', '.#.....#.', '#..###..#', '#..###..#', '#..###..#', '.#.....#.', '..#####..', '.........'],
  eraser: ['.....###.', '....#####', '...######', '..######.', '.#.####..', '#...##...', '#...#....', '.#.#.....', '..#......'],
  bucket: ['...###...', '..#...#..', '.#.....#.', '#########', '#########', '.#######.', '.#######.', '..#####..', '.........'],
  undo: ['.........', '..#......', '.##......', '#######..', '.##....#.', '..#.....#', '........#', '.......#.', '...####..'],
  redo: ['.........', '......#..', '......##.', '..#######', '.#....##.', '#.....#..', '#........', '.#.......', '..####...'],
  mirror: ['....#....', '.#..#..#.', '##..#..##', '###.#.###', '###.#.###', '###.#.###', '##..#..##', '.#..#..#.', '....#....'],
  flame: ['....#....', '...##....', '...###...', '..####.#.', '.#######.', '.###.###.', '###...###', '.##...##.', '..#####..'],
  snow: ['....#....', '.#..#..#.', '..#.#.#..', '...###...', '#########', '...###...', '..#.#.#..', '.#..#..#.', '....#....'],
  corner: ['######...', '######...', '###......', '####.....', '##.###...', '##..###..', '.....###.', '......###', '.......##'],
  bed: ['.........', '##.......', '##.......', '##.###...', '#########', '#########', '#########', '##.....##', '##.....##'],
  chair: ['##.......', '##.......', '##.......', '##.......', '########.', '########.', '##....##.', '##....##.', '##....##.'],
  home: ['....#....', '...###...', '..#####..', '.#######.', '#########', '.#######.', '.##.#.##.', '.####.##.', '.####.##.'],
  dice: ['.#######.', '#########', '##.###.##', '#########', '####.####', '#########', '##.###.##', '#########', '.#######.'],
  up: ['....#....', '...###...', '..#####..', '.#######.', '#########', '...###...', '...###...', '...###...', '...###...'],
  down: ['...###...', '...###...', '...###...', '...###...', '#########', '.#######.', '..#####..', '...###...', '....#....'],
  closer: ['.........', '#.......#', '##.....##', '###...###', '####.####', '###...###', '##.....##', '#.......#', '.........'],
  wider: ['.........', '...#.#...', '..##.##..', '.###.###.', '####.####', '.###.###.', '..##.##..', '...#.#...', '.........'],
  list: ['.........', '##.######', '##.######', '.........', '##.######', '##.######', '.........', '##.######', '##.######'],
  bracket: ['###......', '..#......', '..####...', '..#..#...', '###..####', '..#..#...', '..####...', '..#......', '###......'],
  calendar: ['.#.....#.', '#########', '#########', '#.......#', '#.##.##.#', '#.......#', '#.##.##.#', '#.......#', '#########'],
  gift: ['..##.##..', '...###...', '#########', '#########', '.........', '.###.###.', '.###.###.', '.###.###.', '.###.###.'],
  pin: ['..#####..', '.#######.', '.##...##.', '.##...##.', '.#######.', '..#####..', '...###...', '....#....', '.........'],
} as const;

export type SpriteName = keyof typeof SPRITES;

/** One SVG path covering every cell `keep` accepts, merged into horizontal runs. */
export function runs(rows: readonly string[], keep: (ch: string) => boolean): string {
  let d = '';
  rows.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      if (!keep(row[x] ?? '.')) continue;
      let end = x;
      while (end + 1 < row.length && keep(row[end + 1] ?? '.')) end++;
      d += `M${x} ${y}h${end - x + 1}v1h-${end - x + 1}z`;
      x = end;
    }
  });
  return d;
}

export function Sprite({ name, size = 18, className }: { readonly name: SpriteName; readonly size?: number | string; readonly className?: string }): ReactElement {
  return (
    <svg className={className ? `ac-sprite ${className}` : 'ac-sprite'} width={size} height={size} viewBox="0 0 9 9" shapeRendering="crispEdges" aria-hidden="true" focusable="false">
      <path d={runs(SPRITES[name], (ch) => ch === '#')} fill="currentColor" />
    </svg>
  );
}

/**
 * A drawing as one SVG path to a color, worked out once for each drawing however often it is on the
 * page: a finer one has ten thousand cells.
 */
const DRAWN = new WeakMap<readonly string[], readonly string[]>();
export function paths(rows: readonly string[]): readonly string[] {
  const known = DRAWN.get(rows);
  if (known) return known;
  const out: string[] = [];
  rows.forEach((row, y) => {
    for (let x = 0; x < row.length; ) {
      const ch = row[x]!;
      let end = x + 1;
      while (end < row.length && row[end] === ch) end++;
      if (ch !== '.') {
        const index = parseInt(ch, 36);
        out[index] = `${out[index] ?? ''}M${x} ${y}h${end - x}v1h-${end - x}z`;
      }
      x = end;
    }
  });
  DRAWN.set(rows, out);
  return out;
}

// ---- Cosmetic art ----------------------------------------------------------------------------------

export function Pixels({
  art,
  className,
  label,
  cover = false,
}: {
  readonly art: Art.PixelArt;
  readonly className?: string;
  readonly label?: string;
  /** Fill the box and crop the overflow (a banner), instead of fitting inside it. */
  readonly cover?: boolean;
}): ReactElement {
  const width = art.rows[0]?.length ?? 1;
  const drawn = paths(art.rows);
  return (
    <svg
      className={className ? `ac-pixels ${className}` : 'ac-pixels'}
      viewBox={`0 0 ${width} ${art.rows.length}`}
      shapeRendering="crispEdges"
      preserveAspectRatio={cover ? 'xMidYMid slice' : 'xMidYMid meet'}
      {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })}
      focusable="false"
    >
      {art.palette.map((color, index) => (drawn[index] ? <path key={index} d={drawn[index]} fill={color} /> : null))}
    </svg>
  );
}

/** CSS that paints a banner pattern. Colors fall back along the list, so one color is always enough. */
export function patternStyle(art: Art.PatternArt): CSSProperties {
  const [a = '#141838', b = a, c = b] = art.colors;
  switch (art.pattern) {
    case 'stripes':
      return { background: `repeating-linear-gradient(135deg, ${a} 0 14px, ${b} 14px 28px)` };
    case 'checker':
      return { background: `conic-gradient(${b} 25%, ${a} 0 50%, ${b} 0 75%, ${a} 0) 0 0 / 28px 28px` };
    case 'grid':
      return { background: `linear-gradient(${b} 2px, transparent 2px) 0 0 / 22px 22px, linear-gradient(90deg, ${b} 2px, transparent 2px) 0 0 / 22px 22px, ${a}` };
    case 'rays':
      return { background: `repeating-conic-gradient(from -8deg at 50% 120%, ${a} 0 8deg, ${b} 8deg 16deg)` };
    case 'dots':
      return { background: `radial-gradient(${b} 28%, transparent 30%) 0 0 / 20px 20px, ${a}` };
    case 'waves':
      return { background: `radial-gradient(circle at 50% 100%, transparent 38%, ${b} 39% 52%, transparent 53%) 0 0 / 32px 18px, ${a}` };
    case 'stars':
      return { background: `radial-gradient(${b} 9%, transparent 11%) 0 0 / 34px 34px, radial-gradient(${c} 6%, transparent 8%) 17px 17px / 34px 34px, ${a}` };
    default:
      return { background: a };
  }
}

/** Styles that put a frame around an avatar. */
export function frameStyle(art: Art.FrameArt): CSSProperties {
  const accent = art.accent ?? art.color;
  switch (art.style) {
    case 'double':
      return { boxShadow: `0 0 0 2px ${art.color}, 0 0 0 4px #0b0e24, 0 0 0 6px ${accent}` };
    case 'dashed':
      return { outline: `3px dashed ${art.color}`, outlineOffset: '2px' };
    case 'notched':
      return { boxShadow: `0 0 0 3px ${art.color}, 6px 6px 0 0 ${accent}` };
    case 'glow':
      return { boxShadow: `0 0 0 2px ${art.color}, 0 0 16px 3px ${accent}` };
    default:
      return { boxShadow: `0 0 0 3px ${art.color}` };
  }
}

function Reticle({ art }: { readonly art: Art.ReticleArt }): ReactElement {
  const s = { fill: 'none', stroke: art.color, strokeWidth: 1.4 } as const;
  return (
    <svg className="ac-pixels" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <path d="M1 1h4v4H1zM6 1h4v4H6zM11 1h4v4h-4zM1 6h4v4H1zM11 6h4v4h-4zM1 11h4v4H1zM6 11h4v4H6zM11 11h4v4h-4z" fill="#2a3070" />
      <rect x="6" y="6" width="4" height="4" fill="#f7f4ea" />
      {art.style === 'square' ? <rect x="4.6" y="4.6" width="6.8" height="6.8" {...s} /> : null}
      {art.style === 'corners' ? <path d="M4.6 7V4.6H7M9 4.6h2.4V7M11.4 9v2.4H9M7 11.4H4.6V9" {...s} /> : null}
      {art.style === 'cross' ? <path d="M8 2.5v3M8 10.5v3M2.5 8h3M10.5 8h3" {...s} /> : null}
      {art.style === 'ring' ? <circle cx="8" cy="8" r="4.4" {...s} /> : null}
    </svg>
  );
}

/** Any cosmetic, drawn to fill its box. */
export function ItemArt({ art, label }: { readonly art: Art.ItemArt; readonly label?: string }): ReactElement {
  switch (art.type) {
    case 'pixels':
      return <Pixels art={art} {...(label ? { label } : {})} />;
    case 'pattern':
      return <span className="ac-art-pattern" style={patternStyle(art)} aria-hidden="true" />;
    case 'frame':
      return (
        <span className="ac-art-frame" aria-hidden="true">
          <span style={frameStyle(art)} />
        </span>
      );
    case 'title':
      return (
        <span className="ac-art-title" aria-hidden="true">
          <span className="ac-title" style={art.color ? { color: art.color } : undefined}>
            {art.text}
          </span>
        </span>
      );
    case 'reticle':
      return <Reticle art={art} />;
  }
}

// ---- Avatars ---------------------------------------------------------------------------------------

/** A player's face, wherever one is shown: their character on its tile, in the frame they wear. */
export function Avatar({ card, size = 40 }: { readonly card: Pick<platform.PlayerCard, 'look' | 'frame'>; readonly size?: number }): ReactElement {
  const frame = card.frame?.type === 'frame' ? frameStyle(card.frame) : {};
  return (
    <span className="ac-avatar" style={{ '--size': `${size}px`, background: tileOf(card.look), ...frame } as CSSProperties} aria-hidden="true">
      <Face look={card.look} />
    </span>
  );
}
