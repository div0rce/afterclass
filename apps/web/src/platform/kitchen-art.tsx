// apps/web: everything drawn for Order Up (docs/KITCHEN.md). Flat shapes with ink outlines, lit from the
// upper left, like the covers. Food is drawn once raw, once ready and once spoiled, and each state has a
// shape of its own, so nobody has to tell two colors apart to know what is on the counter.
import type { ReactElement, ReactNode } from 'react';
import type { party } from '@quad/core';

type Part = party.orderUp.Part;
type Station = party.orderUp.Station;
type State = party.orderUp.FoodView['state'];

const INK = '#0b0d1c';
const PAPER = '#f7f4ea';
const LINE = { stroke: INK, strokeWidth: 3, strokeLinejoin: 'round', strokeLinecap: 'round' } as const;

const CHAR = '#2c2523';
const smoke = <path d="M22 14q-5-5 0-10M34 12q-5-5 0-10M46 14q-5-5 0-10" fill="none" stroke="#6b6570" strokeWidth="3" strokeLinecap="round" />;

const disc = (fill: string, marks: ReactNode): ReactElement => (
  <>
    <circle cx="32" cy="34" r="23" fill={fill} {...LINE} />
    {marks}
  </>
);
const slice = (crust: string, crumb: string, top?: ReactNode): ReactElement => (
  <>
    <path d="M12 22q0-12 20-12t20 12q0 6-4 8v22q0 3-3 3H19q-3 0-3-3V30q-4-2-4-8Z" fill={crust} {...LINE} />
    <path d="M18 23q0-7 14-7t14 7q0 3-4 4v22H22V27q-4-1-4-4Z" fill={crumb} />
    {top}
  </>
);
const sticks = (fill: string): ReactElement => (
  <>
    {[[16, 14, -8], [24, 8, -3], [32, 6, 0], [40, 9, 4], [47, 15, 9]].map(([x, y, turn]) => (
      <rect key={x} x={(x as number) - 4} y={y} width="8" height="32" fill={fill} {...LINE} strokeWidth="2.5" transform={`rotate(${turn} ${x} 46)`} />
    ))}
    <path d="M10 30h44l-5 28H15Z" fill="#ff4d3d" {...LINE} />
    <path d="M22 30q10 10 20 0" fill={PAPER} {...LINE} strokeWidth="2.5" />
  </>
);
const strips = (fill: string, crisp: string | null): ReactElement => (
  <>
    {[[14, -14], [30, -6], [46, 6]].map(([x, turn], i) => (
      <g key={x} transform={`rotate(${turn} ${x} 34)`}>
        <rect x={(x as number) - 7} y={12 + i * 2} width="15" height="42" rx="7.5" fill={fill} {...LINE} />
        {crisp ? <path d={`M${(x as number) - 2} ${22 + i * 2}h4M${(x as number) - 1} ${32 + i * 2}h5M${(x as number) - 3} ${42 + i * 2}h4`} stroke={crisp} strokeWidth="3" strokeLinecap="round" /> : null}
      </g>
    ))}
  </>
);
const cup = (inside: ReactNode): ReactElement => (
  <>
    <path d="M14 18h36l-5 40H19Z" fill={PAPER} {...LINE} />
    {inside}
  </>
);

