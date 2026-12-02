// apps/web — hand-drawn 12×12 pixel sprites for each game's cartridge (crisp SVG, no images).
// Legend: a = theme primary, b = theme accent, c = dim metal, d = shadow, '.' = empty.
import type { GameTheme } from './games';

const SPRITES: Record<string, readonly string[]> = {
  quad: [
    '..aaaaaaaa..',
    '.aabbbbbbaa.',
    'aab......baa',
    'ab........ba',
    'ab........ba',
    'ab........ba',
    'ab....bb..ba',
    'ab.....bb.ba',
    'aab.....bbaa',
    '.aabbbbbbaa.',
    '..aaaaaaaabb',
    '..........bb',
  ],
  rps: [
    '............',
    '...aaaaaa...',
    '..abbabbaba.',
    '..abbabbabba',
    '..abbabbabba',
    '..aaaaaaaaba',
    '.abbbbbbbbba',
    '.abbbbbbbbba',
    '.abbbbbbbba.',
    '..abbbbbbba.',
    '...aaaaaaa..',
    '............',
  ],
  sixdegrees: [
    'aa........aa',
    'aab......baa',
    '..b......b..',
    '...b....b...',
    '....b..b....',
    '.....aa.....',
    '.....aa.....',
    '....b..b....',
    '...b....b...',
    '..b......b..',
    'aab......baa',
    'aa........aa',
  ],
  outbreak: [
    '.....a......',
    '..a..a..a...',
    '...a.a.a....',
    '....aaa.....',
    '.aaaabaaaaa.',
    '....aaaa....',
    '...aaaaaa...',
    '....aaaa....',
    '...a.a.a....',
    '..a..a..a...',
    '.....a...b..',
    '........bbb.',
  ],
  hitman: [
    '.....a......',
    '...aaaaa....',
    '..a..a..a...',
    '.a...a...a..',
    '.a.......a..',
    'aaaa.b.aaaa.',
    '.a.......a..',
    '.a...a...a..',
    '..a..a..a...',
    '...aaaaa....',
    '.....a......',
    '............',
  ],
  button: [
    '............',
    '............',
    '....aaaa....',
    '..aaaaaaaa..',
    '.abbaaaaaaa.',
    '.aaaaaaaaaa.',
    '.caaaaaaaac.',
    '.cccaaaaccc.',
    'cccccccccccc',
    'cddddddddddc',
    'cccccccccccc',
    '............',
  ],
};

export function GameArt({ artwork, theme, size = 96 }: { readonly artwork: string; readonly theme: GameTheme; readonly size?: number }) {
  const rows = SPRITES[artwork] ?? SPRITES['quad']!;
  const fill: Record<string, string> = { a: theme.primary, b: theme.accent, c: '#6b6b70', d: '#2a2a2e' };
  return (
    <svg width={size} height={size} viewBox="0 0 12 12" shapeRendering="crispEdges" aria-hidden="true">
      {rows.flatMap((row, y) =>
        [...row].map((ch, x) => (ch === '.' ? null : <rect key={`${x}-${y}`} x={x} y={y} width={1} height={1} fill={fill[ch]} />)),
      )}
    </svg>
  );
}
