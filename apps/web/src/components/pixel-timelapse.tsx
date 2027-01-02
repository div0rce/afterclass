'use client';

import { useEffect, useRef, useState } from 'react';
import type { gameplay } from '@quad/core';
import { createMural, HEIGHT, HISTORY, seeded, WIDTH, type Mural } from './campus-territories';
import { realWar, type RealWar } from './war-replay';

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

/** How long the stage waits to hear whether the campus has a war of its own to show. After that a made-up one is on. */
const ASK_MS = 2000;

/** The campus's own last placements, or null: no campus, too little on its board, or no answer in time. */
async function campusWar(): Promise<RealWar | null> {
  try {
    const res = await fetch('/api/v1/quad/war', { credentials: 'include', signal: AbortSignal.timeout(ASK_MS) });
    const { war } = res.ok ? ((await res.json()) as gameplay.WarResponse) : { war: null };
    return war ? realWar(war) : null;
  } catch {
    return null;
  }
}

/** Above the art, and only over real placements: what is being played. */
export function WarNote({ count }: { readonly count: number }): React.ReactElement {
  return <p className="pixel-war-note">Your campus: the last {count.toLocaleString('en-US')} pixels</p>;
}

/**
 * Quad's war on the Afterclass homepage. Where the campus's own board has enough on it, its last placements are
 * played again and the stage says so (ADR-0061). Anywhere else a made-up war is fought in the browser, and claims nothing.
 */
export function PixelTimelapse(): React.ReactElement {
  const ref = useRef<HTMLCanvasElement>(null);
  const [count, setCount] = useState(0);
  useEffect(() => {
    const canvas = ref.current!;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const motion = matchMedia('(prefers-reduced-motion: reduce)');
    // Every visit gets a war of its own.
    const mural = motion.matches ? opened() : createMural(seeded(Math.floor(Math.random() * 2 ** 32)));
    let real: RealWar | null = null;
    let image: ImageData | null = null;
    let frame = 0, last = 0, clock = 0, visible = false, left = false;
    const draw = () => { if (image) ctx.putImageData(image, 0, 0); };

    function tick(now: number) {
      const passed = now - last;
      last = now;
      if (real) {
        clock += Math.min(100, passed);
        real.show(clock);
        draw();
      } else {
        // The history is played a little in each frame, so a slow phone never stands still for it. The stage's
        // own color shows until it is done: a board nobody has painted yet is not a war.
        const from = performance.now();
        if (catchUp(mural, () => performance.now() - from > BUDGET)) {
          mural.step(passed);
          draw();
        }
      }
      frame = requestAnimationFrame(tick);
    }
    function playback() {
      cancelAnimationFrame(frame);
      if (visible && !document.hidden && !motion.matches) {
        last = performance.now();
        frame = requestAnimationFrame(tick);
      } else if (motion.matches) {
        if (real) real.finish();
        else catchUp(mural, () => false);
        draw();
      }
    }

    // Nothing is put up until it is known which war this is, so one never turns into the other.
    void campusWar().then((found) => {
      if (left) return;
      real = found;
      const { pixels, width, height } = found ?? { pixels: mural.pixels, width: WIDTH, height: HEIGHT };
      canvas.width = width;
      canvas.height = height;
      image = new ImageData(new Uint8ClampedArray(pixels.buffer as ArrayBuffer), width, height);
      if (found) setCount(found.count);
      playback();
    });

    const io = new IntersectionObserver(([e]) => { visible = !!e?.isIntersecting; playback(); });
    io.observe(canvas);
    document.addEventListener('visibilitychange', playback);
    motion.addEventListener('change', playback);
    return () => {
      left = true;
      cancelAnimationFrame(frame);
      io.disconnect();
      document.removeEventListener('visibilitychange', playback);
      motion.removeEventListener('change', playback);
    };
  }, []);
  return (
    <>
      <canvas className="pixel-war-timelapse" ref={ref} />
      {count > 0 ? <WarNote count={count} /> : null}
    </>
  );
}
