'use client';

// apps/web — passing in a browser (docs/PASSING.md §9). Only the iPhone app can hear other phones, and it
// draws its own screen (PassingRoom.swift), so this one has three jobs: say what passing is, show who you
// passed, and turn it off. It never turns it on: that is asked where it works.
//   PassingRoom     /passing
//   PassingSetting  in Settings, only while it is on
import './passing.css';
import { useState, type ReactElement, type ReactNode } from 'react';
import { character, type passing } from '@quad/core';
import { api, useApi } from './api';
import { Hallway } from './passing-art';
import { usePlayer, type Player } from './player';
import { roomStyle, Gate, Notice, PlayerChip, Section } from './ui';

/** The words the iPhone's screen says too; passing.test.tsx holds the two together. */
export const SAID = {
  what: 'Walk past a player and you both get a pass.',
  count: 'passed you since yesterday',
  nobody: 'Nobody yet.',
  later: 'Passes turn up a few hours after they happen.',
  off: 'Turn off passing',
} as const;

/** The screen from what is known, with no request, so every state can be drawn in a test. */
export function Hall({ look, on, passed, action, problem = '' }: {
  readonly look: string;
  readonly on: boolean;
  readonly passed: readonly passing.PassedPlayer[];
  readonly action?: ReactNode;
  readonly problem?: string;
}): ReactElement {
  // Off, the picture says what a pass is: you and somebody else in one hallway. On, only people you passed.
  const other = character.STARTERS.find((s) => s !== look)!;
  const looks = !on && passed.length === 0 ? [look, other] : [look, ...passed.map((p) => p.player.look)];
  return (
    <section className="pg-stage">
      <Hallway looks={looks} />
      <div className="pg-front">
        {passed.length > 0 ? (
          <p className="pg-count">
            <span className="pg-number">{passed.length}</span>
            <span className="pg-line">{SAID.count}</span>
          </p>
        ) : (
          <div className="pg-say">
            <p className="pg-line">{on ? SAID.nobody : SAID.what}</p>
            <p className="pg-small">{on ? SAID.later : 'It runs in the iPhone app.'}</p>
          </div>
        )}
        {passed.length > 0 ? (
          <ul className="pg-who">
            {passed.map((p) => (
              <li key={p.player.handle}>
                <PlayerChip card={p.player} {...(p.days > 1 ? { sub: `Passed on ${p.days} days` } : {})} />
              </li>
            ))}
          </ul>
        ) : null}
        {problem ? <Notice tone="bad">{problem}</Notice> : null}
        {action}
      </div>
    </section>
  );
}

/** Off, in one tap. The phone hears of it the next time the app asks, and its codes are worth nothing from now. */
function TurnOff({ done, className }: { readonly done: () => void; readonly className?: string }): ReactElement {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const stop = async (): Promise<void> => {
    setBusy(true);
    const res = await api('DELETE', '/api/v1/passing');
    setBusy(false);
    setProblem(res.ok ? '' : res.message);
    if (res.ok) done();
  };
  return (
    <>
      {problem ? <Notice tone="bad">{problem}</Notice> : null}
      <button type="button" className={`ac-btn ac-btn--quiet ${className ?? ''}`.trim()} disabled={busy} onClick={() => void stop()}>
        {busy ? 'Turning off…' : SAID.off}
      </button>
    </>
  );
}

function Mine({ player }: { readonly player: Player }): ReactElement {
  const state = useApi<passing.PassingState>('/api/v1/passing');
  const passed = useApi<passing.PassedResponse>('/api/v1/passing/passed');
  if (!state.data || (!passed.data && !passed.error)) return <Gate loading={!state.error} error={state.error}>{null}</Gate>;
  const reload = (): void => {
    state.reload();
    passed.reload();
  };
  return (
    <Hall
      look={player.card.look}
      on={state.data.on}
      passed={passed.data?.passed ?? []}
      problem={passed.error}
      action={state.data.on ? <TurnOff done={reload} className="pg-key" /> : null}
    />
  );
}

export function PassingRoom(): ReactElement {
  const { player } = usePlayer();
  return (
    <div className="ac-room pg" style={roomStyle('passing')}>
      <title>Passing · Afterclass</title>
      <h1 className="ac-sr">Passing</h1>
      <Gate loading={player === undefined} signedOut={player === null}>
        {player ? <Mine player={player} /> : null}
      </Gate>
    </div>
  );
}

/** Settings: nothing while it is off, so it is here only to be turned off. */
export function PassingSetting(): ReactElement | null {
  const { data, reload } = useApi<passing.PassingState>('/api/v1/passing');
  if (!data?.on) return null;
  return (
    <Section title="Passing">
      <div className="ac-card">
        <p>Players you walk past see your name and character a few hours later.</p>
        <div className="ac-actions">
          <TurnOff done={reload} />
        </div>
      </div>
    </Section>
  );
}
