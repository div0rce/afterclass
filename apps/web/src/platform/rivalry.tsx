'use client';

// apps/web — campus rivalry and the email unsubscribe page (docs/NOTIFICATIONS.md §12).
// The standing is the server's count of this week's points per campus. With fewer than two campuses
// playing the server sends none and nothing is drawn: no rival is ever made up.
import { useEffect, useState, type CSSProperties, type ReactElement } from 'react';
import Link from 'next/link';
import type { platform } from '@quad/core';
import { apiPath } from '@/lib/api-base';
import { api } from './api';
import { viewerTimeZone } from './live';
import { useMailedToken } from './schools';
import { SurfaceView } from './surface-view';
import { Notice, Room } from './ui';
import './rivalry.css';

const num = (n: number): string => n.toLocaleString('en-US');

/** "Mon 7 PM EST": when the standing resets, in the viewer's time. */
export function resetsAt(iso: string, timeZone: string): string {
  return new Intl.DateTimeFormat('en-US', { timeZone, weekday: 'short', hour: 'numeric', timeZoneName: 'short' }).format(new Date(iso)).replace(/\s/g, ' ').replace(',', '');
}

/** Each campus's bar, as a share of the leader's points. */
export function shares(campuses: readonly platform.CampusStanding[]): number[] {
  const top = Math.max(1, ...campuses.map((c) => c.points));
  return campuses.map((c) => Math.max(0.04, c.points / top));
}

export function RivalryTable({ data }: { readonly data: platform.RivalryResponse }): ReactElement | null {
  if (data.campuses.length < 2) return null;
  const bars = shares(data.campuses);
  return (
    <section className="ac-rivalry" aria-labelledby="ac-rivalry-title">
      <header className="ac-rivalry-head">
        <h2 id="ac-rivalry-title">Campus rivalry</h2>
        <p>
          This week&apos;s points, every game. Resets {resetsAt(data.weekEnd, viewerTimeZone())}.
        </p>
      </header>
      <ol className="ac-rivalry-rows">
        {data.campuses.map((c, i) => (
          <li key={c.slug} style={{ '--share': bars[i] } as CSSProperties} data-lead={c.rank === 1 ? '' : undefined}>
            <span className="ac-rivalry-rank">#{c.rank}</span>
            <span className="ac-rivalry-name">{c.name}</span>
            <span className="ac-rivalry-points">{num(c.points)} pts</span>
            <span className="ac-rivalry-players">
              {num(c.players)} {c.players === 1 ? 'player' : 'players'}
            </span>
            <span className="ac-rivalry-bar" aria-hidden="true" />
          </li>
        ))}
      </ol>
    </section>
  );
}

/** The homepage card: loaded in the browser, nothing until two campuses have played this week. */
export function Rivalry(): ReactElement | null {
  const [data, setData] = useState<platform.RivalryResponse | null>(null);
  useEffect(() => {
    let active = true;
    fetch(apiPath('/api/v1/rivalry'), { credentials: 'omit' })
      .then((res) => (res.ok ? (res.json() as Promise<platform.RivalryResponse>) : null))
      .catch(() => null)
      .then((body) => {
        if (active) setData(body);
      });
    return () => {
      active = false;
    };
  }, []);
  return data ? (
    <>
      <SurfaceView id="card.rivalry" />
      <RivalryTable data={data} />
    </>
  ) : null;
}

const WHAT: Readonly<Record<platform.MailKind, string>> = {
  rival: 'rival emails (who passed you, what was painted over)',
  weekly: 'the weekly campus standing email',
  release: 'new-game emails or notifications',
  offer: 'emails or notifications about a membership or a checkout',
};

/**
 * /unsubscribe. One press, no sign-in. It takes a press rather than happening on load: mail filters
 * open the links they scan. Mail apps that show their own unsubscribe button skip this page entirely.
 */
export function UnsubscribeEmail(): ReactElement {
  const token = useMailedToken();
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ ok: boolean; kind?: platform.MailKind; message?: string } | null>(null);

  async function stop(): Promise<void> {
    setBusy(true);
    const res = await api<{ kind: platform.MailKind }>('POST', '/api/v1/email/unsubscribe', { token: token.current ?? '' });
    setBusy(false);
    setDone(res.ok && res.data ? { ok: true, kind: res.data.kind } : { ok: false, message: res.message });
  }

  return (
    <Room room="settings" title={done?.ok ? 'Unsubscribed' : 'Unsubscribe'} icon={done?.ok ? 'check' : 'mail'}>
      <div className="ac-card">
        {done?.ok && done.kind ? (
          <p role="status">Done. You will not get {WHAT[done.kind]} any more. Sign-in links still arrive when you ask for one.</p>
        ) : (
          <>
            <p>One press stops this kind of email. It takes effect right away.</p>
            <div className="ac-actions">
              <button type="button" className="ac-btn" disabled={busy} onClick={() => void stop()}>
                {busy ? 'Unsubscribing…' : 'Unsubscribe'}
              </button>
            </div>
            {done?.ok === false ? <Notice tone="bad">{done.message ?? 'That did not go through. Try again.'}</Notice> : null}
          </>
        )}
        <div className="ac-actions">
          <Link className="ac-link" href="/settings">
            All email settings
          </Link>
        </div>
      </div>
    </Room>
  );
}
