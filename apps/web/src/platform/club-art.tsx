// apps/web — the eight pictures an event can carry (docs/CLUBS.md). Ours, never an upload: flat shapes with
// one heavy outline on the picture's own color, like the covers in the arcade.
import type { ReactElement } from 'react';
import type { clubs } from '@quad/core';

const INK = '#0b0d1c';
const PAPER = '#f7f4ea';
const line = { stroke: INK, strokeWidth: 5, strokeLinejoin: 'round', strokeLinecap: 'round' } as const;

export const PICTURE: Readonly<Record<clubs.Picture, { readonly label: string; readonly color: string; readonly art: ReactElement }>> = {
  music: {
    label: 'Music', color: '#ff4d8f',
    art: (
      <>
        <path d="M42 86V30L92 18V74" fill="none" {...line} strokeWidth="9" />
        <path d="M42 46L92 34" {...line} strokeWidth="12" />
        <ellipse cx="31" cy="88" rx="15" ry="12" fill={PAPER} {...line} />
        <ellipse cx="81" cy="76" rx="15" ry="12" fill={PAPER} {...line} />
      </>
    ),
  },
  food: {
    label: 'Food', color: '#ffd635',
    art: (
      <>
        <path d="M22 50q4-32 38-32q34 0 38 32Z" fill="#e08a3a" {...line} />
        <path d="M18 62q10 12 21 0q11 12 21 0q11 12 21 0q10 12 21 0V50H18Z" fill="#5cb646" {...line} />
        <rect x="20" y="64" width="80" height="13" fill="#7a3b2e" {...line} />
        <path d="M22 78H98q0 20-18 20H40q-18 0-18-20Z" fill="#e08a3a" {...line} />
        <path d="M46 32l5 4M62 28l4 5M78 34l-4 4" stroke={PAPER} strokeWidth="5" strokeLinecap="round" />
      </>
    ),
  },
  games: {
    label: 'Games', color: '#8f7bd6',
    art: (
      <>
        <path d="M44 88q6-16 3-32l-9 2q-9-4-6-12q16-8 18-24l10 6q28 6 27 60Z" fill={PAPER} {...line} />
        <circle cx="58" cy="44" r="4" fill={INK} />
        <path d="M34 90H98V104H34Z" fill={PAPER} {...line} />
      </>
    ),
  },
  talk: {
    label: 'Talk', color: '#51e9f4',
    art: (
      <>
        <rect x="44" y="12" width="32" height="54" rx="16" fill={PAPER} {...line} />
        <path d="M44 30H76M44 44H76" {...line} strokeWidth="4" />
        <path d="M30 48q0 32 30 32q30 0 30-32M60 80V102M42 104H78" fill="none" {...line} strokeWidth="7" />
      </>
    ),
  },
  sport: {
    label: 'Sport', color: '#ff7a1a',
    art: (
      <>
        <circle cx="60" cy="58" r="42" fill={PAPER} {...line} />
        <path d="M60 40L78 53L71 74H49L42 53Z" fill={INK} {...line} />
        <path d="M60 40V17M78 53L99 45M71 74L84 91M49 74L36 91M42 53L21 45" {...line} />
      </>
    ),
  },
  art: {
    label: 'Art', color: '#7cf29a',
    art: (
      <>
        <path d="M60 16q44 2 44 40q0 24-26 20q-14-2-12 10q2 16-16 14q-34-4-34-42q2-40 44-42Z" fill={PAPER} {...line} />
        <circle cx="42" cy="48" r="8" fill="#e0432f" {...line} strokeWidth="4" />
        <circle cx="62" cy="34" r="8" fill="#ffd635" {...line} strokeWidth="4" />
        <circle cx="84" cy="44" r="8" fill="#2743ff" {...line} strokeWidth="4" />
        <circle cx="38" cy="72" r="8" fill="#3f9b52" {...line} strokeWidth="4" />
      </>
    ),
  },
  film: {
    label: 'Film', color: '#e0563f',
    art: (
      <>
        <rect x="16" y="44" width="88" height="56" rx="6" fill={PAPER} {...line} />
        <path d="M14 38L98 16L102 32L18 54Z" fill={INK} {...line} />
        <path d="M34 34L44 46M56 28L66 40M78 22L88 34" stroke={PAPER} strokeWidth="8" />
        <path d="M52 60L74 72L52 86Z" fill="#e0563f" {...line} />
      </>
    ),
  },
  help: {
    label: 'Help out', color: '#ffb3cf',
    art: (
      <>
        <path d="M60 78q-34-18-34-38q0-16 16-16q12 0 18 12q6-12 18-12q16 0 16 16q0 20-34 38Z" fill="#e0432f" {...line} />
        <path d="M12 84H34q12 0 18 8H78q10 2 4 10H40L12 100Z" fill="#f0c49a" {...line} />
      </>
    ),
  },
};

export function EventPicture({ id }: { readonly id: clubs.Picture }): ReactElement {
  const { color, art } = PICTURE[id];
  return (
    <svg viewBox="0 0 120 116" className="wo-pic" style={{ background: color }} aria-hidden="true">
      {art}
    </svg>
  );
}

/** Three posters side by side: the way to What's on from the arcade. */
export function WhatsOnArt(): ReactElement {
  return (
    <svg viewBox="0 0 300 116" aria-hidden="true">
      {(['food', 'music', 'sport'] as const).map((id, i) => (
        <g key={id} transform={`translate(${i * 92 + 4} 4) rotate(${(i - 1) * 4} 54 52)`}>
          <rect width="104" height="106" rx="12" fill={PICTURE[id].color} {...line} />
          <g transform="translate(4 4) scale(0.8)">{PICTURE[id].art}</g>
        </g>
      ))}
    </svg>
  );
}
