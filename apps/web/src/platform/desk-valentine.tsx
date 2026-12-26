'use client';

// apps/web — the staff Valentine room (docs/VALENTINE.md §5): where the season stands and how many are
// in it. Counts only. Who joined, who they are into, what they answered and who was matched with whom
// are not on this page, and the server does not send them to it.
import './admin.css';
import type { ReactElement } from 'react';
import type { valentine } from '@quad/core';
import { useApi } from './api';
import { DeskRoom } from './desk';
import { Tiles } from './desk-growth';
import { Gate, Section } from './ui';
import { dayLabel, momentLabel } from './valentine-room';

const count = (n: number): string => n.toLocaleString('en-US');

/** Where the season stands, in one line. */
export function standing({ enabled, phase, season, run }: Pick<valentine.ValentineDesk, 'enabled' | 'phase' | 'season' | 'run'>, timeZone?: string): string {
  if (phase === 'away') return enabled ? 'Out of season.' : 'Off, and out of season.';
  if (!enabled) return `Off. Its games would run ${dayLabel(season.firstDay)} to ${dayLabel(season.lastDay)}.`;
  if (phase === 'soon') return `On. Opens ${dayLabel(season.firstDay)}.`;
  if (phase === 'open') return `Open through ${dayLabel(season.lastDay)}.`;
  if (phase === 'matching') return `The games are over. Matches come out ${momentLabel(season.revealAt, timeZone)}.`;
  return run ? `Matches are out through ${dayLabel(season.endsDay)}, then everything players gave is deleted.` : 'Matches are due. The pairing runs within a minute.';
}

function ValentineDesk(): ReactElement {
  const desk = useApi<valentine.ValentineDesk>('/api/v1/staff/valentine');
  const { data } = desk;
  return (
    <Gate loading={data === undefined} error={desk.error}>
      {data ? (
        <>
          <Section title="Season">
            <p>{standing(data)}</p>
            <Tiles
              tiles={[
                ['Played a card', count(data.played)],
                ['Joined', count(data.joined)],
                ['Ready to match', count(data.ready)],
              ]}
            />
          </Section>
          {data.run ? (
            <Section title="The pairing">
              <Tiles
                tiles={[
                  ['In the pool', count(data.run.pool)],
                  ['Pairs made', count(data.run.pairs)],
                  ['Nobody fit', count(data.run.nobody)],
                  ['Nobody close enough', count(data.run.low)],
                  ['Closer to someone else', count(data.run.taken)],
                ]}
              />
              <p className="ac-dim ac-small">
                Ran {momentLabel(data.run.at)}, engine {data.run.engine}.
              </p>
            </Section>
          ) : null}
        </>
      ) : null}
    </Gate>
  );
}

export function DeskValentineRoom(): ReactElement {
  return (
    <DeskRoom title="Valentine" lede="How many are playing, and how the pairing went." icon="heart">
      <ValentineDesk />
    </DeskRoom>
  );
}
