// apps/web — the drawings of Not on the List (docs/HOUSE.md): the house from the street, the fifteen ways
// through it, the eyes in the door, whoever has the door and whoever is trying it. Flat shapes with one
// heavy outline, in the hand of the game's cover (covers.tsx).
import type { ReactElement } from 'react';
import { house as rules } from '@quad/core';

const INK = '#0b0d1c';
const PAPER = '#f7f4ea';
const WOOD = '#c98b1e';
const line = { stroke: INK, strokeWidth: 5, strokeLinejoin: 'round', strokeLinecap: 'round' } as const;

// ---- The house from the street ---------------------------------------------------------------------

const PAINTS = [
  { wall: '#e0563f', trim: '#ffd9a8', roof: '#3a2a5c' },
  { wall: '#3fa7a0', trim: '#f7f4ea', roof: '#2c3a6b' },
  { wall: '#f0b429', trim: '#f7f4ea', roof: '#7a3b2e' },
  { wall: '#8f7bd6', trim: '#ffe9c2', roof: '#2b2450' },
  { wall: '#f4efe2', trim: '#2c3a6b', roof: '#a33a2e' },
  { wall: '#5f9e57', trim: '#f7f4ea', roof: '#4a3526' },
  { wall: '#ef86ab', trim: '#f7f4ea', roof: '#4a2b52' },
] as const;
/** The same house is always the same color: the made-up ones in order, a real one by its own id, and never a made-up one's. */
export function paintOf(id: string): number {
  const at = rules.HOUSES.findIndex((h) => h.id === id);
  const made = rules.HOUSES.length;
  return at >= 0 ? at : made + ([...id].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7) % (PAINTS.length - made));
}

const WINDOWS = [[64, 84], [136, 84], [208, 84]] as const;
export function HouseFront({ id, lit = true, width }: { readonly id: string; readonly lit?: boolean; /** Only where no stylesheet sizes it: a link preview. */ readonly width?: number }): ReactElement {
  const at = paintOf(id);
  const { wall, trim, roof } = PAINTS[at] as (typeof PAINTS)[number];
  const glow = lit ? '#ffe27a' : '#39406e';
  return (
    <svg viewBox="0 0 300 220" className="hs-front" aria-hidden="true" {...(width ? { width, height: (width * 220) / 300 } : {})}>
      {at % 2 === 0 ? <path d="M22 74L150 12L278 74Z" fill={roof} {...line} /> : <path d="M34 74L66 24H234L266 74Z" fill={roof} {...line} />}
      <rect x="40" y="72" width="220" height="134" fill={wall} {...line} />
      {WINDOWS.map(([x, y], i) => (
        <g key={x}>
          <rect x={x} y={y} width="30" height="32" fill={i === (at + 1) % 3 && lit ? '#ff8fb1' : glow} {...line} />
          <path d={`M${x + 15} ${y}v32`} {...line} strokeWidth="3" />
        </g>
      ))}
      <path d="M28 128H272V140H28Z" fill={trim} {...line} />
      <path d="M44 140V204M104 140V204M196 140V204M256 140V204" stroke={INK} strokeWidth="13" />
      <path d="M44 142V204M104 142V204M196 142V204M256 142V204" stroke={trim} strokeWidth="6" />
      <rect x="128" y="146" width="44" height="60" fill={WOOD} {...line} />
      <rect x="136" y="156" width="28" height="12" rx="2" fill={INK} />
      <circle cx="145" cy="162" r="3.5" fill={PAPER} />
      <circle cx="155" cy="162" r="3.5" fill={PAPER} />
      <circle cx="150" cy="134" r="6" fill={glow} {...line} strokeWidth="3" />
      <path d="M112 208H188V218H112Z" fill={trim} {...line} />
      <path d="M0 218H300" {...line} />
    </svg>
  );
}

// ---- The ways --------------------------------------------------------------------------------------

