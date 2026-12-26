// apps/web — fitting a photo behind the oval (docs/CHARACTER.md §4a). Pure: where the photo sits in the
// frame (PHOTO in selfie-read.ts) as the player drags and zooms it. The photo always covers the frame.
import { PHOTO } from './selfie-read';

export interface Size {
  readonly width: number;
  readonly height: number;
}
/** The photo's top left corner in the frame, and how many frame points one of its own takes. */
export interface View {
  readonly x: number;
  readonly y: number;
  readonly scale: number;
}

/** How far in a photo can be brought: a face across a room still fills the oval. */
export const CLOSEST = 6;

export const widest = (photo: Size): number => Math.max(PHOTO.width / photo.width, PHOTO.height / photo.height);
const held = (at: number, photo: number, frame: number): number => Math.min(0, Math.max(frame - photo, at));

function within(view: View, photo: Size): View {
  const scale = Math.min(widest(photo) * CLOSEST, Math.max(widest(photo), view.scale));
  return { scale, x: held(view.x, photo.width * scale, PHOTO.width), y: held(view.y, photo.height * scale, PHOTO.height) };
}

/** Opened: all the way out, in the middle. A phone held at arm's length puts a face about where the oval is. */
export function opened(photo: Size): View {
  const scale = widest(photo);
  return within({ scale, x: (PHOTO.width - photo.width * scale) / 2, y: (PHOTO.height - photo.height * scale) / 2 }, photo);
}

export const moved = (view: View, photo: Size, dx: number, dy: number): View => within({ ...view, x: view.x + dx, y: view.y + dy }, photo);

/** Bigger or smaller around a point of the frame, which stays where it is: the middle of the oval, or between two fingers. */
export function zoomed(view: View, photo: Size, scale: number, at: { readonly x: number; readonly y: number } = PHOTO): View {
  const to = Math.min(widest(photo) * CLOSEST, Math.max(widest(photo), scale));
  const by = to / view.scale;
  return within({ scale: to, x: at.x - (at.x - view.x) * by, y: at.y - (at.y - view.y) * by }, photo);
}
