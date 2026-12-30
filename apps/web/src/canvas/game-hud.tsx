// apps/web — the arcade pieces of the game screen: the battery, the power-up slots, the event banner
// and the rules sheet. They only draw what the server said (game.ts decides the words); the practice
// round draws the same pieces from the same rules, so what a player learns there is what they get.
import { gameplay } from '@quad/core';
import { runs } from '@/platform/pixels';
import { formatCountdown } from './cooldown';
import { batteryLabel, pipFills, type Banner, type Game, type Me } from './game';

/** The charges you hold, and the clock on the next one while any is out. */
export function Battery({ me, now }: { readonly me: Me; readonly now: number }): React.ReactElement {
  const wait = me.nextChargeAt !== null && me.charges < me.cap ? formatCountdown(Math.max(1000, me.nextChargeAt - now)) : '';
  return (
    <span className="quad-battery" role="img" aria-label={batteryLabel(me, now)}>
      <span className="quad-battery__pips">
        {pipFills(me, now).map((fill, i) => (
          // Every charge on its way back fills on its own timer.
          <span key={i} className="quad-pip" data-on={fill >= 1 ? '' : undefined} style={fill > 0 && fill < 1 ? ({ '--fill': fill } as React.CSSProperties) : undefined} />
        ))}
      </span>
      {(wait || me.rally) && <span className="quad-battery__time">{[me.rally ? 'Rally' : '', wait].filter(Boolean).join(' ')}</span>}
    </span>
  );
}

/** What each power-up looks like in the hand: a bolt, a block of pixels, a shield. */
export const SLOT_ART: Readonly<Record<gameplay.PowerupKind, readonly string[]>> = {
  second_wind: ['......###..', '.....###...', '....###....', '...###.....', '..#######..', '.....###...', '....###....', '...###.....', '..###......', '..#........', '...........'],
  burst: ['###.###.###', '###.###.###', '###.###.###', '...........', '###.###.###', '###.###.###', '###.###.###', '...........', '###.###.###', '###.###.###', '###.###.###'],
  shield: ['.#########.', '.#########.', '.####.####.', '.####.####.', '.##.....##.', '.####.####.', '.####.####.', '..#######..', '..#######..', '...#####...', '.....#.....'],
};

const SLOT_HINT: Readonly<Record<gameplay.PowerupKind, string>> = {
  second_wind: 'one charge back now',
  burst: 'paint a block in one go',
  shield: 'close a block to everyone for a while',
};

/** The power-ups in hand. Pressing one arms it; the Place button then does it (arm, then act). */
export function PowerupSlots({
  held,
  armed,
  disabled,
  onArm,
}: {
  readonly held: readonly gameplay.PowerupKind[];
  readonly armed: number | null;
  readonly disabled: boolean;
  readonly onArm: (slot: number | null) => void;
}): React.ReactElement | null {
  if (held.length === 0) return null;
  return (
    <div className="quad-slots" role="group" aria-label="Your power-ups">
      {held.map((kind, slot) => (
        <button
          // A slot is its place in the hand: two of a kind are two buttons.
          key={`${slot}:${kind}`}
          type="button"
          className="quad-slot"
          data-kind={kind}
          aria-pressed={armed === slot}
          aria-label={gameplay.POWERUP_NAMES[kind]}
          title={`${gameplay.POWERUP_NAMES[kind]}: ${SLOT_HINT[kind]}`}
          disabled={disabled}
          onClick={() => onArm(armed === slot ? null : slot)}
        >
          <svg aria-hidden width="33" height="33" viewBox="0 0 11 11" shapeRendering="crispEdges">
            <path d={runs(SLOT_ART[kind], (ch) => ch === '#')} fill="currentColor" />
          </svg>
        </button>
      ))}
    </div>
  );
}

/** One slim line over the board, only while an event is announced or running. */
export function EventBanner({ banner, paused = false, onShowZone }: { readonly banner: Banner | null; readonly paused?: boolean; readonly onShowZone?: () => void }): React.ReactElement {
  // The live region is always there, so a screen reader hears the banner arrive. With the arcade
  // rules switched off, the strip says so: held power-ups and spare charges are out of play.
  const text = banner ? (
    <>
      <span className="quad-event__name">{banner.title}</span>
      <span className="quad-event__detail">{banner.detail}</span>
      <span className="quad-event__time">{banner.countdown}</span>
    </>
  ) : paused ? (
    <>
      <span className="quad-event__name">Arcade rules paused</span>
      <span className="quad-event__detail">One pixel, then wait.</span>
    </>
  ) : null;
  return (
    <div role="status" className="quad-event" data-kind={banner?.kind} data-running={banner?.running ? '' : undefined}>
      {banner?.zone && onShowZone ? (
        <button type="button" className="quad-event__go" onClick={onShowZone} aria-label={`${banner.title}: ${banner.detail}, ${banner.countdown} left. Show the zone`}>
          {text}
        </button>
      ) : (
        text
      )}
    </div>
  );
}