const FOOD: Readonly<Record<Part, Readonly<Record<State, ReactElement>>>> = {
  patty: {
    raw: disc('#f09a96', <path d="M22 28h4M36 24h5M30 38h4M42 38h3M24 44h4" stroke="#fbd3cf" strokeWidth="4" strokeLinecap="round" />),
    ready: disc('#8a4a22', <path d="M17 26 41 50M24 19 48 43M33 14 52 33" stroke="#4d2510" strokeWidth="4" strokeLinecap="round" />),
    burnt: <>{disc(CHAR, <path d="M22 30l8 6 4-5 9 8" fill="none" stroke="#6b5750" strokeWidth="3" />)}{smoke}</>,
  },
  toast: {
    raw: slice('#d9a25c', '#fbeecb'),
    ready: slice('#8d501d', '#e39a3c', <rect x="26" y="28" width="13" height="11" rx="2" fill="#ffe873" {...LINE} strokeWidth="2.5" transform="rotate(-10 32 34)" />),
    burnt: <>{slice('#171213', CHAR)}{smoke}</>,
  },
  fries: {
    raw: (
      <>
        <path d="M12 38q-2-20 18-25 20-3 23 14 2 20-14 26-22 6-27-15Z" fill="#c9965a" {...LINE} />
        <path d="M24 26h3M38 22h3M43 36h3M28 42h3" stroke="#7d5325" strokeWidth="4" strokeLinecap="round" />
      </>
    ),
    ready: sticks('#ffd23f'),
    burnt: <>{sticks(CHAR)}</>,
  },
  tenders: { raw: strips('#f8c9bb', null), ready: strips('#e8952c', '#9b5512'), burnt: <>{strips(CHAR, '#6b5750')}{smoke}</> },
  lettuce: {
    raw: (
      <>
        <path d="M32 9q9-3 13 4 9 2 8 12 6 7 0 14 0 10-9 12-5 7-12 4-8 3-12-4-10-2-9-12-6-7 0-14 0-10 9-12 4-6 12-4Z" fill="#63c132" {...LINE} />
        <path d="M32 54V22M32 40l-12-9M32 36l12-9M32 50l-9-6M32 48l9-6" fill="none" stroke="#d3f5a8" strokeWidth="3" strokeLinecap="round" />
      </>
    ),
    ready: (
      <>
        {['M8 40q8-10 16-2t16-4 16 4', 'M10 50q8-9 15-1t15-3 14 3', 'M16 30q7-9 14-1t18-3'].map((d, i) => (
          <g key={d} fill="none" strokeLinecap="round">
            <path d={d} stroke={INK} strokeWidth="12" />
            <path d={d} stroke={i === 1 ? '#a5e35c' : '#63c132'} strokeWidth="7" />
          </g>
        ))}
      </>
    ),
    burnt: <circle cx="32" cy="34" r="20" fill={CHAR} {...LINE} />,
  },
  tomato: {
    raw: (
      <>
        <path d="M32 17q22-5 23 17 0 22-23 23Q9 56 9 34q1-22 23-17Z" fill="#ff4d3d" {...LINE} />
        <path d="M32 20 21 15l8-1 3-8 3 8 8 1Z" fill="#3c9a2b" {...LINE} strokeWidth="2.5" />
      </>
    ),
    ready: (
      <>
        {[[24, 27], [40, 41]].map(([x, y]) => (
          <g key={x} transform={`translate(${x} ${y})`}>
            <circle r="17" fill="#ff4d3d" {...LINE} />
            <circle r="11" fill="#ffb09f" />
            <path d="M0-9V9M-8-5 8 5M-8 5 8-5" stroke="#ff4d3d" strokeWidth="3" />
          </g>
        ))}
      </>
    ),
    burnt: <circle cx="32" cy="34" r="20" fill={CHAR} {...LINE} />,
  },
  scoop: {
    raw: (
      <>
        <path d="M10 22h44l-4 34H14Z" fill={PAPER} {...LINE} />
        <path d="M13 32h38l-2 14H15Z" fill="#ff8fb8" />
        <rect x="7" y="12" width="50" height="11" rx="4" fill="#ff8fb8" {...LINE} />
      </>
    ),
    ready: (
      <>
        <path d="M18 34h28L32 61Z" fill="#dd9a4b" {...LINE} />
        <path d="M24 36l12 12M40 36 28 48" stroke="#9b6122" strokeWidth="2.5" />
        <path d="M13 34q-3-25 19-25t19 25q-5 5-9 0-5 5-10 0-5 5-10 0-4 5-9 0Z" fill="#ff8fb8" {...LINE} />
        <path d="M23 20q3-5 8-5" stroke="#fff" strokeWidth="4" strokeLinecap="round" fill="none" />
      </>
    ),
    burnt: <circle cx="32" cy="34" r="20" fill={CHAR} {...LINE} />,
  },
  soda: {
    raw: cup(<ellipse cx="32" cy="18" rx="18" ry="5" fill="#c9c4b4" {...LINE} />),
    ready: (
      <>
        <path d="M36 16 42 2h8" fill="none" {...LINE} strokeWidth="7" />
        <path d="M36 16 42 3h7" fill="none" stroke="#ff4d3d" strokeWidth="3" />
        {cup(<path d="M17 30h30l-2 16H19Z" fill="#ff4d3d" />)}
        <rect x="11" y="13" width="42" height="8" rx="3" fill="#fff" {...LINE} />
      </>
    ),
    burnt: (
      <>
        <path d="M6 52q-2-9 10-8 4-10 16-6 12-5 15 5 13-1 11 8-1 8-26 8T6 52Z" fill="#7a3b1b" {...LINE} />
        <g transform="rotate(-72 34 34) translate(4 -4) scale(.8)">{cup(null)}</g>
      </>
    ),
  },
};

