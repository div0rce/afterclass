// Afterclass — holds a page still for its photograph (docs/TESTING.md §5.3): its clocks, its strips and the mouse.
/* global document, window, MutationObserver */
import { hangTheSky, steadyShot } from './drawn.mjs';

/**
 * Runs inside the page, so it can use nothing from this file. It rewrites the page's clocks and keeps them
 * rewritten until `letGo`: a countdown that ticks between the rewriting and the picture is put back before the
 * page is painted. Without that, an event's seconds were in some pictures and not others (Dec 30).
 */
function stillTheClocks() {
  const rules = [
    [/\b(\d{4}-\d{2}-\d{2})T\d{2}:\d{2}(:\d{2}(\.\d+)?)?Z?\b/g, (m, day) => `${day} 00:00`], // a timestamp shown raw
    [/\b\d{1,2}:\d{2}(:\d{2})?(\s?[AP]M)?\b/gi, (m) => `00:00${/m$/i.test(m) ? ' PM' : ''}`],
    [/\b\d+\s?[dhm](\s\d+\s?[hms]){1,3}\b/g, (m) => m.replace(/\d+/g, '00')],
    // One wording for every short while: "just now", "1 minute ago" and "2 minutes ago" are the same screen a moment apart.
    [/\b(\d+|an?)\s(seconds?|minutes?|mins?|hours?|hrs?)\s(ago|left)\b/gi, (m, n, unit, tail) => `0 minutes ${tail}`],
    [/\bin\s(\d+|an?)\s(seconds?|minutes?|mins?|hours?|hrs?)\b/gi, 'in 0 minutes'],
    [/\bjust now\b/gi, '0 minutes ago'],
    [/\/r\/[0-9A-Z]{2,}/g, (m) => `/r/${'0'.repeat(m.length - 3)}`],
    [/\blocalhost:\d{2,5}/g, 'localhost'], // the port this stack happens to run on
  ];
  // A <time> is a clock or a date by its own word, however its pieces are nested. One write says both, so a page already stilled is left alone.
  const ruled = (text, el) => {
    const said = rules.reduce((so, [pattern, to]) => so.replace(pattern, to), text);
    return el?.closest('time') ? said.replace(/\d+/g, '00') : said;
  };
  const words = () => {
    const walker = document.createTreeWalker(document.body, 4);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (!/\d|just now/i.test(node.nodeValue) || node.parentElement?.closest('script, style, [data-look="live"]')) continue;
      // Text by text: writing a whole element would flatten a countdown's boxes into one line of words.
      const text = ruled(node.nodeValue, node.parentElement);
      if (text !== node.nodeValue) node.nodeValue = text;
    }
    // A framework writes "5h 18m 21s" as several pieces of text in one element: read them as the one line they are.
    for (const el of document.body.querySelectorAll('*')) {
      if (el.childNodes.length < 2 || el.childElementCount > 0 || !/\d/.test(el.textContent) || el.closest('script, style, [data-look="live"]')) continue;
      const text = ruled(el.textContent, el);
      if (text !== el.textContent) el.textContent = text;
    }
  };
  const boxes = () => document.body.querySelectorAll('*').length;
  const before = boxes();
  words();
  for (const input of document.querySelectorAll('input[type="datetime-local"], input[type="time"], input[type="date"]')) {
    input.value = input.type === 'time' ? '00:00' : input.type === 'date' ? '2000-01-01' : '2000-01-01T00:00';
  }
  for (const input of document.querySelectorAll('input[type="text"], input:not([type]), input[type="url"]')) {
    const value = input.value.replace(/\/r\/[0-9A-Z]{2,}/g, (m) => `/r/${'0'.repeat(m.length - 3)}`).replace(/\blocalhost:\d{2,5}/g, 'localhost');
    if (value !== input.value) input.value = value;
  }
  if (!window.lookStill) {
    window.lookStill = new MutationObserver((changes, watch) => {
      words();
      watch.takeRecords(); // its own writes are no news: they would wake it without end
    });
    window.lookStill.observe(document.body, { characterData: true, childList: true, subtree: true });
  }
  return before - boxes();
}

/**
 * Runs inside the page. For a picture of a whole page the browser makes the window one pixel small for a moment, and
 * a strip scrolled sideways is pushed back by it. The page puts it in place again only when it drew a frame in
 * between, so Blackout's hall was in some pictures and the edge of its neighbors in others (Jan 1). Every strip and
 * list is put back where it stood as soon as it has its size again, before the page is painted.
 */
function holdTheStrips() {
  window.lookHeld?.();
  const held = [...document.querySelectorAll('body *')]
    .filter((el) => el.scrollLeft !== 0 || el.scrollTop !== 0)
    .map((el) => ({ el, left: el.scrollLeft, top: el.scrollTop, wide: el.clientWidth, high: el.clientHeight }));
  const putBack = () => {
    for (const { el, left, top, wide, high } of held) {
      if (el.clientWidth === wide && el.clientHeight === high) el.scrollTo({ left, top, behavior: 'instant' });
    }
  };
  window.addEventListener('resize', putBack);
  window.lookHeld = () => window.removeEventListener('resize', putBack);
}

/**
 * A clock is not a design. The time of day, a countdown, "3 minutes ago" and a code made up for each
 * account are different on every run, so each is rewritten to a fixed stand-in of the same shape just
 * before the picture: the words around it, its type and its place are still compared. Anything else
 * that moves by itself is marked on the page with data-look="live" and painted over.
 */
