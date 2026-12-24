// apps/web — Semester Wrapped as images (docs/WRAPPED.md). A card is drawn once, here, as a tall
// picture the size of a phone story: the page shows that picture and the Share key hands over the
// same file, so the card a player sees is the image they share. The link preview for /wrapped is the
// wide card below it and carries nobody's numbers.
import type { ReactElement } from 'react';
import { wrapped } from '@quad/core';
import { CARD } from './cards';
import { CARD_COLOR, CardArt, INK, PAPER } from '@/platform/wrapped-art';

/** A phone story: 9 by 16. */
export const STORY = { width: 1080, height: 1920 } as const;

const NIGHT = '#0b0e24';
const display = { fontFamily: 'Dela Gothic One' } as const;
const text = { fontFamily: 'Figtree', fontWeight: 800 } as const;

/** Where the counter the picture stands on begins. */
const COUNTER_TOP = 1400;
const ART = 800;
/** The band the number is set in: under the term's stamp, above the picture. */
const NUMBER_TOP = 180;
const NUMBER_BAND = 460;

/** The size the number is set at: as big as its length leaves room for across the card. */
export function numberSize(shown: string): number {
  if (shown.length <= 2) return 460;
  if (shown.length === 3) return 380;
  if (shown.length <= 5) return 270;
  if (shown.length <= 7) return 200;
  // Past a million the number shrinks with every character, so it always ends inside the card.
  return Math.max(64, Math.floor(1280 / shown.length));
}

function Stamp({ children, size, rotate }: { readonly children: string; readonly size: number; readonly rotate: number }): ReactElement {
  return (
    <div style={{ ...text, display: 'flex', fontSize: size, lineHeight: 1, color: INK, background: PAPER, border: `${Math.round(size / 8)}px solid ${INK}`, borderRadius: size / 3, padding: `${size / 3}px ${size / 2}px`, boxShadow: `${size / 5}px ${size / 5}px 0 ${INK}`, transform: `rotate(${rotate}deg)`, textTransform: 'uppercase' }}>
      {children}
    </div>
  );
}

/** One card: the number, its picture standing on the counter, the line, and the term it is from. */
export function wrappedStory({ card, term, campus }: { readonly card: wrapped.WrappedCard; readonly term: string; readonly campus: string }): ReactElement {
  const shown = wrapped.cardNumber(card.n);
  const size = numberSize(shown);
  return (
    <div style={{ width: '100%', height: '100%', display: 'flex', position: 'relative', background: CARD_COLOR[card.kind] }}>
      <div style={{ display: 'flex', position: 'absolute', left: 64, top: 72 }}>
        <Stamp size={48} rotate={-3}>{term}</Stamp>
      </div>
      <div style={{ ...display, display: 'flex', position: 'absolute', left: 64, top: NUMBER_TOP + Math.round((NUMBER_BAND - size) / 2), fontSize: size, lineHeight: 1, letterSpacing: -size / 24, color: INK }}>{shown}</div>
      <div style={{ display: 'flex', position: 'absolute', left: (STORY.width - ART) / 2, top: COUNTER_TOP - ART + 24, width: ART, height: ART }}>
        <CardArt kind={card.kind} n={card.n} size={ART} />
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between', position: 'absolute', left: 0, top: COUNTER_TOP, width: STORY.width, height: STORY.height - COUNTER_TOP, padding: '56px 64px 64px', background: INK }}>
        <div style={{ ...display, display: 'flex', fontSize: 88, lineHeight: 1.05, letterSpacing: -2, color: PAPER }}>{wrapped.cardLine(card.kind, card.n)}</div>
        <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between' }}>
          <div style={{ ...display, display: 'flex', fontSize: 52, lineHeight: 1, letterSpacing: -1, color: CARD_COLOR[card.kind] }}>AFTERCLASS</div>
          {campus ? <div style={{ ...text, display: 'flex', fontSize: 36, lineHeight: 1, color: '#a3a8c8' }}>{campus}</div> : null}
        </div>
      </div>
    </div>
  );
}

const FAN: ReadonlyArray<{ readonly kind: wrapped.CardKind; readonly left: number; readonly top: number; readonly turn: number }> = [
  { kind: 'days', left: 610, top: 150, turn: -8 },
  { kind: 'tickets', left: 880, top: 130, turn: 7 },
  { kind: 'streak', left: 745, top: 84, turn: -1 },
];

/** The link preview for /wrapped: its name beside three cards fanned on the night, with nobody's numbers on them. */
export function wrappedCard(): ReactElement {
  return (
    <div style={{ width: '100%', height: '100%', display: 'flex', position: 'relative', background: NIGHT }}>
      {FAN.map((c) => (
        <div key={c.kind} style={{ display: 'flex', position: 'absolute', left: c.left, top: c.top, width: 252, height: 448, transform: `rotate(${c.turn}deg)` }}>
          <div style={{ display: 'flex', position: 'absolute', left: 12, top: 12, width: 252, height: 448, borderRadius: 28, background: INK }} />
          <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'flex-end', position: 'absolute', left: 0, top: 0, width: 252, height: 448, borderRadius: 28, border: `6px solid ${INK}`, background: CARD_COLOR[c.kind], overflow: 'hidden' }}>
            <div style={{ display: 'flex', justifyContent: 'center' }}>
              <CardArt kind={c.kind} n={23} size={220} />
            </div>
            <div style={{ display: 'flex', height: 96, background: INK }} />
          </div>
        </div>
      ))}
      <div style={{ display: 'flex', flexDirection: 'column', position: 'absolute', left: 56, top: 0, width: 560, height: CARD.height, justifyContent: 'center' }}>
        <div style={{ ...display, display: 'flex', fontSize: 44, lineHeight: 1, color: '#ffd635' }}>SEMESTER</div>
        <div style={{ ...display, display: 'flex', fontSize: 112, lineHeight: 1, letterSpacing: -5, color: PAPER, marginTop: 12 }}>WRAPPED</div>
        <div style={{ ...display, display: 'flex', alignSelf: 'flex-start', marginTop: 40, padding: '12px 22px 16px', borderRadius: 14, fontSize: 32, lineHeight: 1, color: INK, background: PAPER }}>AFTERCLASS</div>
      </div>
    </div>
  );
}
