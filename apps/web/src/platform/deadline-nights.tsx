// apps/web — the five nights of Deadline (docs/DEADLINE.md §3): what is wrong at the desk tonight, and which
// of them the player has handed one in on this month. Five small drawings, one for each of the rules' TROUBLES.
import type { ReactElement } from 'react';
import { deadline as dl, type runs } from '@quad/core';

const INK = '#0b0d1c';
const PAPER = '#f7f4ea';

/** What is wrong, in a few words that stand after "Tonight:". */
export const WORDS: Readonly<Record<dl.Trouble, string>> = {
  cat: 'the cat is on the keys',
  dark: 'the power keeps going out',
  fan: 'the fan is on high',
  tabs: 'the tabs won’t sit still',
  phone: 'your mom keeps calling',
};
const at = (night: number): dl.Trouble => dl.TROUBLES[night % dl.TROUBLES.length] as dl.Trouble;
export const nightWords = (night: number): string => WORDS[at(night)];

const ART: Readonly<Record<dl.Trouble, { readonly ground: string; readonly art: ReactElement }>> = {
  cat: {
    ground: '#ffcf40',
    art: (
      <>
        <path d="M17 27 15 10l11 8h12l11-8-2 17a17 16 0 1 1-30 0Z" fill="#4b4f63" />
        <circle cx="25" cy="31" r="4" fill={PAPER} />
        <circle cx="39" cy="31" r="4" fill={PAPER} />
        <path d="M28 41q4 4 8 0" fill="none" />
      </>
    ),
  },
  dark: {
    ground: '#151a33',
    art: (
      <>
        <path d="M32 9a16 16 0 0 1 8 30v6H24v-6a16 16 0 0 1 8-30Z" fill="#6a6f88" />
        <path d="M25 51h14" />
        <path d="m27 24 5 6 5-6" fill="none" />
      </>
    ),
  },
  fan: {
    ground: '#7cd9f2',
    art: (
      <>
        <path d="M28 44h8v9h-8z" fill="#4b57b8" />
        <circle cx="32" cy="28" r="19" fill={PAPER} />
        <path d="M32 28c-9-4-9-14 0-15 7 3 6 10 0 15ZM32 28c8-6 16-1 13 8-6 5-12 0-13-8ZM32 28c1 10-8 14-14 7-1-8 7-11 14-7Z" fill="#1fb7a6" />
      </>
    ),
  },
  tabs: {
    ground: '#b98ff0',
    art: (
      <>
        <rect x="9" y="12" width="24" height="18" rx="4" fill="#cc3b4f" />
        <rect x="31" y="34" width="24" height="18" rx="4" fill={PAPER} />
        <path d="M40 17h9v9M24 47h-9v-9" fill="none" />
      </>
    ),
  },
  phone: {
    ground: '#7cf29a',
    art: (
      <>
        <rect x="20" y="8" width="24" height="46" rx="6" fill="#2a2f4a" />
        <circle cx="32" cy="25" r="7" fill="#ff8fb1" />
        <path d="M27 42h10" stroke={PAPER} />
        <path d="M12 22v18M52 22v18" />
      </>
    ),
  },
};

export function Nights({ nights }: { readonly nights: NonNullable<runs.RunHome['nights']> }): ReactElement {
  const { tonight, beaten } = nights;
  return (
    <section className="dl-nights" aria-label="This month">
      <p>{`Tonight: ${nightWords(tonight)}`}</p>
      <ol>
        {dl.TROUBLES.map((trouble, i) => {
          const done = beaten.includes(i);
          return (
            <li key={trouble} {...(i === tonight ? { 'data-tonight': '' } : {})} {...(done ? { 'data-done': '' } : {})}>
              <svg viewBox="0 0 64 64" role="img" aria-label={`${WORDS[trouble]}: ${done ? 'handed in this month' : 'not yet'}`}>
                <rect x="2" y="2" width="60" height="60" rx="14" fill={ART[trouble].ground} stroke={INK} strokeWidth="4" />
                <g stroke={INK} strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round">
                  {ART[trouble].art}
                </g>
                {done ? (
                  <g strokeLinecap="round" strokeLinejoin="round">
                    <circle cx="49" cy="49" r="12" fill="#3ddc84" stroke={INK} strokeWidth="4" />
                    <path d="m43 49 4 5 8-9" fill="none" stroke={INK} strokeWidth="4" />
                  </g>
                ) : null}
              </svg>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