/** Each in a box 120 by 170 that stands on its bottom edge. */
const WAYS: Readonly<Record<string, ReactElement>> = {
  walk: (
    <>
      <path d="M44 166L54 30H66L76 166Z" fill="#8d93b8" {...line} />
      <path d="M60 150V126M60 108V88M60 72V58" stroke={PAPER} strokeWidth="5" strokeLinecap="round" />
      <path d="M8 166H112" {...line} />
    </>
  ),
  pizza: (
    <>
      <path d="M12 106L60 84L108 106L60 130Z" fill="#f2d3a0" {...line} />
      <path d="M12 106V124L60 148L108 124V106L60 130Z" fill="#dcae6c" {...line} />
      <path d="M12 106L24 48L74 26L60 84Z" fill="#f2d3a0" {...line} />
      <path d="M34 106L60 94L86 106L60 119Z" fill="#ffcf40" {...line} strokeWidth="3" />
      <circle cx="54" cy="106" r="4.5" fill="#e0432f" />
      <circle cx="68" cy="107" r="4.5" fill="#e0432f" />
    </>
  ),
  speaker: (
    <>
      <rect x="28" y="36" width="64" height="130" rx="8" fill="#2c3a6b" {...line} />
      <circle cx="60" cy="68" r="15" fill={PAPER} {...line} />
      <circle cx="60" cy="68" r="5" fill={INK} />
      <circle cx="60" cy="122" r="25" fill={PAPER} {...line} />
      <circle cx="60" cy="122" r="9" fill={INK} />
      <path d="M104 60q9 14 0 28M16 60q-9 14 0 28" fill="none" {...line} />
    </>
  ),
  gate: (
    <>
      <path d="M14 166V44M106 166V44" stroke={INK} strokeWidth="16" strokeLinecap="round" />
      <path d="M14 164V46M106 164V46" stroke={PAPER} strokeWidth="7" strokeLinecap="round" />
      <path d="M26 74L74 58V158L26 166Z" fill={WOOD} {...line} />
      <path d="M26 104L74 90M26 138L74 128M42 70V162M58 64V160" {...line} strokeWidth="3.5" />
    </>
  ),
  fence: (
    <>
      {[6, 34, 62, 90].map((x) => (
        <path key={x} d={`M${x} 166V66L${x + 12} 50L${x + 24} 66V166Z`} fill={PAPER} {...line} />
      ))}
      <path d="M4 88H116M4 138H116" stroke={INK} strokeWidth="13" />
      <path d="M6 88H114M6 138H114" stroke="#dcd6c3" strokeWidth="5" />
      <path d="M60 34V12M50 21L60 10L70 21" fill="none" {...line} stroke="#ffd635" strokeWidth="7" />
    </>
  ),
  hedge: (
    <>
      <path d="M8 166V96q-4-26 20-28q4-24 30-20q22-14 36 8q24 4 18 32V166Z" fill="#3f9b52" {...line} />
      <path d="M44 166q-2-58 16-60q20 2 18 60Z" fill={INK} />
      <path d="M26 96q8-8 16 0M78 84q8-8 16 0M22 132q6-6 12 0M88 128q6-6 12 0" fill="none" stroke="#2b7a3e" strokeWidth="5" strokeLinecap="round" />
    </>
  ),
  front: (
    <>
      <rect x="20" y="26" width="80" height="140" fill="#e0563f" {...line} />
      <rect x="32" y="74" width="24" height="34" fill="#c33f2b" {...line} strokeWidth="3.5" />
      <rect x="64" y="74" width="24" height="34" fill="#c33f2b" {...line} strokeWidth="3.5" />
      <rect x="32" y="120" width="56" height="34" fill="#c33f2b" {...line} strokeWidth="3.5" />
      <rect x="38" y="40" width="44" height="20" rx="3" fill={INK} />
      <circle cx="90" cy="114" r="5" fill="#ffd635" {...line} strokeWidth="3" />
    </>
  ),
  kitchen: (
    <>
      <rect x="20" y="26" width="80" height="140" fill="#dfe6f2" {...line} />
      <rect x="34" y="42" width="52" height="48" fill="#ffe27a" {...line} />
      <path d="M60 42V90M34 66H86" {...line} strokeWidth="3.5" />
      <path d="M34 108H86M34 124H86M34 140H86" stroke="#9aa6c4" strokeWidth="5" strokeLinecap="round" />
      <circle cx="90" cy="108" r="5" fill="#8d93b8" {...line} strokeWidth="3" />
    </>
  ),
  friend: (
    <>
      <path d="M10 166q-2-56 26-58q28 2 26 58Z" fill="#ff8fb1" {...line} />
      <circle cx="36" cy="84" r="21" fill="#c98b5a" {...line} />
      <path d="M58 166q-2-56 26-58q28 2 26 58Z" fill="#7cf29a" {...line} />
      <circle cx="84" cy="84" r="21" fill="#f0c49a" {...line} />
      <path d="M14 80q0-28 24-24q20 2 18 20q-20 4-26-6q-4 10-16 10ZM64 76q4-24 24-20q18 4 16 26q-10-2-14-12q-10 8-26 6Z" fill={INK} />
      <path d="M44 128q16 10 32 0" fill="none" {...line} />
      <path d="M32 12H90V40H70L60 50L56 40H32Z" fill={PAPER} {...line} />
      <path d="M46 26H76" {...line} strokeWidth="4" />
    </>
  ),
  middle: (
    <>
      {[0, 1, 2, 3, 4].map((i) => (
        <path key={i} d={`M${8 + i * 9} ${142 - i * 26}H${112 - i * 9}V${166 - i * 26}H${8 + i * 9}Z`} fill={i % 2 ? '#b9794a' : WOOD} {...line} />
      ))}
      <path d="M38 166L48 38H72L82 166Z" fill="#e0432f" {...line} strokeWidth="3.5" />
      <path d="M42 142H78M44 116H76M46 90H74M47 64H73" {...line} strokeWidth="3" />
    </>
  ),
  rail: (
    <>
      <path d="M10 166V146H34V122H58V98H82V74H110V166Z" fill={WOOD} {...line} />
      <path d="M20 146V92M46 122V66M70 98V42M96 74V20" stroke={INK} strokeWidth="6" />
      <path d="M12 98L104 12" stroke={INK} strokeWidth="15" strokeLinecap="round" />
      <path d="M12 98L104 12" stroke="#ffd635" strokeWidth="6" strokeLinecap="round" />
    </>
  ),
  back: (
    <>
      <path d="M16 166V60q0-36 44-36q44 0 44 36V166Z" fill={INK} {...line} />
      <path d="M30 166V150H52V132H72V114H92V166Z" fill="#6f76a3" {...line} strokeWidth="3.5" />
      <path d="M60 24V48" {...line} stroke={PAPER} strokeWidth="3" />
      <path d="M50 58q0-12 10-12t10 12Z" fill="#ffe27a" {...line} strokeWidth="3" />
    </>
  ),
  crowd: (
    <>
      {[[26, 74, '#ff8fb1', '#8a5a3b'], [62, 58, '#ffd635', '#f0c49a'], [96, 78, '#51e9f4', '#c98b5a'], [42, 104, '#7cf29a', '#f0c49a'], [80, 108, '#ff7a1a', '#5f3d28']].map(([x, y, top, skin]) => (
        <g key={`${x}`}>
          <path d={`M${Number(x) - 21} 166V${Number(y) + 38}q2-18 21-18t21 18V166Z`} fill={String(top)} {...line} strokeWidth="4" />
          <circle cx={x} cy={y} r="15" fill={String(skin)} {...line} strokeWidth="4" />
          <path d={`M${Number(x) - 15} ${y}q0-17 15-17t15 17q-14-9-30 0Z`} fill={INK} />
        </g>
      ))}
    </>
  ),
  wall: (
    <>
      <rect x="62" y="18" width="52" height="148" fill="#b85a48" {...line} />
      <path d="M62 44H114M62 70H114M62 96H114M62 122H114M62 148H114M88 18V44M76 44V70M100 44V70M88 70V96M76 96V122M100 96V122M88 122V148" {...line} strokeWidth="3" />
      <path d="M62 24q-40 8-52 0M62 24" fill="none" {...line} strokeWidth="3" />
      {[[16, 30, '#ffd635'], [32, 33, '#51e9f4'], [48, 31, '#ff8fb1']].map(([x, y, c]) => (
        <circle key={`${x}`} cx={x} cy={y} r="5" fill={String(c)} {...line} strokeWidth="3" />
      ))}
      <path d="M52 166V80" {...line} strokeDasharray="2 14" stroke="#ffd635" strokeWidth="7" />
    </>
  ),
  booth: (
    <>
      <path d="M6 166V92H114V166Z" fill="#2c3a6b" {...line} />
      <path d="M0 78H120V96H0Z" fill="#51e9f4" {...line} />
      <circle cx="34" cy="64" r="17" fill={INK} {...line} stroke={PAPER} strokeWidth="3.5" />
      <circle cx="86" cy="64" r="17" fill={INK} {...line} stroke={PAPER} strokeWidth="3.5" />
      <circle cx="34" cy="64" r="5" fill="#ff8fb1" />
      <circle cx="86" cy="64" r="5" fill="#ffd635" />
      <path d="M24 148V128M40 148V112M56 148V122M72 148V108M88 148V126M100 148V136" stroke="#7cf29a" strokeWidth="8" />
    </>
  ),
};
export const WAY_IDS: readonly string[] = Object.keys(WAYS);

