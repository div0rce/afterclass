// The installed app and its push, the parts with no screen: what a browser can do about push, the
// calls that turn it on and off, and the service worker itself (public/sw.js), run here against a
// stand-in for the browser so what it shows and opens is checked.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { isAppleTouch, isNativeShell, keyBytes, leaveHere, subscribedHere, supportOf, turnOff, turnOn } from './app-install';

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const IPAD_AS_MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15';
const PIXEL = 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';

describe('what this browser can do about push', () => {
  const can = { hasWorker: true, hasPush: true, permission: 'default', appleTouch: false, standalone: false };

  it('is ready where push exists and was not refused', () => {
    expect(supportOf(can)).toBe('ready');
    expect(supportOf({ ...can, permission: 'granted' })).toBe('ready');
    expect(supportOf({ ...can, appleTouch: true, standalone: true })).toBe('ready');
  });

  it('is blocked once the player said no to the site', () => {
    expect(supportOf({ ...can, permission: 'denied' })).toBe('blocked');
  });

  it('asks an iPhone in Safari to go on the Home Screen first, and nothing of an installed one without push', () => {
    const safari = { hasWorker: true, hasPush: false, permission: null, appleTouch: true, standalone: false };
    expect(supportOf(safari)).toBe('install');
    expect(supportOf({ ...safari, standalone: true })).toBe('none');
    // The iPhone app's web view has no Share control, so it is never told to add the site to the Home Screen.
    expect(supportOf({ ...safari, nativeShell: true })).toBe('none');
    expect(isNativeShell('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 AfterclassApp/0.1.0')).toBe(true);
    expect(isNativeShell('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1')).toBe(false);
  });

  it('is none where a browser has no push at all', () => {
    expect(supportOf({ hasWorker: false, hasPush: false, permission: null, appleTouch: false, standalone: false })).toBe('none');
    expect(supportOf({ ...can, hasPush: false })).toBe('none');
  });

  it('knows an iPhone, and an iPad that says it is a Mac, from a Mac and an Android phone', () => {
    expect(isAppleTouch(IPHONE, 5)).toBe(true);
    expect(isAppleTouch(IPAD_AS_MAC, 5)).toBe(true);
    expect(isAppleTouch(IPAD_AS_MAC, 0)).toBe(false);
    expect(isAppleTouch(PIXEL, 5)).toBe(false);
  });

  it("reads the server's key as the bytes a browser subscribes with", () => {
    expect([...keyBytes('BAEC_-8')]).toEqual([4, 1, 2, 255, 239]);
  });
});

describe('turning push on and off', () => {
  afterEach(() => vi.unstubAllGlobals());

  const KEY = 'BAEC_-8';
  const STATE = { available: true, publicKey: KEY, on: true, earned: true };
  function setup(over: { permission?: string; status?: number } = {}) {
    const subscription = { endpoint: 'https://fcm.googleapis.com/fcm/send/x', toJSON: () => ({ endpoint: 'https://fcm.googleapis.com/fcm/send/x', keys: { p256dh: 'p', auth: 'a' } }), unsubscribe: vi.fn(async () => true) };
    let have: typeof subscription | null = null;
    const pushManager = {
      getSubscription: vi.fn(async () => have),
      subscribe: vi.fn(async () => {
        have = subscription;
        return subscription;
      }),
    };
    const registration = { pushManager };
    const register = vi.fn(async () => registration);
    const requestPermission = vi.fn(async () => over.permission ?? 'granted');
    const status = over.status ?? 200;
    const fetch = vi.fn(async () => new Response(JSON.stringify(status === 200 ? STATE : { error: { message: 'Finish a daily game first.' } }), { status }));
    vi.stubGlobal('fetch', fetch);
    vi.stubGlobal('Notification', { requestPermission });
    vi.stubGlobal('navigator', { serviceWorker: { register, ready: Promise.resolve(registration), getRegistration: async () => (have ? registration : undefined) } });
    return { subscription, pushManager, register, requestPermission, fetch, give: () => void (have = subscription) };
  }

  it('asks the browser, subscribes with the server key and hands the subscription to the server', async () => {
    const page = setup();
    expect(await turnOn(KEY)).toEqual({ ok: true, state: STATE });
    expect(page.requestPermission).toHaveBeenCalledTimes(1);
    expect(page.register).toHaveBeenCalledWith('/sw.js', { scope: '/' });
    expect(page.pushManager.subscribe).toHaveBeenCalledWith({ userVisibleOnly: true, applicationServerKey: keyBytes(KEY) });
    const [url, init] = page.fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/v1/push');
    expect(init.method).toBe('POST');
    expect(JSON.parse(String(init.body))).toEqual({ endpoint: 'https://fcm.googleapis.com/fcm/send/x', keys: { p256dh: 'p', auth: 'a' } });
  });

  it('registers and sends nothing when the player says no or closes the question', async () => {
    const no = setup({ permission: 'denied' });
    expect(await turnOn(KEY)).toMatchObject({ ok: false, reason: 'blocked' });
    expect(no.register).not.toHaveBeenCalled();
    expect(no.fetch).not.toHaveBeenCalled();
    const closed = setup({ permission: 'default' });
    expect(await turnOn(KEY)).toEqual({ ok: false, reason: 'dismissed', message: '' });
    expect(closed.fetch).not.toHaveBeenCalled();
  });

  it('drops the subscription again when the server will not keep it', async () => {
    const page = setup({ status: 409 });
    expect(await turnOn(KEY)).toEqual({ ok: false, reason: 'failed', message: 'Finish a daily game first.' });
    expect(page.subscription.unsubscribe).toHaveBeenCalledTimes(1);
  });

  it('turns off on the server first, then in this browser', async () => {
    const page = setup();
    page.give();
    expect((await turnOff()).ok).toBe(true);
    expect((page.fetch.mock.calls[0] as unknown as [string, RequestInit])[1].method).toBe('DELETE');
    expect(page.subscription.unsubscribe).toHaveBeenCalledTimes(1);
  });

  it('knows whether this browser is one of the devices, whatever the account says', async () => {
    const page = setup();
    expect(await subscribedHere()).toBe(false);
    page.give();
    expect(await subscribedHere()).toBe(true);
    vi.stubGlobal('navigator', {});
    expect(await subscribedHere()).toBe(false);
  });

  it('drops a subscription the account no longer has, so the key comes back', async () => {
    const page = setup();
    page.give();
    // Push was turned off on another device: the server has none of this account's browsers.
    const gone = vi.fn(async () => new Response(JSON.stringify({ here: false }), { status: 200 }));
    vi.stubGlobal('fetch', gone);
    expect(await subscribedHere()).toBe(false);
    const [url, init] = gone.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toContain('/api/v1/push/here');
    expect(JSON.parse(String(init.body))).toEqual({ endpoint: 'https://fcm.googleapis.com/fcm/send/x' });
    expect(page.subscription.unsubscribe).toHaveBeenCalledTimes(1);
    // Still there, or the server could not be asked: the browser keeps it.
    for (const answer of [new Response(JSON.stringify({ here: true }), { status: 200 }), new Response('{}', { status: 503 })]) {
      vi.stubGlobal('fetch', vi.fn(async () => answer));
      expect(await subscribedHere()).toBe(true);
    }
    expect(page.subscription.unsubscribe).toHaveBeenCalledTimes(1);
  });

  it('takes this browser off the account before a sign-out, and never stands in its way', async () => {
    const page = setup();
    await leaveHere();
    expect(page.fetch).not.toHaveBeenCalled();
    page.give();
    await leaveHere();
    const [url, init] = page.fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toContain('/api/v1/push/leave');
    expect(JSON.parse(String(init.body))).toEqual({ endpoint: 'https://fcm.googleapis.com/fcm/send/x' });
    expect(page.subscription.unsubscribe).toHaveBeenCalledTimes(1);
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new Error('offline'))));
    await expect(leaveHere()).resolves.toBeUndefined();
  });

  it('leaves this browser alone when the server did not turn it off', async () => {
    const page = setup({ status: 500 });
    page.give();
    expect((await turnOff()).ok).toBe(false);
    expect(page.subscription.unsubscribe).not.toHaveBeenCalled();
  });
});

