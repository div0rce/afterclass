// /favicon.ico, the address every browser and link-preview reader falls back to: the 32px tab icon
// in an ICO wrapper (an ICO may hold a PNG as it is), for the host that asked.
import Icon from '../icon';

/** One PNG as a one-image ICO file: the 6-byte header, one 16-byte entry, then the PNG untouched. */
export function icoOf(png: Uint8Array, px: number): Uint8Array {
  const head = new DataView(new ArrayBuffer(22));
  head.setUint16(2, 1, true); // type: icon
  head.setUint16(4, 1, true); // one image
  head.setUint8(6, px); // width
  head.setUint8(7, px); // height
  head.setUint16(10, 1, true); // color planes
  head.setUint16(12, 32, true); // bits per pixel
  head.setUint32(14, png.byteLength, true);
  head.setUint32(18, 22, true); // where the PNG starts
  const out = new Uint8Array(22 + png.byteLength);
  out.set(new Uint8Array(head.buffer), 0);
  out.set(png, 22);
  return out;
}

export async function GET(): Promise<Response> {
  const png = new Uint8Array(await (await Icon({ id: Promise.resolve('32') })).arrayBuffer());
  return new Response(icoOf(png, 32) as BodyInit, { headers: { 'content-type': 'image/x-icon', 'cache-control': 'public, max-age=86400' } });
}
