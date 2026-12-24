// apps/web — handing over a Semester Wrapped card (docs/WRAPPED.md). The card is a picture, so it is
// the picture that is shared: the phone's share sheet takes the file where it can, and anywhere else
// the file is saved for the player to post themselves. Only a share that happened is counted.
import { countShare } from './share';

export type Handed = 'shared' | 'saved' | 'cancelled' | 'failed';

/** Where a card's picture is served, for its own player. `mount` sets one sitting's pictures apart from the last's, so a change of account never shows the pictures already on the page. */
export const cardSrc = (kind: string, mount?: string): string => `/wrapped/card/${kind}${mount ? `?m=${mount}` : ''}`;

/** Saves a file the browser's own way. Split out so a test can stand in for the page. */
export function saveFile(file: File): void {
  const url = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href = url;
  link.download = file.name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** A card's picture as the file that is handed over, or null when it could not be had. */
export async function cardFile(src: string, name: string): Promise<File | null> {
  try {
    const res = await fetch(src, { credentials: 'include' });
    if (!res.ok) return null;
    return new File([await res.blob()], name, { type: 'image/png' });
  } catch {
    return null;
  }
}

/**
 * Hands a card over. `ready` is the file fetched before the tap: a browser lets a page open the share
 * sheet only for a moment after a tap, and a picture fetched after it can outlast that moment.
 */
export async function shareCard(input: { readonly src: string; readonly name: string; readonly text: string; readonly ready?: Promise<File | null> | undefined }, save: (file: File) => void = saveFile): Promise<Handed> {
  const file = await (input.ready ?? cardFile(input.src, input.name));
  if (!file) return 'failed';
  if (typeof navigator.share === 'function' && typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file], text: input.text });
      countShare('wrapped');
      return 'shared';
    } catch (err) {
      // The player closed the sheet: not an error, and not a share.
      if (err instanceof Error && err.name === 'AbortError') return 'cancelled';
    }
  }
  try {
    save(file);
    return 'saved';
  } catch {
    return 'failed';
  }
}
