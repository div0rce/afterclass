// apps/web — a shop, drawn (docs/SPONSORS.md §15, docs/DESIGN.md). Every shop in the game is the
// same small shopfront in the feed's hand: an awning, a keeper behind an ink counter, lit from the
// upper left. What makes it that shop's is its look: the food the keeper holds up, the color of the
// awning and apron, its name on the sign and its logo on the awning once it has given us one. A shop
// whose code is off has its shutter down.
import type { ReactElement } from 'react';
import type { platform } from '@quad/core';

const INK = '#0b0d1c';
const PAPER = '#f7f4ea';
const BUN = '#e9a94b';
const RED = '#e5484d';
const GREEN = '#3fb68b';
const GOLD = '#ffd84d';
const BROWN = '#6b3a1e';
const W = 400;
const H = 440;
const LINE = { stroke: INK, strokeWidth: 4, strokeLinejoin: 'round', strokeLinecap: 'round' } as const;

/** One food, standing on y = 0 and at most 84 wide and 92 tall. */
function Food({ kind, color }: { readonly kind: platform.ShopArtKind; readonly color: string }): ReactElement {
  switch (kind) {
    case 'pancakes':
      return (
        <g {...LINE}>
          <ellipse cx="0" cy="-4" rx="42" ry="8" fill={PAPER} />
          {[-12, -28, -44].map((y) => (
            <ellipse key={y} cx="0" cy={y} rx="34" ry="10" fill={BUN} />
          ))}
          <path d="M-24 -46Q-12 -32 -4 -42Q6 -30 14 -42Q22 -36 26 -46Q0 -58 -24 -46Z" fill={BROWN} />
          <rect x="-9" y="-62" width="18" height="12" rx="2" fill={GOLD} />
        </g>
      );
    case 'pizza':
      return (
        <g {...LINE}>
          <path d="M-36 -68L36 -68L0 0Z" fill={GOLD} />
          <path d="M-42 -70Q0 -94 42 -70L36 -60Q0 -80 -36 -60Z" fill={BUN} />
          <circle cx="-10" cy="-50" r="7" fill={RED} />
          <circle cx="13" cy="-46" r="7" fill={RED} />
          <circle cx="0" cy="-26" r="6" fill={RED} />
        </g>
      );
    case 'sandwich':
      return (
        <g {...LINE}>
          <rect x="-42" y="-18" width="84" height="18" rx="9" fill={BUN} />
          <rect x="-44" y="-30" width="88" height="12" rx="6" fill={GREEN} />
          <rect x="-40" y="-42" width="80" height="12" rx="6" fill={RED} />
          {[-30, -16, -2, 12, 26].map((x) => (
            <rect key={x} x={x - 2} y="-64" width="8" height="24" rx="2" fill={GOLD} />
          ))}
          <path d="M-44 -54Q-44 -74 -24 -74H24Q44 -74 44 -54Z" fill={BUN} />
          <path d="M-22 -66h6M-4 -66h6M14 -66h6" />
        </g>
      );
    case 'burger':
      return (
        <g {...LINE}>
          <rect x="-38" y="-16" width="76" height="16" rx="8" fill={BUN} />
          <rect x="-42" y="-30" width="84" height="14" rx="7" fill={BROWN} />
          <path d="M-40 -38H40L28 -26L16 -36L4 -26L-8 -36L-20 -26L-32 -36Z" fill={GOLD} />
          <rect x="-44" y="-48" width="88" height="10" rx="5" fill={GREEN} />
          <path d="M-40 -48Q-40 -84 0 -84Q40 -84 40 -48Z" fill={BUN} />
          <path d="M-16 -66h4M4 -72h4M18 -62h4" stroke={PAPER} />
        </g>
      );
    case 'tacos':
      return (
        <g {...LINE}>
          <circle cx="-18" cy="-30" r="14" fill={GREEN} />
          <circle cx="4" cy="-34" r="14" fill={RED} />
          <circle cx="24" cy="-28" r="12" fill={PAPER} />
          <path d="M-42 0A42 34 0 0 1 42 0Z" fill={GOLD} />
          <path d="M-22 -10h2M-4 -18h2M14 -10h2" />
        </g>
      );
    case 'bagel':
      return (
        <g {...LINE}>
          <path d="M0 -78a38 38 0 1 0 .01 0ZM0 -52a12 12 0 1 0 .01 0Z" fill={BUN} fillRule="evenodd" />
          <circle cx="0" cy="-40" r="18" fill="none" stroke={PAPER} strokeWidth="6" />
          <circle cx="0" cy="-40" r="12" fill="none" />
          <path d="M-24 -52h3M20 -56h3M-22 -24h3M22 -26h3M-2 -70h3M0 -10h3" stroke={PAPER} />
        </g>
      );
    case 'coffee':
      return (
        <g {...LINE}>
          <path d="M-26 -66H26L20 0H-20Z" fill={PAPER} />
          <path d="M-24 -46H24L22 -20H-22Z" fill={color} />
          <rect x="-30" y="-78" width="60" height="12" rx="4" fill={BROWN} />
          <rect x="-16" y="-86" width="32" height="8" rx="3" fill={BROWN} />
        </g>
      );
    case 'boba':
      return (
        <g {...LINE}>
          <rect x="6" y="-92" width="10" height="56" rx="3" fill={color} transform="rotate(10 11 -64)" />
          <path d="M-26 -62H26L18 0H-18Z" fill="#f3d9b1" />
          <path d="M-28 -62Q0 -84 28 -62Z" fill={PAPER} />
          {[[-10, -8], [2, -10], [12, -7], [-4, -20], [8, -21]].map(([x, y]) => (
            <circle key={`${x}.${y}`} cx={x} cy={y} r="5" fill={INK} stroke="none" />
          ))}
        </g>
      );
    case 'icecream':
      return (
        <g {...LINE}>
          <path d="M-20 -40L20 -40L0 0Z" fill={BUN} />
          <path d="M-10 -40L-2 -22M4 -40L8 -30" />
          <circle cx="0" cy="-54" r="22" fill="#ff8fb8" />
          <circle cx="0" cy="-78" r="15" fill={PAPER} />
        </g>
      );
    case 'shop':
      return (
        <g {...LINE}>
          <path d="M-14 -58Q-14 -82 0 -82Q14 -82 14 -58" fill="none" />
          <path d="M-30 0V-58H30V0Z" fill={PAPER} />
          <rect x="-30" y="-40" width="60" height="16" fill={color} />
        </g>
      );
  }
}

