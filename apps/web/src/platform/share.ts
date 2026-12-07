// apps/web — handing over an invite link, and counting it (docs/ANALYTICS.md §13). A share adds one
// to the day's count for the surface it came from: where, never who. Only a share that happened
// counts: a closed share sheet or a copy that failed adds nothing. A count that fails is dropped; it is
// never the player's problem.
import type { platform } from '@quad/core';
import { api } from './api';

export function countShare(surface: platform.ShareSurface): void {
  void api('POST', '/api/v1/shares', { surface });
}

/** Put the link on the clipboard; counted only when that worked. */
export async function copyLink(surface: platform.ShareSurface, url: string): Promise<'copied' | 'failed'> {
  try {
    await navigator.clipboard.writeText(url);
  } catch {
    return 'failed';
  }
  countShare(surface);
  return 'copied';
}

/**
 * The share sheet where the browser has one, else (or when the sheet cannot open) the clipboard. The
 * clipboard gets the link alone, or with `copyText` the text and then the link (a result to show off,
 * where the text is the point).
 */
export async function shareLink(surface: platform.ShareSurface, text: string, url: string, copyText = false): Promise<'shared' | 'cancelled' | 'copied' | 'failed'> {
  if (typeof navigator.share === 'function') {
    try {
      await navigator.share({ text, url });
      countShare(surface);
      return 'shared';
    } catch (err) {
      // The player closed the sheet: not an error, and not a share.
      if (err instanceof Error && err.name === 'AbortError') return 'cancelled';
    }
  }
  return copyLink(surface, copyText ? `${text}\n${url}` : url);
}
