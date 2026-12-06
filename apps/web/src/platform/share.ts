// apps/web — counting a share (docs/ANALYTICS.md §13). One more on the day's count for the surface
// it came from: where, never who. A count that fails is dropped; it is never the player's problem.
import type { platform } from '@quad/core';
import { api } from './api';

export function countShare(surface: platform.ShareSurface): void {
  void api('POST', '/api/v1/shares', { surface });
}
