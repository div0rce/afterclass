'use client';

// apps/web — the homepage "what next" card (ADR-0021). The server decides (POST /api/v1/next) and the
// page shows its one card: play Quad, what changed on your territory, or a labelled sponsor line.
// NO_ACTION shows nothing at all: no card, no placeholder, no prompt. Following the card tells the
// server once (POST /api/v1/next/:id/acted), so the decision gets its outcome.
import './next-card.css';
import { useEffect, useState, type ReactElement, type SyntheticEvent } from 'react';
import type { platform } from '@quad/core';
import { api } from './api';
import { usePlayer } from './player';
import { SlotLineView } from './sponsor-line';

/** Tell the server the player followed the card. Survives the page navigating away; a failure is nobody's problem. */
function reportActed(decisionId: string): void {
  void fetch(`/api/v1/next/${encodeURIComponent(decisionId)}/acted`, {
    method: 'POST', credentials: 'include', keepalive: true, headers: { 'content-type': 'application/json' }, body: '{}',
  }).catch(() => undefined);
}

const cells = (n: number): string => (n === 1 ? '1 of your cells' : `${n.toLocaleString('en-US')} of your cells`);

/** The card for a decision the server already made. Null (NO_ACTION, or no Quad link to send to) renders nothing. */
export function NextCardView({ card, quadUrl, onAct }: { readonly card: platform.NextCard | null; readonly quadUrl: string | null; readonly onAct?: () => void }): ReactElement | null {
  if (!card) return null;
  // Any link inside the card counts as following it, the sponsor's included.
  const acted = (e: SyntheticEvent): void => {
    if (onAct && (e.target as Element).closest?.('a')) onAct();
  };
  if (card.kind === 'sponsor_offer') {
    return (
      <div className="ac-whatnext ac-whatnext--slot" onClickCapture={acted}>
        <SlotLineView line={{ kind: 'sponsor', id: card.id, sponsor: card.sponsor, text: card.text, href: card.href }} />
      </div>
    );
  }
  if (!quadUrl) return null;
  const territory = card.kind === 'territory';
  return (
    <aside className="ac-whatnext" aria-label="What next" onClickCapture={acted}>
      <p className="ac-whatnext-text">
        {territory ? (
          <>
            <strong>{cells(card.cells)}</strong> on Quad {card.cells === 1 ? 'was' : 'were'} painted over since you last looked.
          </>
        ) : (
          <>You haven&apos;t placed a pixel on Quad today.</>
        )}
      </p>
      <a className="ac-whatnext-go" href={quadUrl}>
        {territory ? 'See the canvas' : 'Play Quad'}
      </a>
    </aside>
  );
}

/** Asks the server for this visit's card once a player is signed in; shows nothing while it loads, when signed out, or for NO_ACTION. */
export function NextCard({ quadUrl }: { readonly quadUrl: string | null }): ReactElement | null {
  const [got, setGot] = useState<platform.NextResponse | null>(null);
  const signedIn = Boolean(usePlayer().player);
  useEffect(() => {
    if (!signedIn) return;
    let active = true;
    void api<platform.NextResponse>('POST', '/api/v1/next', {}).then((res) => {
      if (active && res.ok) setGot(res.data);
    });
    return () => {
      active = false;
    };
  }, [signedIn]);
  if (!got) return null;
  return <NextCardView card={got.card} quadUrl={quadUrl} onAct={() => reportActed(got.decisionId)} />;
}
