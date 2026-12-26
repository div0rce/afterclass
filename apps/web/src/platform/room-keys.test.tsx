// apps/web — the keys under the room (docs/ROOM.md §12): where each one sits, so a thumb never finds a
// different key where the last one was, and what the one-row strips hold.
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { art, room as rules } from '@quad/core';
import { DoorStrip, KeptDock, OwnDock, PaintStrip, PieceDock, PiecesStrip, StampDock, StepKeys, VisitDock, growLine, weekLine } from './room-keys';

const nothing = (): void => undefined;
const card = (handle: string): rules.RoomView['owner'] => ({ handle }) as rules.RoomView['owner'];
const dot: art.PixelArt = { type: 'pixels', palette: ['#ffd635'], rows: ['0'] };
const paint: art.PatternArt = { type: 'pattern', pattern: 'checker', colors: ['#111111', '#eeeeee'] };
const piece = (id: string, kind: art.ItemKind = 'furniture'): rules.RoomItem => ({ id, kind, name: id, rarity: 'common', art: kind === 'floor' || kind === 'wallpaper' ? paint : dot, w: 1, h: 1 });
const forSale = (id: string, price: number, kind: art.ItemKind = 'furniture'): rules.ForSale => ({ ...piece(id, kind), price });

/** Each key of a dock: what it says, the first of the five places it takes, and how many. */
function keysOf(dock: ReactElement): { readonly says: string; readonly at: number; readonly span: number }[] {
  const html = renderToStaticMarkup(dock);
  return [...html.matchAll(/<(a|button)\b([^>]*)>(.*?)<\/\1>/gs)].map(([, , attrs, inside]) => {
    const [, at, span] = /grid-column:(\d)(?: \/ span (\d))?/.exec(attrs ?? '') ?? [];
    const label = (inside ?? '').replace(/^.*<\/span>/s, '').replace(/<[^>]+>/g, '');
    return { says: label, at: Number(at), span: Number(span ?? 1) };
  });
}
const placed = (dock: ReactElement): string => keysOf(dock).map((k) => `${k.says} ${k.at}-${k.at + k.span - 1}`).join(', ');

const own = (over: Partial<NonNullable<rules.RoomView['own']>> = {}): NonNullable<rules.RoomView['own']> =>
  ({ entry: 'friends', weekly: true, visitors: [], kept: [], floorId: null, wallpaperId: null, loan: null, next: null, ...over }) as unknown as NonNullable<rules.RoomView['own']>;
const pieceDock = (over: Partial<Parameters<typeof PieceDock>[0]> = {}): ReactElement => (
  <PieceDock name="Fern" offer={null} loft={null} turns busy={false} onAway={nothing} onLift={nothing} onLock={nothing} onTurn={nothing} onBuy={nothing} onSpend={nothing} onBack={nothing} {...over} />
);
const visit = (over: Partial<Parameters<typeof VisitDock>[0]['view']> = {}): ReactElement => <VisitDock view={{ owner: card('mira'), myStamp: null, ...over }} stamping={false} busy={false} onStamp={nothing} />;