export function FoodArt({ part, state }: { readonly part: Part; readonly state: State }): ReactElement {
  return (
    <svg className="kt-food" viewBox="0 0 64 64" aria-hidden="true" focusable="false">
      {FOOD[part][state]}
    </svg>
  );
}

const SIGN: Readonly<Record<Station, ReactElement>> = {
  grill: <path d="M4 20h24M7 25h18M16 3q7 6 5 11a5 5 0 0 1-10 0q0-3 2-5 1 3 2 3 2-4 1-9Z" />,
  fryer: <path d="M5 12h22l-3 14H8ZM10 12l2 14M16 12v14M22 12l-2 14M16 12V3h6" />,
  board: <path d="M4 26h24M6 20 22 4q6 5 4 9l-9 9ZM6 20l-2 3" />,
  cold: <path d="M16 3v26M5 9l22 14M27 9 5 23M12 5l4 4 4-4M12 27l4-4 4 4" />,
  drinks: <path d="M8 11h16l-2 17H10ZM6 11h20M17 11l2-8h4" />,
  window: <path d="M5 23q0-13 11-13t11 13ZM3 27h26M16 10V6M13 5h6" />,
};

/** A station's sign: on its owner's phone, and on the edge of the phone next to it. */
export function StationSign({ station }: { readonly station: Station }): ReactElement {
  return (
    <svg className="kt-sign" viewBox="0 0 32 32" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      {SIGN[station]}
    </svg>
  );
}

const each = <T,>(n: number, draw: (i: number) => T): T[] => Array.from({ length: n }, (_, i) => draw(i));

