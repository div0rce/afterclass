// Quad — canvas browser e2e (M19). Drives the game screen in a real browser against the full edge
// stack and asserts the interaction works: tap-to-select (pointer-up based, robust to pointer
// capture), wheel zoom, drag pan, and a two-finger PINCH via real touch (CDP) — the DOM parts a
// build can't verify. (`pinchScale`/`clampAxis`/`restAt` are also unit-tested.) It holds the color
// mixer to its picture: the color you press is the color you get. A second pass holds the screen to its
// phone contract, status bar and home bar included: nothing scrolls, the board rests clear of the HUD
// and of the keys under it, the way back is bottom left, a touch on too-small cells dives in, a picked
// pixel's tag stands in sight, and the tray stays under the thumb and hardly grows. Runs as a
// visitor (placing itself is covered by the API integration tests). Exits non-zero on any failure
// and runs against the production image set in CI.
//
// Prerequisites:
//   docker compose -f docker-compose.prod.yml --env-file .env.prod.example up -d --build
//   # seed an active canvas (the API serves dims from it):
//   docker exec quad-postgres-1 psql -U quad -d quad \
//     -c "INSERT INTO \"Tenant\"(id,slug,\"publicTitle\",status,\"updatedAt\") VALUES ('ten_rutgers','rutgers','Rutgers Quad','active',now()) ON CONFLICT (id) DO NOTHING;" \
//     -c "INSERT INTO \"Canvas\"(id,\"tenantId\",\"termLabel\",status,width,height,\"updatedAt\") VALUES ('cv_e2e','ten_rutgers','F26','active',40,30,now()) ON CONFLICT (id) DO NOTHING;"
//   pnpm test:e2e:install
//   E2E_URL=http://rutgers.localhost:8088/canvas pnpm test:e2e
// E2E_CHANNEL=chrome drives an installed Chrome instead of the downloaded Chromium.
import { chromium } from 'playwright';

const E2E_URL = process.env.E2E_URL ?? 'http://rutgers.localhost:8088/canvas';
const DIALOG = '[role="dialog"][aria-label="Place a pixel"]';

/** The color a page really shows at each point, as [r, g, b], read back from a screenshot. */
async function shown(page, points) {
  const png = (await page.screenshot()).toString('base64');
  return page.evaluate(
    async ({ data, spots }) => {
      const picture = await createImageBitmap(new Blob([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], { type: 'image/png' }));
      const canvas = new OffscreenCanvas(picture.width, picture.height);
      const ctx = canvas.getContext('2d');
      ctx.drawImage(picture, 0, 0);
      const scale = picture.width / window.innerWidth;
      return spots.map(({ x, y }) => [...ctx.getImageData(Math.round(x * scale), Math.round(y * scale), 1, 1).data].slice(0, 3));
    },
    { data: png, spots: points },
  );
}
/** #RRGGBB as [r, g, b]. */
const rgb = (hex) => [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16));
/** A color the mixer holds: `--mixed` (the one in hand) or `--hue` (the bare hue under the strip's thumb). */
const mixerColor = async (page, name) => rgb(await page.locator('#quad-mixer').evaluate((el, key) => el.style.getPropertyValue(key).trim(), name));
/** Close enough to be the same color to an eye: a press lands on a whole step of the scale, not between two. */
const near = (a, b, give = 14) => a.every((part, i) => Math.abs(part - b[i]) <= give);

