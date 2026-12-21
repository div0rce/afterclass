// apps/api — how a game tells the feed that something happened (docs/FEED.md). One call, after the
// game has committed the thing itself.
import type { feed as rules } from '@quad/core';
import type { Platform } from './platform.js';

/**
 * Record something the campus may read about. Best-effort, like every follow-up to a play: a failure
 * is logged and never undoes what happened. Safe to repeat.
 */
export async function noteFeed(platform: Platform, event: { tenantId: string; kind: rules.FeedKind; actorUserId: string; subjectUserId?: string | null; ref: string; round?: number | null; at: Date }): Promise<void> {
  try {
    if (await platform.repo.accounts.isSynthetic(event.actorUserId)) return;
    await platform.repo.feed.add(event);
  } catch (err) {
    platform.warn('a feed event was not recorded', err);
  }
}
