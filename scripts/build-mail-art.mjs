// The art in every Afterclass email: the wordmark and the shelf of game covers, baked to PNG at 2x
// into apps/web/public/mail (served at /mail/*.png). Email clients cannot draw SVG or load the site's
// fonts, so the art is rendered once here. The covers are the site's own, from covers.tsx.
// Needs an installed Chrome. Run after changing a cover or the shelf: node scripts/build-mail-art.mjs
import { createRequire } from 'node:module';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { writeMailArt } from './mail-art-module.mjs';

const REPO = new URL('..', import.meta.url).pathname;
const OUT = join(REPO, 'apps/web/public/mail');
const web = createRequire(join(REPO, 'apps/web/package.json'));
const esbuild = createRequire(createRequire(web.resolve('vitest/package.json')).resolve('vite/package.json'))('esbuild');

// Bundle covers.tsx with React's static renderer into a private temporary folder, then load it.
const scratch = mkdtempSync(join(tmpdir(), 'mail-art-'));
let COVERS, renderToStaticMarkup, createElement;
try {
  const bundle = join(scratch, 'covers.cjs');
  await esbuild.build({
    stdin: {
      contents: "export { COVERS } from './covers.tsx'; export { renderToStaticMarkup } from 'react-dom/server'; export { createElement } from 'react';",
      resolveDir: join(REPO, 'apps/web/src/platform'),
      loader: 'tsx',
    },
    bundle: true, platform: 'node', format: 'cjs', jsx: 'automatic', outfile: bundle, logLevel: 'error',
    define: { 'process.env.NODE_ENV': '"production"' },
  });
  ({ COVERS, renderToStaticMarkup, createElement } = createRequire(import.meta.url)(bundle));
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
const cover = (id) => renderToStaticMarkup(createElement(COVERS[id].Art));

// Every game but the one named on campus pages: Afterclass mail only ever says Afterclass.
const SHELF = ['rps', 'bracket', 'hunt'];
const TILT = [-4, 3, -2.5];
const LIFT = [6, -4, 8];
// Three cards, centred on the 600px shelf.
const LEFT = [90, 248, 406];
const NIGHT = '#0b0e24';

// Canvas pixels behind the shelf, on a 10px grid, from a fixed seed so every build is the same.
let seed = 7;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const PIX = ['#ffd635', '#3ddc84', '#ff4d8f', '#2743ff', '#51e9f4', '#ff4500', '#f7f4ea'];
const pixels = Array.from({ length: 26 }, () => {
  const x = Math.floor(rnd() * 60) * 10;
  const y = rnd() < 0.5 ? Math.floor(rnd() * 3) * 10 : 190 + Math.floor(rnd() * 4) * 10;
  return `<i style="left:${x}px;top:${y}px;width:10px;height:10px;background:${PIX[Math.floor(rnd() * PIX.length)]}"></i>`;
}).join('');

const page = `<!doctype html><html><head>
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Dela+Gothic+One&family=League+Gothic&family=Press+Start+2P&display=block" rel="stylesheet">
<style>
  :root { --font-display: 'Dela Gothic One'; --font-poster: 'League Gothic'; --font-pixel: 'Press Start 2P'; }
  body { margin: 0; background: transparent; }
  .ac-art { display: block; width: 100%; height: 100%; }
  .ac-art-display { font-family: var(--font-display), 'Arial Black', sans-serif; }
  .ac-art-poster { font-family: var(--font-poster), Impact, sans-serif; }
  .ac-art-pixel { font-family: var(--font-pixel), monospace; }
  #wordmark { display: inline-block; background: ${NIGHT}; color: #f7f4ea; font: 400 62px/1 'Dela Gothic One'; letter-spacing: -1px; padding: 6px 14px 6px 0; }
  #shelf { position: relative; width: 600px; height: 230px; background: ${NIGHT}; overflow: hidden; }
  #shelf i { position: absolute; display: block; }
  .card { position: absolute; top: 34px; width: 104px; height: 139px; border-radius: 10px; overflow: hidden; box-shadow: 5px 6px 0 #04050f; outline: 2px solid #04050f; }
</style></head><body>
<div id="wordmark">AFTERCLASS</div>
<div id="shelf">${pixels}${SHELF.map((id, i) => `<div class="card" style="left:${LEFT[i]}px;transform:translateY(${LIFT[i]}px) rotate(${TILT[i]}deg)">${cover(id)}</div>`).join('')}</div>
</body></html>`;

const browser = await chromium.launch({ channel: 'chrome' });
try {
  const tab = await browser.newPage({ deviceScaleFactor: 2, viewport: { width: 800, height: 600 } });
  await tab.setContent(page, { waitUntil: 'networkidle' });
  await tab.evaluate(() => globalThis.document.fonts.ready);
  for (const name of ['wordmark', 'shelf']) {
    await tab.locator(`#${name}`).screenshot({ path: join(OUT, `${name}.png`), omitBackground: true });
    console.log(`${name}.png`);
  }
} finally {
  await browser.close();
}
writeMailArt();
