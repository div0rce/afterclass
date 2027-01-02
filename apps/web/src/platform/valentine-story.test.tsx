import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { character, valentine } from '@quad/core';
import { Day, DayStage, PracticeStop, ShortStage, Who, WhoStage, sceneName, withOf, type DayStageProps } from './valentine-story';
import { LOOKS, SCENE, cameraOf, lookOf, reunionOf, sceneOf, touchOf, waitingOf } from './valentine-story-art';
import { STOP, goOn, pick, startPractice } from './valentine-lesson';

const { CAST, GENDERS, HEARTS, SEATS, STORY, WHO } = valentine;
const YOU = character.STARTERS[1]!;
const MINA = 1;
const bus = STORY[0]!;
/** The first day by what each choice means, ended each of its four ways. */
const CLOSE = ['calm', 'close', 'talk', 'fall', 'sweet'];
const LONG = ['away', 'stay', 'quiet', 'hold', 'quiet'];
const play = (...means: string[]): number[] => means.map((m, i) => valentine.optionOf(bus.moments[i]!, m));
const ENDINGS = { together: play(...CLOSE, 'together'), number: play(...CLOSE, 'number'), wave: play(...LONG, 'wave'), missed: play(...CLOSE, 'past') } as const;

const nothing = (): undefined => undefined;
const draw = (over: Partial<DayStageProps> = {}): string => renderToStaticMarkup(<DayStage day={1} route="LX" at={{ seat: 'on', picks: [], after: false }} you={YOU} answers={{ [WHO]: MINA }} first saved={false} {...over} />);
/** What React writes for a few marks, as they are read. */
const plain = (html: string): string => html.replaceAll('&#x27;', "'").replaceAll('&quot;', '"').replaceAll('&amp;', '&');
/** What a screen says, with its picture and its tags gone. */
const words = (html: string): string => plain(html.replace(/<svg.*?<\/svg>/gs, '').replace(/<[^>]+>/g, ' '));
const line = (html: string): string => plain(/<p class="vl-line"[^>]*>(.*?)<\/p>/.exec(html)?.[1] ?? '');
const acts = (html: string): string[] => [...html.matchAll(/<button[^>]*class="vr-act"[^>]*>(.*?)<\/button>/g)].map((m) => plain(m[1] ?? ''));
const keys = (html: string): string[] => [...html.matchAll(/<button[^>]*class="vl-key[^"]*"[^>]*>(.*?)<\/button>/g)].map((m) => plain(m[1] ?? ''));
const data = (html: string, name: string): string => new RegExp(`data-${name}="([^"]*)"`).exec(html)?.[1] ?? '';

describe('a day of the story, as drawn', () => {
  it('tells every moment of every day from both sides, with a key for each thing to do and then what came of it', () => {
    for (const scene of STORY) {
      const who = CAST[scene.day % CAST.length]!;
      const answers = { [WHO]: CAST.indexOf(who) };
      const stage = (at: DayStageProps['at']): string => draw({ day: scene.day, at, answers });
      for (const seat of SEATS) {
        for (const [i, moment] of scene.moments.entries()) {
          const picks = scene.moments.slice(0, i).map(() => 0);
          const mine = Object.fromEntries(picks.map((option, k) => [scene.moments[k]!.card, option]));
          const say = (l: valentine.Line): string => valentine.read(l, seat, who.name);
          const open = stage({ seat, picks, after: false });
          expect(line(open), `${seat} ${moment.card}`).toBe(say(valentine.opening(moment, mine)));
          expect(acts(open)).toEqual(moment.choices.map((c) => say(c.say)));
          expect(open).toContain(`<span class="vl-count">${i + 1}/${scene.moments.length}</span>`);
          expect(open).toContain(`<span>Day ${scene.day}. ${sceneName(scene, 'LX')}</span>`);
          expect(data(open, 'place')).toBe(scene.place);
          for (const [option, choice] of moment.choices.entries()) {
            if (say(choice.then) === '') continue;
            const after = stage({ seat, picks: [...picks, option], after: true });
            expect(line(after)).toBe(say(choice.then));
            expect(data(after, 'mood')).toBe(choice.mood);
            expect(acts(after)).toEqual([]);
            expect(keys(after)).toEqual(['Next']);
          }
        }
      }
    }
  }, 30_000);

  it('can be left for nothing before the first choice, and says what it costs after it', () => {
    expect(keys(draw())).toEqual(['Back']);
    expect(draw()).not.toContain('vr-quit');
    const on = draw({ at: { seat: 'on', picks: [0], after: false } });
    expect(keys(on)).toEqual([]);
    expect(on).toContain('vr-quit');
    // A day the short version had begun is no further in than it was.
    expect(draw({ at: { seat: 'on', picks: [0], after: false }, began: 1 })).not.toContain('vr-quit');
    expect(words(draw({ first: false, saved: true }))).toContain('Only the first time counts.');
    expect(words(draw())).not.toContain('Only the first time counts.');
  });

  it('ends the first day four ways, each its own picture, with hearts, a text from them, and the way on', () => {
    const pictures = new Set<string>();
    for (const [ending, picks] of Object.entries(ENDINGS)) {
      const answers = { [WHO]: MINA, ...valentine.sceneAnswers(bus, picks) };
      const html = draw({ at: { seat: 'sat', picks, after: false }, saved: true, answers });
      const ended = valentine.endOf(bus, picks, answers)!;
      expect(ended.ending).toBe(ending);
      expect(line(html)).toBe(ended.line);
      expect(words(html)).toContain(ended.why);
      expect(html).toContain(`aria-label="${valentine.heartsOf(answers)} of ${HEARTS} hearts"`);
      expect(html).toContain(`<p class="vr-text"><b>Mina</b><span>`);
      expect(words(html)).toContain(bus.text[CAST[MINA]!.voice]);
      expect(keys(html)).toEqual(['Done', 'Other side']);
      pictures.add(html.slice(html.indexOf('<svg class="vr-picture"'), html.indexOf('vl-front')));
    }
    expect(pictures.size).toBe(4);
    const more = { at: { seat: 'on', picks: ENDINGS.number, after: false }, saved: true, more: true } as const;
    expect(keys(draw(more))).toEqual(['Next day', 'Other side']);
  });

  it('says how the campus did it only with a share from the server, and only for the time that counts', () => {
    const over = { at: { seat: 'on', picks: ENDINGS.number, after: false }, saved: true, answers: valentine.sceneAnswers(bus, ENDINGS.number), split: [41, 30, 29] } as const;
    expect(words(draw(over))).toContain(`${bus.moments[0]!.choices[0]!.told}. 41% of campus did too.`);
    expect(words(draw({ ...over, split: null }))).not.toContain('%');
    expect(words(draw({ ...over, first: false }))).not.toContain('%');
  });

  it('does not call a day saved until the server has it, and offers to send it again', () => {
    const at = { seat: 'on', picks: ENDINGS.number, after: false } as const;
    const failed = draw({ at, note: 'Could not reach the server.' });
    expect(failed).toContain('role="alert">Could not reach the server.</p>');
    expect(keys(failed)).toEqual(['Try again', 'Back']);
    expect(failed).not.toMatch(/vr-hearts|vr-text/);
    expect(draw({ at, busy: true })).toMatch(/disabled=""[^>]*>Saving…</);
  });

  it('marks fresh keys as not listening, so a double tap answers nothing', () => {
    expect(draw().match(/aria-disabled/g)).toBeNull();
    expect(draw({ fresh: true }).match(/aria-disabled="true"/g)).toHaveLength(bus.moments[0]!.choices.length);
  });

  it('goes on from a key moment the short version already has, and starts a played day from the other side', () => {
    const day = (answers: valentine.Answers): string =>
      renderToStaticMarkup(<Day day={1} seat="on" route="LX" you={YOU} answers={answers} more={false} split={null} busy={false} note="" onScene={nothing} onMore={nothing} onLeave={nothing} />);
    const say = (l: valentine.Line, seat: valentine.Seat): string => valentine.read(l, seat, 'Mina');
    expect(line(day({ [WHO]: MINA }))).toBe(say(bus.moments[0]!.at, 'on'));
    expect(line(day({ [WHO]: MINA, tempo: 2 }))).toBe(say(bus.moments[0]!.choices[2]!.then, 'on'));
    expect(line(day({ [WHO]: MINA, ...valentine.sceneAnswers(bus, ENDINGS.wave) }))).toBe(say(bus.moments[0]!.at, 'sat'));
  });
});

describe('the pictures', () => {
  const at = (day: number, picks: readonly number[], over: Partial<Parameters<typeof sceneOf>[0]> = {}) => sceneOf({ day, seat: 'on', rider: LOOKS['mina']!, you: YOU, route: 'LX', picks, after: false, ...over });

  it('show the route of the campus it is on, and a plain bus where there is none', () => {
    expect(sceneName(bus, 'LX')).toBe('On the LX');
    expect(sceneName(bus, null)).toBe(bus.name);
    expect(at(1, [], { route: 'B1' }).sign).toBe('B1');
    expect(at(1, [], { route: null }).sign).toBe('BUS');
    // A route with a letter the sign has no lamps for is not shown in pieces.
    expect(at(1, [], { route: 'É' }).sign).toBe('BUS');
    for (const file of ['valentine-story.tsx', 'valentine-story-art.tsx', '../../../../packages/core/src/valentine/story.ts']) {
      expect(readFileSync(new URL(file, import.meta.url), 'utf8').replace(/^\s*(\/\/|\*|\/\*).*$|\/\*\*.*\*\//gm, ''), file).not.toMatch(/\bLX\b|rutgers/i);
    }
  });

  it('seat the two together once the gap is closed, and not before', () => {
    expect(at(1, play('calm')).you).toBeNull();
    expect(at(1, play('calm', 'close'), { after: true }).you).toBe(YOU);
    expect(at(1, play('calm', 'stay', 'quiet')).you).toBeNull();
    expect(at(1, play('calm', 'stay', 'quiet', 'fall'), { after: true }).you).toBe(YOU);
    expect([at(1, []).taken, at(1, play('calm')).taken]).toEqual([true, false]);
    // From the other side the place beside you is the one that opens, so theirs stays taken.
    expect(at(1, play('calm'), { seat: 'sat' }).taken).toBe(true);
    // Every day after the first, they are where you are.
    for (const scene of STORY.slice(1)) expect(at(scene.day, []).you, scene.name).toBe(YOU);
  });

  it('change with what was done: how they take it is never the same whatever you do', () => {
    for (const scene of STORY) {
      for (const [i, moment] of scene.moments.entries()) {
        const moods = new Set(moment.choices.map((_, option) => at(scene.day, [...scene.moments.slice(0, i).map(() => 0), option], { after: true }).mood));
        expect(moods.size, moment.card).toBeGreaterThan(1);
      }
    }
  });

  it('let a thing be touched only for a choice that has a key, and inside the picture', () => {
    let seen = 0;
    for (const m of STORY.flatMap((s) => s.moments)) {
      for (const seat of SEATS) {
        const touch = touchOf(m.card, seat);
        if (!touch) continue;
        seen += 1;
        expect(valentine.optionOf(m, touch.means), `${m.card} ${seat}`).toBeGreaterThanOrEqual(0);
        const [x, y, w, h] = touch.at;
        expect(x).toBeGreaterThan(0);
        expect(x + w).toBeLessThan(SCENE.w);
        expect(y + h).toBeLessThanOrEqual(SCENE.h);
        // At least 44px at the cell a phone draws it at, 4px.
        expect(Math.min(w, h), `${m.card} ${seat}`).toBeGreaterThanOrEqual(11);
      }
    }
    expect(seen).toBeGreaterThan(4);
    expect(draw()).toContain('data-means="calm"');
    expect(draw({ at: { seat: 'on', picks: [0], after: true } })).not.toContain('data-means');
  });

  it('keep the camera on the picture at the widest stage there is', () => {
    const shots = [...STORY.flatMap((s) => [at(s.day, []), at(s.day, s.moments.map(() => 0))]), ...Object.values(ENDINGS).map((picks) => at(1, picks)), reunionOf({ you: YOU, them: YOU, route: null }), waitingOf({ you: YOU, route: null })];
    for (const shot of shots) {
      // 760px of stage at 6px a cell is 127 cells across.
      expect(cameraOf(shot) - 64, shot.place).toBeGreaterThanOrEqual(0);
      expect(cameraOf(shot) + 64, shot.place).toBeLessThanOrEqual(SCENE.w);
    }
  });
});

describe('who it is with', () => {
  const who = (into: readonly valentine.Gender[] | null): string => renderToStaticMarkup(<Who into={into} busy={false} note="" onWho={nothing} onLeave={nothing} />);

  it('is nine drawn people who differ, and none of them a face a player is given', () => {
    expect(Object.keys(LOOKS).sort()).toEqual(CAST.map((c) => c.id).sort());
    expect(new Set(CAST.map(lookOf)).size).toBe(CAST.length);
    for (const c of CAST) {
      expect(character.isLook(lookOf(c)), c.id).toBe(true);
      expect(character.STARTERS).not.toContain(lookOf(c));
    }
  });

  it('asks a player who has not joined who they are into, keeps none of it, and does not ask one who has', () => {
    const asked = who(null);
    expect(words(asked)).toMatch(/I am into\s+Men\s+Women\s+Nonbinary people/);
    expect(words(asked)).toContain('This is not saved.');
    expect(asked).toMatch(/disabled=""[^>]*>Get on</);
    expect(asked).not.toContain('vr-who');
    const known = who(['woman']);
    expect([...known.matchAll(/<b>(.*?)<\/b>/g)].map((m) => m[1])).toEqual(['Lena', 'Mina', 'Talia']);
    expect(known).toMatch(/disabled=""[^>]*>Pick one</);
  });

  it('shows everyone who fits and nobody who does not, and says they are made up', () => {
    for (const into of [1, 2, 3, 4, 5, 6, 7].map((bits) => GENDERS.filter((_, i) => bits & (1 << i)))) {
      const html = renderToStaticMarkup(<WhoStage into={into} asking={false} picked={null} />);
      expect([...html.matchAll(/<b>(.*?)<\/b>/g)].map((m) => m[1])).toEqual(CAST.filter((c) => into.includes(c.gender)).map((c) => c.name));
      expect(words(html)).toContain('They’re made up. Your match won’t be.');
    }
    const picked = renderToStaticMarkup(<WhoStage into={['man']} asking={false} picked={4} />);
    expect(line(picked)).toBe(CAST[4]!.hint);
    expect(keys(picked)).toEqual(['Look at Dre', 'Back']);
    expect(picked.match(/aria-pressed="true"/g)).toHaveLength(1);
  });

  it('puts the one picked in the picture and in the words from then on', () => {
    expect(withOf({ [WHO]: 4 }).name).toBe('Dre');
    const scene = STORY.find((s) => s.moments.some((m) => [m.at].flat().some((l) => l.includes('{n}'))))!;
    const i = scene.moments.findIndex((m) => [m.at].flat().some((l) => l.includes('{n}')));
    const html = draw({ day: scene.day, answers: { [WHO]: 4 }, at: { seat: 'on', picks: scene.moments.slice(0, i).map(() => 0), after: false } });
    expect(line(html)).toContain('Dre');
    for (const s of STORY) expect(words(draw({ day: s.day })), s.name).not.toMatch(/\{n\}|undefined/);
  });
});

describe('the short version', () => {
  const short = (over: Partial<Parameters<typeof ShortStage>[0]> = {}): string => renderToStaticMarkup(<ShortStage card="tempo" seat="on" route="LX" you={YOU} answers={{ [WHO]: MINA }} split={null} answered={false} {...over} />);

  it("is each day's key moment in the day's own place, and what came of it", () => {
    for (const s of STORY) {
      const m = s.moments[0]!;
      const html = short({ card: m.card });
      expect(html).toContain(`<span class="vl-count">${s.day}/14</span>`);
      expect(data(html, 'place')).toBe(s.place);
      expect(acts(html)).toEqual(m.choices.map((c) => valentine.read(c.say, 'on', 'Mina')));
      expect(keys(html)).toEqual(['Back']);
      const after = short({ card: m.card, answers: { [WHO]: MINA, [m.card]: 1 }, answered: true });
      expect(line(after)).toBe(valentine.read(m.choices[1]!.then, 'on', 'Mina'));
      expect(keys(after)).toEqual(['Next', 'Back']);
      expect(words(after)).not.toContain('%');
    }
  });

  it("shows the campus's share when the server sends one, and ends with the last of them", () => {
    const all = Object.fromEntries(valentine.ANCHORS.map((c) => [c.id, 0]));
    const html = short({ answers: all, answered: true, split: [41, 30, 29] });
    expect(words(html)).toContain('41% of campus did too.');
    expect(keys(html)).toEqual(['Done', 'Back']);
  });
});

describe('the minute at the bus stop', () => {
  it('is two moments of its own, sent nowhere, with somebody who is not in the story', () => {
    const html = renderToStaticMarkup(<PracticeStop you={YOU} route="LX" onDone={nothing} onSkip={nothing} />);
    expect(data(html, 'place')).toBe('stop');
    expect(line(html)).toBe(STOP[0]!.at);
    expect(acts(html)).toEqual(STOP[0]!.choices.map((c) => c.say));
    for (const m of STOP) expect(valentine.momentOf(m.card)).toBeUndefined();
    const s = startPractice();
    pick(s, 1);
    pick(s, 1);
    expect(s).toEqual({ picks: [1], after: true });
    goOn(s);
    pick(s, 0);
    goOn(s);
    expect(s).toEqual({ picks: [1, 0], after: true });
  });
});