/** A sign's name on one or two lines: a long name breaks at the space nearest its middle. */
export function signLines(name: string): readonly string[] {
  const text = name.trim().replace(/\s+/g, ' ');
  if (text.length <= 14 || !text.includes(' ')) return [text];
  let cut = -1;
  for (let i = 0; i < text.length; i += 1) if (text[i] === ' ' && (cut < 0 || Math.abs(i - text.length / 2) < Math.abs(cut - text.length / 2))) cut = i;
  return [text.slice(0, cut), text.slice(cut + 1)];
}

/**
 * The shopfront, on the feed's 400 by 440 board. `sign` hangs the shop's name over the awning (the
 * feed card writes the name behind the scene instead). `shut` pulls the shutter down.
 */
export function ShopScene({
  look,
  name,
  sign = false,
  shut = false,
  className,
  fit = 'xMidYMax slice',
  height = H,
}: {
  readonly look: platform.ShopLook;
  readonly name: string;
  readonly sign?: boolean;
  readonly shut?: boolean;
  readonly className?: string;
  readonly fit?: string;
  /** How much of the board to draw, from its top: less than the whole board ends the scene on the counter. */
  readonly height?: number;
}): ReactElement {
  const stripes = [0, 1, 2, 3, 4, 5, 6, 7];
  const lines = sign ? signLines(name) : [];
  const size = lines.length === 2 ? 26 : 40;
  const longest = Math.max(0, ...lines.map((l) => l.length));
  return (
    <svg className={className} viewBox={`0 0 ${W} ${height}`} preserveAspectRatio={fit} focusable="false" aria-hidden="true" data-kind={look.kind} data-shut={shut ? '' : undefined}>
      {/* The window behind the counter, one shade off the wall. */}
      <rect x="36" y="150" width="328" height="200" fill="var(--fd-far, rgba(11, 13, 28, 0.16))" />
      <rect x="28" y="140" width="16" height={H} fill={INK} />
      <rect x="356" y="140" width="16" height={H} fill={INK} />
      {shut ? (
        <g>
          <rect x="44" y="150" width="312" height="200" fill="#8b8fa8" stroke={INK} strokeWidth="4" />
          {[176, 204, 232, 260, 288, 316].map((y) => (
            <path key={y} d={`M46 ${y}H354`} stroke={INK} strokeWidth="4" opacity="0.5" />
          ))}
          <rect x="184" y="326" width="32" height="12" rx="4" fill={INK} />
        </g>
      ) : (
        <>
          {/* The keeper, in the shop's color, holding up what the shop sells. */}
          <path d="M252 322L296 290" stroke={INK} strokeWidth="26" strokeLinecap="round" />
          <path d="M252 322L296 290" stroke={PAPER} strokeWidth="18" strokeLinecap="round" />
          <g transform="translate(200 288)">
            <g className="fd-a-bob">
              <circle r="54" fill={PAPER} stroke={INK} strokeWidth="4" />
              <path d={`M-54 0V${H}H54V0`} fill={PAPER} stroke={INK} strokeWidth="4" />
              <path d="M-52 0H52" stroke={PAPER} strokeWidth="6" />
              <path d={`M-54 44H54V${H}H-54Z`} fill={look.color} stroke={INK} strokeWidth="4" />
              <circle cx="-19" cy="-7" r="14" fill="#fff" />
              <circle cx="19" cy="-7" r="14" fill="#fff" />
              <circle cx="-16" cy="-5" r="7" fill={INK} />
              <circle cx="22" cy="-5" r="7" fill={INK} />
              <path d="M-16 20Q0 38 16 20" fill="none" stroke={INK} strokeWidth="5" strokeLinecap="round" />
            </g>
          </g>
          <g transform="translate(306 282)">
            <rect x="-50" y="0" width="100" height="10" rx="5" fill={INK} />
            <Food kind={look.kind} color={look.color} />
          </g>
        </>
      )}
      {/* The awning and its shadow on the window. */}
      <rect x="20" y="156" width="372" height="18" fill={INK} opacity="0.3" />
      {stripes.map((i) => (
        <path key={i} d={`M${8 + i * 48} 84H${56 + i * 48}V146Q${32 + i * 48} 172 ${8 + i * 48} 146Z`} fill={i % 2 === 0 ? look.color : PAPER} stroke={INK} strokeWidth="4" strokeLinejoin="round" />
      ))}
      <rect x="4" y="72" width="392" height="16" rx="4" fill={INK} />
      {/* The shop's own mark, as the roundel on its awning. A file of ours: nothing loads from the shop's site. */}
      {look.logo ? (
        <g>
          <circle cx="200" cy="122" r="34" fill={PAPER} stroke={INK} strokeWidth="4" />
          <image href={look.logo} x="176" y="98" width="48" height="48" preserveAspectRatio="xMidYMid meet" />
        </g>
      ) : null}
      {lines.length > 0 ? (
        <g>
          <rect x="44" y="6" width="320" height="66" rx="10" fill={INK} opacity="0.3" />
          <rect x="36" y="0" width="320" height="66" rx="10" fill={PAPER} stroke={INK} strokeWidth="4" />
          {lines.map((line, i) => (
            <text
              key={line}
              x="196"
              y={lines.length === 2 ? 28 + i * 26 : 47}
              textAnchor="middle"
              fill={INK}
              fontSize={size}
              style={{ fontFamily: "var(--font-poster), 'Arial Narrow', sans-serif", textTransform: 'uppercase' }}
              {...(longest * size * 0.5 > 288 ? { textLength: 288, lengthAdjust: 'spacingAndGlyphs' as const } : {})}
            >
              {line}
            </text>
          ))}
        </g>
      ) : null}
      {/* The counter, with the light on its top edge. */}
      <rect x="0" y="356" width={W} height={H} fill={INK} />
      <rect x="0" y="348" width={W} height="12" fill={PAPER} stroke={INK} strokeWidth="4" />
    </svg>
  );
}