describe('the dock', () => {
  const stamp = { stamp: 'star', day: '2027-01-20', by: card('theo') } as rules.RoomStamp;

  it('has the way out in the first place wherever there is one, under the thumb that pressed Room, and the key it is for on the right', () => {
    const docks = {
      own: <OwnDock entry="friends" pieces={3} first={false} onOpen={nothing} />,
      visit: visit(),
      stamp: <StampDock stamp={stamp} mine busy={false} onTakeDown={nothing} onDone={nothing} />,
      kept: <KeptDock term="Spring 2027" onNow={nothing} />,
    };
    for (const [name, dock] of Object.entries(docks)) {
      const keys = keysOf(dock);
      expect(keys[0], name).toEqual({ says: 'Leave', at: 1, span: 1 });
      expect(keys.slice(1).every((k) => k.at > 1), name).toBe(true);
      expect((keys.at(-1)?.at ?? 0) + (keys.at(-1)?.span ?? 0) - 1, name).toBe(5);
      expect(keys.map((k) => k.at), name).toEqual(keys.map((k) => k.at).sort()); // read out in the order they stand
    }
  });

  it('opens the row used most from the corner, and the one used least beside the way out', () => {
    expect(placed(<OwnDock entry="friends" pieces={3} first={false} onOpen={nothing} />)).toBe('Leave 1-1, Grow 2-2, Door 3-3, Paint 4-4, Pieces 5-5');
  });

  it('has no way out while a piece is in hand, and nothing that puts it down where the way out will be', () => {
    for (const offer of [null, { price: 40, tickets: 90, sure: false }, { price: 40, tickets: 90, sure: true }]) {
      expect(placed(pieceDock({ offer })), JSON.stringify(offer)).not.toContain('Leave');
      expect(renderToStaticMarkup(pieceDock({ offer })), JSON.stringify(offer)).not.toContain('href');
    }
    for (const over of [{}, { loft: 'up' as const }, { turns: false }, { offer: { price: 40, tickets: 90, sure: false } }, { offer: { price: 40, tickets: 90, sure: true } }]) {
      const corner = keysOf(pieceDock(over)).filter((k) => k.at === 1).map((k) => k.says);
      expect(corner.filter((says) => says !== 'Turn'), JSON.stringify(over)).toEqual([]);
    }
  });

  it('keeps Lock and Put away where they are from one piece to the next, with a loft or without', () => {
    expect(placed(pieceDock())).toBe('Turn 1-2, Put away 3-3, Lock 4-5');
    expect(placed(pieceDock({ loft: 'down' }))).toBe('Turn 1-1, Loft 2-2, Put away 3-3, Lock 4-5');
    expect(placed(pieceDock({ loft: 'up' }))).toBe('Turn 1-1, Floor 2-2, Put away 3-3, Lock 4-5');
    expect(placed(pieceDock({ turns: false }))).toBe('Put away 3-3, Lock 4-5');
  });

  it('buys in the place of the lock, and never spends where the first press was', () => {
    expect(placed(pieceDock({ offer: { price: 40, tickets: 90, sure: false } }))).toBe('Turn 1-2, Put back 3-3, Buy 4-5');
    expect(placed(pieceDock({ offer: { price: 40, tickets: 90, sure: true } }))).toBe('Spend 40 2-3, Back 4-5');
    expect(placed(pieceDock({ offer: { price: 0, tickets: 0, sure: false } }))).toContain('Get it 4-5');
  });

  it('does not sell what the player has not the tickets for', () => {
    const buy = (tickets: number): string => /<button[^>]*>(?:(?!<\/button>).)*Buy<\/button>/s.exec(renderToStaticMarkup(pieceDock({ turns: false, offer: { price: 40, tickets, sure: false } })))?.[0].replace(/^.*(<button)/s, '$1') ?? '';
    expect(buy(39)).toContain('disabled');
    expect(buy(40)).not.toContain('disabled');
  });

  it('gives a visitor a stamp to leave, the way home and the way out, and the owner\'s Instagram when they show it', () => {
    expect(placed(visit())).toBe('Leave 1-1, My room 2-2, Stamp 3-5');
    expect(placed(visit({ instagram: 'sam.draws' }))).toBe('Leave 1-1, My room 2-2, Insta 3-3, Stamp 4-5');
    expect(placed(visit({ myStamp: 'star' }))).toBe('Leave 1-1, My room 2-2, Stamped 3-5');
    expect(placed(<VisitDock view={{ owner: card('mira') }} stamping={false} busy={false} onStamp={nothing} />)).toBe('Leave 1-1, My room 2-2'); // staff leave no mark
    const insta = /<a[^>]*instagram[^>]*>/.exec(renderToStaticMarkup(visit({ instagram: 'sam.draws' })))?.[0] ?? '';
    expect(insta).toContain('href="https://www.instagram.com/sam.draws/"');
    expect(insta).toContain('aria-label="Instagram: @sam.draws"');
    expect(insta).toContain('noopener noreferrer');
  });

  it('lets the owner take a stamp down, and a visitor only go and see who left it', () => {
    const dock = (mine: boolean): string => placed(<StampDock stamp={stamp} mine={mine} busy={false} onTakeDown={nothing} onDone={nothing} />);
    expect(dock(true)).toBe('Leave 1-1, Done 2-2, Take down 3-3, Visit back 4-5');
    expect(dock(false)).toBe('Leave 1-1, Done 2-2, Visit 3-5');
  });
});

describe('the step keys', () => {
  const says = (on: rules.Surface): string[] => [...renderToStaticMarkup(<StepKeys on={on} onStep={nothing} />).matchAll(/aria-label="(Slide (?!it)[^"]+)"/g)].map((m) => m[1] ?? '');

  it('say which way the piece goes on the screen: across the floor, or along the wall', () => {
    expect(says('floor')).toEqual(['Slide up and left', 'Slide up and right', 'Slide down and left', 'Slide down and right']);
    expect(says('loft')).toEqual(says('floor'));
    expect(says('wall')).toEqual(['Slide left along the wall', 'Slide up', 'Slide down', 'Slide right along the wall']);
  });
});

