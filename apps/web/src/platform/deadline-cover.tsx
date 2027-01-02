// apps/web — Drunk Deadline's cover on the arcade. In a file of its own, fetched only for a player who may
// see the game (adult-covers.tsx), so nobody else's page carries its name or its picture (ADR-0050).
import type { ReactElement } from 'react';

const INK = '#0b0d1c';
/** Hair from behind: thirteen tufts round a head. */
const HAIR = Array.from({ length: 26 }, (_, i) => {
  const a = (i / 26) * Math.PI * 2;
  const r = i % 2 === 0 ? 50 : 60 + ((i * 7) % 5) * 2;
  return `${(150 + Math.cos(a) * r * 1.06).toFixed(1)} ${(306 + Math.sin(a) * r).toFixed(1)}`;
}).join('L');

/** Each line of the sign: where it stands, how big, and how wide it is set. */
const SIGN = {
  two: [{ y: 56, size: 46, wide: 196 }, { y: 98, size: 40, wide: 252 }],
  one: [{ y: 84, size: 54, wide: 264 }],
} as const;

/** `name` is what the game is called where the player is (ADR-0062): two words on the site, one in the iPhone app. */
export default function DeadlineCover({ name }: { readonly name: string }): ReactElement {
  const words = name.split(' ');
  const sign = words.length > 1 ? SIGN.two : SIGN.one;
  return (
    <svg className="ac-art" viewBox="0 0 300 400" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">
      <rect width="300" height="400" fill="#43367a" />
      <path d="M0 46H300M0 92H300M0 138H300M70 0V46M210 0V46M30 46V92M170 46V92M70 92V138M250 92V138" stroke="#352a66" strokeWidth="4" />
      <rect y="250" width="300" height="150" fill="#a8643c" />
      <path d="M0 250H300" stroke={INK} strokeWidth="6" />
      {sign.map(({ y, size, wide }, i) => (
        <text key={y} className="ac-art-display" x="150" y={y} fontSize={size} fill="#f7f4ea" stroke={INK} strokeWidth="9" paintOrder="stroke" strokeLinejoin="round" textAnchor="middle" textLength={wide} lengthAdjust="spacingAndGlyphs">
          {words[i]}
        </text>
      ))}
      <rect x="38" y="114" width="224" height="150" rx="12" fill="#2a2f4a" stroke={INK} strokeWidth="6" />
      <rect x="50" y="126" width="200" height="132" rx="4" fill="#2743ff" stroke={INK} strokeWidth="4" />
      <text className="ac-art-display" x="150" y="176" fontSize="44" fill="#f7f4ea" textAnchor="middle" textLength="164" lengthAdjust="spacingAndGlyphs">
        11:59
      </text>
      <rect x="98" y="194" width="104" height="38" rx="10" fill={INK} />
      <rect x="95" y="190" width="104" height="38" rx="10" fill="#3ddc84" stroke={INK} strokeWidth="4" />
      <text className="ac-art-display" x="147" y="216" fontSize="19" fill={INK} textAnchor="middle" textLength="80" lengthAdjust="spacingAndGlyphs">
        SUBMIT
      </text>
      <path d="M30 262H270L286 352H14Z" fill="#d5daee" stroke={INK} strokeWidth="6" strokeLinejoin="round" />
      <path d="M44 272H256L266 332H34Z" fill="#9fa7ca" />
      <g fill="#fff" stroke={INK} strokeWidth="4" strokeLinejoin="round">
        <path d="M50 276H84L82 300H46ZM92 276H126L125 300H90ZM134 276H168V300H133ZM176 276H210L212 300H177ZM218 276H250L256 300H220Z" />
        <path d="M44 306H80L78 330H40ZM220 306H256L262 330H222Z" />
      </g>
      <g className="ac-d-nod">
        <path d="M-10 424C10 380 30 372 42 334M310 424C290 380 270 372 258 334" fill="none" stroke={INK} strokeWidth="46" strokeLinecap="round" />
        <path d="M-10 424C10 380 30 372 42 334M310 424C290 380 270 372 258 334" fill="none" stroke="#ff6b5e" strokeWidth="35" strokeLinecap="round" />
        <g fill="#d8935f" stroke={INK} strokeWidth="5">
          <rect x="24" y="304" width="38" height="36" rx="14" />
          <rect x="238" y="304" width="38" height="36" rx="14" />
        </g>
        <path d="M26 420C40 372 100 360 150 360C200 360 260 372 274 420Z" fill="#ff6b5e" stroke={INK} strokeWidth="6" />
        <path d={`M${HAIR}Z`} fill="#3b2346" stroke={INK} strokeWidth="6" strokeLinejoin="round" />
        <path d="M112 292Q122 270 142 266M104 318Q112 342 128 350M160 264Q186 274 194 296" fill="none" stroke="#5b3a6b" strokeWidth="6" strokeLinecap="round" />
        <g transform="translate(172 322) rotate(-38)">
          <rect x="-36" y="-6" width="64" height="12" rx="2" fill="#ffd635" stroke={INK} strokeWidth="4" />
          <path d="M28 -6L42 0L28 6Z" fill="#f3d7a8" stroke={INK} strokeWidth="3" strokeLinejoin="round" />
        </g>
      </g>
    </svg>
  );
}
