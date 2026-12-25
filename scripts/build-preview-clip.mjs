// The clip Messages plays in the bubble when afterclass.lol is texted: the home card's own entrance,
// baked to a small MP4 in apps/web/public/og (served at /og/afterclass.mp4, named by og:video).
// The frames are drawn by the same code as the still card (apps/web/src/og/cards.tsx, homeCard), so
// the clip ends on exactly that card. Needs ffmpeg with libx264 on the PATH.
// Run after changing the home card or its entrance: node scripts/build-preview-clip.mjs
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const REPO = new URL('..', import.meta.url).pathname;
const WEB = join(REPO, 'apps/web');
const OUT = join(WEB, 'public/og');
// Kept in step with apps/web/src/og/clip.ts, which og/clip.test.tsx checks the baked file against.
const FPS = 24;
const HELD = 30;

const frames = mkdtempSync(join(tmpdir(), 'preview-clip-'));
try {
  execFileSync('pnpm', ['exec', 'vitest', 'run', 'src/og/clip.test.tsx', '-t', 'writes its frames'], { cwd: WEB, env: { ...process.env, OG_CLIP_DIR: frames }, stdio: 'inherit' });
  const count = readdirSync(frames).filter((f) => f.endsWith('.png')).length;
  mkdirSync(OUT, { recursive: true });
  const clip = join(OUT, 'afterclass.mp4');
  execFileSync('ffmpeg', [
    '-loglevel', 'error', '-y', '-framerate', String(FPS), '-i', join(frames, 'f%03d.png'),
    // The last frame, the still card, is held; yuv420p and the main profile are what every phone plays.
    '-vf', `tpad=stop_mode=clone:stop_duration=${(HELD - 1) / FPS},format=yuv420p`,
    '-c:v', 'libx264', '-profile:v', 'main', '-preset', 'veryslow', '-crf', '24', '-r', String(FPS),
    '-movflags', '+faststart', '-an', '-map_metadata', '-1', '-fflags', '+bitexact', '-flags:v', '+bitexact', clip,
  ], { stdio: 'inherit' });
  copyFileSync(join(frames, 'frames.sha256'), join(OUT, 'afterclass.sha256'));
  console.log(`${clip}: ${count} drawn frames, ${statSync(clip).size} bytes`);
} finally {
  rmSync(frames, { recursive: true, force: true });
}
