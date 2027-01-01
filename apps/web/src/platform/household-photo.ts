// apps/web — a photo of a chore, made small enough to send (docs/HOUSEHOLD.md §4). Drawn onto a canvas
// and written out again, so what the phone added to it stays on the phone; the server takes it off too.
import { household as rules } from '@quad/core';

/** The size a picture of `w` by `h` is sent at: its own, or as large as the server keeps. */
export function sized(w: number, h: number, most: number = rules.PHOTO_MAX_SIDE): { readonly w: number; readonly h: number } {
  const by = Math.min(1, most / Math.max(w, h));
  return { w: Math.max(1, Math.round(w * by)), h: Math.max(1, Math.round(h * by)) };
}

/** What is tried in turn until the file is small enough: the long side, and how hard it is pressed. */
const TRIES = [[1600, 0.8], [1280, 0.7], [960, 0.6], [640, 0.5]] as const;

const toBlob = (canvas: HTMLCanvasElement, quality: number): Promise<Blob | null> => new Promise((done) => canvas.toBlob(done, 'image/jpeg', quality));

/** The photo as the server takes it: a JPEG in base64. Null when the browser cannot read the file. */
export async function shrink(file: Blob): Promise<string | null> {
  try {
    const picture = await createImageBitmap(file, { imageOrientation: 'from-image' });
    const canvas = document.createElement('canvas');
    for (const [most, quality] of TRIES) {
      const { w, h } = sized(picture.width, picture.height, most);
      canvas.width = w;
      canvas.height = h;
      const pen = canvas.getContext('2d');
      if (!pen) return null;
      pen.fillStyle = '#fff';
      pen.fillRect(0, 0, w, h);
      pen.drawImage(picture, 0, 0, w, h);
      const blob = await toBlob(canvas, quality);
      if (!blob || blob.size > rules.PHOTO_MAX_BYTES) continue;
      const bytes = new Uint8Array(await blob.arrayBuffer());
      let text = '';
      for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192));
      return btoa(text);
    }
    return null;
  } catch {
    return null;
  }
}
