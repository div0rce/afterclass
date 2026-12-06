'use client';

import { useEffect, useRef } from 'react';
import { createMural, HEIGHT, WIDTH } from './campus-territories';

/**
 * Quad's mural on the Afterclass homepage: one live pixel buffer, simulated in the browser and flushed every frame.
 * `headStart` (ms) skips that far into the opening, so the board is already under way when it appears.
 */
export function PixelTimelapse({ headStart = 0 }: { readonly headStart?: number }): React.ReactElement {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current!;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    canvas.width = WIDTH;
    canvas.height = HEIGHT;
    const motion = matchMedia('(prefers-reduced-motion: reduce)');
    const mural = createMural(Math.random, motion.matches);
    for (let t = 0; t < headStart; t += 100) mural.step(100);
    const image = new ImageData(new Uint8ClampedArray(mural.pixels.buffer as ArrayBuffer), WIDTH, HEIGHT);
    let frame = 0, last = 0, visible = false;
    const draw = () => ctx.putImageData(image, 0, 0);

    function tick(now: number) {
      mural.step(now - last);
      last = now;
      draw();
      frame = requestAnimationFrame(tick);
    }
    function playback() {
      cancelAnimationFrame(frame);
      if (visible && !document.hidden && !motion.matches) {
        last = performance.now();
        frame = requestAnimationFrame(tick);
      } else {
        // Reduced motion shows the finished board, never a half-painted opening.
        if (motion.matches) mural.settle();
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
  }, [headStart]);
  return <canvas className="pixel-war-timelapse" ref={ref} />;
}
