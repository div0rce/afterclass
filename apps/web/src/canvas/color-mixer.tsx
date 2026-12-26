// apps/web — the color mixer: the field of shades and the strip of hues, standing where the given colors
// stood, with the eyedropper beside them. It only turns fingers into a color; canvas-view.tsx holds it.
import { useRef } from 'react';
import { Sprite, runs } from '@/platform/pixels';
import { FIELD_INSET, HUE_MAX, HUE_STRIP, along, hsvToHex, shadeAt, turnHue, type Hsv } from './mixer';

/** A pixel eyedropper: a rubber bulb, its collar, a glass tube full of the color in hand and a drop of it falling. */
export const DROPPER = [
  '..........##...',
  '.........####..',
  '.....#..#####..',
  '....###.####...',
  '.....###.##....',
  '......###......',
  '.....#c###.....',
  '....#ccc###....',
  '...#ccc#.#.....',
  '..#ccc#........',
  '..#cc#.........',
  '..###..........',
  '.c.............',
  'ccc............',
  'ccc............',
] as const;

function Eyedropper(): React.ReactElement {
  return (
    <svg aria-hidden width="30" height="30" viewBox="0 0 15 15" shapeRendering="crispEdges">
      <path d={runs(DROPPER, (ch) => ch === 'c')} fill="var(--mixed)" />
      <path d={runs(DROPPER, (ch) => ch === '#')} fill="currentColor" />
    </svg>
  );
}

export function ColorMixer({
  color,
  dropping,
  disabled,
  onMix,
  onDrop,
  onClose,
}: {
  readonly color: Hsv;
  /** The eyedropper is out: the next painted pixel pressed on the board gives its color. */
  readonly dropping: boolean;
  readonly disabled: boolean;
  readonly onMix: (color: Hsv) => void;
  readonly onDrop: () => void;
  readonly onClose: () => void;
}): React.ReactElement {
  const field = useRef<HTMLDivElement>(null);
  const hex = hsvToHex(color);
  const pick = (event: React.PointerEvent): void => {
    const box = field.current?.getBoundingClientRect();
    if (box && box.width > 0 && box.height > 0) onMix(shadeAt(color, along(event.clientX - box.left, box.width), along(event.clientY - box.top, box.height)));
  };
  return (
    <div
      id="quad-mixer"
      className="quad-mixer"
      role="group"
      aria-label="Mix a color"
      style={
        {
          '--mixed': hex,
          '--hue': hsvToHex({ h: color.h, s: 100, v: 100 }),
          '--hues': HUE_STRIP,
          '--x': color.s / 100,
          '--y': 1 - color.v / 100,
          '--at': color.h / HUE_MAX,
          '--inset': `${FIELD_INSET}px`,
        } as React.CSSProperties
      }
    >
      <div
        ref={field}
        className="quad-mixer__field"
        role="slider"
        aria-label="Shade"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(color.v)}
        aria-valuetext={`${Math.round(color.s)}% color, ${Math.round(color.v)}% light`}
        tabIndex={0}
        onPointerDown={(event) => {
          event.currentTarget.setPointerCapture(event.pointerId);
          pick(event);
        }}
        onPointerMove={(event) => {
          if ((event.buttons & 1) === 1) pick(event);
        }}
        onKeyDown={(event) => {
          const step = { ArrowLeft: [-2, 0], ArrowRight: [2, 0], ArrowUp: [0, 2], ArrowDown: [0, -2] }[event.key];
          if (!step) return;
          event.preventDefault();
          onMix(shadeAt(color, (color.s + step[0]!) / 100, 1 - (color.v + step[1]!) / 100));
        }}
      >
        <span className="quad-mixer__thumb" />
      </div>
      <button type="button" className="quad-mixer__key" aria-label="Eyedropper: take a color from the board" aria-pressed={dropping} disabled={disabled} onClick={onDrop}>
        <Eyedropper />
      </button>
      <button type="button" className="quad-mixer__key" aria-label="Back to the given colors" disabled={disabled} onClick={onClose}>
        <Sprite name="cross" size={18} />
      </button>
      <label className="quad-mixer__hue">
        <span className="quad-sr-only">Hue</span>
        <input type="range" min="0" max={HUE_MAX} value={Math.round(color.h) % 360} onChange={(event) => onMix(turnHue(color, Number(event.currentTarget.value)))} />
        <span aria-hidden className="quad-mixer__thumb" />
      </label>
    </div>
  );
}
