// apps/web — the installed app and its push, the parts with no screen (docs/FRONTEND.md §9g,
// docs/NOTIFICATIONS.md §14): what this browser can do, and the calls that turn push on and off.
// Nothing here asks the player anything by itself: `turnOn` is called only from a tap.
import type { push } from '@quad/core';
import { api } from './api';

export const WORKER_PATH = '/sw.js';
/** Set once this browser has reported itself as an installed app. */
export const INSTALLED_KEY = 'app:installed';

/** A base64url key as the bytes `pushManager.subscribe` takes. */
export function keyBytes(key: string): Uint8Array<ArrayBuffer> {
  const raw = atob(key.replace(/-/g, '+').replace(/_/g, '/'));
  const bytes = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

/** An iPhone or iPad, including an iPad that says it is a Mac. */
export function isAppleTouch(userAgent: string, touchPoints: number): boolean {
  return /iPhone|iPad|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && touchPoints > 1);
}

/** Inside the iPhone app (docs/IOS.md): its web view names itself in the user agent. Only hides steps; decides nothing. */
export function isNativeShell(userAgent: string): boolean {
  return /\bAfterclassApp\//.test(userAgent);
}

/**
 * What this browser can do about push:
 *  - `ready`: it can ask and subscribe here.
 *  - `install`: an iPhone or iPad in Safari, where push works only once the site is on the Home Screen.
 *  - `blocked`: the player said no to this site before; only the browser's own settings undo that.
 *  - `none`: this browser has no push. The iPhone app's web view is one: there is no Home Screen step to offer inside it.
 */
export type PushSupport = 'ready' | 'install' | 'blocked' | 'none';

export function supportOf(env: { readonly hasWorker: boolean; readonly hasPush: boolean; readonly permission: string | null; readonly appleTouch: boolean; readonly standalone: boolean; readonly nativeShell?: boolean }): PushSupport {
  if (env.hasWorker && env.hasPush && env.permission !== null) return env.permission === 'denied' ? 'blocked' : 'ready';
  return env.appleTouch && !env.standalone && !env.nativeShell ? 'install' : 'none';
}

export function isStandalone(): boolean {
  return window.matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

export function pushSupport(): PushSupport {
  return supportOf({
    hasWorker: 'serviceWorker' in navigator,
    hasPush: 'PushManager' in window,
    permission: 'Notification' in window ? Notification.permission : null,
    appleTouch: isAppleTouch(navigator.userAgent, navigator.maxTouchPoints),
    standalone: isStandalone(),
    nativeShell: isNativeShell(navigator.userAgent),
  });
}

export type TurnedOn = { readonly ok: true; readonly state: push.PushState } | { readonly ok: false; readonly reason: 'blocked' | 'dismissed' | 'failed'; readonly message: string };

/**
 * Turn push on in this browser. Call it from a tap: the browser's own question appears now, for the
 * first and only time. The subscription is made with the server's key and handed to the server.
 */
export async function turnOn(publicKey: string): Promise<TurnedOn> {
  try {
    const permission = await Notification.requestPermission();
    if (permission === 'denied') return { ok: false, reason: 'blocked', message: BLOCKED_LINE };
    if (permission !== 'granted') return { ok: false, reason: 'dismissed', message: '' };
    const registration = await navigator.serviceWorker.register(WORKER_PATH, { scope: '/' });
    await navigator.serviceWorker.ready;
    const subscription = (await registration.pushManager.getSubscription()) ?? (await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) }));
    const sent = subscription.toJSON();
    const res = await api<push.PushState>('POST', '/api/v1/push', { endpoint: sent.endpoint, keys: sent.keys });
    if (res.ok && res.data) return { ok: true, state: res.data };
    // The server did not keep it, so this browser must not either.
    await subscription.unsubscribe().catch(() => false);
    return { ok: false, reason: 'failed', message: res.message };
  } catch {
    return { ok: false, reason: 'failed', message: "Couldn't turn that on here. Try again." };
  }
}

/**
 * Whether this browser is one of the account's devices. The server's `on` is the account's: on a
 * laptop says nothing about this phone, which is still offered its own key. And a subscription the
 * browser holds says nothing either once push was turned off elsewhere, which deletes every device
 * on the server: so the server is asked, and a subscription it no longer has is dropped here, which
 * brings the key back. When the server cannot be asked, the browser's word stands.
 */
export async function subscribedHere(): Promise<boolean> {
  try {
    if (!('serviceWorker' in navigator)) return false;
    const registration = await navigator.serviceWorker.getRegistration('/');
    const subscription = await registration?.pushManager?.getSubscription();
    if (!subscription) return false;
    const res = await api<{ here?: boolean }>('POST', '/api/v1/push/here', { endpoint: subscription.endpoint });
    if (!res.ok || res.data?.here !== false) return true;
    await subscription.unsubscribe().catch(() => false);
    return false;
  } catch {
    return false;
  }
}

/**
 * Before signing out: this browser stops being one of the account's devices, on the server and here,
 * so a phone that changes hands shows the next person nothing of the last one's. Never throws, and
 * never holds up the sign-out.
 */
export async function leaveHere(): Promise<void> {
  try {
    if (!('serviceWorker' in navigator)) return;
    const registration = await navigator.serviceWorker.getRegistration('/');
    const subscription = await registration?.pushManager?.getSubscription();
    if (!subscription) return;
    await api('POST', '/api/v1/push/leave', { endpoint: subscription.endpoint });
    await subscription.unsubscribe();
  } catch {
    // Signing out goes ahead; "sign out everywhere" and the Settings switch still remove it.
  }
}

/** Off: the server forgets every device first, then this browser drops its own subscription. */
export async function turnOff(): Promise<{ readonly ok: boolean; readonly state: push.PushState | null; readonly message: string }> {
  const res = await api<push.PushState>('DELETE', '/api/v1/push');
  if (!res.ok) return { ok: false, state: null, message: res.message };
  try {
    const registration = 'serviceWorker' in navigator ? await navigator.serviceWorker.getRegistration('/') : undefined;
    await (await registration?.pushManager?.getSubscription())?.unsubscribe();
  } catch {
    // The server has already stopped sending; a subscription left behind here receives nothing.
  }
  return { ok: true, state: res.data, message: '' };
}

export const BLOCKED_LINE = 'Notifications are blocked for Afterclass in this browser. Allow them in its site settings.';
