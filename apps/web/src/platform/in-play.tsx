'use client';
// STAND-IN for the shell thread's file; replaced by the merge.
import { useState, type ReactElement } from 'react';
export function useInPlay(_on: boolean): void {}
export function QuitKey({ cost, onQuit, label = 'Quit', className }: { cost: string; onQuit: () => void; label?: string; className?: string; onAsk?: (open: boolean) => void }): ReactElement {
  const [asking, setAsking] = useState(false);
  return (<>
    <button type="button" data-quit className={className} onClick={() => setAsking(true)}>{label}</button>
    {asking ? <span role="dialog" style={{ position: 'fixed', inset: 'auto 0 40%', background: '#fff', color: '#000', zIndex: 9 }}>{cost}<button type="button" onClick={onQuit}>Quit</button><button type="button" onClick={() => setAsking(false)}>Keep playing</button></span> : null}
  </>);
}