const minutes = (seconds: number): string => (seconds % 60 === 0 ? `${seconds / 60} min` : `${seconds}s`);
const times = (factor: number): string => `${Math.round((1 / factor) * 10) / 10}×`;

/** The rules in force, in the server's own numbers. Nothing here is typed by hand twice. */
export function HowItWorks({ game }: { readonly game: Game }): React.ReactElement {
  const r = game.rules;
  const p = r.powerups;
  const e = r.events;
  const cooldown = minutes(Math.round(game.cooldownMs / 1000));
  if (!r.enabled) {
    return (
      <div className="quad-how">
        <h3>One pixel at a time</h3>
        <p>The arcade rules are switched off right now. Everyone places one pixel, then waits {cooldown}.</p>
      </div>
    );
  }
  return (
    <div className="quad-how">
      <h3>Battery</h3>
      <p>
        You bank up to {r.battery.cap} charges and start full. Spend them back to back: each pixel spends one, and every charge comes back on its own timer,
        about {cooldown} right now. A charge spent while the canvas is busy takes longer; one already on its way never slows down.
      </p>
      <h3>Power-ups</h3>
      <p>
        Every {p.every}th pixel you place earns one at random. You can hold {p.holdMax}; with a full hand a new one is lost. Tap one to arm it, then press the
        button.
      </p>
      <ul>
        {p.secondWind.enabled && (
          <li>
            <b>Second Wind</b> gives one charge back at once.
          </li>
        )}
        {p.burst.enabled && (
          <li>
            <b>Burst</b> paints a {p.burst.size}×{p.burst.size} block in your color for one charge. Shielded cells are left alone.
          </li>
        )}
        {p.shield.enabled && (
          <li>
            <b>Shield</b> closes a {p.shield.size}×{p.shield.size} block to everyone, you included, for {minutes(p.shield.durationSec)}. The same spot cannot be
            shielded again for {minutes(p.shield.relockSec)}, and at most {p.shield.maxAreaPct}% of the canvas is ever shielded.
          </li>
        )}
      </ul>
      <h3>Events</h3>
      <p>Events are for everyone at once and are always announced on this screen. Nobody can buy or start one for themselves.</p>
      <ul>
        {e.powerHour.enabled && (
          <li>
            <b>Power Hour</b>: every day at {e.powerHour.startHour}:00 campus time, charges refill {times(e.powerHour.refillFactor)} faster for{' '}
            {e.powerHour.durationMin} minutes.
          </li>
        )}
        {e.finale.enabled && (
          <li>
            <b>Finale</b>: the last {e.finale.durationMin} minutes of a canvas refill {times(e.finale.refillFactor)} faster and close with a{' '}
            {e.finale.frenzyMin}-minute Frenzy.
          </li>
        )}
        {e.frenzy.enabled && (
          <li>
            <b>Frenzy</b>: for {minutes(e.frenzy.durationSec)}, a free pixel every {e.frenzy.freeEverySec}s on top of your battery.
          </li>
        )}
        {e.landRush.enabled && (
          <li>
            <b>Land Rush</b>: for {minutes(e.landRush.durationSec)}, every pixel inside the zone marked on the board is free. No charge, no wait, no limit, and
            anything there can be painted over. Your battery is left as it was.
          </li>
        )}
        {e.supplyDrop.enabled && (
          <li>
            <b>Supply Drop</b>: for {minutes(e.supplyDrop.durationSec)}, your next pixel comes with a power-up, once.
          </li>
        )}
      </ul>
      {r.rally.enabled && (
        <>
          <h3>Rally</h3>
          <p>
            Bring three friends who play and you get Rally for this canvas: {r.rally.capBonus > 0 ? `${r.rally.capBonus} more charge in your battery and ` : ''}
            charges that refill {Math.round((1 - r.rally.refillFactor) * 100)}% sooner.
          </p>
        </>
      )}
      <h3>Fair play</h3>
      <p>The server decides every placement, charge and power-up. Tickets never buy charges, power-ups or events.</p>
    </div>
  );
}
