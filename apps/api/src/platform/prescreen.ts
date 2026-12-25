// apps/api — the UCompute second opinion on names, after the rules (docs/UCOMPUTE.md §2). With
// UCompute off, slow or unsure, this is "allow" and the rules have already decided alone.
//
// U-01 (docs/EXPERIMENTS.md, docs/UCOMPUTE.md §2a): while UCompute is on, usernames and guild names are
// split by player. Half get the pre-screen, half the human-only queue (the rules alone, then whatever
// players report), by a fixed hash nobody chooses. Each name chosen is stored as an exposure so the
// read can compare time-to-decision and wrong approvals, with whether the screen answered or fell back
// (the read is void if too many fell back: then the arms did not differ). Workshop titles are outside it: every title
// already waits for a staff review before it is live, so they are always screened.
import { platform as contracts } from '@quad/core';
import type { Platform } from './platform.js';
import type { Screen, ScreenKind } from '../services/ucompute.js';
import { policyVersion } from './policies.js';

export const PRESCREEN_EXPERIMENT = 'prescreen-1';
export type PrescreenArm = 'prescreen' | 'human';

/** A player's U-01 arm: a hash of the experiment id and their user id; `holdoutPercent` of players (50) get the human-only queue. */
export function prescreenArm(userId: string, holdoutPercent = 50): PrescreenArm {
  return contracts.fnv1a(`${PRESCREEN_EXPERIMENT}:${userId}`) % 100 < holdoutPercent ? 'human' : 'prescreen';
}

/** The screen, and the U-01 arm when the name is in the experiment. */
export type Checked = Screen & { readonly arm?: PrescreenArm };

/** What a staff report about the name would be filed against. Only these kinds are in U-01. */
const TARGET: Partial<Record<ScreenKind, 'player' | 'guild'>> = { handle: 'player', guild_name: 'guild' };

export async function prescreen(platform: Platform, kind: ScreenKind, text: string, who: { tenantId: string; userId: string }): Promise<Checked> {
  if (!platform.ucompute) return { verdict: 'allow' };
  const type = TARGET[kind];
  const arm = type ? prescreenArm(who.userId, platform.ucompute.holdoutPercent) : undefined;
  if (arm === 'human') return { verdict: 'allow', arm };
  const screen = await platform.ucompute.screen(kind, text);
  // A refusal is a moderation decision the pre-screen took alone: stored with its version (docs/SENTINEL.md §3).
  // The name was never saved, so nothing names it: the kind and category only.
  if (screen.verdict === 'refuse') await suggest(platform, who.tenantId, 'refuse', { kind, category: screen.category }, null, null);
  if (!arm) return screen;
  // A refused name is never saved, so it has no id: the exposure records the refusal alone.
  if (screen.verdict === 'refuse') await expose(platform, { ...screen, arm }, who, type as string, null);
  return { ...screen, arm };
}

async function expose(platform: Platform, screen: Checked & { arm: PrescreenArm }, who: { tenantId: string; userId: string }, type: string, id: string | null): Promise<void> {
  // The human-only arm asks nothing, so it has nothing to fall back from (null).
  const fellBack = screen.arm === 'human' ? null : screen.verdict === 'allow' && screen.fallback === true;
  await platform.repo.experiments
    .expose({ experiment: PRESCREEN_EXPERIMENT, tenantId: who.tenantId, userId: who.userId, arm: screen.arm, zeroCharges: false, target: { type, id }, fellBack, now: platform.now() })
    .catch((err: unknown) => platform.warn('pre-screen exposure not stored', err));
}

/**
 * After a name is saved: store its U-01 exposure, then, if it was flagged, file it in the existing staff
 * report queue under the player who chose it, with a note saying no player reported it. The note names
 * the category only, never the text.
 */
export async function fileFlag(
  platform: Platform,
  screen: Checked,
  target: { tenantId: string; userId: string; targetType: 'player' | 'guild' | 'item'; targetId: string },
): Promise<void> {
  if (screen.arm) await expose(platform, { ...screen, arm: screen.arm }, target, target.targetType, target.targetId);
  if (screen.verdict !== 'flag') return;
  // A name staff already cleared and then changed again is flagged anew: the report reopens.
  const reportId = await platform.repo.staff
    .flagAutomatic({
      tenantId: target.tenantId, reporterUserId: target.userId, targetType: target.targetType, targetId: target.targetId,
      reason: 'name', note: `Automatic pre-screen (UCompute) flagged this name: ${screen.category}. No player reported it.`, now: platform.now(),
    })
    .catch((err: unknown) => {
      platform.warn('pre-screen flag not filed', err);
      return null;
    });
  await suggest(platform, target.tenantId, 'flag', { category: screen.category }, { type: target.targetType, id: target.targetId }, reportId);
}

/** The pre-screen's suggestion, with its policy version and evidence (docs/SENTINEL.md §3). A failure is logged, never the player's problem. */
async function suggest(
  platform: Platform, tenantId: string, verdict: 'flag' | 'refuse', evidence: Record<string, unknown>, subject: { type: string; id: string } | null, reportId: string | null,
): Promise<void> {
  try {
    const version = await policyVersion(platform, 'prescreen');
    await platform.repo.sentinel.suggest({ tenantId, source: 'ucompute', verdict, subject, reportId, policyVersion: version, evidence, now: platform.now() });
  } catch (err) {
    platform.warn('pre-screen suggestion not stored', err);
  }
}
