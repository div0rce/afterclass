// apps/web — who still has first run ahead of them, and where a page sends them for it. Used by the
// platform's pages (player.tsx) and by a game's own pages (auth/auth-client.ts). It only moves the
// player: what an unfinished account may do is decided by the API (docs/API.md "A name first").
import { platform } from '@quad/core';

/**
 * What stays open before first run is finished: first run itself, signing in, the settings (signing
 * out everywhere and deleting the account live there) and the pages anyone may read.
 */
const OPEN = ['/start', '/signin', '/settings', '/privacy', '/terms', '/unsubscribe', '/partners', '/schools', '/policy'] as const;

/** Whether an account has first run ahead of it: not finished, or still under the name it was created with. */
export function unfinished(account: { readonly onboarded: boolean; readonly handle: string }): boolean {
  return !account.onboarded || platform.isPlaceholderHandle(account.handle);
}

/** Whether a path is one an unfinished account may stay on. */
export function openBeforeSetup(pathname: string): boolean {
  return OPEN.some((open) => pathname === open || pathname.startsWith(`${open}/`));
}

/**
 * First run, coming back to this page when it ends. `here` is a path on this site with its query; the
 * API checks it again before anyone is sent there.
 */
export function setupAddress(here: string): string {
  return here === '/' || !here.startsWith('/') ? '/start' : `/start?next=${encodeURIComponent(here)}`;
}
