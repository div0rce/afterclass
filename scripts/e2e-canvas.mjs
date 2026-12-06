// Quad — canvas browser e2e (M19). Drives the game screen in a real browser against the full edge
// stack and asserts the interaction works: tap-to-select (pointer-up based, robust to pointer
// capture), wheel zoom, drag pan, and a two-finger PINCH via real touch (CDP) — the DOM parts a
// build can't verify. (`pinchScale`/`clampAxis`/`restAt` are also unit-tested.) A second pass holds
// the screen to its phone contract: nothing scrolls, the board rests clear of the HUD and the zoom
// buttons, a touch on too-small cells dives in, and the tray stays under the thumb. Runs as a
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

const browser = await chromium.launch(process.env.E2E_CHANNEL ? { channel: process.env.E2E_CHANNEL } : {});
const page = await browser.newPage({ viewport: { width: 1000, height: 800 }, hasTouch: true });
try {
  let currentPixelReads = 0;
  page.on('request', (request) => {
    const path = new URL(request.url()).pathname;
    if (/^\/api\/v1\/canvas\/current\/pixels\/\d+\/\d+$/.test(path)) currentPixelReads += 1;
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
	      canvasFitsStage:
	        !!canvasRect &&
	        !!stageRect &&
	        canvasRect.width <= stageRect.width + 1 &&
	        canvasRect.height <= stageRect.height + 1,
	      canvasPreservesPixelAspect:
	        !!canvas &&
	        !!canvasRect &&
	        Math.abs(canvasRect.width / canvasRect.height - canvas.width / canvas.height) < 0.01,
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
  const transformOf = () =>
    page.evaluate(() => {
      const c = document.querySelector('canvas');
      return c?.parentElement ? getComputedStyle(c.parentElement).transform : 'none';
    });
  const scaleOf = () =>
    page.evaluate(() => {
      const c = document.querySelector('canvas');
      return c?.parentElement ? new DOMMatrixReadOnly(getComputedStyle(c.parentElement).transform).a : 1;
    });

  // Tap-to-select (the placement entry point; robust to pointer capture).
  await page.mouse.click(box.x + box.width * 0.3, box.y + box.height * 0.3);
  const selectWorks = !!(await page.waitForSelector(DIALOG, { timeout: 5000 }).catch(() => null));

  // Wheel zoom → the canvas layer scale increases.
  await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.5);
  const scaleBeforeWheel = await scaleOf();
  await page.mouse.wheel(0, -360);
  const zoomWorks = (await scaleOf()) > scaleBeforeWheel + 0.05;

  // Drag pan → the layer transform changes.
  const before = await transformOf();
  await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.5);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.5 - 60, box.y + box.height * 0.5 - 40, { steps: 6 });
  await page.mouse.up();
  const panWorks = before !== (await transformOf());

  // Tap-to-select still works after the gestures. Close the dialog first so the assertion proves the
  // POST-gesture tap re-opened it (not that the original selection is merely still mounted).
  await page.click('button[aria-label="Cancel selection"]');
  await page.waitForSelector(DIALOG, { state: 'detached', timeout: 3000 });
  await page.mouse.click(box.x + box.width * 0.6, box.y + box.height * 0.45);
  const selectAfterGestures = !!(await page.waitForSelector(DIALOG, { timeout: 3000 }).catch(() => null));
	  const pickerChrome = await page.evaluate((dialogSelector) => {
	    const dialog = document.querySelector(dialogSelector);
	    const paletteButtons = dialog?.querySelectorAll('button[data-palette-color]');
	    const colorCells = dialog?.querySelectorAll('.quad-color-grid > .quad-swatch');
	    const customToggle = dialog?.querySelector('button[aria-label="Custom color editor"]');
	    const customTextInput = dialog?.querySelector('#quad-custom-color-input');
	    const cells = [...(colorCells ?? [])];
	    const rowCount = new Set(cells.map((cell) => Math.round(cell.getBoundingClientRect().top))).size;
	    return {
	      paletteHasFifteenPresetColors: paletteButtons?.length === 15,
	      pickerHasSixteenCells: colorCells?.length === 16,
	      pickerHasTwoRows: rowCount === 2,
	      hasCustomToggle: customToggle instanceof HTMLButtonElement,
	      hasNoManualCustomColorInput: !(customTextInput instanceof HTMLInputElement),
	    };
	  }, DIALOG);
  await page.click('button[aria-label="Custom color editor"]');
  await page.waitForSelector('#quad-custom-color-editor', { timeout: 3000 });
  const editorChrome = await page.evaluate(() => {
	    const editor = document.querySelector('#quad-custom-color-editor');
	    const eyedropper = editor?.querySelector('.quad-eyedropper-btn');
	    const nativeInput = editor?.querySelector('input[type="color"]');
	    const preview = editor?.querySelector('.quad-native-color-shell');
	    const hueSlider = editor?.querySelector('.quad-hue-slider input[type="range"]');
	    const saturationValueSquare = editor?.querySelector('.quad-custom-sv[role="slider"]');
	    const rgbInputs = editor?.querySelectorAll('.quad-color-number input[type="number"]');
	    const textInput = editor?.querySelector('input[type="text"]');
	    return {
	      customEditorAppearsBelow: !!editor,
	      hasHighResEyedropperButton: !!eyedropper && !!eyedropper.querySelector('.quad-eyedropper-icon'),
	      hasNoNativeCustomColorInput: !(nativeInput instanceof HTMLInputElement),
	      hasPixelPreview: preview instanceof HTMLSpanElement,
	      hasHueSlider: hueSlider instanceof HTMLInputElement,
	      hasSaturationValueSquare: !!saturationValueSquare,
	      hasExactRgbInputs: rgbInputs?.length === 3,
	      editorHasNoTextInput: !(textInput instanceof HTMLInputElement),
	    };
	  });
	  await page.locator('.quad-hue-slider input[type="range"]').evaluate((input) => {
	    input.value = '180';
	    input.dispatchEvent(new Event('input', { bubbles: true }));
	    input.dispatchEvent(new Event('change', { bubbles: true }));
	  });
	  const svBox = await page.locator('.quad-custom-sv').boundingBox();
	  await page.mouse.click(svBox.x + svBox.width * 0.82, svBox.y + svBox.height * 0.18);
	  await page.locator('#quad-custom-color-r').fill('18');
	  await page.locator('#quad-custom-color-g').fill('171');
	  await page.locator('#quad-custom-color-b').fill('52');
  // The mixed color is the one in hand: the reticle previews it. A visitor's one action is to sign in.
  const customColorEditorWorks = await page.evaluate(() => {
    const reticle = document.querySelector('.quad-marquee');
    const action = document.querySelector('.quad-place');
    return (
      !!document.querySelector('#quad-custom-color-editor') &&
      !!reticle &&
      getComputedStyle(reticle).getPropertyValue('--fill').trim().toUpperCase() === '#12AB34' &&
      action instanceof HTMLAnchorElement &&
      action.dataset.state === 'signin' &&
      action.getAttribute('href') === '/signin'
    );
  });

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
  const oneQuickLookPerSelection = currentPixelReads === 2;

  // ----- The phone contract: an upright phone, a thumb, no mouse. -----
  const phone = await browser.newPage({ viewport: { width: 390, height: 664 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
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
        zoom: rect('.quad-zoom'),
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
    phoneBoardClearOfZoom: atRest.board.bottom <= atRest.zoom.top,
    phoneTrayUnderTheBoard: atRest.tray.top >= atRest.stage.bottom - 1 && atRest.tray.bottom <= atRest.viewport.height + 0.5,
    phonePlaceIsThumbSized: atRest.place.height >= 44 && atRest.place.bottom <= atRest.viewport.height,
    phonePaletteAlwaysShown: (await phone.locator('button[data-palette-color]:visible').count()) === 15,
  };
  // A touch on cells too small for a finger dives in around it and selects; a color is one more tap.
  await phone.touchscreen.tap(atRest.board.left + atRest.board.width * 0.4, atRest.board.top + atRest.board.height * 0.45);
  const phoneSelects = !!(await phone.waitForSelector(DIALOG, { timeout: 5000 }).catch(() => null));
  await phone.waitForTimeout(450); // the dive is a 220ms glide
  await phone.locator('button[data-palette-color]').nth(2).tap();
  const dived = await rects();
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
    phoneTrayStillInViewport: dived.tray.bottom <= dived.viewport.height + 0.5 && dived.place.bottom <= dived.viewport.height,
  };
  // Opening the cell's history grows the tray: the zoom holds and the cell stays in sight.
  await phone.locator('.quad-dock-link').tap();
  await phone.waitForTimeout(300);
  const withHistory = await rects();
  await phone.locator('button[aria-label="Fit the whole canvas"]').tap();
  await phone.waitForTimeout(450);
  const refit = await rects();
  const phoneTray = {
    phoneZoomHoldsWhenTrayGrows: Math.abs(withHistory.cell - dived.cell) < 0.01 && withHistory.stage.height < dived.stage.height,
    phoneCellStaysInSight: !!withHistory.reticle && withHistory.reticle.top >= withHistory.stage.top && withHistory.reticle.bottom <= withHistory.stage.bottom,
    phoneFitShowsTheWholeBoard: refit.board.width <= refit.stage.width + 1 && refit.board.height <= refit.stage.height + 1,
  };
  await phone.close();

  const results = {
    ...layoutContract,
    selectWorks,
	    ...pickerChrome,
	    ...editorChrome,
	    customColorEditorWorks,
    zoomWorks,
    panWorks,
    selectAfterGestures,
    pinchWorks,
    oneQuickLookPerSelection,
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
