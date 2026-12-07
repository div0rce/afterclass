// apps/api — the UCompute second opinion on names, after the rules (docs/UCOMPUTE.md §2). With
// UCompute off, slow or unsure, this is "allow" and the rules have already decided alone.
import type { Platform } from './platform.js';
import type { Screen, ScreenKind } from '../services/ucompute.js';

export async function prescreen(platform: Platform, kind: ScreenKind, text: string): Promise<Screen> {
  return platform.ucompute ? platform.ucompute.screen(kind, text) : { verdict: 'allow' };
}

/**
 * A flagged name goes to the existing staff report queue, filed under the player who chose it with
 * a note saying no player reported it. The note names the category only, never the text.
 */
export async function fileFlag(
  platform: Platform,
  screen: Screen,
  target: { tenantId: string; userId: string; targetType: 'player' | 'guild' | 'item'; targetId: string },
): Promise<void> {
  if (screen.verdict !== 'flag') return;
  // A name staff already cleared and then changed again is flagged anew: the report reopens.
  await platform.repo.staff
    .flagAutomatic({
      tenantId: target.tenantId, reporterUserId: target.userId, targetType: target.targetType, targetId: target.targetId,
      reason: 'other', note: `Automatic pre-screen (UCompute) flagged this name: ${screen.category}. No player reported it.`, now: platform.now(),
    })
    .catch((err: unknown) => platform.warn('pre-screen flag not filed', err));
}
