'use client';
// apps/web — where you live (docs/ROOM.md §2b): every hall of the campus as a small picture of its own
// corner, by part of campus. Picking one is a request; the server checks it is on the campus's list, and
// the room behind the sheet is redrawn as that hall.
import { useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { hall as halls, type room as rules } from '@quad/core';
import { useApi } from './api';
import { Sprite } from './pixels';
import { PLAIN_HALL } from './world/plain';
import { drawing, prepare, type Scene } from './world/draw';
import './room-hall.css';

const W = 336;
const H = 224;
const SLICE_MS = 7;
/** The near corner of the roof in the middle, a little over the top third. */
export const THUMB = { w: W, h: H, ox: W / 2 - 48, oy: 40, horizon: -400 } as const;

/** Pictures are drawn one after another, a few milliseconds at a time, so the list scrolls the whole while. */
const queue: Array<Generator<void, void, void>> = [];
let ticking = false;
function run(): void {
  const until = performance.now() + SLICE_MS;
  while (queue[0] && performance.now() < until) if (queue[0].next().done) queue.shift();
  if (queue[0]) window.setTimeout(run, 0);
  else ticking = false;
}

/** The hall from the corner a room would be in, its top storeys and the sky: enough to know it by. */
export function thumbScene(look: halls.HallLook, season: rules.Season): Scene {
  return { look, depth: 80, under: look.floors - 1, whole: true, season, light: 'day', weather: 'clear', white: false };
}

function Thumb({ look, season }: { readonly look: halls.HallLook; readonly season: rules.Season }): ReactElement {
  const ref = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    const el = ref.current;
    const to = el?.getContext('2d');
    if (!el || !to) return undefined;
    let gone = false;
    const paint = function* (): Generator<void, void, void> {
      if (gone) return;
      const kit = prepare(thumbScene(look, season));
      yield;
      const steps = drawing(kit, THUMB);
      for (;;) {
        const step = steps.next();
        if (step.done) {
          to.putImageData(new ImageData(step.value.data, W, H), 0, 0);
          el.dataset['drawn'] = '';
          return;
        }
        yield;
        if (gone) return;
      }
    };
    const watch = new IntersectionObserver(
      (seen) => {
        if (!seen.some((s) => s.isIntersecting)) return;
        watch.disconnect();
        queue.push(paint());
        if (!ticking) {
          ticking = true;
          window.setTimeout(run, 0);
        }
      },
      { rootMargin: '200px' },
    );
    watch.observe(el);
    return () => {
      gone = true;
      watch.disconnect();
    };
  }, [look, season]);
  return <canvas ref={ref} className="hl-art" width={W} height={H} aria-hidden="true" />;
}

/** Halls by part of campus, in the order the campus lists them. */
export function byZone(all: readonly halls.Hall[]): ReadonlyArray<{ readonly zone: string; readonly halls: readonly halls.Hall[] }> {
  const zones = [...new Set(all.map((h) => h.zone))];
  return zones.map((zone) => ({ zone, halls: all.filter((h) => h.zone === zone) }));
}

function Halls({ own, season, busy, onPick }: { readonly own: NonNullable<rules.RoomView['own']>; readonly season: rules.Season; readonly busy: boolean; readonly onPick: (id: string) => void }): ReactElement {
  const { data, error, reload } = useApi<rules.HallsResponse>('/api/v1/room/halls');
  const zones = useMemo(() => byZone(data?.halls ?? []), [data]);
  const mine = data?.halls.find((h) => h.id === own.hall)?.zone;
  const [zone, setZone] = useState<string | null>(null);
  const open = zone ?? mine ?? zones[0]?.zone ?? null;
  if (!data) {
    return error ? (
      <button type="button" className="rm-key" onClick={reload}>
        Try again
      </button>
    ) : (
      <div className="hl-grid" aria-label="Loading halls" role="status">
        {[0, 1, 2, 3].map((n) => (
          <span key={n} className="hl-hall hl-hall--wait" />
        ))}
      </div>
    );
  }
  const card = (id: string, name: string, look: halls.HallLook): ReactElement => (
    <button key={id} type="button" className="hl-hall" aria-pressed={own.hall === id} disabled={busy} onClick={() => onPick(id)}>
      <Thumb look={look} season={season} />
      <span className="hl-name">{name}</span>
    </button>
  );
  return (
    <>
      <p className="rm-small">{own.hallSeenBy === 'friends' ? 'Only your friends see it.' : 'Only you see it.'}</p>
      <div className="hl-zones" role="group" aria-label="Part of campus">
        {zones.map((z) => (
          <button key={z.zone} type="button" className="hl-zone" aria-pressed={z.zone === open} onClick={() => setZone(z.zone)}>
            {z.zone}
          </button>
        ))}
      </div>
      <div className="hl-grid">
        {(zones.find((z) => z.zone === open)?.halls ?? []).map((h) => card(h.id, h.name, h.look))}
        {card(halls.NO_HALL, 'Rather not say', PLAIN_HALL)}
      </div>
    </>
  );
}

/** Every hall of the campus on a sheet over the room: too many, and too alike by name, for one row. */
export function HallPicker({ onClose, ...list }: Parameters<typeof Halls>[0] & { readonly onClose: () => void }): ReactElement {
  return (
    <section className="hl-sheet" aria-label="Where do you live?">
      <header className="hl-head">
        <h2 className="hl-title">Where do you live?</h2>
        <button type="button" className="rm-round rm-round--small" onClick={onClose} aria-label="Close">
          <Sprite name="cross" size={16} />
        </button>
      </header>
      <Halls {...list} />
    </section>
  );
}
