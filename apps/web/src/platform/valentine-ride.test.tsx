import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { character, valentine } from '@quad/core';
import { Ride, RideStage, WhoStep, rideName, type RideStageProps } from './valentine-ride';
import { CAST, SCENE, cameraOf, riderFor, sceneOf, touchOf } from './valentine-ride-art';

const { GENDERS, MOMENTS, SEATS } = valentine;
const YOU = character.STARTERS[1]!;
const LONG = [1, 1, 2, 0, 2, 1, 2];
const CLOSE = [0, 0, 1, 1, 1, 2, 0];
const ENDINGS: Readonly<Record<valentine.Ending, readonly number[]>> = { together: [...CLOSE, 1], number: [...CLOSE, 0], wave: [...LONG, 2], missed: [...CLOSE, 3] };

const draw = (over: Partial<RideStageProps> = {}): string =>
  renderToStaticMarkup(<RideStage day={10} route="LX" ride={{ seat: 'on', picks: [], after: false }} rider={CAST[0]!.look} you={YOU} first saved={false} {...over} />);
/** What a screen says, with its picture and its tags gone. */
const words = (html: string): string => html.replace(/<svg.*<\/svg>/s, '').replace(/<[^>]+>/g, ' ').replaceAll('&#x27;', "'");
const line = (html: string): string => /<p class="vl-line"[^>]*>(.*?)<\/p>/.exec(html)?.[1] ?? '';
const acts = (html: string): string[] => [...html.matchAll(/<button[^>]*class="vr-act"[^>]*>(.*?)<\/button>/g)].map((m) => m[1] ?? '');
const mood = (html: string): string => /data-mood="(\w+)"/.exec(html)?.[1] ?? '';
const sign = (html: string): string => /data-sign="([^"]*)"/.exec(html)?.[1] ?? '';

