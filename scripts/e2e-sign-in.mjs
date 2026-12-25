// scripts/e2e-sign-in.mjs — one sign-in call from a browser suite, asked the way a polite client asks.
// Sign-in has a budget for each address (ten calls a minute, apps/api/src/app.ts), and every account a
// suite makes comes from one address. A runner quick enough to make them all inside a minute is told
// 429, so the call waits as long as the server says and asks once more. The budget itself is tested in
// apps/api/src/__tests__/auth.integration.test.ts.
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** POST `data` to a sign-in route. Anything but `expected`, after that one wait, throws under `what`. */
export async function postSignIn(context, url, data, { what, expected, wait = sleep }) {
  let res = await context.request.post(url, { data });
  if (res.status() === 429) {
    await wait((Number(res.headers()['retry-after'] ?? 60) + 1) * 1000);
    res = await context.request.post(url, { data });
  }
  if (res.status() !== expected) throw new Error(`${what}: ${res.status()} ${await res.text()}`);
  return res;
}