describe('the service worker', () => {
  const source = readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'public', 'sw.js'), 'utf8');

  function boot() {
    const handlers = new Map<string, (event: Record<string, unknown>) => void>();
    const shown: Array<{ title: string; options: { body: string; tag: string; data: { path: string } } }> = [];
    const opened: string[] = [];
    const self = {
      location: { origin: 'https://afterclass.example' },
      addEventListener: (name: string, handler: (event: Record<string, unknown>) => void) => void handlers.set(name, handler),
      skipWaiting: async () => undefined,
      registration: { showNotification: async (title: string, options: (typeof shown)[number]['options']) => void shown.push({ title, options }) },
      clients: { claim: async () => undefined, matchAll: async () => [], openWindow: async (url: string) => void opened.push(url) },
    };
    // The worker is a plain script with no exports; this runs it against a stand-in for the browser
    new Function('self', 'URL', source)(self, URL);
    const fire = async (name: string, event: Record<string, unknown>): Promise<void> => {
      const waits: Promise<unknown>[] = [];
      handlers.get(name)?.({ ...event, waitUntil: (p: Promise<unknown>) => void waits.push(p) });
      await Promise.all(waits);
    };
    return { handlers, shown, opened, fire };
  }
  const data = (value: unknown) => ({ json: () => value });

  it('handles pushes and taps, and answers no page request', () => {
    expect([...boot().handlers.keys()].sort()).toEqual(['activate', 'install', 'notificationclick', 'push']);
    expect(source).not.toMatch(/addEventListener\('fetch'/);
    expect(source).not.toMatch(/caches\./);
  });

  it('shows what the server sent', async () => {
    const worker = boot();
    await worker.fire('push', { data: data({ title: 'Jan 19: 412', body: 'Your score settled. Top 8% at Rutgers.', path: '/daily', tag: 'daily-settled' }) });
    expect(worker.shown).toHaveLength(1);
    expect(worker.shown[0]).toMatchObject({ title: 'Jan 19: 412', options: { body: 'Your score settled. Top 8% at Rutgers.', tag: 'daily-settled', data: { path: '/daily' } } });
  });

  it('always shows something, even for a push it cannot read', async () => {
    const worker = boot();
    await worker.fire('push', { data: null });
    await worker.fire('push', { data: { json: () => { throw new Error('not json'); } } });
    expect(worker.shown.map((s) => s.title)).toEqual(['Afterclass', 'Afterclass']);
  });

  it('opens only a path on this site when tapped', async () => {
    for (const [path_, want] of [
      ['/daily', 'https://afterclass.example/daily'],
      ['//evil.example/x', 'https://afterclass.example/'],
      ['https://evil.example/x', 'https://afterclass.example/'],
      ['/\\evil.example', 'https://afterclass.example/'],
      [undefined, 'https://afterclass.example/'],
    ] as const) {
      const worker = boot();
      await worker.fire('notificationclick', { notification: { close: () => undefined, data: { path: path_ } } });
      expect(worker.opened, String(path_)).toEqual([want]);
    }
  });
});
