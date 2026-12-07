'use client';

// apps/web — a slot's line (docs/SPONSORS.md): "Presented by <sponsor>" while a sponsor's placement is
// live, otherwise a house line from Afterclass. Always labelled for what it is (ADR-0015 rule 6), set
// apart from the game around it, and loaded in the browser so the one request is the one view counted.
import './sponsor.css';
import { useEffect, useState, type ReactElement } from 'react';
import type { platform } from '@quad/core';
import { api } from './api';

/** The line itself, for a line the server already chose. */
export function SlotLineView({ line }: { readonly line: platform.SlotLine }): ReactElement {
  if (line.kind === 'sponsor') {
    return (
      <aside className="ac-slot" aria-label={`Sponsored: presented by ${line.sponsor}`} data-kind="sponsor">
        <span className="ac-slot-tag">Sponsored</span>
        {/* A file on Afterclass itself (docs/SPONSORS.md §3): no third party sees who looked. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {line.image ? <img className="ac-slot-img" src={line.image} alt="" width={28} height={28} /> : null}
        <span className="ac-slot-text">
          Presented by <strong>{line.sponsor}</strong>
          <span className="ac-slot-sub">{line.text}</span>
        </span>
        {/* Through our counter, then on to the sponsor's site. */}
        <a className="ac-slot-go" href={line.href} rel="sponsored noopener noreferrer" target="_blank">
          Visit<span className="ac-sr"> {line.sponsor} (opens their site)</span>
        </a>
      </aside>
    );
  }
  return (
    <aside className="ac-slot" aria-label="From Afterclass" data-kind="house">
      <span className="ac-slot-tag">From Afterclass</span>
      <span className="ac-slot-text">
        <span className="ac-slot-sub">{line.text}</span>
      </span>
      <a className="ac-slot-go" href={line.href}>
        {line.cta}
      </a>
    </aside>
  );
}

/** Asks for the slot's line once and shows it; nothing while it loads or if it cannot be had. */
export function SlotLine({ slot, event }: { readonly slot: platform.SponsorSlot; readonly event?: string }): ReactElement | null {
  const [line, setLine] = useState<platform.SlotLine | null>(null);
  useEffect(() => {
    let active = true;
    void api<platform.SlotResponse>('POST', `/api/v1/slots/${slot}`, event ? { event } : {}).then((res) => {
      if (active) setLine(res.data?.line ?? null);
    });
    return () => {
      active = false;
    };
  }, [slot, event]);
  return line ? <SlotLineView line={line} /> : null;
}
