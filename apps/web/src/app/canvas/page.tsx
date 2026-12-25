import './../../canvas/game.css';

import type { Viewport } from 'next';
import { CanvasView } from '@/canvas/canvas-view';
import { resolveCurrentTenant } from '@/lib/tenant';
import { APP_COLOR } from '@/platform/app-color';

// The game owns the whole screen, notch and home-indicator strips included (game.css pads its own
// controls by the safe-area insets), and the browser's bar takes the color of the table.
export const viewport: Viewport = { viewportFit: 'cover', themeColor: APP_COLOR };

// The live canvas route: paints the current canvas from the REST snapshot, applies WebSocket deltas
// in real time, and lets a signed-in member place a pixel (hold a color → pick a cell → Place).
export default async function CanvasPage(): Promise<React.ReactElement> {
  const tenant = await resolveCurrentTenant();
  return (
    <main>
      <CanvasView tenantLabel={tenant?.title ?? null} />
    </main>
  );
}
