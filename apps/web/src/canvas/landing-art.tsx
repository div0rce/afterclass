// apps/web — paints a landing (landing.ts) over the board, straight onto the screen's own pixels: no
// scaled layers, so nothing in it is ever soft. It holds no state and never moves the board.
import { useEffect, useRef } from 'react';
import { landingAt, REACH } from './landing';

const INK = '#0b0e20';
/** On a board too small to see one cell, the landing keeps a size an eye can follow. */
const LEAST_UNIT = 14;

export function LandingArt({
  left,
  top,
  width,
  height,
  cell,
  color,
}: {
  /** The cell (or the block) it lands on, in stage px, and the size of one cell. */
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
  readonly cell: number;
  /** The color that landed; null just points the cell out. */
  readonly color: string | null;
}): React.ReactElement {
  const ref = useRef<HTMLCanvasElement>(null);
  const unit = Math.max(cell, LEAST_UNIT);
  const reach = Math.ceil(REACH * unit);
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return undefined;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round((width + 2 * reach) * dpr);
    canvas.height = Math.round((height + 2 * reach) * dpr);
    const px = (value: number): number => Math.round(value * dpr);
    const box = (x: number, y: number, w: number, h: number, fill: string): void => {
      ctx.fillStyle = fill;
      ctx.fillRect(px(x), px(y), px(x + w) - px(x), px(y + h) - px(y));
    };
    const ringOf = (out: number, thick: number, fill: string): void => {
      const x = reach - out;
      const y = reach - out;
      const w = width + 2 * out;
      const h = height + 2 * out;
      box(x, y, w, thick, fill);
      box(x, y + h - thick, w, thick, fill);
      box(x, y + thick, thick, h - 2 * thick, fill);
      box(x + w - thick, y + thick, thick, h - 2 * thick, fill);
    };
    const tones = { color: color ?? '#fff', light: '#fff', dark: INK };
    let frame = 0;
    let began: number | null = null;
    const draw = (now: number): void => {
      began ??= now;
      const at = landingAt(now - began, color !== null);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      if (!at) return;
      if (at.drop && color) {
        const grow = at.drop.grow * unit;
        const lift = at.drop.lift * unit;
        box(reach - grow / 2 + lift, reach - grow / 2 + lift, width + grow, height + grow, '#0b0e2066');
        box(reach - grow - 2, reach - grow - 2, width + 2 * grow + 4, height + 2 * grow + 4, INK);
        box(reach - grow, reach - grow, width + 2 * grow, height + 2 * grow, color);
      }
      if (at.ring) {
        ringOf(at.ring.out * unit + 2, at.ring.thick * unit + 4, INK);
        ringOf(at.ring.out * unit, at.ring.thick * unit, '#fff');
      }
      if (at.flash) box(reach, reach, width, height, '#fff');
      for (const chip of at.chips) {
        const size = chip.size * unit;
        const x = reach + width / 2 + chip.x * unit + (Math.sign(chip.x) * (width - cell)) / 2 - size / 2;
        const y = reach + height / 2 + chip.y * unit - size / 2;
        box(x - 1, y - 1, size + 2, size + 2, INK);
        box(x, y, size, size, tones[chip.tone]);
      }
      frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [cell, color, height, reach, unit, width]);
  return <canvas ref={ref} aria-hidden className="quad-landing" style={{ left: left - reach, top: top - reach, width: width + 2 * reach, height: height + 2 * reach }} />;
}
