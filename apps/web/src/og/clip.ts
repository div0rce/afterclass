// apps/web — the clip a message app plays in the bubble in place of the homepage's still card.
// Messages downloads a page's og:video when it is a plain file and plays it where the picture would
// be (Apple TN3156); the others show the picture as before. The file is baked from the home card's
// own frames by `node scripts/build-preview-clip.mjs` into public/og, and og/clip.test.tsx fails if
// the card is redrawn without it.
import { CARD } from './cards';

/** Where the baked clip is served. Under /og/, which the proxy leaves alone (src/proxy.ts). */
export const CLIP = { url: '/og/afterclass.mp4', type: 'video/mp4', ...CARD } as const;

/** Frames a second, and how long the clip runs: the entrance, then the finished card held still. */
export const CLIP_FPS = 24;
export const CLIP_MOVING = 54;
export const CLIP_HELD = 30;

/** The moment of the entrance each frame shows, 0 to 1. Every held frame is the still card. */
export function clipMoments(): readonly number[] {
  return Array.from({ length: CLIP_MOVING + 1 }, (_, i) => i / CLIP_MOVING);
}
