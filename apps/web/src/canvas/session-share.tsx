'use client';

// apps/web — the game screen once a player's battery is spent: the natural end of a play session.
// One button hands over their invite link (the share sheet, or the clipboard where there is none),
// and Afterclass's own accounts sit under it. Nothing is locked behind sharing; the charges come back
// on their own timer either way (docs/INVITES.md).
import { useState, type ReactElement } from 'react';
import type { platform } from '@quad/core';
import { useApi } from '@/platform/api';
import { shareLink } from '@/platform/share';
import { Socials } from '@/platform/socials';

export function SessionShare(): ReactElement | null {
  const invites = useApi<platform.InvitesResponse>('/api/v1/invites');
  const [copied, setCopied] = useState<boolean | null>(null);
  const data = invites.data;
  if (!data) return null;
  const link = data.links.game ?? data.links.platform;
  const text = data.links.game && data.game ? `Play ${data.game.name} with me on Afterclass:` : 'Come play on Afterclass with me:';

  async function share(): Promise<void> {
    const r = await shareLink('session', text, link);
    if (r === 'copied' || r === 'failed') setCopied(r === 'copied');
  }

  return (
    <section className="quad-session-share" aria-label="Share your link">
      <p>Battery spent. Your charges come back on their own. Bring a friend while you wait.</p>
      <button type="button" className="quad-session-share__btn" onClick={() => void share()}>
        {copied ? 'Link copied' : 'Share your link'}
      </button>
      {copied === false ? <p className="quad-session-share__link">{link}</p> : null}
      <span className="quad-sr-only" role="status">
        {copied ? 'Link copied.' : ''}
      </span>
      <Socials />
    </section>
  );
}
