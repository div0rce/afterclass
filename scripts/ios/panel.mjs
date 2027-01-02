// Afterclass — reads a picture of first run in the iPhone app (scripts/ios/pictures.mjs) for what a player would see at
// once and no rule of the app can: a panel that runs off the side of the phone, and something lying over its title.
//
//   node scripts/ios/panel.mjs <picture.png> ...   # the same look at pictures that are already taken
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

/** The panel's cream (`Start.Hue.night`), give or take what a picture loses on the way. */
const CREAM = [0xf4, 0xf1, 0xe8];
const AWAY = 14;

/** What is wrong with the panel in this picture, in words; nothing when it is right. `browser` is a Playwright one: it opens the picture. */
export async function panelFaults(browser, file) {
  const page = await browser.newPage();
  try {
    return await page.evaluate(async ({ src, cream, away, keyboard }) => {
      const { document, Image } = globalThis;
      const img = new Image();
      img.src = src;
      await img.decode();
      const canvas = document.createElement('canvas');
      const [w, h] = [img.naturalWidth, img.naturalHeight];
      [canvas.width, canvas.height] = [w, h];
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0);
      const { data } = ctx.getImageData(0, 0, w, h);
      const isCream = (x, y) => cream.every((c, i) => Math.abs(data[(y * w + x) * 4 + i] - c) <= away);
      // iOS rounds its keyboard's corners: the panel shows behind them, not the night the scene stands on.
      const night = [0x1b, 0x23, 0x50];
      for (const x of [Math.round(w * 0.01), Math.round(w * 0.99) - 1]) if (night.every((c, i) => Math.abs(data[(Math.round(h * 0.992) * w + x) * 4 + i] - c) <= 2 * away)) return ['the night shows behind the keyboard'];
      if (keyboard) {
        // Nor does the scene show in a strip between the panel's foot and the keyboard: down the side of the lower half
        // there is the panel and the keyboard, both pale, and nothing dark between them.
        const pale = (y) => [0, 1, 2].every((i) => data[(y * w + Math.round(w * 0.01)) * 4 + i] > 0xb0);
        let dark = 0;
        for (let y = Math.round(h * 0.5); y < h * 0.99; y += 1) {
          dark = pale(y) ? 0 : dark + 1;
          if (dark > h * 0.005) return ['the scene shows between the panel and the keyboard'];
        }
        return [];
      }
      // Everything in the panel keeps 20 points off its sides, so a line 8 points in meets nothing but the panel.
      const [left, right] = [Math.round(w * 0.02), Math.round(w * 0.98) - 1];
      // From just over the phone's round corners up to the panel's edge.
      const foot = Math.round(h * 0.95);
      let top = foot;
      while (top > 0 && isCream(left, top)) top -= 1;
      if (foot - top < h * 0.06) return ['there is no panel at the foot of it'];
      const faults = [];
      for (let y = foot; y > top + w * 0.02; y -= 1) if (!isCream(right, y)) { faults.push('the panel runs off the right side of the phone'); break; }
      // Between the panel's edge and its title there are at least 14 points of nothing.
      const under = top + Math.round(w * 0.02);
      for (let x = left; x <= right; x += 1) if (!isCream(x, under)) { faults.push("something lies over the panel's title"); break; }
      return faults;
    }, { src: `data:image/${file.endsWith('.png') ? 'png' : 'jpeg'};base64,${readFileSync(file).toString('base64')}`, cream: CREAM, away: AWAY, keyboard: /-code|\.typing/.test(file) });
  } finally {
    await page.close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { chromium } = await import('playwright');
  const browser = await chromium.launch();
  let wrong = 0;
  for (const file of process.argv.slice(2)) {
    const faults = await panelFaults(browser, file);
    wrong += faults.length;
    console.log(`${file}: ${faults.join('; ') || 'right'}`);
  }
  await browser.close();
  process.exit(wrong ? 1 : 0);
}
