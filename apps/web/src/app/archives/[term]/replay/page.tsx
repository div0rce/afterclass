'use client';

// apps/web — replay player for a past term. Scrub or play through the term's evolution by driving the
// point-in-time endpoint (/at/{seq}) and painting each reconstructed frame. Responses are cacheable
// (immutable archive), so scrubbing is cheap; a stale-render guard drops out-of-order frames.
import { useCallback, useEffect, useRef, useState } from 'react';
import { useParams } from 'next/navigation';
import { fetchArchiveAt, fetchReplayMeta } from '@/archives/archives-client';
import { paintSnapshot } from '@/archives/paint-snapshot';
import { replayStep, nextReplaySeq, frameInterval, isReplayFrameCurrent } from '@/archives/replay';
import { termFromParam } from '@/archives/term-param';
import { GameMe } from '@/components/game-bar';
import { AppBar } from '@/components/ui/app-bar';
import { mainNav } from '@/components/main-nav';
import { useTenant } from '@/components/tenant-provider';

const CELL_PX = 8;
const FRAME_MS = 200;
// The real playback-speed set (matches the seek/play timing the player already supports).
const SPEEDS = [0.5, 1, 2, 4] as const;

export default function ReplayPage(): React.ReactElement {
  const params = useParams();
  const term = termFromParam(params['term']);
  const tenant = useTenant();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [maxSeq, setMaxSeq] = useState<number | null>(null);
  const [seq, setSeq] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [missing, setMissing] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [renderedSeq, setRenderedSeq] = useState<number | null>(null);
  const [failedSeq, setFailedSeq] = useState<number | null>(null);
  const [scrubFocus, setScrubFocus] = useState(false); // keyboard focus cue for the visual thumb

  // Load the term's seq range; start at the final state.
  useEffect(() => {
    if (!term) return;
    let active = true;
    void fetchReplayMeta(term).then((m) => {
      if (!active) return;
      if (m.status === 'missing') {
        setLoadError(false);
        setMissing(true); // a real 404 — terminal
        return;
      }
      if (m.status === 'error') {
        setMissing(false);
        setLoadError(true); // transient — retryable, not "not found"
        return;
      }
      setMissing(false);
      setLoadError(false);
      setMaxSeq(m.data.toSeq);
      setSeq(m.data.toSeq);
    });
    return () => {
      active = false;
    };
  }, [term]);

  // Render the reconstructed canvas at the current seq.
  useEffect(() => {
    if (!term || maxSeq === null) return;
    let active = true;
    void fetchArchiveAt(term, seq).then((snap) => {
      if (!active) return;
      if (!snap || !tenant) {
        setFailedSeq(seq);
        setPlaying(false);
        return;
      }
      const canvas = canvasRef.current;
      if (canvas) {
        paintSnapshot(canvas, snap, tenant.palette, CELL_PX);
        setRenderedSeq(seq);
      }
    });
    return () => {
      active = false;
    };
  }, [term, seq, maxSeq, tenant]);

  // Play: advance on a timer; stop at the end.
  useEffect(() => {
    if (!playing || maxSeq === null) return;
    const step = replayStep(maxSeq);
    const id = setInterval(() => {
      setSeq((s) => {
        const next = nextReplaySeq(s, maxSeq, step);
        if (next >= maxSeq) setPlaying(false);
        return next;
      });
    }, frameInterval(FRAME_MS, speed));
    return () => clearInterval(id);
  }, [playing, maxSeq, speed]);

  const togglePlay = useCallback(() => {
    setPlaying((p) => {
      if (!p && maxSeq !== null && seq >= maxSeq) {
        setSeq(0); // replay from the start when at the end
        return true;
      }
      return !p;
    });
  }, [maxSeq, seq]);

  // The transport is live only once the seq range is known; until then it loads disabled.
  const ready = maxSeq !== null;
  const frameIsCurrent = isReplayFrameCurrent(seq, renderedSeq);
  const frameError = failedSeq === seq;
  // Progress as a fraction of the term (the app knows seq/maxSeq only — never calendar dates).
  const replayPct = ready && maxSeq > 0 ? seq / maxSeq : 0;
  const pctLabel = Math.round(replayPct * 100);
  const fillWidth = `${replayPct * 100}%`;

  return (
    <main className="quad-page">
      <p className="quad-board-label">Replay / Scrub the semester</p>
      <div className="quad-panel">
        <AppBar
          tenantLabel={tenant?.title ?? null}
          nav={mainNav('archive')}
          right={<GameMe />}
        />

        {/* The frame and its transport share one column, never wider than the screen is tall can show. */}
        <div style={{ padding: 'clamp(16px, 4vw, 28px)', maxWidth: 'max(280px, min(100%, 100dvh - 260px))', margin: '0 auto', boxSizing: 'content-box' }}>
          <a
            href={`/archives/${encodeURIComponent(term)}`}
            className="quad-eyebrow"
            style={{ display: 'inline-block', marginBottom: 16, textDecoration: 'none' }}
          >
            ← {term}
          </a>

          <div style={{ marginBottom: 16 }}>
            <h1 className="quad-pixel" style={{ fontSize: 16, lineHeight: 1.3, color: 'var(--text)', margin: 0 }}>
              Watch it unfold
            </h1>
          </div>

          {missing ? (
            <div className="quad-card quad-card--card" style={{ padding: 20, fontSize: 16, color: 'var(--text-soft)' }}>
              No archive for that term.
            </div>
          ) : loadError ? (
            <div className="quad-card quad-card--card" style={{ padding: 20, fontSize: 16, color: 'var(--live-red)' }}>
              Couldn’t load the replay — reload to try again.
            </div>
          ) : (
            <>
              {/* Reconstructed frame. */}
              <div
                style={{
                  position: 'relative',
                  background: 'var(--canvas-well)',
                  margin: '4px 12px 12px 4px',
                  boxShadow: '0 0 0 4px var(--pit), 8px 8px 0 4px var(--pit)',
                }}
              >
                <canvas
                  ref={canvasRef}
                  className="quad-canvas"
                  aria-label={
                    frameIsCurrent
                      ? `Replay of ${term} at sequence ${seq} of ${maxSeq}`
                      : ready
                        ? `Loading replay sequence ${seq} of ${maxSeq}`
                        : `Replay of ${term}, loading`
                  }
                  aria-busy={ready ? !frameIsCurrent : true}
                  style={{ display: 'block', width: '100%', height: 'auto', visibility: ready && !frameIsCurrent ? 'hidden' : 'visible' }}
                />
                {ready && !frameIsCurrent && (
                  <p
                    role={frameError ? 'alert' : 'status'}
                    style={{
                      position: 'absolute',
                      inset: 0,
                      display: 'grid',
                      placeItems: 'center',
                      margin: 0,
                      background: 'var(--canvas-well)',
                      color: frameError ? 'var(--live-red)' : 'var(--text)',
                      fontSize: 16,
                    }}
                  >
                    {frameError ? 'Couldn’t load this replay frame.' : 'Loading frame…'}
                  </p>
                )}
                {/* Progress chip — seq-based % of term (no calendar date is available). */}
                <div
                  style={{
                    position: 'absolute',
                    top: 12,
                    left: 12,
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 12,
                    background: 'var(--pit)',
                    borderRadius: 8,
                    padding: '8px 12px',
                  }}
                >
                  {ready ? (
                    <>
                      <span className="quad-pixel" style={{ fontSize: 12, color: '#fff' }}>
                        {pctLabel}%
                      </span>
                      <span style={{ fontSize: 14, color: 'var(--muted)', textTransform: 'uppercase' }}>of term</span>
                    </>
                  ) : (
                    <span role="img" aria-label="Loading" className="quad-pixel quad-blink" style={{ fontSize: 12, color: '#fff' }}>···</span>
                  )}
                </div>
              </div>

              {/* Transport card. */}
              <div className="quad-card" style={{ padding: 16, marginTop: 16 }}>
                <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 16 }}>
                  <button
                    type="button"
                    className="quad-btn quad-btn--primary"
                    onClick={togglePlay}
                    disabled={!ready}
                    aria-pressed={playing}
                    style={{ minWidth: 96 }}
                  >
                    {playing ? 'Pause' : 'Play'}
                  </button>

                  {/* Custom scrubber drawn over the native range; fill + thumb track replayPct. */}
                  <div style={{ position: 'relative', flex: '1 1 160px', height: 44, display: 'flex', alignItems: 'center' }}>
                    <div
                      style={{
                        position: 'absolute',
                        left: 0,
                        right: 0,
                        height: 12,
                        borderRadius: 4,
                        background: 'var(--surface-2)',
                      }}
                    />
                    <div
                      style={{
                        position: 'absolute',
                        left: 0,
                        height: 12,
                        width: fillWidth,
                        borderRadius: 4,
                        background: 'var(--qa-lit)',
                      }}
                    />
                    <div
                      style={{
                        position: 'absolute',
                        left: fillWidth,
                        marginLeft: -8,
                        width: 16,
                        height: 28,
                        borderRadius: 4,
                        background: 'var(--text)',
                        boxShadow: scrubFocus ? '0 0 0 3px var(--qa-lit)' : 'var(--shadow-key)',
                      }}
                    />
                    <input
                      type="range"
                      min={0}
                      max={maxSeq ?? 0}
                      value={seq}
                      disabled={!ready}
                      aria-label="Replay position"
                      onFocus={() => setScrubFocus(true)}
                      onBlur={() => setScrubFocus(false)}
                      onChange={(e) => {
                        setPlaying(false);
                        setSeq(Number(e.target.value));
                      }}
                      style={{
                        position: 'absolute',
                        left: 0,
                        right: 0,
                        width: '100%',
                        height: 44,
                        margin: 0,
                        opacity: 0,
                        cursor: ready ? 'pointer' : 'not-allowed',
                      }}
                    />
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <span className="quad-stat-label">Speed</span>
                    <div role="group" aria-label="Playback speed" style={{ display: 'flex', gap: 8 }}>
                      {SPEEDS.map((sp) => {
                        const active = speed === sp;
                        return (
                          <button
                            key={sp}
                            type="button"
                            aria-pressed={active}
                            disabled={!ready}
                            onClick={() => setSpeed(sp)}
                            className={active ? 'quad-btn quad-btn--primary' : 'quad-btn'}
                            style={{ minHeight: 40, padding: '0 12px' }}
                          >
                            {sp}×
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </main>
  );
}
