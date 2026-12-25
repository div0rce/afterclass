'use client';

// apps/web — a past term's finished picture, small, for its card in the archive. The list carries no
// pixels, so each card asks for its own term's final snapshot, and only once the card is near the
// screen: a long archive asks for the pictures a player scrolls to. Until it answers (or if it cannot)
// the card shows the board's size on the empty well.
import { useEffect, useRef, useState } from 'react';
import { fetchArchiveSnapshot } from './archives-client';
import { paintSnapshot } from './paint-snapshot';

const CELL_PX = 4;

export function ArchiveThumb({ term, palette, width, height }: { readonly term: string; readonly palette: string | null; readonly width: number; readonly height: number }): React.ReactElement {
  const boxRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [painted, setPainted] = useState(false);

  useEffect(() => {
    const box = boxRef.current;
    if (!palette || !box) return;
    let active = true;
    const load = (): void => {
      void fetchArchiveSnapshot(term).then((snap) => {
        const canvas = canvasRef.current;
        if (!active || !canvas || snap.status !== 'ok') return;
        paintSnapshot(canvas, snap.data, palette, CELL_PX);
        setPainted(true);
      });
    };
    if (typeof IntersectionObserver === 'undefined') {
      load();
      return () => {
        active = false;
      };
    }
    const near = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        near.disconnect();
        load();
      },
      { rootMargin: '200px' },
    );
    near.observe(box);
    return () => {
      active = false;
      near.disconnect();
    };
  }, [term, palette]);

  return (
    <div ref={boxRef} className="quad-thumb" data-painted={painted ? 'yes' : 'no'}>
      <canvas ref={canvasRef} className="quad-canvas" aria-hidden style={{ visibility: painted ? 'visible' : 'hidden' }} />
      {painted ? null : (
        <span className="quad-pixel">
          {width} × {height}
        </span>
      )}
    </div>
  );
}