export function WayArt({ id }: { readonly id: string }): ReactElement {
  return (
    <svg viewBox="0 0 120 170" className="hs-way-art" aria-hidden="true">
      {WAYS[id]}
    </svg>
  );
}

/** What is in the visitor's hands. */
export function ItemArt({ id }: { readonly id: rules.Item }): ReactElement {
  return (
    <svg viewBox="0 0 120 170" className="hs-item" aria-hidden="true">
      {WAYS[id]}
    </svg>
  );
}

// ---- The eyes, and the two people --------------------------------------------------------------------

/** The slot in the door. The eyes are on the left, middle or right way; shut while there is nothing to go by. */
export function Eyes({ on }: { readonly on: number | null }): ReactElement {
  return (
    <svg viewBox="0 0 240 92" className="hs-eyes" data-on={on ?? 'shut'} aria-hidden="true">
      <rect x="4" y="4" width="232" height="84" rx="12" fill={WOOD} {...line} />
      <rect x="22" y="20" width="196" height="52" rx="6" fill={INK} />
      {on === null ? (
        <path d="M50 48q26 14 52 0M138 48q26 14 52 0" fill="none" stroke={PAPER} strokeWidth="6" strokeLinecap="round" />
      ) : (
        <>
          <ellipse cx="76" cy="46" rx="30" ry="21" fill="#fff" />
          <ellipse cx="164" cy="46" rx="30" ry="21" fill="#fff" />
          <g className="hs-pupils" style={{ transform: `translateX(${(on - 1) * 16}px)` }}>
            <circle cx="76" cy="49" r="11" fill={INK} />
            <circle cx="164" cy="49" r="11" fill={INK} />
          </g>
          <path d="M40 18L106 34V18ZM200 18L134 34V18Z" fill={INK} />
        </>
      )}
    </svg>
  );
}

