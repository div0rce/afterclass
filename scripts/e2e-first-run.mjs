// scripts/e2e-first-run.mjs — first run, finished through the API. For an account a browser suite
// needs past it: an account that has not finished is sent back to first run from every page
// (docs/FRONTEND.md §9b). The suite that tests first run itself walks it on the page
// (scripts/e2e-platform.mjs).
import { readFileSync } from 'node:fs';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let phones = 0;

/** The last match of `pattern` (one capture) that the API logged after `from`. */
async function fromLog(apiLog, from, pattern) {
  for (let i = 0; i < 50; i += 1) {
    const found = [...readFileSync(apiLog, 'utf8').slice(from).matchAll(pattern)].at(-1)?.[1];
    if (found) return found;
    await sleep(100);
  }
  throw new Error(`nothing matching ${pattern} in the API log: is E2E_API_LOG the running API and is it outside production?`);
}

/**
 * Finish first run for the account signed in to `context`, which already has its name: a verified
 * phone where the stack can text a code (TEXTS_DEV_LOG=1), the class year and the 18 and over line, done.
 */
export async function finishFirstRun(context, { web, apiLog }) {
  const prefs = await (await context.request.get(`${web}/api/v1/notifications/preferences`)).json();
  if (prefs.available === true && !prefs.phone?.verified) {
    phones += 1;
    const sent = readFileSync(apiLog, 'utf8').length;
    const number = `(201) 555-${String((Date.now() + phones * 7) % 10000).padStart(4, '0')}`;
    const texted = await context.request.post(`${web}/api/v1/account/phone`, { data: { phone: number } });
    if (texted.status() >= 300) throw new Error(`phone: ${texted.status()} ${await texted.text()}`);
    const code = await fromLog(apiLog, sent, /\[texts\][^\n]*?\b(\d{6})\b/g);
    const verified = await context.request.post(`${web}/api/v1/account/phone/verify`, { data: { code } });
    if (verified.status() >= 300) throw new Error(`phone code: ${verified.status()} ${await verified.text()}`);
  }
  const offer = await (await context.request.get(`${web}/api/v1/account/onboarding`)).json();
  const about = await context.request.patch(`${web}/api/v1/account`, { data: { graduationYear: offer.years[0], ageLine: true } });
  if (about.status() !== 200) throw new Error(`class year: ${about.status()} ${await about.text()}`);
  const done = await context.request.post(`${web}/api/v1/account/onboarding/complete`, { data: {} });
  if (done.status() !== 200) throw new Error(`first run: ${done.status()} ${await done.text()}`);
}
