// apps/web — the mark a share card draws for a player: a mirrored 5x5 pattern made from the username
// alone. A card is drawn without asking the API who the player is, so it cannot show their character
// (docs/CHARACTER.md §5), and it must not show a face that is not theirs.
import type { art } from '@quad/core';

const COLORS = ['#cc0033', '#2743ff', '#ff4d8f', '#b6f03c', '#0fa697', '#ffcc00', '#51e9f4', '#c77dff', '#ff7a1a'];

export function identicon(handle: string): art.PixelArt {
  let hash = 2166136261;
  for (const ch of handle.toLowerCase()) hash = Math.imul(hash ^ ch.charCodeAt(0), 16777619) >>> 0;
  const color = COLORS[hash % COLORS.length] ?? '#f7f4ea';
  const rows: string[] = [];
  for (let y = 0; y < 5; y++) {
    const half = [0, 1, 2].map((x) => ((hash >>> (8 + y * 3 + x)) & 1 ? '0' : '.'));
    rows.push([half[0], half[1], half[2], half[1], half[0]].join(''));
  }
  if (!rows.some((r) => r.includes('0'))) rows[2] = '.000.';
  return { type: 'pixels', palette: [color], rows };
}