const TOP: Readonly<Record<Station, ReactElement>> = {
  grill: (
    <>
      <rect width="300" height="200" fill="#ff6a2b" />
      <path d="M0 30q40-20 80 0t80 0 80 0 80 0M0 110q40-20 80 0t80 0 80 0 80 0M0 180q40-20 80 0t80 0 80 0 80 0" stroke="#ffc53d" strokeWidth="14" fill="none" />
      {each(11, (i) => (
        <g key={i}>
          <rect x="-5" y={i * 20 - 4} width="310" height="13" fill={INK} />
          <rect x="-5" y={i * 20 - 4} width="310" height="4" fill="#4a5064" />
        </g>
      ))}
    </>
  ),
  fryer: (
    <>
      <rect width="300" height="200" fill="#aeb9c4" />
      {[12, 156].map((x) => (
        <g key={x}>
          <rect x={x} y="14" width="132" height="172" rx="12" fill="#f0b429" stroke={INK} strokeWidth="5" />
          <path d={each(6, (i) => `M${x + 20 + i * 19} 16V184`).join('') + each(8, (i) => `M${x + 2} ${34 + i * 20}H${x + 130}`).join('')} stroke="#9c6a10" strokeWidth="2.5" />
          {[[24, 40, 7], [96, 34, 5], [40, 150, 6], [108, 138, 8], [70, 168, 4]].map(([cx, cy, r]) => (
            <circle key={cx} cx={x + (cx as number)} cy={cy} r={r} fill="#ffe28a" />
          ))}
        </g>
      ))}
    </>
  ),
  board: (
    <>
      <rect width="300" height="200" fill="#7c8794" />
      <rect x="14" y="14" width="272" height="172" rx="18" fill="#d3964f" stroke={INK} strokeWidth="5" />
      <path d="M30 40h180M52 72h210M30 124h250" stroke="#a86c2c" strokeWidth="5" strokeLinecap="round" />
      <g transform="translate(92 148)">
        <path d="M0 0h74v22H30Q8 22 0 0Z" fill="#eef3f6" stroke={INK} strokeWidth="5" strokeLinejoin="round" />
        <rect x="74" y="0" width="42" height="15" rx="6" fill={INK} />
      </g>
    </>
  ),
  cold: (
    <>
      <rect width="300" height="200" fill="#9fdcf0" />
      {[[10, 12, 12], [72, 4, -8], [140, 16, 20], [214, 6, -14], [250, 62, 8], [4, 84, -18], [30, 146, 10], [110, 152, -12], [184, 146, 16], [252, 138, -6]].map(([x, y, turn]) => (
        <g key={`${x}-${y}`} transform={`rotate(${turn} ${(x as number) + 24} ${(y as number) + 20})`}>
          <rect x={x} y={y} width="48" height="42" rx="8" fill="#e4f8ff" stroke="#3f9dbd" strokeWidth="4" />
          <path d={`M${(x as number) + 10} ${(y as number) + 12}h14`} stroke="#fff" strokeWidth="6" strokeLinecap="round" />
        </g>
      ))}
    </>
  ),
  drinks: (
    <>
      <rect width="300" height="200" fill="#e23b33" />
      <rect y="150" width="300" height="50" fill="#59606f" />
      <path d={each(13, (i) => `M${i * 25} 158v34`).join('')} stroke={INK} strokeWidth="6" />
      <rect x="92" y="-6" width="116" height="42" rx="10" fill="#cfd7de" stroke={INK} strokeWidth="5" />
      <path d="M140 36h20v16h-20Z" fill={INK} />
      <circle cx="46" cy="44" r="14" fill={PAPER} stroke={INK} strokeWidth="5" />
      <circle cx="254" cy="44" r="14" fill="#ffd23f" stroke={INK} strokeWidth="5" />
    </>
  ),
  window: (
    <>
      <rect width="300" height="200" fill="#c6cfd8" />
      <path d="M0 0h300v20H0Z" fill={INK} />
      <path d="M60 20h180l44 180H16Z" fill="#fff0b8" />
      <path d="M0 176h300v24H0Z" fill="#8a95a3" />
      <path d="M0 176h300" stroke={INK} strokeWidth="5" />
    </>
  ),
};

/** The top of a station, seen from above: what its owner works on. */
export function StationTop({ station }: { readonly station: Station }): ReactElement {
  return (
    <svg className="kt-top" viewBox="0 0 300 200" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">
      {TOP[station]}
    </svg>
  );
}

export function Plate(): ReactElement {
  return (
    <svg className="kt-plate-art" viewBox="0 0 200 200" aria-hidden="true" focusable="false">
      <circle cx="106" cy="107" r="90" fill={INK} />
      <circle cx="100" cy="100" r="90" fill={PAPER} stroke={INK} strokeWidth="5" />
      <circle cx="100" cy="100" r="64" fill="#fff" stroke="#d6d0bf" strokeWidth="5" />
    </svg>
  );
}

export function Bell(): ReactElement {
  return (
    <svg className="kt-bell-art" viewBox="0 0 64 64" aria-hidden="true" focusable="false">
      <path d="M8 46q0-28 24-28t24 28Z" fill="#ffd23f" {...LINE} strokeWidth="4" />
      <path d="M17 38q2-12 12-13" fill="none" stroke="#fff6cf" strokeWidth="4" strokeLinecap="round" />
      <rect x="4" y="46" width="56" height="10" rx="4" fill={INK} />
      <path d="M32 18v-6M26 11h12" {...LINE} strokeWidth="5" />
    </svg>
  );
}