export async function still(page) {
  await page.evaluate(hangTheSky).catch(() => {});
  await page.evaluate(holdTheStrips).catch(() => {});
  const flattened = await page.evaluate(stillTheClocks).catch(() => 0);
  // Only words may be rewritten. An element lost here is a piece of the design nobody compares any more.
  if (flattened > 0) throw new Error(`the look check itself removed ${flattened} element${flattened === 1 ? '' : 's'} from the page while stilling its clocks`);
}

/** The page's clocks and strips are its own again, for whatever a flow does next. */
export async function letGo(page) {
  await page
    .evaluate(() => {
      window.lookStill?.disconnect();
      delete window.lookStill;
      window.lookHeld?.();
      delete window.lookHeld;
    })
    .catch(() => {});
}

/**
 * The mouse is left where a flow last pressed. What comes under it there is drawn hovered on some runs and not
 * on others (the next card's key in a how-to, Dec 30), so it is taken off the page first.
 */
export const liftTheMouse = (page) => page.mouse.move(-10, -10);

/**
 * The camera tried on a page made to catch it: a countdown much faster than any clock, a key that
 * comes under the mouse, and a strip scrolled sideways. Every look check starts with this, so none of these faults can
 * come back unseen.
 */
async function tellWhy(browser, page, seen) {
  console.log(`why: browser ${browser.version()} html ${await page.evaluate(() => JSON.stringify([document.body.innerHTML, document.documentElement.scrollHeight, [...document.querySelectorAll('*')].filter((e) => e.scrollTop || e.scrollLeft).map((e) => e.tagName)]))}`);
  for (const n of [1, 2, 3]) {
    const one = seen.find((each) => each.as === n);
    if (one) console.log(`why: picture ${n} ${one.shot.toString('base64')}`);
  }
  const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
  const pattern = async (name, before) => {
    const all = [];
    for (let i = 0; i < 12; i += 1) {
      await before();
      const shot = (await page.screenshot()).toString('base64');
      if (!all.includes(shot)) all.push(shot);
      process.stdout.write(`${i === 0 ? `why: ${name}: ` : ' '}${all.indexOf(shot) + 1}`);
      await sleep(20);
    }
    console.log('');
  };
  await pattern('as it is', () => still(page));
  await pattern('without the strips', () => page.evaluate(stillTheClocks));
  await pattern('only the strips', () => page.evaluate(holdTheStrips));
  await pattern('nothing but the watch', () => undefined);
  await pattern('strips, then a wait', async () => { await still(page); await sleep(100); });
}
export async function holdsStill(browser) {
  const page = await browser.newPage({ viewport: { width: 300, height: 200 } });
  try {
    await page.setContent('<style>button{position:absolute;inset:80px 20px;background:#fff}button:hover{background:#f00}</style><time>9 days <b>59</b></time><p>Ends in 9:59</p><time>just now</time><time>5 minutes ago</time><time>5<!-- --> minutes ago</time><button>Next</button>');
    await page.evaluate(() => {
      let n = 0;
      window.setInterval(() => {
        n += 1;
        document.querySelector('b').textContent = String(10 + (n % 50));
        document.querySelector('p').firstChild.nodeValue = `Ends in 9:${10 + (n % 50)}`;
      }, 3);
    });
    // Which of the pictures were the same, by number: "1 2 2 2 2 2" is a page that settled, "1 2 3 4" a clock that ticks.
    const seen = [];
    const take = async () => {
      await still(page);
      const shot = await page.screenshot();
      const known = seen.find((one) => one.shot.equals(shot));
      seen.push({ shot, as: known?.as ?? new Set(seen.map((one) => one.as)).size + 1 });
      return shot;
    };
    await page.mouse.move(150, 100);
    await liftTheMouse(page);
    // Stricter than the camera, which wants three the same in ten: a first picture taken while a busy machine is still
    // drawing the page is no fault (Jan 1), and a clock that ticks never gives five.
    const { steady } = await steadyShot(take, () => new Promise((done) => setTimeout(done, 20)), { same: 5 });
    if (!steady) await tellWhy(browser, page, seen);
    if (!steady) throw new Error(`the look check cannot hold a ticking clock still: pictures ${seen.map((one) => one.as).join(' ')} (scripts/look/still.mjs)`);
    if ((await page.locator('button:hover').count()) > 0) throw new Error('the look check leaves the mouse on the page (scripts/look/still.mjs)');
    const said = await page.locator('time').allTextContents();
    if (said.join() !== '00 days 00,00 minutes ago,00 minutes ago,00 minutes ago') throw new Error(`the look check stills a clock as "${said.join()}" (scripts/look/still.mjs)`);
    await letGo(page);
    await page.waitForFunction(() => document.querySelector('b').textContent !== '00', undefined, { timeout: 2000 });

    await page.setContent('<style>body{margin:0;height:900px}div{display:flex;overflow-x:auto;scroll-snap-type:x mandatory}p{flex:none;width:100%;height:50px;margin:0;scroll-snap-align:start}</style><div><p>1<p>2<p>3<p>4</div>');
    const stands = () => page.evaluate(() => document.querySelector('div').scrollLeft);
    await page.evaluate(() => document.querySelector('div').scrollTo({ left: 600, behavior: 'instant' }));
    for (let i = 0; i < 3; i += 1) {
      await still(page);
      await page.screenshot({ fullPage: true });
      if ((await stands()) !== 600) throw new Error(`a picture of a whole page moves a strip from 600 to ${await stands()} (scripts/look/still.mjs)`);
    }
    await letGo(page);
  } finally {
    await page.close();
  }
}
