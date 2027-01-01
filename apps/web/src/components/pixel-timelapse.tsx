'use client';

import { useEffect, useRef } from 'react';
import { createMural, HEIGHT, HISTORY, seeded, WIDTH, type Mural } from './campus-territories';

/** The board shown to a player who asked for less motion, picked by eye. */
const STILL = 14;
/** Turns played in one go while a board is catching up on its history. */
const SPELL = 2000;
/** How long of a frame that may take, in thousandths of a second. */
const BUDGET = 9;

/**
 * The war as it stands when the page opens: hours old, every pixel of it painted by somebody in turn. Held still,
 * it is a picture and not a performance: one board, the same on every visit.
 */
export function opened(seed: number = STILL): Mural {
  const mural = createMural(seeded(seed));
  mural.play(HISTORY);
  return mural;
}

/** Plays as much of a board's history as `over` allows. True when it is all played. */
export function catchUp(mural: Mural, over: () => boolean): boolean {
  while (mural.turn < HISTORY) {
    mural.play(Math.min(SPELL, HISTORY - mural.turn));
    if (over()) break;
  }
  return mural.turn >= HISTORY;
}

/** Quad's war on the Afterclass homepage: one pixel buffer, fought over in the browser and flushed every frame. */
export function PixelTimelapse(): React.ReactElement {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current!;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    canvas.width = WIDTH;
    canvas.height = HEIGHT;
    const motion = matchMedia('(prefers-reduced-motion: reduce)');
    // Every visit gets a war of its own.
    const mural = motion.matches ? opened() : createMural(seeded(Math.floor(Math.random() * 2 ** 32)));
    const image = new ImageData(new Uint8ClampedArray(mural.pixels.buffer as ArrayBuffer), WIDTH, HEIGHT);
    let frame = 0, last = 0, visible = false;
    const draw = () => ctx.putImageData(image, 0, 0);

    function tick(now: number) {
      // The history is played a little in each frame, so a slow phone never stands still for it. The stage's
      // own color shows until it is done: a board nobody has painted yet is not a war.
      const from = performance.now();
      if (catchUp(mural, () => performance.now() - from > BUDGET)) {
        mural.step(now - last);
        draw();
      }
      last = now;
      frame = requestAnimationFrame(tick);
    }
    function playback() {
      cancelAnimationFrame(frame);
      if (visible && !document.hidden && !motion.matches) {
        last = performance.now();
        frame = requestAnimationFrame(tick);
      } else if (motion.matches) {
        catchUp(mural, () => false);
        draw();
      }
    }

    const io = new IntersectionObserver(([e]) => { visible = !!e?.isIntersecting; playback(); });
    io.observe(canvas);
    document.addEventListener('visibilitychange', playback);
    motion.addEventListener('change', playback);
    return () => {
      cancelAnimationFrame(frame);
      io.disconnect();
      document.removeEventListener('visibilitychange', playback);
      motion.removeEventListener('change', playback);
    };
  }, []);
  return <canvas className="pixel-war-timelapse" ref={ref} />;
}