export function Flames(): ReactElement {
  return (
    <svg className="kt-flames" viewBox="0 0 200 160" preserveAspectRatio="none" aria-hidden="true" focusable="false">
      <path d="M0 160Q-4 92 24 76q2 20 14 22Q34 46 66 22q0 34 18 46Q92 24 116 0q2 44 22 62 14-10 12-34 26 24 24 62 10-4 12-16 20 30 14 86Z" fill="#ff5a1f" {...LINE} strokeWidth="5" />
      <path d="M26 160q-4-38 20-52 4 18 14 20 0-36 26-54 2 30 16 40 8-18 22-26 2 32 16 42 6-6 8-16 24 20 18 46Z" fill="#ffd23f" />
    </svg>
  );
}

export function Bin(): ReactElement {
  return (
    <svg className="kt-food" viewBox="0 0 64 64" aria-hidden="true" focusable="false">
      <path d="M14 22h36l-4 36H18Z" fill="#8a95a3" {...LINE} />
      <path d="M26 30l1 20M38 30l-1 20" {...LINE} />
      <rect x="9" y="13" width="46" height="9" rx="3" fill="#c6cfd8" {...LINE} />
      <path d="M26 13V7h12v6" fill="none" {...LINE} />
    </svg>
  );
}

/** What goes wrong next, drawn for the break between two rounds. */
export function ProblemArt({ problem }: { readonly problem: party.orderUp.Problem }): ReactElement {
  return (
    <svg className="kt-problem" viewBox="0 0 120 96" aria-hidden="true" focusable="false">
      {problem === 'fire' ? (
        <>
          <path d="M18 62h84l-8 30H26Z" fill="#8a95a3" {...LINE} strokeWidth="4" />
          <path d="M26 62Q20 38 38 26q2 10 8 12Q46 14 64 4q0 16 10 22 6-4 6-12 18 20 14 48Z" fill="#ff5a1f" {...LINE} strokeWidth="4" />
          <path d="M44 62q-4-16 8-24 4 8 8 8 2-10 10-14 10 16 6 30Z" fill="#ffd23f" />
        </>
      ) : problem === 'lights' ? (
        <>
          <path d="M60 2v22" {...LINE} strokeWidth="5" />
          <path d="M34 50q0-27 26-27t26 27q0 14-12 22H46q-12-8-12-22Z" fill="#3a4159" {...LINE} strokeWidth="4" />
          <path d="M50 50l8 8 6-10 8 8" fill="none" stroke={PAPER} strokeWidth="4" strokeLinejoin="round" />
          <path d="M46 72h28v14q0 6-14 6t-14-6Z" fill="#8a95a3" {...LINE} strokeWidth="4" />
        </>
      ) : problem === 'swap' ? (
        <>
          {[8, 78].map((x) => (
            <rect key={x} x={x} y="18" width="34" height="62" rx="7" fill={x === 8 ? '#b9ff3d' : PAPER} {...LINE} strokeWidth="4" />
          ))}
          <path d="M40 34h34m-9-9 9 9-9 9M80 64H46m9-9-9 9 9 9" fill="none" stroke={INK} strokeWidth="11" strokeLinejoin="round" strokeLinecap="round" />
          <path d="M40 34h34m-9-9 9 9-9 9M80 64H46m9-9-9 9 9 9" fill="none" stroke="#ff4d3d" strokeWidth="5" strokeLinejoin="round" strokeLinecap="round" />
        </>
      ) : (
        [[24, 44], [96, 44], [46, 50], [74, 50]].map(([x, y], i) => (
          <g key={x}>
            <path d={`M${(x as number) - 19} 94q0-28 19-28t19 28Z`} fill="#ff4d3d" {...LINE} strokeWidth="4" />
            <circle cx={x} cy={y} r="15" fill={['#f0b98a', '#8d5a3b', '#c98a5b', '#f6d3b0'][i]} {...LINE} strokeWidth="4" />
            <path d={`M${(x as number) - 6} ${y}v1M${(x as number) + 6} ${y}v1M${(x as number) - 5} ${(y as number) + 7}q5 4 10 0`} fill="none" {...LINE} />
          </g>
        ))
      )}
    </svg>
  );
}
