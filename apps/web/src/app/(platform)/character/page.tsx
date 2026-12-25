'use client';

// Your character: the maker, full screen (docs/CHARACTER.md §4).
import type { ReactElement } from 'react';
import { Maker } from '@/platform/maker';
import { usePlayer } from '@/platform/player';
import { BackKey, useStepBack } from '@/platform/shell';
import { Gate, Room } from '@/platform/ui';

export default function CharacterPage(): ReactElement {
  const { player } = usePlayer();
  const leave = useStepBack();
  if (!player) {
    return (
      <Room room="character">
        <Gate loading={player === undefined} signedOut={player === null}>
          {null}
        </Gate>
      </Room>
    );
  }
  return (
    <>
      <title>Character · Afterclass</title>
      <Maker player={player} title="Your character" lead={<BackKey className="ch-round" icon="cross" />} onDone={leave} />
    </>
  );
}