describe('the rows', () => {
  const slots = (row: ReactElement): string[] => [...renderToStaticMarkup(row).matchAll(/<(?:button|a|li)[^>]*(?:aria-label="([^"]+)"|class="(rm-rule)")/g)].map((m) => m[1] ?? 'rule');
  const pieces = (over: Partial<Parameters<typeof PiecesStrip>[0]> = {}): ReactElement => (
    <PiecesStrip tray={[piece('fern')]} shelf={{ items: [forSale('sofa', 1250), forSale('cup', 1), forSale('mug', 0)], tickets: 300, onTry: nothing }} atShelf={false} canClear asking={false} busy={false} onAsk={nothing} onClear={nothing} onChoose={nothing} onClose={nothing} {...over} />
  );

  it('has what is yours, then the eraser, then the shop on the other side of a rule, each with its price', () => {
    expect(slots(pieces())).toEqual(['Place fern', 'Clear the room', 'rule', 'Try sofa, 1,250 tickets', 'Try cup, 1 ticket', 'Try mug, free', 'Close']);
    expect(slots(pieces({ canClear: false, shelf: { items: [], tickets: 0, onTry: nothing } }))).toEqual(['Place fern', 'Close']);
  });

  it('starts with a key that asks again when the shop did not answer, where a long row cannot hide it', () => {
    const shelf = { items: [], tickets: 0, onTry: nothing, onRetry: nothing };
    expect(slots(pieces({ shelf, tray: [], canClear: false }))).toEqual(['Try again: the shop', 'Close']);
    expect(slots(pieces({ shelf }))).toEqual(['Try again: the shop', 'rule', 'Place fern', 'Clear the room', 'Close']);
    expect(slots(<PaintStrip paint={[piece('oak', 'floor')]} own={{ floorId: null, wallpaperId: null }} shelf={shelf} trying={null} busy={false} over={null} onPaint={nothing} onClose={nothing} />)).toEqual(['Try again: the shop', 'rule', 'oak, floor', 'Close']);
  });

  it('dims a price the player cannot pay yet', () => {
    const html = renderToStaticMarkup(pieces());
    expect([...html.matchAll(/<span class="rm-tag"( data-short="")?>([^<]+)</g)].map((m) => [m[2], Boolean(m[1])])).toEqual([['1,250', true], ['1', false], ['Free', false]]);
  });

  it('asks before it clears the room', () => {
    expect(renderToStaticMarkup(pieces())).not.toContain('Clear it');
    expect(renderToStaticMarkup(pieces({ asking: true }))).toContain('Put everything away?');
  });

  it('shows which paint is on: the one being tried, or the one that is theirs', () => {
    const row = (trying: string | null): ReactElement => (
      <PaintStrip paint={[piece('oak', 'floor')]} own={{ floorId: 'oak', wallpaperId: null }} shelf={{ items: [forSale('tile', 50, 'floor')], tickets: 60, onTry: nothing }} trying={trying} busy={false} over={null} onPaint={nothing} onClose={nothing} />
    );
    const on = (html: string): string[] => [...html.matchAll(/<button[^>]*aria-pressed="true"[^>]*>/g)].map((m) => /aria-label="([^"]+)"/.exec(m[0])?.[1] ?? '');
    expect(on(renderToStaticMarkup(row(null)))).toEqual(['oak, floor']);
    expect(on(renderToStaticMarkup(row('tile')))).toEqual(['Try tile, 50 tickets']);
  });

  it('has three doors and who has been by, and no switch for room of the week', () => {
    const html = renderToStaticMarkup(<DoorStrip own={own({ visitors: [{ card: card('theo'), day: '2027-01-20' }] as unknown as NonNullable<rules.RoomView['own']>['visitors'] })} busy={false} onEntry={nothing} onClose={nothing} />);
    expect([...html.matchAll(/aria-pressed="(true|false)"/g)].map((m) => m[1])).toEqual(['true', 'false', 'false']);
    expect(html).toContain('href="/room/theo"');
    expect(html).not.toMatch(/room of the week/i);
  });

  it('keeps the hall a key as small as the doors, whatever the hall is called, so it is whole on a phone', () => {
    const row = (hall: string | null) => renderToStaticMarkup(<DoorStrip own={own()} hall={hall} busy={false} onEntry={nothing} onHall={nothing} onClose={nothing} />);
    const words = (html: string) => [...html.matchAll(/<button[^>]*rm-slot--named[^>]*>.*?<\/button>/g)].map(([key]) => key.replace(/<[^>]*>/g, ''));
    expect(words(row('Honors College'))).toEqual(['Friends', 'Campus', 'Nobody', 'Hall']);
    expect(words(row(null))).toEqual(['Friends', 'Campus', 'Nobody', 'Hall']);
    expect(row('Honors College')).toContain('aria-label="Hall, where you live: Honors College"');
  });
});

describe('the lines over a row', () => {
  it('say whose doors room of the week opens and until when, for a room that may be picked and one that was', () => {
    expect(weekLine(false)).toBe('If yours is room of the week, campus can visit until Monday.');
    expect(weekLine(true)).toBe('Yours is the room of the week. Campus can visit until Monday.');
  });

  it('say what a loan asks of a player, before it is taken and while it is paid', () => {
    expect(growLine(own({ next: { expansion: 'loft', amount: 400 } }))).toBe('Yours right away. Half of what you earn playing pays it off.');
    expect(growLine(own({ loan: { expansion: 'loft', amount: 400, paid: 10 } }))).toBe('Half of what you earn playing goes here. No interest, no deadline.');
    expect(growLine(own())).toBe('');
  });
});
