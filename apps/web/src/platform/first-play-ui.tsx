'use client';
// STAND-IN for the shell thread's file; replaced by the merge.
import './howto.css';
import { useEffect, useState, useSyncExternalStore, type ReactElement, type RefObject } from 'react';
import type { Coach } from './first-play';
const never = (): (() => void) => () => undefined;
export function useFirstPlay(lesson: { game: string; version: number }, can: boolean): { readonly due: boolean; readonly seen: () => void } {
  const key = `ac.how.${lesson.game}.${lesson.version}`;
  const [done, setDone] = useState(false);
  const seen = useSyncExternalStore(never, () => window.localStorage.getItem(key) === '1', () => true);
  return { due: can && !seen && !done, seen: () => { window.localStorage.setItem(key, '1'); setDone(true); } };
}
export function CoachMark<S>({ coach, stage, last = 'Play', onPlay, onSkip }: { coach: Coach<S>; state: S | null; stage: RefObject<HTMLElement | null>; last?: string; onPlay: () => void; onSkip: () => void }): ReactElement {
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  useEffect(() => {
    const t = setInterval(() => {
      const p = coach.step?.point;
      const el = typeof p === 'string' ? stage.current?.querySelector(`[data-teach="${p}"]`) : null;
      const b = el?.getBoundingClientRect();
      setAt(b ? { x: b.x + b.width / 2, y: b.y + b.height / 2 } : null);
    }, 50);
    return () => clearInterval(t);
  }, [coach, stage]);
  return (
    <div className="fp" style={{ position: 'absolute', inset: 0, zIndex: 3, pointerEvents: 'none' }}>
      <p style={{ position: 'absolute', top: 64, left: 0, right: 0, textAlign: 'center' }}><b style={{ background: '#fff', color: '#000', padding: 8 }}>{coach.step?.say ?? 'Done'}</b></p>
      {at ? <i style={{ position: 'absolute', left: at.x - 24, top: at.y - 24, width: 48, height: 48, border: '4px solid #fff', borderRadius: 99 }} /> : null}
      {coach.step ? <button type="button" data-fp="skip" style={{ position: 'absolute', right: 12, top: 110, pointerEvents: 'auto' }} onClick={onSkip}>Skip</button> : <button type="button" data-fp="play" style={{ position: 'absolute', left: 100, bottom: 200, pointerEvents: 'auto' }} onClick={onPlay}>{last}</button>}
    </div>
  );
}
export function ReplayKey({ title, onReplay }: { title: string; onReplay: () => void }): ReactElement {
  return (
    <button type="button" className="ht-key ht-key--corner" aria-label={title} onClick={onReplay}>
      <span aria-hidden="true">?</span>
    </button>
  );
}