describe('the date on the bus, as drawn', () => {
  it('tells every moment from both seats, with a key for each thing to do and then what came of it', () => {
    for (const seat of SEATS) {
      for (const before of [CLOSE, LONG]) {
        for (const [i, moment] of MOMENTS.entries()) {
          const picks = before.slice(0, i);
          const open = draw({ ride: { seat, picks, after: false } });
          expect(line(open), `${seat} ${moment.card}`).toBe(moment[seat]);
          expect(acts(open)).toEqual(moment.choices.map((c) => c[seat].say));
          expect(open).toContain(`<span class="vl-count">${i + 1}/8</span>`);
          expect(mood(open)).toBe('look');
          if (i === MOMENTS.length - 1) continue;
          for (const [option, choice] of moment.choices.entries()) {
            const after = draw({ ride: { seat, picks: [...picks, option], after: true } });
            expect(line(after)).toBe(choice[seat].then);
            expect(mood(after)).toBe(choice.mood);
            expect(acts(after)).toEqual([]);
            expect(after).toMatch(/class="vl-key"[^>]*>Next</);
          }
        }
      }
    }
  });

  it('ends four ways, each its own picture, and says which ride counts', () => {
    const pictures = new Set<string>();
    for (const [ending, picks] of Object.entries(ENDINGS)) {
      const html = draw({ ride: { seat: 'sat', picks, after: false }, saved: true });
      expect(line(html)).toBe(valentine.endOf(picks)?.line);
      expect(valentine.endOf(picks)?.ending).toBe(ending);
      expect(words(html)).toContain('This ride counts. Any more are just for the endings.');
      expect(html).toMatch(/>Ride again<.*>Done</);
      pictures.add(/<svg.*<\/svg>/s.exec(html)![0]);
      expect(words(draw({ ride: { seat: 'sat', picks, after: false }, first: false, saved: true }))).toContain('Only your first ride counts.');
    }
    expect(pictures.size).toBe(4);
  });

  it('says before the first choice whether this ride counts', () => {
    expect(words(draw())).toContain('Your first ride counts toward your match.');
    expect(words(draw({ first: false, saved: true }))).toContain('Only your first ride counts. This one is for the ending.');
  });

  it('does not call a ride counted until the server has it, and offers to send it again', () => {
    const ride = { seat: 'on', picks: ENDINGS.number, after: false } as const;
    const failed = draw({ ride, note: 'Could not reach the server.' });
    expect(failed).toContain('role="alert">Could not reach the server.</p>');
    expect(failed).toMatch(/>Try again<.*>Back</);
    expect(failed).not.toContain('Ride again');
    expect(words(failed)).not.toContain('This ride counts');
    expect(draw({ ride, busy: true })).toMatch(/disabled=""[^>]*>Saving…</);
  });

  it('marks fresh keys as not listening, so a double tap answers nothing', () => {
    expect(draw().match(/aria-disabled/g)).toBeNull();
    expect(draw({ fresh: true }).match(/aria-disabled="true"/g)).toHaveLength(MOMENTS[0]!.choices.length);
  });

  it('shows the route of the campus it is on, and a plain bus where there is none', () => {
    expect(rideName('LX')).toBe('The date on the LX');
    expect(rideName(null)).toBe('The date on the bus');
    expect(sign(draw({ route: 'B1' }))).toBe('B1');
    expect(sign(draw({ route: null }))).toBe('BUS');
    // A route with a letter the sign has no lamps for is not shown in pieces.
    expect(sign(draw({ route: 'É' }))).toBe('BUS');
    for (const file of ['valentine-ride.tsx', 'valentine-ride-art.tsx']) expect(readFileSync(new URL(file, import.meta.url), 'utf8').replace(/^\s*(\/\/|\*|\/\*).*$|\/\*\*.*\*\//gm, '')).not.toMatch(/LX|rutgers/i);
  });

  it('seats the two together once the gap is closed, and not before', () => {
    const at = (picks: readonly number[], after = false) => sceneOf({ seat: 'on', rider: CAST[0]!.look, you: YOU, route: 'LX', picks, after });
    expect(at([0]).you).toBeNull();
    expect(at([0, 0], true).you).toBe(YOU);
    expect(at([0, 1, 0, 0]).you).toBeNull();
    expect(at([0, 1, 0, 1], true).you).toBe(YOU);
    expect(at([]).taken).toBe(true);
    expect(at([0]).taken).toBe(false);
    // From the other seat the place beside you is the one that opens, so theirs stays taken.
    expect(sceneOf({ seat: 'sat', rider: CAST[0]!.look, you: YOU, route: 'LX', picks: [0], after: false }).taken).toBe(true);
  });

  it('lets a thing in the picture be touched only for a choice that has a key, and inside the picture', () => {
    for (const m of MOMENTS) {
      for (const seat of SEATS) {
        const touch = touchOf(m.card, seat);
        if (!touch) continue;
        expect(valentine.optionOf(m, touch.means), `${m.card} ${seat}`).toBeGreaterThanOrEqual(0);
        const [x, y, w, h] = touch.at;
        expect(x).toBeGreaterThan(0);
        expect(x + w).toBeLessThan(SCENE.w);
        expect(y + h).toBeLessThanOrEqual(SCENE.h);
        // At least 44px at the smallest cell, 4px.
        expect(Math.min(w, h), `${m.card} ${seat}`).toBeGreaterThanOrEqual(11);
      }
    }
    expect(draw()).toContain('data-means="calm"');
    expect(draw({ ride: { seat: 'on', picks: [0], after: true } })).not.toContain('data-means');
  });

  it('keeps the camera on the picture at the widest stage there is', () => {
    for (const seat of SEATS) {
      for (const picks of [[], [0, 0], ...Object.values(ENDINGS)]) {
        const cam = cameraOf(sceneOf({ seat, rider: CAST[0]!.look, you: YOU, route: 'LX', picks, after: false }));
        // 760px of stage at 6px a cell is 127 cells across.
        expect(cam - 64).toBeGreaterThanOrEqual(0);
        expect(cam + 64).toBeLessThanOrEqual(SCENE.w);
      }
    }
  });
});

describe('who sits across', () => {
  const every = [1, 2, 3, 4, 5, 6, 7].map((bits) => GENDERS.filter((_, i) => bits & (1 << i)));

  it('always fits who the player is into, whatever they said, and changes from ride to ride', () => {
    for (const into of every) {
      const met = Array.from({ length: 12 }, (_, n) => riderFor(into, n));
      for (const rider of met) expect(into).toContain(rider.gender);
      // Everyone who fits comes round, two for each answer.
      expect(new Set(met.map((r) => r.id)).size).toBe(into.length * 2);
      expect(met[0]!.id).not.toBe(met[1]!.id);
    }
  });

  it('is six drawn people who differ, and none of them a face a player is given', () => {
    expect(CAST).toHaveLength(6);
    expect(new Set(CAST.map((c) => c.look)).size).toBe(6);
    for (const c of CAST) {
      expect(character.isLook(c.look), c.id).toBe(true);
      expect(character.STARTERS).not.toContain(c.look);
    }
  });

  it('is asked of a player who has not joined, in words that are true, and not of one who has', () => {
    const at = (into: readonly valentine.Gender[] | null): string =>
      renderToStaticMarkup(<Ride day={10} ride={{ seat: 'sat', route: 'LX' }} into={into} you={YOU} ridden={false} busy={false} note="" onRide={() => undefined} onLeave={() => undefined} />);
    expect(words(at(null))).toMatch(/I am into\s+Men\s+Women\s+Nonbinary people/);
    expect(words(at(null))).toContain('it is not saved');
    expect(at(null)).toMatch(/disabled=""[^>]*>Get on</);
    expect(line(at(['woman']))).toBe(MOMENTS[0]!.sat);
    expect(renderToStaticMarkup(<WhoStep day={10} route={null} into={['man', 'woman']} />).match(/aria-pressed="true"/g)).toHaveLength(2);
  });

  it('takes the other seat once the ride that counts is in', () => {
    const html = renderToStaticMarkup(<Ride day={10} ride={{ seat: 'sat', route: 'LX' }} into={['man']} you={YOU} ridden busy={false} note="" onRide={() => undefined} onLeave={() => undefined} />);
    expect(line(html)).toBe(MOMENTS[0]!.on);
  });
});
