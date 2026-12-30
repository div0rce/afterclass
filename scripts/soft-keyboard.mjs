/* global window, document, CSS, HTMLInputElement, HTMLTextAreaElement, requestAnimationFrame */
// scripts/soft-keyboard.mjs — an iPhone's on-screen keyboard, for the browser suites. Chromium has none, and a
// smaller window is not the same thing: on an iPhone the window keeps its height when the keyboard opens and
// only `visualViewport` shrinks, over several frames. A grey block stands where the keyboard would, so what it
// covers is covered in a picture too.
//
// `window.__moved` counts the times an iPhone would have scrolled the whole window to show the field: it does
// that when the field, at the moment it is given the focus, is somewhere the keyboard is about to be.
const FRAMES = 8;

/** Gives every page of `context` a keyboard `height` px tall that opens on a field and closes when it is left. */
export async function softKeyboard(context, height) {
  await context.addInitScript(
    ({ height, frames }) => {
      const seen = window.visualViewport;
      let up = 0;
      Object.defineProperty(seen, 'height', { configurable: true, get: () => window.innerHeight - up });
      const supports = CSS.supports.bind(CSS);
      CSS.supports = (...asked) => (asked[0] === '-webkit-touch-callout' ? true : supports(...asked));
      window.__moved = 0;
      window.__keyboard = () => up;

      const block = document.createElement('div');
      Object.assign(block.style, { position: 'fixed', left: 0, right: 0, bottom: 0, height: `${height}px`, zIndex: 2147483647, background: '#8b909c', transform: `translateY(${height}px)`, touchAction: 'none' });
      block.setAttribute('aria-hidden', 'true');
      block.dataset.keyboard = '';
      const draw = (px) => {
        up = Math.round(px);
        if (!block.isConnected) document.body.append(block);
        block.style.transform = `translateY(${height - up}px)`;
        seen.dispatchEvent(new Event('resize'));
      };
      let going = 0;
      let aim = 0;
      const to = (px) => {
        // On its way there already: starting over from here would only slow it down.
        if (px === aim) return;
        aim = px;
        const mine = ++going;
        const from = up;
        let frame = 0;
        const next = () => {
          if (mine !== going) return;
          frame += 1;
          draw(from + ((px - from) * frame) / frames);
          if (frame < frames) requestAnimationFrame(next);
        };
        requestAnimationFrame(next);
      };
      const isField = (el) => el instanceof HTMLTextAreaElement || (el instanceof HTMLInputElement && !['checkbox', 'radio', 'file', 'button', 'submit'].includes(el.type));
      window.addEventListener('focusin', (e) => {
        if (!isField(e.target)) return;
        if (e.target.getBoundingClientRect().bottom > window.innerHeight - height) window.__moved += 1;
        to(height);
      });
      // Leaving one field for another keeps it up. A field taken off the page says nothing as it goes, so it is looked for.
      setInterval(() => {
        if (up > 0 && !isField(document.activeElement)) to(0);
      }, 60);
    },
    { height, frames: FRAMES },
  );
}

/** The keyboard as far up, or down, as it goes. */
export async function keyboardIs(page, height) {
  await page.waitForFunction((px) => window.__keyboard() === px, height, { timeout: 4000 });
}
