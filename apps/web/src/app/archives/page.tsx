'use client';

// apps/web — archives index. Lists past-term canvases; each links to its final-state view.
import { useEffect, useState } from 'react';
import Link from 'next/link';
import type { dto } from '@quad/core';
import { ArchiveThumb } from '@/archives/archive-thumb';
import { fetchArchives } from '@/archives/archives-client';
import { AppBar } from '@/components/ui/app-bar';
import { mainNav } from '@/components/main-nav';
import { GameMe } from '@/components/game-bar';
import { useTenant } from '@/components/tenant-provider';
import { Sprite } from '@/platform/pixels';

// Statuses that read as a finished/sealed term get the green completion badge. The archives list
// endpoint only ever returns canvases whose status is 'archived', but render the real value rather
// than hardcoding a label, so any future terminal status stays honest.
const DONE_STATUSES = new Set(['archived', 'complete', 'completed', 'frozen', 'sealed', 'closed']);
const isComplete = (status: string): boolean => DONE_STATUSES.has(status.toLowerCase());
const titleCase = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

export default function ArchivesPage(): React.ReactElement {
  const tenant = useTenant();
  const [data, setData] = useState<dto.ArchiveListResponse | null | undefined>(undefined);

  useEffect(() => {
    let active = true;
    void fetchArchives().then((d) => {
      if (active) setData(d);
    });
    return () => {
      active = false;
    };
  }, []);

  return (
    <main className="quad-page">
      <p className="quad-board-label">Archives / Past terms</p>
      <div className="quad-panel">
        <AppBar
          tenantLabel={tenant?.title ?? null}
          nav={mainNav('archive')}
          right={<GameMe />}
        />
        <div style={{ padding: 'clamp(16px, 4vw, 28px)' }}>
          <header style={{ marginBottom: 24 }}>
            <h1 className="quad-pixel" style={{ fontSize: 16, color: 'var(--text)', margin: 0 }}>
              Years of history
            </h1>
          </header>

          {data === undefined && <p style={{ fontSize: 16, color: 'var(--muted)' }}>Loading…</p>}
          {data === null && <p style={{ fontSize: 16, color: 'var(--live-red)' }}>Could not load archives.</p>}
          {data && data.data.length === 0 && (
            <div className="quad-empty">
              <span className="quad-empty__board" aria-hidden>
                <Sprite name="clock" size={48} />
              </span>
              <p>No past terms yet.</p>
              <Link className="quad-btn quad-btn--primary" href="/canvas">
                Open the canvas
              </Link>
            </div>
          )}

          {data && data.data.length > 0 && (
              <ul
                aria-label="Past terms"
                style={{
                  listStyle: 'none',
                  margin: 0,
                  padding: 0,
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))',
                  gap: 16,
                }}
              >
                {data.data.map((a) => (
                  <li
                    key={a.id}
                    className="quad-card quad-card--card"
                    style={{ overflow: 'hidden', display: 'flex', flexDirection: 'column' }}
                  >
                    <ArchiveThumb term={a.term} palette={tenant?.palette ?? null} width={a.width} height={a.height} />
                    <div style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 16, flex: 1 }}>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                        <span className="quad-pixel" style={{ fontSize: 12, color: 'var(--text)' }}>
                          {a.term}
                        </span>
                        <span
                          className="quad-badge"
                          style={isComplete(a.status) ? { background: 'var(--live-green)', color: 'var(--lit-ink)' } : undefined}
                        >
                          {titleCase(a.status)}
                        </span>
                      </div>
                      <div style={{ display: 'flex', gap: 8, marginTop: 'auto' }}>
                        <a
                          className="quad-btn quad-btn--primary"
                          href={`/archives/${encodeURIComponent(a.term)}/replay`}
                          aria-label={`Watch the ${a.term} replay`}
                          style={{ flex: 1 }}
                        >
                          Watch replay
                        </a>
                        <a
                          className="quad-btn"
                          href={`/archives/${encodeURIComponent(a.term)}`}
                          aria-label={`${a.term} final image`}
                        >
                          Image
                        </a>
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
          )}
        </div>
      </div>
    </main>
  );
}