/** Whoever has the door: a list, a flashlight, and no name. */
export function Doorman(): ReactElement {
  return (
    <svg viewBox="0 0 100 150" aria-hidden="true">
      <path d="M12 148V88q2-26 38-26t38 26V148Z" fill={INK} stroke={PAPER} strokeWidth="5" strokeLinejoin="round" />
      <circle cx="50" cy="38" r="24" fill="#c98b5a" {...line} stroke={PAPER} />
      <path d="M25 36q0-26 25-26t25 26Z" fill="#e0432f" stroke={PAPER} strokeWidth="5" strokeLinejoin="round" />
      <path d="M34 42H46M54 42H66" stroke={INK} strokeWidth="6" strokeLinecap="round" />
      <path d="M42 54H58" stroke={INK} strokeWidth="4" strokeLinecap="round" />
      <rect x="54" y="88" width="32" height="42" rx="3" fill={PAPER} {...line} strokeWidth="4" />
      <path d="M61 100H79M61 110H79M61 120H72" stroke="#8d93b8" strokeWidth="4" strokeLinecap="round" />
    </svg>
  );
}

/** Whoever is trying to get in: a hood and nothing to know them by. */
export function Guest(): ReactElement {
  return (
    <svg viewBox="0 0 100 150" aria-hidden="true">
      <path d="M14 148V94q2-28 36-28t36 28V148Z" fill="#ffd635" {...line} />
      <path d="M20 54q-2-44 30-44t30 44q-4 26-30 26T20 54Z" fill="#ffd635" {...line} />
      <ellipse cx="50" cy="50" rx="19" ry="21" fill={INK} />
      <circle cx="43" cy="48" r="4" fill={PAPER} />
      <circle cx="57" cy="48" r="4" fill={PAPER} />
      <path d="M34 148V116H66V148" fill="none" {...line} strokeWidth="4" />
    </svg>
  );
}
