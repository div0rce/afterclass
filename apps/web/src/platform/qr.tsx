// apps/web — a QR code as one SVG path. Drawn here rather than by a service, so a sticker's address
// never leaves the page that prints it.
import type { ReactElement } from 'react';
import { create } from 'qrcode';

/** Light modules kept clear around the code, as the standard asks. */
export const QUIET = 4;

/** The dark modules of `text` as an SVG path on a grid `size` modules wide (quiet zone included). Level M: a scuffed sticker still reads. */
export function qrPath(text: string): { readonly size: number; readonly d: string } {
  const { modules } = create(text, { errorCorrectionLevel: 'M' });
  let d = '';
  for (let y = 0; y < modules.size; y++) {
    for (let x = 0; x < modules.size; x++) {
      if (!modules.data[y * modules.size + x]) continue;
      // Join a run of dark modules into one rectangle, so the path stays short.
      let run = 1;
      while (x + run < modules.size && modules.data[y * modules.size + x + run]) run++;
      d += `M${x + QUIET} ${y + QUIET}h${run}v1h-${run}z`;
      x += run - 1;
    }
  }
  return { size: modules.size + QUIET * 2, d };
}

/** Always black on white, whatever the page around it: that is what a phone camera reads best. */
export function Qr({ text, label }: { readonly text: string; readonly label: string }): ReactElement {
  const { size, d } = qrPath(text);
  return (
    <svg className="ac-qr" viewBox={`0 0 ${size} ${size}`} role="img" aria-label={label} shapeRendering="crispEdges">
      <rect width={size} height={size} fill="#fff" />
      <path d={d} fill="#000" />
    </svg>
  );
}