const browser = await chromium.launch(process.env.E2E_CHANNEL ? { channel: process.env.E2E_CHANNEL } : {});
const page = await browser.newPage({ viewport: { width: 1000, height: 800 }, hasTouch: true });
try {
  let storyReads = 0;
  page.on('request', (request) => {
    const path = new URL(request.url()).pathname;
    if (/^\/api\/v1\/canvas\/current\/pixels\/\d+\/\d+\/history$/.test(path)) storyReads += 1;
  });
  await page.goto(E2E_URL, { waitUntil: 'networkidle' });
  await page.waitForSelector('canvas', { timeout: 15000 });
  const box = await (await page.$('canvas')).boundingBox();
  const layoutContract = await page.evaluate(() => {
    const canvas = document.querySelector('canvas.quad-canvas');
    const stage = document.querySelector('.quad-canvas-stage');
    const canvasRect = canvas?.getBoundingClientRect();
    const stageRect = stage?.getBoundingClientRect();
    const gameRect = document.querySelector('.quad-game')?.getBoundingClientRect();
    const trayRect = document.querySelector('.quad-game-dock')?.getBoundingClientRect();
    const canvasLabel = canvas?.getAttribute('aria-label') ?? '';

    return {
      gameFillsViewport:
        !!gameRect && Math.round(gameRect.width) === window.innerWidth && Math.round(gameRect.height) === window.innerHeight,
      canvasFitsStage: !!canvasRect && !!stageRect && canvasRect.width <= stageRect.width + 1 && canvasRect.height <= stageRect.height + 1,
      canvasPreservesPixelAspect: !!canvas && !!canvasRect && Math.abs(canvasRect.width / canvasRect.height - canvas.width / canvas.height) < 0.01,
      canvasInstructionsOnLabel:
        canvasLabel.includes('focus the canvas to navigate cells with the arrow keys') &&
        canvasLabel.includes('press Enter to choose a color'),
      trayInViewport: !!trayRect && trayRect.bottom <= window.innerHeight + 0.5 && trayRect.right <= window.innerWidth + 0.5,
      noCanvasStatusDescription: canvas?.getAttribute('aria-describedby') !== 'canvas-keyboard-status',
      noDocumentScroll: document.documentElement.scrollHeight <= window.innerHeight && document.body.scrollHeight <= window.innerHeight,
      noKeyboardStatusElement:
        !document.getElementById('canvas-keyboard-status') && !document.querySelector('.quad-canvas-keyboard-status'),
    };
  });
  // The board is laid out at its real size, never scaled by a transform (a scaled layer goes soft), so
  // where it is and how far in it is are both read off its box.
  const spotOf = async () => {
    const at = await page.locator('canvas.quad-canvas').boundingBox();
    return `${at.x},${at.y}`;
  };
  const scaleOf = async () => (await page.locator('canvas.quad-canvas').boundingBox()).width / box.width;

  // Tap-to-select (the placement entry point; robust to pointer capture).
  await page.mouse.click(box.x + box.width * 0.3, box.y + box.height * 0.3);
  const selectWorks = !!(await page.waitForSelector(DIALOG, { timeout: 5000 }).catch(() => null));

  // Wheel zoom → the board grows.
  await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.5);
  const scaleBeforeWheel = await scaleOf();
  await page.mouse.wheel(0, -360);
  const zoomWorks = (await scaleOf()) > scaleBeforeWheel + 0.05;

  // Drag pan → the board moves.
  const before = await spotOf();
  await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.5);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.5 - 60, box.y + box.height * 0.5 - 40, { steps: 6 });
  await page.mouse.up();
  const panWorks = before !== (await spotOf());

  // Tap-to-select still works after the gestures. Close the dialog first so the assertion proves the
  // POST-gesture tap re-opened it (not that the original selection is merely still mounted).
  await page.click('button[aria-label="Cancel selection"]');
  await page.waitForSelector(DIALOG, { state: 'detached', timeout: 3000 });
  await page.mouse.click(box.x + box.width * 0.6, box.y + box.height * 0.45);
  const selectAfterGestures = !!(await page.waitForSelector(DIALOG, { timeout: 3000 }).catch(() => null));
  const paintBox = await page.evaluate((dialogSelector) => {
    const cells = [...document.querySelectorAll(`${dialogSelector} .quad-color-grid > .quad-swatch`)];
    return {
      paletteHasFifteenPresetColors: document.querySelectorAll(`${dialogSelector} button[data-palette-color]`).length === 15,
      pickerHasSixteenCells: cells.length === 16,
      pickerHasTwoRows: new Set(cells.map((cell) => Math.round(cell.getBoundingClientRect().top))).size === 2,
    };
  }, DIALOG);

  // The mixer opens on the color in hand, in the paint box's place, and holds what its picture shows.
  const inHand = () => page.locator('.quad-marquee').evaluate((el) => el.style.getPropertyValue('--fill').trim().toUpperCase());
  await page.locator('button[data-palette-color]').nth(2).click();
  const opened = { fill: await inHand(), box: await page.locator('.quad-color-grid').boundingBox() };
  await page.click('button[aria-label="Mix a color"]');
  await page.waitForSelector('#quad-mixer', { timeout: 3000 });
  const mixer = {
    mixerKeepsTheColorInHand: (await inHand()) === opened.fill,
    mixerStartsFromTheColorInHand: near(await mixerColor(page, '--mixed'), rgb(opened.fill), 1),
    mixerPutsTheGivenColorsAway: (await page.locator('button[data-palette-color]').count()) === 0,
    mixerHasAnEyedropper: (await page.locator('#quad-mixer button[aria-label^="Eyedropper"] svg').count()) === 1,
  };
  // The strip, end to end: press a hue, get that hue. (It was once painted backwards: pink gave yellow.)
  const strip = await page.locator('.quad-mixer__hue').boundingBox();
  const hues = [0.12, 0.3, 0.45, 0.62, 0.8, 0.92].map((at) => ({ x: strip.x + strip.width * at, y: strip.y + strip.height / 2 }));
  await page.mouse.move(5, 5);
  await page.mouse.click(strip.x + 2, strip.y + strip.height / 2); // the thumb waits at the end, out of the picture
  const painted = await shown(page, hues);
  const got = [];
  for (const { x, y } of hues) {
    await page.mouse.click(x, y);
    got.push(await mixerColor(page, '--hue'));
  }
  mixer.hueStripGivesTheHueYouPress = painted.every((color, i) => near(color, got[i]));
  if (!mixer.hueStripGivesTheHueYouPress) console.error('hue strip: painted', JSON.stringify(painted), 'got', JSON.stringify(got));
  // The field the same way, with the thumb parked in the black corner while the picture is taken.
  const field = await page.locator('.quad-mixer__field').boundingBox();
  const shades = [[0.2, 0.2], [0.5, 0.35], [0.85, 0.15], [0.7, 0.7]].map(([x, y]) => ({ x: field.x + field.width * x, y: field.y + field.height * y }));
  await page.mouse.click(field.x + 1, field.y + field.height - 2);
  const paintedShades = await shown(page, shades);
  const gotShades = [];
  for (const { x, y } of shades) {
    await page.mouse.click(x, y);
    gotShades.push(await mixerColor(page, '--mixed'));
  }
  mixer.fieldGivesTheShadeYouPress = paintedShades.every((color, i) => near(color, gotShades[i]));
  if (!mixer.fieldGivesTheShadeYouPress) console.error('shades: painted', JSON.stringify(paintedShades), 'got', JSON.stringify(gotShades));
  // The mixed color is the one in hand: the reticle previews it. A visitor's one action is to sign in.
  const mixed = await inHand();
  mixer.reticleWearsTheMixedColor = near(await mixerColor(page, '--mixed'), rgb(mixed), 0);
  mixer.visitorIsAskedToSignIn = (await page.locator('a.quad-place[data-state="signin"][href="/signin"]').count()) === 1;
  await page.click('button[aria-label="Back to the given colors"]');
  const back = await page.locator('.quad-color-grid').boundingBox();
  mixer.givenColorsComeBackInPlace = (await page.locator('button[data-palette-color]').count()) === 15 && Math.abs(back.y - opened.box.y) < 1 && Math.abs(back.height - opened.box.height) < 1;
  mixer.mixedColorStaysInHand = (await inHand()) === mixed && (await page.locator('.quad-swatch--mix.quad-swatch--selected').count()) === 1;

  // Two-finger PINCH via real touch (CDP) → the two-pointer branch zooms in (scale increases).
  const cx = Math.round(box.x + box.width / 2);
  const cy = Math.round(box.y + box.height / 2);
  const client = await page.context().newCDPSession(page);
  const touch = (type, pts) => client.send('Input.dispatchTouchEvent', { type, touchPoints: pts });
  const scaleBeforePinch = await scaleOf();
  await touch('touchStart', [{ x: cx - 20, y: cy, id: 1 }, { x: cx + 20, y: cy, id: 2 }]);
  for (let d = 30; d <= 150; d += 30) await touch('touchMove', [{ x: cx - d, y: cy, id: 1 }, { x: cx + d, y: cy, id: 2 }]);
  await touch('touchEnd', []);
  await page.waitForTimeout(100);
  const pinchWorks = (await scaleOf()) > scaleBeforePinch + 0.05;
  const oneStoryReadPerPick = storyReads === 2;

  // ----- The phone contract: an upright phone, a thumb, no mouse, and the bars the phone keeps for itself. -----
  const phone = await browser.newPage({ viewport: { width: 390, height: 724 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const SAFE = { top: 47, bottom: 34, left: 0, right: 0 };
  await (await phone.context().newCDPSession(phone)).send('Emulation.setSafeAreaInsetsOverride', { insets: SAFE });
  await phone.goto(E2E_URL, { waitUntil: 'networkidle' });
  await phone.waitForSelector('canvas.quad-canvas[aria-busy="false"]', { timeout: 15000 });
  await phone.waitForTimeout(300);
  const rects = () =>
    phone.evaluate(() => {
      const rect = (selector) => {
        const r = document.querySelector(selector)?.getBoundingClientRect();
        return r ? { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height } : null;
      };
      const board = document.querySelector('canvas.quad-canvas');
      return {
        board: rect('canvas.quad-canvas'),
        stage: rect('.quad-canvas-stage'),
        hud: rect('.quad-game-hud'),
        keys: rect('.quad-game-keys'),
        back: rect('.quad-game-keys .quad-back'),
        tag: rect('.quad-tag'),
        tray: rect('.quad-game-dock'),
        place: rect('.quad-place'),
        reticle: rect('.quad-marquee'),
        cell: board ? board.getBoundingClientRect().width / board.width * 8 : 0, // 8 = the canvas's backing px per cell
        scrolls: document.documentElement.scrollHeight > window.innerHeight || document.documentElement.scrollWidth > window.innerWidth,
        viewport: { width: window.innerWidth, height: window.innerHeight },
      };
    });
  const atRest = await rects();
  const phoneLayout = {
    phoneNeverScrolls: !atRest.scrolls,
    phoneBoardFitsStage: atRest.board.width <= atRest.stage.width + 1 && atRest.board.bottom <= atRest.stage.bottom + 1,
    phoneBoardClearOfHud: atRest.board.top >= atRest.hud.bottom,
    phoneHudClearOfTheStatusBar: atRest.hud.top >= SAFE.top,
    phoneBoardClearOfTheKeys: atRest.board.bottom <= atRest.keys.top,
    phoneBackIsBottomLeft: atRest.back.width >= 44 && atRest.back.height >= 44 && atRest.back.left === 12 && Math.abs(atRest.tray.top - atRest.back.bottom - 12) <= 2,
    phoneTableIsPlain: await phone.locator('.quad-canvas-stage').evaluate((el) => getComputedStyle(el).backgroundImage === 'none'),
    phoneTrayUnderTheBoard: atRest.tray.top >= atRest.stage.bottom - 1 && atRest.tray.bottom <= atRest.viewport.height + 0.5,
    phonePlaceIsThumbSized: atRest.place.height >= 44 && atRest.place.bottom <= atRest.viewport.height - SAFE.bottom,
    phonePaletteAlwaysShown: (await phone.locator('button[data-palette-color]:visible').count()) === 15,
  };
  // A touch on cells too small for a finger dives in around it and selects; a color is one more tap.
  await phone.touchscreen.tap(atRest.board.left + atRest.board.width * 0.4, atRest.board.top + atRest.board.height * 0.45);
  const phoneSelects = !!(await phone.waitForSelector(DIALOG, { timeout: 5000 }).catch(() => null));
  await phone.waitForTimeout(450); // the dive is a 220ms glide
  await phone.locator('button[data-palette-color]').nth(2).tap();
  const dived = await rects();
  const tag = await phone.locator('.quad-tag').textContent();
  const swatch = await phone.locator('button[data-palette-color]').nth(2).evaluate((el) => getComputedStyle(el).backgroundColor);
  const fill = await phone.locator('.quad-marquee').evaluate((el) => {
    const probe = document.createElement('i');
    probe.style.color = getComputedStyle(el).getPropertyValue('--fill');
    el.append(probe);
    const color = getComputedStyle(probe).color;
    probe.remove();
    return color;
  });
  const phoneDive = {
    phoneSelects,
    phoneTouchDivesToTappableCells: atRest.cell < 16 && dived.cell >= 16,
    phoneReticleStaysOnStage:
      !!dived.reticle && dived.reticle.top >= dived.stage.top && dived.reticle.bottom <= dived.stage.bottom && dived.reticle.left >= 0 && dived.reticle.right <= dived.stage.right,
    phoneReticleWearsTheColorInHand: fill === swatch,
    phoneVisitorIsAskedToSignIn: (await phone.locator('a.quad-place[data-state="signin"]').count()) === 1,
    phoneTrayDoesNotMoveForAPick: Math.abs(dived.tray.top - atRest.tray.top) < 1,
    phoneTagNamesThePixel: /\d+, \d+/.test(tag ?? ''),
    phoneTagInSight: !!dived.tag && dived.tag.top >= dived.hud.bottom && dived.tag.bottom <= dived.keys.top && dived.tag.left >= 0 && dived.tag.right <= dived.viewport.width,
    phoneTagClearOfItsPixel: !!dived.tag && (dived.tag.bottom <= dived.reticle.top || dived.tag.top >= dived.reticle.bottom),
  };
  // The mixer takes the paint box's place: the tray hardly grows, the zoom holds, the cell stays in sight.
  await phone.locator('button[aria-label="Mix a color"]').tap();
  await phone.waitForTimeout(300);
  const mixing = await rects();
  await phone.locator('.quad-game-keys button[aria-label="Fit the whole canvas"]').tap();
  await phone.waitForTimeout(450);
  const refit = await rects();
  const phoneTray = {
    phoneMixerTakesThePaintBoxsPlace: (await phone.locator('button[data-palette-color]').count()) === 0 && mixing.tray.height - dived.tray.height <= 40,
    phoneZoomHoldsWhileMixing: Math.abs(mixing.cell - dived.cell) < 0.01,
    phoneCellStaysInSight: !!mixing.reticle && mixing.reticle.top >= mixing.stage.top && mixing.reticle.bottom <= mixing.keys.top,
    phoneFitShowsTheWholeBoard: refit.board.width <= refit.stage.width + 1 && refit.board.height <= refit.stage.height + 1,
  };
  await phone.close();

  const results = {
    ...layoutContract,
    selectWorks,
    ...paintBox,
    ...mixer,
    zoomWorks,
    panWorks,
    selectAfterGestures,
    pinchWorks,
    oneStoryReadPerPick,
    ...phoneLayout,
    ...phoneDive,
    ...phoneTray,
  };
  const failed = Object.entries(results).filter(([, ok]) => !ok).map(([k]) => k);
  console.log(JSON.stringify(results, null, 2));
  if (failed.length) {
    console.error('CANVAS E2E FAILED: ' + failed.join(', '));
    process.exitCode = 1;
  } else {
    console.log('CANVAS E2E PASSED');
  }
} finally {
  await browser.close();
}
